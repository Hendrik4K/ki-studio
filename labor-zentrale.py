#!/usr/bin/env python3
"""Labor-Zentrale: alles rund um den Labor-PC "kiste" an einem Ort.

- Symbol im Infobereich (Farbe = Zustand, Maus drüber = Kurzinfo, Klick = Fenster)
- Fenster mit Erreichbarkeit, Grafikkarten-Auslastung, Verlauf der letzten Stunde und
  "zuletzt ≥ 50 % ausgelastet"
- Zugang einrichten: eigener SSH-Schlüssel, der am Labor-PC NUR die Grafikkarten-Werte lesen darf

Aufruf:  labor-zentrale.py           Fenster öffnen (startet bei Bedarf auch das Symbol)
         labor-zentrale.py --tray    nur das Symbol (für den Autostart)
         labor-zentrale.py --askpass "<Frage>"   intern: Passwort-/Rückfrage-Fenster für ssh
"""
import json
import os
import re
import signal
import subprocess
import sys
import time

from PyQt6.QtCore import QLockFile, QObject, QProcess, QProcessEnvironment, QRectF, Qt, QThread, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QIcon, QPainter, QPainterPath, QPen, QPixmap
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtWidgets import (QApplication, QDialog, QFrame, QGridLayout, QHBoxLayout, QInputDialog, QLabel,
                             QLineEdit, QMenu, QMessageBox, QProgressBar, QPushButton, QSystemTrayIcon,
                             QVBoxLayout, QWidget)

HOST, USER, NAME = "LABOR-PC-ADRESSE", "KI_User", "kiste"
PING_EVERY, GPU_EVERY = 30, 60  # Sekunden
BUSY = 50  # ab hier gilt die Karte als "stark genutzt"
HISTORY_SECONDS = 24 * 3600
HOME = os.path.expanduser("~")
STATE = os.path.join(HOME, ".local", "state", "labor-monitor.json")
KEY = os.path.join(HOME, ".ssh", "labor_monitor")
# Studio-ComfyUI auf kiste: Tunnel und Steuerung (eigener, ebenfalls eingeschränkter Dienst-Schlüssel)
LABOR_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "labor-verbindung.sh")
# Sekunden zwischen zwei Abfragen beim Labor-Dienst: Studio-ComfyUI aus / läuft (verbunden) / rechnet.
# Eine Abfrage kostet hier und auf kiste je etwa 7 ms Rechenzeit – auch im Sekundentakt kaum messbar.
LABOR_OFF_EVERY, LABOR_ON_EVERY, LABOR_JOB_EVERY = 15, 2, 1
# labor-verbindung.sh legt diese Datei beim Start an: dann sofort nachsehen statt bis zu 30 s zu warten
LABOR_STARTED = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), "labor-gestartet")
ART = {"Bildmodell": "Bild", "Bildwerkzeug": "Bild", "Videomodell": "Video", "Videowerkzeug": "Video",
       "3D-Modell": "3D", "Codemodell": "Code"}
PANEL_FEED = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), "labor-fortschritt.json")
QUIET = 10 * 60  # so lange muss kiste ohne fremde Last sein, bis das Symbol grün wird
ACTIVE = 10      # ab dieser GPU-Last (%) gilt kiste als benutzt
# Last zählt als eigene, solange ein eigener Studio-Auftrag läuft und noch so viele Sekunden danach
# (Speichern, Nachlauf der Minutenmessung). Der Treiber nennt für ROCm keine Last je Programm.
OWN_GRACE = 20
SOCKET = "labor-zentrale"
# liest Last und belegten Grafikspeicher aller AMD-Karten; ändert nichts auf dem Labor-PC
GPU_COMMAND = ("for d in /sys/class/drm/card*/device; do [ -r $d/gpu_busy_percent ] && "
               "echo $(cat $d/gpu_busy_percent) $(cat $d/mem_info_vram_used) $(cat $d/mem_info_vram_total); done")

GREY, GREEN, YELLOW, RED, BLUE = "#7a7f8c", "#3fb950", "#e0b341", "#e5534b", "#4f8cff"
ORANGE = "#f0883e"
STYLE = """
QWidget { color: #e8e8ec; font-size: 13px; }
#root, QDialog { background: #14161b; }
QLabel { background: transparent; }
#card { background: #1b1d23; border: 1px solid #2c2f38; border-radius: 14px; }
#title { font-size: 20px; font-weight: 600; }
#muted, #hint { color: #9aa0ad; }
#big { font-size: 40px; font-weight: 700; }
#pill { border-radius: 10px; padding: 3px 10px; font-weight: 600; }
QPushButton { background: #2a2d36; border: none; border-radius: 8px; padding: 7px 14px; }
QPushButton:hover { background: #363a45; }
QPushButton:disabled { color: #5b606c; }
QPushButton#primary { background: #d1fe17; color: #14161b; font-weight: 600; }
QPushButton#primary:hover { background: #ddff55; }
QPushButton#primary:disabled { background: #2a2d36; color: #5b606c; font-weight: normal; }
QProgressBar { background: #2a2d36; border: none; border-radius: 5px; height: 10px; }
QProgressBar::chunk { border-radius: 5px; background: qlineargradient(x1:0,y1:0,x2:1,y2:0,stop:0 #4f8cff,stop:1 #d1fe17); }
QProgressBar#job::chunk { border-radius: 5px; background: #3fb950; }
#job { font-weight: 600; }
QLineEdit { background: #22252d; border: 1px solid #2c2f38; border-radius: 8px; padding: 7px; }
"""


def ago(ts):
    if not ts:
        return "noch nie"
    s = int(time.time() - ts)
    if s < 90:
        return f"vor {s} s"
    if s < 5400:
        return f"vor {s // 60} min"
    if s < 172800:
        return f"vor {s // 3600} h {s % 3600 // 60} min"
    return f"vor {s // 86400} Tagen"


def clock(ts):
    return time.strftime("%H:%M" if time.time() - ts < 86400 else "%d.%m. %H:%M", time.localtime(ts))


def load_color(busy):
    return RED if busy >= BUSY else YELLOW if busy >= 10 else GREEN


def ssh_base(batch=True):
    args = ["ssh", "-i", KEY, "-o", "IdentitiesOnly=yes", "-o", "ConnectTimeout=6"]
    return args + (["-o", "BatchMode=yes"] if batch else [])


# --- Hintergrundarbeit ------------------------------------------------------------------

class Checker(QObject):
    """Ping und SSH laufen in einem eigenen Thread, damit Taskleiste und Fenster nie hängen."""
    pinged = pyqtSignal(bool, float)
    gpu = pyqtSignal(object)  # (Last %, VRAM belegt, VRAM gesamt) oder None

    def ping(self):
        # LC_ALL=C: englische Ausgabe ("time=0.4 ms") statt deutscher ("Zeit=0,4 ms")
        out = subprocess.run(["ping", "-c", "1", "-W", "2", HOST], capture_output=True, text=True,
                             env={**os.environ, "LC_ALL": "C"})
        match = re.search(r"time=([\d.]+)", out.stdout)
        self.pinged.emit(out.returncode == 0, float(match.group(1)) if match else 0.0)

    def read_gpu(self):
        if not os.path.exists(KEY):
            self.gpu.emit(None)
            return
        try:
            # der Schlüssel darf am Labor-PC nur GPU_COMMAND ausführen (restrict,command=… in authorized_keys)
            out = subprocess.run(ssh_base() + [f"{USER}@{HOST}", GPU_COMMAND],
                                 capture_output=True, text=True, timeout=20)
        except subprocess.TimeoutExpired:
            self.gpu.emit(None)
            return
        cards = [tuple(int(v) for v in line.split()) for line in out.stdout.splitlines() if len(line.split()) == 3]
        # Der Rückgabewert zählt nicht: endet die Schleife bei einer Karte ohne Messwerte, ist er 1,
        # obwohl die Werte der anderen Karten da sind. Die Karte mit dem meisten Speicher ist die W7900.
        self.gpu.emit(max(cards, key=lambda c: c[2]) if cards else None)


class LaborChecker(QObject):
    """Studio-ComfyUI auf kiste über labor-verbindung.sh (Dienst-Schlüssel): Status lesen, starten, stoppen.
    Eigener Thread, weil ein Start bis zu 90 s dauern kann."""
    status = pyqtSignal(object)  # Inhalt von status.json (+ "aktuell") oder None, wenn kiste nicht antwortet
    done = pyqtSignal(str, str)  # Befehl, Antwort

    def read(self):
        try:
            out = subprocess.run([LABOR_SCRIPT, "werte"], capture_output=True, text=True, timeout=25)
        except subprocess.TimeoutExpired:
            self.status.emit(None)
            return
        line = next((l[len("status "):] for l in out.stdout.splitlines() if l.startswith("status ")), None)
        try:
            data = json.loads(line) if line else {}
        except ValueError:
            data = {}
        if out.returncode != 0 and not data:
            self.status.emit(None)
            return
        # Ist der Wächter aus, bleibt status.json einfach stehen – dann gilt das Studio-ComfyUI als aus
        data["aktuell"] = time.time() - data.get("aktualisiert", 0) < 30
        cards = [[int(v) for v in l.split()[1:4]] for l in out.stdout.splitlines() if l.startswith("gpu ")]
        if cards:  # frisch gemessen, anders als die Werte in status.json
            data["gpu"] = max(cards, key=lambda c: c[2])
        chat = next((l[len("nachrichten "):] for l in out.stdout.splitlines() if l.startswith("nachrichten ")), None)
        try:
            data["nachrichten"] = json.loads(chat) if chat else {}
        except ValueError:
            data["nachrichten"] = {}
        self.status.emit(data)

    def run(self, command, text=""):
        try:
            out = subprocess.run([LABOR_SCRIPT, command] + ([text] if text else []),
                                 capture_output=True, text=True, timeout=150)
            self.done.emit(command, (out.stdout + out.stderr).strip())
        except subprocess.TimeoutExpired:
            self.done.emit(command, "keine Antwort vom Labor-PC")


class Model(QObject):
    """Hält Zustand und Verlauf und verteilt Änderungen an Symbol und Fenster."""
    changed = pyqtSignal()
    finished = pyqtSignal(str)  # ein Labor-Auftrag ist fertig geworden (Text für die Meldung)
    run_ping = pyqtSignal()
    run_gpu = pyqtSignal()
    run_labor = pyqtSignal()
    labor_command = pyqtSignal(str, str)  # Befehl, Text (nur bei "antwort")

    def __init__(self):
        super().__init__()
        self.state = self.load()
        self.online, self.ms, self.card = None, 0.0, None
        self.labor, self.labor_pending = None, None  # status.json von kiste; laufender start/stop
        self.fine = []  # (Zeit, Last %) im Sekundentakt, nur im Speicher: feiner Verlauf der letzten Stunde
        self.handled = set()  # hier schon beantwortete/geschlossene Nachrichten (bis kiste es bestätigt)
        self.started_seen = 0.0
        self.own_until = 0.0  # bis dahin gilt Last auf kiste als die eigene (siehe OWN_GRACE)
        self.thread = QThread()
        self.checker = Checker()
        self.checker.moveToThread(self.thread)
        self.run_ping.connect(self.checker.ping)
        self.run_gpu.connect(self.checker.read_gpu)
        self.checker.pinged.connect(self.on_ping)
        self.checker.gpu.connect(self.on_gpu)
        self.thread.start()
        self.labor_thread = QThread()
        self.labor_checker = LaborChecker()
        self.labor_checker.moveToThread(self.labor_thread)
        self.run_labor.connect(self.labor_checker.read)
        self.labor_command.connect(self.labor_checker.run)
        self.labor_checker.status.connect(self.on_labor)
        self.labor_checker.done.connect(self.on_labor_done)
        self.labor_thread.start()
        self.labor_timer = QTimer(self, singleShot=True, timeout=self.run_labor.emit)
        self.run_labor.emit()
        QTimer(self, interval=PING_EVERY * 1000, timeout=self.run_ping.emit).start()
        QTimer(self, interval=GPU_EVERY * 1000, timeout=self.run_gpu.emit).start()
        QTimer(self, interval=15_000, timeout=self.changed.emit).start()  # "vor x min" weiterzählen
        QTimer(self, interval=1000, timeout=self.check_started).start()
        self.check_now()

    @staticmethod
    def load():
        try:
            with open(STATE, encoding="utf-8") as fh:
                return json.load(fh)
        except (OSError, ValueError):
            return {}

    def save(self):
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        with open(STATE, "w", encoding="utf-8") as fh:
            json.dump(self.state, fh)

    def check_now(self):
        self.run_ping.emit()
        self.run_gpu.emit()

    def on_ping(self, ok, ms):
        self.online, self.ms = ok, ms
        if ok:
            self.state["last_ping"] = time.time()
            self.save()
        self.changed.emit()

    def on_gpu(self, card):
        self.card = card
        if card:
            now = time.time()
            self.state["last_gpu_read"] = now
            self.note_load(card, now)
            history = [s for s in self.state.get("history", []) if now - s[0] < HISTORY_SECONDS]
            self.state["history"] = history + [[round(now), card[0], card[1]]]
            self.save()
        self.changed.emit()

    def own_load(self, now):
        """Kommt die Last gerade von uns? Ja, solange ein eigener Auftrag läuft (und kurz danach) –
        außer ein anderes ComfyUI rechnet gleichzeitig, dann ist sie (auch) fremd."""
        return now < self.own_until and not self.foreign_busy

    @property
    def foreign_busy(self):
        """Ein anderes ComfyUI an kiste rechnet gerade (meldet der Wächter dort)."""
        labor = self.labor or {}
        return bool(labor.get("aktuell")) and any(c.get("rechnet") for c in labor.get("fremd") or [])

    def note_load(self, card, now):
        """Starke Last merken (mit „eigener Auftrag?“), fremde Last zählt als „jemand benutzt kiste“."""
        own = self.own_load(now)
        if card[0] >= BUSY:
            self.state.update(last_busy=now, last_busy_value=card[0], last_busy_own=own)
        if card[0] >= ACTIVE and not own:
            self.state["last_active"] = now

    def check_started(self):
        """Wurde das Studio-ComfyUI gerade gestartet (Studio, Labor-Zentrale), sofort nachsehen."""
        try:
            started = os.stat(LABOR_STARTED).st_mtime
        except OSError:
            return
        if started > self.started_seen:
            self.started_seen = started
            self.labor_timer.stop()
            self.run_labor.emit()

    def on_labor(self, data):
        before = self.labor_job
        self.labor = data
        now = time.time()
        if before or self.labor_job:
            self.own_until = now + OWN_GRACE
        if data and data.get("zuletzt"):  # Ende des letzten eigenen Auftrags laut Wächter
            self.own_until = max(self.own_until, data["zuletzt"] + OWN_GRACE)
        connected = self.labor_state in ("bereit", "laedt", "rechnet")
        if data and connected and data.get("gpu"):
            self.card = tuple(data["gpu"])  # frischer als die Messung im Minutentakt
            self.state["last_gpu_read"] = now  # nur im Speicher; gespeichert wird weiter im Minutentakt
            self.fine = [p for p in self.fine if now - p[0] < 3600] + [(now, self.card[0])]
            self.note_load(self.card, now)
        job = self.labor_job
        if before and not job:
            art = ART.get(before.get("art"), before.get("art") or "Ergebnis")
            self.finished.emit(f"{art} fertig: {before['modell']} – liegt im KI-Studio bereit.")
        every = (LABOR_JOB_EVERY if job or self.labor_pending
                 else LABOR_ON_EVERY if connected else LABOR_OFF_EVERY)
        self.labor_timer.start(every * 1000)
        self.changed.emit()

    def on_labor_done(self, command, answer):
        self.labor_pending = None
        if command == "start" and answer.splitlines()[-1:] != ["bereit"]:
            QMessageBox.warning(None, "Labor-Zentrale", "Das Studio-ComfyUI auf dem Labor-PC ist nicht gestartet.\n\n"
                                                        + (answer or "keine Antwort"))
        self.labor_timer.stop()
        self.run_labor.emit()

    def labor_control(self, command):
        self.labor_pending = command
        self.labor_command.emit(command, "")
        self.changed.emit()

    # --- Mini-Chat mit dem SSH-Kontrollfenster an kiste -------------------------------------

    @property
    def message(self):
        """Neue Nachricht von kiste, die hier noch niemand beantwortet oder geschlossen hat – sonst None."""
        chat = (self.labor or {}).get("nachrichten") or {}
        msg, ans = chat.get("nachricht"), chat.get("antwort")
        if not msg or (ans and ans.get("id") == msg["id"]) or msg["id"] in self.handled:
            return None
        return msg

    def answer_message(self, text):
        """Antwort (oder nur "gelesen", wenn der Text leer ist) an kiste schicken."""
        msg = self.message
        if not msg:
            return
        self.handled.add(msg["id"])
        self.labor_command.emit("antwort" if text.strip() else "gelesen", text.strip())
        self.changed.emit()

    @property
    def labor_job(self):
        return (self.labor or {}).get("auftrag") if self.labor_state in ("laedt", "rechnet") else None

    @property
    def labor_state(self):
        """getrennt | aus | bereit | laedt | rechnet"""
        if self.labor is None:
            return "getrennt"
        return self.labor.get("zustand", "aus") if self.labor.get("aktuell") else "aus"

    def labor_line(self):
        job = self.labor_job
        if not job:
            return None
        art = ART.get(job.get("art"), job.get("art") or "")
        text = f"{job['modell']}" + (f" ({art})" if art else "")
        if job.get("phase") == "laden":
            return f"{text} · Modell wird geladen …"
        return f"{text} · {job.get('fortschritt', 0)} %"

    @property
    def access_ready(self):
        return bool(self.state.get("last_gpu_read")) and self.card is not None

    def color(self):
        """Nur fremde Last färbt: Rot = jemand anderes lastet kiste stark aus (oder ein anderes ComfyUI
        rechnet gleichzeitig mit uns), Orange = kiste wird von anderen benutzt oder wurde es in den letzten
        10 Minuten, Grün = frei oder die Last ist unsere eigene. Grau: nicht erreichbar.
        Läuft ein eigener Auftrag, blinkt das Symbol (Sonar, siehe Tray) – grün, bei Konflikt rot."""
        if not self.online:
            return GREY
        now = time.time()
        if self.foreign_busy:
            return RED
        if self.own_load(now):
            return GREEN
        if self.card and self.card[0] >= BUSY:
            return RED
        if (self.card and self.card[0] >= ACTIVE) or time.time() - self.state.get("last_active", 0) < QUIET:
            return ORANGE
        return GREEN

    def summary(self):
        lines = [f"Labor-PC {NAME} ({HOST})"]
        if self.online is None:
            lines.append("wird geprüft …")
        elif self.online:
            lines.append(f"✅ erreichbar · letzter Ping {ago(self.state.get('last_ping'))} ({self.ms:.1f} ms)")
        else:
            lines.append(f"❌ nicht erreichbar · zuletzt erreichbar {ago(self.state.get('last_ping'))}")
        if self.labor_line():
            lines.append(f"🟢 KI-Studio rechnet: {self.labor_line()}")
        if self.card:
            busy, used, total = self.card
            lines.append(f"Grafikkarte: {busy} % · Speicher {used / 1e9:.1f} von {total / 1e9:.0f} GB")
        elif not self.state.get("last_gpu_read"):
            lines.append("Grafikkarte: Zugang noch nicht eingerichtet")
        else:
            lines.append(f"Grafikkarte: keine Antwort (zuletzt {ago(self.state['last_gpu_read'])})")
        if self.state.get("last_busy"):
            lines.append(f"Zuletzt ≥ {BUSY} %: {ago(self.state['last_busy'])} ({clock(self.state['last_busy'])})"
                         + (" – eigener Auftrag" if self.state.get("last_busy_own") else ""))
        return "\n".join(lines)


# --- Oberfläche ------------------------------------------------------------------------

def status_icon(color, progress=None, sonar=None):
    return QIcon(status_pixmap(color, progress, sonar))


def status_pixmap(color, progress=None, sonar=None):
    """progress (0–100): grüner Fortschrittsbalken über die ganze Breite, solange kiste für das Studio rechnet."""
    pix = QPixmap(64, 64)
    pix.fill(QColor(0, 0, 0, 0))
    p = QPainter(pix)
    p.setRenderHint(QPainter.RenderHint.Antialiasing)
    p.setBrush(QColor("#1b1d23"))
    p.setPen(QPen(QColor("#9aa0ad"), 3))
    p.drawRoundedRect(5, 9, 54, 38, 7, 7)  # Bildschirm
    p.drawLine(32, 47, 32, 55)
    p.drawLine(20, 56, 44, 56)
    p.setPen(Qt.PenStyle.NoPen)
    p.setBrush(QColor(color))
    p.drawEllipse(22, 18, 20, 20)  # Status-Punkt
    if sonar is not None:  # 0..1: ein Ring breitet sich vom Punkt aus und verblasst
        ring = QColor(color)
        ring.setAlphaF(1.0 - sonar)
        p.setBrush(Qt.BrushStyle.NoBrush)
        p.setPen(QPen(ring, 3))
        radius = 10 + 20 * sonar
        p.drawEllipse(QRectF(32 - radius, 28 - radius, 2 * radius, 2 * radius))
        p.setPen(Qt.PenStyle.NoPen)
    if progress is not None:
        p.setBrush(QColor("#1b1d23"))
        p.drawRoundedRect(0, 48, 64, 16, 5, 5)
        p.setBrush(QColor("#2c2f38"))
        p.drawRoundedRect(3, 51, 58, 10, 4, 4)
        p.setBrush(QColor(GREEN))
        p.drawRoundedRect(3, 51, max(8, int(58 * progress / 100)), 10, 4, 4)
    p.end()
    return pix


def card(*widgets):
    frame = QFrame(objectName="card")
    layout = QVBoxLayout(frame)
    layout.setContentsMargins(18, 16, 18, 16)
    layout.setSpacing(8)
    for w in widgets:
        layout.addLayout(w) if isinstance(w, (QHBoxLayout, QVBoxLayout, QGridLayout)) else layout.addWidget(w)
    return frame


class Sparkline(QWidget):
    """Auslastung der letzten Stunde als weiche Kurve, mit 50-%-Linie und Zeitachse."""

    TOP, AXIS = 6, 18  # Luft oben, Platz unten für die Zeitbeschriftung

    def __init__(self, model):
        super().__init__()
        self.model = model
        self.setMinimumHeight(110)

    def paintEvent(self, _event):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        w = self.width()
        bottom = self.height() - self.AXIS
        plot_h = bottom - self.TOP
        p.setFont(QFont(p.font().family(), 8))
        p.setPen(QPen(QColor("#2c2f38"), 1))
        p.drawLine(0, bottom, w, bottom)
        p.setPen(QPen(QColor("#2c2f38"), 1, Qt.PenStyle.DashLine))
        y50 = bottom - plot_h * BUSY / 100
        p.drawLine(0, int(y50), w, int(y50))
        p.setPen(QColor("#5b606c"))
        p.drawText(4, int(y50) - 4, f"{BUSY} %")
        axis = QRectF(0, bottom + 2, w, self.AXIS - 2)
        p.drawText(axis, Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignVCenter, "vor 1 Std.")
        p.drawText(axis, Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignVCenter, "vor 30 Min.")
        p.drawText(axis, Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter, "jetzt")
        now = time.time()
        points = sorted([(s[0], s[1]) for s in self.model.state.get("history", []) if now - s[0] <= 3600]
                        + [p for p in self.model.fine if now - p[0] <= 3600])
        if len(points) < 2:
            p.drawText(QRectF(0, self.TOP, w, plot_h), Qt.AlignmentFlag.AlignCenter,
                       "Verlauf erscheint, sobald Messwerte da sind")
            return
        path = QPainterPath()
        for i, (t, busy) in enumerate(points):
            # 1 px Abstand zur Grundlinie, damit 0 % als eigene Linie sichtbar bleibt
            x, y = w * (1 - (now - t) / 3600), bottom - 1 - (plot_h - 1) * busy / 100
            path.moveTo(x, y) if i == 0 else path.lineTo(x, y)
        fill = QPainterPath(path)
        fill.lineTo(w * (1 - (now - points[-1][0]) / 3600), bottom)
        fill.lineTo(w * (1 - (now - points[0][0]) / 3600), bottom)
        p.fillPath(fill, QColor(79, 140, 255, 45))
        p.setPen(QPen(QColor(BLUE), 2))
        p.drawPath(path)


class Window(QWidget):
    def __init__(self, model):
        super().__init__()
        self.model = model
        self.setObjectName("root")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        self.setWindowTitle("Labor-Zentrale")
        self.setWindowIcon(QIcon.fromTheme("labor-zentrale", status_icon(BLUE)))
        self.setStyleSheet(STYLE)
        self.resize(560, 640)

        title = QLabel(f"Labor-PC „{NAME}“", objectName="title")
        self.pill = QLabel("…", objectName="pill")
        self.ping_label = QLabel(objectName="muted")
        head = QHBoxLayout()
        head.addWidget(title)
        head.addStretch()
        head.addWidget(self.pill)

        self.busy_label = QLabel("–", objectName="big")
        self.busy_hint = QLabel("Auslastung der Grafikkarte", objectName="muted")
        self.vram = QProgressBar(textVisible=False, maximum=1000)
        self.vram_label = QLabel(objectName="muted")
        self.last_busy_label = QLabel(objectName="muted")
        self.system_label = QLabel(objectName="muted")
        self.spark = Sparkline(model)

        # KI-Studio auf dem Labor-PC: laufender Auftrag, Studio-ComfyUI starten/stoppen
        self.studio_pill = QLabel("…", objectName="pill")
        studio_head = QHBoxLayout()
        studio_head.addWidget(QLabel("KI-Studio auf dem Labor-PC", objectName="title"))
        studio_head.addStretch()
        studio_head.addWidget(self.studio_pill)
        self.job_label = QLabel(objectName="job", wordWrap=True)
        self.job_bar = QProgressBar(objectName="job", textVisible=False, maximum=100)
        self.job_hint = QLabel(objectName="muted", wordWrap=True)
        self.start_button = QPushButton("Studio-ComfyUI starten", objectName="primary",
                                        clicked=lambda: self.model.labor_control("start"))
        self.stop_button = QPushButton("Stoppen", clicked=self.stop_studio)
        studio_buttons = QHBoxLayout()
        studio_buttons.addWidget(self.start_button)
        studio_buttons.addWidget(self.stop_button)
        studio_buttons.addStretch()
        gpu_row = QHBoxLayout()
        gpu_col = QVBoxLayout()
        gpu_col.addWidget(self.busy_label)
        gpu_col.addWidget(self.busy_hint)
        gpu_row.addLayout(gpu_col)
        gpu_row.addStretch()

        self.step_labels = [QLabel() for _ in range(3)]
        self.key_button = QPushButton("Schlüssel erzeugen", clicked=self.make_key)
        self.install_button = QPushButton("Am Labor-PC eintragen …", objectName="primary", clicked=self.install_key)
        self.test_button = QPushButton("Verbindung testen", clicked=self.model.check_now)
        access = QGridLayout()
        access.setHorizontalSpacing(12)
        for row, (label, button) in enumerate(zip(self.step_labels, (self.key_button, self.install_button, self.test_button))):
            access.addWidget(label, row, 0)
            access.addWidget(button, row, 1)
        access.setColumnStretch(0, 1)
        access_hint = QLabel("Der Schlüssel darf am Labor-PC ausschließlich die Grafikkarten-Werte lesen – "
                             "keine Dateien, kein Terminal, keine Änderungen.", objectName="hint", wordWrap=True)
        # ist der Zugang fertig, schrumpft der Bereich auf eine Zeile; "Details" klappt ihn wieder auf
        self.access_title = QLabel(objectName="title")
        self.access_done = QLabel("✅ eingerichtet", objectName="muted")
        self.details_button = QPushButton("Details", checkable=True, toggled=lambda _on: self.refresh())
        access_head = QHBoxLayout()
        access_head.addWidget(self.access_title)
        access_head.addSpacing(8)
        access_head.addWidget(self.access_done)
        access_head.addStretch()
        access_head.addWidget(self.details_button)
        self.access_details = QWidget()
        details = QVBoxLayout(self.access_details)
        details.setContentsMargins(0, 4, 0, 0)
        details.setSpacing(8)
        details.addLayout(access)
        details.addWidget(access_hint)
        self.details_shown = None

        refresh = QPushButton("Jetzt prüfen", clicked=self.model.check_now)
        close = QPushButton("Schließen", clicked=self.hide)
        foot = QHBoxLayout()
        foot.addWidget(QLabel("Fenster schließen lässt das Symbol im Infobereich weiterlaufen.", objectName="hint"))
        foot.addStretch()
        foot.addWidget(refresh)
        foot.addWidget(close)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(18, 18, 18, 18)
        layout.setSpacing(14)
        layout.addLayout(head)
        layout.addWidget(self.ping_label)
        layout.addWidget(card(gpu_row, self.vram, self.vram_label, self.system_label, self.spark, self.last_busy_label))
        layout.addWidget(card(studio_head, self.job_label, self.job_bar, self.job_hint, studio_buttons))
        layout.addWidget(card(access_head, self.access_details))
        layout.addStretch()
        layout.addLayout(foot)

        model.changed.connect(self.refresh)
        self.refresh()

    def refresh(self):
        m = self.model
        if m.online is None:
            self.pill.setText("wird geprüft")
            self.pill.setStyleSheet(f"background:{GREY}; color:#14161b;")
        else:
            self.pill.setText("erreichbar" if m.online else "nicht erreichbar")
            self.pill.setStyleSheet(f"background:{GREEN if m.online else RED}; color:#14161b;")
        self.ping_label.setText(
            f"{HOST} · letzter erfolgreicher Ping {ago(m.state.get('last_ping'))}"
            + (f" · {m.ms:.1f} ms" if m.online else ""))
        if m.card:
            busy, used, total = m.card
            self.busy_label.setText(f"{busy} %")
            self.busy_label.setStyleSheet(f"color:{load_color(busy)};")
            self.vram.setValue(int(used * 1000 / total))
            self.vram_label.setText(f"Grafikspeicher: {used / 1e9:.1f} von {total / 1e9:.0f} GB belegt "
                                    f"· gemessen {ago(m.state.get('last_gpu_read'))}")
        else:
            self.busy_label.setText("–")
            self.busy_label.setStyleSheet(f"color:{GREY};")
            self.vram.setValue(0)
            self.vram_label.setText("Grafikkarten-Werte gibt es, sobald der Zugang eingerichtet ist."
                                    if not m.state.get("last_gpu_read") else
                                    f"Keine Antwort – zuletzt gemessen {ago(m.state['last_gpu_read'])}")
        lb = m.state.get("last_busy")
        self.last_busy_label.setText(
            f"Zuletzt ≥ {BUSY} % ausgelastet: {ago(lb)} ({clock(lb)}, {m.state.get('last_busy_value')} %"
            + (", eigener Auftrag)" if m.state.get("last_busy_own") else ")") if lb else
            f"Seit Beginn der Messung nie ≥ {BUSY} % ausgelastet" if m.state.get("last_gpu_read") else "")
        self.spark.update()
        self.refresh_studio()

        has_key, ready = os.path.exists(KEY), m.access_ready
        steps = [(has_key, "1. Schlüssel auf diesem PC"), (ready, "2. Am Labor-PC eingetragen"),
                 (ready, "3. Verbindung klappt")]
        for label, (done, text) in zip(self.step_labels, steps):
            label.setText(("✅ " if done else "⬜ ") + text)
        self.key_button.setEnabled(not has_key)
        self.install_button.setEnabled(has_key and not ready)
        self.test_button.setEnabled(has_key)
        # während der allerersten Prüfung nach dem Start nicht kurz aufklappen, wenn es schon mal lief
        done = has_key and (ready or (m.online is None and bool(m.state.get("last_gpu_read"))))
        self.access_title.setText("Zugang" if done else "Zugang einrichten")
        self.access_done.setVisible(done)
        self.details_button.setVisible(done)
        self.details_button.setText("Weniger" if self.details_button.isChecked() else "Details")
        shown = not done or self.details_button.isChecked()
        if shown != self.details_shown:
            self.details_shown = shown
            self.access_details.setVisible(shown)
            # Fenster passt sich an; umbrechende Texte brauchen die Höhe zur tatsächlichen Breite
            self.layout().activate()
            self.adjustSize()
        self.fit()

    def fit(self):
        """Umbrechende Texte brauchen die Höhe zur tatsächlichen Breite – sonst rutschen Zeilen ineinander."""
        self.layout().activate()
        need = self.layout().heightForWidth(self.width())
        if need > self.height():
            self.resize(self.width(), need)

    def refresh_studio(self):
        m = self.model
        labor = m.labor or {}
        cpu, ram = labor.get("cpu"), labor.get("ram")
        self.system_label.setText(
            f"Prozessor {int(100 * cpu[0] / cpu[1])} % · Arbeitsspeicher {ram[0] / 1e9:.0f} von {ram[1] / 1e9:.0f} GB belegt"
            if cpu and ram else "Prozessor und Arbeitsspeicher: keine Werte (Labor-Dienst nicht erreichbar)")
        state = m.labor_state
        texts = {"getrennt": ("nicht verbunden", GREY), "aus": ("aus", GREY), "bereit": ("bereit", GREEN),
                 "laedt": ("lädt", YELLOW), "rechnet": ("rechnet", GREEN)}
        if m.labor_pending:
            texts[state] = ({"start": "startet …", "stop": "stoppt …"}[m.labor_pending], YELLOW)
        text, color = texts[state]
        self.studio_pill.setText(text)
        self.studio_pill.setStyleSheet(f"background:{color}; color:#14161b;")
        job = m.labor_job
        self.job_bar.setVisible(bool(job))
        if job:
            self.job_label.setText(f"Gerade läuft: {m.labor_line()}"
                                   + (f" · Schritt {job['schritt']}" if job.get("schritt") and job.get("phase") == "rechnen" else ""))
            if job.get("phase") == "laden":
                self.job_bar.setMaximum(0)  # wandernder Balken, solange das Modell lädt
            else:
                self.job_bar.setMaximum(100)
                self.job_bar.setValue(job.get("fortschritt", 0))
            self.job_hint.setText(f"Auftrag von {job.get('von')} · läuft seit {ago(job.get('start'))[4:]} · "
                                  "an kiste wird dazu ein Hinweis eingeblendet")
        else:
            last = labor.get("zuletzt")
            self.job_label.setText({"getrennt": "Der Labor-Dienst antwortet gerade nicht.",
                                    "aus": "Das Studio-ComfyUI auf kiste ist aus. Es startet von selbst, "
                                           "sobald du im KI-Studio ein „(Labor)“-Modell benutzt."}.get(
                state, "Kein Auftrag. " + (f"Zuletzt genutzt {ago(last)}." if last else "")))
            self.job_hint.setText("Nach 15 Minuten ohne Auftrag gibt kiste den Grafikspeicher automatisch frei."
                                  if state == "bereit" else "")
        self.job_hint.setVisible(bool(self.job_hint.text()))
        self.start_button.setVisible(state in ("aus", "getrennt"))
        self.start_button.setEnabled(not m.labor_pending)
        self.stop_button.setVisible(state in ("bereit", "laedt", "rechnet"))
        self.stop_button.setEnabled(not m.labor_pending)

    def stop_studio(self):
        if self.model.labor_job and QMessageBox.question(
                self, "Labor-Zentrale", "Auf kiste läuft gerade ein Auftrag. Trotzdem stoppen? "
                                        "Der Auftrag geht dabei verloren.") != QMessageBox.StandardButton.Yes:
            return
        self.model.labor_control("stop")

    def make_key(self):
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", KEY,
                        "-C", "labor-monitor (nur GPU-Werte lesen)"], check=False)
        self.refresh()

    def install_key(self):
        """Trägt den Schlüssel mit Einschränkung ein. ssh fragt Passwort und Rückfragen über unser Fenster ab."""
        pub = open(KEY + ".pub", encoding="utf-8").read().strip()
        line = f'restrict,command="{GPU_COMMAND}" {pub}'
        body = pub.split()[1]
        remote = (f"umask 077; mkdir -p ~/.ssh; grep -qF '{body}' ~/.ssh/authorized_keys 2>/dev/null "
                  f"|| printf '%s\\n' '{line}' >> ~/.ssh/authorized_keys")
        env = QProcessEnvironment.systemEnvironment()
        env.insert("SSH_ASKPASS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "labor-askpass.sh"))
        env.insert("SSH_ASKPASS_REQUIRE", "force")
        self.proc = QProcess(self)
        self.proc.setProcessEnvironment(env)
        self.proc.setProgram("ssh")
        self.proc.setArguments(["-o", "ConnectTimeout=8", "-o", "PubkeyAuthentication=no", f"{USER}@{HOST}", remote])
        self.proc.finished.connect(self.install_done)
        self.install_button.setEnabled(False)
        self.install_button.setText("Wird eingetragen …")
        self.proc.start()

    def install_done(self, code, _status):
        self.install_button.setText("Am Labor-PC eintragen …")
        if code == 0:
            self.model.check_now()
            QMessageBox.information(self, "Labor-Zentrale", "Der Schlüssel ist eingetragen. Die Grafikkarten-Werte "
                                                            "erscheinen in wenigen Sekunden.")
        else:
            err = bytes(self.proc.readAllStandardError()).decode(errors="replace").strip()
            QMessageBox.warning(self, "Labor-Zentrale", "Das Eintragen hat nicht geklappt.\n\n" + (err or f"Fehler {code}"))
        self.refresh()


class Tray:
    def __init__(self, model, open_window):
        self.model = model
        self.icon = QSystemTrayIcon(status_icon(GREY))
        menu = QMenu()
        menu.addAction("Labor-Zentrale öffnen", open_window)
        menu.addAction("Jetzt prüfen", model.check_now)
        menu.addSeparator()
        menu.addAction("Beenden", QApplication.quit)
        self.icon.setContextMenu(menu)
        self.icon.activated.connect(lambda reason: open_window()
                                    if reason == QSystemTrayIcon.ActivationReason.Trigger else None)
        model.changed.connect(self.refresh)
        model.finished.connect(lambda text: self.icon.showMessage("Labor-PC kiste", text,
                                                                  QSystemTrayIcon.MessageIcon.Information, 8000))
        self.frame = 0
        self.sonar = QTimer(interval=100, timeout=self.ping)
        self.icon.show()
        self.refresh()

    def refresh(self):
        busy = self.model.labor_job or self.model.message
        if busy and not self.sonar.isActive():
            self.sonar.start()
        elif not busy:
            self.sonar.stop()
            self.icon.setIcon(status_icon(self.model.color()))
        self.icon.setToolTip(self.model.summary())

    def ping(self):
        """Sonar: alle 1,6 s läuft ein Ring vom Punkt nach außen – gelb bei einer offenen Nachricht von kiste,
        sonst grün (eigener Auftrag) bzw. rot, wenn ein anderes ComfyUI mitrechnet."""
        self.frame = (self.frame + 1) % 16
        color = YELLOW if self.model.message else self.model.color()
        self.icon.setIcon(status_icon(color, sonar=self.frame / 16))


class NachrichtFenster(QWidget):
    """Unten rechts, sobald im SSH-Kontrollfenster an kiste jemand eine Nachricht schreibt: lesen, antworten
    oder schließen. Immer nur eine Nachricht – eine neue ersetzt die alte."""

    def __init__(self, model):
        super().__init__(None, Qt.WindowType.FramelessWindowHint | Qt.WindowType.Tool
                         | Qt.WindowType.WindowStaysOnTopHint)
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        self.setObjectName("nachricht")
        self.setStyleSheet(STYLE + f"#nachricht {{ background: #1b1d23; border: 1px solid {YELLOW}; border-radius: 12px; }}"
                           f" QPushButton#antworten {{ background: {YELLOW}; color: #14161b; font-weight: 600; }}")
        self.setFixedWidth(340)
        self.model, self.shown = model, None
        self.title = QLabel(objectName="job")
        self.text = QLabel(wordWrap=True)
        self.text.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self.reply = QLineEdit(placeholderText="Antwort schreiben …")
        self.reply.returnPressed.connect(self.send)
        send = QPushButton("Antworten", objectName="antworten", clicked=self.send)
        close = QPushButton("Schließen", clicked=lambda: self.model.answer_message(""))
        buttons = QHBoxLayout()
        buttons.addStretch()
        buttons.addWidget(close)
        buttons.addWidget(send)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(14, 12, 14, 12)
        layout.setSpacing(8)
        layout.addWidget(self.title)
        layout.addWidget(self.text)
        layout.addWidget(self.reply)
        layout.addLayout(buttons)
        model.changed.connect(self.refresh)

    def send(self):
        if self.reply.text().strip():
            self.model.answer_message(self.reply.text())

    def refresh(self):
        msg = self.model.message
        if not msg:
            self.shown = None
            return self.hide()
        if msg["id"] != self.shown:  # neue Nachricht: Text setzen, Antwortfeld leeren
            self.shown = msg["id"]
            self.reply.clear()
            self.text.setText(msg["text"])
        self.title.setText(f"✉  Nachricht vom Labor-PC kiste · {ago(msg['zeit'])}")
        self.layout().activate()
        self.setFixedHeight(self.layout().heightForWidth(self.width()))
        area = QApplication.primaryScreen().availableGeometry()
        self.move(area.right() - self.width() - 16, area.bottom() - self.height() - 16)
        if not self.isVisible():
            self.show()
            self.raise_()


def job_texts(job):
    """("Video", "47 %") bzw. ("Video", "lädt …") für den Leisten-Balken."""
    art = ART.get(job.get("art"), job.get("art") or "Auftrag")
    if job.get("phase") == "laden":
        return art, "lädt …"
    return art, f"{job.get('fortschritt', 0)} %"


class PanelFeed:
    """Daten für das Cinnamon-Applet labor-fortschritt@hendrik (Fortschrittsbalken in der Taskleiste):
    alle paar Sekunden nach $XDG_RUNTIME_DIR/labor-fortschritt.json; nach dem Ende 10 s "fertig"."""

    def __init__(self, model):
        self.model, self.done, self.done_until = model, None, 0.0
        model.changed.connect(self.write)
        model.finished.connect(self.on_finished)
        self.timer = QTimer(interval=3000, timeout=self.write)
        self.timer.start()

    def on_finished(self, text):
        self.done, self.done_until = text, time.time() + 10
        self.write()

    def write(self):
        job = self.model.labor_job
        gpu = (self.model.labor or {}).get("gpu")
        data = {"aktualisiert": time.time(),
                "vram": f"{gpu[1] / 1e9:.0f}/{gpu[2] / 1e9:.0f} GB" if gpu else "",
                "auftrag": None, "fertig": None}
        if job:
            data["auftrag"] = {"modell": job["modell"], "art": job_texts(job)[0], "phase": job.get("phase"),
                               "prozent": job.get("fortschritt", 0), "schritt": job.get("schritt", "")}
        elif self.done and time.time() < self.done_until:
            data["fertig"] = {"text": self.done}
        tmp = PANEL_FEED + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
        os.replace(tmp, PANEL_FEED)


# --- ssh-Rückfragen (SSH_ASKPASS) -------------------------------------------------------

def askpass(prompt):
    """Wird von ssh aufgerufen: Passwort- oder Ja/Nein-Frage als Fenster; Antwort auf stdout."""
    app = QApplication(sys.argv[:1])
    app.setStyleSheet(STYLE)
    if "yes/no" in prompt:
        answer = QMessageBox.question(None, "Labor-PC zum ersten Mal verbinden",
                                      prompt + "\n\nDas ist normal beim allerersten Verbinden. Fortfahren?")
        print("yes" if answer == QMessageBox.StandardButton.Yes else "no")
        return 0
    text, ok = QInputDialog.getText(None, "Anmeldung am Labor-PC",
                                    f"Passwort für {USER} auf {NAME}:\n(wird nur an den Labor-PC geschickt, "
                                    "nirgends gespeichert)", QLineEdit.EchoMode.Password)
    if not ok:
        return 1
    print(text)
    return 0


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--askpass":
        return askpass(sys.argv[2])
    tray_only = "--tray" in sys.argv

    # läuft schon? Dann nur das Fenster dort öffnen lassen
    probe = QLocalSocket()
    probe.connectToServer(SOCKET)
    if probe.waitForConnected(300):
        if not tray_only:
            probe.write(b"show")
            probe.waitForBytesWritten(300)
        return 0

    app = QApplication(sys.argv)
    app.setApplicationName("Labor-Zentrale")
    app.setDesktopFileName("labor-zentrale")
    app.setQuitOnLastWindowClosed(False)
    lock = QLockFile(os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), "labor-zentrale.lock"))
    if not lock.tryLock(100):
        return 0

    model = Model()
    window = Window(model)

    def open_window():
        window.show()
        window.raise_()
        window.activateWindow()

    tray = Tray(model, open_window)
    feed = PanelFeed(model)
    chat = NachrichtFenster(model)
    QLocalServer.removeServer(SOCKET)
    server = QLocalServer()
    server.listen(SOCKET)
    server.newConnection.connect(lambda: (server.nextPendingConnection().readyRead.connect(open_window)))
    if not tray_only:
        open_window()

    signal.signal(signal.SIGTERM, lambda *_: app.quit())
    wecker = QTimer(interval=500, timeout=lambda: None)  # damit Python Signale verarbeitet
    wecker.start()
    app.aboutToQuit.connect(lambda: [(t.quit(), t.wait(3000)) for t in (model.thread, model.labor_thread)])
    _keep = (tray, feed, chat, server, wecker)
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
