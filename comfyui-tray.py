#!/usr/bin/env python3
"""KI-Studio · © 2026 Hendrik Göpel (Hendrik4K) · entwickelt mit Claude (Anthropic)

ComfyUI-Tray: startet ComfyUI im Hintergrund, zeigt beim Start einen Ladebalken
und sitzt danach als Symbol im Infobereich der Taskleiste.

Linksklick aufs Symbol: Ausgabe (kitty) ein-/ausblenden
Rechtsklick: Menü (Browser, Ausgabe, Update, Neu starten, Beenden)
Gibt es eine neue stabile ComfyUI-Version, bekommt das Symbol einen gelben Kreis mit „!“.
Ist das KI-Studio 15 Minuten lang nicht geöffnet und rechnet nichts, wird ComfyUI beendet (Symbol grau);
sobald die Studio-Seite wieder offen ist, startet es von selbst neu.
Auch nach „ComfyUI beenden“ startet es wieder, sobald eine Studio-Seite offen ist (die Brücke ruft es auf).
Stürzt ComfyUI im laufenden Betrieb ab (z. B. Grafikkarte hängt), startet der Wächter es still neu,
höchstens zweimal in 30 Minuten; danach bleibt es aus und das Symbol meldet sich.

--autostart: still starten (kein Ladefenster, kein Browser) – für die Anmeldung
"""
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

from PyQt6.QtCore import QLockFile, QProcess, QRectF, Qt, QTimer, QUrl
from PyQt6.QtGui import QColor, QDesktopServices, QIcon, QPainter, QPen, QPixmap
from PyQt6.QtWidgets import (QApplication, QGraphicsDropShadowEffect, QHBoxLayout, QLabel,
                             QMenu, QProgressBar, QPushButton, QSystemTrayIcon, QVBoxLayout,
                             QWidget)

HOME = os.path.expanduser("~")
START = os.path.join(HOME, "ki-studio", "comfyui-start.sh")
ICON = os.path.join(HOME, ".local/share/icons/hicolor/256x256/apps/comfyui.png")
URL = "http://127.0.0.1:8188"
# was sich öffnet, sobald ComfyUI bereit ist (der KI-Studio-Starter setzt hier das Studio ein)
OPEN_URL = os.environ.get("COMFYUI_OPEN_URL", URL)
RUNTIME = os.environ.get("XDG_RUNTIME_DIR", "/tmp")
LOG = os.path.join(RUNTIME, "comfyui.log")
COMFY = os.path.join(HOME, "ki-studio", "ComfyUI")
UPDATE = os.path.join(HOME, "ki-studio", "comfyui-update.sh")
UPDATE_LOG = os.path.join(HOME, "ki-studio", "comfyui-update.log")
UPDATE_EVERY_MS = 6 * 3600 * 1000
YELLOW = QColor("#ffd21f")


def ram_share(percent):
    """Anteil des Arbeitsspeichers für systemd (z. B. „43G“) – wie Photoshop: 70 % sind die übliche Obergrenze."""
    try:
        with open("/proc/meminfo") as fh:
            total_kb = int(next(l for l in fh if l.startswith("MemTotal")).split()[1])
        return f"{total_kb * percent // 100 // 1024 ** 2}G"
    except (OSError, StopIteration, ValueError):
        return "infinity"


def ram_percent():
    """Obergrenze aus den Speichereinstellungen des Studios (Regler „Arbeitsspeicher für ComfyUI“), sonst 80 %."""
    try:
        with open(os.path.join(HOME, "ki-studio", "einstellungen.json"), encoding="utf-8") as fh:
            return int(min(max(json.load(fh).get("ram_prozent", 80), 10), 100))
    except (OSError, ValueError, TypeError, AttributeError):
        return 80
# Leerlauf: die Brücke weiß, wann sich die Studio-Seite zuletzt gemeldet hat und ob noch etwas rechnet
BRIDGE_IDLE = "http://127.0.0.1:8189/local/leerlauf"
SLEEP_AFTER_S = int(os.environ.get("KI_STUDIO_RUHE_MINUTEN", "15")) * 60   # Variable nur zum Testen
IDLE_CHECK_MS = 30_000     # solange ComfyUI läuft
WAKE_CHECK_MS = 5_000      # solange es schläft: schnell wieder da, wenn die Seite aufgeht
# Wächter: unerwarteter Absturz -> still neu starten, aber nicht endlos (sonst Absturzschleife bei Grafikkarten-Fehler)
WATCH_MS = 10_000
AUTO_RESTART_MAX = 2
AUTO_RESTART_WINDOW_S = 30 * 60

# Erkennungszeichen in der ComfyUI-Ausgabe -> (Fortschritt in %, Anzeige-Text)
STAGES = [
    ("Total VRAM", 20, "Grafikkarte erkannt"),
    ("Device:", 35, "RX 7800 XT wird vorbereitet"),
    ("Import times for custom nodes", 65, "Erweiterungen geladen"),
    ("Starting server", 85, "Server startet"),
    ("To see the GUI", 100, "Fertig!"),
]

STYLE = """
#card { background: #1b1d23; border-radius: 18px; border: 1px solid #2c2f38; }
QLabel { color: #e8e8ec; }
#title { font-size: 20px; font-weight: 600; }
#status { color: #9aa0ad; font-size: 13px; }
QProgressBar { background: #2a2d36; border: none; border-radius: 5px; height: 10px; }
QProgressBar::chunk { border-radius: 5px;
    background: qlineargradient(x1:0, y1:0, x2:1, y2:0, stop:0 #f0c929, stop:1 #4f8cff); }
QPushButton { background: #2a2d36; color: #e8e8ec; border: none; border-radius: 8px; padding: 6px 14px; }
QPushButton:hover { background: #363a45; }
"""


def badge_icon():
    """Das normale ComfyUI-Logo mit einem kleinen gelben Kreis unten rechts: schwarzer Rand, schwarzes „!“."""
    pix = QPixmap(ICON).scaled(128, 128, Qt.AspectRatioMode.KeepAspectRatio,
                               Qt.TransformationMode.SmoothTransformation)
    p = QPainter(pix)
    p.setRenderHint(QPainter.RenderHint.Antialiasing)
    d = 62  # Durchmesser – im Infobereich (≈ 24 px) gut erkennbar
    x, y = pix.width() - d - 2, pix.height() - d - 2
    p.setPen(QPen(QColor("#000000"), 7))
    p.setBrush(YELLOW)
    p.drawEllipse(x, y, d, d)
    p.setPen(Qt.PenStyle.NoPen)
    p.setBrush(QColor("#000000"))
    cx = x + d / 2
    p.drawRoundedRect(QRectF(cx - 4.5, y + 12, 9, 25), 4.5, 4.5)  # Strich
    p.drawEllipse(QRectF(cx - 5, y + 41, 10, 10))  # Punkt
    p.end()
    return QIcon(pix)


def limited(command):
    """ComfyUI in einem eigenen Bereich mit Speichergrenze starten (systemd-run --scope). Am 17.11.2026 hielt
    ComfyUI 28 GB Arbeitsspeicher; als der Speicher voll war, beendete Linux es – und riss Desktop, Brücke und
    Studio mit. Jetzt: 10 Punkte unter der Grenze wird ComfyUI gebremst und lagert aus, an der Grenze (Regler in
    den Speichereinstellungen, Vorgabe 80 %) wird nur ComfyUI beendet."""
    if not shutil.which("systemd-run"):
        return command
    return ["systemd-run", "--user", "--scope", "--quiet", "--unit", f"comfyui-{os.getpid()}-{int(time.time())}",
            "-p", f"MemoryHigh={ram_share(max(ram_percent() - 10, 5))}", "-p", f"MemoryMax={ram_share(ram_percent())}",
            *command]


def version_tuple(text):
    return tuple(int(n) for n in re.findall(r"\d+", text)[:3])


def local_version():
    try:
        with open(os.path.join(COMFY, "comfyui_version.py")) as f:
            return re.search(r'__version__ = "([^"]+)"', f.read()).group(1)
    except (OSError, AttributeError):
        return "0"


class Splash(QWidget):
    """Rahmenloses Ladefenster mit Fortschrittsbalken."""

    def __init__(self, on_show_log):
        super().__init__(None, Qt.WindowType.FramelessWindowHint | Qt.WindowType.WindowStaysOnTopHint
                         | Qt.WindowType.Tool)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setStyleSheet(STYLE)
        self.setFixedSize(440, 190)

        card = QWidget(self)
        card.setObjectName("card")
        card.setGeometry(14, 14, 412, 162)
        shadow = QGraphicsDropShadowEffect(blurRadius=28, xOffset=0, yOffset=6)
        shadow.setColor(Qt.GlobalColor.black)
        card.setGraphicsEffect(shadow)

        icon = QLabel()
        icon.setPixmap(QPixmap(ICON).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio,
                                            Qt.TransformationMode.SmoothTransformation))
        self.title = QLabel("ComfyUI startet …")
        self.title.setObjectName("title")
        self.status = QLabel("Python wird geladen")
        self.status.setObjectName("status")
        texts = QVBoxLayout()
        texts.addWidget(self.title)
        texts.addWidget(self.status)
        head = QHBoxLayout()
        head.addWidget(icon)
        head.addSpacing(10)
        head.addLayout(texts, 1)

        self.bar = QProgressBar()
        self.bar.setTextVisible(False)
        self.bar.setRange(0, 1000)

        self.log_button = QPushButton("Ausgabe anzeigen")
        self.log_button.clicked.connect(on_show_log)
        self.log_button.hide()
        foot = QHBoxLayout()
        foot.addStretch(1)
        foot.addWidget(self.log_button)

        lay = QVBoxLayout(card)
        lay.setContentsMargins(22, 18, 22, 18)
        lay.addLayout(head)
        lay.addSpacing(8)
        lay.addWidget(self.bar)
        lay.addLayout(foot)

        screen = QApplication.primaryScreen().availableGeometry()
        self.move(screen.center() - self.rect().center())

    def error(self, text):
        self.title.setText("ComfyUI konnte nicht starten")
        self.status.setText(text)
        self.log_button.show()


class ComfyTray:
    def __init__(self, app, quiet=False):
        self.app = app
        self.quiet = quiet   # Autostart: kein Ladefenster, kein Browser
        self.proc = None
        self.logview = None
        self.log_pos = 0
        self.target = 5      # Ziel-Fortschritt in %
        self.value = 0.0     # angezeigter Fortschritt (gleitet weich hinterher)
        self.ready = False
        self.new_tag = None  # neuere stabile Version, z. B. "v0.43.2"
        self.updating = None
        self.sleeping = False  # wegen Leerlauf beendet, startet beim nächsten Lebenszeichen neu

        self.icon_normal = QIcon(ICON)
        self.icon_update = badge_icon()
        self.icon_sleep = QIcon(QIcon(ICON).pixmap(128, 128, QIcon.Mode.Disabled))
        self.tray = QSystemTrayIcon(self.icon_normal)
        self.tray.setToolTip("ComfyUI startet …")
        self.tray.activated.connect(self.on_click)
        menu = QMenu()
        self.update_action = menu.addAction("Update ausführen", self.run_update)
        self.update_action.setVisible(False)
        menu.addAction("Im Browser öffnen", self.open_browser)
        menu.addAction("Ausgabe anzeigen/ausblenden", self.toggle_log)
        menu.addSeparator()
        menu.addAction("Nach Updates suchen", self.check_update)
        menu.addAction("ComfyUI neu starten", self.restart)
        self.quit_action = menu.addAction("ComfyUI beenden", self.quit)
        # Countdown im Menü: solange es offen ist, jede Sekunde neu
        self.idle_seen = None   # (Antwort der Brücke, Zeitpunkt der Antwort)
        self.menu_timer = QTimer(interval=1000, timeout=self.show_countdown)
        menu.aboutToShow.connect(self.on_menu_open)
        menu.aboutToHide.connect(self.menu_timer.stop)
        self.tray.setContextMenu(menu)
        self.tray.show()

        self.splash = Splash(self.toggle_log)
        self.timer = QTimer(interval=50, timeout=self.tick)
        self.start()

        self.checker = None
        QTimer.singleShot(30_000, self.check_update)
        self.check_timer = QTimer(interval=UPDATE_EVERY_MS, timeout=self.check_update)
        self.check_timer.start()
        self.idle_timer = QTimer(interval=IDLE_CHECK_MS, timeout=self.check_idle)
        self.idle_timer.start()
        self.auto_restarts = []   # Zeitpunkte der automatischen Neustarts
        self.down_count = 0       # wie oft hintereinander ein übernommenes ComfyUI nicht antwortete
        self.watch_timer = QTimer(interval=WATCH_MS, timeout=self.waechter)
        self.watch_timer.start()

    # --- ComfyUI-Prozess -------------------------------------------------
    def laeuft_schon(self):
        """ComfyUI antwortet schon (z. B. nach Absturz der Desktop-Sitzung weitergelaufen)."""
        try:
            with urllib.request.urlopen(URL + "/queue", timeout=2):
                return True
        except Exception:
            return False

    def uebernehmen(self):
        """Laufendes ComfyUI übernehmen statt ein zweites zu starten bzw. einen Fehler zu zeigen."""
        self.timer.stop()
        self.ready = True
        self.sleeping = False
        self.splash.hide()
        self.show_state()
        self.quiet = False

    def start(self):
        if self.laeuft_schon():
            self.uebernehmen()
            return
        self.ready = False
        self.sleeping = False
        self.target, self.value, self.log_pos = 5, 0.0, 0
        self.splash.title.setText("ComfyUI startet …")
        self.splash.status.setText("Python wird geladen")
        self.splash.log_button.hide()
        if not self.quiet:
            self.splash.show()
        with open(LOG, "w") as log:
            self.proc = subprocess.Popen(limited([START]), stdout=log, stderr=subprocess.STDOUT,
                                         start_new_session=True)
        self.timer.start()

    def stop(self):
        if self.proc and self.proc.poll() is None:
            os.killpg(self.proc.pid, signal.SIGTERM)
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(self.proc.pid, signal.SIGKILL)
        elif self.proc is None and self.ready:
            # übernommenes ComfyUI (nicht von hier gestartet): über die Kommandozeile finden
            r = subprocess.run(["pgrep", "-f", "main.py --listen 127.0.0.1 --port 8188"], capture_output=True, text=True)
            for pid in r.stdout.split():
                os.kill(int(pid), signal.SIGTERM)
            for _ in range(20):
                if not self.laeuft_schon():
                    break
                time.sleep(0.5)
        self.proc = None

    def tick(self):
        # neue Zeilen der Ausgabe lesen und Fortschritt ableiten
        try:
            with open(LOG, errors="replace") as log:
                log.seek(self.log_pos)
                new = log.read()
                self.log_pos = log.tell()
        except FileNotFoundError:
            new = ""
        for marker, percent, text in STAGES:
            if marker in new and percent > self.target:
                self.target = percent
                self.splash.status.setText(text)

        # Balken gleitet weich zum Ziel und kriecht langsam weiter, damit er nie "hängt"
        if self.value < self.target:
            self.value += max(0.4, (self.target - self.value) * 0.08)
        elif self.value < min(self.target + 15, 97):
            self.value += 0.03
        self.splash.bar.setValue(int(min(self.value, 100) * 10))

        if self.target >= 100 and self.value >= 99.5 and not self.ready:
            self.ready = True
            self.timer.stop()
            QTimer.singleShot(400, self.splash.hide)
            self.show_state()
            if not self.quiet:
                QDesktopServices.openUrl(QUrl(OPEN_URL))
            self.quiet = False   # ab jetzt (Neustart, Update) wieder mit Ladefenster
        elif self.proc and self.proc.poll() is not None:
            if self.laeuft_schon():
                self.proc = None
                self.uebernehmen()
                return
            self.timer.stop()
            self.tray.setToolTip("ComfyUI ist abgestürzt – Rechtsklick: Neu starten")
            self.splash.error("Details stehen in der Ausgabe.")
            self.splash.show()

    def waechter(self):
        """Unerwartet beendetes ComfyUI erkennen und still neu starten (höchstens AUTO_RESTART_MAX-mal je Zeitfenster)."""
        if not self.ready or self.sleeping or self.updating or self.timer.isActive():
            self.down_count = 0
            return
        if self.proc is not None:
            tot = self.proc.poll() is not None and not self.laeuft_schon()
        else:
            # übernommenes ComfyUI kennen wir nur über die Adresse: erst nach 3 Fehlversuchen (30 s) als tot werten
            self.down_count = 0 if self.laeuft_schon() else self.down_count + 1
            tot = self.down_count >= 3
        if not tot:
            return
        self.down_count = 0
        self.proc = None
        jetzt = time.monotonic()
        self.auto_restarts = [t for t in self.auto_restarts if jetzt - t < AUTO_RESTART_WINDOW_S]
        if len(self.auto_restarts) >= AUTO_RESTART_MAX:
            self.ready = False
            self.tray.setToolTip("ComfyUI ist mehrmals abgestürzt – Rechtsklick: Neu starten")
            self.tray.showMessage("ComfyUI", "ComfyUI ist mehrmals kurz hintereinander abgestürzt und bleibt "
                                  "jetzt aus. Rechtsklick auf das Symbol: „ComfyUI neu starten“.",
                                  QSystemTrayIcon.MessageIcon.Warning, 15_000)
            return
        self.auto_restarts.append(jetzt)
        self.tray.showMessage("ComfyUI", "ComfyUI war abgestürzt und startet gerade neu.",
                              QSystemTrayIcon.MessageIcon.Information, 8_000)
        self.quiet = True   # kein Ladefenster, kein neuer Browser-Tab
        self.start()

    def show_state(self):
        """Symbol und Hinweistext: gelber Kreis mit „!“, wenn ein Update bereitliegt; grau, solange es schläft."""
        if self.sleeping:
            self.tray.setIcon(self.icon_sleep)
            self.tray.setToolTip("ComfyUI ruht – das KI-Studio war 15 Minuten zu. "
                                 "Es startet von selbst, sobald du das Studio öffnest.")
            return
        if self.new_tag:
            self.tray.setIcon(self.icon_update)
            self.update_action.setText(f"Update auf {self.new_tag} ausführen")
            self.update_action.setVisible(True)
            tip = (f"ComfyUI {local_version()} läuft – Update auf {self.new_tag} verfügbar "
                   "(Rechtsklick)")
        else:
            self.tray.setIcon(self.icon_normal)
            self.update_action.setVisible(False)
            tip = f"ComfyUI {local_version()} läuft – Klick: Ausgabe, Rechtsklick: Menü"
        if self.ready:
            self.tray.setToolTip(tip)

    # --- Leerlauf ---------------------------------------------------------
    def idle_state(self):
        """Antwort der Brücke: {"ruhe": Sekunden seit dem letzten Lebenszeichen, "beschaeftigt": bool} oder None."""
        try:
            req = urllib.request.Request(BRIDGE_IDLE, headers={"Authorization": "Bearer lokal"})
            with urllib.request.urlopen(req, timeout=3) as r:
                return json.load(r)
        except (OSError, ValueError):
            return None   # Brücke läuft nicht: dann lieber nichts tun

    def check_idle(self):
        if self.updating:
            return
        info = self.idle_state()
        if not info:
            return
        self.idle_seen = (info, time.monotonic())
        if self.sleeping:
            if info.get("ruhe", SLEEP_AFTER_S) < 90:   # die Studio-Seite ist wieder offen
                self.idle_timer.setInterval(IDLE_CHECK_MS)
                self.quiet = True   # kein Ladefenster, der Browser ist ja schon offen
                self.start()
            return
        running = self.proc and self.proc.poll() is None
        if self.ready and running and info.get("ruhe", 0) >= SLEEP_AFTER_S and not info.get("beschaeftigt", True):
            self.stop()
            self.sleeping = True
            self.idle_timer.setInterval(WAKE_CHECK_MS)
            self.show_state()

    def on_menu_open(self):
        info = self.idle_state()   # frisch fragen, damit der Countdown stimmt
        if info:
            self.idle_seen = (info, time.monotonic())
        self.show_countdown()
        self.menu_timer.start()

    def show_countdown(self):
        """„ComfyUI beenden in 12:34“, solange das Studio zu ist und der Leerlauf-Countdown läuft."""
        text = "ComfyUI beenden"
        running = self.ready and self.proc and self.proc.poll() is None
        if self.idle_seen and running and not self.sleeping and not self.updating:
            info, seen = self.idle_seen
            quiet = info.get("ruhe", 0) + (time.monotonic() - seen)
            if quiet >= 90:   # die Studio-Seite meldet sich jede Minute – länger still heißt: sie ist zu
                if info.get("beschaeftigt"):
                    text = "ComfyUI beenden (wartet, bis nichts mehr rechnet)"
                else:
                    left = max(0, int(SLEEP_AFTER_S - quiet))
                    text = f"ComfyUI beenden in {left // 60}:{left % 60:02d}"
        self.quit_action.setText(text)

    # --- Updates ---------------------------------------------------------
    def check_update(self):
        """Fragt bei GitHub die neueste stabile Version (Git-Tag) ab – ohne zu warten."""
        if self.checker or self.updating:
            return
        self.checker = QProcess()
        self.checker.finished.connect(self.on_checked)
        self.checker.start("git", ["-C", COMFY, "ls-remote", "--tags", "--sort=-v:refname",
                                   "origin", "v*"])

    def on_checked(self):
        out = bytes(self.checker.readAllStandardOutput()).decode(errors="replace")
        self.checker = None
        tags = [line.split("refs/tags/")[1] for line in out.splitlines()
                if "refs/tags/v" in line and not line.endswith("^{}")]
        if not tags:
            return   # offline o. Ä. – beim nächsten Mal wieder
        newest = tags[0]
        self.new_tag = newest if version_tuple(newest) > version_tuple(local_version()) else None
        self.show_state()

    def busy(self):
        """Läuft in ComfyUI gerade ein Auftrag?"""
        try:
            with urllib.request.urlopen(URL + "/queue", timeout=3) as r:
                q = json.load(r)
            return bool(q.get("queue_running") or q.get("queue_pending"))
        except OSError:
            return False

    def run_update(self):
        if not self.new_tag or self.updating:
            return
        if self.busy():
            self.tray.showMessage("ComfyUI", "Gerade läuft ein Auftrag – Update bitte danach starten.",
                                  self.icon_update, 6000)
            return
        tag = self.new_tag
        self.timer.stop()
        self.stop()
        self.tray.setToolTip(f"ComfyUI wird auf {tag} aktualisiert …")
        self.splash.title.setText(f"Update auf {tag} …")
        self.splash.status.setText("Wird vorbereitet")
        self.splash.log_button.hide()
        self.splash.bar.setRange(0, 0)   # läuft hin und her, bis es fertig ist
        self.splash.show()

        self.update_pos = os.path.getsize(UPDATE_LOG) if os.path.exists(UPDATE_LOG) else 0
        self.updating = QProcess()
        self.updating.setProcessChannelMode(QProcess.ProcessChannelMode.MergedChannels)
        self.updating.setStandardOutputFile(UPDATE_LOG, QProcess.OpenModeFlag.Append)
        self.updating.finished.connect(self.on_updated)
        self.updating.start(UPDATE, [tag])
        self.update_timer = QTimer(interval=300, timeout=self.update_tick)
        self.update_timer.start()

    def update_tick(self):
        # die »-Zeilen des Update-Skripts als Status anzeigen
        try:
            with open(UPDATE_LOG, errors="replace") as log:
                log.seek(self.update_pos)
                steps = [l[2:].strip() for l in log if l.startswith("» ")]
        except OSError:
            steps = []
        if steps:
            self.splash.status.setText(steps[-1])

    def on_updated(self, code, _status):
        self.update_timer.stop()
        self.updating = None
        self.splash.bar.setRange(0, 1000)
        if code == 0:
            self.new_tag = None
            self.tray.setIcon(self.icon_normal)
            self.update_action.setVisible(False)
        else:
            self.tray.showMessage("ComfyUI", "Update fehlgeschlagen – die bisherige Version startet "
                                  "wieder. Details: ki-studio/comfyui-update.log",
                                  self.icon_update, 10000)
        self.start()

    # --- Bedienung -------------------------------------------------------
    def on_click(self, reason):
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            self.toggle_log()

    def toggle_log(self):
        if self.logview and self.logview.poll() is None:
            self.logview.terminate()
            self.logview = None
        else:
            self.logview = subprocess.Popen(
                ["kitty", "--class", "comfyui", "--title", "ComfyUI – Ausgabe",
                 "tail", "-n", "500", "-F", LOG])

    def open_browser(self):
        QDesktopServices.openUrl(QUrl(URL))

    def restart(self):
        self.stop()
        self.start()

    def quit(self):
        self.tray.setToolTip("ComfyUI wird beendet …")
        if self.logview and self.logview.poll() is None:
            self.logview.terminate()
        self.stop()
        self.app.quit()


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("ComfyUI")
    app.setDesktopFileName("comfyui")
    app.setQuitOnLastWindowClosed(False)

    # läuft schon? Dann nur den Browser öffnen
    lock = QLockFile(os.path.join(RUNTIME, "comfyui-tray.lock"))
    if not lock.tryLock(100):
        QDesktopServices.openUrl(QUrl(OPEN_URL))
        return

    tray = ComfyTray(app, quiet="--autostart" in sys.argv)
    signal.signal(signal.SIGTERM, lambda *_: tray.quit())
    # damit Python Signale verarbeitet; in einer Variablen, sonst räumt Python den Timer sofort weg
    wecker = QTimer(interval=500, timeout=lambda: None)
    wecker.start()
    app.aboutToQuit.connect(tray.stop)
    app.exec()


if __name__ == "__main__":
    main()
