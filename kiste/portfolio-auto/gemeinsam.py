"""Gemeinsame Hilfen der Portfolio-Automatik auf kiste (Konto hendrik4k) – 22.11.2026.

Nur lesend gegenüber anderen Konten: GPU-Last aus /sys, KI_User nur über die Prozessliste (CPU-Zeit), nie anfassen.
Brücke und ComfyUI werden über ~/ki-studio-app/bau/frag.sh gefragt (der Zugang bleibt dort, wird nie angezeigt).
"""
import glob
import json
import shutil
from urllib.parse import unquote, urlparse
import os
import subprocess
import time

HOME = os.path.expanduser("~")
REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
STATE = os.environ.get("PA_STATE") or os.path.join(HOME, ".local", "state", "ki-portfolio-auto")
FRAG = os.path.join(HOME, "ki-studio-app", "bau", "frag.sh")
COMFY_AUSGABE = os.path.realpath(os.path.join(HOME, "ki-studio", "ComfyUI", "output"))
BRUECKE = "http://127.0.0.2:8199"
COMFY = "http://127.0.0.2:8191"
WEB = "http://127.0.0.2:3100"
FREMDES_KONTO = "KI_User"
# neue Fassung zum Einspielen: Commit 69b9f55 (Home zeigt KI-Vergleiche), gebaut am 24.11.2026
FASSUNG = "kiste-20261124-69b9f55"
# direkt in KI-Vergleiche (wie „2026-11-19 Modellvergleich Bild“); die Kiste steht im Ordnernamen (Hendrik 22.11.2026)
ERGEBNIS_BASIS = os.path.join(HOME, "ki-studio", "Ergebnisse", "KI-Vergleiche")
os.makedirs(STATE, exist_ok=True)


def pfad(name):
    return os.path.join(STATE, name)


def log(datei, *teile):
    zeile = time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(t) for t in teile)
    print(zeile, flush=True)
    with open(pfad(datei), "a", encoding="utf-8") as fh:
        fh.write(zeile + "\n")


def json_datei(pfad_abs, standard=None):
    """JSON von einem vollen Pfad lesen (Ergebnisordner) – fehlt/kaputt → standard."""
    try:
        with open(pfad_abs, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return standard


def json_lesen(name, standard=None):
    try:
        with open(pfad(name), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return standard


def json_schreiben(name, daten):
    tmp = pfad(name) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(daten, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, pfad(name))


def karte():
    for p in sorted(glob.glob("/sys/class/drm/card*/device/gpu_busy_percent")):
        return os.path.dirname(p)
    return None


def rd(p):
    try:
        with open(p) as fh:
            return int(fh.read().strip())
    except (OSError, ValueError):
        return 0


def gpu_last():
    k = karte()
    return rd(k + "/gpu_busy_percent") if k else 100  # ohne Messwert: als belegt werten


def vram():
    k = karte()
    return (rd(k + "/mem_info_vram_used") / 2**30, rd(k + "/mem_info_vram_total") / 2**30) if k else (0, 0)


def gpu_prozesse():
    """[(pid, konto, VRAM GB)] aller Prozesse mit GPU-Kontext (nur Metadaten aus /sys und ps)."""
    liste = []
    for d in glob.glob("/sys/class/kfd/kfd/proc/*"):
        pid = os.path.basename(d)
        gb = sum(rd(f) for f in glob.glob(d + "/vram_*")) / 2**30
        r = subprocess.run(["ps", "-o", "user:32=", "-p", pid], capture_output=True, text=True)
        liste.append((int(pid), r.stdout.strip() or "?", round(gb, 1)))
    return liste


GRENZE_FREMD_ZUWACHS_GB = 1.0   # so viel darf KI_User während eines eigenen Auftrags dazunehmen
GRENZE_RAM_NOT_GB = 16          # weniger frei → eigenen Auftrag abbrechen


def fremd_vram_gb():
    """Grafikspeicher (GB), den Prozesse von KI_User gerade halten."""
    return round(sum(gb for _, konto, gb in gpu_prozesse() if konto == FREMDES_KONTO), 1)


# Absprache mit KI_User (29.11.2026: Karte bis 0 Uhr für Hendrik): sein pausierter Prozess darf mit kleinem Kontext
# (< 1 GB) auf der Karte bleiben; nimmt er wieder Speicher, greift die Notbremse wie immer.
FREMD_PAUSE_ERLAUBT = os.environ.get("PA_FREMD_PAUSE") == "1"


def fremd_auf_karte():
    """Hat KI_User überhaupt einen Prozess mit GPU-Kontext? Sein Programm gibt zwischen Schritten kurz fast allen
    Grafikspeicher frei (28.11. 16:01 und 16:07 → zwei Zusammenstöße) – frei ist die Karte erst, wenn er ganz weg ist."""
    if FREMD_PAUSE_ERLAUBT:
        return fremd_vram_gb() >= 1
    return any(konto == FREMDES_KONTO for _, konto, _gb in gpu_prozesse())


# 24-h-Rhythmus (Hendrik 04.12.2026): Die W7900 gehört jeden zweiten Tag 24 h Hendrik, Wechsel um 10:00 Uhr.
# Erster Hendrik-Tag: 03.12.2026 10:00 → 04.12. 10:00; dann 05.12., 07.12. … (Kalendertage, sommerzeitfest).
# An Hendriks Tag blockiert ein ruhender KI_User-Prozess (< 1 GB, rechnet nicht) nicht mehr.
# An KI_Users Tag startet gar kein GPU-Auftrag, auch wenn die Karte frei aussieht.
import datetime as _dt  # noqa: E402
RHYTHMUS_START = _dt.date(2026, 12, 3)
WECHSEL_STUNDE = 10
WECHSEL_PUFFER_MIN = int(os.environ.get("PA_WECHSEL_PUFFER_MIN", "15"))  # so kurz vor dem Wechsel nichts Neues starten


def hendriks_tag(jetzt=None):
    """(True/False, Minuten bis zum nächsten Wechsel)."""
    jetzt = jetzt or _dt.datetime.now()
    bezug = jetzt - _dt.timedelta(hours=WECHSEL_STUNDE)  # 10:00 zählt als Tagesbeginn
    n = (bezug.date() - RHYTHMUS_START).days
    naechster = _dt.datetime.combine(bezug.date() + _dt.timedelta(days=1), _dt.time(WECHSEL_STUNDE))
    rest_min = int((naechster - jetzt).total_seconds() // 60)
    return (n >= 0 and n % 2 == 0), rest_min


def tag_grund(jetzt=None):
    """None, wenn jetzt ein GPU-Auftrag starten darf, sonst der Grund."""
    meins, rest = hendriks_tag(jetzt)
    if not meins:
        return f"nicht Hendriks Tag (KI_User hat die Karte, Wechsel in {rest // 60} h {rest % 60} min)"
    if rest < WECHSEL_PUFFER_MIN:
        return f"Hendriks Tag endet in {rest} min – nichts Neues mehr starten"
    return None


def cpu_sekunden(konto):
    """Summe der CPU-Zeit (Sekunden) aller Prozesse eines Kontos, je PID – zum Vergleich über eine Minute."""
    r = subprocess.run(["ps", "-u", konto, "-o", "pid=,times="], capture_output=True, text=True)
    werte = {}
    for zeile in r.stdout.strip().splitlines():
        teile = zeile.split()
        if len(teile) == 2 and teile[0].isdigit() and teile[1].isdigit():
            werte[int(teile[0])] = int(teile[1])
    return werte


def frag(url, *args, timeout=60):
    r = subprocess.run([FRAG, url, *args], capture_output=True, text=True, timeout=timeout)
    return r.stdout


def frag_json(url, *args, timeout=60):
    try:
        return json.loads(frag(url, *args, timeout=timeout) or "null")
    except (ValueError, subprocess.TimeoutExpired):
        return None


def warteschlangen():
    """(alles leer?, Beschreibung) für die eigene Brücke und das eigene ComfyUI."""
    b = frag_json(BRUECKE + "/local/queue")
    c = frag_json(COMFY + "/queue")
    if b is None or c is None:
        return False, f"nicht erreichbar (Brücke {b is not None}, ComfyUI {c is not None})"
    leer = not b.get("laeuft") and not b.get("wartet") and not c.get("queue_running") and not c.get("queue_pending")
    return leer, f"Brücke läuft={bool(b.get('laeuft'))} wartet={len(b.get('wartet') or [])}, ComfyUI läuft=" \
                 f"{len(c.get('queue_running') or [])} wartet={len(c.get('queue_pending') or [])}"


def andere_portfolio_prozesse():
    """Eigene portfolio.py/ablauf.py-Prozesse außer diesem (gegen Doppelläufe)."""
    r = subprocess.run(["pgrep", "-u", str(os.getuid()), "-a", "python3"], capture_output=True, text=True)
    eigen = {os.getpid(), os.getppid()}
    return [z for z in r.stdout.strip().splitlines()
            if z and int(z.split()[0]) not in eigen and ("portfolio.py" in z or "portfolio-auto/ablauf.py" in z)]


# ---------------------------------------------------------------- Aufträge über die eigene Brücke
import threading  # noqa: E402


def temperaturen():
    k = karte()
    t = {}
    for lab in glob.glob((k or "/nonexistent") + "/hwmon/hwmon*/temp*_label"):
        try:
            t[open(lab).read().strip()] = rd(lab.replace("_label", "_input")) / 1000
        except OSError:
            pass
    return t


def ram_frei_gb():
    for zeile in open("/proc/meminfo"):
        if zeile.startswith("MemAvailable"):
            return int(zeile.split()[1]) / 2**20
    return 0


def rufe(methode, weg, daten=None, timeout=120):
    """Brücke: JSON hin, JSON zurück (der Auftrag geht als Datei, nie in der Befehlszeile)."""
    args = ["-X", methode, "-m", str(timeout)]
    if daten is not None:
        tmp = pfad(f".post-{os.getpid()}.json")
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(daten, fh, ensure_ascii=False)
        args += ["-H", "Content-Type: application/json", "--data-binary", "@" + tmp]
    roh = frag(BRUECKE + weg, *args, timeout=timeout + 30)
    try:
        return json.loads(roh or "{}")
    except ValueError:
        return {"roh": roh[:500]}


def laden(url, ziel):
    """Ergebnis der Brücke als Datei speichern – nie eine vorhandene Datei überschreiben."""
    basis, endung = os.path.splitext(ziel)
    n = 2
    while os.path.exists(ziel):
        ziel = f"{basis} ({n}){endung}"
        n += 1
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    # 28.11.2026: /files/ gibt die Brücke nur mit Studio-Cookie heraus, der Schlüssel reicht nicht – bis dahin landete
    # {"detail": "Kein Zugang"} als .png im Ordner. Eigene Ergebnisse liegen ohnehin hier: direkt von der Platte kopieren.
    weg = unquote(urlparse(url or "").path)
    if weg.startswith("/files/"):
        quelle = os.path.realpath(os.path.join(COMFY_AUSGABE, weg[len("/files/"):]))
        if quelle.startswith(COMFY_AUSGABE + os.sep) and os.path.isfile(quelle):
            shutil.copy2(quelle, ziel)
    else:
        frag(url, "-o", ziel, "-m", "300", timeout=330)
    if os.path.isfile(ziel):
        with open(ziel, "rb") as fh:
            kopf = fh.read(16)
        if not kopf or kopf.lstrip().startswith(b"{") or kopf.lstrip().startswith(b"<"):
            log("laden.log", "kein Bild (Fehlerantwort) verworfen:", url, kopf[:60])
            os.remove(ziel)  # die Fehlerantwort, keine Ergebnisdatei
    return ziel if os.path.isfile(ziel) and os.path.getsize(ziel) > 0 else None


def comfy_leeren():
    """Eigenes ComfyUI (ki-comfyui, 8191) gibt seine geladenen Modelle ab – wie es die Brücke selbst tut."""
    frag(COMFY + "/free", "-X", "POST", "-H", "Content-Type: application/json",
         "--data-binary", '{"unload_models": true, "free_memory": true}', "-m", "60", timeout=90)


def notbremse(logdatei, abbruch_weg=None):
    """Eigenen Auftrag SOFORT von der Karte nehmen (28.11.2026: nach einem Abbruch über die Brücke rechnete ComfyUI
    den Wan-Schritt weiter, während KI_User schon 21 GB hielt – zwei Programme auf der Karte = Absturzmuster).
    Brücke abbrechen → ComfyUI unterbrechen und leeren → nach 20 s noch Speicher belegt: eigenes ComfyUI neu starten."""
    if abbruch_weg:
        rufe("POST", abbruch_weg, {})
    frag(COMFY + "/interrupt", "-X", "POST", "-m", "15", timeout=30)
    comfy_leeren()
    ende = time.time() + 20
    while time.time() < ende:
        if sum(gb for _p, konto, gb in gpu_prozesse() if konto != FREMDES_KONTO) < 1.0:
            log(logdatei, "Notbremse: eigene Karte frei")
            return
        time.sleep(2)
    subprocess.run(["systemctl", "--user", "restart", "ki-comfyui"], timeout=120)
    log(logdatei, "Notbremse: eigenes ComfyUI neu gestartet (gab den Grafikspeicher nicht frei)")


def karte_allein(logdatei, rest_gb=4.5, warte_s=120):  # 29.11.: Anzeige + Leerlauf ~3,2 GB
    """Nur EIN Programm auf der Karte (28.11.2026): beide Abstürze von kiste (27.11. 13:42, 28.11. 02:40) kamen, als
    zwei Prozesse gleichzeitig Grafikspeicher hielten (fremder Prozess + großes Bildmodell; ComfyUI mit FLUX + Blender).
    Vor Blender und 3D gibt ComfyUI deshalb alles ab, und es geht erst weiter, wenn die Karte fast leer ist."""
    tg = tag_grund()
    if tg:
        log(logdatei, f"{tg} – Auftrag übersprungen")
        return False
    comfy_leeren()
    ende = time.time() + warte_s
    while time.time() < ende:
        benutzt = vram()[0]
        if benutzt < rest_gb:
            return True
        time.sleep(3)
    log(logdatei, f"Karte nicht leer geworden ({vram()[0]:.1f} GB belegt, Prozesse {gpu_prozesse()}) – Auftrag übersprungen")
    return False


PUFFER_GB = float(os.environ.get("PA_PUFFER_GB", "4"))  # 29.11.: Hendrik „Puffer kleiner, 4 GB“ (vorher 8)


def eigener_vram_gb():
    return round(sum(gb for _, konto, gb in gpu_prozesse() if konto == os.environ.get("USER", "hendrik4k")), 1)


def sicher(bedarf_gb, warte_max_s, logdatei, eigenes_zaehlt_frei=False):
    """Vor jedem Auftrag: Hendriks Tag (24-h-Rhythmus), keine fremde Last, KI_User rechnet nicht, genug freier VRAM (Bedarf + PUFFER_GB),
    Hotspot < 90 °C, RAM frei, eigene Warteschlangen leer. (True, Werte) oder nach warte_max_s (False, Grund)."""
    ende, grund = time.time() + warte_max_s, ""
    while True:
        vorher = cpu_sekunden(FREMDES_KONTO)
        time.sleep(20)
        nachher = cpu_sekunden(FREMDES_KONTO)
        ki_cpu = sum(t - vorher.get(p, 0) for p, t in nachher.items() if t >= vorher.get(p, 0))
        benutzt, gesamt = vram()
        t = temperaturen()
        leer, wtext = warteschlangen()
        g_ = []
        if gpu_last() >= 30:
            g_.append(f"GPU {gpu_last()}%")
        if ki_cpu >= 2:
            g_.append(f"KI_User rechnet ({ki_cpu} s CPU in 20 s)")
        tg = tag_grund()
        if tg:
            g_.append(tg)
        elif fremd_vram_gb() >= 1:  # an Hendriks Tag stört nur ein KI_User-Prozess, der Speicher hält
            g_.append(f"KI_User hält {fremd_vram_gb()} GB auf der Karte")
        if eigenes_zaehlt_frei:  # gleiches Modell wie eben: was unser ComfyUI hält, wird wiederverwendet
            benutzt -= eigener_vram_gb()
        if gesamt - benutzt < bedarf_gb + PUFFER_GB:
            g_.append(f"VRAM frei {gesamt - benutzt:.1f} GB < {bedarf_gb + PUFFER_GB} GB")
        if t.get("junction", 0) >= 90 or t.get("mem", 0) >= 92:
            g_.append(f"zu warm {t}")
        if ram_frei_gb() < 20:
            g_.append(f"RAM frei {ram_frei_gb():.0f} GB")
        if not leer:
            g_.append(wtext)
        if not g_:
            return True, {"vram_frei_gb": round(gesamt - benutzt, 1), "temperaturen": t, "ram_frei_gb": round(ram_frei_gb())}
        grund = "; ".join(g_)
        if time.time() > ende:
            return False, grund
        log(logdatei, "WARTE vor Auftrag:", grund)
        time.sleep(40)


class Messung(threading.Thread):
    """Während eines Auftrags jede Sekunde: VRAM-Spitze, GPU-Last, Temperaturen; ab Hotspot 104 °C → zu_heiss."""

    def __init__(self):
        super().__init__(daemon=True)
        self.halt = False
        self.vram_max = 0.0
        self.last_summe = self.n = 0
        self.tmax = {}
        self.zu_heiss = False
        # Absturzschutz (28.11.2026, nach dem Absturz vom 27.11. 13:42, 1,5 min nach dem Start eines großen Bildmodells):
        # KI_User greift wieder auf die Karte zu oder der Arbeitsspeicher wird knapp → sofort abbrechen,
        # damit nie zwei große Prozesse gleichzeitig um VRAM/RAM kämpfen. fremd = Grund oder None.
        self.fremd = None
        self.fremd_start = fremd_vram_gb()

    def run(self):
        while not self.halt:
            self.vram_max = max(self.vram_max, vram()[0])
            self.last_summe += gpu_last()
            self.n += 1
            for k_, v in temperaturen().items():
                self.tmax[k_] = max(self.tmax.get(k_, 0), v)
                if (k_ == "junction" and v >= 104) or (k_ == "mem" and v >= 100):
                    self.zu_heiss = True
            if self.n % 2 == 0 and not self.fremd:
                fv, ram = fremd_vram_gb(), ram_frei_gb()
                if fv > self.fremd_start + GRENZE_FREMD_ZUWACHS_GB:
                    self.fremd = f"KI_User belegt wieder Grafikspeicher ({self.fremd_start:.1f} → {fv:.1f} GB)"
                elif ram < GRENZE_RAM_NOT_GB:
                    self.fremd = f"Arbeitsspeicher knapp ({ram:.0f} GB frei)"
            time.sleep(1)

    def werte(self):
        return {"vram_spitze_gb": round(self.vram_max, 1), "gpu_last_mittel": round(self.last_summe / max(self.n, 1)),
                "temperatur_max": self.tmax, "zu_heiss": self.zu_heiss}
