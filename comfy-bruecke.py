#!/usr/bin/env python3
"""Brücke zwischen dem KI-Studio (studio/, Next.js) und den lokalen Werkzeugen.

KI-Studio · © 2026 Hendrik Göpel (Hendrik4K) · entwickelt mit Claude (Anthropic) · siehe URHEBER.md

Ursprünglich als Ersatz für Higgsfields Cloud-API gebaut (daher HF_API_BASE_URL und /requests/<id>/…);
heute verteilt sie alle Aufträge des Studios auf ComfyUI (8188), Ollama (11434), Blender und eigene
Python-Umgebungen – mit einer gemeinsamen Warteschlange für die Grafikkarte (render_queue).

Die wichtigsten Wege (vollständige Liste: ARCHITEKTUR.md im Projektordner, Weiche: class Handler unten):
  POST /local/<modell>              Auftrag annehmen  -> ComfyUI /prompt (Werkzeuge: /local/tool/<name>)
  GET  /requests/<id>/status        Fortschritt       -> ComfyUI /queue + /history
  POST /requests/<id>/cancel        Abbrechen         -> ComfyUI /queue delete bzw. /interrupt
  GET  /files/<pfad>                fertige Bilder aus ComfyUI/output ausliefern
  GET  /local/queue                 die Warteschlange für die Grafikkarte
  POST /local/code/<modell>         Code-Auftrag      -> Ollama /api/chat, Ergebnis als HTML-Seite
  POST /labor/<modell>              Auftrag für den Labor-PC "kiste" (W7900, 48 GB) -> dessen Studio-ComfyUI
                                    über den Tunnel aus labor-verbindung.sh; Ergebnisse werden per /view abgeholt
  /local/vocals, /local/musik, /local/3d, /local/modell, /local/kleidung3d, /local/pattern …
                                    eigene Aufträge je Bereich, Stand unter /local/<bereich>/<id>

Läuft nur auf 127.0.0.1, ist also von außen nicht erreichbar.
"""
import base64
import hashlib
import hmac
import html
import http.client
import http.cookies
import io
import json
import math
import mimetypes
import os
import pathlib
import queue
import random
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlencode, urlparse

# Adressen: Standard ist Hendriks PC; das Studio auf kiste setzt sie über Umgebungsvariablen (kiste/systemd-kiste)
HOST, PORT = os.environ.get("KI_HOST", "127.0.0.1"), int(os.environ.get("KI_PORT", "8189"))
LOCAL_HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}  # erlaubte Host-Kopfzeilen (gegen DNS-Rebinding)
COMFY = os.environ.get("KI_COMFY", "http://127.0.0.1:8188")
OLLAMA = os.environ.get("KI_OLLAMA", "http://127.0.0.1:11434")
# Urheber – steht im Startprotokoll, in jeder Antwort (X-KI-Studio), in Bildern, Mappen und Prüfberichten
URHEBER = "KI-Studio von Hendrik Göpel (Hendrik4K), entwickelt mit Claude (Anthropic)"
URHEBER_ASCII = "KI-Studio by Hendrik Goepel (Hendrik4K), built with Claude (Anthropic)"
STUDIO_DIR = os.path.join(os.path.expanduser("~"), "ki-studio")
DATA_FILE = os.path.join(STUDIO_DIR, "studio-daten.json")
RESULTS_DIR = os.path.join(STUDIO_DIR, "Ergebnisse")
# Standort: "pc" (Hendriks PC, Labor-PC über den Tunnel) oder "kiste" (die Brücke läuft am Labor-PC selbst:
# "(Labor)"-Aufträge gehen direkt an das Studio-ComfyUI, lokale Modelle gibt es dort nicht)
STANDORT = os.environ.get("KI_STANDORT", "pc")
ON_KISTE = STANDORT == "kiste"
# „ki-kiste“ (seit 18.11.2026): Hendriks eigenes Konto auf kiste – ein vollständiges Studio mit eigenem ComfyUI und
# Ollama auf 127.0.0.2; die großen „(Labor)“-Modelle rechnen dort direkt, ohne Tunnel (kiste/LIESMICH.md)
KI_KISTE = STANDORT == "ki-kiste"
COMFY_DIR = os.path.expanduser("~/studio-comfy/ComfyUI") if ON_KISTE else os.path.join(STUDIO_DIR, "ComfyUI")
OUTPUT_DIR = os.path.realpath(os.path.join(COMFY_DIR, "output"))
CODE_DIR = os.path.join(OUTPUT_DIR, "studio", "code")
# Labor-PC: Tunnel 127.0.0.1:8288 -> kiste 127.0.0.1:8190 (Studio-ComfyUI in ~/studio-comfy); an kiste direkt
LABOR = "http://127.0.0.1:8190" if ON_KISTE else "http://127.0.0.1:8288"
LABOR_SCRIPT = (os.path.expanduser("~/studio-comfy/labor-dienst.sh") if ON_KISTE
                else os.path.join(STUDIO_DIR, "labor-verbindung.sh"))
LABOR_VON = "KI-Studio an kiste" if ON_KISTE else "Hendrik"
LABOR_SUBFOLDER = "studio/labor"
if KI_KISTE:
    LABOR = COMFY  # die 48-GB-Karte ist hier: „(Labor)“-Aufträge gehen an das eigene ComfyUI
STUDIO_ORIGINS = ({o.strip() for o in os.environ.get("KI_STUDIO_ORIGINS", "").split(",") if o.strip()}
                  or {"http://localhost:3000", "http://127.0.0.1:3000"})


def _zugang_lesen():
    """kiste ist ein Mehrbenutzer-PC: jedes Konto erreicht 127.0.0.x. Dort (KI_ZUGANG_DATEI gesetzt) nimmt die Brücke
    Aufträge nur mit dem Schlüssel an (das Studio schickt ihn mit), Dateien nur mit dem signierten Studio-Cookie."""
    pfad = os.environ.get("KI_ZUGANG_DATEI")
    if not pfad:
        return None
    try:
        with open(pfad) as fh:
            wert = fh.read().strip()
    except OSError:
        wert = ""
    if len(wert) < 32:
        sys.exit("KI_ZUGANG_DATEI ist gesetzt, aber ohne gültigen Schlüssel – die Brücke startet nicht ungeschützt.")
    return wert


ZUGANG = _zugang_lesen()
if KI_KISTE and (urlparse(COMFY).port == 8188 or urlparse(OLLAMA).port == 11434):
    sys.exit("Auf kiste gehören ComfyUI 8188 und Ollama 11434 anderen Nutzern – KI_COMFY/KI_OLLAMA prüfen.")

# Wan 2.2 5B: Breite/Höhe Vielfache von 32, Bildanzahl 4n+1 bei 24 Bildern pro Sekunde
WAN_SIZES = {  # Vielfache von 32 (Wan 2.2 5B: VAE 16 × Patch 2)
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "4:3": (1024, 768), "3:4": (768, 1024),
             "1:1": (960, 960)},
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "4:3": (640, 480), "3:4": (480, 640), "1:1": (640, 640)},
}
def wan_size(aspect, base):
    """Ein eigenes Seitenverhältnis („21:9“): dieselbe Fläche wie 16:9 dieser Auflösung, Vielfache von 32."""
    try:
        w, h = (float(x) for x in str(aspect).split(":"))
        ratio = min(max(w / h, 0.25), 4.0)
    except (ValueError, ZeroDivisionError):
        return base
    area = base[0] * base[1]
    width = (area * ratio) ** 0.5
    return int(round(width / 32)) * 32, int(round(width / ratio / 32)) * 32


def video_decode(samples, vae, resolution):
    """Latent → Bilder. Bei 720p in 512er-Kacheln: in einem Rutsch wollte die Wan-VAE am 4.11.2026 18,6 GB –
    mehr als die 16-GB-Karte hat, auch ComfyUIs eigener Kachel-Versuch scheiterte. 480p passt am Stück.
    Nur räumlich kacheln, nicht zeitlich: In 32er-Zeitblöcken entstanden ab dem zweiten Block blaue Flecken
    (NOPAL-Clips 16.11.2026, Flecken jeweils ab Bild 27–50); 128 deckt ein 5-Sekunden-Video (121 Bilder) ganz ab."""
    if resolution == "720p":
        return {"class_type": "VAEDecodeTiled", "inputs": {"samples": samples, "vae": vae, "tile_size": 512,
                                                           "overlap": 64, "temporal_size": 128,
                                                           "temporal_overlap": 8}}
    return {"class_type": "VAEDecode", "inputs": {"samples": samples, "vae": vae}}


WAN_FILES = {
    "diffusion_models": "wan2.2_ti2v_5B_fp16.safetensors",
    "text_encoders": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "vae": "wan2.2_vae.safetensors",
}
# Negativ-Text aus der offiziellen ComfyUI-Vorlage (Wan wurde auf chinesischen Texten trainiert)
WAN_NEGATIVE = ("色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，"
                "低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，"
                "毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走")
VIDEO_EXTENSIONS = (".mp4", ".webm", ".mkv")

canceled = set()

# Hochgeladenes Arbeitsmaterial (Bilder/Videos für Abläufe): liegt in ComfyUI/output/studio/arbeitsmaterial,
# als harter Link zusätzlich in Ergebnisse/KI-Arbeitsmaterial
UPLOAD_TYPES = {"image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png", "image/webp": ".webp",
                "image/gif": ".gif", "video/mp4": ".mp4", "audio/wav": ".wav", "audio/x-wav": ".wav",
                # Stimmproben für Vocals: auch MP3, M4A, OGG, FLAC, eine Aufnahme aus dem Browser (WebM) oder ein
                # Handyvideo (MOV)
                "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/ogg": ".ogg",
                "audio/flac": ".flac", "audio/webm": ".webm", "video/webm": ".webm", "video/quicktime": ".mov"}
UPLOAD_SUBFOLDER = "studio/arbeitsmaterial"
MAX_UPLOAD = 2 * 1024 ** 3
upload_tickets = {}  # Kennung -> (Dateiname, Inhaltstyp, gültig bis)


CODE_SEITE = re.compile(r"^/files/studio/code/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/")


class ComfyDown(Exception):
    pass


class LaborDown(Exception):
    pass


def comfy(method, path, body=None, base=COMFY):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            text = resp.read().decode()
            answer = json.loads(text) if text else None
    except urllib.error.HTTPError as err:
        raise ValueError(err.read().decode(errors="replace")[:500]) from err
    except (urllib.error.URLError, ConnectionError, TimeoutError) as err:
        raise ComfyDown() from err
    # „ComfyUI-Rohform“ in der Werkstatt: jeden Auftrag merken, den ComfyUI wirklich angenommen hat
    if method == "POST" and path == "/prompt" and base == COMFY and isinstance(body, dict):
        remember_sent(body.get("prompt"))
    return answer


def port_besitzer(host, port):
    """uid des Prozesses, der auf host:port lauscht (/proc/net/tcp), oder None."""
    try:
        adresse = socket.inet_aton(host)[::-1].hex().upper() + f":{port:04X}"
        with open("/proc/net/tcp") as fh:
            next(fh)
            for zeile in fh:
                teile = zeile.split()
                if teile[1] == adresse and teile[3] == "0A":  # 0A = LISTEN
                    return int(teile[7])
    except (OSError, ValueError, StopIteration):
        pass
    return None


class KisteZugang(urllib.request.BaseHandler):
    """kiste: Bevor die Brücke ComfyUI oder Ollama etwas schickt, prüft sie, dass der Port wirklich diesem Konto
    gehört (ein anderes Konto könnte ihn sonst vorher belegt haben); ComfyUI bekommt den Schlüssel mit."""
    handler_order = 100

    def __init__(self):
        self.dienste = {urlparse(url).netloc: url == COMFY for url in (COMFY, OLLAMA)}
        self.geprueft = {}

    def http_request(self, req):
        ziel = req.host
        if ziel in self.dienste:
            if time.time() - self.geprueft.get(ziel, 0) > 30:
                host, _, port = ziel.rpartition(":")
                besitzer = port_besitzer(host, int(port))
                if besitzer is not None and besitzer != os.getuid():
                    raise urllib.error.URLError(f"Port {ziel} gehört einem anderen Konto")
                if besitzer is not None:
                    self.geprueft[ziel] = time.time()
            if self.dienste[ziel]:
                req.add_unredirected_header("X-KI-Zugang", ZUGANG)
        return req


if KI_KISTE and ZUGANG:
    urllib.request.install_opener(urllib.request.build_opener(KisteZugang()))


def comfy_entry(prompt_id, lost):
    """Ein Blick in ComfyUIs Verlauf: der fertige Eintrag oder None, solange der Auftrag noch wartet oder rechnet.
    Steht er weder im Verlauf noch in der Warteschlange – ComfyUI wurde neu gestartet, oder ein Abbruch hat ihn aus
    der Warteschlange genommen –, käme er nie mehr: lost (Liste mit einem Zähler) zählt das mit, nach drei Blicken
    in Folge gibt es einen ValueError statt einer endlosen Schleife."""
    entry = (comfy("GET", f"/history/{prompt_id}") or {}).get(prompt_id)
    if entry:
        return entry
    queue = comfy("GET", "/queue") or {}
    if prompt_id in {item[1] for key in ("queue_running", "queue_pending") for item in queue.get(key) or []
                     if len(item) > 1}:
        lost[0] = 0
        return None
    entry = (comfy("GET", f"/history/{prompt_id}") or {}).get(prompt_id)  # gerade zwischen den Blicken fertig?
    if entry:
        return entry
    lost[0] += 1
    if lost[0] >= 3:
        raise ValueError("ComfyUI kennt den Auftrag nicht mehr (neu gestartet oder abgebrochen).")
    return None

def wan_workflow(body, model_file=None):
    files = {**WAN_FILES, "diffusion_models": model_file} if model_file else WAN_FILES
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, was im Video passieren soll.")
    missing = [name for folder, name in files.items()
               if not os.path.exists(os.path.join(COMFY_DIR, "models", folder, name))]
    if missing:
        raise ValueError("Für Wan 2.2 fehlen noch Modelldateien: " + ", ".join(missing))
    tune = tuning(body, 20, 5.0, "uni_pc", shift=8.0)
    sizes = WAN_SIZES.get(str(body.get("resolution")), WAN_SIZES["720p"])
    start = body.get("start_image_url")  # TI2V: ein Startbild macht daraus Bild zu Video
    aspect = str(body.get("aspect_ratio"))
    if aspect == "auto":  # nach dem Startbild: hoch, quer oder quadratisch
        aspect = "16:9"
        path = url_to_path(start) if start else None
        if path:
            from PIL import Image
            with Image.open(path) as im:
                w, h = im.size
            aspect = "9:16" if h > 1.2 * w else "16:9" if w > 1.2 * h else "1:1"
    width, height = sizes.get(aspect) or wan_size(aspect, sizes["16:9"])
    seconds = max(1, min(int(body.get("duration") or 5), 5))
    latent = {"vae": ["3", 0], "width": width, "height": height, "length": 24 * seconds + 1, "batch_size": 1}
    loader = {}
    if start:
        loader["12"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(start, False)}}
        latent["start_image"] = ["12", 0]
    return {
        **loader,
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": files["diffusion_models"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_FILES["text_encoders"], "type": "wan", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_FILES["vae"]}},
        "4": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": tune["shift"]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": WAN_NEGATIVE, "clip": ["2", 0]}},
        "7": {"class_type": "Wan22ImageToVideoLatent", "inputs": latent},
        "8": {"class_type": "KSampler", "inputs": {
            "model": ["4", 0], "positive": ["5", 0], "negative": ["6", 0], "latent_image": ["7", 0],
            "seed": random.randint(0, 2**48), "steps": tune["steps"], "cfg": tune["cfg"],
            "sampler_name": tune["sampler_name"], "scheduler": tune["scheduler"], "denoise": 1.0}},
        # das Wan-Modell vor dem Entpacken ganz von der Karte (ohne „dynamic VRAM“ blieben 6 GB liegen)
        "13": {"class_type": "KIStudioSpeicherFreigeben", "inputs": {"samples": ["8", 0]}},
        "9": video_decode(["13", 0], ["3", 0], body.get("resolution")),
        "10": {"class_type": "CreateVideo", "inputs": {"images": ["9", 0], "fps": 24.0}},
        "11": {"class_type": "SaveVideo", "inputs": {"video": ["10", 0], "filename_prefix": "studio/wan", "format": "mp4"}},
    }


# Start- und Endframe: Wan 2.2 Fun Inpaint 5B (offizielle ComfyUI-Vorlage „Wan 2.2 5B Fun Inpaint“) rechnet das
# Video zwischen zwei Bildern. Mehrere Bilder ergeben eine Kette: jedes Endbild ist das Startbild des nächsten
# Abschnitts. Jeder Abschnitt ist ein eigener ComfyUI-Auftrag mit frisch geladenem Modell – mehrere Abschnitte in
# einem Auftrag lieferten auf der AMD-Karte ab dem zweiten nur Rauschen oder Schwarz (getestet am 3.11.2026).
# Danach hängt ffmpeg die Stücke aneinander (das doppelte Bild an jeder Naht fällt weg). Text-Encoder und VAE
# teilt es sich mit Wan 2.2 5B.
KEYFRAME_MODEL = "wan2.2_fun_inpaint_5B_bf16.safetensors"
KEYFRAMES_MAX = 10


def wan_keyframes_workflow(body):
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, was zwischen den Bildern passieren soll.")
    frames = [url for url in body.get("keyframe_urls") or [] if url][:KEYFRAMES_MAX]
    if len(frames) < 2:
        raise ValueError("Für Start- und Endframe brauchst du mindestens zwei Bilder.")
    require_files([("diffusion_models", KEYFRAME_MODEL), ("text_encoders", WAN_FILES["text_encoders"]),
                   ("vae", WAN_FILES["vae"])], "Start- und Endframe")
    tune = tuning(body, 20, 6.0, "uni_pc", shift=8.0)
    sizes = WAN_SIZES.get(str(body.get("resolution")), WAN_SIZES["480p"])
    aspect = str(body.get("aspect_ratio"))
    if aspect not in sizes:  # "auto": nach dem ersten Bild
        path = url_to_path(frames[0])
        aspect = "16:9"
        if path:
            from PIL import Image
            with Image.open(path) as im:
                w, h = im.size
            aspect = "9:16" if h > 1.2 * w else "16:9" if w > 1.2 * h else "1:1"
    width, height = sizes[aspect]
    seconds = max(1, min(int(body.get("duration") or 3), 5))
    length = 24 * seconds + 1
    graph = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": KEYFRAME_MODEL, "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_FILES["text_encoders"], "type": "wan", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_FILES["vae"]}},
        "4": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": tune["shift"]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": WAN_NEGATIVE, "clip": ["2", 0]}},
    }
    for i, url in enumerate(frames):
        graph[f"bild{i}"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, False)}}
    joined = None
    seed = random.randint(0, 2**48)
    for i in range(len(frames) - 1):
        graph[f"abschnitt{i}"] = {"class_type": "WanFunInpaintToVideo", "inputs": {
            "positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": width, "height": height,
            "length": length, "batch_size": 1, "start_image": [f"bild{i}", 0], "end_image": [f"bild{i + 1}", 0]}}
        graph[f"rechnen{i}"] = {"class_type": "KSampler", "inputs": {
            "model": ["4", 0], "positive": [f"abschnitt{i}", 0], "negative": [f"abschnitt{i}", 1],
            "latent_image": [f"abschnitt{i}", 2], "seed": seed + i, "steps": tune["steps"], "cfg": tune["cfg"],
            "sampler_name": tune["sampler_name"], "scheduler": tune["scheduler"], "denoise": 1.0}}
        graph[f"frei{i}"] = {"class_type": "KIStudioSpeicherFreigeben", "inputs": {"samples": [f"rechnen{i}", 0]}}
        graph[f"bilder{i}"] = video_decode([f"frei{i}", 0], ["3", 0], body.get("resolution"))
        if joined is None:
            joined = [f"bilder{i}", 0]
            continue
        # das erste Bild eines Abschnitts ist das letzte des vorigen
        graph[f"ohne_naht{i}"] = {"class_type": "ImageFromBatch", "inputs": {
            "image": [f"bilder{i}", 0], "batch_index": 1, "length": length - 1}}
        graph[f"kette{i}"] = {"class_type": "ImageBatch", "inputs": {"image1": joined, "image2": [f"ohne_naht{i}", 0]}}
        joined = [f"kette{i}", 0]
    graph["video"] = {"class_type": "CreateVideo", "inputs": {"images": joined, "fps": 24.0}}
    graph["speichern"] = {"class_type": "SaveVideo", "inputs": {"video": ["video", 0], "filename_prefix": "studio/wan_kette",
                                                               "format": "mp4"}}
    return graph


chain_jobs = {}  # Kennung im Studio → Stand einer Bilderkette


def enqueue_keyframes(model, body):
    frames = [url for url in body.get("keyframe_urls") or [] if url][:KEYFRAMES_MAX]
    wan_keyframes_workflow({**body, "keyframe_urls": frames[:2]})  # prüft Text, Bilder und Modelldateien vorab
    request_id = str(uuid.uuid4())
    if body.get("_besitzer") == VIDEO01:
        VIDEO01_IDS.add(request_id)
    chain_jobs[request_id] = {"status": "queued"}
    with render_lock:
        render_queue.append({"id": request_id, "model": model, "body": body,
                             "run": lambda job: run_keyframes(job, frames)})
        render_lock.notify_all()
    return request_id


def run_keyframes(job, frames):
    """Abschnitt für Abschnitt rechnen, jeder frisch geladen, dann aneinanderhängen."""
    state = chain_jobs[job["id"]]
    body = job["body"]
    if str(body.get("aspect_ratio")) not in WAN_SIZES.get(str(body.get("resolution")), WAN_SIZES["480p"]):
        # „auto“: das Format einmal nach dem ersten Bild für alle Abschnitte – sonst hätte jeder Abschnitt das
        # Format seines eigenen Startbilds, und ffmpeg könnte quer und hoch am Ende nicht zusammenfügen
        path = url_to_path(frames[0])
        body["aspect_ratio"] = "16:9"
        if path:
            from PIL import Image
            with Image.open(path) as im:
                w, h = im.size
            body["aspect_ratio"] = "9:16" if h > 1.2 * w else "16:9" if w > 1.2 * h else "1:1"
    translate_prompt(job["model"], body)
    parts = len(frames) - 1
    key = f"kette-abschnitt|{body.get('resolution') or '480p'}|{body.get('duration') or 3}"
    per_part = (load_durations().get(key) or [None])[0] or 120
    with render_lock:
        render_running.update(schaetzung=per_part * parts)
    state["status"] = "in_progress"
    pieces = []
    try:
        for i in range(parts):
            if job["id"] in canceled:
                state["status"] = "canceled"
                return
            started = time.time()
            comfy("POST", "/free", {"unload_models": True, "free_memory": True})
            free_ollama_vram()
            workflow = numbered(wan_keyframes_workflow({**body, "keyframe_urls": frames[i:i + 2]}))
            prompt_id = comfy("POST", "/prompt", {"prompt": workflow})["prompt_id"]
            with render_lock:
                render_ids[job["id"]] = prompt_id
            lost = [0]
            while True:
                entry = comfy_entry(prompt_id, lost)
                if entry:
                    break
                time.sleep(1)
            if job["id"] in canceled:
                state["status"] = "canceled"
                return
            if (entry.get("status") or {}).get("status_str") != "success":
                messages = (entry.get("status") or {}).get("messages", [])
                detail = next((m[1].get("exception_message") for m in messages if m[0] == "execution_error"), None)
                raise ValueError(f"Abschnitt {i + 1}: ComfyUI-Fehler: {detail or 'unbekannt'}")
            files = [item for node in (entry.get("outputs") or {}).values() for item in node.get("images", [])
                     if item.get("type") == "output"]
            if not files:
                raise ValueError(f"Abschnitt {i + 1} kam ohne Video zurück.")
            pieces.append(os.path.join(OUTPUT_DIR, files[0].get("subfolder") or "", files[0]["filename"]))
            remember_duration(key, time.time() - started)
        os.makedirs(os.path.join(OUTPUT_DIR, "studio"), exist_ok=True)
        out = os.path.join(OUTPUT_DIR, "studio", f"wan_kette_{time.strftime('%Y-%m-%d_%H-%M-%S')}.mp4")
        if len(pieces) == 1:
            shutil.move(pieces[0], out)
        else:
            # ab dem zweiten Stück das erste Bild weglassen: es ist das letzte des vorigen
            chains = ["[0:v]setpts=PTS-STARTPTS[v0]"] + [
                f"[{i}:v]trim=start_frame=1,setpts=PTS-STARTPTS[v{i}]" for i in range(1, len(pieces))]
            joined = "".join(f"[v{i}]" for i in range(len(pieces)))
            graph = ";".join(chains) + f";{joined}concat=n={len(pieces)}:v=1:a=0[out]"
            args = ["ffmpeg", "-v", "error", "-y"]
            for piece in pieces:
                args += ["-i", piece]
            args += ["-filter_complex", graph, "-map", "[out]", "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p",
                     "-r", "24", out]
            done = subprocess.run(args, capture_output=True, text=True, timeout=600)
            if done.returncode != 0 or not os.path.exists(out):
                raise ValueError("ffmpeg konnte die Abschnitte nicht zusammenfügen: " + done.stderr[-200:])
            for piece in pieces:
                os.remove(piece)
        state.update(status="completed", url=pattern_link(out))
    except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
        state.update(status="failed", fehler=str(err)[:500])
        print(f"[bruecke] Bilderkette {job['id']} gescheitert: {err}", flush=True)


def chain_status(request_id):
    state = chain_jobs.get(request_id)
    if state is None:
        return None
    if state["status"] == "queued":
        with render_lock:
            place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
        if place is None and request_id in canceled:
            # noch wartend abgebrochen: cancel() nahm ihn nur aus der Warteschlange, der Worker sieht ihn nie
            state["status"] = "canceled"
            return {"request_id": request_id, "status": "canceled"}
        return {"request_id": request_id, "status": "queued", "position": (place or 0) + 1}
    if state["status"] == "completed":
        if state.get("art") == "shot-blatt":  # Shot-Planer: das Blatt und je Platz die KI-Bilder
            return {"request_id": request_id, "status": "completed", "url": state["url"],
                    "images": [{"url": state["url"]}], "felder": state.get("felder") or [],
                    "projekt": state.get("projekt"), "ablage": state.get("ablage")}
        return {"request_id": request_id, "status": "completed", "video": {"url": state["url"]}}
    if state["status"] == "failed":
        return {"request_id": request_id, "status": "failed", "error": {"detail": state.get("fehler")}}
    return {"request_id": request_id, "status": state["status"],
            **({"schritt": state["schritt"]} if state.get("schritt") else {})}


# --- Vivix (Cloud-API, Hendrik 08.12.2026) ---------------------------------------------------------------------
# Rechnet NICHT auf diesem PC: die Brücke lädt Start-/End-/Referenzbilder zu Vivix hoch, gibt den Auftrag ab, fragt
# nach und holt das fertige MP4 nach output/studio. Kostet echtes Guthaben (W-Credits für W1.2, A-Credits für A1).
# Der Schlüssel liegt nur in ~/.config/ki-studio/vivix-api-key (0600), nie im Repo, nie in einer Antwort.
VIVIX_API = "https://api.vivix.ai"
VIVIX_SCHLUESSEL = os.path.join(os.path.expanduser("~"), ".config", "ki-studio", "vivix-api-key")
VIVIX_W_MODELLE = ("vivix-w1.2", "vivix-w1.2-auto", "vivix-w1.2-fast", "vivix-w1.2-ultrafast")
VIVIX_FORMATE = ("16:9", "9:16", "1:1", "4:3", "3:4")
vivix_jobs = {}  # Kennung im Studio → Stand (wie chain_jobs)
vivix_guthaben_cache = {"zeit": 0.0, "wert": None}


def vivix_schluessel():
    try:
        fd = os.open(VIVIX_SCHLUESSEL, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        return ""
    with os.fdopen(fd) as fh:
        return fh.read().strip()


class VivixFehler(ValueError):
    def __init__(self, text, code=None):
        super().__init__(text)
        self.code = code


def vivix_anfrage(methode, pfad, daten=None, roh=None, typ=None, zeit=60):
    schluessel = vivix_schluessel()
    if not schluessel:
        raise VivixFehler("Kein Vivix-Schlüssel: bitte in ~/.config/ki-studio/vivix-api-key ablegen.")
    kopf = {"Authorization": f"Bearer {schluessel}", "User-Agent": "ki-studio", "Accept": "application/json"}
    if daten is not None:
        roh, typ = json.dumps(daten).encode(), "application/json"
    if typ:
        kopf["Content-Type"] = typ
    anfrage = urllib.request.Request(VIVIX_API + pfad, data=roh, headers=kopf, method=methode)
    try:
        with urllib.request.urlopen(anfrage, timeout=zeit) as antwort:
            inhalt = json.loads(antwort.read() or b"{}")
    except urllib.error.HTTPError as err:
        try:
            inhalt = json.loads(err.read() or b"{}")
        except ValueError:
            inhalt = {}
        if not inhalt.get("code"):
            raise VivixFehler(f"Vivix antwortet mit HTTP {err.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        raise VivixFehler(f"Vivix ist nicht erreichbar: {err}") from None
    if inhalt.get("code") not in (0, None):
        code = inhalt.get("code")
        hinweis = {10003: "Der Vivix-Schlüssel ist ungültig.", 10005: "Das Vivix-Guthaben reicht nicht.",
                   10004: "Das Vivix-Guthaben reicht nicht.", 10008: "Zu viele Anfragen – gleich nochmal.",
                   30001: "Vivix hat den Inhalt abgelehnt (Moderation).",
                   30009: "Vivix hat den Inhalt abgelehnt (gesperrter Inhalt).",
                   30006: "Zu viele Vivix-Aufträge gleichzeitig.", 30008: "Vivix ist gerade ausgelastet.",
                   20004: "Vivix lehnt die Einstellungen ab"}.get(code, "Vivix-Fehler")
        raise VivixFehler(f"{hinweis} ({code}: {str(inhalt.get('message') or '')[:200]})", code)
    return inhalt.get("data") or {}


def vivix_abgeben(stand, pfad, anfrage):
    """Auftrag abgeben; sind alle Vivix-Plätze belegt (30006, Test 08.12.: nur wenige Aufträge gleichzeitig) oder
    ist Vivix ausgelastet, wartet der Auftrag bis zu 20 Minuten auf einen freien Platz statt zu scheitern."""
    while True:
        try:
            return vivix_anfrage("POST", pfad, anfrage)
        except VivixFehler as err:
            if err.code not in (30006, 30008, 10008) or time.time() - stand["start"] > 1200:
                raise
        if stand.get("id") in canceled:
            raise VivixFehler("Abgebrochen, bevor Vivix den Auftrag angenommen hat (kein Guthaben verbraucht).")
        stand["schritt"] = "Wartet auf einen freien Vivix-Platz"
        time.sleep(15)


def vivix_guthaben(frisch=False):
    """Für den Generieren-Knopf: ob ein Schlüssel da ist und was auf beiden Konten liegt (10 s zwischengespeichert)."""
    if not vivix_schluessel():
        return {"schluessel": False}
    jetzt = time.time()
    if not frisch and vivix_guthaben_cache["wert"] and jetzt - vivix_guthaben_cache["zeit"] < 10:
        return vivix_guthaben_cache["wert"]
    try:
        daten = vivix_anfrage("GET", "/v1/balance", zeit=15)
    except VivixFehler as err:
        return {"schluessel": True, "fehler": str(err)}
    wert = {"schluessel": True, **{str(b.get("scope")): b.get("available") for b in daten.get("balances") or []}}
    vivix_guthaben_cache.update(zeit=jetzt, wert=wert)
    return wert


def vivix_schluessel_aendern(daten):
    """Rechner-Menü (Hendrik 08.12.2026): Vivix-Schlüssel löschen oder neu eintragen. Ein neuer Schlüssel wird erst
    bei Vivix geprüft und nur behalten, wenn Vivix ihn kennt. Der Schlüssel geht nie zurück ans Studio."""
    if ON_KISTE:
        raise ValueError("Den Vivix-Schlüssel gibt es nur auf dem PC.")
    vivix_guthaben_cache.update(zeit=0.0, wert=None)
    if daten.get("loeschen") is True:
        try:
            os.unlink(VIVIX_SCHLUESSEL)
        except FileNotFoundError:
            pass
        return {"schluessel": False}
    neu = str(daten.get("schluessel") or "").strip()
    if not 20 <= len(neu) <= 300 or any(not 32 < ord(z) < 127 for z in neu):
        raise ValueError("Das sieht nicht wie ein Vivix-Schlüssel aus (nur Buchstaben, Ziffern und Zeichen, "
                         "keine Leerzeichen).")
    if vivix_schluessel():
        raise ValueError("Es ist schon ein Vivix-Schlüssel eingetragen. Bitte erst den alten löschen.")
    os.makedirs(os.path.dirname(VIVIX_SCHLUESSEL), mode=0o700, exist_ok=True)
    zwischen = VIVIX_SCHLUESSEL + ".neu"
    try:
        os.unlink(zwischen)
    except FileNotFoundError:
        pass
    fd = os.open(zwischen, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write(neu + "\n")
    os.replace(zwischen, VIVIX_SCHLUESSEL)
    stand = vivix_guthaben(frisch=True)
    if "(10003:" in str(stand.get("fehler") or ""):
        os.unlink(VIVIX_SCHLUESSEL)
        vivix_guthaben_cache.update(zeit=0.0, wert=None)
        raise ValueError("Vivix kennt diesen Schlüssel nicht. Es wurde nichts gespeichert.")
    return stand


def vivix_hochladen(url, art="images"):
    """Eine Datei der Brücke (…/files/…) zu Vivix hochladen; zurück kommt die öffentliche Vivix-Adresse."""
    pfad = url_to_path(url)
    if not pfad:
        raise VivixFehler("Ein Bild für Vivix liegt nicht im Studio (nur hochgeladene oder erzeugte Dateien).")
    grenze = uuid.uuid4().hex
    typ = mimetypes.guess_type(pfad)[0] or "application/octet-stream"
    if art == "audios" and typ != "audio/mpeg":  # A1 nimmt nur MP3 (WAV: Fehler 20008 „unsupported media type“)
        fertig = subprocess.run(["ffmpeg", "-v", "error", "-i", pfad, "-vn", "-ac", "1", "-ar", "44100", "-b:a", "128k",
                                 "-f", "mp3", "-"], capture_output=True, timeout=300)
        if fertig.returncode != 0 or not fertig.stdout:
            raise VivixFehler("Die Tonspur ließ sich nicht in MP3 umwandeln: " + fertig.stderr.decode(errors="replace")[-200:])
        inhalt, typ, pfad = fertig.stdout, "audio/mpeg", os.path.splitext(pfad)[0] + ".mp3"
    else:
        with open(pfad, "rb") as fh:
            inhalt = fh.read()
    roh = (f"--{grenze}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{os.path.basename(pfad)}\"\r\n"
           f"Content-Type: {typ}\r\n\r\n").encode() + inhalt + f"\r\n--{grenze}--\r\n".encode()
    daten = vivix_anfrage("POST", f"/v1/files/{art}", roh=roh, typ=f"multipart/form-data; boundary={grenze}", zeit=120)
    if not daten.get("url"):
        raise VivixFehler("Vivix hat beim Hochladen keine Adresse zurückgegeben.")
    return daten["url"]


def vivix_video_holen(quelle, name):
    os.makedirs(os.path.join(OUTPUT_DIR, "studio"), exist_ok=True)
    ziel = os.path.join(OUTPUT_DIR, "studio", f"{name}_{time.strftime('%Y-%m-%d_%H-%M-%S')}_{uuid.uuid4().hex[:6]}.mp4")  # mehrere fertig in derselben Sekunde
    if ".m3u8" in urlparse(quelle).path:  # Wiedergabe-Liste (A1): ffmpeg setzt sie zu einem MP4 zusammen
        # Vivix meldet „fertig“ oft, bevor die Liste abrufbar ist (404): bis zu 3 Minuten weiter versuchen
        for _ in range(36):
            fertig = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", quelle, "-c", "copy", ziel],
                                    capture_output=True, text=True, timeout=600)
            if fertig.returncode == 0 or "404" not in fertig.stderr:
                break
            time.sleep(5)
        if fertig.returncode != 0:
            raise VivixFehler("Das Video von Vivix ließ sich nicht abholen: " + fertig.stderr[-200:])
    else:
        anfrage = urllib.request.Request(quelle, headers={"User-Agent": "ki-studio"})
        with urllib.request.urlopen(anfrage, timeout=300) as antwort, open(ziel, "wb") as fh:
            shutil.copyfileobj(antwort, fh)
    return ziel


def vivix_w_auftrag(body):
    """W1.2: Text, Start-/Endbild oder Referenzbilder → Video (5–15 s)."""
    modell = str(body.get("modell") or "vivix-w1.2")
    if modell not in VIVIX_W_MODELLE:
        raise ValueError(f"Unbekanntes Vivix-Modell „{modell}“.")
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe das Video.")
    dauer = int(body.get("duration") or 5)
    if not 5 <= dauer <= 15:
        raise ValueError("Vivix macht Videos von 5 bis 15 Sekunden.")
    aufloesung = str(body.get("resolution") or "720p")
    if aufloesung not in ("720p", "1080p", "1440p"):
        raise ValueError("Vivix kann 720p, 1080p oder 1440p (2K).")
    seitenverhaeltnis = str(body.get("aspect_ratio") or "16:9")
    if seitenverhaeltnis not in VIVIX_FORMATE:
        raise ValueError("Vivix kann die Formate 16:9, 9:16, 1:1, 4:3 und 3:4.")
    referenzen = [u for u in body.get("reference_image_urls") or [] if u][:8]
    rahmen = [body.get("start_image_url"), body.get("end_image_url")]
    if referenzen and any(rahmen):
        raise ValueError("Vivix kann Start-/Endbild und Referenzbilder nicht zusammen – bitte eins von beiden.")

    def lauf(stand):
        auftrag = {"prompt": prompt, "duration": dauer, "aspect_ratio": seitenverhaeltnis, "resolution": aufloesung,
                   "output_format": "mp4"}
        if any(rahmen) or referenzen:
            stand["schritt"] = "Bilder zu Vivix hochladen"
        if rahmen[0]:
            auftrag["first_frame_image"] = vivix_hochladen(rahmen[0])
        if rahmen[1]:
            auftrag["last_frame_image"] = vivix_hochladen(rahmen[1])
        if referenzen:
            auftrag["ref_images"] = [{"url": vivix_hochladen(u)} for u in referenzen]
        anfrage = {"model": modell, "jobs": [auftrag]}
        if body.get("seed") not in (None, "", -1):
            anfrage["seed"] = int(body["seed"])
        if body.get("pe_mode") == "enhanced":
            anfrage["pe_mode"] = "enhanced"
        stand["schritt"] = "Auftrag bei Vivix abgeben"
        job_id = (vivix_abgeben(stand, "/v1/videos/jobs", anfrage).get("results") or [{}])[0].get("job_id")
        if not job_id:
            raise VivixFehler("Vivix hat keine Auftragsnummer zurückgegeben.")
        stand["schritt"] = "Vivix rechnet"
        return lambda: vivix_anfrage("GET", f"/v1/videos/jobs/{job_id}", zeit=30), "video_url", ("succeeded",)
    return vivix_starten(lauf, "vivix_w12")


def vivix_a_auftrag(body):
    """A1: ein Startbild spricht zu einer Tonspur (Avatar-Video, 720p oder 480p) – zahlt mit A-Credits."""
    if not body.get("start_image_url"):
        raise ValueError("A1 braucht ein Startbild (das Gesicht, das spricht).")
    if not body.get("audio_url"):
        raise ValueError("A1 braucht eine Tonspur (Sprache), zu der das Gesicht spricht.")
    aufloesung = str(body.get("resolution") or "720p")
    if aufloesung not in ("720p", "480p"):
        raise ValueError("A1 kann 720p oder 480p.")

    def lauf(stand):
        stand["schritt"] = "Bild und Ton zu Vivix hochladen"
        anfrage = {"model": "vivix-a1", "prompt": str(body.get("prompt") or "").strip(),
                   "first_frame_image": vivix_hochladen(body["start_image_url"]),
                   "audio": vivix_hochladen(body["audio_url"], "audios"),
                   "resolution": aufloesung, "video_ratio": str(body.get("aspect_ratio") or "16:9")}
        stand["schritt"] = "Auftrag bei Vivix abgeben"
        daten = vivix_abgeben(stand, "/v1/videos/generations", anfrage)
        if daten.get("error_code"):
            raise VivixFehler(f"Vivix lehnt den Auftrag ab ({daten.get('error_code')}: {daten.get('message')})")
        video_id = daten.get("video_id")
        if not video_id:
            raise VivixFehler("Vivix hat keine Auftragsnummer zurückgegeben.")
        stand["schritt"] = "Vivix rechnet"

        def nachfragen():
            antwort = vivix_anfrage("GET", f"/v1/videos/generations/{video_id}", zeit=30)
            return (antwort.get("items") or [antwort])[0]
        return nachfragen, "playback_url", ("succeeded", "ready")
    return vivix_starten(lauf, "vivix_a1")


def vivix_starten(lauf, name):
    """Läuft neben der Grafikkarten-Warteschlange (Vivix rechnet in der Cloud) in einem eigenen Faden."""
    request_id = str(uuid.uuid4())
    stand = vivix_jobs[request_id] = {"id": request_id, "status": "in_progress", "schritt": "Vivix vorbereiten",
                                      "start": time.time()}

    def faden():
        try:
            nachfragen, feld, fertig = lauf(stand)
            while True:
                if request_id in canceled:  # Vivix kennt kein Abbrechen: das Guthaben ist schon belegt
                    stand["status"] = "canceled"
                    return
                antwort = nachfragen()
                zustand = antwort.get("status")
                if zustand in fertig and antwort.get(feld):
                    stand["schritt"] = "Video abholen"
                    stand.update(status="completed", url=pattern_link(vivix_video_holen(antwort[feld], name)))
                    vivix_guthaben_cache["zeit"] = 0.0
                    print(f"[bruecke] Vivix {request_id} fertig nach {time.time() - stand['start']:.0f} s", flush=True)
                    return
                if zustand in ("failed", "timeout"):
                    fehler = antwort.get("error") or antwort.get("watch_error") or {}
                    text = fehler.get("message") if isinstance(fehler, dict) else str(fehler)
                    raise VivixFehler(f"Vivix konnte das Video nicht machen: {text or zustand}")
                if time.time() - stand["start"] > 2700:  # bis 20 min Platz suchen + 25 min rechnen
                    raise VivixFehler("Vivix hat nach 45 Minuten noch kein Video geliefert.")
                time.sleep(4)
        except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Brücke läuft weiter
            stand.update(status="failed", fehler=str(err)[:500])
            vivix_guthaben_cache["zeit"] = 0.0
            print(f"[bruecke] Vivix {request_id} gescheitert: {err}", flush=True)

    threading.Thread(target=faden, daemon=True).start()
    return request_id


def vivix_status(request_id):
    stand = vivix_jobs.get(request_id)
    if stand is None:
        return None
    if stand["status"] == "completed":
        return {"request_id": request_id, "status": "completed", "video": {"url": stand["url"]}}
    if stand["status"] == "failed":
        return {"request_id": request_id, "status": "failed", "error": {"detail": stand.get("fehler")}}
    return {"request_id": request_id, "status": stand["status"], "schritt": stand.get("schritt")}


# Welcher Lader welche Modellordner anbietet – so prüft die Brücke die Dateien auf dem Labor-PC
LOADER_INPUTS = {"diffusion_models": ("UNETLoader", "unet_name"), "text_encoders": ("CLIPLoader", "clip_name"),
                 "vae": ("VAELoader", "vae_name"), "loras": ("LoraLoaderModelOnly", "lora_name"),
                 "clip_vision": ("CLIPVisionLoader", "clip_name"), "checkpoints": ("CheckpointLoaderSimple", "ckpt_name"),
                 "latent_upscale_models": ("LatentUpscaleModelLoader", "model_name"),
                 "audio_encoders": ("AudioEncoderLoader", "audio_encoder_name"),
                 # kiste (21.11.2026): MMAudio (Ton für Wan) und FILM (Zwischenbilder, „flüssiger“)
                 "mmaudio": ("MMAudioModelLoader", "mmaudio_model"),
                 "frame_interpolation": ("FrameInterpolationModelLoader", "model_name")}


def labor_files(folder):
    node, field = LOADER_INPUTS[folder]
    info = labor("GET", f"/object_info/{node}")
    spec = info[node]["input"]["required"][field]
    # alte Knoten: [[Dateien…], {…}]; neuere (z. B. LatentUpscaleModelLoader): ["COMBO", {"options": [Dateien…]}]
    if isinstance(spec[0], list):
        return set(spec[0])
    return set((spec[1] if len(spec) > 1 else {}).get("options") or [])


def require_files(files, label, on_labor=False):
    if on_labor:
        missing = [name for folder, name in files if name not in labor_files(folder)]
        where = "auf dem Labor-PC"
    else:
        missing = [name for folder, name in files if not os.path.exists(os.path.join(COMFY_DIR, "models", folder, name))]
        where = "noch"
    if missing:
        raise ValueError(f"Für {label} fehlen {where} Modelldateien: " + ", ".join(missing))


def image_size(body):
    """Breite und Höhe (Vielfache von 64) aus Seitenverhältnis ("16:9") und Auflösung ("2 MP", Standard 1 MP)."""
    try:
        w, h = (float(x) for x in str(body.get("aspect_ratio")).split(":"))
    except ValueError:  # "auto" oder fehlt
        w, h = 1.0, 1.0
    match = re.match(r"[\d.]+", str(body.get("resolution") or "1"))
    pixels = min(max(float(match.group()) if match else 1.0, 0.25), 4.0) * 1024 * 1024
    width = (pixels * w / h) ** 0.5
    return int(round(width / 64)) * 64, int(round(width * h / w / 64)) * 64


# Feineinstellungen aus dem Studio („Alle Einstellungen“): nur bekannte Sampler/Scheduler und
# sinnvolle Bereiche – was fehlt oder nicht passt, nimmt den bisherigen festen Wert des Modells.
SAMPLERS = {"euler", "euler_ancestral", "heun", "res_multistep", "dpmpp_2m", "dpmpp_2m_sde", "dpmpp_sde",
            "uni_pc", "ddim"}
SCHEDULERS = {"simple", "normal", "karras", "exponential", "sgm_uniform", "beta"}


def seed_of(body):
    """Fester Seed aus dem Auftrag (für faire Vergleiche: nur eine Einstellung ändert sich) – sonst Zufall."""
    try:
        seed = int(body.get("seed"))
        if 0 <= seed < 2**53:
            return seed
    except (TypeError, ValueError):
        pass
    return random.randint(0, 2**48)


def tuning(body, steps, cfg, sampler, scheduler="simple", shift=None):
    """{"steps", "cfg", "sampler_name", "scheduler", "shift"} – aus dem Auftrag oder die Vorgaben."""
    def number(key, default, low, high, cast):
        try:
            return cast(min(max(float(body.get(key)), low), high))
        except (TypeError, ValueError):
            return default
    return {
        "steps": number("steps", steps, 1, 100, int),
        "cfg": number("cfg", cfg, 0.5, 20.0, float),
        "sampler_name": body.get("sampler") if body.get("sampler") in SAMPLERS else sampler,
        "scheduler": body.get("scheduler") if body.get("scheduler") in SCHEDULERS else scheduler,
        "shift": number("shift", shift, 0.5, 20.0, float) if shift is not None else None,
    }


def image_basics(body, prefix, on_labor=False):
    """Gemeinsamer Anfang aller Bild-Abläufe: Text prüfen, Größe (~1 Megapixel), Zufallszahl, Speichern."""
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte gib einen Text ein, was auf dem Bild zu sehen sein soll.")
    width, height = image_size(body)
    folder = LABOR_SUBFOLDER if on_labor else "studio"
    save = {"class_type": "SaveImage", "inputs": {"images": ["dec", 0], "filename_prefix": f"{folder}/{prefix}"}}
    return prompt, width, height, seed_of(body), save


def with_picture_shape(body):
    """„Bild als Vorlage“: das Ergebnis bekommt die Form der Vorlage, nicht das eingestellte Seitenverhältnis."""
    path = url_to_path(body.get("source_image_url"))
    if not path:
        return body
    try:
        from PIL import Image
        with Image.open(path) as im:
            width, height = im.size
    except (OSError, ValueError):
        return body
    return {**body, "aspect_ratio": f"{width}:{height}"}


def from_picture(graph, body, width, height, on_labor=False):
    """„Bild als Vorlage“ (Z-Image, Krea 2): statt bei leerem Rauschen beginnt das Modell bei diesem Bild –
    die Stärke (0,2 … 0,9) sagt, wie viel davon es neu malt. Ohne Vorlage bleibt der Ablauf, wie er war."""
    url = body.get("source_image_url")
    if not url:
        return graph
    strength = clamp_number(body.get("strength"), 0.1, 1.0, 0.6)
    graph["vorlage"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, on_labor)}}
    graph["vorlage_skaliert"] = {"class_type": "ImageScale", "inputs": {
        "image": ["vorlage", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}}
    graph["latent"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["vorlage_skaliert", 0], "vae": ["vae", 0]}}
    graph["sample"]["inputs"]["denoise"] = strength
    return graph


def zimage_workflow(body, on_labor=False, model_file=None):
    unet = model_file or "z_image_turbo_bf16.safetensors"
    require_files([("diffusion_models", unet), ("text_encoders", "qwen_3_4b.safetensors"),
                   ("vae", "ae.safetensors")], "Z-Image-Turbo", on_labor)
    body = with_picture_shape(body)
    prompt, width, height, seed, save = image_basics(body, "zimage", on_labor)
    tune = tuning(body, 8, 1.0, "res_multistep", shift=3.0)
    return from_picture({
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_3_4b.safetensors", "type": "lumina2"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "ae.safetensors"}},
        "shift": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["unet", 0], "shift": tune["shift"]}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["pos", 0]}},
        "latent": {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["shift", 0], "positive": ["pos", 0], "negative": ["neg", 0], "latent_image": ["latent", 0],
            "seed": seed, "steps": tune["steps"], "cfg": tune["cfg"], "sampler_name": tune["sampler_name"],
            "scheduler": tune["scheduler"], "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    }, body, width, height, on_labor)


def krea2_workflow(body, model_file=None):
    unet = model_file or "krea2_turbo_fp8_scaled.safetensors"
    require_files([("diffusion_models", unet),
                   ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors"), ("vae", "qwen_image_vae.safetensors")], "Krea 2")
    body = with_picture_shape(body)
    prompt, width, height, seed, save = image_basics(body, "krea2")
    tune = tuning(body, 8, 1.0, "euler")
    graph = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_4b_fp8_scaled.safetensors", "type": "krea2"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_vae.safetensors"}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["pos", 0]}},
        "latent": {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["unet", 0], "positive": ["pos", 0], "negative": ["neg", 0], "latent_image": ["latent", 0],
            "seed": seed, "steps": tune["steps"], "cfg": tune["cfg"], "sampler_name": tune["sampler_name"],
            "scheduler": tune["scheduler"], "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    }
    return from_picture(krea2_stil(graph, body, width, height), body, width, height)


KREA2_STIL_LORA = "krea2_style_reference.safetensors"


def krea2_stil(graph, body, width, height):
    """Stil-Vorlagen für Krea 2 (03.12.2026, offizielle ComfyUI-Vorlage „Krea-2 Int8: Image Style Reference“):
    bis zu drei Bilder, deren Farben, Oberflächen und Stimmung ins neue Bild wandern. Das Stil-LoRA von Ostris
    (Comfy-Org/Krea-2, loras/) bringt Krea bei, die Bilder als Vorlage zu lesen; sie gehen über den
    Qwen3-VL-Textkodierer und als Referenz-Latents (Zeitschritt 0) hinein. `style_strength` ist die Stärke des
    LoRA (0,3 … 1,5, Standard 1). Ohne Vorlagen bleibt der Ablauf, wie er war."""
    urls = [u for u in (body.get("reference_image_urls") or []) if u][:3]
    if not urls:
        return graph
    require_files([("loras", KREA2_STIL_LORA)], "Krea-2-Stilvorlage")
    images = {}
    for i, url in enumerate(urls, 1):
        graph[f"stil_bild{i}"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, False)}}
        images[f"image{i}"] = [f"stil_bild{i}", 0]
    graph["stil_lora"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
        "model": ["unet", 0], "lora_name": KREA2_STIL_LORA,
        "strength_model": clamp_number(body.get("style_strength"), 0.3, 1.5, 1.0)}}
    graph["stil_shift"] = {"class_type": "ModelSamplingFlux", "inputs": {
        "model": ["stil_lora", 0], "max_shift": 1.15, "base_shift": 0.5, "width": width, "height": height}}
    graph["stil_text"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {
        "clip": ["clip", 0], "prompt": graph["pos"]["inputs"]["text"], "vae": ["vae", 0], **images}}
    graph["pos"] = {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {
        "conditioning": ["stil_text", 0], "reference_latents_method": "index_timestep_zero"}}
    graph["sample"]["inputs"]["model"] = ["stil_shift", 0]
    return graph


def qwen_image_workflow(body, on_labor=False):
    """Qwen-Image 2512 mit dem offiziellen Lightning-LoRA: 4 statt 50 Schritte."""
    lora = "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors"
    require_files([("diffusion_models", "qwen_image_2512_fp8_e4m3fn.safetensors"), ("loras", lora),
                   ("text_encoders", "qwen_2.5_vl_7b_fp8_scaled.safetensors"), ("vae", "qwen_image_vae.safetensors")],
                  "Qwen-Image 2512", on_labor)
    prompt, width, height, seed, save = image_basics(body, "qwenimage", on_labor)
    return {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": "qwen_image_2512_fp8_e4m3fn.safetensors", "weight_dtype": "default"}},
        "lora": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["unet", 0], "lora_name": lora, "strength_model": 1.0}},
        "shift": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["lora", 0], "shift": 3.1}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_2.5_vl_7b_fp8_scaled.safetensors", "type": "qwen_image"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_vae.safetensors"}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["pos", 0]}},
        "latent": {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["shift", 0], "positive": ["pos", 0], "negative": ["neg", 0], "latent_image": ["latent", 0],
            "seed": seed, "steps": 4, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    }


# Seit 19.11.2026 läuft unter dem Namen „FLUX.2 Klein“ (Schlüssel, Routen, Familie) FLUX 3 Image [klein] (5,6 Mrd.,
# int8): gleicher Bild-VAE, neuer Textkodierer Qwen3-VL 4B, eigener Abstand der Schritte (BasicScheduler „simple“
# statt Flux2Scheduler) und laut Vorlage 16 Schritte. Rückweg: sicherungen/2026-11-19-modell-upgrade/.
# Das schnelle FLUX.2 Klein 4B (destilliert, fp8) – für die Lichtstufen wieder geladen (Hendrik 21.11.2026),
# offiziell von huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8
FLUX2_KLEIN_SCHNELL = "flux-2-klein-4b-fp8.safetensors"
KLEIN = {"unet": "flux3-image-klein-int8-convrot.safetensors", "clip": "qwen3vl_4b_int8_convrot.safetensors",
         "type": "flux3", "vae": "flux2-vae.safetensors", "name": "FLUX 3 Klein"}


def klein_steps(tune):
    """FLUX 3 Klein braucht mehr Schritte als FLUX.2 Klein (4): alte Einstellungen unter 8 nehmen die Vorlage (16)."""
    return tune["steps"] if tune["steps"] >= 8 else 16


def flux2_klein_workflow(body, model_file=None):
    unet = model_file or KLEIN["unet"]
    # automatisch eingebundene FLUX.2-Klein-Dateien (z. B. Base 4B) brauchen weiter den alten Textkodierer und Flux2Scheduler
    alt = os.path.basename(unet).startswith("flux-2")
    clip = ("qwen_3_4b.safetensors", "flux2") if alt else (KLEIN["clip"], KLEIN["type"])
    require_files([("diffusion_models", unet), ("text_encoders", clip[0]),
                   ("vae", KLEIN["vae"])], "FLUX.2 Klein" if alt else KLEIN["name"])
    prompt, width, height, seed, save = image_basics(body, "flux2klein")
    tune = tuning(body, 4 if alt else 16, 1.0, "euler")
    graph = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": clip[0], "type": clip[1]}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": mention_images(prompt), "clip": ["clip", 0]}},
    }
    # Referenzbilder beim Erzeugen (wie bei „Bild bearbeiten“, nur ohne Quellbild): FLUX.2 Klein nimmt laut Black
    # Forest Labs bis zu vier – im Prompt heißen sie @Bild1 … @Bild4 („image 1“ …)
    positive = ["pos", 0]
    for i, url in enumerate([u for u in (body.get("reference_image_urls") or []) if u][:4], 1):
        graph[f"ref_bild{i}"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, False)}}
        graph[f"ref_skaliert{i}"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": [f"ref_bild{i}", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        graph[f"ref_latent{i}"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"ref_skaliert{i}", 0],
                                                                         "vae": ["vae", 0]}}
        graph[f"ref{i}"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": positive,
                                                                       "latent": [f"ref_latent{i}", 0]}}
        positive = [f"ref{i}", 0]
    return {
        **graph,
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["pos", 0]}},
        "latent": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sigmas": ({"class_type": "Flux2Scheduler", "inputs": {"steps": tune["steps"], "width": width, "height": height}}
                   if alt else {"class_type": "BasicScheduler", "inputs": {
                       "model": ["unet", 0], "scheduler": "simple", "steps": klein_steps(tune), "denoise": 1.0}}),
        "guider": {"class_type": "CFGGuider", "inputs": {"model": ["unet", 0], "positive": positive, "negative": ["neg", 0], "cfg": tune["cfg"]}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": tune["sampler_name"]}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "sample": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
            "latent_image": ["latent", 0]}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    }


QWEN21 = {"unet": "qwen_image_2.1_turbo_int8_convrot.safetensors", "clip": "qwen3vl_8b_int8_convrot.safetensors",
          "vae": "qwen_image_2.1_vae_bf16.safetensors"}
# die 8 festen Schritte der Turbo-Fassung (ManualSigmas der ComfyUI-Vorlage image_qwen_image_2_1_turbo_t2i)
QWEN21_SIGMAS = "1.0, 0.978453, 0.95418, 0.926626, 0.89508, 0.845148, 0.704534, 0.414568, 0"
# Transparente Bilder (RGBA, Hendrik 04.12.2026): empfohlener Rahmen laut Modellkarte (github.com/QwenLM/Qwen-Image-2.1,
# „Transparent Image Generation (RGBA)“). Der VAE von Qwen-Image 2.1 hat selbst einen Alphakanal (4 Kanäle),
# SaveImage schreibt dann ein PNG mit Alpha.
QWEN21_RGBA = ("This is an RGBA image with transparency. {prompt}. "
               "The image has alpha channel and the background is transparent.")
QWEN21_VORLAGEN = 4  # wie bei FLUX 3 Klein; das Modell nähme bis zu 10


def qwen21_mentions(text):
    """@Bild1 bzw. „image 1“ → <image1>: so heißen die Bilder bei Qwen-Image 2.1 (ComfyUI-Vorlage Bearbeiten)."""
    return re.sub(r"\bimage\s?(\d+)\b", r"<image\1>", mention_images(text), flags=re.I)


def qwen21_resolution(body):
    """Pixelbudget der Vorlagebilder (TextEncodeQwenImage21 „resolution“): 1 MP → 1024, 2 MP → 1440 (Vielfache von 32)."""
    match = re.match(r"[\d.]+", str(body.get("resolution") or "1"))
    megapixels = min(max(float(match.group()) if match else 1.0, 0.5), 4.0)
    return int(round(1024 * megapixels ** 0.5 / 32)) * 32


def input_has_alpha(name):
    """Hat das hochgeladene Bild (ComfyUI/input) wirklich durchsichtige Stellen? Alpha 250–255 zählt als deckend (altes deckendes RGBA-PNG)."""
    try:
        from PIL import Image
        with Image.open(os.path.join(COMFY_DIR, "input", name)) as im:
            if im.mode not in ("RGBA", "LA", "PA") and not (im.mode == "P" and "transparency" in im.info):
                return False
            return im.convert("RGBA").getextrema()[3][0] < 250
    except (OSError, ValueError):
        return False


def qwen21_graph(prompt, names, seed, save, resolution=1024, size=None, alpha=False):
    """Ein Ablauf für Text zu Bild und Bearbeiten (gleiche Gewichte, 8 Schritte, CFG 1). names = hochgeladene Bilder:
    das erste ist beim Bearbeiten das Bild, das sich ändert. size=(Breite, Höhe) gibt ein eigenes Format vor, sonst
    das Format von Bild 1 (Latent aus TextEncodeQwenImage21, wie in der Vorlage). alpha=False schneidet den
    Alphakanal ab: ein normales Bild bleibt ein deckendes RGB-PNG."""
    graph = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": QWEN21["unet"], "weight_dtype": "default"}},
        "cache": {"class_type": "QwenImage21Cache", "inputs": {"model": ["unet", 0], "device": "auto", "dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": QWEN21["clip"], "type": "qwen_image"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": QWEN21["vae"]}},
    }
    images = {}
    for i, name in enumerate(names, 1):
        graph[f"load{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        images[f"images.image_{i}"] = [f"load{i}", 0]
        if input_has_alpha(name):  # LoadImage trennt den Alphakanal ab – Qwen-Image 2.1 nimmt ihn mit (RGBA-Ebenen)
            graph[f"rgba{i}"] = {"class_type": "JoinImageWithAlpha", "inputs": {
                "image": [f"load{i}", 0], "alpha": [f"load{i}", 1]}}
            images[f"images.image_{i}"] = [f"rgba{i}", 0]
    graph["text"] = {"class_type": "TextEncodeQwenImage21", "inputs": {
        "clip": ["clip", 0], "prompt": prompt, "negative_prompt": "", "resolution": resolution,
        **({"vae": ["vae", 0], **images} if images else {})}}
    if size or not images:
        width, height = size or (1024, 1024)
        graph["latent"] = {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}}
        latent = ["latent", 0]
    else:
        latent = ["text", 2]
    graph.update({
        "sigmas": {"class_type": "ManualSigmas", "inputs": {"sigmas": QWEN21_SIGMAS}},
        "guider": {"class_type": "CFGGuider", "inputs": {"model": ["cache", 0], "positive": ["text", 0],
                                                          "negative": ["text", 1], "cfg": 1.0}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "sample": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
            "latent_image": latent}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    })
    if not alpha:
        graph["rgb"] = {"class_type": "SplitImageWithAlpha", "inputs": {"image": ["dec", 0]}}
        save["inputs"]["images"] = ["rgb", 0]
    return graph


def qwen_image21_workflow(body):
    """Qwen-Image 2.1 Turbo (7 Mrd., int8; ComfyUI-Vorlage image_qwen_image_2_1_turbo_t2i): 8 feste Schritte
    (ManualSigmas der Vorlage), CFG 1, Textkodierer Qwen3-VL 8B. Gut bei Schrift im Bild. Mit „transparent“ ein
    RGBA-Bild (durchsichtiger Hintergrund), mit Vorlagebildern (@Bild1 … @Bild4 → <image1> …) wie bei FLUX 3 Klein."""
    require_files([("diffusion_models", QWEN21["unet"]), ("text_encoders", QWEN21["clip"]), ("vae", QWEN21["vae"])],
                  "Qwen-Image 2.1")
    body = with_picture_shape(body)
    prompt, width, height, seed, save = image_basics(body, "qwenimage21")
    names = [upload_image(url, False) for url in (body.get("reference_image_urls") or []) if url][:QWEN21_VORLAGEN]
    if names:
        prompt = qwen21_mentions(prompt)
    transparent = body.get("transparent") is True
    if transparent:
        prompt = QWEN21_RGBA.format(prompt=prompt.rstrip(" ."))
    return qwen21_graph(prompt, names, seed, save, qwen21_resolution(body), (width, height), transparent)


FLUX2_DEV = {"unet": "flux2_dev_fp8mixed.safetensors", "clip": "mistral_3_small_flux2_fp8.safetensors",
             "vae": "flux2-vae.safetensors"}


def flux2_dev_workflow(body, on_labor=True):
    """FLUX.2 dev 32B (Labor-PC, 48 GB): das große FLUX.2 mit Mistral-Small-Textkodierer. Geführt (FluxGuidance, der
    Regler „CFG“ ist hier die Führungsstärke) statt CFG; bis zu vier Referenzbilder wie bei Klein (@Bild1 … @Bild4)."""
    require_files([("diffusion_models", FLUX2_DEV["unet"]), ("text_encoders", FLUX2_DEV["clip"]),
                   ("vae", FLUX2_DEV["vae"])], "FLUX.2 dev", on_labor)
    prompt, width, height, seed, save = image_basics(body, "flux2dev", on_labor)
    tune = tuning(body, 28, 4.0, "euler")
    graph = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": FLUX2_DEV["unet"], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": FLUX2_DEV["clip"], "type": "flux2"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": FLUX2_DEV["vae"]}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": mention_images(prompt), "clip": ["clip", 0]}},
    }
    positive = ["pos", 0]
    for i, url in enumerate([u for u in (body.get("reference_image_urls") or []) if u][:4], 1):
        graph[f"ref_bild{i}"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, on_labor)}}
        graph[f"ref_skaliert{i}"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": [f"ref_bild{i}", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        graph[f"ref_latent{i}"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"ref_skaliert{i}", 0],
                                                                         "vae": ["vae", 0]}}
        graph[f"ref{i}"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": positive,
                                                                       "latent": [f"ref_latent{i}", 0]}}
        positive = [f"ref{i}", 0]
    return {
        **graph,
        "fuehrung": {"class_type": "FluxGuidance", "inputs": {"conditioning": positive, "guidance": tune["cfg"]}},
        "latent": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sigmas": {"class_type": "Flux2Scheduler", "inputs": {"steps": tune["steps"], "width": width, "height": height}},
        "guider": {"class_type": "BasicGuider", "inputs": {"model": ["unet", 0], "conditioning": ["fuehrung", 0]}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": tune["sampler_name"]}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "sample": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
            "latent_image": ["latent", 0]}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": save,
    }


WORKFLOWS = {
    "local/wan-2.2-5b": wan_workflow,
    "local/wan-2.2-5b-kette": wan_keyframes_workflow,
    "local/z-image-turbo": zimage_workflow,
    "local/krea-2": krea2_workflow,
    "local/qwen-image-2512": qwen_image_workflow,
    "local/qwen-image-2.1": qwen_image21_workflow,
    # mit „Charakter“ (eigenes LoRA aus dem Modelltraining) hängt modelltraining/bruecke_training.py es ein
    "local/flux2-klein-4b": lambda body: mit_charakter(flux2_klein_workflow(body), body),
}

# Wan 2.2 14B (Labor): 16 Bilder pro Sekunde, Breite/Höhe Vielfache von 16
WAN14_SIZES = {
    "720p": {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (960, 960)},
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "1:1": (640, 640)},
}
# Qualitätsstufen im Studio („qualitaet“): Schritte mit dem 4-Schritt-LoRA und Shift. Shift 5 wie in der offiziellen
# Vorlage (Tests auf kiste am 21.11.2026, siehe kiste-video-tests-2026-11-21.md); vorher fest 4 Schritte mit Shift 8.
WAN14_QUALITAET = {
    "Schnell": {"steps": 4, "shift": 5.0},
    "Fein": {"steps": 8, "shift": 5.0},
}


PREVIEW_IMAGE = "vorschau:"


def upload_image(url, on_labor):
    """Bild aus dem KI-Studio (hochgeladen oder erzeugt) in ComfyUI laden – hier oder auf kiste; Name für LoadImage."""
    if str(url).startswith(PREVIEW_IMAGE):  # Workflow-Vorschau: nichts hochladen, nur benennen
        return str(url)[len(PREVIEW_IMAGE):]
    path = url_to_path(url)
    if not path:
        raise ValueError("Start- und Endbild müssen aus dem KI-Studio stammen (hochgeladen oder dort erzeugt).")
    return upload_file(path, on_labor)


def upload_file(path, on_labor, name=None):
    """Datei von diesem Rechner nach ComfyUI hochladen (Ordner input) – hier oder auf kiste."""
    if not name:
        # eindeutig je Datei und Stand: Blender-Bilder heißen in allen Studios gleich („04_000grad_ganz_auge_raum.png“)
        # – mit overwrite rechnete ein Krea-Auftrag sonst mit dem gleichnamigen Bild eines anderen (19.11.2026)
        stand = os.stat(path)
        kennung = hashlib.sha1(f"{os.path.realpath(path)}|{stand.st_size}|{stand.st_mtime_ns}".encode()).hexdigest()
        name = f"{kennung[:10]}_{os.path.basename(path)}"
    with open(path, "rb") as fh:
        data = fh.read()
    boundary = uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
            f"Content-Type: {mimetypes.guess_type(name)[0] or 'application/octet-stream'}\r\n\r\n").encode() \
        + data + (f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue'
                  f"\r\n--{boundary}--\r\n").encode()
    req = urllib.request.Request((LABOR if on_labor else COMFY) + "/upload/image", data=body, method="POST",
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            info = json.loads(resp.read())
    except (urllib.error.URLError, ConnectionError, TimeoutError) as err:
        if not on_labor:
            raise ComfyDown() from err
        raise LaborDown("Die Datei konnte nicht zum Labor-PC geschickt werden. Versuch es gleich noch einmal.") from err
    return f"{info['subfolder']}/{info['name']}" if info.get("subfolder") else info["name"]


WAN_TE, WAN_VAE = "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "wan_2.1_vae.safetensors"
WAN_MEGAPIXELS = {"480p": 832 * 480 / 2**20, "720p": 1280 * 720 / 2**20}  # Fläche, auf die Bilder skaliert werden


# Wan 2.2 Bild zu Video als int8 (lightx2v, „Wan2.2-Distill-Models“, auf kiste seit 21.11.2026): Die W7900 rechnet
# int8 nativ, fp8 nur nachgebildet. Die 4-Schritt-Beschleunigung steckt schon in den Gewichten – darum OHNE das
# lightx2v-LoRA (sonst wirkt es doppelt); Shift, 2 + 2 Schritte und cfg 1 bleiben. Gilt für Bild zu Video,
# Start-/Endbild und Video verlängern (alles, was wan_files("i2v") nimmt); Text zu Video und Kamerafahrt bleiben fp8
# mit LoRA. Fehlen die Dateien (PC/Labor-Tunnel), bleibt alles wie bisher.
# Abschalten, falls der Test schlecht ausfällt: in der Umgebung der Brücke KI_WAN_INT8=0 setzen (oder hier False).
WAN_I2V_INT8 = {half: f"wan2.2_i2v_A14b_{half}_noise_int8_lightx2v_4step.safetensors" for half in ("high", "low")}
WAN_INT8_AN = os.environ.get("KI_WAN_INT8", "1") != "0"


def wan_files(kind):
    """Modell und 4-Schritt-LoRA je Hälfte: kind = "t2v", "i2v" oder "fun_camera" (nutzt das I2V-LoRA).
    LoRA None: die Beschleunigung ist schon im Modell (int8-I2V von lightx2v)."""
    if kind == "i2v" and WAN_INT8_AN:
        unets = labor_files("diffusion_models")
        if all(name in unets for name in WAN_I2V_INT8.values()):
            return {half: (name, None) for half, name in WAN_I2V_INT8.items()}
    lora = ("t2v", "v1.1") if kind == "t2v" else ("i2v", "v1")
    return {half: (f"wan2.2_{kind}_{half}_noise_14B_fp8_scaled.safetensors",
                   f"wan2.2_{lora[0]}_lightx2v_4steps_lora_{lora[1]}_{half}_noise.safetensors")
            for half in ("high", "low")}


def wan_base(workflow, files, prompt, label, shift=8.0):
    """Text-Encoder, VAE, Prompt und die beiden Modellhälften (high/low noise) mit 4-Schritt-LoRA – ohne LoRA,
    wenn wan_files keins nennt (die Beschleunigung steckt dann schon im Modell)."""
    require_files([("diffusion_models", files["high"][0]), ("diffusion_models", files["low"][0]),
                   *[("loras", lora) for _unet, lora in files.values() if lora],
                   ("text_encoders", WAN_TE), ("vae", WAN_VAE)], label, True)
    workflow.update({
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_TE, "type": "wan", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_VAE}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "CLIPTextEncode", "inputs": {"text": WAN_NEGATIVE, "clip": ["clip", 0]}},
    })
    for half, (unet, lora_name) in files.items():
        workflow[f"{half}_unet"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        model = [f"{half}_unet", 0]
        if lora_name:
            workflow[f"{half}_lora"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
                "model": model, "lora_name": lora_name, "strength_model": 1.0}}
            model = [f"{half}_lora", 0]
        workflow[half] = {"class_type": "ModelSamplingSD3", "inputs": {"model": model, "shift": shift}}


def wan_sample(workflow, positive, negative, latent, steps=4, seed=None):
    """Die Hälfte der Schritte mit der high-noise-Hälfte, den Rest mit der low-noise-Hälfte (Vorgabe 2 + 2);
    Bilder in "dec". `seed`: fester Seed aus dem Auftrag (seed_of) – bis 04.12.2026 war er hier immer Zufall."""
    sampler = {"noise_seed": random.randint(0, 2**48) if seed is None else seed, "steps": steps, "cfg": 1.0, "sampler_name": "euler",
               "scheduler": "simple", "positive": positive, "negative": negative}
    workflow["sample_high"] = {"class_type": "KSamplerAdvanced", "inputs": {
        **sampler, "model": ["high", 0], "add_noise": "enable", "latent_image": latent,
        "start_at_step": 0, "end_at_step": steps // 2, "return_with_leftover_noise": "enable"}}
    workflow["sample_low"] = {"class_type": "KSamplerAdvanced", "inputs": {
        **sampler, "model": ["low", 0], "add_noise": "disable", "latent_image": ["sample_high", 0],
        "start_at_step": steps // 2, "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
    workflow["dec"] = {"class_type": "VAEDecode", "inputs": {"samples": ["sample_low", 0], "vae": ["vae", 0]}}


def save_video(workflow, images, prefix, fps=16.0, audio=None):
    workflow["video"] = {"class_type": "CreateVideo", "inputs": {
        "images": images, "fps": fps, **({"audio": audio} if audio else {})}}
    workflow["save"] = {"class_type": "SaveVideo", "inputs": {
        "video": ["video", 0], "filename_prefix": f"{LABOR_SUBFOLDER}/{prefix}", "format": "mp4"}}
    return workflow


# Nur auf kiste (Dateien seit 21.11.2026): „flüssiger“ – FILM rechnet zwischen je zwei Bildern eines dazu
# (Wan 16 → 32 Bilder pro Sekunde, Vorlage „utility_video_frame_interpolation“), und Ton für das stumme Wan mit
# MMAudio (kijai/ComfyUI-MMAudio, Commit 8eaeb72). Die Brücke meldet dem Studio, was davon da ist (kiste_faehigkeiten).
FILM = "film_net_fp16.safetensors"
MMAUDIO = {"model": "mmaudio_large_44k_v2_fp16.safetensors", "vae": "mmaudio_vae_44k_fp16.safetensors",
           "synchformer": "mmaudio_synchformer_fp16.safetensors",
           "clip": "apple_DFN5B-CLIP-ViT-H-14-384_fp16.safetensors"}
MMAUDIO_FPS = 25  # MMAudioSampler nimmt die ersten 25·Dauer Bilder als 25-fps-Folge (Synchformer)


def wan_fluessiger(body):
    """Einstellung „Bilder pro Sekunde“ = „32 (flüssiger)“."""
    return str(body.get("fps") or "").startswith("32")


def wan_finish(workflow, body, prompt, frames, prefix):
    """Wan-Video speichern (Bilder in "dec", 16 pro Sekunde) – auf Wunsch flüssiger (FILM ×2, 32 fps) und mit Ton
    (MMAudio, Einstellung „ton“ wie bei LTX). Der Ton braucht FILM mit: Der MMAudio-Knoten liest die Bilder als
    25-fps-Folge, aus 16 fps lassen sich keine 25 machen – aus den 32 fps von FILM gleichmäßig schon."""
    smooth, sound = wan_fluessiger(body), body.get("ton") is True
    images, fps = ["dec", 0], float(WAN_FPS)
    if smooth or sound:
        require_files([("frame_interpolation", FILM)], "Flüssiger (FILM)", True)
        workflow["film"] = {"class_type": "FrameInterpolationModelLoader", "inputs": {"model_name": FILM}}
        workflow["film_x2"] = {"class_type": "FrameInterpolate", "inputs": {
            "interp_model": ["film", 0], "images": images, "multiplier": 2}}
    audio = None
    if sound:
        require_files([("mmaudio", name) for name in MMAUDIO.values()], "Ton (MMAudio)", True)
        seconds = frames / WAN_FPS
        # MMAudio kennt nur Englisch: schon übersetzt („_original“) – sonst hier (gleiche Anweisung wie „erzeugen“)
        english = prompt if body.get("_original") or body.get("_vorschau") else \
            english_instruction("erzeugen", prompt, "Ton (MMAudio)")
        workflow.update({
            "mma_clip": {"class_type": "CreateVideo", "inputs": {"images": ["film_x2", 0], "fps": 2.0 * WAN_FPS}},
            "mma_25": {"class_type": "VideoFrameSample", "inputs": {
                "video": ["mma_clip", 0], "num_frames": math.ceil(seconds * MMAUDIO_FPS), "strategy": "uniform",
                "seed": 0}},
            "mma_frames": {"class_type": "GetVideoComponents", "inputs": {"video": ["mma_25", 0]}},
            "mma_model": {"class_type": "MMAudioModelLoader", "inputs": {
                "mmaudio_model": MMAUDIO["model"], "base_precision": "fp16"}},
            "mma_utils": {"class_type": "MMAudioFeatureUtilsLoader", "inputs": {
                "vae_model": MMAUDIO["vae"], "synchformer_model": MMAUDIO["synchformer"], "clip_model": MMAUDIO["clip"],
                "mode": "44k", "precision": "fp16"}},
            "mma_audio": {"class_type": "MMAudioSampler", "inputs": {
                "mmaudio_model": ["mma_model", 0], "feature_utils": ["mma_utils", 0], "images": ["mma_frames", 0],
                "duration": round(seconds, 3), "steps": 25, "cfg": 4.5, "seed": seed_of(body) % 2**32,
                "prompt": english, "negative_prompt": "", "mask_away_clip": False, "force_offload": True}},
        })
        audio = ["mma_audio", 0]
    if smooth:
        images, fps = ["film_x2", 0], 2.0 * WAN_FPS
    return save_video(workflow, images, prefix, fps=fps, audio=audio)


def wan_length(body):
    return 16 * max(1, min(int(body.get("duration") or 5), 5)) + 1


def scaled_image(workflow, key, url, body):
    """Bild hochladen und auf die Fläche der gewählten Auflösung bringen; Größe in "<key>_size"."""
    workflow[key] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, True)}}
    workflow[f"{key}_scaled"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
        "image": [key, 0], "upscale_method": "lanczos", "resolution_steps": 16,
        "megapixels": WAN_MEGAPIXELS.get(str(body.get("resolution")), WAN_MEGAPIXELS["480p"])}}
    workflow[f"{key}_size"] = {"class_type": "GetImageSize", "inputs": {"image": [f"{key}_scaled", 0]}}
    return [f"{key}_scaled", 0], [f"{key}_size", 0], [f"{key}_size", 1]


def wan14b_workflow(body, on_labor=True):
    """Wan 2.2 14B mit dem 4-Schritt-LoRA von lightx2v: zwei Hälften (high noise, low noise) à 2 Schritte.
    Ohne Bild Text zu Video, mit Startbild Bild zu Video, mit Start- und Endbild ein Übergang."""
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, was im Video passieren soll.")
    start, end = body.get("start_image_url"), body.get("end_image_url")
    if end and not start:
        raise ValueError("Für ein Endbild brauchst du auch ein Startbild.")
    workflow = {}
    stufe = WAN14_QUALITAET.get(str(body.get("qualitaet"))) or WAN14_QUALITAET["Schnell"]
    wan_base(workflow, wan_files("i2v" if start else "t2v"), prompt, "Wan 2.2 14B", stufe["shift"])
    sizes = WAN14_SIZES.get(str(body.get("resolution")), WAN14_SIZES["480p"])
    width, height = sizes.get(str(body.get("aspect_ratio")), sizes["16:9"])
    common = {"positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0],
              "width": width, "height": height, "length": wan_length(body), "batch_size": 1}
    if start:
        workflow["start"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(start, on_labor)}}
        if end:
            workflow["end"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(end, on_labor)}}
            workflow["frames"] = {"class_type": "WanFirstLastFrameToVideo", "inputs": {
                **common, "start_image": ["start", 0], "end_image": ["end", 0]}}
        else:
            workflow["frames"] = {"class_type": "WanImageToVideo", "inputs": {**common, "start_image": ["start", 0]}}
        wan_sample(workflow, ["frames", 0], ["frames", 1], ["frames", 2], stufe["steps"], seed_of(body))
    else:
        workflow["latent"] = {"class_type": "EmptyHunyuanLatentVideo", "inputs": {
            "width": width, "height": height, "length": common["length"], "batch_size": 1}}
        wan_sample(workflow, ["pos", 0], ["neg", 0], ["latent", 0], stufe["steps"], seed_of(body))
    return wan_finish(workflow, body, prompt, common["length"], "wan14b")


# LTX-2.5 22B destilliert (Lightricks) nach den offiziellen ComfyUI-Vorlagen „video_ltx2_5_t2v“/„…_i2v“: Stufe 1 in
# halber Größe (8 Schritte), latent ×2 hochrechnen, Stufe 2 in voller Größe (3 Schritte); der Ton entsteht gleich mit.
# Breite/Höhe Vielfache von 64 (die halbe Größe rechnet in 32er-Blöcken), Bildanzahl 8·n + 1.
# Gemessen auf kiste (W7900, 21.11.2026): 720p, 5 s, 24 fps in etwa 2,5 Minuten mit ~25–30 GB Grafikspeicher.
LTX25 = {"unet": "ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors",
         "clip": "gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors",
         "vae": "ltx-2.5-video-vae-bf16.safetensors", "audio_vae": "ltx-2.5-audio-vae-bf16.safetensors",
         "upscaler": "ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors"}
LTX25_SIZES = {
    "480p": {"16:9": (832, 448), "9:16": (448, 832), "1:1": (576, 576)},
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "1:1": (960, 960)},
    "1080p": {"16:9": (1920, 1088), "9:16": (1088, 1920), "1:1": (1408, 1408)},
}
LTX25_SIGMAS = ("1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0",  # Stufe 1
                "0.85, 0.7250, 0.4219, 0.0")  # Stufe 2
# Mehr Schritte helfen dem destillierten Modell nicht: Stufe 2 mit 6 statt 3 Schritten wurde im Test (21.11.2026) weicher,
# nicht schärfer. Feiner wird es mit 1080p – darum gibt es hier keine Qualitätsstufe, nur die Auflösung.
LTX25_FPS = (24, 25, 30)
LTX25_NEGATIVE = "pc game, console game, video game, cartoon, childish, ugly"
# Kamerafahrt (Einstellung „Kamera“): LTX folgt Kamera-Anweisungen im Text gut – Kamera-LoRAs gibt es für LTX-2.5 auf
# kiste nicht, darum ergänzt die Brücke den Prompt um einen Satz (englisch, nach der Übersetzung angehängt).
LTX25_KAMERA = {
    "Heranfahren": "The camera slowly and smoothly dollies in toward the subject.",
    "Herausfahren": "The camera slowly and smoothly pulls back, revealing more of the surroundings.",
    "Schwenk nach links": "The camera pans slowly and smoothly to the left.",
    "Schwenk nach rechts": "The camera pans slowly and smoothly to the right.",
    "Orbit": "The camera orbits slowly and smoothly around the subject in a wide arc, keeping it centered.",
    "Kranfahrt nach oben": "The camera cranes up smoothly, rising high above the scene.",
    "Kranfahrt nach unten": "The camera cranes down smoothly from above to eye level.",
    "Kamerafahrt seitlich": "The camera tracks sideways alongside the subject in a smooth lateral dolly move.",
    "Handkamera": "Handheld camera with subtle natural movement, documentary style.",
    "Statisch": "Static locked-off camera, the camera does not move.",
}


def ltx25_workflow(body, on_labor=True):
    """LTX-2.5: ohne Bild Text zu Video, mit Startbild Bild zu Video, mit Endbild (und optional Startbild) ein Clip
    von A nach B (ltx25_flf_workflow) – mit passendem Ton (abschaltbar)."""
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, was im Video passieren soll.")
    require_files([("diffusion_models", LTX25["unet"]), ("text_encoders", LTX25["clip"]), ("vae", LTX25["vae"]),
                   ("vae", LTX25["audio_vae"]), ("latent_upscale_models", LTX25["upscaler"])], "LTX-2.5", on_labor)
    camera = LTX25_KAMERA.get(str(body.get("kamera") or ""), "")
    if camera:
        prompt = f"{prompt.rstrip('. ')}. {camera}"
    start = body.get("start_image_url")
    sizes = LTX25_SIZES.get(str(body.get("resolution")), LTX25_SIZES["720p"])
    width, height = sizes.get(str(body.get("aspect_ratio")), sizes["16:9"])
    try:
        fps = int(float(str(body.get("fps") or 24).split()[0]))
    except ValueError:
        fps = 24
    fps = fps if fps in LTX25_FPS else 24
    seconds = max(1, min(int(body.get("duration") or 5), 10))
    speech = None
    if body.get("audio_url"):  # Sprechen lassen: die Länge kommt von der Aufnahme
        speech, seconds = ltx25_speech(body["audio_url"], on_labor)
    length = -(-seconds * fps // 8) * 8 + 1  # aufgerundet auf 8·n + 1
    seed = seed_of(body)
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": LTX25["unet"], "weight_dtype": "default"}},
        "vvae": {"class_type": "VAELoader", "inputs": {"vae_name": LTX25["vae"]}},
        "avae": {"class_type": "VAELoader", "inputs": {"vae_name": LTX25["audio_vae"]}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": LTX25["clip"], "type": "ltxv", "device": "default"}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "CLIPTextEncode", "inputs": {"text": LTX25_NEGATIVE, "clip": ["clip", 0]}},
        "cond": {"class_type": "LTXVConditioning", "inputs": {
            "positive": ["pos", 0], "negative": ["neg", 0], "frame_rate": float(fps)}},
        "alat": {"class_type": "LTXVEmptyLatentAudio", "inputs": {
            "frames_number": length, "frame_rate": fps, "batch_size": 1, "audio_vae": ["avae", 0]}},
        "vlat": {"class_type": "EmptyLTXVLatentVideo", "inputs": {
            "width": width // 2, "height": height // 2, "length": length, "batch_size": 1}},
        "guider": {"class_type": "LTXVDualCFGGuider", "inputs": {
            "model": ["unet", 0], "positive": ["cond", 0], "negative": ["cond", 1], "video_cfg": 1.0, "audio_cfg": 1.0}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler_ancestral"}},
        "noise1": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "sigmas1": {"class_type": "ManualSigmas", "inputs": {"sigmas": LTX25_SIGMAS[0]}},
        "upmodel": {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": LTX25["upscaler"]}},
        "noise2": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed + 1}},
        "sigmas2": {"class_type": "ManualSigmas", "inputs": {"sigmas": LTX25_SIGMAS[1]}},
    }
    if speech:
        # wie die Vorlage „video_ltx2_3_ia2v“: die Aufnahme als Ton-Latent, Rauschmaske 0 – sie bleibt, wie sie ist,
        # und das Bild (Lippen, Mimik) richtet sich nach ihr; im fertigen Video die Originalaufnahme
        workflow["aload"] = {"class_type": "LoadAudio", "inputs": {"audio": speech}}
        workflow["aenc"] = {"class_type": "LTXVAudioVAEEncode", "inputs": {"audio": ["aload", 0], "audio_vae": ["avae", 0]}}
        workflow["amask"] = {"class_type": "SolidMask", "inputs": {"value": 0.0, "width": width, "height": height}}
        workflow["alat"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["aenc", 0], "mask": ["amask", 0]}}
    if body.get("end_image_url"):
        return ltx25_flf_workflow(workflow, body, on_labor, start, width, height, fps)
    video1 = ["vlat", 0]
    if start:
        workflow["start"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(start, on_labor)}}
        workflow["start_sized"] = {"class_type": "ImageScale", "inputs": {
            "image": ["start", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}}
        workflow["start_prep"] = {"class_type": "LTXVPreprocess", "inputs": {"image": ["start_sized", 0], "img_compression": 18}}
        workflow["start1"] = {"class_type": "LTXVImgToVideoInplace", "inputs": {
            "vae": ["vvae", 0], "image": ["start_prep", 0], "latent": video1, "strength": 0.7, "bypass": False}}
        video1 = ["start1", 0]
    workflow["av1"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": video1, "audio_latent": ["alat", 0]}}
    workflow["sample1"] = {"class_type": "SamplerCustomAdvanced", "inputs": {
        "noise": ["noise1", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas1", 0],
        "latent_image": ["av1", 0]}}
    workflow["split1"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["sample1", 0]}}
    workflow["up"] = {"class_type": "LTXVLatentUpsampler", "inputs": {
        "samples": ["split1", 0], "upscale_model": ["upmodel", 0], "vae": ["vvae", 0]}}
    video2 = ["up", 0]
    if start:
        workflow["start2"] = {"class_type": "LTXVImgToVideoInplace", "inputs": {
            "vae": ["vvae", 0], "image": ["start_prep", 0], "latent": video2, "strength": 1.0, "bypass": False}}
        video2 = ["start2", 0]
    workflow["av2"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": video2, "audio_latent": ["split1", 1]}}
    workflow["sample2"] = {"class_type": "SamplerCustomAdvanced", "inputs": {
        "noise": ["noise2", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas2", 0],
        "latent_image": ["av2", 0]}}
    workflow["split2"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["sample2", 0]}}
    workflow["dec"] = {"class_type": "VAEDecodeTiled", "inputs": {
        "samples": ["split2", 0], "vae": ["vvae", 0], "tile_size": 512, "overlap": 64, "temporal_size": 64,
        "temporal_overlap": 8}}
    audio = None
    if speech:
        audio = ["aload", 0]
    elif body.get("ton") is not False:
        workflow["adec"] = {"class_type": "LTXVAudioVAEDecode", "inputs": {"samples": ["split2", 1], "audio_vae": ["avae", 0]}}
        audio = ["adec", 0]
    return save_video(workflow, ["dec", 0], "ltx25_sprechen" if speech else "ltx25", fps=float(fps), audio=audio)


# MiniMax H3 Video (fl2va) lokal, int8 – nach der ComfyUI-Vorlage „Image to Video (MiniMax H3)“ (Subgraph): Start- und/oder
# Endbild (oder nur Text), Bild und Ton entstehen gemeinsam. Turbo-LoRA = 8 Schritte, sonst 20; Sampler res_multistep, simple,
# ohne CFG (BasicGuider). Text-Encoder: die int8-Fassung (die Vorlage nennt nvfp4_awq, das ist ein Nvidia-Format).
# Kommerzielle Nutzung braucht eine MiniMax-Lizenz. Bedarf ~43 GB Grafikspeicher – nur allein auf der Karte.
MINIMAX_H3 = {"unet": "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
              "clip": "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
              "vae": "minimax_h3_video_vae_fp16.safetensors", "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
              "turbo": "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors"}
MINIMAX_H3_SIZES = {  # Vielfache von 32
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "1:1": (576, 576)},
    "768p": {"16:9": (1344, 768), "9:16": (768, 1344), "1:1": (768, 768)},
}
MINIMAX_H3_STUFEN = {"Turbo": 8, "Standard": 20}  # Schritte; „Turbo“ lädt die 8-Schritte-LoRA


def minimax_h3_frames(seconds):
    """Bildanzahl bei 24 fps auf das Raster 17·k + 5 aufgerundet (wie die Rechenformel der Vorlage)."""
    n = max(5, round(seconds * 24))
    return n + (5 - n % 17) % 17


def minimax_h3_workflow(body, on_labor=True):
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, was im Video passieren soll.")
    start, end = body.get("start_image_url"), body.get("end_image_url")
    stufe = str(body.get("qualitaet") or "Turbo")
    steps = MINIMAX_H3_STUFEN.get(stufe, 8)
    files = [("diffusion_models", MINIMAX_H3["unet"]), ("text_encoders", MINIMAX_H3["clip"]),
             ("vae", MINIMAX_H3["vae"]), ("vae", MINIMAX_H3["audio_vae"])]
    if steps == 8:
        files.append(("loras", MINIMAX_H3["turbo"]))
    require_files(files, "MiniMax H3 Video", on_labor)
    sizes = MINIMAX_H3_SIZES.get(str(body.get("resolution")), MINIMAX_H3_SIZES["480p"])
    width, height = sizes.get(str(body.get("aspect_ratio")), sizes["16:9"])
    try:
        seconds = float(body.get("duration") or 5)
    except (TypeError, ValueError):
        seconds = 5.0
    frames = minimax_h3_frames(max(5.0, min(seconds, 15.0)))  # trainiert ~124–362 Bilder (5–15 s)
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": MINIMAX_H3["unet"], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": MINIMAX_H3["clip"], "type": "minimax", "device": "default"}},
        "vvae": {"class_type": "VAELoader", "inputs": {"vae_name": MINIMAX_H3["vae"]}},
        "avae": {"class_type": "VAELoader", "inputs": {"vae_name": MINIMAX_H3["audio_vae"]}},
    }
    model = ["unet", 0]
    if steps == 8:
        workflow["turbo"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["unet", 0], "lora_name": MINIMAX_H3["turbo"], "strength_model": 1.0}}
        model = ["turbo", 0]
    cond = {"clip": ["clip", 0], "vae": ["vvae", 0], "prompt": prompt, "width": width, "height": height, "length": frames}
    if start:
        workflow["start"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(start, on_labor)}}
        cond["first_frame"] = ["start", 0]
    if end:
        workflow["end"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(end, on_labor)}}
        cond["last_frame"] = ["end", 0]
    workflow["cond"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": cond}
    workflow["guider"] = {"class_type": "BasicGuider", "inputs": {"model": model, "conditioning": ["cond", 0]}}
    workflow["sampler"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}}
    workflow["sigmas"] = {"class_type": "BasicScheduler", "inputs": {
        "model": model, "scheduler": "simple", "steps": steps, "denoise": 1.0}}
    workflow["noise"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed_of(body)}}
    workflow["sample"] = {"class_type": "SamplerCustomAdvanced", "inputs": {
        "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
        "latent_image": ["cond", 1]}}
    workflow["dec"] = {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vvae", 0]}}
    audio = None
    if body.get("ton") is not False:
        workflow["adec"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["sample", 0], "vae": ["avae", 0]}}
        audio = ["adec", 0]
    return save_video(workflow, ["dec", 0], "minimax_h3", fps=24.0, audio=audio)


def ltx25_speech(url, on_labor):
    """Sprachaufnahme für LTX: auf ganze Sekunden (1–10) mit Stille aufgefüllt bzw. gekürzt, als WAV hochgeladen.
    Gibt den Namen für LoadAudio und die Sekunden zurück."""
    path = url_to_path(url)
    if not path:
        raise ValueError("Die Sprachaufnahme muss aus dem KI-Studio stammen (hochgeladen oder in Vocals erzeugt).")
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path],
                         capture_output=True, text=True, timeout=60)
    try:
        duration = float(json.loads(out.stdout)["format"]["duration"])
    except (ValueError, KeyError):
        raise ValueError("Die Sprachaufnahme lässt sich nicht lesen. Ist es eine normale WAV- oder MP3-Datei?") from None
    seconds = max(1, min(math.ceil(duration), 10))
    tmp = os.path.join(os.environ.get("XDG_RUNTIME_DIR") or "/tmp", f"studio-sprache-{uuid.uuid4().hex[:8]}.wav")
    try:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vn", "-af", "apad", "-t", str(seconds),
                        "-ar", "48000", "-ac", "2", tmp], check=True, capture_output=True, timeout=120)
        return upload_file(tmp, on_labor, os.path.basename(tmp)), seconds
    except subprocess.CalledProcessError as err:
        raise ValueError("Die Sprachaufnahme ließ sich nicht umwandeln: " + err.stderr.decode(errors="replace")[-200:]) from None
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def ltx25_speak_workflow(body, on_labor=True):
    """Sprechen lassen auf KI-Kiste (dort fehlt Wan 2.2 S2V): LTX-2.5 macht aus Porträt und Sprachaufnahme ein Video,
    in dem die Person lippensynchron spricht – bis 10 Sekunden, Format nach dem Porträt."""
    image = (body.get("reference_image_urls") or [None])[0]
    aspect = "16:9"
    path = url_to_path(image)
    if path:
        from PIL import Image
        with Image.open(path) as im:
            w, h = im.size
        aspect = "9:16" if h > 1.2 * w else "16:9" if w > 1.2 * h else "1:1"
    prompt = str(body.get("prompt") or "").strip() or (
        "The person talks naturally and expressively to the camera, with clear lip movements matching the speech, "
        "subtle head movements and natural blinking. The camera stays still.")
    return ltx25_workflow({"prompt": prompt, "start_image_url": image, "audio_url": body.get("audio_url"),
                           "resolution": body.get("resolution") or "720p", "aspect_ratio": aspect, "fps": 24,
                           "seed": body.get("seed")}, on_labor)


def ltx25_guide_image(workflow, key, url, on_labor, width, height):
    """Bild für LTX: laden, mittig auf das Videoformat zuschneiden, wie in der Vorlage leicht komprimieren."""
    workflow[key] = {"class_type": "LoadImage", "inputs": {"image": upload_image(url, on_labor)}}
    workflow[f"{key}_sized"] = {"class_type": "ImageScale", "inputs": {
        "image": [key, 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}}
    workflow[f"{key}_prep"] = {"class_type": "LTXVPreprocess", "inputs": {"image": [f"{key}_sized", 0], "img_compression": 18}}
    return [f"{key}_prep", 0]


def ltx25_flf_workflow(workflow, body, on_labor, start, width, height, fps):
    """Start- und Endbild nach der offiziellen Vorlage „video_ltx2_5_flf2v“: eine Stufe in voller Größe (8 Schritte),
    die Bilder als Führung (LTXVAddGuide) am ersten und letzten Bild, Stärke 0,7 – danach die Führung wieder
    herausschneiden (LTXVCropGuides). Ohne Startbild führt nur das Endbild (das Video läuft auf das Bild zu)."""
    for unused in ("upmodel", "noise2", "sigmas2"):
        workflow.pop(unused, None)
    workflow["vlat"]["inputs"].update(width=width, height=height)
    cond = ["cond", 0], ["cond", 1], ["vlat", 0]
    for key, url, frame in (("start", start, 0), ("end", body.get("end_image_url"), -1)):
        if not url:
            continue
        image = ltx25_guide_image(workflow, key, url, on_labor, width, height)
        workflow[f"guide_{key}"] = {"class_type": "LTXVAddGuide", "inputs": {
            "positive": cond[0], "negative": cond[1], "vae": ["vvae", 0], "latent": cond[2], "image": image,
            "frame_idx": frame, "strength": 0.7}}
        cond = [f"guide_{key}", 0], [f"guide_{key}", 1], [f"guide_{key}", 2]
    workflow["guider"]["inputs"].update(positive=cond[0], negative=cond[1])
    workflow["av1"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": cond[2], "audio_latent": ["alat", 0]}}
    workflow["sample1"] = {"class_type": "SamplerCustomAdvanced", "inputs": {
        "noise": ["noise1", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas1", 0],
        "latent_image": ["av1", 0]}}
    workflow["split1"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["sample1", 0]}}
    workflow["crop"] = {"class_type": "LTXVCropGuides", "inputs": {
        "positive": cond[0], "negative": cond[1], "latent": ["split1", 0]}}
    workflow["dec"] = {"class_type": "VAEDecodeTiled", "inputs": {
        "samples": ["crop", 2], "vae": ["vvae", 0], "tile_size": 512, "overlap": 64, "temporal_size": 64,
        "temporal_overlap": 8}}
    audio = None
    if "aload" in workflow:  # Sprechen lassen mit Endbild: die Originalaufnahme
        audio = ["aload", 0]
    elif body.get("ton") is not False:
        workflow["adec"] = {"class_type": "LTXVAudioVAEDecode", "inputs": {"samples": ["split1", 1], "audio_vae": ["avae", 0]}}
        audio = ["adec", 0]
    return save_video(workflow, ["dec", 0], "ltx25_startende", fps=float(fps), audio=audio)


# --- Storyboard (KI-Kiste): mehrere Abschnitte mit LTX-2.5, nacheinander gerechnet und mit ffmpeg zusammengesetzt -----
# Jeder Abschnitt: eigener Text, eigene Dauer, optional eigenes Start- und Endbild. Hat ein Abschnitt kein Startbild,
# entscheidet „Übergang“: „Fortlaufend“ – das letzte Bild des vorigen Abschnitts ist das nächste Startbild (gleiche
# Person, eine durchgehende Szene); „Neue Szene“ – Qwen-Image-Edit 2511 malt aus dem Personenbild ein Startbild für
# die neue Szene (gleiche Person, harter Schnitt); „Personenbild“ – jeder Abschnitt beginnt mit dem Personenbild.
# Wie bei der Bilderkette ist jeder Abschnitt ein eigener ComfyUI-Auftrag mit frisch geladenem Modell.
STORYBOARD_MAX, STORYBOARD_MAX_SECONDS = 8, 60
STORYBOARD_SZENE = ("Show exactly the same person as in image 1 – same face, hair, body shape and clothing – in a new "
                    "scene: {prompt}. Photorealistic cinematic film still, natural light, the person clearly visible.")


def storyboard_sections(body):
    sections = [s for s in body.get("abschnitte") or [] if isinstance(s, dict) and str(s.get("prompt") or "").strip()]
    if not sections:
        raise ValueError("Bitte beschreibe mindestens einen Abschnitt – eine Zeile pro Abschnitt.")
    if len(sections) > STORYBOARD_MAX:
        raise ValueError(f"Höchstens {STORYBOARD_MAX} Abschnitte – bitte kürzen.")
    total = sum(max(1, min(int(s.get("duration") or body.get("duration") or 5), 10)) for s in sections)
    if total > STORYBOARD_MAX_SECONDS:
        raise ValueError(f"Zusammen {total} Sekunden – höchstens {STORYBOARD_MAX_SECONDS} Sekunden gehen in einem Storyboard.")
    return sections


def storyboard_section_body(body, section, start):
    return {"prompt": str(section.get("prompt")).strip(), "_uebersetzen": body.get("_uebersetzen"),
            "duration": max(1, min(int(section.get("duration") or body.get("duration") or 5), 10)),
            "resolution": body.get("resolution"), "aspect_ratio": body.get("aspect_ratio"), "fps": body.get("fps"),
            "ton": body.get("ton"), "kamera": section.get("kamera") or body.get("kamera"),
            "start_image_url": start, "end_image_url": section.get("end_image_url")}


def storyboard_check(body, on_labor=True):
    """Vorab (beim Einreihen): Abschnitte, Bilder und Modelldateien prüfen – wie ein Abschnitt gebaut würde."""
    sections = storyboard_sections(body)
    if str(body.get("uebergang")) == "Neue Szene" and not body.get("person_image_url"):
        raise ValueError("Für „Neue Szene“ brauchst du ein Personenbild (Bild 1).")
    first = sections[0].get("start_image_url") or body.get("person_image_url")
    return ltx25_workflow({**storyboard_section_body(body, sections[0], first), "_vorschau": True}, on_labor)


def comfy_run_file(job, workflow, label):
    """Einen Auftrag an ComfyUI schicken, warten, Pfad der ersten Ausgabedatei zurück (None bei Abbruch)."""
    comfy("POST", "/free", {"unload_models": True, "free_memory": True})
    free_ollama_vram()
    prompt_id = comfy("POST", "/prompt", {"prompt": numbered(workflow)})["prompt_id"]
    with render_lock:
        render_ids[job["id"]] = prompt_id
    lost = [0]
    while True:
        entry = comfy_entry(prompt_id, lost)
        if entry:
            break
        time.sleep(1)
    if job["id"] in canceled:
        return None
    if (entry.get("status") or {}).get("status_str") != "success":
        messages = (entry.get("status") or {}).get("messages", [])
        detail = next((m[1].get("exception_message") for m in messages if m[0] == "execution_error"), None)
        raise ValueError(f"{label}: ComfyUI-Fehler: {detail or 'unbekannt'}")
    files = [item for node in (entry.get("outputs") or {}).values() for item in node.get("images", [])
             if item.get("type") == "output"]
    if not files:
        raise ValueError(f"{label} kam ohne Ergebnis zurück.")
    return os.path.join(OUTPUT_DIR, files[0].get("subfolder") or "", files[0]["filename"])


def last_frame(video, out):
    """Letztes Bild eines Videos als PNG (Startbild für den nächsten Abschnitt)."""
    done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-sseof", "-0.5", "-i", video, "-update", "1", "-q:v", "1",
                           out], capture_output=True, text=True, timeout=120)
    if done.returncode != 0 or not os.path.exists(out):
        raise ValueError("Das letzte Bild des Abschnitts ließ sich nicht holen: " + done.stderr[-200:])
    return out


def enqueue_storyboard(model, body):
    sections = storyboard_sections(body)
    kiste_bau(model, storyboard_check, dict(body, _vorschau=True))
    request_id = str(uuid.uuid4())
    if body.get("_besitzer") == VIDEO01:
        VIDEO01_IDS.add(request_id)
    chain_jobs[request_id] = {"status": "queued"}
    with render_lock:
        render_queue.append({"id": request_id, "model": model, "body": body,
                             "run": lambda job: run_storyboard(job, sections)})
        render_lock.notify_all()
    return request_id


def run_storyboard(job, sections):
    state = chain_jobs[job["id"]]
    body = job["body"]
    person = body.get("person_image_url")
    uebergang = str(body.get("uebergang") or "Fortlaufend")
    work = os.path.join(OUTPUT_DIR, LABOR_SUBFOLDER, "storyboard", job["id"][:8])
    os.makedirs(work, exist_ok=True)
    seconds = sum(storyboard_section_body(body, s, None)["duration"] for s in sections)
    with render_lock:  # grob: ~30 s je Videosekunde in 720p (gemessen 2,5 min für 5 s), dazu Szenenbilder
        render_running.update(schaetzung=seconds * (30 if str(body.get("resolution")) != "1080p" else 130)
                              + (60 * len(sections) if uebergang == "Neue Szene" else 0))
    state["status"] = "in_progress"
    pieces, previous = [], None
    try:
        for i, section in enumerate(sections):
            if job["id"] in canceled:
                state["status"] = "canceled"
                return
            kiste_comfy_bereit()
            start = section.get("start_image_url")
            if not start and previous and uebergang == "Fortlaufend":
                start = pattern_link(previous)
            elif not start and person and uebergang == "Neue Szene" and i > 0:
                kiste_vram_warten("labor/tool/bearbeiten")
                scene = {"prompt": STORYBOARD_SZENE.format(prompt=str(section.get("prompt")).strip()),
                         "source_image_url": person, "_uebersetzen": body.get("_uebersetzen", True)}
                still = comfy_run_file(job, edit_workflow("bearbeiten", scene, True), f"Szenenbild {i + 1}")
                if not still:
                    state["status"] = "canceled"
                    return
                start = pattern_link(still)
            elif not start:
                start = person
            part = storyboard_section_body(body, section, start)
            translate_prompt("labor/ltx-2.5", part)
            kiste_vram_warten("labor/ltx-2.5")
            started = time.time()
            video = comfy_run_file(job, ltx25_workflow(part, True), f"Abschnitt {i + 1}")
            if not video:
                state["status"] = "canceled"
                return
            remember_duration(duration_key("labor/ltx-2.5", part), time.time() - started)
            pieces.append(video)
            previous = last_frame(video, os.path.join(work, f"ende-{i + 1}.png"))
        out = os.path.join(OUTPUT_DIR, LABOR_SUBFOLDER, f"storyboard_{time.strftime('%Y-%m-%d_%H-%M-%S')}.mp4")
        if len(pieces) == 1:
            shutil.copy2(pieces[0], out)
        else:
            sound = body.get("ton") is not False
            streams = "".join(f"[{i}:v]" + (f"[{i}:a]" if sound else "") for i in range(len(pieces)))
            args = ["ffmpeg", "-v", "error", "-y"]
            for piece in pieces:
                args += ["-i", piece]
            args += ["-filter_complex", f"{streams}concat=n={len(pieces)}:v=1:a={1 if sound else 0}[v]"
                     + ("[a]" if sound else ""), "-map", "[v]"] + (["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
                                                                    if sound else []) \
                + ["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", out]
            done = subprocess.run(args, capture_output=True, text=True, timeout=900)
            if done.returncode != 0 or not os.path.exists(out):
                raise ValueError("ffmpeg konnte die Abschnitte nicht zusammenfügen: " + done.stderr[-300:])
        state.update(status="completed", url=pattern_link(out))
    except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
        state.update(status="failed", fehler=str(err)[:500])
        print(f"[bruecke] Storyboard {job['id']} gescheitert: {err}", flush=True)


# --- Video-Werkzeuge (Labor-PC) ---------------------------------------------------------

CAMERA_MOVES = {"Heranzoomen": "Zoom In", "Herauszoomen": "Zoom Out", "Schwenk nach links": "Pan Left",
                "Schwenk nach rechts": "Pan Right", "Schwenk nach oben": "Pan Up", "Schwenk nach unten": "Pan Down",
                "Drehung links herum": "Anti Clockwise (ACW)", "Drehung rechts herum": "ClockWise (CW)",
                "Stillstand": "Static"}
BACKGROUND_COLORS = {"Greenscreen": 0x00B140, "Weiß": 0xFFFFFF, "Schwarz": 0x000000}
S2V = {"unet": "wan2.2_s2v_14B_fp8_scaled.safetensors", "audio": "wav2vec2_large_english_fp16.safetensors",
       "lora": "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors"}


def load_video(workflow, body):
    url = body.get("source_video_url")
    if not url:
        raise ValueError("Bitte füge zuerst das Video hinzu.")
    workflow["source"] = {"class_type": "LoadVideo", "inputs": {"file": upload_image(url, True)}}
    workflow["parts"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["source", 0]}}
    return ["parts", 0], ["parts", 1], ["parts", 2]  # Bilder, Ton, Bilder pro Sekunde


def extend_workflow(body, on_labor=True):
    """Video verlängern: Das letzte Bild wird Startbild für Wan 2.2 14B (Bild zu Video), danach angehängt."""
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe, wie es im Video weitergehen soll.")
    workflow = {}
    frames, _audio, fps = load_video(workflow, body)
    workflow["last"] = {"class_type": "ImageFromBatch", "inputs": {"image": frames, "batch_index": 4095, "length": 1}}
    workflow["last_scaled"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
        "image": ["last", 0], "upscale_method": "lanczos", "resolution_steps": 16,
        "megapixels": WAN_MEGAPIXELS.get(str(body.get("resolution")), WAN_MEGAPIXELS["480p"])}}
    workflow["size"] = {"class_type": "GetImageSize", "inputs": {"image": ["last_scaled", 0]}}
    workflow["frames_scaled"] = {"class_type": "ImageScale", "inputs": {
        "image": frames, "upscale_method": "lanczos", "width": ["size", 0], "height": ["size", 1], "crop": "disabled"}}
    wan_base(workflow, wan_files("i2v"), prompt, "Video verlängern")
    workflow["next"] = {"class_type": "WanImageToVideo", "inputs": {
        "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": ["size", 0],
        "height": ["size", 1], "length": wan_length(body), "batch_size": 1, "start_image": ["last_scaled", 0]}}
    wan_sample(workflow, ["next", 0], ["next", 1], ["next", 2], seed=seed_of(body))
    # das erste neue Bild ist das alte letzte Bild – nicht doppelt
    workflow["rest"] = {"class_type": "ImageFromBatch", "inputs": {"image": ["dec", 0], "batch_index": 1, "length": 4096}}
    workflow["joined"] = {"class_type": "ImageBatch", "inputs": {"image1": ["frames_scaled", 0], "image2": ["rest", 0]}}
    return save_video(workflow, ["joined", 0], "verlaengert", fps=fps)


def video_cutout_workflow(body, on_labor=True):
    """Hintergrund aus einem Video entfernen: BiRefNet Bild für Bild, Motiv vor einfarbigem Hintergrund."""
    workflow = {}
    frames, audio, fps = load_video(workflow, body)
    color = BACKGROUND_COLORS.get(str(body.get("background")), BACKGROUND_COLORS["Greenscreen"])
    workflow.update({
        "model": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": "birefnet.safetensors"}},
        "mask": {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["model", 0], "image": frames}},
        "size": {"class_type": "GetImageSize", "inputs": {"image": frames}},
        "backdrop": {"class_type": "EmptyImage", "inputs": {
            "width": ["size", 0], "height": ["size", 1], "batch_size": ["size", 2], "color": color}},
        "comp": {"class_type": "ImageCompositeMasked", "inputs": {
            "destination": ["backdrop", 0], "source": frames, "x": 0, "y": 0, "resize_source": False,
            "mask": ["mask", 0]}},
    })
    return save_video(workflow, ["comp", 0], "freigestellt", fps=fps, audio=audio)


def speak_workflow(body, on_labor=True):
    """Sprechen lassen: Wan 2.2 S2V macht aus einem Porträt und einer Sprachaufnahme (WAV) ein Video mit
    passenden Lippenbewegungen – ein Abschnitt von 77 Bildern (knapp 5 Sekunden)."""
    image, audio_url = (body.get("reference_image_urls") or [None])[0], body.get("audio_url")
    if not image or not audio_url:
        raise ValueError("Für „Sprechen lassen“ brauchst du ein Bild der Person und eine Sprachaufnahme (WAV).")
    # KI-Kiste: LTX-2.5 (schnell, bis 10 s, Bild + Ton → Video) ist Standard; Wan S2V nur, wenn im Studio gewählt
    # (Einstellung „modell“ – das Studio bietet sie nur an, wenn S2V auf kiste liegt). Auf dem PC wie bisher S2V.
    if KI_KISTE and not str(body.get("modell") or "").startswith("Wan"):
        return ltx25_speak_workflow(body, on_labor)
    require_files([("diffusion_models", S2V["unet"]), ("loras", S2V["lora"]), ("audio_encoders", S2V["audio"]),
                   ("text_encoders", WAN_TE), ("vae", WAN_VAE)], "Sprechen lassen", True)
    prompt = str(body.get("prompt") or "").strip() or "The person talks naturally and looks into the camera."
    workflow = {}
    ref, width, height = scaled_image(workflow, "ref", image, body)
    workflow.update({
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_TE, "type": "wan", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_VAE}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "CLIPTextEncode", "inputs": {"text": WAN_NEGATIVE, "clip": ["clip", 0]}},
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": S2V["unet"], "weight_dtype": "default"}},
        "lora": {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["unet", 0], "lora_name": S2V["lora"], "strength_model": 1.0}},
        "shift": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["lora", 0], "shift": 8.0}},
        "audio": {"class_type": "LoadAudio", "inputs": {"audio": upload_image(audio_url, True)}},
        "encoder": {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": S2V["audio"]}},
        "speech": {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["encoder", 0], "audio": ["audio", 0]}},
        "s2v": {"class_type": "WanSoundImageToVideo", "inputs": {
            "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": width, "height": height,
            "length": 77, "batch_size": 1, "audio_encoder_output": ["speech", 0], "ref_image": ref}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["shift", 0], "positive": ["s2v", 0], "negative": ["s2v", 1], "latent_image": ["s2v", 2],
            "seed": random.randint(0, 2**48), "steps": 4, "cfg": 1.0, "sampler_name": "euler",
            "scheduler": "simple", "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
    })
    return save_video(workflow, ["dec", 0], "sprechen", audio=["audio", 0])


def camera_workflow(body, on_labor=True):
    """Kamerafahrt: Wan 2.2 Fun Camera bewegt die Kamera über ein Startbild (Zoom, Schwenk, Drehung)."""
    start = body.get("start_image_url")
    if not start:
        raise ValueError("Bitte füge das Startbild hinzu, über das die Kamera fahren soll.")
    prompt = str(body.get("prompt") or "").strip() or "Smooth cinematic camera movement."
    workflow = {}
    wan_base(workflow, wan_files("fun_camera"), prompt, "Kamerafahrt")
    image, width, height = scaled_image(workflow, "start", start, body)
    length = wan_length(body)
    workflow["camera"] = {"class_type": "WanCameraEmbedding", "inputs": {
        "camera_pose": CAMERA_MOVES.get(str(body.get("camera")), "Zoom In"), "width": width, "height": height,
        "length": length, "speed": 1.0}}
    workflow["frames"] = {"class_type": "WanCameraImageToVideo", "inputs": {
        "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": width, "height": height,
        "length": length, "batch_size": 1, "start_image": image, "camera_conditions": ["camera", 0]}}
    wan_sample(workflow, ["frames", 0], ["frames", 1], ["frames", 2], seed=seed_of(body))
    return save_video(workflow, ["dec", 0], "kamerafahrt")


# Runde 2: Bewegung übertragen (Wan Animate 2), Person tauschen (SCAIL-2) und Kleidung ändern (Wan 2.2 Fun VACE).
# Alle drei nehmen ein Video aus dem KI-Studio; es wird vorher mit ffmpeg auf 16 Bilder pro Sekunde (Wan-Takt)
# gebracht und gekürzt, damit Bild und Ton zum Ergebnis passen.
WAN_FPS = 16
CLIP_VISION, SAM3 = "clip_vision_h.safetensors", "sam3.1_multiplex_fp16.safetensors"
ANIMATE = "wan_animate_2_distill_int8_convrot.safetensors"
# int8 rechnet die W7900 nativ, fp8 nur nachgebildet – int8 nehmen, wenn es da ist (bei SCAIL kaum schneller)
SCAIL_UNETS = ("wan2.1_14B_SCAIL_2_int8_convrot.safetensors", "wan2.1_14B_SCAIL_2_fp8_scaled.safetensors")
SCAIL = {"dpo": "wan2.1_SCAIL_2_DPO_lora_bf16.safetensors",
         "distill": "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors"}
SCAIL_CHUNK, SCAIL_OVERLAP = 81, 5  # so wurde SCAIL-2 trainiert: Abschnitte à 81 Bilder, 5 davon überlappen
GARMENTS = {"Ganze Kleidung": "clothing", "Oberteil": "shirt", "Jacke": "jacket", "Hose": "pants",
            "Kleid": "dress", "Rock": "skirt", "Schuhe": "shoes"}


def frames_4n1(count):
    """Wan rechnet mit 4·n + 1 Bildern."""
    return max(5, (int(count) - 1) // 4 * 4 + 1)


def video_frames_available(path, seconds):
    """Wie viele Bilder im 16er-Takt das Video für höchstens `seconds` Sekunden hergibt."""
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path],
                         capture_output=True, text=True, timeout=60)
    try:
        duration = float(json.loads(out.stdout)["format"]["duration"])
    except (ValueError, KeyError):
        raise ValueError("Das Video lässt sich nicht lesen. Ist es ein normales MP4- oder WebM-Video?") from None
    return int(min(duration, seconds) * WAN_FPS)


def prepared_video(workflow, body, frames):
    """Quellvideo auf 16 Bilder pro Sekunde und genau `frames` Bilder (Ton gleich lang) bringen, höchstens
    1280 Pixel, hochladen und laden. Gibt Bilder und Ton zurück."""
    path = url_to_path(body.get("source_video_url"))
    if not path:
        raise ValueError("Bitte füge zuerst das Video hinzu (hochgeladen oder im KI-Studio erzeugt).")
    tmp = os.path.join(os.environ.get("XDG_RUNTIME_DIR") or "/tmp", f"studio-video-{uuid.uuid4().hex[:8]}.mp4")
    scale = "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    try:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vf", f"fps={WAN_FPS},{scale}",
                        "-frames:v", str(frames), "-t", f"{frames / WAN_FPS:.3f}", "-c:v", "libx264", "-crf", "15",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", tmp],
                       check=True, capture_output=True, timeout=300)
        name = upload_file(tmp, True, os.path.basename(tmp))
    except subprocess.CalledProcessError as err:
        raise ValueError("Das Video ließ sich nicht umwandeln: " + err.stderr.decode(errors="replace")[-200:]) from None
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    workflow["source"] = {"class_type": "LoadVideo", "inputs": {"file": name}}
    workflow["parts"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["source", 0]}}
    return ["parts", 0], ["parts", 1]


def fitted_size(workflow, frames, step):
    """Breite und Höhe mit dem Seitenverhältnis des Videos, Fläche wie 832×480, Vielfache von `step`."""
    workflow["in_size"] = {"class_type": "GetImageSize", "inputs": {"image": frames}}
    for key, expr in (("width", f"floor(sqrt(399360 * a / b) / {step}) * {step}"),
                      ("height", f"floor(sqrt(399360 * b / a) / {step}) * {step}")):
        workflow[key] = {"class_type": "ComfyMathExpression", "inputs": {
            "expression": expr, "values.a": ["in_size", 0], "values.b": ["in_size", 1]}}
    workflow["scaled"] = {"class_type": "ImageScale", "inputs": {
        "image": frames, "upscale_method": "area", "width": ["width", 1], "height": ["height", 1], "crop": "center"}}
    return ["scaled", 0], ["width", 1], ["height", 1]


def wan_text(workflow, prompt):
    workflow.update({
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_TE, "type": "wan", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_VAE}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["clip", 0]}},
        "neg": {"class_type": "CLIPTextEncode", "inputs": {"text": WAN_NEGATIVE, "clip": ["clip", 0]}},
    })


def first_reference(body, label):
    url = (body.get("reference_image_urls") or [None])[0]
    if not url:
        raise ValueError(f"Für „{label}“ brauchst du ein Bild der Person oder Figur als Vorlage.")
    return url


def motion_workflow(body, on_labor=True):
    """Bewegung übertragen: Wan Animate 2 (destilliert) lässt die Figur aus dem Vorlagebild die Bewegung aus
    dem Video nachmachen – Körper, Hände und Mimik. Hintergrund und Aussehen kommen aus dem Text."""
    ref_url = first_reference(body, "Bewegung übertragen")
    require_files([("diffusion_models", ANIMATE), ("clip_vision", CLIP_VISION), ("text_encoders", WAN_TE),
                   ("vae", WAN_VAE)], "Bewegung übertragen", True)
    path = url_to_path(body.get("source_video_url"))
    if not path:
        raise ValueError("Bitte füge zuerst das Video mit der Bewegung hinzu.")
    length = frames_4n1(video_frames_available(path, int(body.get("duration") or 5)))
    prompt = str(body.get("prompt") or "").strip() or (
        "Character appearance description: exactly the character from the reference image, same face, hair, "
        "body and clothing.\nBackground description: the same surroundings as in the reference image.")
    workflow = {}
    frames, audio = prepared_video(workflow, {**body}, length)
    pose, width, height = fitted_size(workflow, frames, 16)
    wan_text(workflow, prompt)
    windows = length > 81  # längere Videos in überlappenden Fenstern à 81 Bilder (21 latente Bilder)
    workflow.update({
        "ref": {"class_type": "LoadImage", "inputs": {"image": upload_image(ref_url, True)}},
        "ref_scaled": {"class_type": "ImageScale", "inputs": {
            "image": ["ref", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}},
        "pose_text": {"class_type": "CLIPTextEncode", "inputs": {
            "text": "A reference video of a person performing the motion.", "clip": ["clip", 0]}},
        "vision": {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": CLIP_VISION}},
        "ref_vision": {"class_type": "CLIPVisionEncode", "inputs": {
            "clip_vision": ["vision", 0], "image": ["ref_scaled", 0], "crop": "none"}},
        "pose_first": {"class_type": "ImageFromBatch", "inputs": {"image": pose, "batch_index": 0, "length": 1}},
        "pose_vision": {"class_type": "CLIPVisionEncode", "inputs": {
            "clip_vision": ["vision", 0], "image": ["pose_first", 0], "crop": "none"}},
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": ANIMATE, "weight_dtype": "default"}},
        "cache": {"class_type": "WanAnimate2Cache", "inputs": {
            "model": ["windows" if windows else "unet", 0], "device": "cpu" if windows else "gpu", "dtype": "int8"}},
        "shift": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["cache", 0], "shift": 5.0}},
        "anim": {"class_type": "WanAnimate2ToVideo", "inputs": {
            "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": width, "height": height,
            "length": length, "batch_size": 1, "video_frame_offset": 0, "pose_strength": 1.0,
            "pose_start_percent": 0.0, "pose_end_percent": 1.0, "reference_image_strength": 1.0,
            "reference_image": ["ref_scaled", 0], "pose_video": pose, "clip_vision_output": ["ref_vision", 0],
            "positive_pose": ["pose_text", 0], "clip_vision_output_pose": ["pose_vision", 0]}},
        "sigmas": {"class_type": "BasicScheduler", "inputs": {
            "model": ["cache", 0], "scheduler": "simple", "steps": 10, "denoise": 1.0}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "lcm"}},
        "sample": {"class_type": "SamplerCustom", "inputs": {
            "model": ["shift", 0], "add_noise": True, "noise_seed": random.randint(0, 2**48), "cfg": 1.0,
            "positive": ["anim", 0], "negative": ["anim", 1], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
            "latent_image": ["anim", 2]}},
        "trim": {"class_type": "TrimVideoLatent", "inputs": {"samples": ["sample", 0], "trim_amount": ["anim", 3]}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["trim", 0], "vae": ["vae", 0]}},
    })
    if windows:
        workflow["windows"] = {"class_type": "ContextWindowsManual", "inputs": {
            "model": ["unet", 0], "context_length": 21, "context_overlap": 8, "context_schedule": "standard_static",
            "context_stride": 1, "closed_loop": False, "fuse_method": "pyramid", "dim": 2, "freenoise": True,
            "cond_retain_index_list": "0", "split_conds_to_windows": False, "latent_retain_index_list": "",
            "causal_window_fix": True}}
    return save_video(workflow, ["dec", 0], "bewegung", fps=float(WAN_FPS), audio=audio)


def scail_chunks(available):
    """Abschnittslängen für SCAIL-2: erster Abschnitt bis 81 Bilder, jeder weitere bringt bis zu 76 neue."""
    chunks = [frames_4n1(min(available, SCAIL_CHUNK))]
    rest = available - chunks[0]
    while rest >= 4:
        chunks.append(frames_4n1(min(SCAIL_CHUNK, rest + SCAIL_OVERLAP)))
        rest -= chunks[-1] - SCAIL_OVERLAP
    return chunks


SCAIL_BLUE, SCAIL_WHITE, SCAIL_BLACK = 0x0000FF, 0xFFFFFF, 0x000000


def person_mask_nodes(key, images, mask, background):
    """SCAIL-Maske: wo SAM3 eine Person sieht blau, sonst `background`; Ergebnis in "<key>_mask"."""
    return {
        f"{key}_size": {"class_type": "GetImageSize", "inputs": {"image": images}},
        **{f"{key}_{name}": {"class_type": "EmptyImage", "inputs": {
            "width": [f"{key}_size", 0], "height": [f"{key}_size", 1], "batch_size": [f"{key}_size", 2],
            "color": color}} for name, color in (("bg", background), ("blue", SCAIL_BLUE))},
        f"{key}_mask": {"class_type": "ImageCompositeMasked", "inputs": {
            "destination": [f"{key}_bg", 0], "source": [f"{key}_blue", 0], "x": 0, "y": 0,
            "resize_source": False, "mask": mask}},
    }


def person_video_workflow(body, on_labor=True):
    """Person im Video tauschen: SCAIL-2 ersetzt die Person im Video durch die aus dem Vorlagebild – Bewegung,
    Szene und Licht bleiben. SAM3 findet die Person in Video und Bild; lange Videos laufen in Abschnitten.
    Die farbigen Masken (Person blau, im Video auf Weiß, im Bild auf Schwarz – wie SCAIL2ColoredMask bei einer
    Person) entstehen aus SAM3_Detect Bild für Bild: SAM3_VideoTrack stürzte auf der W7900 immer wieder mit
    einem GPU-Speicherfehler ab."""
    ref_url = first_reference(body, "Person im Video tauschen")
    unets = labor_files("diffusion_models")
    unet = next((name for name in SCAIL_UNETS if name in unets), SCAIL_UNETS[-1])
    require_files([("diffusion_models", unet), ("loras", SCAIL["dpo"]), ("loras", SCAIL["distill"]),
                   ("clip_vision", CLIP_VISION), ("checkpoints", SAM3), ("text_encoders", WAN_TE), ("vae", WAN_VAE)],
                  "Person im Video tauschen", True)
    path = url_to_path(body.get("source_video_url"))
    if not path:
        raise ValueError("Bitte füge zuerst das Video hinzu, in dem die Person getauscht werden soll.")
    chunks = scail_chunks(video_frames_available(path, int(body.get("duration") or 5)))
    total = chunks[0] + sum(c - SCAIL_OVERLAP for c in chunks[1:])
    prompt = str(body.get("prompt") or "").strip() or (
        "The person from the reference image performs exactly the same actions as in the video, "
        "in the same scene with the same lighting and camera.")
    workflow = {}
    frames, audio = prepared_video(workflow, body, total)
    _scaled, width, height = fitted_size(workflow, frames, 32)
    wan_text(workflow, prompt)
    workflow.update({
        "ref": {"class_type": "LoadImage", "inputs": {"image": upload_image(ref_url, True)}},
        "ref_small": {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": ["ref", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}},
        "vision": {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": CLIP_VISION}},
        "ref_vision": {"class_type": "CLIPVisionEncode", "inputs": {
            "clip_vision": ["vision", 0], "image": ["ref_small", 0], "crop": "none"}},
        "sam": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": SAM3}},
        "sam_text": {"class_type": "CLIPTextEncode", "inputs": {"text": "person", "clip": ["sam", 1]}},
        "ref_found": {"class_type": "SAM3_Detect", "inputs": {
            "model": ["sam", 0], "image": ["ref_small", 0], "threshold": 0.5, "refine_iterations": 2,
            "individual_masks": False, "conditioning": ["sam_text", 0]}},
        **person_mask_nodes("ref", ["ref_small", 0], ["ref_found", 0], SCAIL_BLACK),
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "dpo": {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["unet", 0], "lora_name": SCAIL["dpo"], "strength_model": 1.0}},
        "distill": {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["dpo", 0], "lora_name": SCAIL["distill"], "strength_model": 0.8}},
        "shift": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["distill", 0], "shift": 5.0}},
        "sigmas": {"class_type": "BasicScheduler", "inputs": {
            "model": ["distill", 0], "scheduler": "simple", "steps": 6, "denoise": 1.0}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
    })
    seed, start, joined = random.randint(0, 2**48), 0, None
    for i, length in enumerate(chunks):
        workflow[f"cut{i}"] = {"class_type": "ImageFromBatch", "inputs": {
            "image": frames, "batch_index": start, "length": length}}
        workflow[f"pose{i}"] = {"class_type": "ImageScale", "inputs": {
            "image": [f"cut{i}", 0], "upscale_method": "area", "width": width, "height": height, "crop": "center"}}
        workflow[f"found{i}"] = {"class_type": "SAM3_Detect", "inputs": {
            "model": ["sam", 0], "image": [f"pose{i}", 0], "threshold": 0.5, "refine_iterations": 2,
            "individual_masks": False, "conditioning": ["sam_text", 0]}}
        workflow.update(person_mask_nodes(f"pose{i}", [f"pose{i}", 0], [f"found{i}", 0], SCAIL_WHITE))
        workflow[f"scail{i}"] = {"class_type": "WanSCAILToVideo", "inputs": {
            "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": width, "height": height,
            "length": length, "batch_size": 1, "pose_strength": 1.0, "pose_start": 0.0, "pose_end": 1.0,
            "video_frame_offset": 0, "previous_frame_count": SCAIL_OVERLAP, "replacement_mode": True,
            "pose_video": [f"pose{i}", 0], "pose_video_mask": [f"pose{i}_mask", 0], "reference_image": ["ref_small", 0],
            "reference_image_mask": ["ref_mask", 0], "clip_vision_output": ["ref_vision", 0],
            **({"previous_frames": [f"dec{i - 1}", 0]} if i else {})}}
        workflow[f"sample{i}"] = {"class_type": "SamplerCustom", "inputs": {
            "model": ["shift", 0], "add_noise": True, "noise_seed": seed, "cfg": 1.0,
            "positive": [f"scail{i}", 0], "negative": [f"scail{i}", 1], "sampler": ["sampler", 0],
            "sigmas": ["sigmas", 0], "latent_image": [f"scail{i}", 2]}}
        workflow[f"dec{i}"] = {"class_type": "VAEDecode", "inputs": {"samples": [f"sample{i}", 1], "vae": ["vae", 0]}}
        if i == 0:
            joined = [f"dec{i}", 0]
        else:
            # die ersten 5 Bilder wiederholen das Ende des vorigen Abschnitts; Farben an dessen letztes Bild angleichen
            workflow[f"new{i}"] = {"class_type": "ImageFromBatch", "inputs": {
                "image": [f"dec{i}", 0], "batch_index": SCAIL_OVERLAP, "length": 4096}}
            workflow[f"last{i}"] = {"class_type": "ImageFromBatch", "inputs": {
                "image": [f"dec{i - 1}", 0], "batch_index": -1, "length": 1}}
            workflow[f"color{i}"] = {"class_type": "ColorTransfer", "inputs": {
                "image_target": [f"new{i}", 0], "image_ref": [f"last{i}", 0], "method": "reinhard_lab",
                "source_stats": "per_frame", "strength": 1.0}}
            workflow[f"joined{i}"] = {"class_type": "ImageBatch", "inputs": {"image1": joined, "image2": [f"color{i}", 0]}}
            joined = [f"joined{i}", 0]
        start += length - SCAIL_OVERLAP
    return save_video(workflow, joined, "person-getauscht", fps=float(WAN_FPS), audio=audio)


def clothing_workflow(body, on_labor=True):
    """Kleidung im Video ändern: SAM3 findet das Kleidungsstück in jedem Bild, Wan 2.2 Fun VACE malt es nach
    der Beschreibung (und optional einem Foto der Kleidung) neu – Person, Bewegung und Szene bleiben."""
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe die neue Kleidung, z. B. „eine rote Lederjacke“.")
    path = url_to_path(body.get("source_video_url"))
    if not path:
        raise ValueError("Bitte füge zuerst das Video hinzu.")
    files = {half: (f"wan2.2_fun_vace_{half}_noise_14B_fp8_scaled.safetensors",
                    f"wan2.2_t2v_lightx2v_4steps_lora_v1.1_{half}_noise.safetensors") for half in ("high", "low")}
    require_files([("checkpoints", SAM3)], "Kleidung ändern", True)
    length = frames_4n1(min(81, video_frames_available(path, 5)))
    workflow = {}
    frames, audio = prepared_video(workflow, body, length)
    scaled, width, height = fitted_size(workflow, frames, 16)
    wan_base(workflow, files, f"{prompt}. Same person, same face, same pose and movement, same background.",
             "Kleidung ändern")
    garment = GARMENTS.get(str(body.get("garment")), "clothing")
    workflow.update({
        "sam": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": SAM3}},
        "sam_text": {"class_type": "CLIPTextEncode", "inputs": {"text": garment, "clip": ["sam", 1]}},
        "found": {"class_type": "SAM3_Detect", "inputs": {
            "model": ["sam", 0], "image": scaled, "threshold": 0.4, "refine_iterations": 2,
            "individual_masks": False, "conditioning": ["sam_text", 0]}},
        "mask": {"class_type": "GrowMask", "inputs": {"mask": ["found", 0], "expand": 12, "tapered_corners": True}},
        # wie in der offiziellen Vorlage: die Maskenfläche im Steuervideo ausblenden
        "keep": {"class_type": "InvertMask", "inputs": {"mask": ["mask", 0]}},
        "keep_img": {"class_type": "MaskToImage", "inputs": {"mask": ["keep", 0]}},
        "control": {"class_type": "ImageCompositeMasked", "inputs": {
            "destination": scaled, "source": ["keep_img", 0], "x": 0, "y": 0, "resize_source": True,
            "mask": ["mask", 0]}},
        "vace": {"class_type": "WanVaceToVideo", "inputs": {
            "positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0], "width": width, "height": height,
            "length": length, "batch_size": 1, "strength": 1.0, "control_video": ["control", 0],
            "control_masks": ["mask", 0]}},
    })
    garment_url = (body.get("reference_image_urls") or [None])[0]
    if garment_url:
        workflow["garment"] = {"class_type": "LoadImage", "inputs": {"image": upload_image(garment_url, True)}}
        workflow["garment_scaled"] = {"class_type": "ImageScale", "inputs": {
            "image": ["garment", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "disabled"}}
        workflow["vace"]["inputs"]["reference_image"] = ["garment_scaled", 0]
    wan_sample(workflow, ["vace", 0], ["vace", 1], ["vace", 2], seed=seed_of(body))
    # ein Vorlagebild steht als zusätzliches Bild am Anfang – wieder abschneiden
    workflow["trim"] = {"class_type": "TrimVideoLatent", "inputs": {"samples": ["sample_low", 0], "trim_amount": ["vace", 3]}}
    workflow["dec"]["inputs"]["samples"] = ["trim", 0]
    return save_video(workflow, ["dec", 0], "kleidung", fps=float(WAN_FPS), audio=audio)


SEEDVR2_ZIEL = {"1080p": 1920, "1440p": 2560}  # längere Seite


def video_sharpen_workflow(body, on_labor=True):
    """Video schärfer machen: nach der Vorlage „SeedVR2 3B: Upscale Video“ – erst klassisch auf die Zielgröße, dann
    ergänzt SeedVR2 in einem Schritt die Details; lange Videos in Zeitabschnitten, die in den freien Grafikspeicher
    passen (SeedVR2TemporalChunk, je 21 Bilder). Ton und Bildrate bleiben."""
    unet = seedvr2_model(on_labor)
    require_files([("diffusion_models", unet), ("vae", SEEDVR2_VAE)], "Video schärfer machen", on_labor)
    workflow = {}
    frames, audio, fps = load_video(workflow, body)
    # Kacheln 256 statt 512 (Vorlage): der SeedVR2-VAE kodiert je Kachel alle Bilder auf einmal – mit 512 wollte er für
    # 5 s in 1080p 28,7 GB am Stück (Test kiste 21.11.2026, CUDA out of memory)
    tiles = {"tile_size": 256, "overlap": 64, "temporal_size": 16, "temporal_overlap": 4}
    workflow.update({
        "resize": {"class_type": "ResizeImageMaskNode", "inputs": {
            "input": frames, "resize_type": "scale longer dimension",
            "resize_type.longer_size": SEEDVR2_ZIEL.get(str(body.get("ziel")), 1920), "scale_method": "lanczos"}},
        "pre": {"class_type": "SeedVR2Preprocess", "inputs": {"resized_images": ["resize", 0]}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": SEEDVR2_VAE}},
        "enc": {"class_type": "VAEEncodeTiled", "inputs": {"pixels": ["pre", 0], "vae": ["vae", 0], **tiles}},
        "chunks": {"class_type": "SeedVR2TemporalChunk", "inputs": {
            # feste Abschnitte à 21 Bilder statt „auto“: auto nimmt sich den ganzen freien Grafikspeicher – auf kiste
            # sollen andere Konten daneben noch Platz haben
            "latent": ["enc", 0], "temporal_overlap": 0, "chunking_mode": "manual",
            "chunking_mode.frames_per_chunk": 21}},
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "cond": {"class_type": "SeedVR2Conditioning", "inputs": {"model": ["unet", 0], "vae_conditioning": ["chunks", 0]}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["unet", 0], "positive": ["cond", 0], "negative": ["cond", 1], "latent_image": ["chunks", 0],
            "seed": random.randint(0, 2**48), "steps": 1, "cfg": 1.0, "sampler_name": "euler",
            "scheduler": "simple", "denoise": 1.0}},
        "merge": {"class_type": "SeedVR2TemporalMerge", "inputs": {"latents": ["sample", 0], "temporal_overlap": ["chunks", 1]}},
        "dec": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["merge", 0], "vae": ["vae", 0], **tiles}},
        "post": {"class_type": "SeedVR2PostProcessing", "inputs": {
            "images": ["dec", 0], "original_resized_images": ["resize", 0], "color_correction_method": "lab"}},
    })
    return save_video(workflow, ["post", 0], "geschaerft", fps=fps, audio=audio)


VIDEO_TOOLS = {
    "verlaengern": ("Video verlängern", extend_workflow),
    "schaerfer": ("Video schärfer machen", video_sharpen_workflow),
    "video-freistellen": ("Video-Hintergrund entfernen", video_cutout_workflow),
    "sprechen": ("Sprechen lassen", speak_workflow),
    "kamera": ("Kamerafahrt", camera_workflow),
    "bewegung": ("Bewegung übertragen", motion_workflow),
    "video-person": ("Person im Video tauschen", person_video_workflow),
    "kleidung": ("Kleidung ändern", clothing_workflow),
}


# --- Bild-Werkzeuge (auf diesem PC und auf kiste gleich) --------------------------------
# Bearbeiten mit FLUX.2 Klein 4B (≈ 8 GB VRAM): jedes Eingabebild wird als Vorlage (ReferenceLatent) angehängt;
# im Text heißen sie "image 1", "image 2" … – im Studio schreibt man dafür @Bild1, @Bild2 …

TOOL_PROMPTS = {
    "bearbeiten": "{prompt}",
    "hintergrund": "Replace the background of image 1 with: {prompt}. Keep the main subject exactly as it is "
                   "(same pose, face, clothing and proportions) and adapt the lighting to the new background.",
    "person": "Replace the person in image 1 with the person from image 2: use the face, hair, age, skin and "
              "body shape of the person from image 2. Keep the clothing, pose, framing, lighting and background "
              "of image 1. {prompt}",
    # {stil} = der Aufbau des Blatts aus CHARAKTER_STILE (Einstellung „Stil“). Bildtest 19.11.2026: der alte Satz
    # „plus a close-up of the face“ ergab ein winziges, teils durchsichtiges Gesicht in der Ecke.
    "charakter": "Professional character reference sheet of exactly the same character as in image 1. Keep its "
                 "species, face, hair, skin or fur, body proportions, colors, accessories and outfit exactly as in "
                 "image 1 – do not redesign it, and keep the rendering style of image 1 (a photo stays a realistic "
                 "photo, an illustration stays an illustration). {stil} Every detail identical in all views, the "
                 "hairstyle the same from every side. Plain light grey studio background instead of the background "
                 "of image 1, soft even lighting. No text, no labels, no frames. {prompt}",
    # Fashion-Sheet (19.11.2026): fotorealistisch statt nur Schnittzeichnung, damit man die Kleidung 1:1 einer
    # anderen Person anziehen kann. {stil} = die Darstellung aus FASHION_STILE (Einstellung „Stil“).
    "fashion": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same colors, "
               "fabrics, textures, patterns, prints, buttons, zips, pockets, collars and lengths, true to image 1. "
               "Include every visible piece – outer layer, the garment underneath, trousers or skirt and shoes – and "
               "add nothing that is not in image 1. Show them without the person: no body, no face, no skin. "
               "{stil} {prompt}",
    # 3D-Ansicht veredeln (Fashion-Pipeline): Die 3D-Ausgabe (z. B. aus CLO 3D) gibt alles vor, die KI macht sie
    # nur fotorealistisch. Bildtest 17.11.2026 (Avatar „Charlotte“, sechs Blickwinkel, ein Gesicht als Vorlage):
    # ohne diese Sätze dreht FLUX.2 eine Rückansicht nach vorne und macht aus einer Nahaufnahme ein Ganzkörperbild.
    # {ansicht}: was Gemma über die 3D-Ansicht sagt (view_note) – bei 99 % Rauschen sehen Vorder- und Rückansicht
    # im Umriss gleich aus. Ohne den Satz drehte sich eine Rückansicht bei 2 von 4 Zufallswerten nach vorne; ein
    # allgemeiner Satz („von hinten bleibt von hinten“) machte dafür aus allen Ansichten Rückansichten. Mit dem
    # Satz je Ansicht stimmten alle Proben (Bildtest 17.11.2026).
    "veredeln": "Photorealistic photograph. Recreate image 1 as a real photo: keep the exact pose, body, framing, "
                "camera angle and distance of image 1, and keep everything in image 1 in its place – clothing, "
                "objects and room. {ansicht}{prompt} Natural skin texture, real fabric with fine detail and natural "
                "folds, realistic light, no 3D render look.",
}
# „Stil“ des Fashion-Sheets (Einstellung im Studio). Die ersten drei sind fotorealistisch und taugen als Vorlage
# zum Anziehen (Person tauschen, Kleidung ändern); „Technische Zeichnung“ ist das alte Schnittmuster-Blatt.
FASHION_STILE = {
    "Flatlay": "Professional e-commerce flat lay photograph seen from directly above: every garment appears exactly "
               "once, laid out flat and neatly on a plain white background, separated with even space between them, "
               "not overlapping, each one complete in its full length and fully visible, front side up, trousers "
               "laid straight with both legs, the shoes as a pair. Soft even studio light, "
               "gentle realistic shadows, true colors, real fabric texture with natural folds, sharp detail. "
               "No text, no labels.",
    "Unsichtbare Puppe": "Professional e-commerce product photograph in the invisible mannequin (ghost mannequin) "
                         "technique: each garment keeps its worn three-dimensional shape as if worn by an invisible "
                         "body, hollow neck opening, no visible mannequin. Every garment shown twice side by side, "
                         "front view and back view, arranged in a clean grid on a plain light grey background, the "
                         "shoes as a pair. Soft even studio light, true colors, real fabric texture, sharp detail. "
                         "No text, no labels.",
    # erste Fassung mit Detailaufnahmen (Stoff, Knöpfe) war dem kleinen FLUX zu viel: doppelte und erfundene Teile
    "Produktblatt": "Clean photorealistic fashion catalog sheet on a plain white background, arranged in two "
                    "columns: the left column shows the front of each garment, the right column shows the back of "
                    "the same garment, one row per garment, every garment exactly once per column, each complete "
                    "and fully visible, plus the shoes as a pair at the bottom. Soft even studio light, true "
                    "colors, real fabric texture, sharp detail. No text, no labels.",
    "Technische Zeichnung": "Show them as a technical flat sketch: every garment laid flat and separated, front and "
                            "back view, clean outlines, visible seams and stitching like a sewing pattern, plain "
                            "white background. No text, no labels.",
}
# Bildtest 19.11.2026 (FLUX 3 Klein, zwei Fotos, gleicher Seed): die unsichtbare Puppe traf Länge, Taschen, Kapuze und
# Schuhe am genauesten und zeigt vorne und hinten; Flatlay kürzte den Mantel und teilte Hosen in zwei Teile.
FASHION_STIL_STANDARD = "Unsichtbare Puppe"
# „Stil“ des Charakter-Sheets. Bildtest 19.11.2026 (FLUX 3 Klein, 16:9, Fuchs-Figur und zwei Fotos, zwei Seeds): alle
# drei stimmig; „head to toe“ hält die Füße im Bild, „turned 45 degrees“ macht aus der ¾-Ansicht keine zweite
# Vorderansicht.
CHARAKTER_STILE = {
    "Ansichten + Gesicht": "On the left, four full-body views from head to toe in one row, all at the same height "
                           "and scale, standing on the same ground line in the same relaxed neutral pose: front "
                           "view, side view in profile, back view and three-quarter view turned 45 degrees. On the "
                           "right, one large close-up portrait of the face, seen from the front.",
    "Turnaround": "Five full-body views from head to toe in one row, evenly spaced, all at the same height and scale, "
                  "standing on the same ground line in the same relaxed neutral pose, the character turning step by "
                  "step: front view, three-quarter view turned 45 degrees to the side, side view in profile, "
                  "three-quarter back view, back view.",
    "Modellblatt": "Top row: three small full-body views, each complete from the top of the head down to the shoes, "
                   "at the same height and scale on one ground line – front view, side view in profile and back "
                   "view. Bottom row: three head-and-shoulders close-ups of the same face – front view, side "
                   "profile, and three-quarter view turned 45 degrees.",
}
# Werkzeug → (Stile, Standard): was {stil} im Werkzeug-Prompt wird
SHEET_STILE = {"fashion": (FASHION_STILE, FASHION_STIL_STANDARD),
               "charakter": (CHARAKTER_STILE, "Ansichten + Gesicht")}
# „Blatt mit Details“ (Charakter-Sheet, nur auf diesem PC): Auf einem einzigen Bild ist für Seite, vorne, hinten,
# ein scharfes Gesicht und Nahaufnahmen kein Platz. Deshalb rechnet FLUX 3 Klein jede Kachel einzeln in voller
# Auflösung (gleiche Vorlage, gleicher Zufallswert) und ComfyUI setzt sie im selben Auftrag zu einem Blatt
# zusammen. Auf kiste (Qwen) gilt dafür „Ansichten + Gesicht“, weil der Stil nicht in CHARAKTER_STILE steht.
# Bildtest 19.11.2026 (Fuchs-Figur, drei Fotos): Ansichten passen zusammen, Gesicht scharf; Nahaufnahmen quer (5:2)
# waren eher Halbtotalen. Auf Hendriks Wunsch (19.11.) geht das Gesicht bis zum Ausschnitt (Kette, Ohrringe) und
# eine Hände-Kachel zeigt Nägel, Ringe und Armbänder. Werden Ringe, Uhr oder Ohrringe im Text genannt, malt FLUX sie
# auch Figuren ohne Schmuck („add no jewelry …“ half nicht) – „everything worn … exactly as in image 1 and nothing
# added“ hält sich an die Vorlage, der Fuchs behält dann auch seine Pfoten (Runde d, 4 Figuren). Jede Kachel
# wird im Format ihres Felds gerechnet (nichts wird abgeschnitten). Etwa 40 s je Kachel, also rund 5 Minuten je Blatt.
# Eine Figur mit eigenem Hintergrund (Fuchs, beige) behält ihn in den Ganzkörper-Kacheln trotz „instead of …“.
CHARAKTER_BLATT = "Blatt mit Details"
CHARAKTER_BLATT_GROESSE = (3072, 1536)
CHARAKTER_FIGUR = ("exactly the same character as in image 1 – keep its species, face, hair, skin or fur, body "
                   "proportions, colors, accessories and outfit exactly as in image 1 – do not redesign it, and keep "
                   "the rendering style of image 1 (a photo stays a realistic photo, an illustration stays an "
                   "illustration)")
CHARAKTER_KACHEL_REST = ("Plain light grey studio background instead of the background of image 1, soft even "
                         "lighting. No text, no labels, no frames.")
# Kachel: ((x, y, Breite, Höhe) auf dem Blatt, Text – {figur} = CHARAKTER_FIGUR). Links Seite, vorne, hinten;
# rechts oben Gesicht und Hände, rechts unten Kleidung und Schuhe; 16 Pixel Fuge.
CHARAKTER_KACHELN = {
    "seite": ((16, 16, 720, 1504),
              "Full-body side view in profile of {figur}. The whole figure from the top of the head down to the "
              "shoes, standing upright in a relaxed neutral pose, body and face turned to the right."),
    "vorne": ((752, 16, 496, 1504),
              "Full-body front view of {figur}. The whole figure from the top of the head down to the shoes, facing "
              "the camera, standing upright in a relaxed neutral pose, arms hanging slightly away from the body."),
    "hinten": ((1264, 16, 496, 1504),
               "Full-body back view of {figur}, seen directly from behind. The whole figure from the top of the head "
               "down to the shoes, standing upright in a relaxed neutral pose; the back of the head and the back of "
               "the outfit are visible, the face is not."),
    "gesicht": ((1776, 16, 752, 880),
                "Close-up portrait of {figur}: the head, the neck and the neckline down to the upper chest, seen "
                "from the front, looking into the camera, tack-sharp focus on the eyes. Every facial detail, the "
                "skin or fur texture and the neckline clearly visible, everything worn at the ears and the neck "
                "exactly as in image 1 and nothing added."),
    "haende": ((2544, 16, 512, 880),
               "Close-up detail shot of the hands of {figur}, filling the frame: both hands held relaxed in front of "
               "the body, with the wrists and the ends of the sleeves. The hands exactly as in image 1 – the same "
               "skin, fur, paws or gloves and the same fingernails – with everything worn on the fingers and wrists "
               "exactly as in image 1 and nothing added. Sharp macro detail."),
    "oben": ((1776, 912, 632, 608),
             "Extreme close-up detail shot of the outfit of {figur}, filling the frame: only the chest and the "
             "neckline, cropped just below the chin so the face is not shown. The neckline or collar, the closures, "
             "seams and the fabric texture exactly as in image 1 – show only what the garment in image 1 really has "
             "and add nothing. Sharp macro detail."),
    "schuhe": ((2424, 912, 632, 608),
               "Extreme close-up detail shot of the footwear of {figur}, filling the frame: only the feet and the "
               "lower legs up to the knees, seen from the front side at ground level. The shoes, laces, soles and the "
               "hems of the trousers or coat clearly visible, sharp macro detail."),
}
# Im Studio änderbar (Stift unter „So funktioniert's“): eigene Fassungen der Werkzeug-Prompts.
# {prompt} steht für den Text aus dem Eingabefeld; „Zurück zum Standard“ löscht die eigene Fassung.
EDITABLE_TOOL_PROMPTS = ("hintergrund", "person", "charakter", "fashion", "veredeln")
# Fertige Prompts zum Anklicken (Stift im Studio, links neben dem Editor; „Standard“ = TOOL_PROMPTS kommt von selbst
# dazu). Gewählt wird wie ein eigener Prompt gespeichert. "bild" = Vorschau aus studio/public. "figur" ersetzt bei
# „Blatt mit Details“ CHARAKTER_FIGUR, damit die Kacheln dieselbe Vorgabe bekommen. Bildtest 19.11.2026.
TOOL_PROMPT_PRESETS = {
    "charakter": [{
        "name": "Fotorealistisch", "bild": "/beispiele/charakter-preset-foto.webp",
        "text": "Professional character reference sheet of the same character as in image 1, recreated as a real, "
                "photorealistic photograph. Keep its species, face, hair, skin or fur colors, body proportions, "
                "accessories and outfit exactly as in image 1 – do not redesign it – but render everything real: real "
                "skin or real fur, real fabric with natural folds, real leather and metal, natural studio light, no "
                "illustration, no cartoon, no 3D render look. {stil} Every detail identical in all views, the hairstyle "
                "the same from every side. Plain light grey studio background instead of the background of image 1, "
                "soft even lighting. No text, no labels, no frames. {prompt}",
        "figur": "exactly the same character as in image 1, recreated as a real, photorealistic photograph – keep its "
                 "species, face, hair, skin or fur colors, body proportions, accessories and outfit exactly as in "
                 "image 1 – do not redesign it – but render everything real (real skin or real fur, real fabric, real "
                 "leather and metal), no illustration, no cartoon, no 3D render look",
    },
        # Stile mit Beispielbildern (Hendrik 21.11.2026): gleicher Aufbau wie „Fotorealistisch“ – {stil} = Aufbau des
        # Blatts, "figur" für „Blatt mit Details“ und den Workflow Charakter-Sheet. Keine Marken- oder Studionamen.
        {
        "name": "Anime", "bild": "/beispiele/stile/charakter/anime-1.webp",
        "text": "Professional character reference sheet of the same character as in image 1, redrawn as a Japanese "
                "anime character design. Keep its species, face, hair, colors, body proportions, accessories and "
                "outfit exactly as in image 1 – do not redesign it – but render it in clean anime style: crisp thin "
                "line art, cel shading with two-tone shadows, large expressive eyes, flat vivid colors, no photo, no 3D "
                "render look. {stil} Every detail identical in all views, the hairstyle the same from every side. Plain "
                "white background instead of the background of image 1. No text, no labels, no frames. {prompt}",
        "figur": "exactly the same character as in image 1, redrawn as a Japanese anime character design – keep its "
                 "species, face, hair, colors, body proportions, accessories and outfit exactly as in image 1 – do not "
                 "redesign it – but render it in clean anime style (crisp thin line art, cel shading with two-tone "
                 "shadows, large expressive eyes, flat vivid colors), no photo, no 3D render look",
    }, {
        "name": "3D-Animationsfilm", "bild": "/beispiele/stile/charakter/3d-film-1.webp",
        "text": "Professional character reference sheet of the same character as in image 1, recreated as a lovable "
                "character from a modern 3D animated feature film. Keep its species, face, hair, colors, body "
                "proportions, accessories and outfit exactly as in image 1 – do not redesign it – but render it as a "
                "polished cinematic CG character: soft rounded stylized shapes, slightly larger head and expressive "
                "eyes, smooth soft skin or soft fluffy fur, rich fabric textures, warm soft studio lighting, no photo, "
                "no flat drawing. {stil} Every detail identical in all views, the hairstyle the same from every side. "
                "Plain light grey studio background instead of the background of image 1. No text, no labels, no "
                "frames. {prompt}",
        "figur": "exactly the same character as in image 1, recreated as a lovable character from a modern 3D animated "
                 "feature film – keep its species, face, hair, colors, body proportions, accessories and outfit "
                 "exactly as in image 1 – do not redesign it – but render it as a polished cinematic CG character (soft "
                 "rounded stylized shapes, slightly larger head and expressive eyes, smooth soft skin or soft fluffy "
                 "fur, rich fabric textures), no photo, no flat drawing",
    }, {
        "name": "Comic", "bild": "/beispiele/stile/charakter/comic-1.webp",
        "text": "Professional character reference sheet of the same character as in image 1, redrawn as a classic comic "
                "book character. Keep its species, face, hair, colors, body proportions, accessories and outfit "
                "exactly as in image 1 – do not redesign it – but render it in comic style: bold black ink outlines "
                "with varied line weight, ink hatching in the shadows, flat areas of bright color without gradients, "
                "no photo, no 3D render look. {stil} Every detail identical in all views, the hairstyle the same from "
                "every side. Plain white background instead of the background of image 1. No text, no speech "
                "bubbles, no labels, no frames. {prompt}",
        "figur": "exactly the same character as in image 1, redrawn as a classic comic book character – keep its "
                 "species, face, hair, colors, body proportions, accessories and outfit exactly as in image 1 – do not "
                 "redesign it – but render it in comic style (bold black ink outlines with varied line weight, ink "
                 "hatching in the shadows, flat areas of bright color), no photo, no 3D render look",
    }, {
        "name": "Aquarell-Skizze", "bild": "/beispiele/stile/charakter/aquarell-1.webp",
        "text": "Concept art sheet of the same character as in image 1, painted as a loose watercolor sketch on a page "
                "of an artist's sketchbook. Keep its species, face, hair, colors, body proportions, accessories and "
                "outfit exactly as in image 1 – do not redesign it – but render it hand-made: a light pencil "
                "underdrawing with a few visible construction lines, soft transparent watercolor washes in the "
                "character's colors, gentle color bleeds, some areas left unpainted, visible paper texture, no photo, "
                "no 3D render look. {stil} Every detail identical in all views. Off-white watercolor paper instead of "
                "the background of image 1. No text, no handwriting, no labels, no frames. {prompt}",
        "figur": "exactly the same character as in image 1, painted as a loose watercolor concept sketch – keep its "
                 "species, face, hair, colors, body proportions, accessories and outfit exactly as in image 1 – do not "
                 "redesign it – but render it hand-made (light pencil underdrawing, soft transparent watercolor washes "
                 "in the character's colors, some areas left unpainted, visible paper texture), no photo, no 3D render "
                 "look",
    }],
    "fashion": [{
        # „different, neutral model“ befolgt FLUX nicht (es bleibt die Person aus image 1) – daher der Name
        "name": "Getragen (vorne + hinten)", "bild": "/beispiele/fashion-preset-model.webp",
        "text": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same colors, "
                "fabrics, textures, patterns, prints, buttons, zips, pockets, collars and lengths, true to image 1. "
                "Include every visible piece – outer layer, the garment underneath, trousers or skirt and shoes – and "
                "add nothing that is not in image 1. Show them worn by a different, neutral fashion model with a calm "
                "expression, not the person from image 1, standing straight in a relaxed neutral pose, full body from "
                "head to shoes, once seen from the front and once from behind, side by side. Plain light grey studio "
                "background, soft even light, true colors, real fabric texture, sharp detail. No text, no labels. "
                "{prompt}",
    },
        # Stile mit Beispielbildern (Hendrik 21.11.2026): ganze Prompts ohne {stil} – die Einstellung „Stil“ ändert an
        # ihnen nichts (wie bei „Getragen“). Der Anfang ist derselbe wie beim Standard, damit nichts erfunden wird.
        {
        "name": "Flat-Lay", "bild": "/beispiele/stile/fashion/flatlay-1.webp",
        "text": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same colors, "
                "fabrics, textures, patterns, prints, buttons, zips, pockets, collars and lengths, true to image 1. "
                "Include every visible piece – outer layer, the garment underneath, trousers or skirt, shoes and bag – "
                "and add nothing that is not in image 1. Show them without the person as a styled flat lay "
                "photograph seen from directly above: every piece appears exactly once, laid out flat and neatly "
                "arranged as a complete outfit on a plain warm off-white background, front side up, with small even "
                "gaps, not overlapping, each one complete and fully visible, the shoes as a pair. Soft daylight from "
                "above, gentle realistic shadows, true colors, real fabric texture with natural folds, sharp detail. "
                "No text, no labels. {prompt}",
    }, {
        "name": "Unsichtbare Puppe", "bild": "/beispiele/stile/fashion/ghost-1.webp",
        "text": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same colors, "
                "fabrics, textures, patterns, prints, buttons, zips, pockets, collars and lengths, true to image 1. "
                "Include every visible piece – outer layer, the garment underneath, trousers or skirt and shoes – and "
                "add nothing that is not in image 1. Show them as one professional online shop product photograph in "
                "the invisible mannequin (ghost mannequin) technique: the complete outfit keeps its worn "
                "three-dimensional shape as if worn by an invisible body, layered exactly as in image 1, hollow neck "
                "opening and hollow sleeves, no visible mannequin, no body, no face, no skin, the shoes as a pair "
                "below. Front view, centered, on a pure white background, soft shadowless studio light, true colors, "
                "crisp fabric detail. No text, no labels. {prompt}",
    }, {
        "name": "Technische Zeichnung", "bild": "/beispiele/stile/fashion/technisch-1.webp",
        "text": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same cut, "
                "seams, buttons, zips, pockets, collars, pleats and lengths, true to image 1. Include every visible "
                "piece – outer layer, the garment underneath, trousers or skirt and shoes – and add nothing that is "
                "not in image 1. Show them without the person as fashion technical flat drawings: every garment drawn "
                "flat and symmetrical, front view and back view side by side, neatly arranged in rows, black clean "
                "line art only with thin even outlines, dashed lines for topstitching, all seams, darts, pockets, "
                "buttons and zips clearly drawn, no color, no shading, no texture, pure white background. No text, no "
                "labels, no measurements. {prompt}",
    }, {
        "name": "Modezeichnung", "bild": "/beispiele/stile/fashion/modezeichnung-1.webp",
        "text": "Take exactly the clothes the person in image 1 is wearing: the same garments with the same colors, "
                "patterns, prints, buttons, pockets, collars and lengths, true to image 1, and add nothing that is not "
                "in image 1. Show them as a fashion design illustration: the complete outfit worn by an elongated, "
                "elegant fashion sketch figure with a simplified face, in a confident walking pose, full body from "
                "head to shoes, drawn by hand with alcohol markers and a fine liner – loose confident ink outlines, "
                "visible marker strokes, the true colors and patterns of the garments, a few white highlights, on "
                "white marker paper with generous empty space. Hand-drawn illustration, not a photo. No text, no "
                "labels. {prompt}",
    }],
}
# „Nähe zur 3D-Ansicht“ beim Veredeln: mit wie viel Rauschen FLUX.2 Klein aus der 3D-Ansicht startet (1 = ganz
# neu). Bildtest 17.11.2026: bis 0,98 bleibt die 3D-Optik, 0,99 wird fotorealistisch und hält Blickwinkel und
# Bildausschnitt (auch Rückansicht und Nahaufnahme), ab 0,995 dreht es eine Rückansicht schon nach vorne.
VEREDELN_NAEHE = {"sehr nah": 0.985, "nah": 0.99, "locker": 0.995, "frei": 1.0}
# „Licht“ der Fotoserie: Der Professor (Kurs, Aufnahme 17.11.2026) vermisst bei KI-Bildern die Lichtsetzung – im
# Prompt müssen Licht, Perspektive und Brennweite stehen. Perspektive und Brennweite gibt die 3D-Ansicht vor, das
# Licht wählt man hier. Die Stufen folgen seiner Lichtreihe (Tutorial02_Photo: Führungslicht, + Aufheller seitlich,
# + Reflex, + Hintergrundlicht, Kamerablitz). Der Satz kommt nach der Übersetzung dazu, ist also schon englisch.
VEREDELN_LICHT = {
    "wie 3D": "",
    "Führungslicht": "Lighting: one soft key light from the front side, deep natural shadows on the other side.",
    "Studio": "Studio lighting: a soft key light from the front side and a fill light from the side that gently "
              "opens the shadows.",
    "Studio + Reflex": "Studio lighting: a soft key light from the front side, a fill light from the side, a rim "
                       "light from behind that outlines hair, shoulders and the edges of the coat, and a separate "
                       "light on the background.",
    "Tageslicht": "Lighting: soft natural daylight from a large window at the side, gentle shadows.",
    "Kamerablitz": "Lighting: direct on-camera flash, hard frontal light, crisp shadows right behind the person, "
                   "flash photography look.",
}
TOOL_PROMPT_FILE = os.path.join(STUDIO_DIR, "werkzeug-prompts.json")
tool_prompt_lock = threading.Lock()


def load_tool_prompts():
    try:
        with open(TOOL_PROMPT_FILE) as fh:
            data = json.load(fh)
        return {k: v for k, v in data.items() if k in EDITABLE_TOOL_PROMPTS and isinstance(v, str) and v.strip()}
    except (OSError, ValueError, AttributeError):
        return {}


def tool_prompt(tool):
    with tool_prompt_lock:
        return load_tool_prompts().get(tool) or TOOL_PROMPTS[tool]


def tool_prompts_info():
    with tool_prompt_lock:
        own = load_tool_prompts()
    return {tool: {"standard": TOOL_PROMPTS[tool], "aktuell": own.get(tool) or TOOL_PROMPTS[tool],
                   "eigen": tool in own,
                   "presets": [{k: p[k] for k in ("name", "text", "bild")} for p in TOOL_PROMPT_PRESETS.get(tool, [])]}
            for tool in EDITABLE_TOOL_PROMPTS}


def change_tool_prompt(body):
    tool = str(body.get("werkzeug") or "")
    if tool not in EDITABLE_TOOL_PROMPTS:
        raise ValueError("Dieses Werkzeug hat keinen änderbaren Prompt.")
    text = str(body.get("prompt") or "").strip()
    with tool_prompt_lock:
        own = load_tool_prompts()
        if not text or text == TOOL_PROMPTS[tool].strip():
            own.pop(tool, None)  # leer oder wie der Standard: zurück zum Standard
        else:
            own[tool] = text
        tmp = TOOL_PROMPT_FILE + ".tmp"
        with open(tmp, "w") as fh:
            json.dump(own, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, TOOL_PROMPT_FILE)
    return tool_prompts_info()


# Eigene Stile (Hendrik 21.11.2026): Charakter-Sheet und Fashion – Name + Prompt-Text, gespeichert neben
# werkzeug-prompts.json. Gewählt wird ein Stil wie jede Vorlage: sein Text wird der Werkzeug-Prompt. Die letzten drei
# damit erzeugten Bilder werden seine Beispielbilder. Mitgelieferte Stile (TOOL_PROMPT_PRESETS) werden nur
# ausgeblendet, nie gelöscht – „Ausgeblendete wiederherstellen“ holt sie zurück. „Standard“ bleibt immer sichtbar.
STYLE_TOOLS = ("charakter", "fashion")
TOOL_STYLE_FILE = os.path.join(STUDIO_DIR, "werkzeug-stile.json")
tool_style_lock = threading.Lock()
style_jobs = {}  # Auftrag → (Werkzeug, Stil-ID): sein Ergebnis wird Beispielbild des eigenen Stils


def load_tool_styles():
    """{Werkzeug: {"eigene": [{id, name, text, bilder, erstellt}], "ausgeblendet": [Name]}} – Kaputtes fällt weg."""
    try:
        with open(TOOL_STYLE_FILE) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    result = {}
    for tool in STYLE_TOOLS:
        entry = data.get(tool) if isinstance(data, dict) and isinstance(data.get(tool), dict) else {}
        own = [s for s in entry.get("eigene") or [] if isinstance(s, dict) and isinstance(s.get("id"), str)
               and isinstance(s.get("name"), str) and isinstance(s.get("text"), str) and s["text"].strip()]
        for style in own:
            style["bilder"] = [u for u in style.get("bilder") or [] if isinstance(u, str)][:3]
        hidden = [n for n in entry.get("ausgeblendet") or [] if isinstance(n, str)]
        result[tool] = {"eigene": own, "ausgeblendet": hidden}
    return result


def write_tool_styles(data):
    tmp = TOOL_STYLE_FILE + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, TOOL_STYLE_FILE)


def tool_styles_info():
    """Für das Studio: eigene Stile (nur Beispielbilder, die es noch gibt) und ausgeblendete mitgelieferte."""
    with tool_style_lock:
        data = load_tool_styles()
    for entry in data.values():
        for style in entry["eigene"]:
            style["bilder"] = [u for u in style["bilder"] if url_to_path(u)]
    return data


def change_tool_styles(body):
    """aktion: "speichern" (name, text – gleicher Name überschreibt den eigenen Stil), "loeschen" (id),
    "ausblenden" (name eines mitgelieferten Stils), "wiederherstellen" (alle ausgeblendeten zurück)."""
    tool = str(body.get("werkzeug") or "")
    if tool not in STYLE_TOOLS:
        raise ValueError("Dieses Werkzeug hat keine Stile.")
    action = str(body.get("aktion") or "")
    builtin = ["Standard"] + [p["name"] for p in TOOL_PROMPT_PRESETS.get(tool, [])]
    with tool_style_lock:
        data = load_tool_styles()
        entry = data[tool]
        if action == "speichern":
            name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()[:40]
            text = str(body.get("text") or "").strip()
            if not name:
                raise ValueError("Bitte gib dem Stil einen Namen.")
            if not text:
                raise ValueError("Der Prompt ist leer – es gibt nichts zu speichern.")
            if len(text) > 8000:
                raise ValueError("Der Prompt ist zu lang (höchstens 8000 Zeichen).")
            if name.casefold() in (n.casefold() for n in builtin):
                raise ValueError(f"„{name}“ ist ein mitgelieferter Stil – bitte wähle einen anderen Namen.")
            texts = [("Standard", TOOL_PROMPTS[tool])] + [(p["name"], p["text"]) for p in TOOL_PROMPT_PRESETS.get(tool, [])]
            twin = next((n for n, t in texts if t.strip() == text), None)
            if twin:
                raise ValueError(f"Dieser Text ist schon der Stil „{twin}“ – ändere ihn erst, dann kannst du ihn speichern.")
            same = next((s for s in entry["eigene"] if s["name"].casefold() == name.casefold()), None)
            if same:
                if same["text"].strip() != text:
                    same.update(text=text, bilder=[])  # anderer Text: die alten Beispiele passen nicht mehr
                same["name"] = name
            else:
                if len(entry["eigene"]) >= 40:
                    raise ValueError("Es gibt schon 40 eigene Stile – bitte lösche zuerst einen.")
                entry["eigene"].append({"id": "eigen-" + uuid.uuid4().hex[:10], "name": name, "text": text,
                                        "bilder": [], "erstellt": time.strftime("%Y-%m-%d %H:%M:%S")})
        elif action == "loeschen":
            style_id = str(body.get("id") or "")
            if not any(s["id"] == style_id for s in entry["eigene"]):
                raise ValueError("Diesen Stil gibt es nicht (mehr).")
            entry["eigene"] = [s for s in entry["eigene"] if s["id"] != style_id]
        elif action == "ausblenden":
            name = str(body.get("name") or "")
            if name == "Standard":
                raise ValueError("„Standard“ bleibt immer da – er ist der Weg zurück.")
            if name not in builtin:
                raise ValueError("Diesen mitgelieferten Stil gibt es nicht.")
            if name not in entry["ausgeblendet"]:
                entry["ausgeblendet"].append(name)
        elif action == "wiederherstellen":
            entry["ausgeblendet"] = []
        else:
            raise ValueError("Unbekannte Aktion für die Stile.")
        write_tool_styles(data)
    return tool_styles_info()


def note_style_job(request_id, model):
    """Beim Einreihen: ist der Werkzeug-Prompt gerade ein eigener Stil, wird das Ergebnis dessen Beispielbild."""
    tool = model.rsplit("/tool/", 1)[1] if model.startswith("local/tool/") else None
    if tool not in STYLE_TOOLS:
        return
    text = tool_prompt(tool).strip()
    with tool_style_lock:
        own = load_tool_styles()[tool]["eigene"]
    match = next((s for s in own if s["text"].strip() == text), None)
    if match:
        style_jobs[request_id] = (tool, match["id"])


def remember_style_images(request_id, urls):
    """Fertig: das neue Bild vorne, höchstens drei. Nur einmal je Auftrag (das Studio fragt mehrfach)."""
    job = style_jobs.pop(request_id, None)
    if not job or not urls:
        return
    tool, style_id = job
    try:
        with tool_style_lock:
            data = load_tool_styles()
            style = next((s for s in data[tool]["eigene"] if s["id"] == style_id), None)
            if style:
                # gelöschte Bilder (Papierkorb) machen Platz
                style["bilder"] = ([urls[0]] + [u for u in style["bilder"] if u != urls[0] and url_to_path(u)])[:3]
                write_tool_styles(data)
    except OSError as err:  # ein Beispielbild darf das Ergebnis nie aufhalten
        print(f"[bruecke] Stil-Beispiel nicht gespeichert: {err}", flush=True)


TOOL_SIZES = {"16:9": (1344, 768), "1:1": (1024, 1024), "4:3": (1152, 896), "3:4": (896, 1152)}


def sheet_format(tool, body):
    """Fashion-Sheet mit eigenem Seitenverhältnis (sonst – „wie Foto“ – im Format des Fotos)."""
    return tool == "fashion" and str(body.get("aspect_ratio") or "") in TOOL_SIZES
UPSCALERS = {"Detailtreu": "4x-UltraSharpV2.safetensors", "Foto": "RealESRGAN_x4plus.safetensors"}
# SeedVR2 (ByteDance, Apache-2.0): KI-Hochskalierung in einem Schritt, fest in ComfyUI eingebaut
# int8 zuerst, wenn es da ist (kiste seit 21.11.2026: die W7900 rechnet int8 nativ, fp8 nur nachgebildet) – wie SCAIL_UNETS
SEEDVR2_MODELS = ("seedvr2_3b_int8_convrot.safetensors", "seedvr2_3b_fp8_e4m3fn.safetensors")
SEEDVR2_MODEL = SEEDVR2_MODELS[-1]
SEEDVR2_VAE = "seedvr2_ema_vae_fp16.safetensors"


def seedvr2_model(on_labor):
    """Die SeedVR2-Datei, die hier (bzw. auf kiste) liegt – int8 vor fp8."""
    if on_labor:
        names = labor_files("diffusion_models")
    else:
        names = {name for name in SEEDVR2_MODELS
                 if os.path.exists(os.path.join(COMFY_DIR, "models", "diffusion_models", name))}
    return next((name for name in SEEDVR2_MODELS if name in names), SEEDVR2_MODEL)
# Freistell-Modelle (Ordner background_removal): BiRefNet und das verfeinerte Lucida (beide MIT)
CUTOUT_MODELS = {"birefnet": "birefnet.safetensors", "lucida": "lucida.safetensors"}


def tool_images(body, on_labor):
    """Quellbild zuerst, dann die Vorlagen – in dieser Reihenfolge sind sie image 1, image 2 …"""
    urls = [body.get("source_image_url")] + list(body.get("reference_image_urls") or [])
    return [upload_image(url, on_labor) for url in urls if url]


def mention_images(text):
    """@Bild1 → "image 1": so heißen die Vorlagen für FLUX.2 Klein."""
    return re.sub(r"@\s?Bild\s?(\d)", r"image \1", text, flags=re.I)


QWEN_EDIT = {"unet": "qwen_image_edit_2511_fp8mixed.safetensors",
             "lora": "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors",
             "clip": "qwen_2.5_vl_7b_fp8_scaled.safetensors", "vae": "qwen_image_vae.safetensors"}


def qwen_edit_workflow(tool, text, names, body):
    """Labor-PC: Qwen-Image-Edit 2511 (20 GB) mit dem 4-Schritt-Lightning-LoRA. Bis zu drei Bilder,
    im Text heißen sie "Picture 1", "Picture 2" … (so nummeriert TextEncodeQwenImageEditPlus sie)."""
    require_files([("diffusion_models", QWEN_EDIT["unet"]), ("loras", QWEN_EDIT["lora"]),
                   ("text_encoders", QWEN_EDIT["clip"]), ("vae", QWEN_EDIT["vae"])], "Qwen-Image-Edit 2511", True)
    text = re.sub(r"\bimage (\d)", r"Picture \1", text)
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": QWEN_EDIT["unet"], "weight_dtype": "default"}},
        "lora": {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["unet", 0], "lora_name": QWEN_EDIT["lora"], "strength_model": 1.0}},
        "shift": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["lora", 0], "shift": 3.1}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": QWEN_EDIT["clip"], "type": "qwen_image"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": QWEN_EDIT["vae"]}},
    }
    images = {}
    for i, name in enumerate(names[:3], 1):
        workflow[f"load{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        images[f"image{i}"] = [f"load{i}", 0]
    for key, prompt in (("pos_text", text), ("neg_text", "")):
        workflow[key] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {
            "clip": ["clip", 0], "prompt": prompt, "vae": ["vae", 0], **images}}
        # 2511 erwartet die Vorlagen mit Zeitschritt 0 (wie in der offiziellen ComfyUI-Vorlage)
        workflow[key.replace("_text", "")] = {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {
            "conditioning": [key, 0], "reference_latents_method": "index_timestep_zero"}}
    if tool == "charakter" or sheet_format(tool, body):
        width, height = TOOL_SIZES.get(str(body.get("aspect_ratio")), TOOL_SIZES["16:9"])
    else:
        workflow["scale"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": ["load1", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        workflow["size"] = {"class_type": "GetImageSize", "inputs": {"image": ["scale", 0]}}
        width, height = ["size", 0], ["size", 1]
    workflow.update({
        "latent": {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["shift", 0], "positive": ["pos", 0], "negative": ["neg", 0], "latent_image": ["latent", 0],
            "seed": seed_of(body), "steps": 4, "cfg": 1.0, "sampler_name": "euler",
            "scheduler": "simple", "denoise": 1.0}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["dec", 0], "filename_prefix": f"{LABOR_SUBFOLDER}/{tool}"}},
    })
    return workflow


def qwen21_edit_workflow(tool, text, names, body):
    """Bild bearbeiten mit Qwen-Image 2.1 Turbo (ComfyUI-Vorlage image_qwen_image_2_1_turbo_image_edit): dasselbe
    Modell wie „Bild erzeugen“, 8 Schritte, CFG 1. Bild 1 wird geändert, die weiteren sind Vorlagen (<image2> …); das
    Ergebnis hat das Format von Bild 1. Ist Bild 1 durchsichtig (RGBA), bleibt es auch das Ergebnis."""
    require_files([("diffusion_models", QWEN21["unet"]), ("text_encoders", QWEN21["clip"]), ("vae", QWEN21["vae"])],
                  "Qwen-Image 2.1")
    names = names[:QWEN21_VORLAGEN]
    save = {"class_type": "SaveImage", "inputs": {"images": ["dec", 0], "filename_prefix": f"studio/{tool}"}}
    return qwen21_graph(qwen21_mentions(text), names, seed_of(body), save, qwen21_resolution(body),
                        alpha=input_has_alpha(names[0]))


# FLUX.2 Klein versteht Englisch am besten; lockeres Deutsch mit Tippfehlern ("Lass den turm Aus Playdo
# Knete bestehen") ändert oft gar nichts. Darum schreibt ein lokales Sprachmodell die Anweisung vorher in
# klares Englisch um (getestet: ~1 s, beim ersten Laden ~15 s). Fehlt Ollama oder das Modell, bleibt der Text.
REWRITE_MODEL = "gemma4:26b-a4b"
REWRITE_RULES = (
    "Fix misspelled names (Playdo -> Play-Doh). Keep every reference like 'image 2' exactly. Add no new subjects. "
    "Answer with the English text only.")
REWRITE_SYSTEM = {
    "bearbeiten": (
        "You rewrite instructions for an AI image editor. The user writes casually, often in German and with "
        "typos. Reply with ONE short English instruction in the imperative (Make …, Turn …, Change …, Add …, "
        "Remove …). The editor only changes what is described clearly, so say concretely how the result looks: "
        "colours, material, surface – the visible consequences of the request, nothing beyond it. German "
        "'Lass X aus Y bestehen' / 'X soll aus Y sein' means: Make X out of Y. " + REWRITE_RULES + "\n\nExamples:\n"
        "lass das auto aus lego bestehen -> Make the car out of colorful LEGO bricks with visible studs and "
        "shiny plastic.\n"
        "mach es nachts -> Turn the scene into night: dark blue sky, moonlight and glowing windows.\n"
        "die frau soll lächeln -> Make the woman smile warmly.\n"
        "hintergrund weg und weiß machen -> Replace the background with plain white."),
    "hintergrund": (
        "The user describes a new background for a photo, casually and often in German. Reply with a short, "
        "vivid English description of that place (no instruction, no 'background'). " + REWRITE_RULES),
    "veredeln": (
        "The user describes, often in German, who and what is shown in a photo that an AI makes from a 3D render, "
        "and which reference image shows what. Translate it into clear, natural English sentences. Keep every "
        "detail – hair, face, colours, fabrics, garments, objects, light – and add nothing of your own. "
        + REWRITE_RULES),
}
REWRITE_SYSTEM["erzeugen"] = (
    "Translate the user's prompt for an AI image or video generator into clear, natural English. Keep every "
    "detail, name and any text meant to appear in the picture (in quotes) unchanged. If it is already "
    "English, return it unchanged. " + REWRITE_RULES)
REWRITE_DEFAULT = ("Translate the user's addition to an AI image prompt into short, clear English. " + REWRITE_RULES)

# Welches Sprachmodell übersetzt (im Studio unter „Übersetzung“ wählbar) – das steht in der Datei. Was zuletzt
# übersetzt wurde, steht nur im Arbeitsspeicher: Es ist weg, sobald die Brücke endet, und das Studio leert es, wenn
# es nach dem Schließen neu geöffnet wird (Aufruf {"verlauf": "leeren"}).
TRANSLATION_FILE = os.path.join(STUDIO_DIR, "uebersetzung.json")
translation_lock = threading.Lock()
translation_history = []


def load_translation():
    try:
        with open(TRANSLATION_FILE) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    return {"modell": data.get("modell") or REWRITE_MODEL, "verlauf": translation_history}


def save_translation(data):
    tmp = TRANSLATION_FILE + ".tmp"
    with open(tmp, "w") as fh:
        json.dump({"modell": data["modell"]}, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, TRANSLATION_FILE)


def forget_saved_history():
    """Ein Verlauf, den frühere Fassungen der Brücke in die Datei geschrieben haben, kommt raus."""
    try:
        with open(TRANSLATION_FILE) as fh:
            if "verlauf" not in json.load(fh):
                return
    except (OSError, ValueError):
        return
    save_translation(load_translation())


forget_saved_history()


def ollama_names():
    try:
        with urllib.request.urlopen(OLLAMA + "/api/tags", timeout=5) as resp:
            return sorted(m["name"] for m in json.loads(resp.read()).get("models") or [])
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError):
        return []


def translation_info():
    """Für die Seite „Übersetzung“: gewähltes Modell, die installierten und die letzten Übersetzungen."""
    with translation_lock:
        data = load_translation()
    return {"modell": data["modell"], "standard": REWRITE_MODEL, "modelle": ollama_names(),
            "verlauf": data["verlauf"][:60]}


def change_translation(body):
    if body.get("verlauf") == "leeren":
        with translation_lock:
            translation_history.clear()
        return translation_info()
    name = str(body.get("modell") or "")
    if name not in ollama_names():
        raise ValueError(f"„{name}“ ist in Ollama nicht installiert.")
    with translation_lock:
        data = load_translation()
        data["modell"] = name
        save_translation(data)
    return translation_info()


def log_translation(fuer, original, english, model, seconds):
    with translation_lock:
        translation_history.insert(0, {"zeit": time.strftime("%Y-%m-%d %H:%M:%S"), "fuer": fuer,
                                       "original": original, "englisch": english, "modell": model,
                                       "sekunden": round(seconds, 1)})
        del translation_history[200:]


IMPROVE_SCHEMA = {"type": "object", "required": ["text"],
                  "properties": {"text": {"type": "string", "description": "the improved prompt"}}}


def improve_prompt(data, job_id=None):
    """Zauberstab im Eingabefeld („Prompt verbessern“): Gemma 4 macht aus dem Text einen klaren, bildhaften Prompt
    in derselben Sprache – nichts vom Gemeinten geht verloren, @Bild-Erwähnungen bleiben stehen."""
    text = str(data.get("text") or "").strip()[:3000]
    if not text:
        raise ValueError("Schreib zuerst etwas ins Feld – dann verbessert der Zauberstab es.")
    medium = "video clip" if data.get("art") == "video" else "picture"
    zweck = re.sub(r"\s+", " ", str(data.get("zweck") or "")).strip()[:600]
    if zweck:  # Prompt-Feld eines Bausteins der Werkstatt: eigener Zweck, ein guter Text bleibt stehen
        return improve_block_prompt(text, zweck, medium, bool(data.get("liste")), job_id)
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    started = time.time()
    system = (f"You improve prompts for an AI {medium} generator. The user wrote a short, casual prompt, often in "
              "German with typos. Rewrite it into one clear, vivid prompt of 2 to 4 sentences: fix spelling, keep "
              "every detail, name and wish of the user and never contradict them; add only what helps the "
              f"{medium} – the subject's look, the setting, light, camera angle and framing, mood and style"
              + (", and what moves and how the camera moves" if medium == "video clip" else "") +
              ". Keep tokens like @Bild1 or @Bild2 exactly as written, and any text in quotes unchanged. No "
              "keyword lists such as '8k, masterpiece'. Colloquial German: 'son'/'sone' means 'so ein'/'so "
              "eine', 'n' means 'ein'. Write in the same language as the user's prompt. Answer only with the "
              "JSON.")
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False, "format": IMPROVE_SCHEMA,
            "options": {"temperature": 0.5, "num_predict": 600},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": text}]}
    try:
        better = re.sub(r"[ \t]+", " ", str(json.loads(gemma_chat(body, job_id, timeout=180))["text"])).strip()
        if not better:
            raise ValueError("leere Antwort")
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, KeyError,
            TypeError) as error:
        text_job_check(job_id)
        print(f"[bruecke] Prompt nicht verbessert: {error}", flush=True)
        raise ValueError("Gemma 4 ist gerade nicht erreichbar – dein Text bleibt, wie er ist.") from error
    print(f"[bruecke] Prompt verbessert in {time.time() - started:.0f} s", flush=True)
    return {"text": better, "sekunden": round(time.time() - started, 1)}


TASTEFUL = ("Keep it tasteful: people are always fully and decently clothed, no nudity, no lingerie or sexual "
            "content, no violence.")
BLOCK_IMPROVE_SCHEMA = {
    "type": "object", "required": ["passt", "text"],
    "properties": {
        "passt": {"type": "boolean", "description": "true when the user's text is already clear, concrete and "
                  "detailed enough for its purpose and stays exactly as it is"},
        "text": {"type": "string", "description": "the improved prompt, or the user's text unchanged"}}}


def improve_block_prompt(text, zweck, medium, liste, job_id=None):
    """Zauberstab im Prompt-Feld eines Werkstatt-Bausteins (`zweck`: wofür das Feld da ist, Englisch). Ein Text,
    der schon klar und ausführlich genug ist, bleibt, wie er ist („unveraendert“)."""
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    started = time.time()
    shape = ("It is a list: keep one item per line, improve each line on its own, keep the number of lines."
             if liste else "Write 2 to 4 sentences.")
    system = (f"You help with the prompt field of one building block of a {medium} workflow. The field is for: "
              f"{zweck} The user wrote the text below, casually and often in German with typos. First judge it: "
              "if it is already clear, concrete and detailed enough for this purpose, set 'passt' to true and give "
              "it back exactly as written. Only when it is too short, vague or thin, set 'passt' to false and "
              f"rewrite it into a clear, vivid prompt for this purpose. {shape} Fix spelling, keep every detail, "
              "name and wish of the user and never contradict them; add only what fits the purpose. Keep tokens "
              "like @Bild1 and text in quotes unchanged. No keyword lists such as '8k, masterpiece'. "
              f"{TASTEFUL} Colloquial German: 'son'/'sone' means 'so ein'/'so eine', 'n' means 'ein'. Write in "
              "the same language as the user's text. Answer only with the JSON.")
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False,
            "format": BLOCK_IMPROVE_SCHEMA, "options": {"temperature": 0.4, "num_predict": 700},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": text}]}
    try:
        answer = json.loads(gemma_chat(body, job_id, timeout=180))
        better = re.sub(r"[ \t]+", " ", str(answer["text"])).strip()
        if not better:
            raise ValueError("leere Antwort")
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, KeyError,
            TypeError, ValueError) as error:
        text_job_check(job_id)
        print(f"[bruecke] Baustein-Prompt nicht verbessert: {error}", flush=True)
        raise ValueError("Gemma 4 ist gerade nicht erreichbar – dein Text bleibt, wie er ist.") from error
    passt = answer.get("passt") is True
    print(f"[bruecke] Baustein-Prompt {'passt schon' if passt else 'verbessert'} in "
          f"{time.time() - started:.0f} s", flush=True)
    return {"text": text if passt else better, "unveraendert": passt or better == text,
            "sekunden": round(time.time() - started, 1)}


rewrite_cache = {}  # (Werkzeug, Text, Sprachmodell) -> englische Fassung, nur solange die Brücke läuft


def english_instruction(tool, text, fuer=None):
    """Anweisung für FLUX.2 Klein in klares Englisch umschreiben – bei jedem Problem bleibt der Text, wie er ist."""
    if not text:
        return text
    with translation_lock:
        model = load_translation()["modell"]
    # eine Fotoserie schickt denselben Text für jede Ansicht: einmal übersetzen reicht
    key = (tool, text, model)
    if key in rewrite_cache:
        return rewrite_cache[key]
    started = time.time()
    body = {"model": model, "stream": False, "keep_alive": "1m", "think": False,
            "options": {"temperature": 0.2, "num_predict": 160},
            "messages": [{"role": "system", "content": REWRITE_SYSTEM.get(tool, REWRITE_DEFAULT)},
                         {"role": "user", "content": text}]}
    try:
        req = urllib.request.Request(OLLAMA + "/api/chat", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            answer = json.loads(resp.read())["message"]["content"].strip().strip('"').strip()
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError, KeyError):
        return text
    # Hinweistexte statt einer Anweisung (oder verlorene Bildbezüge) lieber nicht übernehmen
    if not answer or len(answer) > 4 * len(text) + 80 or \
            set(re.findall(r"image \d", text)) - set(re.findall(r"image \d", answer)):
        return text
    print(f"[bruecke] Anweisung: {text!r} -> {answer!r}", flush=True)
    log_translation(fuer or tool, text, answer, model, time.time() - started)
    if len(rewrite_cache) >= 200:
        rewrite_cache.clear()
    rewrite_cache[key] = answer
    return answer


def translate_prompt(model, body):
    """Bild erzeugen / Video: auf Wunsch des Studios (Flagge im Dock) den Prompt vorher übersetzen.
    Die Werkzeuge übersetzen in edit_workflow selbst – mit ihren eigenen Anweisungen."""
    prompt = str(body.get("prompt") or "").strip()
    if "/tool/" in model or not body.get("_uebersetzen") or not prompt:
        return
    if body.get("reference_image_urls"):  # @Bild2 → "image 2", damit die Übersetzung den Bezug behält
        prompt = mention_images(prompt)
    teile = re.split(r"«([^«»]*)»", prompt)
    if len(teile) > 1:  # nur die Worte in «…» übersetzen, der feste englische Rest bleibt (Runde 6)
        english = "".join(english_instruction("erzeugen", t.strip(), body.get("_fuer") or model) if i % 2 else t
                          for i, t in enumerate(teile))
    else:
        english = english_instruction("erzeugen", prompt, body.get("_fuer") or model)
    if english != prompt:
        body["_original"], body["prompt"] = prompt, english


def charakter_figur(body):
    """Was die Kacheln über die Figur sagen: die im Workflow gewählte Vorlage („vorlage“, z. B. „Fotorealistisch“),
    sonst – im Bild-Reiter – die als Prompt gespeicherte Vorlage, sonst CHARAKTER_FIGUR („Wie Vorlage“)."""
    presets = [p for p in TOOL_PROMPT_PRESETS.get("charakter", []) if p.get("figur")]
    wahl = str(body.get("vorlage") or "")
    if wahl:
        return next((p["figur"] for p in presets if p["name"] == wahl), CHARAKTER_FIGUR)
    gespeichert = tool_prompt("charakter").strip()
    return next((p["figur"] for p in presets if p["text"].strip() == gespeichert), CHARAKTER_FIGUR)


def charakter_blatt_workflow(prompt, names, body, megapixels, tune, nur=None, kacheln=None):
    """Charakter-Sheet „Blatt mit Details“: jede Kachel aus CHARAKTER_KACHELN einzeln mit FLUX 3 Klein (alle mit
    denselben Vorlagen und demselben Zufallswert), mittig auf ihre Kachel zugeschnitten und auf ein Blatt gesetzt.
    nur = [Kachel]: nur diese Kacheln, jede als eigenes Bild in voller Größe (Charakter-Workflow, ein Feld)."""
    width, height = CHARAKTER_BLATT_GROESSE
    seed = seed_of(body)
    figur = charakter_figur(body)
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": KLEIN["unet"], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": KLEIN["clip"], "type": KLEIN["type"]}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "sigmas": {"class_type": "BasicScheduler", "inputs": {"model": ["unet", 0], "scheduler": "simple",
                                                               "steps": klein_steps(tune), "denoise": 1.0}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": tune["sampler_name"]}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        # 0xF6F6F6 = das helle Grau der Fugen zwischen den Kacheln
        "blatt": {"class_type": "EmptyImage", "inputs": {"width": width, "height": height, "batch_size": 1,
                                                         "color": 0xF6F6F6}},
    }
    for i, name in enumerate(names, 1):  # die Vorlagen nur einmal laden und kodieren
        workflow[f"load{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        workflow[f"scale{i}"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": [f"load{i}", 0], "upscale_method": "lanczos", "megapixels": megapixels, "resolution_steps": 16}}
        workflow[f"enc{i}"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"scale{i}", 0], "vae": ["vae", 0]}}
    canvas = ["blatt", 0]
    if nur:
        del workflow["blatt"]
    for key, ((x, y, w, h), text) in (kacheln or CHARAKTER_KACHELN).items():
        if nur and key not in nur:
            continue
        text = text.replace("{figur}", figur)
        text = f"{text} {CHARAKTER_KACHEL_REST} {prompt}".strip()
        kw, kh = image_size({"aspect_ratio": f"{w}:{h}", "resolution": f"{megapixels} MP"})  # Format des Felds
        workflow[f"{key}_pos"] = {"class_type": "CLIPTextEncode", "inputs": {"text": text, "clip": ["clip", 0]}}
        conditioning = [f"{key}_pos", 0]
        for i in range(1, len(names) + 1):
            workflow[f"{key}_ref{i}"] = {"class_type": "ReferenceLatent", "inputs": {
                "conditioning": conditioning, "latent": [f"enc{i}", 0]}}
            conditioning = [f"{key}_ref{i}", 0]
        workflow.update({
            f"{key}_neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": [f"{key}_pos", 0]}},
            f"{key}_latent": {"class_type": "EmptyFlux2LatentImage", "inputs": {
                "width": kw, "height": kh, "batch_size": 1}},
            f"{key}_guider": {"class_type": "CFGGuider", "inputs": {
                "model": ["unet", 0], "positive": conditioning, "negative": [f"{key}_neg", 0], "cfg": tune["cfg"]}},
            f"{key}_sample": {"class_type": "SamplerCustomAdvanced", "inputs": {
                "noise": ["noise", 0], "guider": [f"{key}_guider", 0], "sampler": ["sampler", 0],
                "sigmas": ["sigmas", 0], "latent_image": [f"{key}_latent", 0]}},
            f"{key}_dec": {"class_type": "VAEDecode", "inputs": {"samples": [f"{key}_sample", 0], "vae": ["vae", 0]}},
        })
        if nur:
            workflow[f"{key}_save"] = {"class_type": "SaveImage", "inputs": {
                "images": [f"{key}_dec", 0], "filename_prefix": f"studio/charakter-{key}"}}
            continue
        workflow.update({
            f"{key}_fit": {"class_type": "ImageScale", "inputs": {
                "image": [f"{key}_dec", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}},
            f"{key}_auf": {"class_type": "ImageCompositeMasked", "inputs": {
                "destination": canvas, "source": [f"{key}_fit", 0], "x": x, "y": y, "resize_source": False}},
        })
        canvas = [f"{key}_auf", 0]
    if not nur:
        workflow["save"] = {"class_type": "SaveImage", "inputs": {"images": canvas,
                                                                  "filename_prefix": "studio/charakter"}}
    return workflow


def charakter_kachel_workflow(body, on_labor):
    """Charakter-Workflow: ein einzelnes Feld des Blatts (Einstellung „kachel“) – so lässt sich jedes Feld für sich
    neu würfeln. Vorlage = das Startbild (und weitere Bilder derselben Figur)."""
    if on_labor:
        raise ValueError("Die Felder des Charakter-Sheets rechnen nur auf diesem PC.")
    key = str(body.get("kachel") or "")
    if key not in CHARAKTER_KACHELN and key != "detail":
        raise ValueError("Dieses Feld gibt es im Charakter-Sheet nicht.")
    names = tool_images(body, on_labor)
    if not names:
        raise ValueError("Bitte zuerst das Startbild der Figur hinzufügen.")
    require_files([("diffusion_models", KLEIN["unet"]), ("text_encoders", KLEIN["clip"]),
                   ("vae", KLEIN["vae"])], KLEIN["name"], on_labor)
    match = re.match(r"[\d.]+", str(body.get("resolution") or "1"))
    megapixels = min(max(float(match.group()) if match else 1.0, 0.5), 4.0)
    prompt = mention_images(str(body.get("prompt") or "").strip())
    if prompt and body.get("_uebersetzen"):  # die eigenen Worte des Felds (oft Deutsch) – Runde 6
        prompt = english_instruction("erzeugen", prompt, "Character Sheet Pro: Feld")
    if key == "detail":  # ein Detail der Figur (Gemma oder eigene Worte): der Prompt ist das Motiv
        if not prompt:
            raise ValueError("Für dieses Detail fehlt die Beschreibung.")
        anzahl = int(body.get("detail_anzahl") or 1)
        nr = int(body.get("detail_nr") or 1)
        platz = charakter_platz(anzahl).get(f"d{min(max(nr, 1), anzahl)}", (0, 0, 640, 640))
        kacheln = {"detail": (platz, CHARAKTER_DETAIL_TEXT.replace("{motiv}", prompt[:400]))}
        return charakter_blatt_workflow("", names, body, megapixels, tuning(body, 16, 1.0, "euler"), nur=[key],
                                        kacheln=kacheln)
    return charakter_blatt_workflow(prompt, names, body, megapixels, tuning(body, 16, 1.0, "euler"), nur=[key])


# Character Sheet Pro mit Details der Figur (Hendrik 26.11.2026): nicht jede Figur hat Ringe – feste Felder
# („Hände“, „Schuhe“) wurden bei Figuren ohne sie leere oder erfundene Bilder. Fest bleiben Seite, vorne, hinten
# und Gesicht; die Detail-Felder (0 bis 4) schlägt Gemma aus dem Startbild vor – nur, was die Figur wirklich hat.
CHARAKTER_DETAIL_TEXT = ("Extreme close-up detail shot of {motiv} of {figur}, filling the frame – the {motiv} is the subject, not a portrait: show only the small part of the body right around it, never the whole face. Exactly the same "
                         "shapes, colors, materials and number of pieces as in image 1 – show only what image 1 "
                         "really has and add nothing. Sharp macro detail.")
CHARAKTER_DETAILS_MAX = 4
CHARAKTER_DETAILS_SYSTEM = (
    "You look at the start picture of a character for a professional character sheet. The sheet already has "
    "full-body side, front and back views and a face close-up. Pick the details of THIS character that deserve "
    "their own extreme close-up so an artist can reproduce them exactly. Only things clearly visible in the "
    "picture – never suggest something the character does not have (no rings if the fingers are bare, no shoes "
    "if the feet are not visible). Good candidates: hands with rings, nail polish or gloves; bracelet or watch; "
    "earrings; necklace or pendant; glasses; hat or hair accessory; tattoo; bag; belt or buckle; a special "
    "garment detail (buttons, embroidery, print, lace, collar, zipper); shoes or boots; a held prop; animal "
    "features such as paws, tail or ears. Most important first, at most 4, fewer if the character is plain. "
    "Answer ONLY with a JSON array, no other text: "
    '[{"titel": "<German name, 1 to 3 words>", "motiv": "<English noun phrase of what the close-up shows, '
    'with the colors and materials as seen, e.g. the two thin gold rings on the left hand>"}]')
# wenn Gemma nichts sagt: die Details wie bisher
CHARAKTER_DETAILS_STANDARD = [
    {"titel": "Hände", "motiv": "the hands with the wrists and the ends of the sleeves"},
    {"titel": "Kleidung", "motiv": "the outfit at the chest and the neckline, without the face"},
    {"titel": "Schuhe", "motiv": "the footwear and the lower legs up to the knees, at ground level"},
]


def charakter_platz(anzahl):
    """Wo die Felder auf dem Blatt liegen: links Seite, vorne, hinten (wie immer); rechts das Gesicht und darunter
    bzw. daneben die Details d1 … d4 – je weniger Details, desto größer das Gesicht und die übrigen."""
    platz = {key: CHARAKTER_KACHELN[key][0] for key in ("seite", "vorne", "hinten")}
    x0, breite = 1776, 1280
    if anzahl <= 0:
        platz["gesicht"] = (x0, 16, breite, 1504)
    elif anzahl == 1:
        platz.update(gesicht=(x0, 16, breite, 880), d1=(x0, 912, breite, 608))
    elif anzahl == 2:
        platz.update(gesicht=(x0, 16, breite, 880), d1=(x0, 912, 632, 608), d2=(2424, 912, 632, 608))
    elif anzahl == 3:
        platz.update(gesicht=(x0, 16, 752, 880), d1=(2544, 16, 512, 880), d2=(x0, 912, 632, 608),
                     d3=(2424, 912, 632, 608))
    else:
        platz.update(gesicht=(x0, 16, 752, 880), d1=(2544, 16, 512, 880), d2=(x0, 912, 416, 608),
                     d3=(2208, 912, 416, 608), d4=(2640, 912, 416, 608))
    return platz


def charakter_details(data, job_id=None):
    """Gemma schaut aufs Startbild und nennt die Details, die diese Figur wirklich hat (höchstens 4). Gemma
    rechnet dafür nur auf dem Prozessor (num_gpu 0): die Grafikkarte bleibt der Warteschlange (FLUX)."""
    path = url_to_path(data.get("startbild")) if isinstance(data.get("startbild"), str) else None
    if not path or not os.path.isfile(path):
        raise ValueError("Bitte zuerst ein Startbild wählen.")
    from PIL import Image
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((1024, 1024))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=90)
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False,
            "options": {"temperature": 0.1, "num_predict": 400, "num_gpu": 0},
            "messages": [{"role": "system", "content": CHARAKTER_DETAILS_SYSTEM},
                         {"role": "user", "content": "Which details does this character have?",
                          "images": [base64.b64encode(buf.getvalue()).decode()]}]}
    details = []
    try:
        antwort = gemma_chat(body, job_id, timeout=420)
        treffer = re.search(r"\[.*\]", antwort, re.S)
        for eintrag in json.loads(treffer.group()) if treffer else []:
            if not isinstance(eintrag, dict):
                continue
            titel = re.sub(r"\s+", " ", str(eintrag.get("titel") or "")).strip()[:40]
            motiv = re.sub(r"\s+", " ", str(eintrag.get("motiv") or "")).strip()[:300]
            if titel and motiv:
                details.append({"titel": titel, "motiv": motiv})
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError) as error:
        text_job_check(job_id)
        print(f"[bruecke] Charakter-Details nicht erkannt: {error}", flush=True)
    print(f"[bruecke] Charakter-Details: {[d['titel'] for d in details] or 'keine – Standard'}", flush=True)
    return {"details": details[:CHARAKTER_DETAILS_MAX] or CHARAKTER_DETAILS_STANDARD, "erkannt": bool(details)}


# Namen der Felder im Ergebnis-Ordner (Reihenfolge wie CHARAKTER_KACHELN)
CHARAKTER_KACHEL_NAMEN = {"seite": "Seite", "vorne": "Vorne", "hinten": "Hinten", "gesicht": "Gesicht",
                          "haende": "Hände", "oben": "Kleidung", "schuhe": "Schuhe"}


def charakter_blatt_ablegen(data):
    """Charakter-Workflow, letzter Schritt: die fertigen Felder zum Blatt (CHARAKTER_KACHELN) zusammensetzen und als
    Projekt unter Ergebnisse/Workflows/Charakter-Sheet ablegen (ZIP oder Ordner wie die Werkstatt): Blatt, Startbild,
    jedes Feld einzeln und ein Protokoll. Fehlende Felder bleiben hellgrau."""
    from PIL import Image, ImageOps
    kacheln = data.get("kacheln") if isinstance(data.get("kacheln"), dict) else {}
    # die Details der Figur (d1 … d4, Titel und Motiv); ein älterer Stand ohne sie: Hände, Kleidung, Schuhe
    details = [d for d in (data.get("details") or []) if isinstance(d, dict) and d.get("id")][:CHARAKTER_DETAILS_MAX]
    if not details:
        details = [{"id": key, "titel": CHARAKTER_KACHEL_NAMEN[key],
                    "motiv": CHARAKTER_KACHELN[key][1]} for key in ("haende", "oben", "schuhe")]
    platz = charakter_platz(len(details))
    felder = [(key, CHARAKTER_KACHEL_NAMEN[key], platz[key]) for key in ("seite", "vorne", "hinten", "gesicht")]
    felder += [(str(d["id"]), safe_name(str(d.get("titel") or f"Detail {i}"), 40) or f"Detail {i}", platz[f"d{i}"])
               for i, d in enumerate(details, 1)]
    blatt = Image.new("RGB", CHARAKTER_BLATT_GROESSE, (246, 246, 246))
    files = []
    for nummer, (key, name, (x, y, w, h)) in enumerate(felder, 1):
        path = url_to_path(kacheln.get(key)) if isinstance(kacheln.get(key), str) else None
        if not path or not os.path.isfile(path):
            continue
        with Image.open(path) as bild:
            blatt.paste(ImageOps.fit(bild.convert("RGB"), (w, h), Image.LANCZOS), (x, y))
        # mit dem KI-Modell im Namen (Hendrik 22.11.2026, Runde 2, Punkt 17) – die Felder rechnen nur hier mit KLEIN
        files.append((path, f"Felder/{nummer:02d} {name} – {KLEIN['name']}.png"))
    if not files:
        raise ValueError("Es ist noch kein Feld fertig.")
    anzahl = len(files)
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    titel = safe_name(str(data.get("titel") or ""), 60) or "Charakter-Sheet"
    os.makedirs(os.path.join(OUTPUT_DIR, "studio"), exist_ok=True)
    ziel = os.path.join(OUTPUT_DIR, "studio", f"charakter-blatt_{stamp}.png")
    blatt.save(ziel)
    start = url_to_path(data.get("startbild")) if isinstance(data.get("startbild"), str) else None
    protokoll = os.path.join(OUTPUT_DIR, "studio", f"charakter-blatt_{stamp}.txt")
    zeilen = [f"Charakter-Sheet „{titel}“ – {time.strftime('%d.%m.%Y %H:%M')}", ""]
    for key, value in (data.get("protokoll") or {}).items() if isinstance(data.get("protokoll"), dict) else []:
        zeilen.append(f"{key}: {value}")
    zeilen += ["", "Felder (Text an FLUX 3 Klein, image 1 = Startbild):"]
    figur = charakter_figur({"vorlage": str((data.get("protokoll") or {}).get("Vorlage") or "Wie Vorlage")})
    for key in ("seite", "vorne", "hinten", "gesicht"):
        text = CHARAKTER_KACHELN[key][1]
        zeilen.append(f"- {CHARAKTER_KACHEL_NAMEN[key]}: {text.replace('{figur}', figur)} {CHARAKTER_KACHEL_REST}")
    for d in details:
        text = CHARAKTER_KACHELN[d["id"]][1] if d["id"] in CHARAKTER_KACHELN \
            else CHARAKTER_DETAIL_TEXT.replace("{motiv}", str(d.get("motiv") or ""))
        zeilen.append(f"- {d.get('titel')}: {text.replace('{figur}', figur)} {CHARAKTER_KACHEL_REST}")
    with open(protokoll, "w") as fh:
        fh.write("\n".join(zeilen) + "\n")
    endung = os.path.splitext(start or "")[1].lower() or ".png"  # ein abgelegtes Foto kann JPEG oder WebP sein
    files = [(ziel, f"{titel} – {KLEIN['name']}.png")] + ([(start, f"Startbild{endung}")] if start and os.path.isfile(start) else []) \
        + files + [(protokoll, "Protokoll.txt")]
    # ein kopierter Ablauf (Rezept „Charakter-Sheet“) legt in seinen eigenen Ordner ab
    ablauf = flow_of(data) if data.get("ablauf") else "charakter-sheet"
    project = save_project(stamp, titel, None, ziel, files, ablauf=ablauf, art="charakter")
    # das fertige Blatt auch in den Verlauf (Reiter „Charakter-Sheet“, mit dem Namen des Workflows)
    change_state({"upsertRuns": [{
        "id": f"charakter-blatt-{stamp}", "requestId": f"charakter-blatt-{stamp}", "surface": "image",
        "modelId": "local-tool-charakter", "modelLabel": "Charakter-Sheet · FLUX 3 Klein (lokal)",
        "prompt": f"Charakter-Sheet „{titel}“ – {anzahl} von {len(felder)} Feldern",
        "settings": {"style": CHARAKTER_BLATT, "vorlage": str((data.get("protokoll") or {}).get("Vorlage") or "")},
        "werkstatt": {"titel": "Charakter-Sheet", "icon": "idcard"}, "status": "completed",
        "urls": [pattern_link(ziel)], "createdAt": int(time.time() * 1000),
        "aspect": CHARAKTER_BLATT_GROESSE[0] / CHARAKTER_BLATT_GROESSE[1], "measured": True}]})
    return {"url": pattern_link(ziel), "projekt": project.get("id"), "ablage": project_place(project)}


# Shot-Planer „Blatt fertigstellen“ (Hendrik 08.12.2026): aus den Blender-Renders der Plätze das fertige 16:9-Blatt –
# wie Hendrik es einmal von Hand gebaut und abgenommen hat. Je Platz: „3D-Ansicht veredeln“ (s2 fotorealistisch, fester
# Seed, 1 MP), ganze Figur und Gesicht danach freigestellt (BiRefNet), Details bleiben rechteckige Kacheln. Dann auf
# der Blattfarbe zusammengesetzt (shot_blatt_zeichnen) und abgelegt wie charakter_blatt_ablegen. Ein Auftrag in der
# Warteschlange (POST /local/shot-blatt, Stand über /requests/<id>/status, Abbrechen über /requests/<id>/cancel).
SHOT_BLATT_GROESSE = (3840, 2160)
SHOT_BLATT_FARBE = (0xCE, 0xCC, 0xC8)  # BLATT_FARBE in studio/lib/studio/shot-planer.ts
SHOT_BLATT_SEED = 424242
SHOT_BLATT_SEKUNDEN = 50  # grob je Platz: veredeln und freistellen
SHOT_BLATT_ART_TEXT = {
    "ganz": "Ganzkörperaufnahme der Figur.",
    "gesicht": "Nahaufnahme, Porträt mit natürlicher Hautstruktur und echten Augen hinter einer eventuellen Brille, "
               "keine Spiegelungen in Brillengläsern.",
    "hand": "Nahaufnahme der Hand mit natürlicher Hautstruktur.",
    "fuesse": "Nahaufnahme der Füße und Schuhe.",
    "detail": "Nahaufnahme: {name}.",
}
SHOT_BLATT_REST = "Heller grauer Studiohintergrund, weiches Studiolicht, fotorealistisch."
SHOT_BLATT_FREI = ("ganz", "gesicht")  # diese Arten werden freigestellt, die übrigen bleiben Kacheln
SHOT_BLATT_SCHRIFT = "/usr/share/fonts/google-noto/NotoSans-SemiBold.ttf"
SHOT_BLATT_SCHRIFT_PX = 34
SHOT_BLATT_TEXT_FARBE = (70, 70, 68)
SHOT_BLATT_KACHEL_RAND = (240, 240, 238)
SHOT_BLATT_MAX = 16


def shot_blatt_prompt(art, name, figur):
    """Der Text an „veredeln“: Art-Vorspann, die Figur, der feste Rest."""
    vorspann = SHOT_BLATT_ART_TEXT.get(art, SHOT_BLATT_ART_TEXT["detail"]).replace("{name}", name or "Detail")
    figur = re.sub(r"\s+", " ", str(figur or "")).strip()
    if figur and figur[-1] not in ".!?":
        figur += "."
    return " ".join(t for t in (vorspann, f"Zur Figur: {figur}" if figur else "", SHOT_BLATT_REST) if t)


# Mischung für die Professorin (Hendrik 08.12.2026, Vergleich „2026-12-08 Blatt Mischung + Stoff-Satz + Gesicht
# ausgeblendet“ unter Ergebnisse/KI-Vergleiche/Charakter-Sheet): erst ein Fotomodell (s3 aus „Gesicht vorne“), dann
# jeder Platz s2 auf dem Render mit dem Fotomodell als Bild 2. FLUX übernimmt den Bildausschnitt der Referenz – darum
# bei Nahaufnahmen nur das eng beschnittene Gesicht des Fotomodells. Texte fest auf Englisch (so getestet), ohne
# Übersetzung. Gilt nur, wenn der Blatt-Titel (Blend-Name) eines der Wörter enthält; sonst bleibt alles wie bisher.
SHOT_MISCHUNG_TITEL = ("professorin", "professionalgirl")
SHOT_MISCHUNG_FIGUR = (
    "Regarding the figure: a young woman of 28 with fresh, smooth, even, youthful skin, soft full cheeks, bright clear "
    "eyes and light natural makeup, dark brown hair tied strictly into a ponytail, narrow oval black glasses, small dark "
    "stud earrings, a black and gray wide-striped pantsuit, a white top, a thin dark cord necklace with a brown, "
    "copper-colored S-shaped pendant, flat black patent leather shoes. Light gray studio background, soft studio "
    "lighting, photorealistic.")
SHOT_MISCHUNG_ART = {
    "ganz": "Full-body shot of the figure. ",
    "gesicht": "Close-up portrait with natural skin texture and real eyes behind any glasses, no reflections in the "
               "lenses. ",
    "hand": "Close-up of the hand with natural skin texture. ",
    "fuesse": "Close-up of the feet and shoes. ",
    "detail": "Close-up: {name}. ",
}
SHOT_MISCHUNG_DETAIL = {"kette": "necklace", "halskette": "necklace", "ohrring": "earring", "brille": "glasses"}
SHOT_MISCHUNG_NAH_VORNE = ("Extreme close-up portrait of the face only, from chin to hairline, with natural skin "
                           "texture and real eyes behind the glasses, no reflections in the lenses. ")
SHOT_MISCHUNG_GANZ_REF = ("Image 2 shows the face of this person as a real photograph: give the character exactly this "
                          "face, skin and identity. ")
SHOT_MISCHUNG_NAH_REF = ("Image 2 is only a face reference: give the person in image 1 exactly this face and identity, "
                         "but keep the view, framing and pose of image 1. ")
SHOT_MISCHUNG_STOFF = ("The suit is real tailored matte wool fabric with a fine woven pinstripe texture, natural soft "
                       "folds and creases at elbows, waist and knees, realistic seams and stitching, no plastic or "
                       "satin sheen. ")
# Gesichter von der Seite: die Blender-Haare zeigen sonst eine harte Kante am Ansatz (09.12.2026, zusammen mit Nähe „locker“)
SHOT_MISCHUNG_HAAR = ("Her hair is real human hair, smoothly combed back into a neat ponytail, soft natural fine strands, "
                      "a clean natural hairline, no visible hair edge, no spiky or stubbly strands. ")
# Ränder um den gefundenen Kopf (Anteile von Kopfbreite bzw. -höhe): seitlich, oben, unten – Hendrik 09.12.2026:
# keine festen Ausschnitte mehr, damit es auch mit verschobener Kamera passt
SHOT_MISCHUNG_REF_SEHRENG = (0.0, 0.0, 0.06)   # Fotomodell-Gesicht für „Gesicht vorne“: Haar bis Kinn
SHOT_MISCHUNG_REF_ENG = (0.1, 0.03, 0.18)      # … für Gesicht 35°
SHOT_MISCHUNG_VORNE_FREI = (0.15, 0.0, 0.35)   # „Gesicht vorne“ freigestellt: Kopf mit Hals, ab dem Hals ausgeblendet
SHOT_MISCHUNG_REF_HALS = (0.35, 0.15, 0.9)     # für die Kette: seitlich, über und unter dem Hals – mit dem ganzen Bild
                                               # übernahm die KI dessen Porträt-Ausschnitt (Test 09.12.2026)
SHOT_MISCHUNG_LISTE = os.path.join(OUTPUT_DIR, "studio", "shot-mischung.json")  # Bilder, die schon Mischung sind


def shot_mischung_an(titel):
    return any(w in str(titel or "").lower() for w in SHOT_MISCHUNG_TITEL)


def shot_mischung_bekannt():
    try:
        with open(SHOT_MISCHUNG_LISTE) as fh:
            return set(json.load(fh))
    except (OSError, ValueError):
        return set()


def shot_mischung_merken(*pfade):
    liste = shot_mischung_bekannt() | {os.path.realpath(p) for p in pfade if p}
    os.makedirs(os.path.dirname(SHOT_MISCHUNG_LISTE), exist_ok=True)
    with open(SHOT_MISCHUNG_LISTE, "w") as fh:
        json.dump(sorted(liste)[-2000:], fh)


def shot_ausschnitt(pfad, kasten, name, breite=None, ausblenden=None):
    """Ausschnitt (Anteile) eines Bilds als neue Datei unter output/studio; breite: danach auf diese Breite skaliert.
    ausblenden=(von, bis): Alpha ab „von“ (Anteil der Originalhöhe) weich bis „bis“ auf null (smoothstep)."""
    from PIL import Image
    with Image.open(pfad) as im:
        bild = im.convert("RGBA") if ausblenden else im.convert("RGB")
    w, h = bild.size
    if ausblenden:
        von, bis = ausblenden[0] * h, ausblenden[1] * h
        werte = []
        for y in range(h):
            t = min(max((y - von) / max(bis - von, 1), 0.0), 1.0)
            werte.append(round(255 * (1 - t * t * (3 - 2 * t))))
        verlauf = Image.new("L", (1, h))
        verlauf.putdata(werte)
        alpha = bild.getchannel("A")
        from PIL import ImageChops
        bild.putalpha(ImageChops.multiply(alpha, verlauf.resize((w, h))))
    bild = bild.crop((round(kasten[0] * w), round(kasten[1] * h), round(kasten[2] * w), round(kasten[3] * h)))
    if breite and bild.width != breite:
        bild = bild.resize((breite, round(bild.height * breite / bild.width)), Image.LANCZOS)
    os.makedirs(os.path.join(OUTPUT_DIR, "studio"), exist_ok=True)
    ziel = os.path.join(OUTPUT_DIR, "studio", f"shot-mischung_{time.strftime('%Y-%m-%d_%H-%M-%S')}_{name}.png")
    bild.save(ziel)
    return ziel


def kopf_kasten(pfad):
    """Kopf in einem freigestellten Bild als Anteile (links, oben, rechts, hals): oben der Scheitel, unten die
    schmalste Stelle des Umrisses unter dem Kinn (vor den Schultern). Ohne Gesichtserkenner, nur über die Breite
    des Umrisses je Zeile – trägt für Fotomodell und „Gesicht vorne“, wo die Figur ungefähr von vorne steht."""
    from PIL import Image
    with Image.open(pfad) as im:
        maske = im.getchannel("A").point(lambda v: 255 if v > 128 else 0)
    w, h = maske.size
    px = maske.load()
    zeilen = []
    for y in range(h):
        xs = [x for x in range(0, w, 2) if px[x, y]]
        zeilen.append((xs[0], xs[-1]) if xs else None)
    oben = next((y for y, z in enumerate(zeilen) if z), None)
    if oben is None:
        return None
    breit, hals, enge = 0, None, None
    for y in range(oben, h):
        if not zeilen[y]:
            continue
        b = zeilen[y][1] - zeilen[y][0]
        if enge is None:
            if b > breit:
                breit = b
            elif b < 0.75 * breit and y - oben > 0.5 * breit:  # unter dem Kinn wird der Umriss schmal
                enge, hals = b, y
        elif b < enge:
            enge, hals = b, y
        elif b > 1.1 * breit:  # Schultern
            break
    kopf = sorted((z[0] + z[1]) / 2 for z in zeilen[oben:hals or h] if z)
    mitte = kopf[len(kopf) // 2]
    return ((mitte - breit / 2) / w, oben / h, (mitte + breit / 2) / w, (hals or h) / h)


def kopf_rahmen(kopf, rand):
    """Ausschnitt um den Kopf (Anteile) mit Rand (seitlich, oben, unten) in Anteilen der Kopfbreite bzw. -höhe."""
    links, oben, rechts, hals = kopf
    b, hoehe = rechts - links, hals - oben
    return (max(0.0, links - rand[0] * b), max(0.0, oben - rand[1] * hoehe),
            min(1.0, rechts + rand[0] * b), min(1.0, hals + rand[2] * hoehe))


def hals_rahmen(kopf, rand):
    """Ausschnitt um den Hals (Anteile): seitlich wie kopf_rahmen, oben und unten vom Hals aus in Kopfhöhen."""
    links, oben, rechts, hals = kopf
    b, hoehe = rechts - links, hals - oben
    return (max(0.0, links - rand[0] * b), max(0.0, hals - rand[1] * hoehe),
            min(1.0, rechts + rand[0] * b), min(1.0, hals + rand[2] * hoehe))


def shot_mischung_prompt(s, vorne):
    """Englischer Text eines Platzes in der Mischung."""
    if vorne:
        return SHOT_MISCHUNG_NAH_VORNE + SHOT_MISCHUNG_NAH_REF + SHOT_MISCHUNG_FIGUR
    name = str(s.get("name") or "detail").strip()
    vorspann = SHOT_MISCHUNG_ART.get(s["art"], SHOT_MISCHUNG_ART["detail"]).replace(
        "{name}", SHOT_MISCHUNG_DETAIL.get(name.lower(), name))
    if s["art"] == "ganz":
        return vorspann + SHOT_MISCHUNG_GANZ_REF + SHOT_MISCHUNG_STOFF + SHOT_MISCHUNG_FIGUR
    if s["art"] == "fuesse":
        return vorspann + SHOT_MISCHUNG_GANZ_REF + SHOT_MISCHUNG_FIGUR
    if s["art"] == "gesicht":
        return vorspann + SHOT_MISCHUNG_HAAR + SHOT_MISCHUNG_NAH_REF + SHOT_MISCHUNG_FIGUR
    return vorspann + SHOT_MISCHUNG_NAH_REF + SHOT_MISCHUNG_FIGUR


def shot_blatt_zeichnen(felder, titel, beschriftung=True):
    """Das Blatt (PIL-Bild, 3840×2160) aus fertigen Feldern [{name, art, pfad, platz: {x, y, w, h}}] – Anteile des
    Blatts. Freigestellte (RGBA) auf die Alpha-Kante beschnitten und eingepasst: ganze Figuren unten bündig und alle
    im selben Maßstab (dem kleinsten), Gesichter mittig, beide mit weichem Schatten. Details als Kachel mit hellem
    Rand. Unter jedem Platz mittig sein Name (ist dort kein Platz: unten im Feld), rechts unten der Titel.
    beschriftung=False: ohne jeden Text – die Fassung für die KI (Text auf Vorlagen wird gern mit abgemalt)."""
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    breite, hoehe = SHOT_BLATT_GROESSE
    blatt = Image.new("RGB", SHOT_BLATT_GROESSE, SHOT_BLATT_FARBE)
    try:
        schrift = ImageFont.truetype(SHOT_BLATT_SCHRIFT, SHOT_BLATT_SCHRIFT_PX)
    except OSError:
        schrift = ImageFont.load_default(SHOT_BLATT_SCHRIFT_PX)

    def kasten(platz):
        x, y = float(platz.get("x", 0)), float(platz.get("y", 0))
        w, h = float(platz.get("w", 0)), float(platz.get("h", 0))
        return (round(x * breite), round(y * hoehe), round((x + w) * breite), round((y + h) * hoehe))

    bilder = []
    for feld in felder:
        im = Image.open(feld["pfad"])
        im.load()
        frei = feld.get("art") in SHOT_BLATT_FREI and (im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info)
        if frei:
            im = im.convert("RGBA")
            rand = im.getchannel("A").getbbox()
            if rand:
                im = im.crop(rand)
        else:
            im = im.convert("RGB")
        bilder.append((feld, im, kasten(feld.get("platz") or {}), frei))

    # alle ganzen Figuren im selben Maßstab: der kleinste, mit dem jede in ihren Platz passt
    figuren = [min((k[2] - k[0]) / im.width, (k[3] - k[1]) / im.height)
               for feld, im, k, frei in bilder if frei and feld.get("art") == "ganz"]
    figur_mass = min(figuren) if figuren else None

    gesetzt = []
    for feld, im, (x0, y0, x1, y1), frei in bilder:
        if not frei:  # Kachel: der Rand gehört in den Platz
            x0, y0, x1, y1 = x0 + 4, y0 + 4, x1 - 4, y1 - 4
        if x1 - x0 < 8 or y1 - y0 < 8:
            continue
        mass = figur_mass if frei and feld.get("art") == "ganz" else min((x1 - x0) / im.width, (y1 - y0) / im.height)
        im = im.resize((max(1, round(im.width * mass)), max(1, round(im.height * mass))), Image.LANCZOS)
        x = x0 + ((x1 - x0) - im.width) // 2
        y = y1 - im.height if feld.get("art") == "ganz" else y0 + ((y1 - y0) - im.height) // 2
        if frei:
            schatten = Image.new("RGBA", im.size, (0, 0, 0, 0))
            schatten.putalpha(im.getchannel("A").point(lambda v: int(v * 0.25)))
            schatten = schatten.filter(ImageFilter.GaussianBlur(18))
            blatt.paste(schatten, (x + 14, y + 18), schatten)
            blatt.paste(im, (x, y), im)
        else:
            blatt.paste(Image.new("RGB", (im.width + 8, im.height + 8), SHOT_BLATT_KACHEL_RAND), (x - 4, y - 4))
            blatt.paste(im, (x, y))
        gesetzt.append((feld, (x, y, x + im.width, y + im.height)))

    zeichnen = ImageDraw.Draw(blatt)
    # was schon auf dem Blatt steht (Kacheln mit ihrem Rand) – ein Name darunter darf nichts davon überdecken
    belegt = [(x0 - 4, y0 - 4, x1 + 4, y1 + 4) for _, (x0, y0, x1, y1) in gesetzt]
    for nummer, (feld, (x0, y0, x1, y1)) in enumerate(gesetzt if beschriftung else []):
        name = str(feld.get("name") or "").strip()
        if not name:
            continue
        l, o, r, u = zeichnen.textbbox((0, 0), name, font=schrift)
        lx, ly = (x0 + x1 - (r - l)) // 2 - l, y1 + 10
        unten = (lx, ly + o, lx + r - l, ly + u)
        passt = unten[3] <= hoehe - 6 and not any(
            i != nummer and unten[0] < p[2] and unten[2] > p[0] and unten[1] < p[3] and unten[3] > p[1]
            for i, p in enumerate(belegt))
        if not passt:  # kein Platz darunter: unten mittig im Feld, auf einem Streifen der Blattfarbe
            ly = y1 - (u - o) - 16 - o
            zeichnen.rounded_rectangle((lx - 8, ly + o - 6, lx + r - l + 8, ly + u + 6), radius=6, fill=SHOT_BLATT_FARBE)
        zeichnen.text((lx, ly), name, fill=SHOT_BLATT_TEXT_FARBE, font=schrift)
    if beschriftung:
        zeichnen.text((breite - 60, hoehe - 30), f"{titel} · Charakter-Sheet", fill=(90, 90, 88), font=schrift,
                      anchor="rs")
    return blatt


def shot_blatt_shots(body):
    """Die Plätze aus dem Auftrag, geprüft: Bilder nur unter OUTPUT_DIR, Lage als Zahlen."""
    roh = body.get("shots")
    if not isinstance(roh, list) or not roh:
        raise ValueError("Es ist noch kein Platz gerendert – erst „Shots rendern“.")
    shots = []
    for i, s in enumerate(roh[:SHOT_BLATT_MAX], 1):
        if not isinstance(s, dict):
            continue
        platz = s.get("platz") if isinstance(s.get("platz"), dict) else {}
        try:
            platz = {k: min(max(float(platz.get(k, 0)), 0.0), 1.0) for k in ("x", "y", "w", "h")}
        except (TypeError, ValueError):
            raise ValueError(f"Platz {i}: die Lage auf dem Blatt ist ungültig.") from None
        art = str(s.get("art") or "")
        shot = {"id": str(s.get("id") or f"platz{i}")[:60], "name": str(s.get("name") or f"Platz {i}")[:60],
                "art": art if art in SHOT_BLATT_ART_TEXT else "detail", "platz": platz,
                "bild": url_to_path(s.get("bild")), "ki": url_to_path(s.get("ki")), "frei": url_to_path(s.get("frei"))}
        if not shot["bild"] and not shot["ki"]:
            raise ValueError(f"„{shot['name']}“: das Blender-Bild fehlt – erst „Shots rendern“.")
        shots.append(shot)
    if not shots:
        raise ValueError("Es ist noch kein Platz gerendert – erst „Shots rendern“.")
    return shots


def enqueue_shot_blatt(body):
    shots = shot_blatt_shots(body)  # Fehler sofort im Studio, nicht erst, wenn der Auftrag dran ist
    figur = re.sub(r"\s+", " ", str(body.get("figur") or "")).strip()[:600]
    titel = safe_name(str(body.get("titel") or ""), 60) or "Charakter-Sheet"
    request_id = str(uuid.uuid4())
    chain_jobs[request_id] = {"status": "queued", "art": "shot-blatt"}
    with render_lock:
        render_queue.append({"id": request_id, "model": "local/tool/shot-blatt", "body": {},
                             "run": lambda job: run_shot_blatt(job, shots, figur, titel)})
        render_lock.notify_all()
    return request_id


def run_shot_blatt(job, shots, figur, titel):
    state = chain_jobs[job["id"]]
    mischung = shot_mischung_an(titel)
    vorne_id = None
    if mischung:  # Bilder aus der alten s2-Einstellung neu rechnen
        bekannt = shot_mischung_bekannt()
        for s in shots:
            if s["ki"] and os.path.realpath(s["ki"]) not in bekannt:
                s["ki"], s["frei"] = None, None
        gesichter = [s for s in shots if s["art"] == "gesicht"]
        vorne_id = next((s["id"] for s in gesichter if s["id"] == "gesicht" or "vorne" in s["name"].lower()),
                        gesichter[0]["id"] if gesichter else None)
    offen = [s for s in shots if not s["ki"] or (s["art"] in SHOT_BLATT_FREI and not s["frei"])]
    modell = None  # Mischung: {"voll", "eng", "sehreng"} – erst, wenn ein Platz es braucht
    with render_lock:
        render_running.update(schaetzung=SHOT_BLATT_SEKUNDEN * (len(offen) + (1 if mischung else 0)) + 10)
    state.update(status="in_progress", schritt="startet …")
    if KI_KISTE:
        kiste_comfy_bereit()
    protokoll = []
    try:
        for nummer, s in enumerate(shots, 1):
            if job["id"] in canceled:
                state["status"] = "canceled"
                return
            vorne = f"Platz {nummer} von {len(shots)}"
            ist_vorne = mischung and s["id"] == vorne_id
            prompt = shot_mischung_prompt(s, ist_vorne) if mischung else shot_blatt_prompt(s["art"], s["name"], figur)
            englisch = ""
            if not s["ki"] and mischung and modell is None:
                quelle = next((t for t in shots if t["id"] == vorne_id), s)
                state["schritt"] = "Fotomodell (s3) …"
                foto = {"prompt": SHOT_MISCHUNG_ART["gesicht"] + SHOT_MISCHUNG_FIGUR,
                        "source_image_url": pattern_link(quelle["bild"]), "verfahren": "s3",
                        "seed": SHOT_BLATT_SEED, "resolution": "1 MP", "_uebersetzen": False}
                voll = comfy_run_file(job, edit_workflow("veredeln", foto, False), "Fotomodell")
                if not voll:
                    state["status"] = "canceled"
                    return
                state["schritt"] = "Fotomodell: Kopf suchen …"
                umriss = comfy_run_file(job, cutout_workflow({"source_image_url": pattern_link(voll)}, False),
                                        "Fotomodell freistellen")
                if not umriss:
                    state["status"] = "canceled"
                    return
                kopf = kopf_kasten(umriss) or (0.3, 0.05, 0.7, 0.6)
                modell = {"voll": voll,
                          "eng": shot_ausschnitt(voll, kopf_rahmen(kopf, SHOT_MISCHUNG_REF_ENG), "fotomodell-eng"),
                          "sehreng": shot_ausschnitt(voll, kopf_rahmen(kopf, SHOT_MISCHUNG_REF_SEHRENG),
                                                     "fotomodell-sehreng", 700),
                          "hals": shot_ausschnitt(voll, hals_rahmen(kopf, SHOT_MISCHUNG_REF_HALS), "fotomodell-hals")}
                if job["id"] in canceled:
                    state["status"] = "canceled"
                    return
            if not s["ki"]:
                state["schritt"] = f"{vorne}: veredeln …"
                veredeln = {"prompt": prompt, "source_image_url": pattern_link(s["bild"]), "verfahren": "s2",
                            "seed": SHOT_BLATT_SEED, "resolution": "1 MP", "_uebersetzen": not mischung}
                if mischung:
                    if ist_vorne:
                        # der Shot-Planer rendert „Gesicht vorne“ schon eng um den Kopf (Rahmen 84–100 %); nur
                        # auf 1024 px bringen – ein zweiter Zuschnitt ließ nur Stirn und Augen übrig (08.12.2026)
                        veredeln["source_image_url"] = pattern_link(shot_ausschnitt(
                            s["bild"], (0.0, 0.0, 1.0, 1.0), "gesicht-vorne-eng", 1024))
                    # ganze Figur und Schuhe: das ganze Fotomodell; die Kette: der Hals mit dem S-Anhänger;
                    # sonst der Kopf (09.12.2026)
                    kette = SHOT_MISCHUNG_DETAIL.get(str(s.get("name") or "").strip().lower()) == "necklace"
                    ref = (modell["sehreng"] if ist_vorne else modell["voll"] if s["art"] in ("ganz", "fuesse")
                           else modell["hals"] if kette else modell["eng"])
                    veredeln["reference_image_urls"] = [pattern_link(ref)]
                    if s["art"] == "gesicht" and not ist_vorne:
                        veredeln["naehe"] = "locker"  # etwas weiter weg vom Render: keine Haarkante, keine Kieferfalte
                ki = comfy_run_file(job, edit_workflow("veredeln", veredeln, False), f"{s['name']} veredeln")
                if not ki:
                    state["status"] = "canceled"
                    return
                s["ki"], s["frei"] = ki, None
                if mischung:
                    shot_mischung_merken(ki)
                englisch = str(veredeln.get("Anweisung (englisch)") or "")
            if s["art"] in SHOT_BLATT_FREI and not s["frei"]:
                if job["id"] in canceled:
                    state["status"] = "canceled"
                    return
                state["schritt"] = f"{vorne}: freistellen …"
                frei = comfy_run_file(job, cutout_workflow({"source_image_url": pattern_link(s["ki"])}, False),
                                      f"{s['name']} freistellen")
                if not frei:
                    state["status"] = "canceled"
                    return
                kopf = kopf_kasten(frei) if ist_vorne else None
                if kopf:  # Kopf mit weich ausgeblendetem Hals
                    kasten = kopf_rahmen(kopf, SHOT_MISCHUNG_VORNE_FREI)
                    frei = shot_ausschnitt(frei, kasten, "gesicht-vorne-frei", ausblenden=(kopf[3], kasten[3]))
                s["frei"] = frei
            protokoll.append((s, prompt, englisch))
        state["schritt"] = "setzt das Blatt zusammen …"
        felder = [{"name": s["name"], "art": s["art"], "platz": s["platz"],
                   "pfad": s["frei"] if s["art"] in SHOT_BLATT_FREI else s["ki"]} for s in shots]
        ergebnis = shot_blatt_ablegen(shot_blatt_zeichnen(felder, titel),
                                      shot_blatt_zeichnen(felder, titel, beschriftung=False),
                                      felder, protokoll, figur, titel, mischung)
        state.update(status="completed", schritt="fertig", url=ergebnis["url"], url_ohne_text=ergebnis["url_ohne_text"],
                     projekt=ergebnis["projekt"],
                     ablage=ergebnis["ablage"],
                     felder=[{"id": s["id"], "ki": pattern_link(s["ki"]),
                              "frei": pattern_link(s["frei"]) if s["frei"] else None} for s in shots])
    except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
        state.update(status="failed", fehler=str(err)[:500])
        print(f"[bruecke] Shot-Blatt {job['id']} gescheitert: {err}", flush=True)


def shot_blatt_ablegen(blatt, blatt_ohne_text, felder, protokoll, figur, titel, mischung=False):
    """Wie charakter_blatt_ablegen: Blatt (beschriftet zum Ansehen, ohne Text für die KI) nach output/studio,
    Projekt (beide Blätter, Felder, Protokoll) unter
    Ergebnisse/Workflows/Charakter-Sheet und ein Eintrag im Verlauf (Reiter „Charakter-Sheet“)."""
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    os.makedirs(os.path.join(OUTPUT_DIR, "studio"), exist_ok=True)
    ziel = os.path.join(OUTPUT_DIR, "studio", f"shot-blatt_{stamp}.png")
    blatt.save(ziel)
    ziel_ohne_text = os.path.join(OUTPUT_DIR, "studio", f"shot-blatt_{stamp}_ohne-text.png")
    blatt_ohne_text.save(ziel_ohne_text)
    zeilen = [f"Charakter-Sheet „{titel}“ (Shot-Planer) – {time.strftime('%d.%m.%Y %H:%M')}", "",
              f"Figur: {figur or '–'}",
              (f"Mischung (Professorin): erst ein Fotomodell (s3 aus „Gesicht vorne“), dann je Platz die 3D-Ansicht "
               f"veredeln (s2, Seed {SHOT_BLATT_SEED}, 1 MP, {KLEIN['name']}) mit dem Fotomodell als Bild 2 – ganze "
               "Figur und Schuhe mit dem ganzen Fotomodell, Nahaufnahmen mit seinem eng beschnittenen Gesicht; feste "
               "englische Texte (Figurtext des Shot-Planers wird hier nicht benutzt). „Gesicht vorne“ eng beschnitten, "
               "Hals weich ausgeblendet. Ganze Figur und Gesicht danach freigestellt (BiRefNet)." if mischung else
               f"Je Platz: 3D-Ansicht veredeln (s2 fotorealistisch, Seed {SHOT_BLATT_SEED}, 1 MP, {KLEIN['name']}); "
               "ganze Figur und Gesicht danach freigestellt (BiRefNet)."), ""]
    for nummer, (s, prompt, englisch) in enumerate(protokoll, 1):
        zeilen.append(f"{nummer:02d} {s['name']} ({s['art']}): {prompt}")
        if englisch:
            zeilen.append(f"   englisch: {englisch}")
    datei = os.path.join(OUTPUT_DIR, "studio", f"shot-blatt_{stamp}.txt")
    with open(datei, "w") as fh:
        fh.write("\n".join(zeilen) + "\n")
    files = [(ziel, f"{titel} – Charakter-Sheet.png"),
             (ziel_ohne_text, f"{titel} – Charakter-Sheet ohne Text (für KI).png")]
    for nummer, feld in enumerate(felder, 1):
        name = safe_name(feld["name"], 40) or f"Platz {nummer}"
        files.append((feld["pfad"], f"Felder/{nummer:02d} {name}.png"))
    files.append((datei, "Protokoll.txt"))
    project = save_project(stamp, titel, None, ziel, files, ablauf="charakter-sheet", art="charakter")
    change_state({"upsertRuns": [{
        "id": f"shot-blatt-{stamp}", "requestId": f"shot-blatt-{stamp}", "surface": "image",
        "modelId": "local-tool-charakter", "modelLabel": f"Charakter-Sheet · Shot-Planer + {KLEIN['name']} (lokal)",
        "prompt": f"Charakter-Sheet „{titel}“ – {len(felder)} Plätze aus Blender" + (f" · {figur}" if figur else ""),
        "settings": {"style": "Shot-Planer"},
        "werkstatt": {"titel": "Charakter-Sheet", "icon": "idcard"}, "status": "completed",
        "urls": [pattern_link(ziel)], "createdAt": int(time.time() * 1000),
        "aspect": SHOT_BLATT_GROESSE[0] / SHOT_BLATT_GROESSE[1], "measured": True}]})
    return {"url": pattern_link(ziel), "url_ohne_text": pattern_link(ziel_ohne_text), "projekt": project.get("id"),
            "ablage": project_place(project)}


# Lichtstudio Runde 6 (Hendrik 26.11.2026): Blender ist das Fotostudio, die KI das Fotomodell. Der Realismusregler
# wählt im Studio eines von drei Verfahren (s1 „wie in Blender“, s2 „fotorealistisch“, s3 „neuer Mensch“); bei s3
# entsteht erst ein Fotomodell (s3), dann jede Lichtstufe als „multiref“: Bild 1 = Clay-Render der Stufe (nur Licht,
# Pose, Bildausschnitt), Bild 2 = das Fotomodell (Identität). Ohne „verfahren“ bleibt alles wie bisher (Rückfall).
# Der Vorspann ersetzt TOOL_PROMPTS["veredeln"] – dessen „keep the exact … body“ hielt die 3D-Figur fest.
LICHT_VERFAHREN = {
    "s1": "Photorealistic photograph. Enhance the existing character in image 1 with realistic photographic textures "
          "while preserving facial geometry, identity, pose and lighting. Keep the exact framing, camera angle and "
          "distance of image 1 and everything in its place. {ansicht}{prompt} Natural skin texture with pores, real "
          "hair strands, real fabric with fine detail, no 3D render look.",
    "s2": "Photorealistic photograph. Reconstruct the character in image 1 as a real human with natural anatomy, "
          "realistic skin, subtle facial asymmetry and organic hair while preserving the overall resemblance, pose, "
          "framing, clothing and lighting of image 1. {ansicht}{prompt} No 3D render look, no doll skin.",
    "s3": "Replace the rendered character in image 1 with an entirely new real human. Use image 1 exclusively as a "
          "lighting, pose and composition guide. Freely reconstruct facial anatomy, skin, eyes and hair strands; keep the "
          "hairstyle and hair colour, the kind and the colours of the clothing. Preserve the lighting direction, shadow distribution, relative light "
          "intensities, camera perspective, framing and body pose. {ansicht}{prompt} An authentic, unretouched "
          "professional studio photograph with natural human imperfections and lifelike presence.",
    "multiref": "Use image 2 as the exclusive identity and appearance reference: the same real person with the same "
                "face, hairstyle, hair colour, skin and clothing. Use image 1 only as the lighting, pose and "
                "composition reference and take nothing of its surfaces, skin, face or materials. Photograph the same "
                "real person from image 2 under exactly the lighting shown in image 1: the same light direction, "
                "shadow distribution and relative light intensities, the same camera perspective, framing and body "
                "pose. {prompt} An authentic, unretouched professional studio photograph with natural human "
                "imperfections.",
}
# s3: der Render geht nur klein und weichgezeichnet als Vorlage mit – Licht, Pose und Aufbau bleiben lesbar, Gesicht und
# Hautoberfläche der 3D-Figur nicht mehr (für FLUX-Referenzen gibt es kein Gewicht, nur Größe und Schärfe)
# Runde 6 (26.11.2026): FLUX.2 Kleins Standard-Prompt nennt die Vorlage „the guide image“. Bei s1–s3 ist das Bild 1;
# bei „multiref“ kommen Kleidung, Frisur und Haarfarbe aber vom Fotomodell (Bild 2) – Bild 1 ist dort ein grauer Clay-
# Render (keine Haarfarbe). Darum dort „shown in the guide image“ → Bild 2, „as the guide image“ (Pose, Licht) → Bild 1.
def fuehrungsbild(prompt, verfahren):
    if verfahren == "multiref":
        prompt = re.sub(r"\bshown in the guide image\b", "shown in image 2", prompt)
    return re.sub(r"\bthe guide image\b", "image 1", prompt)


LICHT_S3_MP = 0.25
LICHT_MULTIREF_MP_MAX = 1.0  # Obergrenze bei zwei Vorlagen (Absturzschutz 26.11.)
LICHT_S3_UNSCHAERFE = (4, 2.0)


def edit_workflow(tool, body, on_labor):
    prompt = mention_images(str(body.get("prompt") or "").strip())
    verfahren = str(body.get("verfahren") or "") if tool == "veredeln" else ""
    if verfahren not in LICHT_VERFAHREN:
        verfahren = ""  # „bisher“ und alles Unbekannte: der bisherige Weg
    if verfahren:
        prompt = fuehrungsbild(prompt, verfahren)
    if tool in ("bearbeiten", "hintergrund") and not prompt:
        raise ValueError("Bitte beschreibe, was sich ändern soll." if tool == "bearbeiten"
                         else "Bitte beschreibe den neuen Hintergrund.")
    names = tool_images(body, on_labor)
    if not names:
        raise ValueError("Bitte füge zuerst die 3D-Ansicht als Quelle hinzu." if tool == "veredeln"
                         else "Bitte füge zuerst ein Bild hinzu.")
    if tool == "person" and len(names) < 2:
        raise ValueError("Für „Person tauschen“ brauchst du das Bild und ein Foto der neuen Person.")
    # die Workflow-Vorschau zeigt den Text, wie er eingegeben wurde; ohne Angabe (ältere Studios) übersetzen
    if not body.get("_vorschau") and body.get("_uebersetzen", True):
        prompt = english_instruction(tool, prompt, TOOLS.get(tool, (tool,))[0])
        if prompt != mention_images(str(body.get("prompt") or "").strip()):
            body["Anweisung (englisch)"] = prompt  # steht dann in den Herkunftsangaben des Bilds
    if tool == "charakter" and len(names) > 1:  # weitere Vorlagen: dieselbe Figur aus anderen Blickwinkeln
        others = "Image 2 shows" if len(names) == 2 else f"Images 2 to {len(names)} show"
        prompt = f"{others} the same character from other angles – use them for the views. {prompt}".rstrip()
    light = VEREDELN_LICHT.get(str(body.get("licht") or ""), "") if tool == "veredeln" else ""
    if light:
        prompt = f"{prompt} {light}".strip()
    template = LICHT_VERFAHREN[verfahren] if verfahren else tool_prompt(tool)
    if "{stil}" in template and tool in SHEET_STILE:  # der gewählte Aufbau (eigene Fassungen ohne {stil} bleiben)
        stile, standard = SHEET_STILE[tool]
        template = template.replace("{stil}", stile.get(str(body.get("style") or ""), stile[standard]))
    if "{ansicht}" in template:
        # 3D-Ansicht veredeln: wie die Person steht und was zu sehen ist (für eine Fotoserie schon vorab
        # beschrieben); die Workflow-Vorschau fragt Gemma nicht erst
        source = url_to_path(body.get("source_image_url"))
        note = view_note(source, cached_only=bool(body.get("_vorschau"))) if source else ""
        if note:
            body["Ansicht (Gemma)"] = note
        template = template.replace("{ansicht}", f"Image 1 shows {note}. Keep exactly this view. " if note else "")
    text = re.sub(r"\s{2,}", " ", template.replace("{prompt}", prompt)).strip()
    if on_labor:  # die 48-GB-Karte schafft das große Bearbeitungsmodell
        return qwen_edit_workflow(tool, text, names, body)
    if tool == "bearbeiten" and str(body.get("modell") or "") == "qwen21":  # KI-Modell „Qwen-Image 2.1 Turbo“
        return qwen21_edit_workflow(tool, text, names, body)
    # Lichtstufen mit „FLUX.2 Klein“ (Hendrik 21.11.2026): „veredeln“ wie bis 19.11. mit dem schnellen FLUX.2 Klein 4B
    # (fp8, 4 Schritte, alter Textkodierer, Flux2Scheduler) – sonst FLUX 3 Klein
    flux2 = tool == "veredeln" and str(body.get("modell") or "") == "flux2"
    unet, clip = ((FLUX2_KLEIN_SCHNELL, ("qwen_3_4b.safetensors", "flux2")) if flux2
                  else (KLEIN["unet"], (KLEIN["clip"], KLEIN["type"])))
    require_files([("diffusion_models", unet), ("text_encoders", clip[0]),
                   ("vae", KLEIN["vae"])], "FLUX.2 Klein" if flux2 else KLEIN["name"], on_labor)
    folder = LABOR_SUBFOLDER if on_labor else "studio"
    # Feineinstellungen wie bei „Bild erzeugen“; die Auflösung skaliert die Eingabebilder und damit das Ergebnis
    tune = tuning(body, 4 if flux2 else 16, 1.0, "euler")
    match = re.match(r"[\d.]+", str(body.get("resolution") or "1"))
    megapixels = min(max(float(match.group()) if match else 1.0, 0.5), 4.0)
    if verfahren in ("s3", "multiref"):
        # 26.11.2026: zwei Abstürze (Grafikkarte hing) bei „neuer Mensch“ mit 2 MP – jedes Vorlagebild kostet so viel
        # wie das Ergebnis; mit zwei Vorlagen also höchstens 1 MP
        megapixels = min(megapixels, LICHT_MULTIREF_MP_MAX)
    if tool == "charakter" and str(body.get("style") or "") == CHARAKTER_BLATT:  # Kacheln einzeln + Blatt
        return charakter_blatt_workflow(prompt, names, body, megapixels, tune)
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": clip[0], "type": clip[1]}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": text, "clip": ["clip", 0]}},
    }
    conditioning = ["pos", 0]
    for i, name in enumerate(names, 1):
        workflow[f"load{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        workflow[f"scale{i}"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": [f"load{i}", 0], "upscale_method": "lanczos", "megapixels": megapixels, "resolution_steps": 16}}
        pixels = [f"scale{i}", 0]
        if verfahren == "s3" and i == 1:  # Runde 6: der Render nur klein und weich als Vorlage
            workflow["s3_klein"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {
                "image": [f"scale{i}", 0], "upscale_method": "lanczos", "megapixels": LICHT_S3_MP,
                "resolution_steps": 16}}
            workflow["s3_weich"] = {"class_type": "ImageBlur", "inputs": {
                "image": ["s3_klein", 0], "blur_radius": LICHT_S3_UNSCHAERFE[0], "sigma": LICHT_S3_UNSCHAERFE[1]}}
            pixels = ["s3_weich", 0]
        workflow[f"enc{i}"] = {"class_type": "VAEEncode", "inputs": {"pixels": pixels, "vae": ["vae", 0]}}
        workflow[f"ref{i}"] = {"class_type": "ReferenceLatent", "inputs": {
            "conditioning": conditioning, "latent": [f"enc{i}", 0]}}
        conditioning = [f"ref{i}", 0]
    if tool == "charakter" or sheet_format(tool, body):  # ein eigenes Blatt statt des Formats der Vorlage
        width, height = image_size({"aspect_ratio": body.get("aspect_ratio") or "16:9",
                                    "resolution": f"{megapixels} MP"})
    else:  # Ergebnis im Format des (skalierten) Quellbilds
        workflow["size"] = {"class_type": "GetImageSize", "inputs": {"image": ["scale1", 0]}}
        width, height = ["size", 0], ["size", 1]
    workflow.update({
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["pos", 0]}},
        "latent": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "sigmas": ({"class_type": "Flux2Scheduler", "inputs": {"steps": tune["steps"], "width": width, "height": height}}
                   if flux2 else
                   {"class_type": "BasicScheduler", "inputs": {"model": ["unet", 0], "scheduler": "simple",
                                                               "steps": klein_steps(tune), "denoise": 1.0}}),
        "guider": {"class_type": "CFGGuider", "inputs": {
            "model": ["unet", 0], "positive": conditioning, "negative": ["neg", 0], "cfg": tune["cfg"]}},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": tune["sampler_name"]}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed_of(body)}},
        "sample": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["sigmas", 0],
            "latent_image": ["latent", 0]}},
        "dec": {"class_type": "VAEDecode", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["dec", 0], "filename_prefix": f"{folder}/{tool}"}},
    })
    start = VEREDELN_NAEHE.get(str(body.get("naehe")), VEREDELN_NAEHE["nah"]) if tool == "veredeln" else 1.0
    if verfahren in ("s3", "multiref"):
        start = 1.0  # neuer Mensch: nie auf dem Render beginnen (bei s3 ist enc1 ohnehin nur die kleine Vorlage)
    if start < 1:
        # nicht aus reinem Rauschen, sondern aus der 3D-Ansicht selbst: so bleiben Blickwinkel und Bildausschnitt
        del workflow["latent"]
        workflow["start"] = {"class_type": "SetFirstSigma", "inputs": {"sigmas": ["sigmas", 0], "sigma": start}}
        workflow["sample"]["inputs"].update(sigmas=["start", 0], latent_image=["enc1", 0])
    return workflow


def cutout_workflow(body, on_labor):
    """Hintergrund entfernen mit BiRefNet: PNG mit durchsichtigem Hintergrund."""
    names = tool_images(body, on_labor)[:1]
    if not names:
        raise ValueError("Bitte füge zuerst das Bild hinzu, das freigestellt werden soll.")
    folder = LABOR_SUBFOLDER if on_labor else "studio"
    model = CUTOUT_MODELS.get(str(body.get("modell")), CUTOUT_MODELS["birefnet"])
    require_files([("background_removal", model)], "Hintergrund entfernen", on_labor)
    return {
        "load": {"class_type": "LoadImage", "inputs": {"image": names[0]}},
        "model": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": model}},
        "mask": {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["model", 0], "image": ["load", 0]}},
        # JoinImageWithAlpha erwartet die Maske des Hintergrunds, RemoveBackground liefert die des Motivs
        "invert": {"class_type": "InvertMask", "inputs": {"mask": ["mask", 0]}},
        "join": {"class_type": "JoinImageWithAlpha", "inputs": {"image": ["load", 0], "alpha": ["invert", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["join", 0], "filename_prefix": f"{folder}/freigestellt"}},
    }


def upscale_workflow(body, on_labor):
    """Hochskalieren mit einem 4x-Modell; bei 2x wird das Ergebnis danach halbiert (schärfer als direkt 2x)."""
    names = tool_images(body, on_labor)[:1]
    if not names:
        raise ValueError("Bitte füge zuerst das Bild hinzu, das vergrößert werden soll.")
    folder = LABOR_SUBFOLDER if on_labor else "studio"
    if str(body.get("style")) == "SeedVR2":
        # getestet: 2-fach von 1 MP (≈ 4 MP Ergebnis) braucht 13,8 GB VRAM – mehr wäre für 16 GB zu riskant
        return seedvr2_workflow(names[0], 2, folder, on_labor)
    model = UPSCALERS.get(str(body.get("style")), UPSCALERS["Detailtreu"])
    workflow = {
        "load": {"class_type": "LoadImage", "inputs": {"image": names[0]}},
        "model": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": model}},
        "up": {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["model", 0], "image": ["load", 0]}},
    }
    result = ["up", 0]
    if str(body.get("factor")) != "4x":
        workflow["half"] = {"class_type": "ImageScaleBy", "inputs": {
            "image": ["up", 0], "upscale_method": "lanczos", "scale_by": 0.5}}
        result = ["half", 0]
    workflow["save"] = {"class_type": "SaveImage", "inputs": {"images": result, "filename_prefix": f"{folder}/hochskaliert"}}
    return workflow


def seedvr2_workflow(image, factor, folder, on_labor):
    """Wie die ComfyUI-Vorlage „SeedVR2 3B: Upscale Image“: erst klassisch vergrößern, dann ergänzt
    SeedVR2 in einem einzigen Schritt die Details. Kodieren und Dekodieren in Kacheln hält den VRAM klein."""
    unet = seedvr2_model(on_labor)
    require_files([("diffusion_models", unet), ("vae", SEEDVR2_VAE)], "SeedVR2", on_labor)
    tiles = {"tile_size": 512, "overlap": 128, "temporal_size": 4096, "temporal_overlap": 8}
    return {
        "load": {"class_type": "LoadImage", "inputs": {"image": image}},
        "fit": {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "image": ["load", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}},
        "resize": {"class_type": "ImageScaleBy", "inputs": {
            "image": ["fit", 0], "upscale_method": "lanczos", "scale_by": float(factor)}},
        "pre": {"class_type": "SeedVR2Preprocess", "inputs": {"resized_images": ["resize", 0]}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": SEEDVR2_VAE}},
        "enc": {"class_type": "VAEEncodeTiled", "inputs": {"pixels": ["pre", 0], "vae": ["vae", 0], **tiles}},
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "cond": {"class_type": "SeedVR2Conditioning", "inputs": {"model": ["unet", 0], "vae_conditioning": ["enc", 0]}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["unet", 0], "positive": ["cond", 0], "negative": ["cond", 1], "latent_image": ["enc", 0],
            "seed": random.randint(0, 2**48), "steps": 1, "cfg": 1.0, "sampler_name": "euler",
            "scheduler": "simple", "denoise": 1.0}},
        "dec": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0], **tiles}},
        "post": {"class_type": "SeedVR2PostProcessing", "inputs": {
            "images": ["dec", 0], "original_resized_images": ["resize", 0], "color_correction_method": "lab"}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["post", 0], "filename_prefix": f"{folder}/hochskaliert"}},
    }


TOOLS = {
    "freistellen": ("Hintergrund entfernen", cutout_workflow),
    "bearbeiten": ("Bild bearbeiten", lambda body, on_labor: edit_workflow("bearbeiten", body, on_labor)),
    "hintergrund": ("Hintergrund tauschen", lambda body, on_labor: edit_workflow("hintergrund", body, on_labor)),
    "person": ("Person tauschen", lambda body, on_labor: edit_workflow("person", body, on_labor)),
    "charakter": ("Charakter-Sheet", lambda body, on_labor: edit_workflow("charakter", body, on_labor)),
    "charakterkachel": ("Charakter-Sheet: ein Feld", charakter_kachel_workflow),
    "fashion": ("Fashion-Sheet", lambda body, on_labor: edit_workflow("fashion", body, on_labor)),
    "veredeln": ("3D-Ansicht veredeln", lambda body, on_labor: edit_workflow("veredeln", body, on_labor)),
    "hochskalieren": ("Hochskalieren", upscale_workflow),
}
for _tool, (_label, _build) in TOOLS.items():
    WORKFLOWS[f"local/tool/{_tool}"] = (lambda build: lambda body: build(body, False))(_build)


# --- Text zu Blender (Labor-PC) -----------------------------------------------------------
# Der ComfyUI-Baustein StudioTextToBlender (~/studio-comfy/ComfyUI/custom_nodes/studio_blender) lässt ein
# Sprachmodell auf kiste ein Blender-Skript schreiben und Blender die Szene bauen und rendern.
BLENDER_MODELS = {"Qwen3-Coder 30B": "qwen3-coder:30b", "Qwen2.5-Coder 32B": "qwen2.5-coder:32b"}


def blender_workflow(body, on_labor=True):
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Bitte beschreibe die Szene, die in Blender entstehen soll.")
    return {"blender": {"class_type": "StudioTextToBlender", "inputs": {
        "prompt": prompt, "style": str(body.get("style") or "Realistisch"),
        "quality": str(body.get("quality") or "Vorschau"),
        "model": BLENDER_MODELS.get(str(body.get("model")), "qwen3-coder:30b")}}}


def blender_page(prompt_id, files, info, prompt, on_labor):
    """Ergebnisseite neben den Dateien: Vorschau, drehbares 3D-Modell, Downloads und das Skript.
    Name: <wie vorschau.png>blender.html, die Dateien daneben heißen <…>szene.blend/.glb/.py."""
    local = [fetch_labor_file(prompt_id, f) if on_labor else f for f in files]
    by_name = {f["filename"].rsplit("_", 1)[-1] if "_" in f["filename"] else f["filename"]: f for f in local}
    preview = by_name.get("vorschau.png") or local[0]
    page = {"subfolder": preview["subfolder"], "filename": preview["filename"][:-len("vorschau.png")] + "blender.html"}
    path = os.path.join(OUTPUT_DIR, page["subfolder"], page["filename"])
    if os.path.exists(path):
        return file_url(page)
    script = ""
    if "szene.py" in by_name:
        with open(os.path.join(OUTPUT_DIR, by_name["szene.py"]["subfolder"], by_name["szene.py"]["filename"]),
                  encoding="utf-8", errors="replace") as fh:
            script = fh.read()
    url = {name: file_url(f) for name, f in by_name.items()}
    downloads = "".join(
        f'<a class=btn href="{url[name]}" download>{label}</a>'
        for name, label in (("szene.blend", "Blender-Datei (.blend)"), ("szene.glb", "3D-Modell (.glb)"),
                            ("szene.py", "Skript (.py)")) if name in url)
    facts = " · ".join(str(v) for v in (
        info.get("modell"), info.get("stil"), f"{info.get('versuche')} Versuch(e)", f"{info.get('sekunden')} s",
        f"{info.get('objekte')} Objekte", "gerendert auf der W7900" if info.get("geraet") == "GPU" else None) if v)
    viewer = (f'<model-viewer src="{url["szene.glb"]}" poster="{url.get("vorschau.png", "")}" camera-controls '
              'auto-rotate shadow-intensity="1" exposure="1" tone-mapping="neutral"></model-viewer>'
              if "szene.glb" in url else "")
    html_text = f"""<!doctype html><html lang=de><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Blender-Szene</title>
<script type=module src="https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js"></script>
<style>
body{{margin:0;padding:24px;background:#14161b;color:#e8e8ec;font:15px/1.6 system-ui,sans-serif}}
h1{{font-size:18px;font-weight:600;margin:0 0 4px}} .facts{{color:#8a8f99;font-size:13px;margin-bottom:18px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}}
img,model-viewer{{width:100%;aspect-ratio:16/9;border-radius:12px;background:#0d0f13;border:1px solid #2c2f38}}
.btns{{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0}}
.btn{{background:#d1fe17;color:#14161b;text-decoration:none;font-weight:600;border-radius:8px;padding:8px 14px}}
.btn+.btn{{background:#2a2d36;color:#e8e8ec}}
figure{{margin:0;border:1px solid #2c2f38;border-radius:12px;overflow:hidden;background:#0d0f13}}
figcaption{{display:flex;justify-content:space-between;align-items:center;padding:8px 14px;
  background:#1d2027;color:#d1fe17;font:600 12px/1 ui-monospace,monospace;text-transform:uppercase}}
button{{background:#2a2d36;color:#e8e8ec;border:0;border-radius:6px;padding:5px 10px;cursor:pointer}}
pre{{margin:0;padding:16px;overflow:auto;max-height:480px;font:13px/1.55 ui-monospace,SFMono-Regular,monospace}}
.nogl{{display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:#8a8f99;
  aspect-ratio:16/9;border-radius:12px;background:#0d0f13;border:1px solid #2c2f38}}
</style>
<h1>{html.escape(prompt)}</h1><div class=facts>{html.escape(facts)}</div>
<div class=grid><img src="{url.get("vorschau.png", "")}" alt="Gerenderte Vorschau">{viewer}</div>
<script>
// Ohne WebGL (z. B. abgeschaltete Hardwarebeschleunigung) kann der 3D-Betrachter nichts zeigen –
// dann steht an seiner Stelle ein Hinweis statt einer Fehlermeldung.
(function(){{var c=document.createElement("canvas");if(c.getContext("webgl2")||c.getContext("webgl"))return;
document.querySelectorAll("model-viewer").forEach(function(v){{var d=document.createElement("div");d.className="nogl";
d.textContent="Die drehbare 3D-Ansicht braucht WebGL – in diesem Browser ist es gerade aus (z. B. Hardwarebeschleunigung abgeschaltet). Links das gerenderte Bild, unten die Dateien für Blender.";
v.replaceWith(d)}})}})()
</script>
<div class=btns>{downloads}</div>
<figure><figcaption>Blender-Python<button onclick="copy(this)">Kopieren</button></figcaption>
<pre><code>{html.escape(script)}</code></pre></figure>
<script>function copy(b){{navigator.clipboard.writeText(b.closest('figure').querySelector('code').innerText)
.then(()=>{{b.textContent='Kopiert!';setTimeout(()=>b.textContent='Kopieren',1500)}})}}</script></html>"""
    with open(path + ".teil", "w", encoding="utf-8") as fh:
        fh.write(html_text)
    os.replace(path + ".teil", path)
    return file_url(page)


# Modelle für den Labor-PC: Pfad -> (Name für die Einblendung, Art, Ablauf)
LABOR_WORKFLOWS = {
    "labor/z-image-turbo": ("Z-Image-Turbo", "Bildmodell", zimage_workflow),
    "labor/qwen-image-2512": ("Qwen-Image 2512", "Bildmodell", qwen_image_workflow),
    "labor/wan-2.2-14b": ("Wan 2.2 14B", "Videomodell", wan14b_workflow),
    "labor/ltx-2.5": ("LTX-2.5 22B", "Videomodell", ltx25_workflow),
    "labor/minimax-h3": ("MiniMax H3 Video", "Videomodell", minimax_h3_workflow),
    "labor/flux2-dev": ("FLUX.2 dev 32B", "Bildmodell", flux2_dev_workflow),
    "labor/blender": ("Text zu Blender", "Codemodell", blender_workflow),
    # „3D-Ansicht veredeln“ braucht FLUX.2 Klein mit Startbild – das große Labor-Bearbeitungsmodell kann das nicht
    **{f"labor/tool/{tool}": (label, "Bildwerkzeug", build) for tool, (label, build) in TOOLS.items()
       if tool != "veredeln"},
    **{f"labor/tool/{tool}": (label, "Videowerkzeug", build) for tool, (label, build) in VIDEO_TOOLS.items()},
}


# --- Labor-PC "kiste" ----------------------------------------------------------------------

def labor(method, path, body=None):
    """Wie comfy(), aber zum Labor-PC. Ist der Tunnel weg, wird er einmal neu aufgebaut."""
    try:
        return comfy(method, path, body, base=LABOR)
    except ComfyDown as err:
        if ON_KISTE or KI_KISTE:
            raise LaborDown("Das Studio-ComfyUI läuft nicht. Schicke den Auftrag einfach noch einmal.") from err
    try:
        subprocess.run([LABOR_SCRIPT, "tunnel-an"], capture_output=True, timeout=30)
    except (subprocess.TimeoutExpired, OSError):
        pass
    try:
        return comfy(method, path, body, base=LABOR)
    except ComfyDown as err:
        raise LaborDown("Das Studio-ComfyUI auf dem Labor-PC läuft nicht. "
                        "Starte es in der Labor-Zentrale oder schicke den Auftrag einfach noch einmal.") from err


def labor_ready():
    """Tunnel aufbauen und das Studio-ComfyUI auf kiste starten, falls nötig (beim ersten Mal ~20 s)."""
    if KI_KISTE:
        return kiste_comfy_bereit()
    try:
        comfy("GET", "/system_stats", base=LABOR)
        return
    except ComfyDown:
        pass
    try:
        result = subprocess.run([LABOR_SCRIPT, "start"], capture_output=True, text=True, timeout=150)
    except subprocess.TimeoutExpired as err:
        raise LaborDown("Das Studio-ComfyUI auf dem Labor-PC startet zu langsam. Versuch es gleich noch einmal.") from err
    except OSError as err:
        raise LaborDown("Auf diesem PC ist kein Labor-PC eingerichtet.") from err
    if result.returncode != 0:
        detail = (result.stdout + result.stderr).strip() or f"Fehler {result.returncode}"
        raise LaborDown(f"Der Labor-PC ist gerade nicht bereit: {detail}")


def submit_labor(model_path, body):
    label, kind, workflow_for = LABOR_WORKFLOWS[model_path]
    labor_ready()
    workflow = workflow_for(body, on_labor=True)
    # extra_data: damit die Einblendung auf kiste zeigen kann, was gerade läuft
    queued = labor("POST", "/prompt", {"prompt": workflow, "client_id": "higgsfield-studio",
                                       "extra_data": {"studio": {"modell": label, "art": kind, "von": LABOR_VON}}})
    return "labor-" + queued["prompt_id"]


def fetch_labor_file(prompt_id, item):
    """Fertige Datei per /view vom Labor-PC holen und unter ComfyUI/output/studio/labor ablegen."""
    if ON_KISTE or KI_KISTE:
        return {"subfolder": item.get("subfolder") or "", "filename": item["filename"]}
    name = f"{prompt_id[:8]}_{item['filename']}"
    target = os.path.join(OUTPUT_DIR, LABOR_SUBFOLDER, name)
    if not os.path.exists(target):
        os.makedirs(os.path.dirname(target), exist_ok=True)
        query = urlencode({"filename": item["filename"], "subfolder": item.get("subfolder") or "",
                                        "type": item.get("type") or "output"})
        try:
            with urllib.request.urlopen(f"{LABOR}/view?{query}", timeout=120) as resp, \
                    open(target + ".teil", "wb") as fh:
                shutil.copyfileobj(resp, fh)
        except (urllib.error.URLError, ConnectionError, TimeoutError) as err:
            raise LaborDown("Das Ergebnis konnte nicht vom Labor-PC geholt werden. Es wird gleich erneut versucht.") from err
        os.replace(target + ".teil", target)
    return {"subfolder": LABOR_SUBFOLDER, "filename": name}


# --- Code mit lokalen Sprachmodellen (Ollama) ------------------------------------------

CODE_MODELS = {
    "local/code/qwen3-coder": ("qwen3-coder:30b", "Qwen3-Coder 30B"),
    "local/code/gpt-oss": ("gpt-oss:20b", "gpt-oss 20B"),
    "local/code/devstral-small-2": ("devstral-small-2:24b", "Devstral Small 2"),
    "local/code/qwen3.6-coding": ("qwen3.6:27b-coding", "Qwen3.6 27B Coding"),
    "local/code/gemma4": ("gemma4:26b-a4b", "Gemma 4 26B"),
}
SYSTEM_PROMPTS = {
    "Website": (
        "You are an expert web designer and front-end developer. Build a complete, modern, "
        "responsive, visually polished website as ONE self-contained HTML file with all CSS in a "
        "<style> tag and all JavaScript in a <script> tag. Do not reference local files; use inline "
        "SVG, CSS gradients or emoji instead of images. Write all visible text in the language of "
        "the user's request. Reply with exactly one ```html code block and nothing else."),
    "Spiel": (
        "You are an expert browser game developer. Build a complete, fully playable game as ONE "
        "self-contained HTML file using a <canvas> and plain JavaScript, no libraries and no local "
        "files. Include a start screen with the controls explained, score display, game over and "
        "restart. Support keyboard and mouse or touch. Write all visible text in the language of "
        "the user's request. Reply with exactly one ```html code block and nothing else."),
    "Code": (
        "You are an expert software developer. Solve the user's request with clean, well-commented, "
        "working code in the most fitting language unless one is named. Start with a short "
        "explanation, then the code in fenced code blocks with a language tag, then how to run it. "
        "Write the explanation in the language of the user's request."),
}

# Webseiten und Spiele als getrennte Dateien (Standard): portabel, überall veröffentlichbar
SEPARATE_FILES = (
    " Instead of one file, deliver the project as THREE files: reply with exactly three fenced code "
    "blocks in this order and nothing else: ```html for index.html (it links style.css with "
    "<link rel=\"stylesheet\" href=\"style.css\"> and loads script.js with <script src=\"script.js\" "
    "defer></script>; no inline <style> or inline <script> code), ```css for style.css and ```javascript for "
    "script.js. Use no external libraries except one named above; its script tag goes into index.html.")
GAME_TECH = {
    "Phaser": (" Use the Phaser 3 game framework, loaded from "
               "https://cdn.jsdelivr.net/npm/phaser@3.80.1/dist/phaser.min.js (a classic script tag)."),
    "Three.js": (" Build a 3D game with Three.js, loaded as an ES module through an import map from "
                 "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js; script.js is then a module "
                 "(<script type=\"module\" src=\"script.js\">)."),
}
CODE_LANGUAGES = {"Python", "JavaScript", "TypeScript", "Java", "C#", "C++", "Rust", "Go", "PHP", "Bash"}
THINKING = {"Niedrig": "low", "Mittel": "medium", "Hoch": "high"}


def code_instructions(preset, body):
    """Die Anweisung an das Sprachmodell: die Art (Reiter) und die Einstellungen aus dem Studio."""
    text = SYSTEM_PROMPTS[preset]
    if preset == "Code":
        if body.get("sprache") in CODE_LANGUAGES:
            text += f" Write the code in {body['sprache']}."
        return text
    if preset == "Spiel" and body.get("technik") in GAME_TECH:
        text = text.replace("using a <canvas> and plain JavaScript, no libraries and no local files",
                            "with no local files") + GAME_TECH[body["technik"]]
    if preset == "Website":
        if body.get("css") == "Tailwind":
            text += " Style it with Tailwind CSS from https://cdn.tailwindcss.com (a script tag)."
        if body.get("animationen") is True:
            text += (" Add tasteful scroll and entrance animations with GSAP from "
                     "https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js.")
    if body.get("dateien") != "Eine Datei":
        text = (text.replace("as ONE self-contained HTML file with all CSS in a <style> tag and all JavaScript in a "
                             "<script> tag", "as a small static web project")
                .replace("as ONE self-contained HTML file using a <canvas>", "using a <canvas>")
                .replace("as ONE self-contained HTML file with no local files", "with no local files")
                .replace("Reply with exactly one ```html code block and nothing else.", "")) + SEPARATE_FILES
    return text


def split_project(text):
    """Die drei Dateien aus der Antwort (index.html, style.css, script.js) – None, wenn es keine drei sind."""
    def block(langs):
        match = re.search(r"```(?:" + langs + r")\s*\n(.*?)(?:```|$)", text, re.S | re.I)
        return match.group(1).strip() if match else None
    page, css, js = block("html"), block("css"), block("javascript|js")
    if not page or css is None or js is None:
        return None
    return {"index.html": page, "style.css": css, "script.js": js}


def code_basis(url):
    """Weiterbauen: der bisherige Auftrag (Prompt und Antwort des Modells) zu einem Code-Ergebnis."""
    path = url_to_path(url)
    if not path or not path.startswith(CODE_DIR + os.sep):
        raise ValueError("Dieses Code-Ergebnis gibt es nicht (mehr).")
    job_id = os.path.basename(os.path.dirname(path)) if path.endswith(os.sep + "index.html") \
        else os.path.splitext(os.path.basename(path))[0]
    try:
        with open(os.path.join(CODE_DIR, f"{job_id}.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        # ältere Ergebnisse ohne Gedächtnis: die Seite selbst als bisheriger Stand
        with open(path, encoding="utf-8") as fh:
            return {"prompt": "", "antwort": "```html\n" + fh.read() + "\n```"}


def project_media(body, basis):
    """Bilder und Videos für die Seite („+ Bild“, „+ Video“ im Studio), dazu die der Fassung davor:
    [{"datei": "medien/name.png", "quelle": Pfad, "art": "Bild"|"Video", "groesse": "1200×800"}]."""
    media = [dict(m) for m in (basis or {}).get("medien") or [] if os.path.isfile(m.get("quelle") or "")]
    taken = {m["datei"] for m in media}
    for item in body.get("medien") or []:
        path = url_to_path(item.get("url")) if isinstance(item, dict) else None
        if not path:
            continue
        ext = os.path.splitext(path)[1].lower() or ".bin"
        stem = safe_name(os.path.splitext(str(item.get("name") or os.path.basename(path)))[0], 40) or "datei"
        stem = re.sub(r"[^\w\-äöüÄÖÜß]+", "-", stem).strip("-").lower() or "datei"
        name, n = f"medien/{stem}{ext}", 2
        while name in taken:
            name, n = f"medien/{stem}-{n}{ext}", n + 1
        taken.add(name)
        size = ""
        if item.get("art") != "video":
            try:
                from PIL import Image
                with Image.open(path) as im:
                    size = f"{im.width}×{im.height}"
            except (OSError, ValueError):
                pass
        media.append({"datei": name, "quelle": path, "art": "Video" if item.get("art") == "video" else "Bild",
                      "groesse": size})
    return media


def media_note(media, new_count):
    """Für das Sprachmodell: welche Dateien es im Projekt gibt und welche gerade dazukamen."""
    def line(m):
        return f"- {m['datei']} ({'video' if m['art'] == 'Video' else 'image'}{', ' + m['groesse'] if m['groesse'] else ''})"
    old, new = media[:len(media) - new_count], media[len(media) - new_count:]
    text = "\n\nProject files (part of the project folder – reference them with exactly these relative paths):"
    if old:
        text += "\nAlready in the project:\n" + "\n".join(line(m) for m in old)
    if new:
        text += "\nJust added by the user – build them into the page where they fit best (e.g. a hero image, " \
                "a gallery, a background video with muted autoplay loop playsinline):\n" + "\n".join(line(m) for m in new)
    return text


code_jobs = {}


def free_comfy_vram():
    """Bild-/Videomodelle aus dem Grafikspeicher werfen, damit das Sprachmodell Platz hat."""
    try:
        comfy("POST", "/free", {"unload_models": True, "free_memory": True})
    except (ComfyDown, ValueError):
        pass


def free_ollama_vram():
    """Geladene Sprachmodelle entladen, bevor ComfyUI rechnet."""
    try:
        with urllib.request.urlopen(OLLAMA + "/api/ps", timeout=5) as resp:
            loaded = json.loads(resp.read()).get("models") or []
        for model in loaded:
            req = urllib.request.Request(OLLAMA + "/api/generate", method="POST",
                                         data=json.dumps({"model": model["name"], "keep_alive": 0}).encode(),
                                         headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=30).read()
        # Ollama gibt den Speicher erst kurz danach frei: warten, bis wirklich nichts mehr geladen ist –
        # sonst lädt ComfyUI in eine noch volle Karte (CUDA out of memory, 5.11.2026)
        for _ in range(30 if loaded else 0):
            with urllib.request.urlopen(OLLAMA + "/api/ps", timeout=5) as resp:
                if not json.loads(resp.read()).get("models"):
                    break
            time.sleep(0.5)
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError):
        pass


def extract_html(text):
    match = re.search(r"```html\s*\n(.*?)(?:```|$)", text, re.S | re.I)
    if match:
        return match.group(1).strip()
    start = re.search(r"<!doctype html|<html", text, re.I)
    return text[start.start():].strip() if start else None


def code_page(text, meta):
    """Antwort mit Erklärung und Codeblöcken als dunkle, lesbare Seite mit Kopier-Knöpfen."""
    parts, pos = [], 0
    for block in re.finditer(r"```([\w+#.-]*)[^\n]*\n(.*?)(?:```|$)", text, re.S):
        prose = text[pos:block.start()].strip()
        if prose:
            parts.append("<div class=prose>" + html.escape(prose).replace("\n", "<br>") + "</div>")
        lang = html.escape(block.group(1) or "code")
        parts.append(f"<figure><figcaption>{lang}<button onclick=\"copy(this)\">Kopieren</button>"
                     f"</figcaption><pre><code>{html.escape(block.group(2).rstrip())}</code></pre></figure>")
        pos = block.end()
    rest = text[pos:].strip()
    if rest:
        parts.append("<div class=prose>" + html.escape(rest).replace("\n", "<br>") + "</div>")
    return f"""<!doctype html><html lang=de><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Code</title>
<style>
body{{margin:0;padding:28px;background:#14161b;color:#e8e8ec;font:15px/1.6 system-ui,sans-serif}}
.prose{{margin:0 0 16px;color:#c9ccd4}}
figure{{margin:0 0 20px;border:1px solid #2c2f38;border-radius:12px;overflow:hidden;background:#0d0f13}}
figcaption{{display:flex;justify-content:space-between;align-items:center;padding:8px 14px;
  background:#1d2027;color:#d1fe17;font:600 12px/1 ui-monospace,monospace;text-transform:uppercase}}
button{{background:#2a2d36;color:#e8e8ec;border:0;border-radius:6px;padding:5px 10px;cursor:pointer}}
pre{{margin:0;padding:16px;overflow:auto;font:13px/1.55 ui-monospace,SFMono-Regular,monospace}}
footer{{margin-top:24px;color:#6b7080;font-size:12px}}
</style>
{''.join(parts)}
<footer>{html.escape(meta)}</footer>
<script>function copy(b){{navigator.clipboard.writeText(b.closest('figure').querySelector('code').innerText)
.then(()=>{{b.textContent='Kopiert!';setTimeout(()=>b.textContent='Kopieren',1500)}})}}</script></html>"""


def run_code_job(job_id, model_path, body):
    job = code_jobs[job_id]
    tag, label = CODE_MODELS[model_path]
    preset = body.get("preset") if body.get("preset") in SYSTEM_PROMPTS else "Website"
    if job["cancel"].is_set():  # abgebrochen, während er noch in der Warteschlange stand
        job["status"] = "canceled"
        return
    try:
        while render_running.get("model") == "chatgarment":  # das 7B-Modell braucht die ganze Karte
            time.sleep(1)
        free_comfy_vram()
        job["status"] = "in_progress"
        started = time.time()
        basis = code_basis(body["basis_url"]) if body.get("basis_url") else None
        media = project_media(body, basis) if preset != "Code" else []
        new_media = len(media) - len([m for m in (basis or {}).get("medien") or []
                                      if os.path.isfile(m.get("quelle") or "")])
        instructions = code_instructions(preset, body)
        if media:
            instructions += (" Exception to the rule about local files: the project files listed by the user are "
                             "part of the project – use them with their relative paths.")
        messages = [{"role": "system", "content": instructions}]
        note = media_note(media, new_media) if media else ""
        if basis:
            # Weiterbauen: das bisherige Gespräch, dann die Änderung – zurück kommt das ganze Projekt
            if basis.get("prompt"):
                messages.append({"role": "user", "content": basis["prompt"]})
            messages.append({"role": "assistant", "content": basis["antwort"]})
            messages.append({"role": "user", "content": body["prompt"] + note + "\n\nChange the project "
                             "accordingly and reply with the complete, updated project in exactly the same format."})
        else:
            messages.append({"role": "user", "content": body["prompt"] + note})
        # das Nachdenken braucht Platz im Gedächtnis: bei „Hoch“ gut 15 000 Tokens, dann erst der Code
        thinking = THINKING.get(body.get("denken")) if tag.startswith("gpt-oss") else None
        context = {"low": 16384, "medium": 24576, "high": 40960}.get(thinking, 16384) + (16384 if basis else 0)
        request_body = {"model": tag, "stream": True, "keep_alive": "5m", "messages": messages,
                        "options": {"num_ctx": context, "temperature": 0.4}}
        if thinking:
            request_body["think"] = thinking  # wie lange gpt-oss vorher nachdenkt
        request = urllib.request.Request(OLLAMA + "/api/chat", method="POST", headers={"Content-Type": "application/json"},
                                         data=json.dumps(request_body).encode())
        chunks, stats = [], {}
        with urllib.request.urlopen(request, timeout=600) as resp:
            for line in resp:
                if job["cancel"].is_set():
                    job["status"] = "canceled"
                    return  # Verbindung schließen bricht auch Ollama ab
                data = json.loads(line)
                if data.get("error"):
                    raise ValueError(data["error"])
                chunks.append((data.get("message") or {}).get("content", ""))
                if data.get("done"):
                    stats = data
        text = "".join(chunks)
        if not text.strip():
            raise ValueError("Das Modell hat nur nachgedacht und keinen Code geliefert – die Denktiefe niedriger "
                             "stellen oder es noch einmal versuchen.")
        tokens = stats.get("eval_count") or 0
        speed = tokens / (stats.get("eval_duration") or 1) * 1e9
        meta = f"{label} · {preset} · {time.time() - started:.0f} s · {tokens} Tokens · {speed:.0f} Tokens/s"
        os.makedirs(CODE_DIR, exist_ok=True)
        # das Gedächtnis fürs Weiterbauen
        write_json(os.path.join(CODE_DIR, f"{job_id}.json"),
                   {"prompt": body["prompt"], "antwort": text, "art": preset, "modell": label, "medien": media})
        files = split_project(text) if preset != "Code" and body.get("dateien") != "Eine Datei" else None
        if media and not files:
            # mit Bildern oder Videos ist es immer ein Ordner (die Seite verweist auf medien/…)
            page = extract_html(text)
            if page:
                files = {"index.html": page}
        if files:
            # getrennte Dateien in einem eigenen Ordner, dazu das ZIP zum Mitnehmen
            folder = os.path.join(CODE_DIR, job_id)
            os.makedirs(folder, exist_ok=True)
            files["index.html"] = f"<!-- {meta} -->\n{files['index.html']}"
            for name, content in files.items():
                with open(os.path.join(folder, name), "w", encoding="utf-8") as fh:
                    fh.write(content)
            for item in media:  # die Bilder und Videos dazu (zweiter Name derselben Datei, kostet keinen Platz)
                target = os.path.join(folder, item["datei"])
                os.makedirs(os.path.dirname(target), exist_ok=True)
                if not os.path.exists(target):
                    publish(item["quelle"], target)
            with zipfile.ZipFile(os.path.join(folder, "projekt.zip"), "w", zipfile.ZIP_DEFLATED) as archive:
                for name in [*files, *(m["datei"] for m in media)]:
                    archive.write(os.path.join(folder, name), name)
        else:
            page = extract_html(text) if preset != "Code" else None
            if page:
                page = f"<!-- {meta} -->\n{page}"
            else:
                page = code_page(text, meta)
            with open(os.path.join(CODE_DIR, f"{job_id}.html"), "w", encoding="utf-8") as fh:
                fh.write(page)
        job["status"] = "completed"
        print(f"[bruecke] Code fertig: {meta}", flush=True)
    except urllib.error.URLError:
        job.update(status="failed", error="Ollama läuft nicht. Starte das KI-Studio neu.")
    except Exception as err:  # alles andere als lesbarer Fehler ins Studio
        job.update(status="failed", error=f"Fehler beim Code-Modell: {err}")


def submit_code(model_path, body):
    if not str(body.get("prompt") or "").strip():
        raise ValueError("Bitte beschreibe, was gebaut werden soll.")
    job_id = str(uuid.uuid4())
    code_jobs[job_id] = {"status": "queued", "cancel": threading.Event()}
    # in dieselbe Warteschlange wie Bilder, Videos und Vocals: ein Sprachmodell (bis 19 GB) und ein
    # Bildmodell passen nie zugleich in die 16-GB-Karte – nacheinander, nie gleichzeitig
    with render_lock:
        render_queue.append({"id": job_id, "model": model_path, "body": {},
                             "run": lambda job: run_code_job(job_id, model_path, body)})
        render_lock.notify_all()
    return job_id


# --- Rote Fahne (10.12.2026): Modelle mit Lizenz-Einschränkung (MiniMax H3, Qwen-Image 2.1, 4x-UltraSharp V2).
# Die Liste steht an EINER Stelle (studio/lib/studio/eingeschraenkte-modelle.json, auf kiste als Kopie neben der
# Brücke), gelesen von lizenz_fahne.py. Keine Sperre: Ergebnisse bekommen eine Markierung in Metadaten und Verlauf und
# kommen nicht in Hochschul- oder Website-Ordner. Fehlt die Datei, läuft alles wie vorher, nur ohne Fahne.
def _lizenz_fahne_laden():
    pfad = os.path.join(STUDIO_DIR, "lizenz_fahne.py")
    import importlib.util
    spec = importlib.util.spec_from_file_location("lizenz_fahne", pfad)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


try:
    lizenz_fahne = _lizenz_fahne_laden()
    lizenz_fahne.liste()
except Exception as err:  # noqa: BLE001 – ohne Fahne weiter, aber laut
    print(f"[bruecke] Rote Fahne (lizenz_fahne.py) nicht geladen: {err}", flush=True)
    lizenz_fahne = None


def fahne_fuer_lauf(run):
    """Kennungen der eingeschränkten Modelle eines Verlaufseintrags (nach seinem Studio-Modell) – [] ohne Fahne."""
    if not lizenz_fahne or not isinstance(run, dict):
        return []
    return [e["kennung"] for e in lizenz_fahne.fuer_modell(run.get("modelId"))]


# --- Code-Werkstatt (Bereich „Code“): Website-Ordner mit einem kleinen Code-Modell prüfen und ändern. Eigene Datei
# code-werkstatt.py, damit hier wenig dazukommt. Auf der KI-Kiste (ki-kiste) seit 09.12.2026 auch (Hendriks Ja),
# nur der Labor-Standort „kiste“ hat sie nicht.
def _code_werkstatt_laden():
    pfad = os.path.join(STUDIO_DIR, "code-werkstatt.py")
    if ON_KISTE or not os.path.isfile(pfad):
        return None
    import importlib.util
    spec = importlib.util.spec_from_file_location("code_werkstatt", pfad)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


def code_werkstatt_einreihen(auftrag_id, ausfuehren):
    """Modell-Aufträge der Werkstatt in dieselbe Warteschlange wie Bilder und Videos: nie zugleich auf der Karte."""
    with render_lock:
        render_queue.append({"id": auftrag_id, "model": "local/code/werkstatt", "body": {},
                             "run": lambda job: ausfuehren()})
        render_lock.notify_all()


def code_werkstatt_austragen(auftrag_id):
    with render_lock:
        vorher = len(render_queue)
        render_queue[:] = [job for job in render_queue if job["id"] != auftrag_id]
        return len(render_queue) != vorher


try:
    code_werkstatt = _code_werkstatt_laden()
    if code_werkstatt:
        code_werkstatt.einrichten(ollama=OLLAMA, ergebnisse=RESULTS_DIR, studio=STUDIO_DIR,
                                  einreihen=code_werkstatt_einreihen, austragen=code_werkstatt_austragen,
                                  grafik_frei=lambda: free_comfy_vram(),
                                  zeigen=lambda pfad: show_in_file_manager(pfad, folder=True),
                                  lizenz_fahne=lizenz_fahne)
except Exception as err:  # noqa: BLE001 – ein Fehler dort darf die Brücke nicht aufhalten
    print(f"[bruecke] Code-Werkstatt nicht geladen: {err}", flush=True)
    code_werkstatt = None


def code_werkstatt_aktion(name, data):
    if not code_werkstatt:
        raise ValueError("Die Code-Werkstatt gibt es auf diesem Rechner nicht.")
    return code_werkstatt.aktion(name, data)


def reference_sheet(data):
    """Sammelordner der Fashion-Pipeline: mehrere Vorlagen derselben Rolle (z. B. fünf Fotos des Models) als ein
    Blatt. FLUX.2 Klein nimmt höchstens vier Bilder – die 3D-Ansicht und je ein Blatt für Model, Kleidung und Raum.
    Dieselben Bilder ergeben dasselbe Blatt (Name aus ihren Pfaden): kein neues bei jedem Lauf."""
    from PIL import Image, ImageOps
    paths = []
    for url in (data.get("urls") or [])[:16]:
        path = url_to_path(url) if isinstance(url, str) else None
        if path and os.path.isfile(path) and path not in paths:
            paths.append(path)
    if not paths:
        raise ValueError("Im Sammelordner liegt kein Bild (mehr).")
    name = "sammelordner_" + uuid.uuid5(uuid.NAMESPACE_URL, "\n".join(paths)).hex[:12] + ".png"
    target = os.path.join(OUTPUT_DIR, UPLOAD_SUBFOLDER, name)
    if not os.path.exists(target):
        pictures = []
        for path in paths:
            with Image.open(path) as image:
                image = ImageOps.exif_transpose(image).convert("RGBA")
            flat = Image.new("RGB", image.size, (255, 255, 255))
            flat.paste(image, mask=image.getchannel("A"))
            pictures.append(flat)
        columns = 1
        while columns * columns < len(pictures):
            columns += 1
        rows = -(-len(pictures) // columns)
        # das Blatt hat um 2 Megapixel; FLUX.2 skaliert es ohnehin auf die gewählte Auflösung
        cell = int((2_000_000 / (columns * rows)) ** 0.5)
        gap = max(8, cell // 40)
        sheet = Image.new("RGB", (columns * (cell + gap) + gap, rows * (cell + gap) + gap), (255, 255, 255))
        for i, picture in enumerate(pictures):
            picture.thumbnail((cell, cell), Image.LANCZOS)
            row, column = divmod(i, columns)
            sheet.paste(picture, (gap + column * (cell + gap) + (cell - picture.width) // 2,
                                  gap + row * (cell + gap) + (cell - picture.height) // 2))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        sheet.save(target + ".teil.png")
        os.replace(target + ".teil.png", target)
        os.makedirs(MATERIAL_DIR, exist_ok=True)
        publish(target, os.path.join(MATERIAL_DIR, name))
    return {"url": f"http://{HOST}:{PORT}/files/{UPLOAD_SUBFOLDER}/{name}", "bilder": len(paths)}


def licht_uebertragen(data):
    """Licht-Studio „Mit KI“: das Licht der Blender-Stufe auf das KI-Foto übertragen. FLUX.2 Klein hält Figur,
    Kleidung und Schmuck am besten (Vergleich 19.11.2026 gegen Krea 2 und Z-Image), leuchtet aber neu aus: Stufe 1
    (nur Führungslicht) wurde flach, der Schein des Hintergrundlichts schwach. Hier kommen die großen
    Helligkeitsverläufe – das Licht – aus dem Render, die feinen Einzelheiten (Haut, Haare, Stoff) aus dem Foto.
    Ein geführter Filter (He et al. 2010) folgt den Kanten des Renders, damit an Gesicht und Schultern keine
    Lichthöfe entstehen. Rechnet auf dem Prozessor (unter 1 s); dieselben Bilder ergeben dieselbe Datei."""
    import numpy as np
    from PIL import Image
    ki, vorlage = (url_to_path(data.get(k)) if isinstance(data.get(k), str) else None for k in ("ki", "vorlage"))
    if not ki or not vorlage or not os.path.isfile(ki) or not os.path.isfile(vorlage):
        raise ValueError("Es fehlt das KI-Foto oder das Blender-Bild.")
    # „weich“ (Lichtstufen fotorealistisch, Professor 20.11.2026): nur der große Lichtverlauf des Renders – ohne seine
    # Kanten kämen Brillenglanz, Kette und Ohrring aus Blender als Geister auf das Foto zurück
    weich = bool(data.get("weich"))
    # Runde 6 (Kamerapositionen, 26.11.2026): ohne „weich“ prüft die Brücke erst, ob Foto und Render
    # deckungsgleich sind (licht_deckung) – sonst entsteht ein Doppelbild (Geisterkopf bei Aufsicht +30°).
    # Deckungsgleich: feine Übertragung wie bisher; etwas verschoben: nur „weich“; stark verschoben: gar keine.
    # Wer „weich“ ausdrücklich verlangt (Lichtstudio), bekommt es weiter ungeprüft.
    modus = "weich" if weich else licht_deckung(ki, vorlage)
    if modus == "fein" and data.get("hoechstens_weich"):  # s2/s3: die feinen Kanten brächten das 3D-Gesicht zurück
        modus = "weich"
    if modus == "aus":
        print(f"[bruecke] Licht übertragen übersprungen – Foto und Render nicht deckungsgleich: "
              f"{os.path.basename(ki)}", flush=True)
        return {"url": data.get("ki"), "modus": modus}
    weich = modus == "weich"
    zusatz = "\nweich" if weich and data.get("weich") else ("\nauto-weich" if weich else "\nauto-fein")
    name = "licht_" + uuid.uuid5(uuid.NAMESPACE_URL, ki + "\n" + vorlage + zusatz).hex[:12] + ".png"
    ordner = os.path.join(OUTPUT_DIR, "studio", "lichtstufen")
    target = os.path.join(ordner, name)
    if not os.path.exists(target):
        def linear(a):
            a = a / 255.0
            return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)

        def box(x, r):  # Mittelwert über ein Quadrat von (2r+1)² Punkten, über Summentabellen
            c = np.cumsum(np.cumsum(np.pad(x, ((r + 1, r), (r + 1, r)), mode="edge"), 0), 1)
            n = 2 * r + 1
            return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)

        def gefuehrt(fuehrung, bild, r, eps):
            m_f, m_b = box(fuehrung, r), box(bild, r)
            a = (box(fuehrung * bild, r) - m_f * m_b) / (box(fuehrung * fuehrung, r) - m_f * m_f + eps)
            return box(a, r) * fuehrung + box(m_b - a * m_f, r)

        with Image.open(ki) as bild:
            foto = np.asarray(bild.convert("RGB"), dtype=np.float64)
        with Image.open(vorlage) as bild:
            render = np.asarray(bild.convert("RGB").resize((foto.shape[1], foto.shape[0]), Image.LANCZOS),
                                dtype=np.float64)
        foto_l, render_l = linear(foto), linear(render)
        gewicht = np.array([0.2126, 0.7152, 0.0722])
        hell_f, hell_r = np.log(foto_l @ gewicht + 1e-3), np.log(render_l @ gewicht + 1e-3)
        if weich:  # 1/20 der Bildhöhe, danach noch einmal geglättet (getestet 20.11.: 1/8 verliert das Streiflicht)
            r = max(3, foto.shape[0] // 20)
            licht = box(box(hell_r, r) - box(hell_f, r), max(1, r // 2))
        else:
            r = max(3, foto.shape[0] // 50)  # 2 % der Bildhöhe; 0,1 = wie weich (getestet 0,02 … 0,3)
            licht = gefuehrt(hell_r, hell_r, r, 0.1) - gefuehrt(hell_r, hell_f, r, 0.1)
        neu = np.clip(foto_l * np.exp(np.clip(licht, -4, 4))[..., None], 0, 1)
        neu = np.where(neu <= 0.0031308, neu * 12.92, 1.055 * neu ** (1 / 2.4) - 0.055)
        os.makedirs(ordner, exist_ok=True)
        Image.fromarray((neu * 255).round().astype(np.uint8)).save(target + ".teil.png")
        os.replace(target + ".teil.png", target)
    return {"url": f"http://{HOST}:{PORT}/files/studio/lichtstufen/{name}", "modus": modus}


def tiefenschaerfe(data):
    """Shooting „Kamera & Schärfe“ (Hendrik 02.12.2026): FLUX übernimmt den Raum gestochen scharf von seiner Vorlage,
    auch bei f/1.4 (Probelauf 02.12.). Darum die Unschärfe danach, wie ein Objektiv: die freigestellte Person bleibt
    scharf, der Hintergrund verschwimmt so stark, wie Brennweite, Blende und Abstand es ergeben („staerke“: Durchmesser
    des Unschärfekreises als Anteil der Bildbreite, vom Studio aus der Skizze gerechnet). Der Hintergrund wird ohne die
    Person geglättet (normierte Faltung), damit kein Lichthof der Person um sie herum entsteht. Prozessor, unter 1 s."""
    import numpy as np
    from PIL import Image, ImageFilter
    bild, maske = (url_to_path(data.get(k)) if isinstance(data.get(k), str) else None for k in ("bild", "maske"))
    if not bild or not maske:
        raise ValueError("Es fehlt das Foto oder die freigestellte Person.")
    try:
        staerke = min(0.06, max(0.0, float(data.get("staerke") or 0)))
    except (TypeError, ValueError):
        staerke = 0.0
    if staerke < 0.003:
        return {"url": data.get("bild")}
    name = "schaerfe_" + uuid.uuid5(uuid.NAMESPACE_URL, f"{bild}\n{maske}\n{staerke:.4f}").hex[:12] + ".png"
    ordner = os.path.join(OUTPUT_DIR, "studio", "schaerfe")
    target = os.path.join(ordner, name)
    if not os.path.exists(target):
        with Image.open(bild) as b:
            foto = b.convert("RGB")
        with Image.open(maske) as m:
            alpha = m.convert("RGBA").getchannel("A").resize(foto.size, Image.LANCZOS)
        # weicher Rand wie bei einem echten Objektiv – nicht ausgeschnitten wirken
        alpha = alpha.filter(ImageFilter.GaussianBlur(max(1.0, foto.width / 800)))
        a = np.asarray(alpha, dtype=np.float64)[..., None] / 255.0
        f = np.asarray(foto, dtype=np.float64)

        def box(x, r):  # Mittelwert über (2r+1)² Punkte, über Summentabellen, je Kanal
            c = np.cumsum(np.cumsum(np.pad(x, ((r + 1, r), (r + 1, r), (0, 0)), mode="edge"), 0), 1)
            n = 2 * r + 1
            return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)

        r = max(1, round(staerke * foto.width / 2 / 1.7))
        hinten = 1.0 - a
        oben, unten = f * hinten, hinten
        for _ in range(3):  # dreimal ein Kasten ≈ weiche, runde Unschärfe
            oben, unten = box(oben, r), box(unten, r)
        weich = np.where(unten > 1e-3, oben / np.maximum(unten, 1e-3), f)
        neu = a * f + (1.0 - a) * weich
        os.makedirs(ordner, exist_ok=True)
        Image.fromarray(np.clip(neu, 0, 255).round().astype(np.uint8)).save(target + ".teil.png")
        os.replace(target + ".teil.png", target)
    return {"url": f"http://{HOST}:{PORT}/files/studio/schaerfe/{name}"}


# Deckung von KI-Foto und Render (Runde 6, 26.11.2026): Kantenbilder beider Bilder (klein, 192 Pixel hoch,
# geglättet) werden verglichen – über das ganze Bild und in 6 × 5 Feldern, dort, wo der Render Kanten hat.
# Gemessen an den Läufen vom 25./26.11. (Wert „mittel“ / „zweitschlechtestes Feld“):
#   Brennweiten- und Schärfentiefe-Studio (bestanden) ⌀ ≥ 0,86 / ≥ 0,69, Lichtstudio s1 ≥ 0,84 / ≥ 0,67,
#   Kamerapositionen Untersicht 0,81 / 0,58 (Schatten-Doppel am Ärmel), Aufsicht +30° 0,38 / 0,06 (Geisterkopf).
LICHT_DECKUNG_FEIN = (0.80, 0.65)
LICHT_DECKUNG_WEICH = (0.55, 0.20)


def licht_deckung(ki, vorlage):
    """„fein“, „weich“ oder „aus“: wie gut das KI-Foto über dem Blender-Render liegt (Prozessor, unter 0,1 s)."""
    import numpy as np
    from PIL import Image

    def kanten(pfad, groesse):
        with Image.open(pfad) as bild:
            a = np.asarray(bild.convert("L").resize(groesse, Image.BILINEAR), dtype=np.float64) / 255.0
        gy, gx = np.gradient(a)
        m = np.hypot(gx, gy)
        c = np.cumsum(np.cumsum(np.pad(m, ((3, 2), (3, 2)), mode="edge"), 0), 1)  # Kasten 5 × 5
        return (c[5:, 5:] - c[:-5, 5:] - c[5:, :-5] + c[:-5, :-5]) / 25.0

    def gleich(a, b):
        a, b = a - a.mean(), b - b.mean()
        d = np.sqrt((a * a).sum() * (b * b).sum())
        return float((a * b).sum() / d) if d > 0 else 1.0

    try:
        with Image.open(ki) as bild:
            breite, hoehe = bild.size
        h = 192
        w = max(16, round(breite * h / hoehe))
        f, r = kanten(ki, (w, h)), kanten(vorlage, (w, h))
        felder = []
        for i in range(6):
            for j in range(5):
                teil = (slice(i * h // 6, (i + 1) * h // 6), slice(j * w // 5, (j + 1) * w // 5))
                if r[teil].mean() > r.mean() * 0.8:  # nur Felder, in denen die Figur Kanten hat
                    felder.append(gleich(f[teil], r[teil]))
        felder.sort()
        mittel = float(np.mean(felder)) if felder else gleich(f, r)
        zweit = felder[1] if len(felder) > 1 else mittel
    except Exception as fehler:  # im Zweifel nur der große Lichtverlauf
        print(f"[bruecke] Deckung nicht messbar ({fehler}) – Licht nur weich", flush=True)
        return "weich"
    modus = ("fein" if mittel >= LICHT_DECKUNG_FEIN[0] and zweit >= LICHT_DECKUNG_FEIN[1] else
             "weich" if mittel >= LICHT_DECKUNG_WEICH[0] and zweit >= LICHT_DECKUNG_WEICH[1] else "aus")
    print(f"[bruecke] Deckung Foto/Render {mittel:.2f} / {zweit:.2f} → Licht {modus}: {os.path.basename(ki)}",
          flush=True)
    return modus


def delete_upload(url):
    """Ein hochgeladenes Bild aus der Auswahl im Studio löschen: in den Papierkorb (wiederherstellbar), dazu
    sein zweiter Name unter Ergebnisse/KI-Arbeitsmaterial (dieselbe Datei, kostet sonst weiter Platz)."""
    path = url_to_path(url)
    folder = os.path.join(OUTPUT_DIR, UPLOAD_SUBFOLDER)
    if not path or os.path.dirname(path) != folder:
        return {"geloescht": False}  # schon weg oder kein Upload – im Studio trotzdem aus der Liste
    copy = os.path.join(MATERIAL_DIR, os.path.basename(path))
    if os.path.exists(copy) and os.path.samefile(copy, path):
        os.remove(copy)
    return {"geloescht": to_trash(path)}


# --- Video 01: der Windows-Rechner über seinen eigenen SSH-Tunnel (Rolle video01) -------------------------
# Das Studio schickt die vom Proxy geprüfte Rolle als X-KI-Rolle mit (nur mit dem Schlüssel, siehe trusted()).
# video01 darf Bilder und Videos erstellen, alles ansehen und herunterladen; löschen, abbrechen und ändern nur, was
# es selbst gemacht hat. Seine Ergebnisse liegen unter Ergebnisse/<Bereich>/Video 01/. Seine Aufträge starten nur,
# wenn die Karte frei ist (ki-studio-dienst karte: Hendriks Tag, kein KI_User-Prozess) – sonst warten sie, und
# Hendriks Aufträge dürfen an ihnen vorbei.
VIDEO01 = "video01"
VIDEO01_ORDNER = "Video 01"
VIDEO01_IDS = set()  # Auftrags-Nummern von Video 01 (zum Abbrechen)
VIDEO01_POST = {"/local/lebenszeichen", "/local/state", "/files/delete", "/files/generate-upload-url"}
KARTE_DIENST = os.path.join(os.path.expanduser("~"), ".local", "bin", "ki-studio-dienst")
_karte = {"zeit": 0.0, "wert": None}


def video01_karte():
    """Zustand der Karte für Video 01 (20 s zwischengespeichert). Ohne Antwort gilt sie als belegt."""
    if time.time() - _karte["zeit"] < 20 and _karte["wert"]:
        return _karte["wert"]
    try:
        r = subprocess.run([KARTE_DIENST, "karte"], capture_output=True, text=True, timeout=15)
        wert = json.loads(r.stdout.strip().splitlines()[-1])["karte"]
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
        wert = {"frei": False, "grund": None, "text": "Zustand der Karte unbekannt – Aufträge warten."}
    _karte.update(zeit=time.time(), wert=wert)
    return wert


def video01_eigen(state):
    """Die Ergebnis-Adressen und Lauf-ids, die Video 01 gehören."""
    runs = [r for r in state["runs"] if isinstance(r, dict) and r.get("besitzer") == VIDEO01]
    return {r["id"] for r in runs}, {u for r in runs for u in r.get("urls") or []}


def delete_files(body, rolle=None):
    """Erzeugte Dateien eines gelöschten Projekts in den Papierkorb – nur innerhalb von ComfyUI/output.
    Video 01 nur seine eigenen."""
    prefix = f"http://{HOST}:{PORT}/files/"
    deleted = 0
    eigene = video01_eigen(load_state())[1] if rolle == VIDEO01 else None
    for url in body.get("urls") or []:
        if not isinstance(url, str) or not url.startswith(prefix):
            continue
        if eigene is not None and url not in eigene:
            continue
        full = os.path.realpath(os.path.join(OUTPUT_DIR, unquote(urlparse(url).path)[len("/files/"):]))
        if full.startswith(OUTPUT_DIR + os.sep) and os.path.isfile(full) and to_trash(full):
            deleted += 1
            code_jobs.pop(os.path.splitext(os.path.basename(full))[0], None)
    print(f"[bruecke] {deleted} Datei(en) in den Papierkorb verschoben", flush=True)
    return deleted


# --- Projekte und Verlauf zentral, Ergebnis-Ordner ---------------------------------------

KIND_DIRS = {"image": "KI-Bilder", "video": "KI-Videos", "code": "KI-Code", "3d": "KI-3D",
             "fashion": "Workflows", "vocals": "KI-Vocals", "musik": "KI-Musik"}
SYNC_KINDS = ("image", "video", "code", "3d")  # Bereiche, deren Verlauf sync_results unter Ergebnisse spiegelt
MATERIAL_DIR = os.path.join(RESULTS_DIR, "KI-Arbeitsmaterial")
MANIFEST = os.path.join(RESULTS_DIR, ".von-der-bruecke-verwaltet.json")
API_DIR = os.path.join(RESULTS_DIR, "KI-API")  # Ergebnisse von Cloud-Diensten mit eigenem API-Schlüssel (Vivix …)
state_lock = threading.Lock()


def load_state():
    try:
        with open(DATA_FILE, encoding="utf-8") as fh:
            state = json.load(fh)
    except (FileNotFoundError, ValueError):
        state = {}
    for key in ("projects", "runs", "deletedProjects", "deletedRuns"):
        state.setdefault(key, [])
    return state


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def ffprobe_dauer(path):
    """Länge einer Ton-/Videodatei in Sekunden als Text (leer, wenn ffprobe sie nicht lesen kann)."""
    return subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                          capture_output=True, text=True).stdout.strip()


# Fashion-Werkstatt: die Abläufe (Seitenleiste, Bausteine, Verbindungen, Einstellungen) liegen hier im KI-Studio,
# nicht im Browser – so sieht jeder Browser und jedes Fenster dieselben. Das Studio schickt den ganzen Stand.
ABLAEUFE_FILE = os.path.join(STUDIO_DIR, "werkstatt-ablaeufe.json")
ABLAEUFE_MAX = 20 * 1024 * 1024
ablaeufe_lock = threading.Lock()
# Lebenszeichen der Studio-Fenster, die gerade einen Ablauf rechnen (Fenster → Zeit): ein anderes Fenster nimmt deren
# laufende Aufträge nicht auf, auch wenn das rechnende lange nichts speichert (Blender-Render) – sonst rechnete es doppelt
werkstatt_laeufer = {}
LAEUFER_S = 45


def laeufer_melden(body):
    fenster = str((body or {}).get("fenster") or "")[:20]
    with ablaeufe_lock:
        jetzt = time.time()
        for f in [f for f, t in werkstatt_laeufer.items() if jetzt - t > LAEUFER_S]:
            del werkstatt_laeufer[f]
        if fenster:
            if (body or {}).get("fertig"):
                werkstatt_laeufer.pop(fenster, None)
            else:
                werkstatt_laeufer[fenster] = jetzt
    return {"ok": True}


def load_ablaeufe():
    try:
        with open(ABLAEUFE_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return {"daten": None}
    except (OSError, ValueError) as err:
        raise ValueError(f"Die Datei der Werkstatt-Abläufe ist nicht lesbar: {err}")
    jetzt = time.time()
    laeufer = [f for f, t in list(werkstatt_laeufer.items()) if jetzt - t <= LAEUFER_S]
    return {"daten": data.get("daten"), "geaendert": data.get("geaendert"), "fenster": data.get("fenster"),
            "laeufer": laeufer}


def _ohne_fluechtiges(wert):
    """Ein Ablauf ohne das, was schon das Laden in einem Fenster ändert (Fortschrittstext, offene Frage) – so
    vergleicht die Brücke wie das Fenster (studio/lib/studio/werkstatt-speicher.ts)."""
    if isinstance(wert, dict):
        return {k: _ohne_fluechtiges(v) for k, v in wert.items() if k not in ("progress", "question")}
    if isinstance(wert, list):
        return [_ohne_fluechtiges(v) for v in wert]
    return wert


def _ids(werte):
    return {str(x) for x in (werte or []) if isinstance(x, str)}


def save_ablaeufe(body, length):
    """body = {daten: {state, version}, fenster, basis, entfernt, geaendert_ablaeufe, geaendert_eintraege} – der
    ganze Stand eines Fensters. Mehrere Fenster (Chats, Browser) arbeiten gleichzeitig: übernommen werden nur die
    Abläufe und Einträge, die dieses Fenster selbst geändert hat (oder die neu sind); von allen anderen bleibt der
    Stand in der Datei – ein Fenster, das zurückliegt, schreibt so nie neuere Ergebnisse eines anderen weg. Was es
    gelöscht hat (entfernt), geht. Antwort: neuer / neuer_eintraege = was die Brücke in neuerem Stand behielt.
    Vor dem Überschreiben bleibt der vorige Stand als .vorher liegen (höchstens alle zehn Minuten erneuert)."""
    daten = body.get("daten")
    if length > ABLAEUFE_MAX:
        raise ValueError("Die Werkstatt-Abläufe sind zu groß zum Speichern.")
    if not isinstance(daten, dict) or not isinstance(daten.get("state"), dict) or \
            not isinstance(daten["state"].get("flows"), dict):
        raise ValueError("Ungültige Werkstatt-Abläufe")
    with ablaeufe_lock:
        try:
            with open(ABLAEUFE_FILE, encoding="utf-8") as fh:
                jetzt = json.load(fh)
        except (OSError, ValueError):
            jetzt = None
        entfernt = _ids(body.get("entfernt"))
        zeiten = dict((jetzt or {}).get("zeiten") or {}) if isinstance((jetzt or {}).get("zeiten"), dict) else {}
        neuer, neuer_e = [], []
        geaendert = time.time()
        alt = (jetzt["daten"].get("state") or {}) if jetzt and isinstance(jetzt.get("daten"), dict) else None
        neu = daten["state"]
        if alt is not None and "geaendert_ablaeufe" in body:
            # je Ablauf: dieses Fenster hat ihn geändert (oder er ist neu) → seiner, sonst der in der Datei
            selbst = _ids(body.get("geaendert_ablaeufe"))
            alt_flows, neu_flows = alt.get("flows") or {}, neu.get("flows") or {}
            flows = {}
            for fid in list(neu_flows) + [f for f in alt_flows if f not in neu_flows]:
                if fid in entfernt:
                    continue
                if fid in neu_flows and (fid in selbst or fid not in alt_flows):
                    flows[fid] = neu_flows[fid]
                    zeiten[fid] = geaendert
                elif fid in alt_flows:
                    flows[fid] = alt_flows[fid]
                    if fid in neu_flows and _ohne_fluechtiges(neu_flows[fid]) != _ohne_fluechtiges(alt_flows[fid]):
                        neuer.append(fid)
            neu["flows"] = flows
            # je Eintrag (Titel, Symbol …) genauso; die Reihenfolge ist die dieses Fensters
            selbst_e = _ids(body.get("geaendert_eintraege"))
            alt_e = {e.get("id"): e for e in alt.get("entries") or [] if isinstance(e, dict)}
            eintraege = []
            for e in neu.get("entries") or []:
                if not isinstance(e, dict):
                    continue
                if e.get("id") in selbst_e or e.get("id") not in alt_e:
                    eintraege.append(e)
                else:
                    eintraege.append(alt_e[e["id"]])
                    if _ohne_fluechtiges(alt_e[e["id"]]) != _ohne_fluechtiges(e):
                        neuer_e.append(e["id"])
            bekannt = {e.get("id") for e in eintraege}
            eintraege += [e for i, e in alt_e.items() if i not in bekannt and i not in entfernt]
            neu["entries"] = eintraege
        elif alt is not None and jetzt.get("geaendert") != body.get("basis"):
            # ein älteres Studio-Fenster (ohne Angaben je Ablauf): wenigstens keine fremden Einträge verlieren
            eintraege = list(neu.get("entries") or [])
            bekannt = {e.get("id") for e in eintraege if isinstance(e, dict)}
            for e in alt.get("entries") or []:
                if isinstance(e, dict) and e.get("id") not in bekannt and e.get("id") not in entfernt:
                    eintraege.append(e)
                    if e["id"] in (alt.get("flows") or {}):
                        neu.setdefault("flows", {})[e["id"]] = alt["flows"][e["id"]]
            neu["entries"] = eintraege
        vorher = ABLAEUFE_FILE + ".vorher"
        if os.path.isfile(ABLAEUFE_FILE) and (not os.path.isfile(vorher) or
                                              time.time() - os.path.getmtime(vorher) > 600):
            shutil.copy2(ABLAEUFE_FILE, vorher)
        # welches Studio-Fenster zuletzt schrieb: ein anderes setzt dessen laufende Aufträge nicht fort
        fenster = str(body.get("fenster") or "")[:20]
        zeiten = {k: v for k, v in zeiten.items() if k in neu.get("flows", {})}
        write_json(ABLAEUFE_FILE, {"daten": daten, "geaendert": geaendert, "fenster": fenster, "zeiten": zeiten})
    vorlagen_aufraeumen()
    return {"ok": True, "geaendert": geaendert, "neuer": neuer, "neuer_eintraege": neuer_e}


# In der Galerie gelöscht, aber noch Vorlage in einem Ablauf (Hendrik 28.11.2026): die Datei bleibt, bis
# auch kein Ablauf sie mehr nutzt – dann erst in den Papierkorb.
VORLAGEN_BEHALTEN_FILE = os.path.join(STUDIO_DIR, "vorlagen-behalten.json")
vorlagen_lock = threading.Lock()


def vorlagen_urls():
    """Alle Ergebnis-Adressen, die ein Ablauf (Bausteine, Vorlagen, Startbilder …) noch nennt."""
    try:
        with open(ABLAEUFE_FILE, encoding="utf-8") as fh:
            text = fh.read()
    except OSError:
        return set()
    return set(re.findall(rf'http://{re.escape(HOST)}:{PORT}/files/[^"\\\s]+', text))


def _behaltene():
    try:
        with open(VORLAGEN_BEHALTEN_FILE, encoding="utf-8") as fh:
            liste = json.load(fh)
        return [u for u in liste if isinstance(u, str)] if isinstance(liste, list) else []
    except (OSError, ValueError):
        return []


def vorlage_behalten(url):
    with vorlagen_lock:
        liste = _behaltene()
        if url not in liste:
            write_json(VORLAGEN_BEHALTEN_FILE, liste + [url])
    print(f"[bruecke] aus der Galerie, bleibt als Vorlage: {os.path.basename(url)}", flush=True)


def vorlagen_aufraeumen():
    """Nach jedem Speichern der Abläufe: was nur noch als Vorlage blieb und keiner mehr nutzt, in den Papierkorb."""
    if not _behaltene():
        return
    # erst den Studio-Stand lesen, dann sperren – change_state hält state_lock und ruft vorlage_behalten
    with state_lock:
        genutzt = {u for r in load_state()["runs"] if isinstance(r, dict) for u in r.get("urls") or []}
    genutzt |= vorlagen_urls()
    with vorlagen_lock:
        liste = _behaltene()
        bleibt = [u for u in liste if u in genutzt]
        for url in liste:
            if url not in genutzt and (path := url_to_path(url)):
                to_trash(path)
        if bleibt != liste:
            write_json(VORLAGEN_BEHALTEN_FILE, bleibt)


def merge_by_id(current, incoming, deleted):
    """Einträge per id aktualisieren; gelöschte ids kommen nie wieder (auch nicht aus einem anderen Browser)."""
    by_id = {item["id"]: item for item in current}
    for item in incoming:
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"] not in deleted:
            by_id[item["id"]] = item
    return [item for item in by_id.values() if item["id"] not in deleted]


def trash_all(published, extra):
    """Löschen aus dem Studio: die Dateien unter Ergebnisse (published) in den Papierkorb; von den übrigen
    (extra) nur die abhängen, die bloß ein zweiter Name einer davon sind – alles andere kommt ebenfalls in den
    Papierkorb. Endgültig weg ist es erst, wenn der Papierkorb geleert wird."""
    names = {(st.st_dev, st.st_ino) for st in (os.stat(path) for path in published if os.path.exists(path))}
    for path in published:
        if os.path.exists(path):
            to_trash(path)
    for path in extra:
        if not os.path.exists(path):
            continue
        st = os.stat(path)
        if (st.st_dev, st.st_ino) in names or path.endswith(".json"):
            os.remove(path)  # zweiter Name derselben Datei bzw. nur die Notiz dazu
        else:
            to_trash(path)


def to_trash(path):
    """Datei in den Papierkorb (wiederherstellbar) statt endgültig löschen. Klappt das nicht, bleibt sie liegen."""
    done = subprocess.run(["gio", "trash", path], capture_output=True).returncode == 0
    print(f"[bruecke] {'in den Papierkorb' if done else 'NICHT verschoben'}: {os.path.basename(path)}", flush=True)
    return done


def change_state(body, rolle=None):
    with state_lock:
        state = load_state()
        alt_besitzer = {r["id"]: r["besitzer"] for r in state["runs"] if isinstance(r, dict) and r.get("besitzer")}
        if rolle == VIDEO01:
            # Video 01: nur eigene Läufe löschen oder ändern, neue gehören ihm; Projekte bleiben Hendriks
            eigen_ids = video01_eigen(state)[0]
            bekannt = {r["id"] for r in state["runs"] if isinstance(r, dict)}
            body = {
                "deleteRuns": [i for i in body.get("deleteRuns") or [] if i in eigen_ids],
                "upsertRuns": [dict(r, besitzer=VIDEO01) for r in body.get("upsertRuns") or []
                               if isinstance(r, dict) and (r.get("id") in eigen_ids or r.get("id") not in bekannt)],
            }
        # Im Studio gelöschte Ergebnisse: ihre Dateien wandern danach in den Papierkorb (siehe unten)
        doomed = set(body.get("deleteRuns") or [])
        doomed_urls = [u for r in state["runs"] if isinstance(r, dict) and r.get("id") in doomed
                       for u in r.get("urls") or []]
        state["deletedRuns"] = list(dict.fromkeys(state["deletedRuns"] + list(body.get("deleteRuns") or [])))[-5000:]
        state["deletedProjects"] = list(dict.fromkeys(state["deletedProjects"] + list(body.get("deleteProjects") or [])))[-1000:]
        runs = [{k: v for k, v in run.items() if k != "savedAs"} if isinstance(run, dict) else run
                for run in body.get("upsertRuns") or []]
        # Fertige Ergebnisse gehören der Brücke: Adresse und Modellname bleiben, wie sie hier stehen –
        # sonst schreibt ein länger offener Studio-Tab seine alte Kopie zurück (umbenannte Dateien,
        # nachgetragene Modellnamen).
        # Auch der Stand bleibt „fertig“: ein Tab, der den Lauf noch als „läuft“ kennt, setzt ihn sonst zurück
        # (die Datei fiele aus Ergebnisse/, und nach einem ComfyUI-Neustart würde er dauerhaft „failed“).
        known = {r["id"]: r for r in state["runs"] if isinstance(r, dict) and r.get("status") == "completed"}
        runs = [{**{k: v for k, v in run.items() if k != "error"}, "status": "completed",
                 "urls": known[run["id"]].get("urls", run.get("urls")),
                 "modelLabel": known[run["id"]].get("modelLabel", run.get("modelLabel")),
                 **({"titel": known[run["id"]]["titel"]} if known[run["id"]].get("titel") else {})}
                if isinstance(run, dict) and run.get("id") in known else run for run in runs]
        # gerade fertig geworden: bekommt im Hintergrund seinen Namen (ältere Ergebnisse bleiben, wie sie heißen)
        fresh = [run["id"] for run in runs if isinstance(run, dict) and run.get("status") == "completed"
                 and run.get("id") not in known and not run.get("titel")
                 and run.get("surface") in ("image", "video", "code")]
        state["runs"] = merge_by_id(state["runs"], runs, set(state["deletedRuns"]))
        for run in state["runs"]:  # wem ein Lauf gehört, bleibt – auch wenn ein anderes Fenster ihn zurückschreibt
            if isinstance(run, dict) and run.get("id") in alt_besitzer:
                run["besitzer"] = alt_besitzer[run["id"]]
        if lizenz_fahne:  # rote Fahne im Verlauf: Ergebnisse eingeschränkter Modelle tragen ihre Kennungen
            for run in state["runs"]:
                if isinstance(run, dict):
                    kennungen = fahne_fuer_lauf(run)
                    if kennungen:
                        run["lizenz"] = kennungen
                    else:
                        run.pop("lizenz", None)
        state["runs"].sort(key=lambda r: r.get("createdAt") or 0, reverse=True)
        state["projects"] = merge_by_id(state["projects"], body.get("upsertProjects") or [], set(state["deletedProjects"]))
        write_json(DATA_FILE, state)
        sync_results(state)  # nimmt die Verweise unter Ergebnisse/ weg …
        for run_id in fresh:
            naming_queue.put(("run", run_id))
        still_used = {u for r in state["runs"] if isinstance(r, dict) for u in r.get("urls") or []}
        vorlagen = vorlagen_urls()
        for url in doomed_urls:  # … und die Originaldatei kommt in den Papierkorb
            path = url_to_path(url)
            if path and url not in still_used:
                if url in vorlagen:  # noch Vorlage in einem Ablauf: nur aus der Galerie, die Datei bleibt
                    vorlage_behalten(url)
                else:
                    to_trash(path)
        for pid in body.get("deleteProjects") or []:  # ein Text-zu-3D-Projekt nimmt seine Szene mit
            szene_loeschen(pid)
        return with_locations(state)


# --- Speichereinstellungen: wie neue Ergebnisse heißen ----------------------------------------------------
# „KI darf meine Generationen benennen“: Gemma 4 gibt jedem neuen Ergebnis einen kurzen, treffenden Namen und
# hängt einen kurzen Code an („Mann im hellen Sakko 7K3“). Gemma läuft dafür nur auf dem Prozessor
# (num_gpu 0, etwa 20 s) – die Grafikkarte bleibt für ComfyUI frei. Aus (oder Gemma nicht erreichbar):
# schlicht „Bild 12“, „Video 4“, „Webseite 3“, „Sprache 7“.
SETTINGS_FILE = os.path.join(STUDIO_DIR, "einstellungen.json")
settings_lock = threading.Lock()
naming_queue = queue.Queue()
NAME_CODE_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # ohne 0/O, 1/I – gut lesbar
NAME_WORDS = {"image": "Bild", "video": "Video", "vocals": "Sprache"}
NAME_AREAS = ("image", "video", "code", "3d", "vocals")
CODE_WORDS = {"Website": "Webseite", "Spiel": "Spiel", "Code": "Code"}
NAME_SYSTEM = (
    "Du gibst Bildern, Videos, Webseiten, Spielen und Sprachaufnahmen kurze, treffende und coole deutsche "
    "Dateinamen: 2 bis 4 Wörter, Groß- und Kleinschreibung wie im Deutschen, keine Satzzeichen, keine "
    "Anführungszeichen, kein Datum, keine Dateiendung. Antworte nur mit JSON.")


def load_settings():
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    data.setdefault("ki_namen", True)
    data.setdefault("zaehler", {})
    # wo die Benennung gilt; ein ausgeschalteter Bereich benennt wie früher (Datum und Prompt)
    data["bereiche"] = {**{key: True for key in NAME_AREAS}, **(data.get("bereiche") or {})}
    return data


def area_named(area):
    return bool(load_settings()["bereiche"].get(area, True))


# Speicherorte: wohin die Ergebnisse jedes Bereichs kommen – frei wählbar in den Speichereinstellungen.
# Ohne Angabe Ergebnisse/KI-Bilder usw. Beim Wechsel zieht sync_results die von der Brücke angelegten Dateien um
# (Bilder, Videos, Code, 3D aus dem Verlauf); 3D, Fashion-Werkstatt, Vocals und Musik schreiben ihre Dateien
# selbst – die werden samt Unterordnern verschoben (siehe move_results).
PLACE_KINDS = {"image": "Bilder", "video": "Videos", "code": "Code", "3d": "3D", "fashion": "Workflows",
               "vocals": "Vocals", "musik": "Musik"}
MOVE_KINDS = ("3d", "fashion", "vocals", "musik")
SYSTEM_DIRS = ("/usr", "/etc", "/bin", "/sbin", "/lib", "/lib64", "/boot", "/proc", "/sys", "/dev", "/var", "/opt",
               "/root", "/srv", "/tmp")
places = {}  # art → eigener Ordner (aus einstellungen.json, beim Start und bei jeder Änderung gelesen)


def kind_folder(kind):
    """Der Hauptordner eines Bereichs unter Ergebnisse – der eigene Speicherort oder der Standard."""
    return places.get(kind) or os.path.join(RESULTS_DIR, KIND_DIRS[kind])


def read_places():
    raw = load_settings().get("speicherorte") or {}
    places.clear()
    places.update({kind: path for kind, path in raw.items()
                   if kind in PLACE_KINDS and isinstance(path, str) and os.path.isabs(path)})


def check_place(kind, path):
    """Ein neuer Speicherort: absolut, kein Systemordner, nicht in ComfyUI/dem Studio, nicht in einem anderen
    Bereich, beschreibbar. Gibt den sauberen Pfad zurück (Ordner wird angelegt)."""
    path = os.path.normpath(os.path.expanduser(str(path).strip()))
    if not os.path.isabs(path):
        raise ValueError("Bitte einen vollständigen Pfad angeben, z. B. ~/Bilder/KI.")
    real = os.path.realpath(path)
    home = os.path.realpath(os.path.expanduser("~"))
    if real in ("/", home) or real.startswith(tuple(d + os.sep for d in SYSTEM_DIRS)) or real in SYSTEM_DIRS:
        raise ValueError("Dieser Ordner ist dafür nicht geeignet – bitte einen Ordner in deinem Home-Verzeichnis "
                         "oder auf einem angeschlossenen Laufwerk wählen.")
    for inner in (COMFY_DIR, os.path.join(STUDIO_DIR, "studio"), os.path.join(STUDIO_DIR, "ComfyUI")):
        inner = os.path.realpath(inner)
        if real == inner or real.startswith(inner + os.sep):
            raise ValueError("In den Programmordnern des Studios kann nichts abgelegt werden.")
    for other in PLACE_KINDS:
        if other == kind:
            continue
        theirs = os.path.realpath(kind_folder(other))
        if real == theirs or real.startswith(theirs + os.sep) or theirs.startswith(real + os.sep):
            raise ValueError(f"Dieser Ordner gehört schon zu {PLACE_KINDS[other]} – bitte einen eigenen wählen.")
    if kind in MOVE_KINDS:
        # die Dateien ziehen um: der neue Ort darf nicht im bisherigen liegen (und umgekehrt)
        mine = os.path.realpath(kind_folder(kind))
        if real != mine and (real.startswith(mine + os.sep) or mine.startswith(real + os.sep)):
            raise ValueError("Der neue Ordner darf nicht im bisherigen liegen (oder ihn enthalten) – bitte einen "
                             "eigenen wählen.")
    if os.path.exists(path) and not os.path.isdir(path):
        raise ValueError("Unter diesem Namen gibt es schon eine Datei.")
    try:
        os.makedirs(path, exist_ok=True)
        probe = os.path.join(path, ".ki-studio-schreibtest")
        with open(probe, "w") as fh:
            fh.write("")
        os.remove(probe)
    except OSError as error:
        raise ValueError(f"In diesen Ordner kann nicht geschrieben werden ({error.strerror}).") from error
    return path


def desktop_dir():
    """Der Schreibtisch laut xdg-user-dir (hier ~/Desktop, ~/Schreibtisch ist ein Link darauf)."""
    try:
        found = subprocess.run(["xdg-user-dir", "DESKTOP"], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        found = ""
    home = os.path.expanduser("~")
    return found if os.path.isabs(found) and os.path.realpath(found) != os.path.realpath(home) \
        else os.path.join(home, "Desktop")


def desktop_link(kind):
    return os.path.join(desktop_dir(), KIND_DIRS[kind])


def on_desktop(kind):
    """Liegt auf dem Schreibtisch eine Verknüpfung (KI-Vocals …), die auf den Ordner des Bereichs zeigt?"""
    link = desktop_link(kind)
    return os.path.islink(link) and os.path.realpath(link) == os.path.realpath(kind_folder(kind))


_ordner_groessen = {}


def folder_size_gb(folder):
    """Speichereinstellungen: wie groß ein Ergebnis-Ordner gerade ist (GB) – jede Datei einmal, auch wenn sie dort
    einen zweiten Namen hat (fest verlinkt); Verknüpfungen zählen nicht mit. Höchstens alle 30 Sekunden neu gezählt;
    nach 5 Sekunden Zählen gilt, was bis dahin zusammenkam."""
    jetzt = time.time()
    alt = _ordner_groessen.get(folder)
    if alt and jetzt - alt[0] < 30:
        return alt[1]
    gesehen, summe, ende, offen = set(), 0, jetzt + 5, [folder]
    while offen and time.time() < ende:
        try:
            with os.scandir(offen.pop()) as eintraege:
                for eintrag in eintraege:
                    try:
                        if eintrag.is_dir(follow_symlinks=False):
                            offen.append(eintrag.path)
                        elif eintrag.is_file(follow_symlinks=False):
                            st = eintrag.stat(follow_symlinks=False)
                            if (st.st_dev, st.st_ino) not in gesehen:
                                gesehen.add((st.st_dev, st.st_ino))
                                summe += st.st_size
                    except OSError:
                        continue
        except OSError:
            continue
    groesse = round(summe / 1e9, 3)
    _ordner_groessen[folder] = (jetzt, groesse)
    return groesse


def place_info(kind):
    folder = kind_folder(kind)
    try:
        free = round(shutil.disk_usage(folder if os.path.isdir(folder) else RESULTS_DIR).free / 1e9, 1)
    except OSError:
        free = None
    home = os.path.expanduser("~")
    return {"art": kind, "titel": PLACE_KINDS[kind], "pfad": folder,
            "anzeige": folder.replace(home, "~", 1) if folder.startswith(home) else folder,
            "standard": os.path.join(RESULTS_DIR, KIND_DIRS[kind]), "eigener": kind in places, "frei_gb": free,
            "groesse_gb": folder_size_gb(folder) if os.path.isdir(folder) else 0,
            "schreibtisch": on_desktop(kind),
            # Hochschul- oder Website-Ordner: Ergebnisse mit roter Fahne lässt die Ablage dort aus
            "weitergabe": lizenz_fahne.weitergabe_hinweis(folder) if lizenz_fahne else None}


def relink_desktop(kind, old, new):
    """Die Verknüpfung auf dem Schreibtisch (KI-Bilder …) zeigt auf den neuen Ort – nur, wenn sie unsere ist."""
    link = desktop_link(kind)
    if os.path.islink(link) and os.path.realpath(link) == os.path.realpath(old):
        os.remove(link)
        os.symlink(new, link)


def set_desktop(kind, on):
    """„Auf den Schreibtisch“: die Verknüpfung <Schreibtisch>/KI-Vocals … anlegen oder entfernen. Entfernt wird nur
    eine Verknüpfung, die auf den Ordner dieses Bereichs zeigt – echte Ordner und Dateien bleiben immer liegen."""
    if kind not in PLACE_KINDS:
        raise ValueError("Diesen Bereich gibt es nicht.")
    link, folder = desktop_link(kind), kind_folder(kind)
    ours = os.path.islink(link) and os.path.realpath(link) == os.path.realpath(folder)
    if on:
        if ours:
            return
        if os.path.islink(link) and not os.path.exists(link):
            os.remove(link)  # eine Verknüpfung ins Leere (Ordner gibt es nicht mehr): ersetzen
        elif os.path.lexists(link):
            raise ValueError(f"Auf dem Schreibtisch gibt es schon „{KIND_DIRS[kind]}“ (zeigt woandershin oder ist "
                             "ein eigener Ordner) – bitte erst dort umbenennen oder entfernen.")
        if not os.path.isdir(os.path.dirname(link)):
            raise ValueError("Den Schreibtisch-Ordner gibt es nicht.")
        os.makedirs(folder, exist_ok=True)
        os.symlink(folder, link)
        set_folder_icon(folder, kind)
    elif ours:
        os.remove(link)
    elif os.path.lexists(link) and not (os.path.islink(link) and not os.path.exists(link)):
        raise ValueError(f"„{KIND_DIRS[kind]}“ auf dem Schreibtisch zeigt nicht auf diesen Ordner – das Studio lässt "
                         "es liegen.")


def move_tree(old, new, left):
    """Alles aus old nach new verschieben, Unterordner zusammenführen. Nie überschreiben: was es am Ziel schon
    gibt, bleibt am alten Ort liegen (in left gesammelt). Leer gewordene Unterordner von old verschwinden.
    Gibt die Zahl der verschobenen Einträge zurück."""
    moved = 0
    os.makedirs(new, exist_ok=True)
    for item in sorted(os.scandir(old), key=lambda e: e.name):
        target = os.path.join(new, item.name)
        if os.path.lexists(target):
            if item.is_dir(follow_symlinks=False) and os.path.isdir(target) and not os.path.islink(target):
                moved += move_tree(item.path, target, left)
                if not any(os.scandir(item.path)):
                    os.rmdir(item.path)
            else:
                left.append(item.path)
            continue
        try:
            os.rename(item.path, target)
        except OSError:
            shutil.move(item.path, target)  # anderes Laufwerk: kopieren, dann am alten Ort entfernen
        moved += 1
    return moved


def record_files(kind):
    """Die Beschreibungen (.json) eines Bereichs, die den Ort ihrer Dateien unter Ergebnisse festhalten."""
    dirs = {"3d": [THREED_OUT], "fashion": [PROJECT_DIR], "vocals": [VOCALS_OUT, TEXT_OUT], "musik": [MUSIK_OUT]}
    files = [os.path.join(d, name) for d in dirs.get(kind, []) if os.path.isdir(d)
             for name in os.listdir(d) if name.endswith(".json")]
    if kind == "3d" and os.path.isdir(SZENEN_DIR):  # Blender-Projekte: szenen/<id>/projekt.json
        files += [os.path.join(SZENEN_DIR, pid, "projekt.json") for pid in os.listdir(SZENEN_DIR)
                  if os.path.isfile(os.path.join(SZENEN_DIR, pid, "projekt.json"))]
    return files


def relocate_records(kind, old, new):
    """Nach dem Umzug: gespeicherte Pfade (ablage …) vom alten auf den neuen Ort umschreiben – nur dort, wo die Datei
    wirklich umgezogen ist (liegen gebliebene behalten ihren alten Pfad)."""
    def fix(value):
        if isinstance(value, dict):
            return {key: fix(v) for key, v in value.items()}
        if isinstance(value, list):
            return [fix(v) for v in value]
        if isinstance(value, str) and (value == old or value.startswith(old + os.sep)):
            moved = new + value[len(old):]
            if not os.path.lexists(value) and os.path.lexists(moved):
                return moved
        return value

    changed = 0
    for path in record_files(kind):
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            continue
        fixed = fix(data)
        if fixed != data:
            write_json(path, fixed)
            changed += 1
    return changed


def move_results(kind, old, new):
    """Die Dateien eines Bereichs vom alten an den neuen Ort. Der alte Ordner verschwindet nur, wenn er der
    Standardordner unter Ergebnisse war und jetzt wirklich leer ist."""
    left = []
    moved = move_tree(old, new, left) if os.path.isdir(old) else 0
    relocate_records(kind, old, new)
    standard = os.path.join(RESULTS_DIR, KIND_DIRS[kind])
    if os.path.realpath(old) == os.path.realpath(standard) and os.path.isdir(old) and not os.path.islink(old) \
            and not any(os.scandir(old)):
        os.rmdir(old)
    home = os.path.expanduser("~")
    print(f"[bruecke] Speicherort {PLACE_KINDS[kind]}: {moved} Einträge verschoben, {len(left)} liegen geblieben",
          flush=True)
    return {"art": kind, "verschoben": moved, "liegen_geblieben": [p.replace(home, "~", 1) for p in left]}


def change_place(kind, path):
    if kind not in PLACE_KINDS:
        raise ValueError("Diesen Bereich gibt es nicht.")
    with settings_lock:
        old = kind_folder(kind)
        data = load_settings()
        chosen = data.setdefault("speicherorte", {})
        if path in (None, ""):
            chosen.pop(kind, None)  # zurück zum Standard unter Ergebnisse
            os.makedirs(os.path.join(RESULTS_DIR, KIND_DIRS[kind]), exist_ok=True)
        else:
            new = check_place(kind, path)
            if os.path.realpath(new) == os.path.realpath(os.path.join(RESULTS_DIR, KIND_DIRS[kind])):
                chosen.pop(kind, None)
            else:
                chosen[kind] = new
        write_json(SETTINGS_FILE, data)
        read_places()
    new = kind_folder(kind)
    moved = None
    if os.path.realpath(new) != os.path.realpath(old):
        with state_lock:
            sync_results(load_state())  # legt alles am neuen Ort an und nimmt die alten Verweise weg
        if kind in MOVE_KINDS:
            moved = move_results(kind, old, new)  # danach: was der Bereich selbst abgelegt hat
        relink_desktop(kind, old, new)
        set_folder_icon(new, kind)
    return {**settings_info(), **({"umzug": moved} if moved else {})}


def set_folder_icon(path, kind):
    """Das farbige Ordner-Symbol des Bereichs (ordner-symbole.py setzt es auf alle Ergebnis-Ordner, die eigenen
    Speicherorte und die Schreibtisch-Verknüpfungen) – im Hintergrund, Nemo zeigt es sofort."""
    script = os.path.join(STUDIO_DIR, "ordner-symbole.py")
    if os.path.isfile(script):
        subprocess.Popen(["python3", "-I", script], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def choose_folder(kind):
    """„Ordner wählen …“: der Ordner-Dialog von Linux (zenity) auf dem Bildschirm dieses PCs."""
    if kind not in PLACE_KINDS:
        raise ValueError("Diesen Bereich gibt es nicht.")
    start = kind_folder(kind)
    done = subprocess.run(["zenity", "--file-selection", "--directory",
                           f"--title=Speicherort für {PLACE_KINDS[kind]} wählen",
                           f"--filename={start}/"], capture_output=True, text=True, timeout=600)
    if done.returncode != 0 or not done.stdout.strip():
        return {"abgebrochen": True}
    return {"pfad": done.stdout.strip()}


RAM_EMPFOHLEN, RAM_OBERGRENZE = 70, 85   # Prozent des Arbeitsspeichers (wie Photoshop: 70 % üblich)


def ram_total_gb():
    try:
        with open("/proc/meminfo") as fh:
            return int(next(l for l in fh if l.startswith("MemTotal")).split()[1]) / 1024 ** 2
    except (OSError, StopIteration, ValueError):
        return 0.0


def ram_info(data=None):
    data = data or load_settings()
    return {"gesamt_gb": round(ram_total_gb(), 1), "prozent": int(data.get("ram_prozent", 80)),
            "empfohlen": RAM_EMPFOHLEN, "obergrenze": RAM_OBERGRENZE}


def apply_ram_limit(percent):
    """Grenze sofort auf das laufende ComfyUI anwenden (sein systemd-Scope, siehe comfyui-tray.py): hart bei
    percent, gebremst 10 Punkte darunter. Ohne eigenen Scope (alter Start) greift sie beim nächsten Start."""
    total_kb = int(ram_total_gb() * 1024 ** 2)
    try:
        out = subprocess.run(["ss", "-ltnpH", "sport = :8188"], capture_output=True, text=True, timeout=5).stdout
        pid = re.search(r"pid=(\d+)", out).group(1)
        with open(f"/proc/{pid}/cgroup") as fh:
            unit = fh.read().strip().rsplit("/", 1)[-1]
    except (OSError, AttributeError, subprocess.SubprocessError):
        return
    if not unit.startswith("comfyui-") or not unit.endswith(".scope"):
        return
    high = max(percent - 10, 5)
    subprocess.run(["systemctl", "--user", "set-property", "--runtime", unit,
                    f"MemoryHigh={total_kb * high // 100}K", f"MemoryMax={total_kb * percent // 100}K"],
                   capture_output=True, timeout=15)


# Eigene Symbole (Speichereinstellungen): je Bereich ein Zeichen aus der Auswahl des Studios und je Modell ein Bild –
# ein Marken-Logo aus studio/public/model-icons oder ein eigenes (das Studio macht daraus ein 96-px-PNG). In einer
# eigenen Datei, nicht im Repo (.gitignore lässt nur Freigegebenes durch).
SYMBOLS_FILE = os.path.join(STUDIO_DIR, "studio-symbole.json")
SYMBOL_NAME = re.compile(r"[a-z0-9-]{1,40}")
MODEL_ID = re.compile(r"[A-Za-z0-9._:/+-]{1,100}")
MODEL_PICTURE_MAX = 300_000  # Zeichen der data-URL; ein 96-px-PNG braucht etwa 10–40 KB


def load_symbols():
    try:
        with open(SYMBOLS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    areas = data.get("bereiche") if isinstance(data.get("bereiche"), dict) else {}
    models = data.get("modelle") if isinstance(data.get("modelle"), dict) else {}
    return {"bereiche": {k: v for k, v in areas.items() if k in PLACE_KINDS and isinstance(v, str)},
            "modelle": {k: v for k, v in models.items() if isinstance(k, str) and isinstance(v, str)}}


def png_data_url(value):
    """Ein eigenes Modellbild: nur ein echtes PNG als data-URL, höchstens MODEL_PICTURE_MAX Zeichen."""
    head = "data:image/png;base64,"
    if not value.startswith(head) or len(value) > MODEL_PICTURE_MAX:
        return False
    try:
        raw = base64.b64decode(value[len(head):], validate=True)
    except ValueError:
        return False
    return raw.startswith(b"\x89PNG\r\n\x1a\n")


def change_symbols(body):
    """{symbol: {art, name|None}} – das Zeichen eines Bereichs (None: wieder das übliche);
    {modellbild: {id, bild|None}} – das Bild eines Modells: Name eines Marken-Logos oder ein PNG als data-URL."""
    with settings_lock:
        data = load_symbols()
        symbol = body.get("symbol")
        if isinstance(symbol, dict):
            kind, name = symbol.get("art"), symbol.get("name")
            if kind not in PLACE_KINDS:
                raise ValueError("Diesen Bereich gibt es nicht.")
            if name is None:
                data["bereiche"].pop(kind, None)
            elif isinstance(name, str) and SYMBOL_NAME.fullmatch(name):
                data["bereiche"][kind] = name
            else:
                raise ValueError("Dieses Symbol gibt es nicht.")
        picture = body.get("modellbild")
        if isinstance(picture, dict):
            model, value = picture.get("id"), picture.get("bild")
            if not isinstance(model, str) or not MODEL_ID.fullmatch(model):
                raise ValueError("Dieses Modell gibt es nicht.")
            if value is None:
                data["modelle"].pop(model, None)
            elif isinstance(value, str) and (SYMBOL_NAME.fullmatch(value) or png_data_url(value)):
                data["modelle"][model] = value
            else:
                raise ValueError("Das Bild passt nicht – bitte PNG, JPG, WebP oder SVG bis 2 MB.")
            if len(data["modelle"]) > 300:
                raise ValueError("Zu viele eigene Modellbilder.")
        write_json(SYMBOLS_FILE, data)


def settings_info():
    data = load_settings()
    return {"ki_namen": bool(data["ki_namen"]), "bereiche": {key: bool(data["bereiche"][key]) for key in NAME_AREAS},
            "speicherorte": [place_info(kind) for kind in PLACE_KINDS], "ram": ram_info(data),
            "symbole": load_symbols(), "stoffsim": bool(data.get("stoffsim", False))}


def change_settings(body):
    with settings_lock:
        data = load_settings()
        if isinstance(body.get("ki_namen"), bool):
            data["ki_namen"] = body["ki_namen"]
        for key, on in (body.get("bereiche") or {}).items():
            if key in NAME_AREAS and isinstance(on, bool):
                data["bereiche"][key] = on
        if isinstance(body.get("stoffsim"), bool):  # DAZ-Stoffsimulation beim feinen Render (Pilot 26.11.2026)
            data["stoffsim"] = body["stoffsim"]
        ram = body.get("ram_prozent")
        if isinstance(ram, (int, float)) and not isinstance(ram, bool):
            data["ram_prozent"] = int(min(max(ram, 10), 100))
        write_json(SETTINGS_FILE, data)
    if "ram_prozent" in body and not ON_KISTE:
        apply_ram_limit(data["ram_prozent"])
    if isinstance(body.get("symbol"), dict) or isinstance(body.get("modellbild"), dict):
        change_symbols(body)
    place = body.get("speicherort")
    if isinstance(place, dict):
        return change_place(str(place.get("art")), place.get("pfad"))
    desk = body.get("schreibtisch")
    if isinstance(desk, dict) and isinstance(desk.get("an"), bool):
        set_desktop(str(desk.get("art")), desk["an"])
    return settings_info()


# --- App-Symbol: Vorlagen (app-symbole/ im Repo) und eigene Bilder. Das gewählte zeigt das Studio unten links und
# im Browser-Tab; beim Wählen wird es auch das Desktop-Symbol „ki-studio“ (das alte wandert in die Sicherungen).
APP_ICONS_SRC = os.path.join(STUDIO_DIR, "app-symbole")
APP_ICONS_OWN = os.path.join(OUTPUT_DIR, "studio", "app-symbole")
APP_ICON_DEFAULT = "01-gesicht-play.png"
ICON_THEME = os.path.expanduser("~/.local/share/icons/hicolor")
APP_ICON_MAX = 12 * 1024 * 1024


def app_icons():
    """{Name: (Pfad, eigen)} – Vorlagen in ihrer Reihenfolge, dann eigene Bilder, neueste zuerst."""
    found = {}
    if os.path.isdir(APP_ICONS_SRC):
        for name in sorted(os.listdir(APP_ICONS_SRC)):
            if name.endswith(".png"):
                found[name] = (os.path.join(APP_ICONS_SRC, name), False)
    if os.path.isdir(APP_ICONS_OWN):
        own = [n for n in os.listdir(APP_ICONS_OWN) if n.endswith(".png")]
        for name in sorted(own, key=lambda n: -os.path.getmtime(os.path.join(APP_ICONS_OWN, n))):
            found.setdefault(name, (os.path.join(APP_ICONS_OWN, name), True))
    return found


def app_icon_current(icons=None):
    icons = icons if icons is not None else app_icons()
    chosen = load_settings().get("app_symbol") or APP_ICON_DEFAULT
    if chosen not in icons:
        chosen = APP_ICON_DEFAULT if APP_ICON_DEFAULT in icons else next(iter(icons), None)
    return chosen


def app_icon_info():
    icons = app_icons()
    return {"aktuell": app_icon_current(icons),
            "symbole": [{"name": name, "eigen": own} for name, (_path, own) in icons.items()]}


def app_icon_file(name=None):
    icons = app_icons()
    name = name if name in icons else app_icon_current(icons)
    if not name:
        raise ValueError("Es gibt noch kein App-Symbol.")
    return icons[name][0]


def apply_desktop_icon(path):
    """Das gewählte Symbol als Desktop-Symbol „ki-studio“ (256 px); ein altes SVG gleichen Namens hätte Vorrang."""
    from PIL import Image
    target = os.path.join(ICON_THEME, "256x256", "apps", "ki-studio.png")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with Image.open(path) as im:
        im.convert("RGBA").resize((256, 256), Image.LANCZOS).save(target)
    svg = os.path.join(ICON_THEME, "scalable", "apps", "ki-studio.svg")
    if os.path.exists(svg):
        backup = os.path.join(STUDIO_DIR, "sicherungen", "app-symbol")
        os.makedirs(backup, exist_ok=True)
        shutil.move(svg, os.path.join(backup, "ki-studio.svg"))
    subprocess.run(["gtk-update-icon-cache", "-f", "-q", "-t", ICON_THEME], capture_output=True, timeout=30)


def change_app_icon(body):
    """{"waehlen": Name} oder {"hochladen": base64-Bild, "name": Dateiname} (wird quadratisch zugeschnitten)."""
    if body.get("hochladen"):
        from PIL import Image, UnidentifiedImageError
        raw = base64.b64decode(str(body["hochladen"]).split(",")[-1], validate=False)
        if len(raw) > APP_ICON_MAX:
            raise ValueError("Das Bild ist zu groß (höchstens 12 MB).")
        try:
            with Image.open(io.BytesIO(raw)) as im:
                if im.width * im.height > 40_000_000:  # vor dem Entpacken: ein Riesenbild sprengte den Speicher
                    raise ValueError("Das Bild ist zu groß (höchstens 40 Megapixel).")
                im = im.convert("RGBA")
        except (UnidentifiedImageError, OSError) as err:
            raise ValueError("Das ist kein Bild, das ich lesen kann (PNG, JPG oder WebP).") from err
        side = min(im.size)
        left, top = (im.width - side) // 2, (im.height - side) // 2
        im = im.crop((left, top, left + side, top + side)).resize((512, 512), Image.LANCZOS)
        base = safe_name(os.path.splitext(str(body.get("name") or "eigenes"))[0], 40) or "eigenes"
        os.makedirs(APP_ICONS_OWN, exist_ok=True)
        name = f"eigen-{time.strftime('%Y%m%d-%H%M%S')}-{base}.png"
        im.save(os.path.join(APP_ICONS_OWN, name))
        body = {"waehlen": name}
    name = body.get("waehlen")
    if name:
        icons = app_icons()
        if name not in icons:
            raise ValueError("Dieses App-Symbol gibt es nicht.")
        with settings_lock:
            data = load_settings()
            data["app_symbol"] = name
            write_json(SETTINGS_FILE, data)
        if not ON_KISTE:
            try:
                apply_desktop_icon(icons[name][0])
            except (OSError, subprocess.SubprocessError) as err:
                print(f"[bruecke] Desktop-Symbol nicht gesetzt: {err}", flush=True)
    return app_icon_info()


def plain_name(word):
    with settings_lock:
        data = load_settings()
        number = int(data["zaehler"].get(word) or 0) + 1
        data["zaehler"][word] = number
        write_json(SETTINGS_FILE, data)
    return f"{word} {number}"


def ai_title(what, prompt, picture=None):
    """Ein kurzer Name von Gemma 4 – aus dem Prompt, ohne Prompt aus dem Bild. None, wenn es nicht klappt."""
    message = {"role": "user", "content": f"Art: {what}. " + (
        f"Inhalt: {prompt[:600]}" if prompt else "Benenne es nach dem, was zu sehen ist.")}
    if picture:
        try:
            from PIL import Image
            with Image.open(picture) as im:
                im = im.convert("RGB")
                im.thumbnail((448, 448))
                buf = io.BytesIO()
                im.save(buf, "JPEG", quality=85)
            message["images"] = [base64.b64encode(buf.getvalue()).decode()]
        except (OSError, ValueError):
            if not prompt:
                return None
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False,
            "format": {"type": "object", "required": ["titel"], "properties": {"titel": {"type": "string"}}},
            "options": {"temperature": 0.7, "num_predict": 40, "num_gpu": 0},
            "messages": [{"role": "system", "content": NAME_SYSTEM}, message]}
    req = urllib.request.Request(OLLAMA + "/api/chat", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=240) as resp:
            title = json.loads(json.loads(resp.read())["message"]["content"]).get("titel")
    except (urllib.error.URLError, ConnectionError, TimeoutError, ValueError, KeyError, AttributeError):
        return None
    title = re.sub(r"[^\w\s\-äöüÄÖÜß]", " ", str(title or ""))
    title = safe_name(" ".join(title.split()[:5]), 40)
    return title[:1].upper() + title[1:] if title else None


def result_name(what, word, prompt, picture=None):
    """Der Name eines neuen Ergebnisses: von Gemma mit kurzem Code, sonst schlicht durchgezählt."""
    if load_settings()["ki_namen"]:
        title = ai_title(what, prompt, picture)
        if title:
            return f"{title} {''.join(random.choice(NAME_CODE_LETTERS) for _ in range(3))}"
    return plain_name(word)


def name_run(run_id):
    with state_lock:
        run = next((r for r in load_state()["runs"] if isinstance(r, dict) and r.get("id") == run_id), None)
    if not run or run.get("titel") or run.get("status") != "completed":
        return
    surface = run.get("surface")
    if not area_named(surface):
        return
    prompt = str(run.get("prompt") or "").strip()
    source = url_to_path((run.get("urls") or [None])[0])
    picture, frame = None, None
    if not prompt and source and surface == "image":
        picture = source
    elif not prompt and source and surface == "video":
        # ohne Prompt (z. B. ein Video-Werkzeug): ein Bild aus der Mitte des Anfangs
        frame = os.path.join(tempfile.gettempdir(), f"name-{run_id}.jpg")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1", "-i", source, "-frames:v", "1", frame],
                       capture_output=True, timeout=60)
        picture = frame if os.path.exists(frame) else None
    if surface == "code":
        word = CODE_WORDS.get(str((run.get("settings") or {}).get("preset") or "Website"), "Code")
        what = word
    else:
        word = NAME_WORDS.get(surface, "Ergebnis")
        what = word
        if not prompt and tool_title(run.get("modelId")):
            what = f"{word} (mit „{tool_title(run.get('modelId'))}“ bearbeitet)"
    try:
        title = result_name(what, word, prompt, picture)
    finally:
        if frame and os.path.exists(frame):
            os.remove(frame)
    with state_lock:
        state = load_state()
        for r in state["runs"]:
            if isinstance(r, dict) and r.get("id") == run_id and not r.get("titel"):
                r["titel"] = title
        write_json(DATA_FILE, state)
        sync_results(state)
    print(f"[bruecke] Name: {title}", flush=True)


def name_vocals(stamp):
    sidecar = os.path.join(VOCALS_OUT, f"{stamp}.json")
    try:
        with open(sidecar, encoding="utf-8") as fh:
            entry = json.load(fh)
    except (OSError, ValueError):
        return
    if entry.get("titel") or not area_named("vocals"):
        return
    title = result_name("Sprachaufnahme", "Sprache", str(entry.get("text") or ""))
    old = entry.get("ablage") or ""
    new, n = os.path.join(kind_folder("vocals"), f"{safe_name(title, 60)}.wav"), 2
    while os.path.exists(new) and new != old:
        new, n = os.path.join(kind_folder("vocals"), f"{safe_name(title, 60)} {n}.wav"), n + 1
    if os.path.exists(old) and new != old:
        os.rename(old, new)
        entry["ablage"] = new
    entry["titel"] = title
    write_json(sidecar, entry)
    print(f"[bruecke] Name: {title}", flush=True)


def name_threed(stamp):
    """Ein 3D-Ergebnis: der Name aus dem Vorschaubild (bzw. Quellbild), alle seine Dateien umbenannt."""
    sidecar = os.path.join(THREED_OUT, f"{stamp}.json")
    try:
        with open(sidecar, encoding="utf-8") as fh:
            record = json.load(fh)
    except (OSError, ValueError):
        return
    if record.get("titel") or not area_named("3d"):
        return
    objekt = record.get("art") == "objekt"
    vorschau = os.path.join(THREED_OUT, (record.get("dateien") or {}).get("vorschau") or "-")
    quelle = url_to_path(record.get("quelle_url"))
    picture = vorschau if os.path.isfile(vorschau) else (quelle if objekt else None)
    frame = None
    if not picture and quelle:
        frame = os.path.join(tempfile.gettempdir(), f"name-{stamp}.jpg")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1", "-i", quelle, "-frames:v", "1", frame],
                       capture_output=True, timeout=60)
        picture = frame if os.path.exists(frame) else None
    try:
        title = result_name("3D-Modell" if objekt else "Bewegung einer Person für 3D",
                            "3D-Modell" if objekt else "Bewegung", str(record.get("name") or ""), picture)
    finally:
        if frame and os.path.exists(frame):
            os.remove(frame)
    suffixes = {"modell": "" if objekt else " Figur", "bewegung": " Bewegung", "video": " Vorschau",
                "uv_modell": " UV"}
    for key, old in list((record.get("ablage") or {}).items()):
        new = os.path.join(kind_folder("3d"), f"{safe_name(title, 60)}{suffixes.get(key, '')}{os.path.splitext(old)[1]}")
        if os.path.exists(old) and not os.path.exists(new):
            os.rename(old, new)
            record["ablage"][key] = new
    record["titel"] = title
    write_json(sidecar, record)
    print(f"[bruecke] Name: {title}", flush=True)


def wait_for_quiet_card(quiet=15, longest=1800):
    """Bis die Warteschlange eine Weile leer ist (höchstens eine halbe Stunde). Gemma und ein Bildmodell passen
    nicht zusammen in 16 GB: eine Fotoserie, nach jedem Bild benannt, lud sonst bei jeder Ansicht beide neu
    (Messung 17.11.2026: etwa 60 statt 20 Sekunden je Ansicht)."""
    started, calm_since = time.time(), None
    while time.time() - started < longest:
        with render_lock:
            busy = bool(render_queue or render_running.get("id"))
        if busy:
            calm_since = None
        elif calm_since is None:
            calm_since = time.time()
        elif time.time() - calm_since >= quiet:
            return
        time.sleep(1)


def naming_worker():
    """Benennt neue Ergebnisse nacheinander im Hintergrund – nie mehrere Gemma-Läufe auf einmal, und erst, wenn
    die Grafikkarte gerade nichts rechnet."""
    while True:
        kind, key = naming_queue.get()
        wait_for_quiet_card()
        try:
            {"run": name_run, "vocals": name_vocals, "3d": name_threed}[kind](key)
        except Exception as error:  # noqa: BLE001 – dann behält es eben seinen bisherigen Namen
            print(f"[bruecke] Benennen ging nicht: {error}", flush=True)


def safe_name(text, limit):
    text = re.sub(r'[\x00-\x1f/\\:*?"<>|]+', " ", str(text or ""))
    text = re.sub(r"\s+", " ", text).strip(" .")
    return text[:limit].rstrip(" .")


def url_to_path(url):
    prefix = f"http://{HOST}:{PORT}/files/"
    if not isinstance(url, str) or not url.startswith(prefix):
        return None
    full = os.path.realpath(os.path.join(OUTPUT_DIR, unquote(urlparse(url).path)[len("/files/"):]))
    return full if full.startswith(OUTPUT_DIR + os.sep) and os.path.isfile(full) else None


def newest_first(path):
    """Dateimanager Nemo: in diesem Ordner das Neueste oben."""
    for key, value in (("nemo-icon-view-sort-by", "modification_date"), ("nemo-icon-view-sort-reversed", "true"),
                       ("nemo-list-view-sort-column", "date_modified"), ("nemo-list-view-sort-reversed", "true")):
        subprocess.run(["gio", "set", path, f"metadata::{key}", value], capture_output=True)


def tool_title(model_id):
    """Studio-Modell "local-tool-freistellen" → "Hintergrund entfernen"; None für Erzeuger. Läuft das
    Werkzeug auf einem anderen KI-Modell ("local-tool-hochskalieren~realesrgan"), zählt nur das Werkzeug."""
    match = re.search(r"-tool-([^~]+)", str(model_id or ""))
    if not match:
        return None
    tool = match.group(1)
    return (TOOLS.get(tool) or VIDEO_TOOLS.get(tool) or (tool,))[0]


def result_paths(state):
    """Wo jedes fertige Ergebnis unter Ergebnisse liegt: {Pfad unter Ergebnisse: ComfyUI-Datei}.
    KI-Bilder/ zeigt alle Bilder (wie „Bild erzeugen“ im Studio), dazu je Werkzeug ein Unterordner
    (KI-Bilder/Hintergrund entfernen/ …) und KI-Bilder/Projekte/<Projekt>/ – alles harte Links auf
    dieselbe Datei. Der Ordner oben steht zuerst: dahin zeigt „Speicherort“ im Studio."""
    names = {p["id"]: safe_name(p.get("name"), 60) or "Projekt" for p in state["projects"]}
    expected = {}

    def add(folder, base, ext, source):
        path, n = os.path.join(folder, base + ext), 2
        while path in expected:
            path, n = os.path.join(folder, f"{base} {n}{ext}"), n + 1
        expected[path] = source

    for run in state["runs"]:
        if run.get("status") != "completed" or run.get("surface") not in SYNC_KINDS:
            continue
        top = kind_folder(run.get("surface"))
        if run.get("besitzer") == VIDEO01:  # Ergebnisse von Video 01: eigener Unterordner
            top = os.path.join(top, VIDEO01_ORDNER)
        title = tool_title(run.get("modelId"))
        folders = [top]
        if title:
            folders.append(os.path.join(top, safe_name(title, 60)))
        if run.get("projectId") in names:
            folders.append(os.path.join(top, "Projekte", names[run["projectId"]]))
        modell = str(run.get("modelId") or "").lower()
        if "vivix" in modell:  # mit API-Schlüssel gerechnet: auch unter KI-API, je Modell ein Ordner (Hendrik 08.12.)
            folders.append(os.path.join(API_DIR, "Avatar A1" if "a1" in modell else "Video W1.2"))
        if fahne_fuer_lauf(run):  # rote Fahne: nie in einen Hochschul- oder Website-Ordner (eigener Speicherort)
            folders = [f for f in folders if not lizenz_fahne.ist_weitergabe_ordner(f)]
        stamp = time.strftime("%Y-%m-%d %H-%M", time.localtime((run.get("createdAt") or 0) / 1000))
        urls = run.get("urls") or []
        for index, url in enumerate(urls):
            source = url_to_path(url)
            if not source:
                continue
            # neue Ergebnisse tragen ihren Namen (siehe Speichereinstellungen); ältere wie bisher
            base = safe_name(run.get("titel"), 60) or \
                f"{stamp} {safe_name(run.get('prompt'), 50) or safe_name(title, 50) or 'Ergebnis'}"
            if len(urls) > 1:
                base += f" ({index + 1})"
            ext = os.path.splitext(source)[1]
            if source.endswith(os.sep + "index.html") and os.path.isfile(
                    os.path.join(os.path.dirname(source), "projekt.zip")):
                source, ext = os.path.join(os.path.dirname(source), "projekt.zip"), ".zip"
            for folder in folders:
                add(folder, base, ext, source)
            if source.endswith("blender.html"):
                for ext3d in (".blend", ".glb"):
                    model = source[:-len("blender.html")] + "szene" + ext3d
                    if os.path.isfile(model):
                        for folder in folders:
                            add(folder.replace(top, kind_folder("3d"), 1),
                                base, ext3d, model)
    return expected


def project_zip(path):
    """Ein Code-Projekt aus getrennten Dateien liegt unter Ergebnisse als sein ZIP."""
    if path and path.endswith(os.sep + "index.html"):
        archive = os.path.join(os.path.dirname(path), "projekt.zip")
        return archive if os.path.isfile(archive) else None
    return None


def with_locations(state):
    """Zustand fürs Studio: jeder Eintrag bekommt "savedAs" – je Ergebnis-URL der Ort unter Ergebnisse."""
    where = {}
    for path, source in result_paths(state).items():
        where.setdefault(source, path)  # der erste Ort ist der Hauptordner (KI-Bilder/ …)
    home = os.path.expanduser("~")
    runs = []
    for run in state["runs"]:
        saved = [where.get(url_to_path(url) or "") or where.get(project_zip(url_to_path(url)) or "")
                 for url in run.get("urls") or []]
        kennungen = fahne_fuer_lauf(run)  # rote Fahne auch für Einträge, die seit dem 10.12. niemand gespeichert hat
        runs.append({**run, "savedAs": [p.replace(home, "~", 1) if p else "" for p in saved],
                     **({"lizenz": kennungen} if kennungen else {})})
    return {**state, "runs": runs}


def sync_results(state):
    """Ergebnisse/KI-Bilder|KI-Videos|KI-Code/ (siehe result_paths) als harte Links auf die ComfyUI-Dateien pflegen.
    Gelöscht wird nur, was die Brücke selbst angelegt hat (steht im Manifest)."""
    os.makedirs(RESULTS_DIR, exist_ok=True)
    expected = result_paths(state)
    try:
        with open(MANIFEST, encoding="utf-8") as fh:
            managed = set(json.load(fh))
    except (FileNotFoundError, ValueError):
        managed = set()
    # Nur einen zweiten Namen (das Original liegt noch in ComfyUIs Ordner) einfach entfernen. Hat die Datei nur noch
    # diesen einen Namen, hat sie jemand ersetzt (z. B. in GIMP bearbeitet und gespeichert): in den Papierkorb.
    for path in managed - set(expected):
        if os.path.isfile(path):
            if os.stat(path).st_nlink > 1:
                os.remove(path)
            else:
                to_trash(path)
    created = set()
    for path, source in expected.items():
        if os.path.exists(path):
            if path not in managed:
                continue  # eine eigene Datei des Nutzers mit gleichem Namen: nicht anfassen
            if os.path.samefile(path, source):
                created.add(path)
                continue
            if os.stat(path).st_nlink == 1:
                continue  # vom Nutzer ersetzt (bearbeitet): seine Fassung bleibt, die Brücke verwaltet sie nicht mehr
            os.remove(path)
        new_folder = not os.path.isdir(os.path.dirname(path))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if new_folder:
            newest_first(os.path.dirname(path))
        try:
            os.link(source, path)
        except OSError:
            shutil.copy2(source, path)
        created.add(path)
    for kind in SYNC_KINDS:
        top = kind_folder(kind)
        if not os.path.isdir(top):
            os.makedirs(top)
            newest_first(top)
        # leer gewordene Ordner (auch Projekte/<Name>) von unten nach oben entfernen, den obersten nie
        for root, _dirs, _files in os.walk(top, topdown=False):
            if root != top and not any(os.scandir(root)):
                os.rmdir(root)
    write_json(MANIFEST, sorted(created))


# --- Ordner KI-Modelle: alle geladenen Modelle mit Größe -----------------------------------

MODELS_DIR = os.path.join(STUDIO_DIR, "KI-Modelle")
OLLAMA_DIR = os.path.join(os.path.expanduser("~"), ".ollama", "models")
MODEL_EXTENSIONS = (".safetensors", ".gguf", ".ckpt", ".pt", ".pth", ".bin", ".sft")
# bekannte Dateien: (Kategorie, Anzeigename)
KNOWN_MODELS = {
    "sd_xl_base_1.0.safetensors": ("Bild", "SDXL Base 1.0"),
    "wan2.2_ti2v_5B_fp16.safetensors": ("Video", "Wan 2.2 TI2V 5B"),
    "wan2.2_fun_inpaint_5B_bf16.safetensors": ("Video", "Wan 2.2 Fun Inpaint 5B (Start- und Endframe)"),
    "umt5_xxl_fp8_e4m3fn_scaled.safetensors": ("Zubehör", "UMT5-XXL Text-Encoder (für Wan)"),
    "wan2.2_vae.safetensors": ("Zubehör", "Wan 2.2 VAE"),
    "qwen3-coder:30b": ("Code & Sprache", "Qwen3-Coder 30B"),
    "gpt-oss:20b": ("Code & Sprache", "gpt-oss 20B"),
    "devstral-small-2:24b": ("Code & Sprache", "Devstral Small 2 24B"),
    "qwen3.6:27b-coding": ("Code & Sprache", "Qwen3.6 27B Coding"),
    "gemma4:26b-a4b": ("Code & Sprache", "Gemma 4 26B"),
    "z_image_turbo_bf16.safetensors": ("Bild", "Z-Image-Turbo"),
    "krea2_turbo_fp8_scaled.safetensors": ("Bild", "Krea 2 Turbo"),
    "qwen_image_2512_fp8_e4m3fn.safetensors": ("Bild", "Qwen-Image 2512"),
    "flux-2-klein-4b-fp8.safetensors": ("Bild", "FLUX.2 Klein 4B"),
    "flux3-image-klein-int8-convrot.safetensors": ("Bild", "FLUX 3 Klein"),
    "qwen3vl_4b_int8_convrot.safetensors": ("Zubehör", "Qwen3-VL 4B Text-Encoder (für FLUX 3 Klein)"),
    "qwen_image_2.1_turbo_int8_convrot.safetensors": ("Bild", "Qwen-Image 2.1 Turbo"),
    "qwen3vl_8b_int8_convrot.safetensors": ("Zubehör", "Qwen3-VL 8B Text-Encoder (für Qwen-Image 2.1)"),
    "qwen_image_2.1_vae_bf16.safetensors": ("Zubehör", "Qwen-Image 2.1 VAE"),
    "qwen_3_4b.safetensors": ("Zubehör", "Qwen3 4B Text-Encoder (für Z-Image)"),
    "qwen3vl_4b_fp8_scaled.safetensors": ("Zubehör", "Qwen3-VL 4B Text-Encoder (für Krea 2)"),
    "qwen_2.5_vl_7b_fp8_scaled.safetensors": ("Zubehör", "Qwen2.5-VL 7B Text-Encoder (für Qwen-Image)"),
    "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors": ("Zubehör", "Qwen-Image Lightning (4 Schritte)"),
    "ae.safetensors": ("Zubehör", "Z-Image VAE"),
    "qwen_image_vae.safetensors": ("Zubehör", "Qwen-Image VAE (für Qwen-Image und Krea 2)"),
    "flux2-vae.safetensors": ("Zubehör", "FLUX.2 VAE"),
    "qwen_image_edit_2511_fp8mixed.safetensors": ("Bild", "Qwen-Image-Edit 2511 (Bilder bearbeiten)"),
    "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors": ("Zubehör", "Qwen-Image-Edit Lightning (4 Schritte)"),
    "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 14B Text zu Video (high noise)"),
    "wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 14B Text zu Video (low noise)"),
    "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 14B Bild zu Video (high noise)"),
    "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 14B Bild zu Video (low noise)"),
    "wan2.2_s2v_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 S2V 14B (Sprechen lassen)"),
    "wan2.2_i2v_A14b_high_noise_int8_lightx2v_4step.safetensors":
        ("Video", "Wan 2.2 Bild zu Video int8 (4 Schritte, high noise)"),
    "wan2.2_i2v_A14b_low_noise_int8_lightx2v_4step.safetensors":
        ("Video", "Wan 2.2 Bild zu Video int8 (4 Schritte, low noise)"),
    "film_net_fp16.safetensors": ("Zubehör", "FILM (Zwischenbilder, Video flüssiger)"),
    "mmaudio_large_44k_v2_fp16.safetensors": ("Zubehör", "MMAudio Large 44k v2 (Ton zum Video)"),
    "mmaudio_vae_44k_fp16.safetensors": ("Zubehör", "MMAudio VAE 44k"),
    "mmaudio_synchformer_fp16.safetensors": ("Zubehör", "MMAudio Synchformer (Ton passend zum Bild)"),
    "apple_DFN5B-CLIP-ViT-H-14-384_fp16.safetensors": ("Zubehör", "DFN5B CLIP ViT-H (Bildverständnis für MMAudio)"),
    "bigvgan_generator.pt": ("Zubehör", "BigVGAN v2 44 kHz (Vocoder für MMAudio)"),
    "wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 Fun Camera 14B (high noise)"),
    "wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 Fun Camera 14B (low noise)"),
    "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors": ("Zubehör", "Wan lightx2v 4 Schritte T2V (high)"),
    "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors": ("Zubehör", "Wan lightx2v 4 Schritte T2V (low)"),
    "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors": ("Zubehör", "Wan lightx2v 4 Schritte I2V (high)"),
    "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors": ("Zubehör", "Wan lightx2v 4 Schritte I2V (low)"),
    "wan_2.1_vae.safetensors": ("Zubehör", "Wan 2.1 VAE (für Wan 14B)"),
    "wav2vec2_large_english_fp16.safetensors": ("Zubehör", "wav2vec2 Spracherkennung (für Sprechen lassen)"),
    "birefnet.safetensors": ("Zubehör", "BiRefNet (Hintergrund entfernen)"),
    "lucida.safetensors": ("Zubehör", "Lucida (Hintergrund entfernen, Haare und feine Kanten)"),
    "seedvr2_3b_fp8_e4m3fn.safetensors": ("Bild", "SeedVR2 3B (KI-Hochskalieren)"),
    "seedvr2_3b_int8_convrot.safetensors": ("Bild", "SeedVR2 3B int8 (KI-Hochskalieren, schneller)"),
    "seedvr2_ema_vae_fp16.safetensors": ("Zubehör", "SeedVR2 VAE"),
    "4x-UltraSharpV2.safetensors": ("Zubehör", "4x-UltraSharp V2 (Hochskalieren)"),
    "RealESRGAN_x4plus.safetensors": ("Zubehör", "RealESRGAN x4 (Hochskalieren, Fotos)"),
    "wan_animate_2_distill_int8_convrot.safetensors": ("Video", "Wan Animate 2 (Bewegung übertragen)"),
    "wan2.1_14B_SCAIL_2_int8_convrot.safetensors": ("Video", "SCAIL-2 int8 (Person im Video tauschen)"),
    "wan2.1_14B_SCAIL_2_fp8_scaled.safetensors": ("Video", "SCAIL-2 fp8 (Person im Video tauschen, langsamer)"),
    "wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 Fun VACE 14B (Kleidung ändern, high noise)"),
    "wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors": ("Video", "Wan 2.2 Fun VACE 14B (Kleidung ändern, low noise)"),
    "sam3.1_multiplex_fp16.safetensors": ("Zubehör", "SAM 3.1 (Personen und Kleidung erkennen)"),
    "clip_vision_h.safetensors": ("Zubehör", "CLIP Vision H (für Wan Animate und SCAIL)"),
    "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors": ("Zubehör", "lightx2v Distill-LoRA (für SCAIL)"),
    "wan2.1_SCAIL_2_DPO_lora_bf16.safetensors": ("Zubehör", "SCAIL-2 DPO-LoRA"),
    "trellis_2_int8_convrot.safetensors": ("3D", "TRELLIS.2 4B int8 (Bild zu 3D-Objekt)"),
    "trellis_2_shape_vae_bf16.safetensors": ("Zubehör", "TRELLIS.2 Form-VAE"),
    "trellis_2_texture_vae_bf16.safetensors": ("Zubehör", "TRELLIS.2 Textur-VAE"),
    "dino_v3_vit_l.safetensors": ("Zubehör", "DINOv3 ViT-L (Bildmerkmale für TRELLIS.2)"),
    "sam_3d_body_dinov3_bf16.safetensors": ("3D", "SAM 3D Body (Bewegung aus Video)"),
    "moge_2_vitl_normal_fp16.safetensors": ("Zubehör", "MoGe 2 (Kamerawinkel und Tiefe schätzen)"),
    "rt_detr_v4-x-hgnet_fp32.safetensors": ("Zubehör", "RT-DETR v4 (Personen im Video finden)"),
}
FOLDER_CATEGORY = {"checkpoints": "Bild", "text_encoders": "Zubehör", "clip": "Zubehör", "vae": "Zubehör",
                   "loras": "Zubehör", "upscale_models": "Zubehör", "clip_vision": "Zubehör",
                   "background_removal": "Zubehör", "audio_encoders": "Zubehör", "controlnet": "Zubehör",
                   "model_patches": "Zubehör", "hunyuan3d": "3D", "interpolation": "Zubehör", "RMBG": "Zubehör",
                   "frame_interpolation": "Zubehör", "mmaudio": "Zubehör"}
GENERIC_NAME = re.compile(r"(model|diffusion_pytorch_model|pytorch_model)([._].*)?$")
LABOR_MODELS_DIR = "" if ON_KISTE else "Labor-PC kiste"  # Unterordner von KI-Modelle für die Modelle auf kiste


def german_size(size):
    return f"{size / 1e9:.1f} GB".replace(".", ",")


def guess_category(name, folder):
    lower = name.lower()
    if any(k in lower for k in ("hunyuan3d", "hy3dgen", "trellis", "triposplat", "moge", "3d")):
        return "3D"
    if any(k in lower for k in ("wan", "ltx", "hunyuan_video", "hunyuanvideo", "minimax", "kandinsky")):
        return "Video"
    return FOLDER_CATEGORY.get(folder, "Bild" if folder in ("diffusion_models", "unet") else "Sonstige")


def list_models():
    """[(Kategorie, Anzeigename, Größe in Bytes, Pfad der Datei)] aus ComfyUI und Ollama."""
    found = []
    models_root = os.path.join(COMFY_DIR, "models")
    for root, _dirs, files in os.walk(models_root):
        for name in files:
            if not name.endswith(MODEL_EXTENSIONS):
                continue
            path = os.path.join(root, name)
            folder = os.path.relpath(root, models_root).split(os.sep)[0]
            category, label = KNOWN_MODELS.get(name, (guess_category(name, folder), os.path.splitext(name)[0]))
            auto = load_auto().get(name) if name not in KNOWN_MODELS else None
            if auto and auto.get("art"):
                category, label = ("Video" if auto["art"] == "video" else "Bild"), auto.get("name") or label
            found.append((category, label, os.path.getsize(path), path))
    manifests = os.path.join(OLLAMA_DIR, "manifests")
    for root, _dirs, files in os.walk(manifests):
        for tag in files:
            try:
                with open(os.path.join(root, tag), encoding="utf-8") as fh:
                    layers = json.load(fh).get("layers") or []
            except (OSError, ValueError):
                continue
            weights = [l for l in layers if l.get("mediaType", "").endswith(".model")]
            if not weights:
                continue
            key = f"{os.path.basename(root)}:{tag}"
            category, label = KNOWN_MODELS.get(key, ("Code & Sprache", key))
            blob = os.path.join(OLLAMA_DIR, "blobs", weights[0]["digest"].replace(":", "-"))
            found.append((category, label, sum(l.get("size", 0) for l in layers), blob))
    # Qwen3-TTS (Vocals) hat eine eigene Umgebung unter vocals/, Audio zu Text (asr-venv) ebenso; ein Ordner
    # steht für ein Modell aus mehreren Dateien
    for name, label in (("Qwen3-TTS-12Hz-1.7B-VoiceDesign/model.safetensors",
                         "Qwen3-TTS 1,7B VoiceDesign (Stimme beschreiben)"),
                        ("Qwen3-TTS-12Hz-1.7B-Base/model.safetensors", "Qwen3-TTS 1,7B Base (Stimme klonen)"),
                        ("chatterbox/t3_mtl23ls_v3.safetensors", "Chatterbox Multilingual V3 (Sprache und Stimme klonen)"),
                        ("Qwen3-ASR-1.7B", "Qwen3-ASR 1,7B (Audio zu Text)"),
                        ("Qwen3-ForcedAligner-0.6B", "Qwen3-ForcedAligner 0,6B (Zeitstempel für Audio zu Text)"),
                        ("whisper-large-v3-turbo/model.safetensors", "Whisper large-v3-turbo (Audio zu Text)")):
        weights = os.path.join(STUDIO_DIR, "vocals", "modelle", name)
        if os.path.isfile(weights):
            found.append(("Vocals", label, os.path.getsize(weights), weights))
        elif os.path.isdir(weights):
            size = sum(os.path.getsize(os.path.join(root, f)) for root, _d, files in os.walk(weights) for f in files)
            found.append(("Vocals", label, size, weights))
    # ChatGarment (Schnittmuster aus einem Foto) hat eine eigene Umgebung unter chatgarment/
    chatgarment = os.path.join(STUDIO_DIR, "chatgarment", "modell", "pytorch_model.bin")
    if os.path.isfile(chatgarment):
        found.append(("Mode", "ChatGarment 7B (Schnittmuster aus einem Foto)", os.path.getsize(chatgarment),
                      chatgarment))
    # Musik (musik/einrichten.sh): ACE-Step 1.5 für acestep.cpp, Spurtrennung, vortrainierte Teile von Applio
    for name, label in (("modelle/ace-step/acestep-v15-xl-sft-Q8_0.gguf", "ACE-Step 1.5 XL-sft (Klang der Songs)"),
                        ("modelle/ace-step/acestep-5Hz-lm-4B-Q8_0.gguf", "ACE-Step 1.5 Sprachmodell 4B (plant die Songs)"),
                        ("modelle/ace-step/Qwen3-Embedding-0.6B-Q8_0.gguf", "Qwen3-Embedding 0,6B (Text-Encoder für ACE-Step)"),
                        ("modelle/ace-step/vae-BF16.gguf", "ACE-Step 1.5 VAE (Klang-Decoder)"),
                        ("modelle/trennung/MelBandRoformer.ckpt", "Mel-Band RoFormer (Gesang und Beat trennen)"),
                        ("modelle/trennung/htdemucs_ft", "HTDemucs ft (Schlagzeug, Bass und Instrumente trennen)"),
                        ("applio/rvc/models/embedders/contentvec/pytorch_model.bin", "ContentVec (Meine Stimme)"),
                        ("applio/rvc/models/predictors/rmvpe.pt", "RMVPE (Tonhöhe für Meine Stimme)"),
                        ("applio/rvc/models/pretraineds/hifi-gan/f0G40k.pth", "RVC HiFi-GAN 40 kHz G (Vortraining Meine Stimme)"),
                        ("applio/rvc/models/pretraineds/hifi-gan/f0D40k.pth", "RVC HiFi-GAN 40 kHz D (Vortraining Meine Stimme)")):
        weights = os.path.join(STUDIO_DIR, "musik", name)
        if os.path.isfile(weights):
            found.append(("Musik", label, os.path.getsize(weights), weights))
        elif os.path.isdir(weights):
            size = sum(os.path.getsize(os.path.join(root, f)) for root, _d, files in os.walk(weights) for f in files)
            found.append(("Musik", label, size, weights))
    return found


def labor_models():
    """[(Kategorie, Anzeigename, Größe, "kiste:<Pfad>")] und freier Platz auf kiste – oder None, wenn kiste
    nicht antwortet. Laufende Downloads (*.teil) erscheinen mit "(lädt …)" und ihrer bisherigen Größe."""
    try:
        out = subprocess.run([LABOR_SCRIPT, "modelle"], capture_output=True, text=True, timeout=30)
    except (subprocess.TimeoutExpired, OSError):  # OSError: ohne Labor-Skript (öffentliche Fassung)
        return None
    found, free = [], None
    for line in out.stdout.splitlines():
        if line.startswith("frei "):
            free = int(line.split()[1])
            continue
        parts = line.split("\t")
        if len(parts) != 3:
            continue
        size, path = int(parts[1]), parts[2]
        loading = path.endswith(".teil")
        name = os.path.basename(path[:-len(".teil")] if loading else path)
        rel = path.split("/KI-Modelle/", 1)[-1] if "/KI-Modelle/" in path else path.split("/models/", 1)[-1]
        dirs = rel.split("/")[:-1]
        label = os.path.splitext(name)[0]
        if GENERIC_NAME.match(name) and len(dirs) > 1:  # z. B. hy3dgen/hunyuan3d-dit-v2-0/model.fp16.ckpt
            label = f"{'/'.join(dirs[1:])} ({name})"
        category, label = KNOWN_MODELS.get(name, (guess_category(rel, dirs[0] if dirs else ""), label))
        found.append((category, label + (" (lädt …)" if loading else ""), size, f"kiste:{path}"))
    found.sort(key=lambda m: (m[0], -m[2]))
    return (found, free) if free is not None else None


def overview(title, models, free):
    lines = [title, ""]
    for category in sorted({m[0] for m in models}):
        group = [m for m in models if m[0] == category]
        lines.append(f"{category} ({german_size(sum(m[2] for m in group))})")
        lines += [f"  {german_size(m[2]):>9}  {m[1]}" for m in group]
        lines.append("")
    return lines + [f"Gesamt:           {german_size(sum(m[2] for m in models))}",
                    f"Frei auf der SSD: {german_size(free)}", ""]


def sync_models():
    """KI-Modelle/<Kategorie>/<Name> – <Größe> als Verknüpfungen + Übersicht.txt; die Modelle auf kiste stehen
    in KI-Modelle/Labor-PC kiste/… (Verknüpfungen nach "kiste:…", die nur als Anzeige dienen).
    Entfernt werden nur Verknüpfungen und die Übersicht, nie echte Dateien."""
    models = [] if ON_KISTE else sorted(list_models(), key=lambda m: (m[0], -m[2]))
    labor = labor_models()
    os.makedirs(MODELS_DIR, exist_ok=True)
    expected = {}
    for category, label, size, path in models:
        expected[os.path.join(MODELS_DIR, category, f"{safe_name(label, 80)} – {german_size(size)}")] = path
    if labor:
        for category, label, size, path in sorted(labor[0], key=lambda m: (m[0], -m[2])):
            expected[os.path.join(MODELS_DIR, LABOR_MODELS_DIR, category,
                                  f"{safe_name(label, 80)} – {german_size(size)}")] = path
    for root, dirs, files in os.walk(MODELS_DIR):
        # Verknüpfungen auf Ordner (Modelle aus mehreren Dateien) führt os.walk unter dirs
        for name in files + [d for d in dirs if os.path.islink(os.path.join(root, d))]:
            link = os.path.join(root, name)
            remote = os.path.islink(link) and os.readlink(link).startswith("kiste:")
            if labor is None and remote:
                continue  # kiste antwortet gerade nicht: die letzte bekannte Liste stehen lassen
            if os.path.islink(link) and (link not in expected or os.readlink(link) != expected[link]):
                os.remove(link)
    for link, target in expected.items():
        os.makedirs(os.path.dirname(link), exist_ok=True)
        if not os.path.islink(link):
            os.symlink(target, link)
    for root, dirs, files in os.walk(MODELS_DIR, topdown=False):
        if root != MODELS_DIR and not dirs and not files:
            os.rmdir(root)
    stamp = time.strftime("%d.%m.%Y %H:%M")
    lines = [] if ON_KISTE else overview(f"KI-Modelle auf diesem PC – Stand {stamp}", models,
                                         shutil.disk_usage(MODELS_DIR).free)
    if labor:
        lines += ([""] if lines else []) + overview(f"KI-Modelle auf dem Labor-PC kiste – Stand {stamp}"
                                                    + ("" if ON_KISTE else f" (Ordner „{LABOR_MODELS_DIR}“)"),
                                                    labor[0], labor[1])
    lines += ["Die Einträge in den Unterordnern sind nur Verknüpfungen. Löschen dort spart keinen Platz;",
              "ein Modell entfernt man über Claude oder in ComfyUI/models bzw. mit 'ollama rm'."]
    with open(os.path.join(MODELS_DIR, "Übersicht.txt"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def keep_models_synced():
    while True:
        try:
            sync_models()
        except OSError as err:
            print(f"[bruecke] KI-Modelle konnte nicht aktualisiert werden: {err}", flush=True)
        time.sleep(60)  # jede Minute: laufende Downloads sieht man so wachsen


# --- Neue Modelle automatisch einbinden ----------------------------------------------------
# Wer eine .safetensors-Datei in KI-Modelle/Bild bzw. /Video legt (oder direkt in ComfyUI/models/
# diffusion_models bzw. checkpoints), bekommt sie ohne Handarbeit ins Studio: Die Brücke liest den
# Dateikopf, erkennt die Modellfamilie, sortiert die Datei in den richtigen ComfyUI-Ordner, macht ein
# Probebild und schaltet das Modell erst danach frei. Gemerkt wird alles in auto-modelle.json.
# Unbekannte Familien oder fehlende Zusatzdateien (Text-Encoder, VAE) erscheinen als Hinweis im Studio.

AUTO_FILE = os.path.join(STUDIO_DIR, "auto-modelle.json")
AUTO_INBOX = {"image": os.path.join(MODELS_DIR, "Bild"), "video": os.path.join(MODELS_DIR, "Video")}
# Familie → wie sie läuft. Die Studio-Seite kennt dieselben Schlüssel (generation/catalog/auto-models.ts).
AUTO_FAMILIES = {
    "zimage": {"name": "Z-Image", "art": "image", "ordner": "diffusion_models", "bau": zimage_workflow,
               "extra_gb": 1.0},
    "krea2": {"name": "Krea 2", "art": "image", "ordner": "diffusion_models", "bau": krea2_workflow,
              "extra_gb": 0.5},
    "flux2-klein": {"name": "FLUX 3 Klein", "art": "image", "ordner": "diffusion_models",
                    "bau": flux2_klein_workflow, "extra_gb": 4.0},
    "wan22-5b": {"name": "Wan 2.2 5B", "art": "video", "ordner": "diffusion_models", "bau": wan_workflow,
                 "extra_gb": 2.0},
}
AUTO_TEST = {"image": {"prompt": "Testbild: ein roter Apfel auf einem Holztisch, weiches Tageslicht",
                       "aspect_ratio": "1:1", "resolution": "1 MP"},
             "video": {"prompt": "Testvideo: ruhige Wellen an einem Sandstrand", "aspect_ratio": "16:9",
                       "resolution": "480p", "duration": 1}}
auto_lock = threading.Lock()


def safetensors_header(path):
    with open(path, "rb") as fh:
        size = struct.unpack("<Q", fh.read(8))[0]
        if size > 100_000_000:
            raise ValueError("Dateikopf zu groß – keine safetensors-Datei?")
        return json.loads(fh.read(size))


def detect_family(header):
    """(Familie oder None, Hinweis) – nach typischen Bausteinen im Dateikopf."""
    keys = [k for k in header if k != "__metadata__"]
    has = lambda prefix: any(k.startswith(prefix) for k in keys)  # noqa: E731
    shape = lambda key: (header.get(key) or {}).get("shape") or []  # noqa: E731
    if "model.diffusion_model.input_blocks.0.0.weight" in header:
        # SDXL am 19.11.2026 entfernt (nirgends genutzt); Rückweg: sicherungen/2026-11-19-sdxl-entfernt/
        return None, "Stable-Diffusion-Modell (SD 1.5 oder SDXL) – dafür gibt es keinen Workflow mehr."
    if "double_stream_modulation_img.lin.weight" in header:
        width = (shape("txt_in.weight") + [0, 0])[1]
        if width == 7680:
            return "flux2-klein", ""
        return None, f"FLUX.2-Variante mit anderem Text-Encoder (Breite {width}) – dieser Encoder fehlt noch."
    if has("cap_embedder") and has("noise_refiner") and has("context_refiner"):
        return "zimage", ""
    if has("txtfusion.layerwise_blocks"):
        return "krea2", ""
    if "patch_embedding.weight" in header and "blocks.0.self_attn.q.weight" in header:
        dim = shape("blocks.0.self_attn.q.weight")[0]
        if dim == 3072:
            return "wan22-5b", ""
        return None, f"Wan-Videomodell mit {dim}er Blöcken (14B) – zu groß für diesen PC."
    if "double_blocks.0.img_attn.qkv.weight" in header:
        return None, "FLUX.1-Modell – dafür gibt es noch keinen Workflow."
    return None, "Unbekannter Aufbau – dafür gibt es noch keinen Workflow."


def count_params(header):
    total = 0
    for key, info in header.items():
        if key != "__metadata__":
            n = 1
            for dim in info.get("shape") or []:
                n *= dim
            total += n
    return total


def params_label(count):
    if count >= 1e9:
        return f"{count / 1e9:.1f}".replace(".", ",") + " Mrd."
    return f"{round(count / 1e6)} Mio."


def auto_id(filename):
    return "auto-" + (re.sub(r"[^a-z0-9]+", "-", os.path.splitext(filename)[0].lower()).strip("-")[:40] or "modell")


def auto_name(filename, header):
    meta = header.get("__metadata__") or {}
    title = str(meta.get("modelspec.title") or "").strip()
    return title or re.sub(r"[_]+", " ", os.path.splitext(filename)[0]).strip()


def load_auto():
    try:
        with open(AUTO_FILE, encoding="utf-8") as fh:
            return json.load(fh)
    except (FileNotFoundError, ValueError):
        return {}


def save_auto(entries):
    write_json(AUTO_FILE, entries)


def auto_candidates():
    """Neue Modelldateien: [(Pfad, liegt im Eingangsordner?)]. Was die Brücke schon kennt, zählt nicht."""
    known = set(KNOWN_MODELS)
    found = []
    for inbox in AUTO_INBOX.values():
        if os.path.isdir(inbox):
            for name in os.listdir(inbox):
                path = os.path.join(inbox, name)
                if name.endswith(".safetensors") and os.path.isfile(path) and not os.path.islink(path):
                    found.append((path, True))
    for folder in ("diffusion_models", "checkpoints"):
        root = os.path.join(COMFY_DIR, "models", folder)
        for name in os.listdir(root) if os.path.isdir(root) else []:
            if name.endswith(".safetensors") and name not in known:
                found.append((os.path.join(root, name), False))
    return found


def auto_scan(sizes):
    """Einmal durchgehen: neue Dateien erkennen und einsortieren. `sizes` merkt sich Dateigrößen
    zwischen zwei Durchgängen – erst wenn eine Datei nicht mehr wächst, ist der Download fertig."""
    with auto_lock:
        entries = load_auto()
        changed = False
        # gelöschte Dateien verschwinden auch aus der Liste
        for name, entry in list(entries.items()):
            folder = AUTO_FAMILIES.get(entry.get("familie"), {}).get("ordner")
            places = [os.path.join(COMFY_DIR, "models", folder, name)] if folder else []
            places += [os.path.join(inbox, name) for inbox in AUTO_INBOX.values()]
            places += [os.path.join(COMFY_DIR, "models", f, name) for f in ("diffusion_models", "checkpoints")]
            if name in KNOWN_MODELS or not any(os.path.isfile(p) for p in places):
                del entries[name]
                changed = True
        for path, in_inbox in auto_candidates():
            name = os.path.basename(path)
            if name in entries and not in_inbox:
                continue
            try:
                size, mtime = os.path.getsize(path), os.path.getmtime(path)
            except OSError:
                continue
            if sizes.get(path) != size or time.time() - mtime < 10:
                sizes[path] = size  # wächst noch (Download) oder gerade erst angekommen
                continue
            try:
                header = safetensors_header(path)
            except (OSError, ValueError, struct.error) as err:
                entries[name] = {"datei": name, "status": "unbekannt", "meldung": f"Keine lesbare Modelldatei ({err})."}
                changed = True
                continue
            family, note = detect_family(header)
            entry = {"datei": name, "id": auto_id(name), "name": auto_name(name, header),
                     "parameter": params_label(count_params(header)),
                     "groesse_gb": round(size / 1e9, 1), "erkannt": time.strftime("%Y-%m-%d %H:%M")}
            if not family:
                entry.update(status="unbekannt", meldung=note, art="image")
            else:
                fam = AUTO_FAMILIES[family]
                target_dir = os.path.join(COMFY_DIR, "models", fam["ordner"])
                if in_inbox:  # aus KI-Modelle/… in den richtigen ComfyUI-Ordner (gleiche Platte: nur umbenennen)
                    target, n = os.path.join(target_dir, name), 2
                    while os.path.exists(target):
                        target, n = os.path.join(target_dir, f"{os.path.splitext(name)[0]} ({n}).safetensors"), n + 1
                    os.makedirs(target_dir, exist_ok=True)
                    shutil.move(path, target)
                    name = os.path.basename(target)
                    entry.update(datei=name, id=auto_id(name))
                entry.update(familie=family, art=fam["art"], status="test",
                             meldung=f"Erkannt als {fam['name']} – Probebild folgt.",
                             vram_gb=round(size / 1e9 + fam["extra_gb"]))
            entries[name] = entry
            changed = True
            print(f"[bruecke] neues Modell: {name} → {entry['status']} ({entry.get('meldung')})", flush=True)
        if changed:
            save_auto(entries)
    return changed


def auto_test(entry):
    """Probebild (bzw. 1-s-Video) mit dem neuen Modell. True = freischalten."""
    fam = AUTO_FAMILIES[entry["familie"]]
    try:
        workflow = numbered(fam["bau"](dict(AUTO_TEST[fam["art"]]), model_file=entry["datei"]))
    except ValueError as err:  # z. B. fehlender Text-Encoder oder VAE
        return False, str(err)
    free_ollama_vram()
    try:
        prompt_id = comfy("POST", "/prompt", {"prompt": workflow})["prompt_id"]
    except Exception as err:  # ComfyUI lehnt den Workflow ab
        return False, f"ComfyUI hat den Workflow abgelehnt: {err}"
    deadline = time.time() + (20 * 60 if fam["art"] == "video" else 8 * 60)
    while time.time() < deadline:
        time.sleep(3)
        entry_hist = (comfy("GET", f"/history/{prompt_id}") or {}).get(prompt_id)
        if not entry_hist:
            continue
        status = entry_hist.get("status") or {}
        outputs = [item for node in (entry_hist.get("outputs") or {}).values()
                   for item in (node.get("images") or []) + (node.get("videos") or [])]
        for item in outputs:  # das Probebild wird nicht aufgehoben
            leftover = os.path.join(OUTPUT_DIR, item.get("subfolder") or "", item.get("filename") or "")
            if os.path.isfile(leftover):
                os.remove(leftover)
        if status.get("status_str") == "success" and outputs:
            return True, ""
        messages = [m[1].get("exception_message", "") for m in status.get("messages") or []
                    if m[0] == "execution_error"]
        return False, "Probebild fehlgeschlagen: " + (messages[0][:200] if messages else "kein Ergebnis")
    return False, "Probebild hat zu lange gedauert."


auto_test_job = {"id": None}  # Kennung des eingereihten Probebilds – immer nur eines zugleich


def auto_test_pending():
    """Ein wartendes Modell testen – nur wenn ComfyUI und die Warteschlange gerade nichts zu tun haben. Das
    Probebild läuft als Auftrag in der Warteschlange: sonst könnte es neben einem Sprachmodell-, Vocals- oder
    ChatGarment-Auftrag starten, dessen Modell entladen oder die 16-GB-Karte überlaufen lassen."""
    with auto_lock:
        entries = load_auto()
        waiting = [e for e in entries.values() if e.get("status") == "test"]
    if not waiting:
        return
    queue = comfy("GET", "/queue") or {}
    if queue.get("queue_running") or queue.get("queue_pending"):
        return
    filename = waiting[0]["datei"]
    with render_lock:
        if auto_test_job["id"] or render_queue or render_running["id"]:
            return
        request_id = f"auto-test-{uuid.uuid4()}"
        auto_test_job["id"] = request_id
        render_queue.append({"id": request_id, "model": "auto-test", "body": {},
                             "run": lambda job: run_auto_test(job, filename)})
        render_lock.notify_all()


def run_auto_test(job, filename):
    """Läuft im render_worker: das Probebild eines neuen Modells rechnen und das Ergebnis eintragen."""
    try:
        with auto_lock:
            entry = load_auto().get(filename)
        if not entry or entry.get("status") != "test":
            return  # inzwischen entfernt oder schon entschieden
        try:
            comfy("POST", "/free", {"unload_models": True, "free_memory": True})
        except ComfyDown:
            return  # ComfyUI läuft nicht: später noch einmal versuchen, nicht als Fehler werten
        print(f"[bruecke] Probebild mit {filename} …", flush=True)
        ok, note = auto_test(entry)
        with auto_lock:
            entries = load_auto()
            if filename in entries:
                entries[filename].update(
                    status="bereit" if ok else "fehler",
                    meldung="Probebild gelungen – im Studio freigeschaltet." if ok else note)
                save_auto(entries)
        print(f"[bruecke] {filename}: {'bereit' if ok else note}", flush=True)
    finally:
        with render_lock:
            auto_test_job["id"] = None


def keep_auto_models():
    sizes = {}
    while True:
        try:
            auto_scan(sizes)
            auto_test_pending()
        except Exception as err:  # die Brücke darf daran nicht hängen bleiben
            print(f"[bruecke] Auto-Modelle: {err}", flush=True)
        time.sleep(15)


def auto_models():
    """Für das Studio: alle automatisch gefundenen Modelle mit Stand."""
    with auto_lock:
        entries = load_auto()
    # dazu die fertigen Charaktere aus dem Modelltraining („Lena · FLUX.2 Klein“, Familie flux2-klein-charakter)
    extra = modelltraining.auto_eintraege() if modelltraining else []
    return {"modelle": [e for e in entries.values() if e.get("datei")] + extra, "faehigkeiten": kiste_faehigkeiten()}


kiste_faehig = {"zeit": 0.0, "werte": {}}


def kiste_faehigkeiten():
    """Nur auf KI-Kiste: was die Modellordner dort zusätzlich hergeben – das Studio bietet danach an:
    „32 (flüssiger)“ (FILM) und den Ton-Schalter (MMAudio, braucht FILM mit) bei Wan 2.2 14B und bei „Sprechen
    lassen“ die Wahl LTX-2.5 / Wan S2V. Höchstens einmal pro Minute nachgesehen; läuft ComfyUI gerade nicht,
    bleibt der letzte Stand (beim nächsten Abruf wird es wieder versucht)."""
    if not KI_KISTE:
        return {}
    if time.time() - kiste_faehig["zeit"] < 60:
        return kiste_faehig["werte"]
    try:
        unets, loras = labor_files("diffusion_models"), labor_files("loras")
        film = FILM in labor_files("frame_interpolation")
        werte = {
            "fluessiger": film,
            "wan_ton": film and set(MMAUDIO.values()) <= labor_files("mmaudio"),
            "s2v": S2V["unet"] in unets and S2V["lora"] in loras and S2V["audio"] in labor_files("audio_encoders"),
        }
    except Exception as err:  # noqa: BLE001 – ComfyUI startet noch / Knoten fehlt: dann eben noch nicht
        print(f"[bruecke] Fähigkeiten von kiste noch unbekannt: {err}", flush=True)
        return kiste_faehig["werte"]
    kiste_faehig.update(zeit=time.time(), werte=werte)
    return werte


def auto_entry(model):
    """"auto/<id>" → freigeschalteter Eintrag oder None."""
    if not model.startswith("auto/"):
        return None
    wanted = model[len("auto/"):]
    with auto_lock:
        for entry in load_auto().values():
            if entry.get("id") == wanted and entry.get("status") == "bereit":
                return entry
    return None


def workflow_builder(model):
    """Workflow-Funktion für "local/…" oder ein freigeschaltetes "auto/…"-Modell (sonst None)."""
    if model in WORKFLOWS:
        return WORKFLOWS[model]
    entry = auto_entry(model)
    if entry:
        build = AUTO_FAMILIES[entry["familie"]]["bau"]
        return lambda body: build(body, model_file=entry["datei"])
    return None


def auto_label(filename):
    """Anzeigename eines automatisch eingebundenen Modells – für Übersicht und Herkunftsangaben."""
    entry = load_auto().get(filename)
    return entry.get("name") if entry else None


def code_status(request_id):
    """None, wenn es kein Code-Auftrag ist."""
    job = code_jobs.get(request_id)
    folder = os.path.isfile(os.path.join(CODE_DIR, request_id, "index.html"))
    if job is None and not folder and not os.path.exists(os.path.join(CODE_DIR, f"{request_id}.html")):
        return None
    status = job["status"] if job else "completed"
    result = {"request_id": request_id, "status": status}
    if status == "completed":
        page = f"{request_id}/index.html" if os.path.isfile(os.path.join(CODE_DIR, request_id, "index.html")) \
            else f"{request_id}.html"
        result["code"] = {"url": f"http://{HOST}:{PORT}/files/studio/code/{page}"}
    elif status == "failed":
        result["error"] = {"detail": job.get("error")}
    return result


# --- KI-Vergleiche auf Home (Hendrik 24.11.2026) ---------------------------------------------------------
# Die Vergleichs- und Portfolio-Ordner unter Ergebnisse/KI-Vergleiche (Bildvergleich, Portfolio-Automatik …)
# erscheinen auf Home: je Ordner eine Karte mit dem Übersichtsblatt, aufgeklappt alle Bilder.
VERGLEICHE_DIR = os.path.realpath(os.path.join(RESULTS_DIR, "KI-Vergleiche"))
VERGLEICHE_VORSCHAU_DIR = os.path.join(os.path.expanduser("~"), ".cache", "ki-studio", "vergleiche-vorschau")
VERGLEICHE_BILDER = (".png", ".jpg", ".jpeg", ".webp")
VERGLEICHE_VIDEOS = (".mp4", ".webm")
VERGLEICHE_MAX_BILDER = 600  # je Ordner – mehr zeigt Home nicht an


def vergleiche_url(art, rel):
    from urllib.parse import quote
    return f"http://{HOST}:{PORT}/{art}/{quote(rel)}"


def vergleiche_liste():
    """Ordner unter Ergebnisse/KI-Vergleiche, neueste zuerst: Name, Titelbild (ein „00 …“-Blatt, sonst das erste
    Bild), Bilder nach Unterordner gruppiert – Adressen zum Bild und zu einer kleinen Vorschau."""
    if not os.path.isdir(VERGLEICHE_DIR):
        return {"ordner": []}
    ordner = []
    for eintrag in os.scandir(VERGLEICHE_DIR):
        if not eintrag.is_dir() or eintrag.name.startswith("."):
            continue
        gruppen, anzahl, neuest = {}, 0, eintrag.stat().st_mtime
        for wurzel, dirs, dateien in os.walk(eintrag.path):
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for name in sorted(dateien):
                video = name.lower().endswith(VERGLEICHE_VIDEOS)
                if not (video or name.lower().endswith(VERGLEICHE_BILDER)) or anzahl >= VERGLEICHE_MAX_BILDER:
                    continue
                voll = os.path.join(wurzel, name)
                rel = os.path.relpath(voll, VERGLEICHE_DIR)
                gruppe = os.path.relpath(wurzel, eintrag.path)
                gruppen.setdefault("" if gruppe == "." else gruppe, []).append(
                    {"name": name, "art": "video" if video else "bild", "url": vergleiche_url("vergleiche", rel),
                     "vorschau": None if video else vergleiche_url("vergleiche-vorschau", rel)})
                neuest = max(neuest, os.path.getmtime(voll))
                anzahl += 1
        if not anzahl:
            continue
        alle = [b for g in sorted(gruppen) for b in gruppen[g]]
        bilder = [b for b in alle if b["art"] == "bild"]
        blaetter = [b for b in bilder if b["name"].startswith("00 ")]
        ordner.append({"name": eintrag.name, "geaendert": int(neuest), "anzahl": anzahl,
                       "titelbild": (blaetter or bilder)[0]["vorschau"] if bilder else None,
                       "titelvideo": None if bilder else alle[0]["url"],
                       "gruppen": [{"name": g, "bilder": gruppen[g]} for g in sorted(gruppen)]})
    ordner.sort(key=lambda o: o["geaendert"], reverse=True)
    return {"ordner": ordner}


def vergleiche_datei(rel):
    """Voller Pfad einer Datei unter KI-Vergleiche oder None (nichts außerhalb, nur Bilder und Videos)."""
    full = os.path.realpath(os.path.join(VERGLEICHE_DIR, rel))
    if not full.startswith(VERGLEICHE_DIR + os.sep) or not os.path.isfile(full):
        return None
    return full if full.lower().endswith(VERGLEICHE_BILDER + VERGLEICHE_VIDEOS) else None


def vergleiche_vorschau(full):
    """Kleine JPEG-Vorschau (längste Seite 640 px) im Cache – neu, wenn sich das Bild ändert."""
    from PIL import Image
    info = os.stat(full)
    schluessel = hashlib.sha1(f"{full}|{info.st_mtime_ns}|{info.st_size}".encode()).hexdigest()
    ziel = os.path.join(VERGLEICHE_VORSCHAU_DIR, schluessel + ".jpg")
    if not os.path.isfile(ziel):
        os.makedirs(VERGLEICHE_VORSCHAU_DIR, exist_ok=True)
        with Image.open(full) as im:
            im = im.convert("RGB")
            im.thumbnail((640, 640), Image.LANCZOS)
            tmp = ziel + f".{os.getpid()}.{threading.get_ident()}.tmp"
            im.save(tmp, "JPEG", quality=82)
        os.replace(tmp, ziel)
    return ziel


def file_url(item):
    parts = [p for p in (item.get("subfolder"), item.get("filename")) if p]
    return f"http://{HOST}:{PORT}/files/" + "/".join(parts)


def create_upload(body):
    """Einmal-Link für einen Upload (10 Minuten gültig), wie bei Higgsfield: erst Link holen, dann PUT."""
    content_type = str(body.get("content_type") or "")
    if content_type not in UPLOAD_TYPES:
        raise ValueError("Dieser Dateityp wird nicht unterstützt. Erlaubt sind JPEG, PNG, WebP, GIF, MP4 und WAV.")
    token = uuid.uuid4().hex
    name = time.strftime("%Y-%m-%d_%H-%M-%S_") + token[:6] + UPLOAD_TYPES[content_type]
    upload_tickets[token] = (name, content_type, time.time() + 600)
    base = f"http://{HOST}:{PORT}"
    return {"upload_url": f"{base}/uploads/{token}", "public_url": f"{base}/files/{UPLOAD_SUBFOLDER}/{name}",
            "content_type": content_type, "upload_headers": {"Content-Type": content_type}}


def labor_status():
    """Zustand des Studio-ComfyUI auf kiste (status.json des Wächters) samt Grafikkarte, CPU und RAM."""
    try:
        out = subprocess.run([LABOR_SCRIPT, "werte"], capture_output=True, text=True, timeout=25)
    except (subprocess.TimeoutExpired, OSError):  # OSError: ohne Labor-Skript (öffentliche Fassung)
        return {"verbunden": False}
    line = next((l[len("status "):] for l in out.stdout.splitlines() if l.startswith("status ")), None)
    try:
        data = json.loads(line) if line else {}
    except ValueError:
        data = {}
    data["verbunden"] = out.returncode == 0 or bool(data)
    # Ist der Wächter aus, bleibt status.json stehen – dann gilt das Studio-ComfyUI als aus
    data["aktuell"] = time.time() - data.get("aktualisiert", 0) < 30
    return data


def read_text(path):
    try:
        with open(path) as fh:
            return fh.read().strip()
    except OSError:
        return None


def read_number(path, scale=1):
    text = read_text(path)
    try:
        return int(text) / scale if text is not None else None
    except ValueError:
        return None


def hwmon_dir(device):
    try:
        return next(os.path.join(device, "hwmon", d) for d in sorted(os.listdir(os.path.join(device, "hwmon"))))
    except (OSError, StopIteration):
        return None


def hwmon_temps(hwmon):
    """{Bezeichnung: (°C, Grenze in °C oder None)} aus temp*_label/_input/_crit."""
    temps = {}
    for name in sorted(os.listdir(hwmon)) if hwmon else []:
        if name.startswith("temp") and name.endswith("_input"):
            base = os.path.join(hwmon, name[:-len("_input")])
            value = read_number(base + "_input", 1000)
            if value is not None:
                temps[read_text(base + "_label") or name[:-6]] = (value, read_number(base + "_crit", 1000))
    return temps


def gpu_device():
    """Die Grafikkarte mit dem meisten Speicher (die eingebaute Ryzen-Grafik hat nur 0,5 GB)."""
    best = None
    for card in os.listdir("/sys/class/drm"):
        dev = f"/sys/class/drm/{card}/device"
        total = read_number(f"{dev}/mem_info_vram_total") if "-" not in card else None
        if total and (best is None or total > best[1]):
            best = (dev, total)
    return best[0] if best else None


def gpu_name(dev):
    """Verkaufsname aus der libdrm-Liste (Geräte-ID + Revision), sonst aus lspci."""
    device = (read_text(f"{dev}/device") or "")[2:].upper()
    revision = (read_text(f"{dev}/revision") or "")[2:].upper()
    try:
        with open("/usr/share/libdrm/amdgpu.ids") as fh:
            for line in fh:
                parts = [p.strip() for p in line.split(",", 2)]
                if len(parts) == 3 and parts[0] == device and parts[1] == revision:
                    return parts[2]
    except OSError:
        pass
    try:
        slot = os.path.basename(os.path.realpath(dev))
        out = subprocess.run(["lspci", "-mm", "-s", slot], capture_output=True, text=True, timeout=5).stdout
        fields = re.findall(r'"([^"]*)"', out)
        if len(fields) >= 3:
            return fields[2]
    except (OSError, subprocess.TimeoutExpired):
        pass
    return "Grafikkarte"


# Treiber-Meldung „warum gedrosselt“ (gpu_metrics v1.3, Feld indep_throttle_status, amdgpu_smu.h):
# Bits 0–23 = Leistungs-/Stromgrenzen (PPT, TDC, EDC), Bits 32–45 = Temperaturgrenzen.
POWER_BITS = (1 << 24) - 1
THERMAL_SENSORS = {36: "junction", 35: "edge", 34: "mem"}
THERMAL_BITS = sum(1 << b for b in range(32, 46))
SENSOR_NAMES = {"edge": "Rand", "junction": "Hotspot", "mem": "Speicher"}


def gpu_throttle(dev):
    """Bitmaske der aktiven Drosselgründe oder None, wenn der Treiber sie nicht liefert."""
    try:
        with open(f"{dev}/gpu_metrics", "rb") as fh:
            raw = fh.read()
    except OSError:
        return None
    if len(raw) >= 120 and raw[2] == 1 and raw[3] >= 3:
        return int.from_bytes(raw[112:120], "little")
    return None


def cpu_tjmax(name, temps):
    """Höchsttemperatur des Prozessors: vom Sensor, sonst die AMD-Angabe (X3D-Modelle 89 °C, Ryzen 95 °C)."""
    for _, crit in temps.values():
        if crit:
            return crit
    if "X3D" in name:
        return 89
    return 95 if "Ryzen" in name else 100


def vram_type(dev):
    """Speichertyp der Grafikkarte aus der Startmeldung des Treibers („RAM width 256bits GDDR6“) –
    nur die Zeile mit der Steckplatz-Adresse dieser Karte, die eingebaute Grafik meldet „DDR5“."""
    slot = os.path.basename(os.path.realpath(dev))
    try:
        out = subprocess.run(["journalctl", "-k", "-b", "-q", "--no-pager", "--grep", "RAM width"],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    lines = "\n".join(line for line in out.splitlines() if slot in line)
    found = re.findall(r"\b((?:LP)?G?DDR\d\w*|HBM\d\w*)", lines)
    return found[-1] if found else None


def ram_modules():
    """Temperaturfühler der Arbeitsspeicher-Riegel: spd5118 sitzt nur auf DDR5, jc42 auf DDR4."""
    kinds = {"spd5118": "DDR5", "jc42": "DDR4"}
    found = [(kinds[read_text(f"/sys/class/hwmon/{d}/name")], f"/sys/class/hwmon/{d}/temp1_input")
             for d in sorted(os.listdir("/sys/class/hwmon")) if read_text(f"/sys/class/hwmon/{d}/name") in kinds]
    return (found[0][0] if found else None), [path for _, path in found]


class SystemSampler:
    """Misst im Hintergrund jede Sekunde Grafikkarte und Prozessor; das Studio liest den letzten Stand."""

    def __init__(self):
        self.lock = threading.Lock()
        self.data = {}
        self.last_read = time.time()
        self.gpu = gpu_device()
        self.gpu_label = gpu_name(self.gpu) if self.gpu else None
        self.gpu_hwmon = hwmon_dir(self.gpu) if self.gpu else None
        self.cpu_label = next((line.split(":", 1)[1].strip() for line in open("/proc/cpuinfo")
                               if line.startswith("model name")), "Prozessor")
        self.cpu_label = re.sub(r"\s+\d+-Core Processor$", "", self.cpu_label)
        self.cpu_hwmon = next((h for h in (f"/sys/class/hwmon/{d}" for d in sorted(os.listdir("/sys/class/hwmon")))
                               if read_text(f"{h}/name") in ("k10temp", "coretemp", "zenpower")), None)
        self.max_mhz = read_number("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq", 1000)
        self.vram_kind = vram_type(self.gpu) if self.gpu else None
        self.ram_kind, self.ram_sensors = ram_modules()
        self.busy = None
        self.last_stat = None
        self.last_energy = None
        self.sample()
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            time.sleep(1)
            # nur messen, solange das Studio fragt (Tachos ausgeklappt) – sonst ruht es
            if time.time() - self.last_read > 5:
                continue
            try:
                self.sample()
            except Exception as error:  # ein kaputter Sensor darf die Brücke nicht stören
                print("Systemwerte:", error, file=sys.stderr)

    def sample(self):
        data = {}
        if self.gpu:
            data["grafik"] = self.sample_gpu()
            g = data["grafik"]
            data["gpu"] = [g["auslastung"], g["vram"][0], g["vram"][1]]
        mem = {}
        with open("/proc/meminfo") as fh:
            for line in fh:
                key, value = line.split(":")
                mem[key] = int(value.split()[0]) * 1024
        data["ram"] = [mem["MemTotal"] - mem["MemAvailable"], mem["MemTotal"]]
        with open("/proc/loadavg") as fh:
            data["cpu"] = [float(fh.read().split()[0]), os.cpu_count()]
        data["prozessor"] = self.sample_cpu(data["ram"])
        with self.lock:
            self.data = data

    def sample_gpu(self):
        dev = self.gpu
        busy = read_number(f"{dev}/gpu_busy_percent") or 0
        # gpu_busy_percent springt stark: leicht glätten, damit die Nadel ruhig läuft
        self.busy = busy if self.busy is None else self.busy * 0.4 + busy * 0.6
        temps = hwmon_temps(self.gpu_hwmon)
        edge, edge_crit = temps.get("edge", (None, None))
        hot, hot_crit = temps.get("junction", (edge, edge_crit))
        watt = read_number(f"{self.gpu_hwmon}/power1_average", 1e6) or read_number(f"{self.gpu_hwmon}/power1_input", 1e6)
        cap = read_number(f"{self.gpu_hwmon}/power1_cap", 1e6)
        # Die RX 7800 XT setzt das Hotspot-Bit auch bei 53 °C im Leerlauf: der Treiber-Meldung nur glauben,
        # wenn die Messwerte passen (Temperatur höchstens 10 °C unter der Grenze, Leistung ab 80 % des Limits).
        mask = gpu_throttle(dev)
        near_power = bool(watt and cap and watt >= cap * 0.8)
        if mask is None:  # ohne Treiber-Meldung: allein an den Grenzwerten ablesen
            candidates = ["junction", "edge", "mem"]
            power = bool(watt and cap and watt >= cap * 0.97)
        else:
            candidates = [s for bit, s in THERMAL_SENSORS.items() if mask >> bit & 1]
            if mask & THERMAL_BITS and not candidates:
                candidates = ["junction"]
            power = bool(mask & POWER_BITS) and near_power
        margin = 2 if mask is None else 10
        thermal = None
        for sensor in candidates:
            value, crit = temps.get(sensor, (None, None))
            if value is not None and crit and value >= crit - margin:
                thermal = {"sensor": SENSOR_NAMES.get(sensor, sensor), "zuviel": round(value - crit, 1),
                           "temp": value, "max": crit}
                break
        limit = hot_crit or 110
        # 0 = mehr als 10 °C unter der Drossel-Grenze, 1 = Grenze erreicht (der knappste Sensor zählt)
        near = max([(value - (crit - 10)) / 10 for value, crit in temps.values() if value is not None and crit]
                   or [0.0])
        return {
            "name": self.gpu_label,
            "auslastung": round(self.busy),
            "vram": [read_number(f"{dev}/mem_info_vram_used") or 0, read_number(f"{dev}/mem_info_vram_total") or 0],
            "temp": edge if edge is not None else hot,
            "temps": {SENSOR_NAMES.get(k, k): v for k, (v, _) in temps.items()},
            "vram_typ": self.vram_kind,
            "vram_temp": temps.get("mem", (None, None))[0],
            "hitze": max(0.0, min(1.0, ((hot or 0) - (limit - 40)) / 40)),
            "naehe": round(max(0.0, min(1.0, near)), 2),
            "watt": round(watt) if watt else None,
            "watt_max": round(cap) if cap else None,
            "thermisch": thermal,
            "leistung": power,
        }

    def sample_cpu(self, ram):
        with open("/proc/stat") as fh:
            values = [int(v) for v in fh.readline().split()[1:]]
        idle, total = values[3] + values[4], sum(values[:8])
        usage = 0.0
        if self.last_stat and total > self.last_stat[1]:
            usage = 100 * (1 - (idle - self.last_stat[0]) / (total - self.last_stat[1]))
        self.last_stat = (idle, total)

        energy = read_number("/sys/class/powercap/intel-rapl:0/energy_uj", 1e6)
        now = time.monotonic()
        watt = None
        if energy is not None and self.last_energy and now > self.last_energy[1] and energy >= self.last_energy[0]:
            watt = (energy - self.last_energy[0]) / (now - self.last_energy[1])
        self.last_energy = (energy, now) if energy is not None else None

        temps = hwmon_temps(self.cpu_hwmon)
        temp = next((temps[k][0] for k in ("Tctl", "Tdie", "Package id 0") if k in temps),
                    next(iter(temps.values()))[0] if temps else None)
        tjmax = cpu_tjmax(self.cpu_label, temps)
        thermal = None
        if temp is not None and temp >= tjmax - 1:
            thermal = {"sensor": "Kern", "zuviel": round(temp - tjmax, 1), "temp": temp, "max": tjmax}
        try:
            with open("/proc/cpuinfo") as fh:
                mhz = [float(l.split(":")[1]) for l in fh if l.startswith("cpu MHz")]
        except (OSError, ValueError):
            mhz = []
        avg_mhz = sum(mhz) / len(mhz) if mhz else None
        # Leistungsgrenze (PPT/TDC/EDC) meldet Linux beim Ryzen nicht: voll ausgelastet, kühl genug,
        # aber der Takt bleibt deutlich unter dem Höchsttakt – dann bremst die Leistungsgrenze.
        power = bool(usage >= 90 and not thermal and self.max_mhz and avg_mhz and avg_mhz < self.max_mhz * 0.85)
        dimm_temps = [t for t in (read_number(p, 1000) for p in self.ram_sensors) if t is not None]
        return {
            "name": self.cpu_label,
            "auslastung": round(usage),
            "ram": ram,
            "ram_typ": self.ram_kind,
            "ram_temp": max(dimm_temps) if dimm_temps else None,
            "takt": [round(avg_mhz), round(self.max_mhz)] if avg_mhz and self.max_mhz else None,
            "temp": temp,
            "grenze": tjmax,
            "hitze": max(0.0, min(1.0, ((temp or 0) - (tjmax - 30)) / 30)),
            "naehe": round(max(0.0, min(1.0, ((temp or 0) - (tjmax - 10)) / 10)), 2),
            "watt": round(watt) if watt else None,
            "thermisch": thermal,
            "leistung": power,
        }


system_sampler = None
system_sampler_lock = threading.Lock()


def workflow_models(workflow):
    """Anzeigenamen der KI-Modelle, die ein Workflow lädt (Loader-Knoten), z. B. ["FLUX.2 Klein 4B", …]."""
    names = []
    for node in workflow.values():
        for key, value in (node.get("inputs") or {}).items():
            if isinstance(value, str) and value.endswith(MODEL_EXTENSIONS) and key.endswith("name"):
                label = KNOWN_MODELS.get(value, ("", auto_label(value) or value))[1]
                if label not in names:
                    names.append(label)
    return names


def provenance(model, body, workflow):
    """Was in jedes Ergebnis geschrieben wird: Werkzeug bzw. Modell, KI-Modelle, Prompt, Einstellungen."""
    tool = model.rsplit("/tool/", 1)[1] if "/tool/" in model else None
    # rote Fahne: lädt der Workflow ein eingeschränktes Modell, steht das in der Datei (kein Wasserzeichen im Bild)
    fahne = lizenz_fahne.markierung(lizenz_fahne.fuer_workflow(workflow)) if lizenz_fahne else None
    return {
        **({"Lizenz-Fahne": fahne} if fahne else {}),
        "Programm": "KI-Studio, " + ("Labor-PC kiste" if model.startswith("labor/") else "dieser PC"),
        "Werkzeug": TOOLS.get(tool, VIDEO_TOOLS.get(tool, (tool,)))[0] if tool else "Erzeugen",
        "KI-Modelle": workflow_models(workflow),
        "Prompt": str(body.get("_original") or body.get("prompt") or ""),
        **({"Prompt (englisch)": str(body.get("prompt") or "")} if body.get("_original") else {}),
        "Einstellungen": {k: v for k, v in body.items()
                          if k != "prompt" and not k.startswith("_") and not k.endswith(("_url", "_urls"))
                          and v not in (None, "", [])},
        "Erstellt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "Urheber des Studios": URHEBER,
    }


# --- Workflow-Vorschau für ComfyUI („Aktuellen Workflow anzeigen“ im Studio) -------------------
# Die ComfyUI-Erweiterung custom_nodes/ki-studio-workflow fragt jede Sekunde /workflow/aktuell ab und
# lädt den Workflow, sobald sich die Version ändert – es ist immer nur einer zu sehen.

COMFY_ORIGINS = {"http://127.0.0.1:8188", "http://localhost:8188"}
current_workflow = {"version": 0, "titel": "", "workflow": None, "modelle": [], "laeuft": False}
current_workflow_lock = threading.Lock()


def numbered(workflow):
    """Knoten-Namen ("unet", "sampler" …) durch Nummern ersetzen – in fester Reihenfolge, damit Vorschau
    und echter Auftrag dieselben Nummern haben und ComfyUI den laufenden Knoten markieren kann."""
    ids = {key: str(index + 1) for index, key in enumerate(workflow)}

    def link(value):
        if isinstance(value, list) and len(value) == 2 and value[0] in ids and isinstance(value[1], int):
            return [ids[value[0]], value[1]]
        return value
    return {ids[key]: {**node, "inputs": {k: link(v) for k, v in (node.get("inputs") or {}).items()},
                       "_meta": {"title": node.get("_meta", {}).get("title") or node["class_type"]}}
            for key, node in workflow.items()}


def show_workflow(titel, workflow, running):
    with current_workflow_lock:
        current_workflow.update(version=current_workflow["version"] + 1, titel=titel, workflow=workflow,
                                modelle=workflow_models(workflow), laeuft=running)
        if running and workflow is last_sent["workflow"]:
            last_sent["titel"] = titel  # schönerer Titel vom Auftrag selbst (Werkzeug oder Modell)
        return current_workflow["version"]


# --- „ComfyUI-Rohform“ (Werkstatt, obere Leiste): der zuletzt wirklich an ComfyUI gesendete Workflow ------
# comfy() merkt sich jeden angenommenen /prompt; der Klick legt ihn als „aktuellen Workflow“ hin, und das
# ComfyUI-Fenster (?kistudio) zeigt ihn als Graph – genau so, wie er an ComfyUI ging.
last_sent = {"titel": "", "workflow": None, "zeit": 0.0}


def remember_sent(workflow):
    if not isinstance(workflow, dict) or not workflow:
        return
    try:
        shown = numbered(workflow)  # schon nummeriert bleibt gleich; sonst Nummern statt Namen für ComfyUI
        titel = (workflow_models(shown) or ["ComfyUI-Auftrag"])[0]
    except (AttributeError, KeyError, TypeError):
        return
    with current_workflow_lock:
        last_sent.update(titel=titel, workflow=workflow if shown == workflow else shown, zeit=time.time())


def show_last_sent():
    with current_workflow_lock:
        workflow, titel, zeit = last_sent["workflow"], last_sent["titel"], last_sent["zeit"]
    if not workflow:
        raise ValueError("Seit dem Start der Brücke ging noch kein Auftrag an ComfyUI – starte zuerst einen Ablauf.")
    version = show_workflow(titel, workflow, running=True)
    return {"version": version, "titel": titel, "zeit": zeit, "knoten": len(workflow)}


def preview_workflow(model, body):
    """Workflow für die aktuelle Auswahl im Studio bauen, ohne ihn zu starten. Fehlt noch ein Prompt
    oder Bild, stehen Platzhalter darin."""
    build = workflow_builder(model)
    if not build:
        raise ValueError("Für dieses Modell gibt es keinen ComfyUI-Workflow.")
    body = dict(body or {}, _vorschau=True)
    if not str(body.get("prompt") or "").strip():
        body["prompt"] = "(hier steht dein Prompt)"
    if "/tool/" in model:
        body.setdefault("source_image_url", None)
        body["source_image_url"] = body["source_image_url"] or PREVIEW_IMAGE + "(dein Bild).png"
        refs = [u for u in body.get("reference_image_urls") or [] if u]
        body["reference_image_urls"] = refs or [PREVIEW_IMAGE + "(deine Vorlage).png"]
    workflow = numbered(build(body))
    tool = model.rsplit("/tool/", 1)[1] if "/tool/" in model else None
    titel = TOOLS.get(tool, (None,))[0] if tool else (workflow_models(workflow) or [model])[0]
    version = show_workflow(titel, workflow, running=False)
    return {"version": version, "titel": titel, "modelle": workflow_models(workflow), "workflow": workflow}


WORKFLOW_DIR = os.path.join(RESULTS_DIR, "KI-Workflows")


def save_workflow(reveal):
    """Den aktuellen Workflow als ComfyUI-Datei ablegen (Ergebnisse/KI-Workflows/<Titel>.json, je Titel
    immer der neueste) und auf Wunsch im Dateimanager zeigen. ComfyUI öffnet die Datei per Ziehen."""
    with current_workflow_lock:
        workflow, titel = current_workflow["workflow"], current_workflow["titel"]
    if not workflow:
        raise ValueError("Noch kein Workflow – öffne zuerst die Workflow-Ansicht im Studio.")
    os.makedirs(WORKFLOW_DIR, exist_ok=True)
    path = os.path.join(WORKFLOW_DIR, (safe_name(titel, 60) or "Workflow") + ".json")
    write_json(path, workflow)
    if reveal:
        show_in_file_manager(path)
    return {"pfad": path.replace(os.path.expanduser("~"), "~", 1)}


def show_in_file_manager(path, folder=False):
    """Dateimanager (Nemo) öffnen: eine Datei markiert in ihrem Ordner, oder einen Ordner selbst."""
    uri = "file://" + urllib.request.pathname2url(path)
    method = "ShowFolders" if folder else "ShowItems"
    subprocess.Popen(["gdbus", "call", "--session", "--dest", "org.freedesktop.FileManager1",
                      "--object-path", "/org/freedesktop/FileManager1",
                      "--method", f"org.freedesktop.FileManager1.{method}", f"['{uri}']", ""],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


SETTING_LABELS = {"resolution": "Auflösung (gewählt)", "aspect_ratio": "Seitenverhältnis", "factor": "Faktor",
                  "style": "Hochskalier-Stil", "modell": "KI-Modell", "steps": "Schritte (gewählt)",
                  "cfg": "CFG (gewählt)", "sampler": "Sampler (gewählt)", "scheduler": "Scheduler (gewählt)",
                  "shift": "Shift (gewählt)", "duration": "Dauer", "fps": "Bilder pro Sekunde",
                  "seed": "Seed (fest gewählt)", "naehe": "Nähe zur 3D-Ansicht",
                  "transparent": "Durchsichtiger Hintergrund (RGBA)"}


RESULT_TIMES = os.path.join(STUDIO_DIR, "rechenzeiten.json")
result_times_lock = threading.Lock()


def remember_result_time(entry, seconds):
    """Wie lange ein Ergebnis gerechnet hat – für „Dauer“ in der Großansicht im Studio."""
    with result_times_lock:
        try:
            with open(RESULT_TIMES, encoding="utf-8") as fh:
                times = json.load(fh)
        except (OSError, ValueError):
            times = {}
        for node in (entry.get("outputs") or {}).values():
            for items in node.values():
                for item in items if isinstance(items, list) else []:
                    if isinstance(item, dict) and item.get("filename"):
                        times[os.path.join(item.get("subfolder") or "", item["filename"])] = round(seconds, 1)
        write_json(RESULT_TIMES, dict(list(times.items())[-5000:]))


def result_time(path):
    try:
        with open(RESULT_TIMES, encoding="utf-8") as fh:
            seconds = json.load(fh).get(os.path.relpath(path, OUTPUT_DIR))
    except (OSError, ValueError):
        return None
    if seconds is None:
        return None
    minutes, rest = divmod(round(seconds), 60)
    return f"{minutes}:{rest:02d} min" if minutes else f"{rest} s"


def result_info(url):
    """Alles, was in einem Ergebnis steckt – für die Großansicht im Studio: Herkunft (KI-Studio) und die
    tatsächlich benutzten Werte aus dem Workflow (Seed, Schritte, Sampler …) plus die echte Bildgröße."""
    path = url_to_path(url)
    if not path:
        raise ValueError("Diese Datei gibt es nicht (mehr).")
    rows = []

    def add(label, value):
        if value not in (None, "", [], {}):
            rows.append({"label": label, "wert": str(value)})
    if lizenz_fahne:  # rote Fahne zuerst: aus den Metadaten, dem Workflow in der Datei oder ihrem Namen
        fahne, _beleg = lizenz_fahne.fuer_datei(path)
        add("Lizenz", lizenz_fahne.fahnen_text(fahne))
    add("Dauer", result_time(path))
    try:
        from PIL import Image
        with Image.open(path) as im:
            meta, size = dict(im.info), im.size
    except (OSError, ImportError):
        return {"zeilen": rows}
    try:
        ki = json.loads(meta.get("KI-Studio") or "{}")
        workflow = json.loads(meta.get("prompt") or "{}")
    except ValueError:
        ki, workflow = {}, {}
    settings = dict(ki.get("Einstellungen") or {})
    if ki.get("Werkzeug") and ki["Werkzeug"] != "Erzeugen":
        add("Werkzeug", ki["Werkzeug"])
    add("KI-Modelle", ", ".join(ki.get("KI-Modelle") or []))
    add("Prompt an das Modell", ki.get("Prompt (englisch)") or settings.pop("Anweisung (englisch)", None))
    tech = {}
    for node in workflow.values():
        kind, inputs = node.get("class_type"), node.get("inputs") or {}
        plain = {k: v for k, v in inputs.items() if not isinstance(v, list)}
        if kind in ("KSampler", "KSamplerAdvanced"):
            tech.update({"Seed": plain.get("seed", plain.get("noise_seed")), "Schritte": plain.get("steps"),
                         "Sampler": plain.get("sampler_name"), "Scheduler": plain.get("scheduler"),
                         "CFG": plain.get("cfg"), "Denoise": plain.get("denoise")})
        elif kind == "RandomNoise":
            tech["Seed"] = plain.get("noise_seed")
        elif kind == "KSamplerSelect":
            tech["Sampler"] = plain.get("sampler_name")
        elif kind in ("Flux2Scheduler", "BasicScheduler"):
            tech["Schritte"] = plain.get("steps")
            tech.setdefault("Scheduler", plain.get("scheduler"))
        elif kind == "CFGGuider":
            tech["CFG"] = plain.get("cfg")
        elif kind.startswith("ModelSampling") and "shift" in plain:
            tech["Shift"] = plain.get("shift")
        elif kind == "ImageScaleBy":
            tech["Vergrößert um"] = f"{plain.get('scale_by')} ×"
        elif kind == "ImageScaleToTotalPixels" and "megapixels" in plain:
            tech.setdefault("Eingabebild skaliert auf", f"{plain['megapixels']} MP")
    if tech.get("Denoise") == 1 or tech.get("Denoise") == 1.0:
        tech.pop("Denoise")
    for label, value in tech.items():
        add(label, value)
    add("Größe", f"{size[0]} × {size[1]} Pixel ({size[0] * size[1] / 1e6:.1f} MP)")
    # gewählte Werte, die oben schon als tatsächlich benutzte stehen, nicht doppelt zeigen
    used = {"steps": "Schritte", "cfg": "CFG", "sampler": "Sampler", "scheduler": "Scheduler", "shift": "Shift"}
    for key, value in settings.items():
        if used.get(key) not in tech:
            add(SETTING_LABELS.get(key, key), value)
    add("Erstellt", ki.get("Erstellt"))
    add("Gerechnet auf", ki.get("Programm"))
    return {"zeilen": rows}


def show_result(url):
    """„Im Ordner zeigen“ an einem Bild im Studio: den Dateimanager dort öffnen, wo es unter Ergebnisse
    liegt (Hauptordner, z. B. KI-Bilder/), das Bild markiert; sonst in ComfyUIs output-Ordner."""
    source = url_to_path(url)
    if not source:
        raise ValueError("Diese Datei gibt es nicht (mehr).")
    with state_lock:
        paths = result_paths(load_state())
    target = next((path for path, src in paths.items() if src == source and os.path.exists(path)), source)
    show_in_file_manager(target)
    return {"pfad": target.replace(os.path.expanduser("~"), "~", 1)}


# Sofort-Aufträge der Fashion-Werkstatt (Stoff-Steckbrief, Anprobe-Text, Mappe) laufen in der HTTP-Anfrage selbst.
# Schickt das Studio eine eigene Kennung mit („auftrag“), bricht POST /requests/<auftrag>/cancel sie ab: Gemma wird
# gestreamt und zwischen den Blöcken geprüft (Verbindung schließen hält auch Ollama an), Chrome wird beendet.
text_jobs = {}  # Kennung aus dem Studio → {"prozess": Popen oder None}
text_jobs_lock = threading.Lock()


def text_job_start(data):
    """Kennung des Auftrags aus der Anfrage merken (None ohne gültige Kennung – dann ist er nicht abbrechbar)."""
    job_id = str((data or {}).get("auftrag") or "")
    if not re.fullmatch(r"[0-9A-Za-z_-]{1,80}", job_id):
        return None
    with text_jobs_lock:
        text_jobs[job_id] = {"prozess": None}
        canceled.discard(job_id)  # die Kennung ist je Aufruf neu; ein alter Abbruch gilt nicht für den neuen
    return job_id


def text_job_end(job_id):
    if job_id:
        with text_jobs_lock:
            text_jobs.pop(job_id, None)


def text_job_check(job_id):
    if job_id and job_id in canceled:
        raise ValueError("Abgebrochen.")


def cancel_text_job(job_id):
    """Für POST /requests/<id>/cancel: True, wenn es ein laufender Sofort-Auftrag war."""
    import signal
    with text_jobs_lock:
        job = text_jobs.get(job_id)
        if job is None:
            return False
        canceled.add(job_id)
        proc = job.get("prozess")
    if proc and proc.poll() is None:  # Chrome samt Unterprozessen (eigene Prozessgruppe)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    return True


def gemma_chat(body, job_id, timeout, stop=None):
    """Ollama /api/chat gestreamt; gibt den Text der Antwort zurück. Mit job_id (oder stop: threading.Event)
    zwischen den Blöcken auf Abbruch prüfen – dann wird die Verbindung geschlossen, und Ollama hört auf zu rechnen."""
    req = urllib.request.Request(OLLAMA + "/api/chat", data=json.dumps(dict(body, stream=True)).encode(),
                                 headers={"Content-Type": "application/json"})
    chunks = []
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        for line in resp:
            text_job_check(job_id)
            if stop is not None and stop.is_set():
                raise ValueError("abgebrochen")
            if not line.strip():
                continue
            data = json.loads(line)
            if data.get("error"):
                raise ValueError(str(data["error"])[:300])
            chunks.append((data.get("message") or {}).get("content", ""))
            if data.get("done"):
                break
    text_job_check(job_id)
    return "".join(chunks)


def wait_for_chatgarment(job_id):
    while render_running.get("model") == "chatgarment":  # das 7B-Modell braucht die ganze Karte
        text_job_check(job_id)
        time.sleep(1)


FABRIC_SYSTEM = (
    "Du bist Schneidermeisterin und Textilfachfrau. Du bekommst ein Foto mit Kleidung. Beschreibe jedes "
    "sichtbare Kleidungsstück so, dass eine Schneiderei es nachnähen kann: Material und Webart (so gut es "
    "auf dem Foto erkennbar ist), Stoffgewicht, Dehnbarkeit, Farbe (in „farbe“ der Name, z. B. Dunkelmarineblau; "
    "in „farbcode“ nur der Hex-Code so, wie der Stoff auf dem Foto wirklich aussieht: der Mittelton einer normal "
    "beleuchteten Stelle, keine HTML-Standardfarbe wie #000080, #191970 oder #D2B48C; echte Stoffe sind gedeckt, "
    "Navy-Wolle etwa #1c2236), Verschlüsse, Nähte "
    "und Details, die Schnittteile mit Anzahl und welcher Stoff (Oberstoff, Futter, Einlage, Bündchen …) "
    "für welches Teil gebraucht wird, einen geschätzten Stoffbedarf für Größe M bei 140 cm Stoffbreite und "
    "Nähhinweise. Was man auf dem Foto nicht sicher sieht, kennzeichnest du als Schätzung. Antworte auf "
    "Deutsch und nur mit dem verlangten JSON.")
FABRIC_SCHEMA = {
    "type": "object", "required": ["teile", "hinweis"],
    "properties": {
        "hinweis": {"type": "string"},
        "teile": {"type": "array", "items": {
            "type": "object",
            "required": ["name", "oberstoff", "webart", "gewicht", "dehnbar", "farbe", "farbcode",
                         "verschluesse", "details", "schnittteile", "stoffbedarf", "naehhinweise"],
            "properties": {
                "name": {"type": "string"}, "oberstoff": {"type": "string"}, "webart": {"type": "string"},
                "gewicht": {"type": "string"}, "dehnbar": {"type": "string"}, "farbe": {"type": "string"},
                "farbcode": {"type": "string"}, "verschluesse": {"type": "string"},
                "details": {"type": "string"}, "stoffbedarf": {"type": "string"},
                "naehhinweise": {"type": "string"},
                "schnittteile": {"type": "array", "items": {
                    "type": "object", "required": ["teil", "anzahl", "stoff"],
                    "properties": {"teil": {"type": "string"}, "anzahl": {"type": "integer"},
                                   "stoff": {"type": "string"}}}},
            }}},
    },
}


def fabric_profile(url, job_id=None):
    """Fashion-Werkstatt, Baustein „Stoff-Steckbrief“: Gemma 4 sieht sich das Bild an und beschreibt jedes
    Kleidungsstück für die Schneiderei – Stoff, Gewicht, Schnittteile und welcher Stoff wohin gehört.
    Alles aus einem Foto geschätzt, nicht gemessen."""
    path = url_to_path(url)
    if not path:
        raise ValueError("Dieses Bild gibt es nicht (mehr).")
    from PIL import Image
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((1024, 1024))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=90)
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()  # Platz für das Sprachmodell; die Bildmodelle lädt ComfyUI beim nächsten Bild neu
    text_job_check(job_id)
    started = time.time()
    # gleich wieder entladen: danach rechnet meist ComfyUI oder ChatGarment und braucht die Karte
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False,
            "format": FABRIC_SCHEMA, "options": {"temperature": 0.2, "num_predict": 3000},
            "messages": [{"role": "system", "content": FABRIC_SYSTEM},
                         {"role": "user", "content": "Erstelle den Stoff-Steckbrief für dieses Foto.",
                          "images": [base64.b64encode(buf.getvalue()).decode()]}]}
    try:
        content = gemma_chat(body, job_id, timeout=300)
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException) as error:
        raise ValueError(f"Gemma 4 (Ollama) antwortet nicht: {error}")
    try:
        answer = json.loads(content)
        if not isinstance(answer, dict):
            raise ValueError
    except ValueError:
        raise ValueError("Gemma 4 hat keinen lesbaren Steckbrief geliefert – bitte noch einmal versuchen.")
    for teil in answer.get("teile") or []:
        # Gemma vertauscht die beiden Felder gelegentlich – das Studio liest den Code nur aus „farbcode“
        if not re.search(r"#[0-9a-fA-F]{6}", str(teil.get("farbcode"))) and re.search(r"#[0-9a-fA-F]{6}",
                                                                                     str(teil.get("farbe"))):
            teil["farbe"], teil["farbcode"] = teil.get("farbcode"), teil.get("farbe")
    print(f"[bruecke] Stoff-Steckbrief: {len(answer.get('teile') or [])} Teile in "
          f"{time.time() - started:.0f} s", flush=True)
    return {**answer, "modell": REWRITE_MODEL, "sekunden": round(time.time() - started, 1)}


# Baustein „Anprobe“: Das kleine Bildmodell (FLUX.2 Klein) hält sich an konkrete Namen („er behält seine
# dunkelblaue Jeans“), aber nicht an allgemeine Regeln – Wörter wie „Rock“ malt es sogar ins Bild. Darum sieht
# sich Gemma 4 vorher beide Bilder an und benennt, was ersetzt wird und was bleibt.
TRYON_SYSTEM = (
    "You prepare an instruction for an AI image editor that dresses a person in a new garment. Image 1 shows "
    "the person, image 2 the new garment (often a webshop photo). Look closely and answer in English. Every "
    "answer is a short noun phrase with color and length – never a sentence, never a verb like 'replace'. "
    "Outerwear (jacket, blazer, coat) only takes the place of outerwear: if the person wears none, the new "
    "one goes on top of the outfit and replaces nothing. A top takes the place of a top, trousers of trousers "
    "or a skirt, a dress of the whole outfit.")
TRYON_SCHEMA = {
    "type": "object", "required": ["neu", "ersetzt", "bleibt", "laenger"],
    "properties": {
        "neu": {"type": "string", "description": "the garment of image 2, e.g. 'a cream linen blazer'"},
        "ersetzt": {"type": "string", "description": "the garment of image 1 it takes the place of (same "
                    "kind), with possessive, e.g. 'her long red coat' – or 'nothing' if the new garment is worn "
                    "over the outfit"},
        "bleibt": {"type": "string", "description": "every visible garment and the shoes of image 1 that "
                   "stay, with possessive, color and length, e.g. 'her yellow sweater, her long dark green midi "
                   "skirt and her white sneakers' – garments only, never the person or the body"},
        "laenger": {"type": "boolean", "description": "true if the replaced garment reaches further down the "
                    "body than the new one (e.g. a long coat replaced by a short jacket); false when "
                    "nothing is replaced"}}}


def tryon_instruction(data, job_id=None):
    """Die Anweisung für die Anprobe mit konkreten Namen – oder ein Fehler, dann nimmt das Studio seine
    allgemeine Anweisung."""
    images = []
    for key in ("person", "kleidung"):
        path = url_to_path(data.get(key))
        if not path:
            raise ValueError("Für die Anprobe fehlt ein Bild.")
        from PIL import Image
        with Image.open(path) as im:
            im = im.convert("RGB")
            im.thumbnail((768, 768))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=88)
        images.append(base64.b64encode(buf.getvalue()).decode())
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    started = time.time()
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False, "format": TRYON_SCHEMA,
            "options": {"temperature": 0.1, "num_predict": 400},
            "messages": [{"role": "system", "content": TRYON_SYSTEM},
                         {"role": "user", "content": "Image 1 is the person, image 2 the new garment.",
                          "images": images}]}
    try:
        facts = json.loads(gemma_chat(body, job_id, timeout=180))
        neu, ersetzt, bleibt = (str(facts[k]).strip().rstrip(".") for k in ("neu", "ersetzt", "bleibt"))
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError, KeyError,
            TypeError) as error:
        text_job_check(job_id)  # abgebrochen: nicht als „konnte nicht beschreiben“ melden
        raise ValueError(f"Gemma 4 konnte die Bilder nicht beschreiben: {error}")
    replaced = bool(ersetzt) and ersetzt.lower() not in ("nothing", "none", "-") and \
        not ersetzt.lower().startswith(("replace", "nothing"))
    text = (f"The person from image 1 now wears {neu} from image 2" + (f" instead of {ersetzt}" if replaced
                                                                         else " over the outfit")
            + ". Reproduce it faithfully – same cut, length, color, fabric, pattern and details – fitted naturally "
            "to the body with realistic folds.")
    if replaced:
        text += f" Nothing of {ersetzt} remains visible."
    if replaced and (facts.get("laenger") is True or re.search(r"\b(long|coat|dress|trench|parka)\b", ersetzt.lower())):
        text += f" Below the new garment, show {bleibt} continuing naturally where {ersetzt} used to cover them."
    if bleibt:
        text += f" The person keeps {bleibt} exactly as in image 1 – same length, same color."
    text += " Keep the face, hair, body, pose, lighting and background of image 1."
    print(f"[bruecke] Anprobe-Anweisung in {time.time() - started:.0f} s: {text}", flush=True)
    return {"anweisung": text, "fakten": facts, "sekunden": round(time.time() - started, 1)}


# Fashion-Werkstatt, Sammelordner „Beschreiben“: Gemma macht aus einer oft knappen, lockeren Beschreibung eine gute
# Bildbeschreibung für Krea 2 – wie frei, sagt der Regler „Nähe zum Text“ (0 = frei ausschmücken, 1 = nur die eigenen
# Worte). Deutsch für den Baustein (zum Nachlesen), Englisch fürs Bildmodell.
DESCRIBE_WHAT = {
    "raum": "a room or place with its furniture and objects – the empty set of a fashion photo shoot, no people in it",
    "kleidung": "a garment or outfit shown on its own, like a product photo on a plain light background, no person",
    "person": "one adult model for a fashion shoot: full body, standing in a relaxed neutral pose, plain light "
              "studio background",
    "frei": "whatever the user describes, as one clear photo",
}
DESCRIBE_FREEDOM = [  # (bis unter diese Nähe, Anweisung) – ab 0,9 nur übersetzen
    (0.3, "Be creative: build a complete, vivid picture around the idea – add a fitting style, materials, colours, "
          "light, camera angle and mood."),
    (0.65, "Keep everything the user says and add the missing details a good photo needs – materials, colours, light, "
           "camera angle – in the user's spirit, nothing that contradicts it."),
    (0.9, "Stay very close to the user's words: fix spelling and unclear wording, add only light and photo quality, "
          "invent nothing else."),
]
DESCRIBE_SCHEMA = {
    "type": "object", "required": ["deutsch", "englisch"],
    "properties": {
        "deutsch": {"type": "string", "description": "the improved description in natural German, 1 to 3 sentences"},
        "englisch": {"type": "string", "description": "the same as one English prompt for a photorealistic image "
                     "model"}}}


def describe_picture(data, job_id=None):
    """Sammelordner „Beschreiben“: die Beschreibung verbessert ({deutsch, englisch}). Ohne Gemma bleibt der Text
    und wird nur übersetzt – das Bild entsteht trotzdem."""
    text = re.sub(r"\s+", " ", str(data.get("text") or "")).strip()[:2000]
    if not text:
        raise ValueError("Bitte zuerst beschreiben, was auf dem Bild sein soll.")
    rolle = str(data.get("rolle") or "frei")
    what = DESCRIBE_WHAT.get(rolle, DESCRIBE_WHAT["frei"])
    try:
        naehe = min(1.0, max(0.0, float(data.get("naehe", 0.5))))
    except (TypeError, ValueError):
        naehe = 0.5
    freedom = next((rule for limit, rule in DESCRIBE_FREEDOM if naehe < limit), None)
    fuer = "Fashion-Werkstatt: " + {"raum": "Raum & Dinge", "kleidung": "Kleidung", "person": "Model"}.get(rolle, "Bild")
    if freedom is None:  # „wörtlich“: nur übersetzen
        return {"deutsch": text, "englisch": english_instruction("erzeugen", text, fuer), "verbessert": False}
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    started = time.time()
    system = (f"You write prompts for a photorealistic image model. The user describes, casually and often in German "
              f"with typos, {what}. {freedom} The picture must show {what}. Never add text, logos or watermarks. "
              "Colloquial German: 'son'/'sone' means 'so ein'/'so eine' (a), 'n' means 'ein'. Answer only with "
              "the JSON: 'deutsch' is the improved description in natural German sentences (no keyword lists like "
              "'8k' or 'hochauflösend'), 'englisch' the same as one English image prompt.")
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": 0, "think": False, "format": DESCRIBE_SCHEMA,
            "options": {"temperature": 0.2 if naehe >= 0.65 else 0.6, "num_predict": 500},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": text}]}
    try:
        answer = json.loads(gemma_chat(body, job_id, timeout=180))
        deutsch, englisch = (re.sub(r"\s+", " ", str(answer[k])).strip() for k in ("deutsch", "englisch"))
        if not deutsch or not englisch:
            raise ValueError("leere Antwort")
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError, KeyError,
            TypeError) as error:
        text_job_check(job_id)  # abgebrochen: das melden, nicht still weitermachen
        print(f"[bruecke] Beschreibung nicht verbessert: {error}", flush=True)
        return {"deutsch": text, "englisch": english_instruction("erzeugen", text, fuer), "verbessert": False,
                "hinweis": "Gemma 4 war nicht erreichbar – deine Beschreibung wurde nur übersetzt."}
    seconds = time.time() - started
    print(f"[bruecke] Beschreibung ({rolle}, Nähe {naehe:.2f}) in {seconds:.0f} s: {englisch}", flush=True)
    log_translation(fuer, text, englisch, REWRITE_MODEL, seconds)
    return {"deutsch": deutsch, "englisch": englisch, "verbessert": True, "sekunden": round(seconds, 1)}


def suggest_description(data, job_id=None):
    """Sammelordner „Beschreiben“: ein frischer Beispieltext zum Übernehmen (Gemma 4, Deutsch, immer anders).
    „vorher“: was schon vorgeschlagen wurde – damit nicht zweimal dasselbe kommt."""
    rolle = str(data.get("rolle") or "frei")
    what = DESCRIBE_WHAT.get(rolle, DESCRIBE_WHAT["frei"])
    before = [re.sub(r"\s+", " ", str(x))[:160] for x in (data.get("vorher") or [])[-5:] if isinstance(x, str)]
    thema = re.sub(r"\s+", " ", str(data.get("thema") or "")).strip()[:800]
    if thema:  # Prompt-Feld eines Bausteins: was hineingehört, sagt das Studio
        return suggest_block_prompt(thema, before, bool(data.get("liste")), job_id)
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    system = (f"You invent one short, concrete idea for a fashion photo shoot: {what}. Write it in German as one or two "
              "plain sentences with specific details (materials, colours, style), the way a person would describe it "
              "in a text field – no title, no quotes, no list, no English. Be varied and surprising. "
              + (f"Do not repeat these earlier ideas: {' | '.join(before)}. " if before else "")
              + "Answer with the German text only.")
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": "30s", "think": False,
            "options": {"temperature": 1.0, "top_p": 0.95, "num_predict": 120, "seed": random.randrange(2 ** 31)},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": "Ein neuer Vorschlag."}]}
    try:
        text = gemma_chat(body, job_id, timeout=180)
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError) as error:
        text_job_check(job_id)
        raise ValueError(f"Gemma 4 konnte keinen Vorschlag machen: {error}")
    text = re.sub(r"\s+", " ", text).strip().strip('"„“').strip()[:300]
    if not text:
        raise ValueError("Gemma 4 hat nichts geantwortet.")
    return {"text": text}


def suggest_block_prompt(thema, before, liste, job_id=None):
    """Kreis-Knopf im Prompt-Feld eines Werkstatt-Bausteins: ein zufälliger Prompt, der zum Baustein passt
    (`thema`, Englisch). „thema“: True in der Antwort sagt dem Studio, dass die Brücke das Thema kennt."""
    wait_for_chatgarment(job_id)
    if comfy_idle_to_free():
        free_comfy_vram()
    text_job_check(job_id)
    shape = ("Write 3 to 5 short lines, one item per line, no numbers or bullets."
             if liste else "Write it as one to three plain sentences.")
    system = (f"You write one random, concrete prompt for a text field of an AI image workflow. The field is for: "
              f"{thema} Write it in German, the way a person would type it into the field – no title, no quotes, "
              f"no English. {shape} Be varied and surprising. {TASTEFUL} "
              + (f"Do not repeat these earlier ones: {' | '.join(before)}. " if before else "")
              + "Answer with the German text only.")
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": "30s", "think": False,
            "options": {"temperature": 1.0, "top_p": 0.95, "num_predict": 260, "seed": random.randrange(2 ** 31)},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": "Ein neuer Vorschlag."}]}
    try:
        text = gemma_chat(body, job_id, timeout=180)
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError) as error:
        text_job_check(job_id)
        raise ValueError(f"Gemma 4 konnte keinen Vorschlag machen: {error}")
    if liste:
        lines = (re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip().strip('"„“') for line in text.splitlines())
        text = "\n".join(line for line in lines if line)[:600]
    else:
        text = re.sub(r"\s+", " ", text).strip().strip('"„“').strip()[:600]
    if not text:
        raise ValueError("Gemma 4 hat nichts geantwortet.")
    return {"text": text, "thema": True}


# 3D-Ansicht veredeln: Gemma sagt in einem Satz, wie die Person in der 3D-Ansicht steht und welcher Ausschnitt es
# ist. Aussehen, Haare und Kleidung bleiben weg – die kommen aus den Vorlagen und dürfen nicht dagegen arbeiten.
VIEW_SYSTEM = (
    "You look at a picture rendered by a 3D program. An AI will turn it into a photo and must keep exactly this view. "
    "Answer with ONE short English phrase of at most 18 words, nothing else: what is shown (a woman, a man, a person, "
    "a garment, a product, a room …), which way the person faces relative to the camera (facing the camera / in left "
    "or right profile / three-quarter view from the front / three-quarter view from behind / seen from behind, "
    "turned away from the camera) and the framing (full body / from the knees up / from the hips up / head and "
    "shoulders / close-up of a detail). Never describe looks, hair, skin, glasses, clothing or colours.")
view_notes = {}  # (Pfad, Änderungszeit) -> Satz – solange die Brücke läuft


def view_note(path, job_id=None, cached_only=False):
    """Der Satz zur Ansicht eines Bilds (Gemma 4), sonst "" – ohne Gemma wird eben ohne ihn veredelt."""
    try:
        key = (path, os.path.getmtime(path))
    except OSError:
        return ""
    if key in view_notes or cached_only:
        return view_notes.get(key, "")
    from PIL import Image
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((768, 768))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=88)
    body = {"model": REWRITE_MODEL, "stream": False, "keep_alive": "30s", "think": False,
            "options": {"temperature": 0.1, "num_predict": 60},
            "messages": [{"role": "system", "content": VIEW_SYSTEM},
                         {"role": "user", "content": "Describe this view.",
                          "images": [base64.b64encode(buf.getvalue()).decode()]}]}
    try:
        note = gemma_chat(body, job_id, timeout=180)
    except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, ValueError) as error:
        text_job_check(job_id)  # abgebrochen: das melden, nicht still ohne Satz weitermachen
        print(f"[bruecke] Ansicht nicht beschrieben: {error}", flush=True)
        return ""
    note = re.sub(r"\s+", " ", note).strip().strip('"„“').rstrip(".")[:200]
    if note:
        view_notes[key] = note
        print(f"[bruecke] Ansicht {os.path.basename(path)}: {note}", flush=True)
    return note


def describe_views(data, job_id=None):
    """Fotoserie: Gemma beschreibt vorab jede 3D-Ansicht. Während der Serie muss es dann nicht mehr zwischen die
    Bilder – die Brücke lädt vor jedem Bild die Grafikkarte neu, Gemma dazwischen kostete jedes Mal Zeit."""
    paths = [path for path in (url_to_path(url) for url in (data.get("urls") or [])[:60] if isinstance(url, str))
             if path]
    if comfy_idle_to_free():
        free_comfy_vram()
    notes = [view_note(path, job_id) for path in paths]
    free_ollama_vram()
    return {"notizen": notes}


# Nur diese Ordner darf das Studio öffnen lassen („Modellordner öffnen“ in der Modellliste).
MODEL_FOLDERS = {"image": "Bild", "video": "Video", "code": "Code & Sprache", "vocals": "Vocals", "3d": "3D",
                 "musik": "Musik"}


def open_models_folder(surface):
    folder = os.path.join(MODELS_DIR, MODEL_FOLDERS.get(str(surface), ""))
    if not os.path.isdir(folder):
        folder = MODELS_DIR
    show_in_file_manager(folder, folder=True)
    return {"pfad": folder.replace(os.path.expanduser("~"), "~", 1)}


def local_system():
    """Werte dieses PCs fürs Studio: Grafikkarte (die mit dem meisten Speicher), Prozessor, RAM – mit
    Temperaturen und Drosselgründen. Gemessen wird im Hintergrund, die Antwort kommt sofort."""
    global system_sampler
    with system_sampler_lock:
        if system_sampler is None:
            system_sampler = SystemSampler()
    idle = time.time() - system_sampler.last_read > 5
    system_sampler.last_read = time.time()
    if idle:  # nach einer Pause einmal frisch messen, statt alte Werte zu liefern
        try:
            system_sampler.sample()
        except Exception as error:  # noqa: BLE001 – ein kaputter Sensor darf die Brücke nicht stören
            print("Systemwerte:", error, file=sys.stderr)
    with system_sampler.lock:
        data = dict(system_sampler.data)
    return {**data, "comfy": comfy_reachable()}


comfy_seen = {"zeit": 0.0, "laeuft": False}


def comfy_reachable():
    """Läuft ComfyUI? Für die PC-Anzeige unten in der Seitenleiste – höchstens alle 4 s wirklich gefragt."""
    if time.time() - comfy_seen["zeit"] > 4:
        try:
            with urllib.request.urlopen(f"{COMFY}/system_stats", timeout=1.5) as resp:
                comfy_seen["laeuft"] = resp.status == 200
        except (OSError, ValueError):
            comfy_seen["laeuft"] = False
        comfy_seen["zeit"] = time.time()
    return comfy_seen["laeuft"]


# --- Leerlauf: ohne offene Oberfläche darf ComfyUI schlafen ------------------------------------------------
# Die Studio-Seite meldet sich jede Minute (/local/lebenszeichen), die ComfyUI-Seite fragt jede Sekunde nach dem
# aktuellen Workflow. Das ComfyUI-Symbol im Infobereich (comfyui-tray.py) fragt /local/leerlauf und beendet
# ComfyUI nach 15 Minuten ohne Lebenszeichen, wenn nichts mehr rechnet; meldet sich die Seite wieder, startet es neu.
lebenszeichen = {"zeit": time.time()}
TRAY = os.path.join(STUDIO_DIR, "comfyui-tray.py")
TRAY_LOCK = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), "comfyui-tray.lock")
tray_tried = {"zeit": 0.0}


def tray_running():
    """Läuft das ComfyUI-Symbol? Seine Sperrdatei (QLockFile) nennt in der ersten Zeile seine Prozessnummer."""
    try:
        with open(TRAY_LOCK) as fh:
            pid = fh.readline().strip()
        with open(f"/proc/{pid}/cmdline", "rb") as fh:
            return b"comfyui-tray.py" in fh.read()
    except (OSError, ValueError):
        return False


def life_sign():
    lebenszeichen["zeit"] = time.time()
    # Wurde ComfyUI samt Symbol ganz beendet, startet das offene Studio es wieder – still, ohne Ladefenster und
    # ohne neuen Browser-Tab; höchstens einmal pro Minute versuchen
    if KI_KISTE:  # kein Tray auf kiste: ComfyUI ist der Dienst ki-comfyui
        kiste_comfy_starten()
        return
    if ON_KISTE or time.time() - tray_tried["zeit"] < 60 or tray_running():
        return
    tray_tried["zeit"] = time.time()
    print("[bruecke] Studio ist offen, ComfyUI aber ganz beendet – starte das ComfyUI-Symbol", flush=True)
    subprocess.Popen(["python3", "-I", TRAY, "--autostart"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     stdin=subprocess.DEVNULL, start_new_session=True)


kiste_gestartet = {"zeit": 0.0}
# so viel Grafikspeicher brauchen die großen Modelle auf kiste (GB, mit etwas Luft)
# MiniMax H3: 40 statt 44 (09.12.2026, Hendriks Ja) – gemessen ~41 GB Spitze, ComfyUI lagert aus; mit 44 + 1,5 GB Luft
# startete H3 auf der 45-GB-Karte nie, sobald andere 0,8 GB belegen.
KISTE_BEDARF_GB = {"labor/flux2-dev": 38, "labor/wan-2.2-14b": 30, "labor/ltx-2.5": 34, "labor/minimax-h3": 40,
                   # gemessen 21.11.2026: Video freistellen (BiRefNet) 8,3 GB, Schärfer (SeedVR2, 5 s → 1080p) 24 GB
                   "labor/tool/video-freistellen": 10, "labor/tool/schaerfer": 26}


def kiste_comfy_starten():
    """kiste: den ComfyUI-Dienst anstoßen, falls er nicht läuft (höchstens einmal pro Minute)."""
    if time.time() - kiste_gestartet["zeit"] < 60:
        return
    kiste_gestartet["zeit"] = time.time()
    try:
        if subprocess.run(["systemctl", "--user", "is-active", "--quiet", "ki-comfyui"], timeout=10).returncode:
            print("[bruecke] ComfyUI-Dienst läuft nicht – starte ki-comfyui", flush=True)
            subprocess.run(["systemctl", "--user", "start", "--no-block", "ki-comfyui"], timeout=10)
    except (OSError, subprocess.SubprocessError):
        pass


def kiste_comfy_bereit():
    """kiste: vor einem Auftrag ComfyUI starten, falls nötig, und warten, bis es antwortet (erster Start ~40 s)."""
    kiste_gestartet["zeit"] = 0.0
    kiste_comfy_starten()
    for _ in range(100):
        try:
            comfy("GET", "/system_stats")
            return
        except (ComfyDown, ValueError):
            time.sleep(2)
    raise LaborDown("ComfyUI auf kiste startet nicht. Schicke den Auftrag gleich noch einmal.")


def kiste_vram_warten(model):
    """kiste teilen sich mehrere: Vor einem großen Modell warten, bis genug Grafikspeicher frei ist, den andere Konten
    nicht belegen (eigene Prozesse zählen nicht, die räumt die Warteschlange ohnehin). Höchstens 10 Minuten."""
    bedarf = KISTE_BEDARF_GB.get(model) or (30 if model.startswith("labor/tool/") else 0)
    dev = gpu_device()
    if not bedarf or not dev:
        return
    fremd = total = 0
    for versuch in range(120):
        total = read_number(f"{dev}/mem_info_vram_total") or 0
        used = read_number(f"{dev}/mem_info_vram_used") or 0
        fremd = max(0, used - sum(vram_by_process(dev).values()))
        if total - fremd - 1.5 * 2**30 >= bedarf * 2**30:
            return
        if versuch == 0:
            print(f"[bruecke] {model}: wartet auf Grafikspeicher ({gb(fremd)} GB von anderen belegt)", flush=True)
        time.sleep(5)
    raise ValueError(f"Die Grafikkarte von kiste ist gerade von jemand anderem belegt ({gb(fremd)} von {gb(total)} GB). "
                     "Versuch es später noch einmal.")


def kiste_bau(model, build, body):
    """kiste: ein „(Labor)“-Modell über die normale Warteschlange bauen – mit dem eigenen ComfyUI."""
    kiste_comfy_bereit()
    if not body.get("_vorschau"):
        kiste_vram_warten(model)
    return build(body, True)


def kiste_comfy_vram():
    dev = gpu_device()
    if not dev:
        return 0
    return sum(size for pid, size in vram_by_process(dev).items() if program_label(pid)[0] == "ComfyUI")


def kiste_leerlauf():
    """kiste: 15 Minuten nach dem letzten Auftrag die Modelle aus dem Grafikspeicher nehmen."""
    zuletzt, war_geladen = time.time(), False
    while True:
        time.sleep(60)
        try:
            schlange = comfy("GET", "/queue") or {}
        except (ComfyDown, ValueError):
            continue
        beschaeftigt = bool(schlange.get("queue_running") or schlange.get("queue_pending"))
        geladen = kiste_comfy_vram() > 2 * 2**30
        if beschaeftigt or (geladen and not war_geladen):
            zuletzt = time.time()
        war_geladen = geladen
        if geladen and not beschaeftigt and time.time() - zuletzt > 15 * 60:
            try:
                comfy("POST", "/free", {"unload_models": True, "free_memory": True})
                print("[bruecke] 15 min ohne Auftrag – Grafikspeicher freigegeben", flush=True)
            except (ComfyDown, ValueError):
                pass


def bridge_children_busy():
    """Rechnet ein Programm, das die Brücke gestartet hat (Blender, Stoffsimulation, Vocals, Schnittmuster …)?
    Der Musik-Server zählt nicht: er wartet nur und wird ohnehin beendet, wenn nichts mehr kommt."""
    me, ace = str(os.getpid()), ace_state.get("proc")
    ace_pid = ace.pid if ace and ace.poll() is None else None
    for entry in os.listdir("/proc"):
        if not entry.isdigit() or int(entry) == ace_pid:
            continue
        try:
            with open(f"/proc/{entry}/stat") as fh:
                fields = fh.read().rsplit(")", 1)[1].split()
        except OSError:
            continue
        if fields[1] == me and fields[0] != "Z":  # Elternprozess ist die Brücke, nicht schon beendet
            return True
    return False


def idle_info():
    with render_lock:
        busy = bool(render_running["id"] or render_queue)
    try:
        busy = busy or not comfy_idle()
    except ComfyDown:
        pass
    busy = busy or bridge_children_busy()
    return {"ruhe": round(time.time() - lebenszeichen["zeit"]), "beschaeftigt": busy}


def labor_control(command):
    try:
        out = subprocess.run([LABOR_SCRIPT, command], capture_output=True, text=True, timeout=150)
    except subprocess.TimeoutExpired:
        return {"ok": False, "antwort": "Keine Antwort vom Labor-PC."}
    except OSError:
        return {"ok": False, "antwort": "Kein Labor-PC eingerichtet."}
    return {"ok": out.returncode == 0, "antwort": (out.stdout + out.stderr).strip()}


def backend(request_id):
    """Labor-Aufträge tragen "labor-" vor der ComfyUI-Kennung."""
    if request_id.startswith("labor-"):
        return labor, request_id[len("labor-"):], True
    return comfy, request_id, False


# FLUX.2 Klein gab beim Bearbeiten zeitweise einfach das Ausgangsbild zurück (einmal ein schwarzes Bild),
# derselbe Auftrag ein zweites Mal klappte. Solche Ergebnisse rechnet die Brücke einmal mit neuem
# Zufallswert nach, bevor das Studio sie zu sehen bekommt.
EDIT_RETRY_TOOLS = {"bearbeiten", "hintergrund", "person", "fashion"}
edit_retries = {}  # Kennung im Studio → ComfyUI-Kennung der Wiederholung
edit_retries_lock = threading.Lock()


def failed_edit(workflow, files):
    """True, wenn ein Bearbeiten-Ergebnis praktisch das Ausgangsbild ist oder schwarz.
    Gemessen: unverändert ⌀ 3 Abweichung (stärkstes Feld 7), echte Bearbeitung ⌀ 54 (stärkstes Feld 142)."""
    nodes = [workflow[key] for key in sorted(workflow, key=lambda k: int(k) if str(k).isdigit() else 0)]
    save = next((n for n in nodes if n.get("class_type") == "SaveImage"), None)
    load = next((n for n in nodes if n.get("class_type") == "LoadImage"), None)
    if not save or not load or not files:
        return False
    if str(save["inputs"].get("filename_prefix", "")).rsplit("/", 1)[-1] not in EDIT_RETRY_TOOLS:
        return False
    try:
        from PIL import Image, ImageChops, ImageStat
        source = Image.open(os.path.join(COMFY_DIR, "input", load["inputs"]["image"])).convert("RGB")
        result = Image.open(os.path.join(OUTPUT_DIR, files[0].get("subfolder") or "", files[0]["filename"]))
        source, result = source.resize((96, 96)), result.convert("RGB").resize((96, 96))
    except (OSError, KeyError, ValueError, ImportError):
        return False
    if ImageStat.Stat(result.convert("L")).mean[0] < 4 and ImageStat.Stat(source.convert("L")).mean[0] > 15:
        return True  # schwarz: Rechenfehler (ungültige Werte)
    diff = ImageChops.difference(source, result).convert("L")
    # 144 Felder à 8 × 8: eine kleine, gewollte Änderung (ein Lächeln) hebt einzelne Felder deutlich an
    fields = sorted(ImageStat.Stat(diff.crop((x, y, x + 8, y + 8))).mean[0]
                    for y in range(0, 96, 8) for x in range(0, 96, 8))
    return ImageStat.Stat(diff).mean[0] < 6 and fields[-3] < 12


def retry_edit(request_id, entry, files):
    """Denselben Workflow mit neuem Zufallswert noch einmal einreihen; das missratene Bild verschwindet."""
    workflow = json.loads(json.dumps(entry["prompt"][2]))
    for node in workflow.values():
        if node.get("class_type") == "RandomNoise":
            node["inputs"]["noise_seed"] = random.randint(0, 2**48)
        elif "seed" in node.get("inputs", {}) and not isinstance(node["inputs"]["seed"], list):
            node["inputs"]["seed"] = random.randint(0, 2**48)
    extra = entry["prompt"][3] if len(entry["prompt"]) > 3 else {}
    queued = comfy("POST", "/prompt", {"prompt": workflow, "extra_data": extra})
    for item in files:
        path = os.path.join(OUTPUT_DIR, item.get("subfolder") or "", item["filename"])
        if os.path.isfile(path):
            os.remove(path)
    print(f"[bruecke] Bearbeitung {request_id}: Ergebnis unverändert oder schwarz – neuer Versuch "
          f"{queued['prompt_id']}", flush=True)
    return queued["prompt_id"]


# --- Warteschlange ----------------------------------------------------------------------
# Das Studio darf weiter auf Generate drücken, während etwas rechnet. Die Brücke reiht die Aufträge
# ein und gibt sie einzeln an ComfyUI: erst wenn dort alles fertig ist, wird der nächste übersetzt
# (das Sprachmodell lädt dann auf eine freie Karte), gebaut und abgeschickt. Wechselt dabei das
# KI-Modell, lädt ComfyUI vorher die alten Modelle aus – sonst kann die 16-GB-Karte überlaufen.
# Wie lange jedes Modell braucht, merkt sie sich (dauer.json) und schätzt daraus den Fortschritt.
DURATION_FILE = os.path.join(STUDIO_DIR, "dauer.json")
DEFAULT_SECONDS = {"image": 25, "video": 300, "chatgarment": 110, "kleidung3d": 70,
                   "labor/ltx-2.5": 150,  "labor/minimax-h3": 300,  # kiste, 720p/5 s (21.11.2026); danach zählen die echten Läufe
                   "labor/tool/video-freistellen": 120, "labor/tool/schaerfer": 620}  # kiste, 5-s-Video (21.11.2026)
render_queue = []  # wartende Aufträge, der erste ist als nächster dran
render_lock = threading.Condition()
render_ids = {}  # Kennung im Studio → ComfyUI-Kennung, sobald abgeschickt
render_failed = {}  # Kennung im Studio → Fehlermeldung (beim Bauen gescheitert)
render_running = {"id": None, "model": None, "key": None, "start": 0.0, "schaetzung": 0.0}


def duration_key(model, body):
    key = f"{model}|{body.get('resolution') or ''}|{body.get('factor') or ''}"
    # Videomodelle mit Qualitätsstufe (kiste): je Stufe, Länge und Bildrate eigene Zeiten – „Fein“ rechnet länger
    if body.get("qualitaet"):
        key += f"|{body.get('qualitaet')}|{body.get('duration') or ''}|{body.get('fps') or ''}"
        if body.get("ton") is True and model == "labor/wan-2.2-14b":  # Ton mit MMAudio rechnet extra
            key += "|ton"
    if model == "labor/tool/sprechen" and body.get("modell"):  # Sprechen lassen auf KI-Kiste: LTX-2.5 oder Wan S2V
        key += f"|{body.get('modell')}"
    return key


def load_durations():
    try:
        with open(DURATION_FILE) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def estimate_seconds(model, body):
    """⌀ der letzten fünf Läufe dieses Modells (mit derselben Auflösung) – sonst ein grober Richtwert."""
    times = load_durations().get(duration_key(model, body)) or []
    if times:
        return sum(times) / len(times)
    return DEFAULT_SECONDS.get(model) or DEFAULT_SECONDS["video" if "wan" in model or "video" in model else "image"]


def remember_duration(key, seconds):
    data = load_durations()
    data[key] = ([round(seconds, 1)] + list(data.get(key) or []))[:5]
    tmp = DURATION_FILE + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(data, fh, indent=1)
    os.replace(tmp, DURATION_FILE)


def enqueue_render(model, body, build):
    """Auftrag einreihen; vorher einmal probehalber bauen, damit Fehler (fehlendes Bild, kein Prompt)
    sofort im Studio ankommen und nicht erst, wenn er dran ist."""
    build(dict(body, _vorschau=True))
    request_id = str(uuid.uuid4())
    try:
        note_style_job(request_id, model)  # eigener Stil des Werkzeugs: Ergebnis wird sein Beispielbild
    except (OSError, ValueError, KeyError):
        pass
    if body.get("_besitzer") == VIDEO01:
        VIDEO01_IDS.add(request_id)
    with render_lock:
        render_queue.append({"id": request_id, "model": model, "body": body, "build": build})
        render_lock.notify_all()
    return request_id


def comfy_idle():
    queue = comfy("GET", "/queue") or {}
    return not queue.get("queue_running") and not queue.get("queue_pending")


def comfy_idle_to_free():
    """Vor Aufträgen ohne ComfyUI: ruht ComfyUI, sodass man seinen Grafikspeicher freigeben kann? Läuft es gar
    nicht, gibt es auch nichts freizugeben – kein Fehler (sonst scheitern Steckbrief, Vocals und Musik ohne ComfyUI)."""
    try:
        return comfy_idle()
    except ComfyDown:
        return False


RAM_FREE_GB = 16          # so viel muss frei sein, bevor ein ComfyUI-Auftrag startet (wie --cache-ram 16)
RAM_WAIT_S = 5 * 60       # länger nicht: dann scheitert der Auftrag mit einer Meldung


def ram_free_gb():
    try:
        with open("/proc/meminfo") as fh:
            info = dict(line.split(":", 1) for line in fh)
        return int(info["MemAvailable"].split()[0]) / 1024 ** 2
    except (OSError, KeyError, ValueError):
        return float("inf")


def wait_for_memory(job):
    """True, sobald genug Arbeitsspeicher frei ist; False bei Abbruch oder nach RAM_WAIT_S (Auftrag gescheitert)."""
    start = time.time()
    said = False
    while ram_free_gb() < RAM_FREE_GB:
        if job["id"] in canceled:
            return False
        if not said:
            print(f"[bruecke] wartet auf freien Arbeitsspeicher ({ram_free_gb():.1f} GB frei, "
                  f"{RAM_FREE_GB} GB nötig)", flush=True)
            said = True
        if time.time() - start > RAM_WAIT_S:
            render_failed[job["id"]] = (f"Zu wenig freier Arbeitsspeicher: nur {ram_free_gb():.0f} GB frei, "
                                        f"{RAM_FREE_GB} GB nötig. Schließe ein paar Programme und starte den "
                                        "Auftrag noch einmal.")
            return False
        time.sleep(5)
    return True


render_zuletzt = {"modell": None}  # Weg des zuletzt sauber fertigen ComfyUI-Auftrags (für modell_behalten)


def modell_behalten(model, body, vorher):
    """Messhilfe für das Tuning auf KI-Kiste (docs/TUNING-PLAN.md, Messreihe M1): Ein Auftrag mit
    "_modell_behalten": true lässt das Modell des vorigen Auftrags in der Karte, wenn der denselben Weg hatte und
    sauber fertig wurde – statt vor dem Auftrag alles auszuladen. Das Studio schickt das Feld nie (parseSettings
    verwirft es), nur die Messreihen tun es. Nie bei Werkzeugen und Übersetzung: die fragen Gemma (zweites Programm
    auf der Karte). Nur auf KI-Kiste (48 GB); auf dem PC bleibt es beim Ausladen (Pixelmüll-Befund vom 2.11.2026)."""
    return (KI_KISTE and body.get("_modell_behalten") is True and vorher == model
            and "/tool/" not in model and not body.get("_uebersetzen"))


def render_worker():
    down_since = None
    while True:
        with render_lock:
            while not render_queue:
                render_lock.wait()
            mit_video01 = any(j.get("body", {}).get("_besitzer") == VIDEO01 for j in render_queue)
        frei = video01_karte().get("frei") if mit_video01 else True  # außerhalb der Sperre (Unterprozess)
        with render_lock:
            job = next((j for j in render_queue if frei or j.get("body", {}).get("_besitzer") != VIDEO01), None)
            if job is None:  # nur Aufträge von Video 01, und die Karte ist belegt: später noch einmal schauen
                render_lock.wait(timeout=30)
                continue
            if render_queue[0] is not job:  # Hendriks Auftrag zieht an wartenden von Video 01 vorbei
                render_queue.remove(job)
                render_queue.insert(0, job)
        try:
            while not comfy_idle():  # auch Aufträge aus ComfyUI selbst abwarten
                time.sleep(1)
            down_since = None
        except ComfyDown:
            # Aufträge ohne ComfyUI (Code, Vocals, Schnittmuster …) laufen trotzdem; ComfyUI-Aufträge warten
            # 90 s (ComfyUI startet gerade) und scheitern dann mit Meldung, statt die Warteschlange zu blockieren
            if not job.get("run"):
                down_since = down_since or time.time()
                if time.time() - down_since < 90:
                    time.sleep(3)
                    continue
                with render_lock:
                    if render_queue and render_queue[0] is job:
                        render_queue.pop(0)
                render_failed[job["id"]] = "ComfyUI läuft nicht. Starte es über das ComfyUI-Symbol auf dem Desktop."
                down_since = None
                continue
        with render_lock:
            if not render_queue or render_queue[0] is not job:
                continue  # in der Zwischenzeit abgebrochen
            render_queue.pop(0)
            body, model = job["body"], job["model"]
            render_running.update(id=job["id"], model=model, key=duration_key(model, body), start=time.time(),
                                  schaetzung=estimate_seconds(model, body))
            # was der vorige Auftrag geladen hat – gilt nur, wenn er mit demselben Weg sauber fertig wurde
            vorher, render_zuletzt["modell"] = render_zuletzt["modell"], None
        try:
            if job.get("run"):  # kein ComfyUI-Auftrag (Schnittmuster mit ChatGarment)
                job["run"](job)
                continue
            translate_prompt(model, body)
            workflow = job["build"](body)
            if job["id"] in canceled:
                continue
            # Vor jedem Auftrag alles ausladen, nicht nur beim Modellwechsel: Modelle, die nicht ganz
            # in die 16-GB-Karte passen (Z-Image, Krea 2), lieferten ab dem zweiten Bild mit dem schon
            # geladenen Modell nur Pixelmüll oder Schwarz (ComfyUI 0.43 „dynamic VRAM“ auf ROCm,
            # getestet am 2.11.2026). Frisch geladen rechnet jedes Bild sauber. Auch nach Vocals, 3D
            # oder einem Neustart der Brücke – dann weiß sie nicht, was noch in der Karte liegt; vor
            # allem ein 720p-Video braucht den ganzen Grafikspeicher.
            if not modell_behalten(model, body, vorher):
                comfy("POST", "/free", {"unload_models": True, "free_memory": True})
            free_ollama_vram()
            # Rücksicht auf andere Programme: Ist gerade zu wenig Arbeitsspeicher frei, wartet der Auftrag, statt
            # ihn sich zu nehmen (17.11.2026 war der Speicher voll, Linux beendete ComfyUI samt Desktop)
            if not wait_for_memory(job):
                continue
            # Lesbare Herkunft in der Bild-/Videodatei (Eintrag „KI-Studio“); den Workflow selbst
            # schreibt ComfyUI ohnehin hinein (Eintrag „prompt“, zieht man die Datei in ComfyUI).
            info = provenance(model, body, workflow)
            workflow = numbered(workflow)
            # ohne client_id meldet ComfyUI den Fortschritt an alle offenen Tabs: so sieht man im
            # Workflow-Fenster live, welcher Knoten gerade rechnet
            if job["id"] in canceled:  # während des Freiräumens abgebrochen (bis zu ~15 s)
                continue
            queued = comfy("POST", "/prompt", {"prompt": workflow,
                                               "extra_data": {"extra_pnginfo": {"KI-Studio": info}}})
            prompt_id = queued["prompt_id"]
            with render_lock:
                render_ids[job["id"]] = prompt_id
            if job["id"] in canceled:  # genau zwischen Abschicken und Merken abgebrochen: cancel() sah noch nichts
                comfy("POST", "/queue", {"delete": [prompt_id]})
                comfy("POST", "/interrupt", {})
            show_workflow(info["Werkzeug"] if info["Werkzeug"] != "Erzeugen" else (info["KI-Modelle"] or [model])[0],
                          workflow, running=True)
            silent_since, lost = None, [0]
            while True:  # bis ComfyUI fertig ist; die Zeit merken für die nächste Schätzung
                try:
                    entry = comfy_entry(prompt_id, lost)
                    silent_since = None
                except ComfyDown:
                    # Unter Volllast (720p-Video, Speicher wird ausgelagert) antwortet ComfyUI manchmal
                    # länger nicht – das ist kein Absturz. Erst nach 5 Minuten Stille aufgeben.
                    silent_since = silent_since or time.time()
                    if time.time() - silent_since > 300:
                        raise
                    time.sleep(2)
                    continue
                if entry:
                    if (entry.get("status") or {}).get("status_str") == "success":
                        remember_duration(render_running["key"], time.time() - render_running["start"])
                        remember_result_time(entry, time.time() - render_running["start"])
                        render_zuletzt["modell"] = model
                    break
                time.sleep(1)
        except ComfyDown:
            render_failed[job["id"]] = "ComfyUI läuft nicht. Starte es über das ComfyUI-Symbol auf dem Desktop."
        except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
            render_failed[job["id"]] = str(err)[:500]
            print(f"[bruecke] Auftrag {job['id']} gescheitert: {err}", flush=True)
            # eigene Aufträge (Vocals, Musik, 3D, Erweitern …) melden ihren Stand aus ihrer eigenen Liste: ohne das
            # stünden sie nach einem unerwarteten Fehler für immer auf „läuft“
            for jobs in (chain_jobs, pattern_jobs, extend_jobs, vocals_jobs, musik_jobs, threed_jobs):
                state = jobs.get(job["id"])
                if state is not None and state.get("status") not in ("completed", "failed", "canceled"):
                    state.update(status="failed", schritt="fehlgeschlagen", fehler=str(err)[:300])
        finally:
            with render_lock:
                render_running.update(id=None, model=None, key=None)
                leer = not render_queue
            # 26.11.2026: Grafikspeicher nach dem letzten Auftrag freigeben. ComfyUI hielt im Leerlauf ~11 GB,
            # der Desktop teilt sich die Karte – zweimal „amdgpu: Not enough memory for command submission“
            # und die Desktop-Sitzung stürzte ab. Vor jedem Auftrag wird ohnehin frisch geladen, das kostet nichts.
            if leer:
                render_zuletzt["modell"] = None
                try:
                    comfy("POST", "/free", {"unload_models": True, "free_memory": True})
                except Exception:  # noqa: BLE001 – ComfyUI gerade weg: nichts zu tun
                    pass


def queue_info():
    """Für das Studio: was gerade rechnet (mit geschätztem Fortschritt) und was wartet."""
    with render_lock:
        running = None
        if render_running["id"]:
            elapsed = time.time() - render_running["start"]
            estimate = max(render_running["schaetzung"], 1.0)
            running = {"id": render_running["id"], "modell": render_running["model"], "sekunden": round(elapsed),
                       "schaetzung": round(estimate), "fortschritt": round(min(0.97, elapsed / estimate), 3)}
        waiting = [{"id": job["id"], "modell": job["model"], "platz": index + 1}
                   for index, job in enumerate(render_queue)]
    return {"laeuft": running, "wartet": waiting}


def status_of(request_id):
    with render_lock:
        if request_id in render_failed:
            return {"request_id": request_id, "status": "failed",
                    "error": {"detail": render_failed[request_id]}}
        place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
        if place is not None:
            return {"request_id": request_id, "status": "queued", "position": place + 1}
        mapped = render_ids.get(request_id)
        if mapped is None and render_running["id"] == request_id:
            return {"request_id": request_id, "status": "in_progress"}  # wird gerade übersetzt/gebaut
    with edit_retries_lock:
        current = edit_retries.get(request_id, mapped or request_id)
    call, prompt_id, on_labor = backend(current)
    try:
        history = call("GET", f"/history/{prompt_id}") or {}
    except ComfyDown:
        # ComfyUI rechnet gerade so schwer, dass es kurz nicht antwortet: für den laufenden Auftrag
        # ist das „läuft noch“ – der Fortschrittsbalken bleibt, statt die Verbindung zu verlieren
        if render_running["id"] == request_id:
            return {"request_id": request_id, "status": "in_progress"}
        raise
    entry = history.get(prompt_id)
    if entry:
        info = entry.get("status") or {}
        if info.get("status_str") == "error":
            messages = [m for m in info.get("messages", []) if m[0].startswith("execution_")]
            if request_id in canceled or any(m[0] == "execution_interrupted" for m in messages):
                return {"request_id": request_id, "status": "canceled"}
            detail = next((m[1].get("exception_message") for m in messages
                           if m[0] == "execution_error"), None)
            return {"request_id": request_id, "status": "failed",
                    "error": {"detail": f"ComfyUI-Fehler: {detail or 'unbekannt'}"}}
        outputs = (entry.get("outputs") or {}).values()
        scenes = [node for node in outputs if node.get("blender")]
        if scenes:
            workflow = (entry.get("prompt") or [None, None, {}])[2] or {}
            prompt = (workflow.get("blender") or {}).get("inputs", {}).get("prompt", "Blender-Szene")
            page = blender_page(prompt_id, scenes[0]["blender"], (scenes[0].get("info") or [{}])[0], prompt, on_labor)
            return {"request_id": request_id, "status": "completed", "code": {"url": page}}
        files = [item for node in outputs
                 for item in node.get("images", []) if item.get("type") == "output"]
        if not on_labor and request_id not in canceled:
            # Prüfen und Wiederholen unter einem Lock: das Studio (oder ein zweiter Tab) fragt mehrfach – nur einmal
            # wiederholen, und nie „fertig“ mit den Dateien melden, die retry_edit gerade gelöscht hat
            with edit_retries_lock:
                if edit_retries.get(request_id, current) != current:
                    return {"request_id": request_id, "status": "in_progress"}  # inzwischen neu eingereiht
                if request_id not in edit_retries and \
                        failed_edit((entry.get("prompt") or [None, None, {}])[2] or {}, files):
                    edit_retries[request_id] = retry_edit(request_id, entry, files)
                    return {"request_id": request_id, "status": "in_progress"}
        if on_labor:
            files = [fetch_labor_file(prompt_id, f) for f in files]
        videos = [f for f in files if f.get("filename", "").endswith(VIDEO_EXTENSIONS)]
        if videos:
            return {"request_id": request_id, "status": "completed", "video": {"url": file_url(videos[0])}}
        if request_id in style_jobs:
            remember_style_images(request_id, [file_url(f) for f in files])
        return {"request_id": request_id, "status": "completed",
                "images": [{"url": file_url(f)} for f in files]}
    queue = call("GET", "/queue") or {}
    if any(item[1] == prompt_id for item in queue.get("queue_running", [])):
        return {"request_id": request_id, "status": "in_progress"}
    if any(item[1] == prompt_id for item in queue.get("queue_pending", [])):
        return {"request_id": request_id, "status": "queued"}
    if request_id in canceled:
        return {"request_id": request_id, "status": "canceled"}
    return {"request_id": request_id, "status": "failed",
            "error": {"detail": "ComfyUI kennt diesen Auftrag nicht (mehr) – wurde ComfyUI neu gestartet?"}}


def cancel(request_id):
    canceled.add(request_id)
    with render_lock:
        before = len(render_queue)
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
        if len(render_queue) < before:
            return  # wartete noch: einfach aus der Warteschlange nehmen
        mapped = render_ids.get(request_id)
        if mapped is None and render_running["id"] == request_id:
            return  # wird gerade gebaut: der Worker schickt ihn nicht mehr ab
    with edit_retries_lock:
        current = edit_retries.get(request_id, mapped or request_id)
    call, prompt_id, _ = backend(current)
    queue = call("GET", "/queue") or {}
    if any(item[1] == prompt_id for item in queue.get("queue_running", [])):
        call("POST", "/interrupt", {})
    else:
        call("POST", "/queue", {"delete": [prompt_id]})


# --- Fashion-Werkstatt: Schnittmuster mit ChatGarment ---------------------------------------
# ChatGarment (CVPR 2025) liest aus einem Foto Schnitt und Maße, GarmentCodeRC (ETH) zeichnet die Teile.
# Eigene Python-Umgebung unter chatgarment/ (siehe chatgarment/schnittmuster.py; nutzt das PyTorch von
# ComfyUI mit). Läuft als Auftrag in der Warteschlange – nie gleichzeitig mit ComfyUI. Das 7B-Modell braucht
# fast die ganze Karte: Vor dem Start misst die Brücke den freien Grafikspeicher. Reicht er nicht, pausiert
# sie ComfyUI und Ollama (nimmt deren Modelle aus dem Speicher) – aber nur mit Erlaubnis aus dem Studio.
PATTERN_DIR = os.path.join(STUDIO_DIR, "chatgarment")
PATTERN_PARTS = {"upper": "Oberteil", "lower": "Unterteil", "wholebody": "Ganzkörper"}
PATTERN_MIN_FREE = 13.0 * 2**30  # alle MLP-Blöcke als int8 plus Reserve (chatgarment/schnittmuster.py)
COMFY_IDLE_VRAM = 0.5 * 2**30  # so viel behält ComfyUI auch ohne geladene Modelle
DESKTOP_PROGRAMS = ("Xorg", "Xwayland", "cinnamon", "muffin", "gnome-shell", "kwin_x11", "kwin_wayland", "nemo-desktop")
PROGRAM_NAMES = {"chrome": "Google Chrome", "chromium": "Chromium", "firefox": "Firefox", "firefox-bin": "Firefox",
                 "code": "VS Code", "claude": "Claude", "blender": "Blender", "steam": "Steam", "obs": "OBS Studio",
                 "vlc": "VLC", "mpv": "mpv", "krita": "Krita", "gimp": "GIMP", "davinci-resolve": "DaVinci Resolve"}
DRM_UNITS = {"": 1, "KiB": 2**10, "MiB": 2**20, "GiB": 2**30}
pattern_jobs = {}  # Kennung → Stand für das Studio


def pattern_options(data):
    """Eigene Körpermaße (cm) und Nahtzugabe aus dem Studio – nur Zahlen in vernünftigen Grenzen."""
    masse = {}
    for key in ("groesse", "brust", "taille", "huefte"):
        value = (data.get("masse") or {}).get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and 30 <= value <= 250:
            masse[key] = float(value)
    naht = data.get("naht")
    naht = float(naht) if isinstance(naht, (int, float)) and not isinstance(naht, bool) and 0 <= naht <= 3 else 1.0
    return {"masse": masse, "naht": naht, "ablauf": flow_of(data)}


def flow_of(data):
    """Aus welchem Ablauf der Werkstatt ein Projekt stammt – danach trennt das Studio die letzten Projekte."""
    ablauf = str(data.get("ablauf") or "")
    # die festen Abläufe, die selbst angelegten („ablauf-…“) und alle, die in der Seitenleiste stehen
    if ablauf in PROJECT_FLOWS or re.fullmatch(r"ablauf-[a-z0-9]{4,24}", ablauf):
        return ablauf
    known = {e.get("id") for e in workshop_state().get("entries") or [] if isinstance(e, dict)}
    return ablauf if re.fullmatch(r"[a-z0-9-]{2,40}", ablauf) and ablauf in known else "schneiderei"


def workshop_state():
    """Was das Studio von der Werkstatt gespeichert hat (Einträge der Seitenleiste, Schalter „ZIP | Ordner“) –
    leer, wenn nichts lesbar ist."""
    try:
        daten = load_ablaeufe().get("daten")
        daten = json.loads(daten) if isinstance(daten, str) else daten
        state = daten.get("state", daten) if isinstance(daten, dict) else None
        return state if isinstance(state, dict) else {}
    except ValueError:
        return {}


# Ordnernamen für Projekte, deren Workflow nicht (mehr) in der Seitenleiste steht
WORKFLOW_NAMES = {"schneiderei": "Fashion-Werkstatt", "eigen": "Fashion-Werkstatt", "anprobe": "Webshop → Anprobe",
                  "fotoserie": "3D → Fotoserie", "photoshoot": "Photoshoot", "lichtstudio": "Licht-Studio",
                  "charakter-sheet": "Charakter-Sheet"}


def workflow_folder(ablauf):
    """Ergebnisse/Workflows/<Workflow>: je Workflow ein Ordner, benannt wie sein Eintrag in der Seitenleiste
    (Hendrik: auf dem Schreibtisch „Workflows“, darin ein Unterordner je Workflow)."""
    state = workshop_state()
    if ablauf == "eigen":
        title = (state.get("main") or {}).get("title") if isinstance(state.get("main"), dict) else None
    else:
        title = next((e.get("title") for e in state.get("entries") or []
                      if isinstance(e, dict) and e.get("id") == ablauf), None)
    folder = os.path.join(kind_folder("fashion"),
                          safe_name(title, 60) or WORKFLOW_NAMES.get(ablauf) or "Fashion-Werkstatt")
    os.makedirs(folder, exist_ok=True)
    return folder


def enqueue_pattern(url, allowed=False, options=None):
    """allowed: das Studio erlaubt, ComfyUI und Ollama für das Schnittmuster zu pausieren.
    options: eigene Körpermaße und Nahtzugabe (siehe pattern_options)."""
    options = options or {"masse": {}, "naht": 1.0}
    source = url_to_path(url)
    if not source:
        raise ValueError("Dieses Bild gibt es nicht (mehr).")
    if not os.path.exists(os.path.join(PATTERN_DIR, "modell", "pytorch_model.bin")):
        raise ValueError("ChatGarment ist auf diesem PC nicht eingerichtet (Ordner chatgarment).")
    request_id = str(uuid.uuid4())
    pattern_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time()}
    with render_lock:
        render_queue.append({"id": request_id, "model": "chatgarment", "body": {},
                             "run": lambda job: run_pattern(job["id"], source, allowed, options)})
        render_lock.notify_all()
    return request_id


def vram_by_process(dev):
    """Grafikspeicher je Prozess aus /proc/<pid>/fdinfo – amdgpu zählt je DRM-Client (drm-total-vram)."""
    pdev = os.path.basename(os.path.realpath(dev))
    clients = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            fds = os.listdir(f"/proc/{pid}/fdinfo")
        except OSError:
            continue
        for fd in fds:
            text = read_text(f"/proc/{pid}/fdinfo/{fd}")
            if not text or "drm-client-id" not in text:
                continue
            fields = {k.strip(): v.strip() for k, v in (line.split(":", 1) for line in text.splitlines() if ":" in line)}
            size = fields.get("drm-total-vram", "").split()
            if fields.get("drm-pdev") == pdev and size and size[0].isdigit():
                unit = DRM_UNITS.get(size[1] if len(size) > 1 else "", 1)
                clients[fields.get("drm-client-id")] = (int(pid), int(size[0]) * unit)
    usage = {}
    for pid, size in clients.values():
        usage[pid] = usage.get(pid, 0) + size
    return usage


def program_label(pid):
    """(Name, Art) eines Prozesses: „studio“ (ComfyUI, Ollama, ChatGarment), „desktop“ oder „andere“."""
    comm = read_text(f"/proc/{pid}/comm") or "?"
    cwd = os.path.realpath(f"/proc/{pid}/cwd")
    if cwd == os.path.realpath(COMFY_DIR):
        return "ComfyUI", "studio"
    if comm == "ollama":
        return "Ollama", "studio"
    if cwd == PATTERN_DIR:
        return "ChatGarment", "studio"
    if comm in DESKTOP_PROGRAMS or comm.startswith("csd-"):
        return "Desktop und Bildschirm", "desktop"
    return PROGRAM_NAMES.get(comm.lower(), comm), "andere"


def vram_overview():
    """Freier Grafikspeicher der großen Karte und wer wie viel belegt (größte zuerst) – oder None."""
    dev = gpu_device()
    if not dev:
        return None
    total = read_number(f"{dev}/mem_info_vram_total") or 0
    used = read_number(f"{dev}/mem_info_vram_used") or 0
    groups = {}
    for pid, size in vram_by_process(dev).items():
        name, kind = program_label(pid)
        groups.setdefault(name, {"name": name, "art": kind, "bytes": 0})["bytes"] += size
    return {"frei": max(0, total - used), "programme": sorted(groups.values(), key=lambda g: -g["bytes"])}


def pausable(program):
    """Wie viel Grafikspeicher ComfyUI und Ollama hergeben, wenn sie pausieren."""
    if program["name"] == "ComfyUI":
        return max(0, program["bytes"] - COMFY_IDLE_VRAM)
    return program["bytes"] if program["name"] == "Ollama" else 0


def gb(size):
    return f"{size / 2**30:.1f}".replace(".", ",")


def make_room(state, allowed):
    """Reicht der Grafikspeicher für ChatGarment? Mit Erlaubnis pausiert die Brücke dafür ComfyUI und Ollama
    (deren Modelle kommen beim nächsten Auftrag von selbst wieder); andere Programme fasst sie nie an.
    True: es kann losgehen. Sonst steht in state, was fehlt – und das Modell wurde gar nicht erst geladen."""
    room = vram_overview()
    if room is None:
        return True  # keine Messung möglich (andere Karte): einfach versuchen
    if allowed and any(pausable(p) for p in room["programme"]):
        state["schritt"] = "pausiert ComfyUI und Ollama"
        free_comfy_vram()
        free_ollama_vram()
    # Entladene Modelle geben ihren Speicher erst nach ein paar Sekunden frei – auch eins, das gerade
    # von selbst geht (der Stoff-Steckbrief entlädt Gemma gleich nach der Antwort): warten, solange
    # noch etwas frei wird, höchstens 30 s
    best, since = room["frei"], time.time()
    for _ in range(60):
        holding = allowed and any(pausable(p) > 0.1 * 2**30 for p in room["programme"])
        if room["frei"] >= PATTERN_MIN_FREE or (time.time() - since > 4 and not holding):
            break
        time.sleep(0.5)
        room = vram_overview()
        if room["frei"] > best + 0.1 * 2**30:
            best, since = room["frei"], time.time()
    if room["frei"] >= PATTERN_MIN_FREE:
        return True
    pause = [p for p in room["programme"] if pausable(p) > 0.1 * 2**30]
    others = [p for p in room["programme"] if p["art"] != "studio" and p["bytes"] > 0.05 * 2**30]
    info = {"frei_gb": gb(room["frei"]), "braucht_gb": gb(PATTERN_MIN_FREE),
            "pausieren": [{"name": p["name"], "gb": gb(pausable(p))} for p in pause],
            "andere": [{"name": p["name"], "gb": gb(p["bytes"])} for p in others[:4]]}
    missing = PATTERN_MIN_FREE - room["frei"] - sum(pausable(p) for p in pause)
    if not allowed and missing <= 0:
        state.update(status="permission", schritt="wartet auf deine Erlaubnis", platz=info)
        return False
    biggest = ", ".join(f"{p['name']} ({p['gb']} GB)" for p in info["andere"][:3])
    state.update(status="failed", platz=info,
                 fehler=f"Zu wenig Grafikspeicher: Es fehlen noch {gb(max(missing, 0.1 * 2**30))} GB"
                        + (f" – am meisten belegen gerade {biggest}" if biggest else "")
                        + ". Ein Programm schließen und nochmal versuchen.")
    return False


def pattern_link(path):
    return f"http://{HOST}:{PORT}/files/" + os.path.relpath(path, OUTPUT_DIR)


# --- Seitenverhältnis anpassen: ein Start-/Endbild, das nicht zum gewählten Format passt -----------------
EXTEND_PROMPT = ("Outpaint this image: the blurred, smeared areas at the edges are empty canvas. Replace them with a "
                 "natural, seamless continuation of the scene – same perspective, lighting, colours and style, no "
                 "frames or borders. Keep everything in the sharp middle exactly as it is.")
extend_jobs = {}


def aspect_value(aspect):
    try:
        w, h = (float(x) for x in str(aspect).replace(",", ".").split(":"))
        return w / h if w > 0 and h > 0 else None
    except ValueError:
        return None


def work_file(suffix):
    """Ein neues Bild im Arbeitsmaterial (wie ein Upload) – Pfad und Adresse."""
    folder = os.path.join(OUTPUT_DIR, UPLOAD_SUBFOLDER)
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{time.strftime('%Y-%m-%d_%H-%M-%S')}_{uuid.uuid4().hex[:6]}_{suffix}.png")
    return path, pattern_link(path)


def crop_picture(body):
    """Zuschneiden: der Ausschnitt (x, y, Breite, Höhe als Anteile 0 … 1) als neues Bild."""
    path = url_to_path(body.get("url"))
    if not path:
        raise ValueError("Dieses Bild gibt es nicht (mehr).")
    from PIL import Image
    with Image.open(path) as im:
        im.load()
        w, h = im.size
        box = [clamp_number(body.get(k), 0.0, 1.0, d) for k, d in (("x", 0.0), ("y", 0.0), ("w", 1.0), ("h", 1.0))]
        left, top = round(box[0] * w), round(box[1] * h)
        right, bottom = min(w, left + round(box[2] * w)), min(h, top + round(box[3] * h))
        if right - left < 16 or bottom - top < 16:
            raise ValueError("Der Ausschnitt ist zu klein.")
        target, url = work_file("zugeschnitten")
        im.crop((left, top, right, bottom)).save(target)
    return {"url": url}


def padded_canvas(path, ratio):
    """Die Leinwand im Zielformat: das Bild in der Mitte, die neuen Ränder mit verwischten Randpixeln gefüllt
    (daran orientiert sich das Bildmodell). Gibt Leinwand und den Platz des Originals zurück."""
    from PIL import Image, ImageFilter
    im = Image.open(path).convert("RGB")
    w, h = im.size
    if w / h < ratio:
        cw, ch = round(h * ratio), h
    else:
        cw, ch = w, round(w / ratio)
    x, y = (cw - w) // 2, (ch - h) // 2
    canvas = im.resize((cw, ch), Image.BICUBIC).filter(ImageFilter.GaussianBlur(max(cw, ch) / 24))
    canvas.paste(im, (x, y))
    return canvas, (x, y, w, h), im


def run_extend(job_id, url, ratio):
    state = extend_jobs[job_id]
    state.update(status="in_progress", schritt="malt die Ränder weiter", start=time.time())
    padded = None
    try:
        from PIL import Image, ImageDraw, ImageFilter
        path = url_to_path(url)
        if not path:  # inzwischen im Studio gelöscht
            raise ValueError("Dieses Bild gibt es nicht (mehr).")
        canvas, (x, y, w, h), original = padded_canvas(path, ratio)
        padded, padded_url = work_file("leinwand")
        canvas.save(padded)
        free_ollama_vram()
        comfy("POST", "/free", {"unload_models": True, "free_memory": True})
        workflow = numbered(edit_workflow("bearbeiten", {"prompt": EXTEND_PROMPT, "source_image_url": padded_url,
                                                          "resolution": "2 MP", "_uebersetzen": False}, False))
        prompt_id = comfy("POST", "/prompt", {"prompt": workflow})["prompt_id"]
        lost = [0]
        while True:
            entry = comfy_entry(prompt_id, lost)
            if entry:
                break
            if job_id in canceled:
                comfy("POST", "/interrupt", {})
            time.sleep(1)
        if job_id in canceled:
            state.update(status="canceled")
            return
        if (entry.get("status") or {}).get("status_str") != "success":
            raise ValueError("ComfyUI konnte die Erweiterung nicht malen.")
        made = next((p for _, p in saved_outputs(entry) if p.endswith(".png")), None)
        if not made:
            raise ValueError("Die Erweiterung kam nicht an.")
        # das Original wieder pixelgenau in die Mitte, mit weichem Übergang zu den neuen Rändern
        result = Image.open(made).convert("RGB").resize(canvas.size, Image.LANCZOS)
        feather = max(4, round(min(w, h) * 0.04))
        mask = Image.new("L", canvas.size, 0)
        ImageDraw.Draw(mask).rectangle((x + feather, y + feather, x + w - feather, y + h - feather), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(feather / 2))
        layer = Image.new("RGB", canvas.size)
        layer.paste(original, (x, y))
        result.paste(layer, (0, 0), mask)
        target, final_url = work_file("erweitert")
        result.save(target)
        state.update(status="completed", schritt="fertig", url=final_url)
    except (ValueError, OSError, ComfyDown) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:300])
    finally:  # die Hilfsleinwand nicht im Arbeitsmaterial liegen lassen – auch nicht nach Fehler oder Abbruch
        if padded and os.path.exists(padded):
            os.remove(padded)


def start_extend(body):
    """Erweitern: die fehlenden Ränder zum Zielformat malen lassen – in der Warteschlange wie jedes Bild."""
    url, ratio = body.get("url"), aspect_value(body.get("aspect"))
    if not url_to_path(url) or not ratio or not 0.25 <= ratio <= 4:
        raise ValueError("Bild oder Seitenverhältnis fehlt.")
    job_id = str(uuid.uuid4())
    extend_jobs[job_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte"}
    with render_lock:
        render_queue.append({"id": job_id, "model": "local/tool/bearbeiten", "body": {},
                             "run": lambda job: run_extend(job_id, url, ratio)})
        render_lock.notify_all()
    return {"id": job_id}


def extend_status(job_id):
    state = extend_jobs.get(job_id)
    if not state:
        raise ValueError("Diesen Auftrag kennt die Brücke nicht (mehr).")
    return {k: state[k] for k in ("status", "schritt", "url", "fehler") if k in state}


def pattern_error(lines):
    text = "\n".join(lines)
    if "out of memory" in text.lower() or "Grafikspeicher voll" in text:
        return ("Der Grafikspeicher ist beim Rechnen dreimal vollgelaufen – wahrscheinlich belegt ein anderes "
                "Programm immer mehr davon. Das Programm schließen und nochmal versuchen.")
    errors = [line for line in lines if "Error" in line or "Fehler" in line]
    return (errors[-1] if errors else (lines[-1] if lines else "ChatGarment ist ohne Meldung abgebrochen."))[:300]


def pattern_files(bild, a4, gross, foto, kleidung=None):
    """Was ins ZIP eines Projekts gehört: [(Pfad, Name im ZIP)] – nur, was es wirklich gibt."""
    files = [(bild, "Zuschnittplan.png"), (a4, "Schnittmuster A4 zum Ausdrucken.pdf")]
    files += [(path, f"Originalgröße {teil} (Plotter).pdf") for teil, path in gross]
    files += [(foto, "Foto" + os.path.splitext(foto or "")[1]),
              (kleidung, "Kleidung vorne und hinten" + os.path.splitext(kleidung or "")[1])]
    return [(path, name) for path, name in files if path and os.path.isfile(path)]


def pattern_result(result, source, stamp, ablauf="schneiderei"):
    """Für das Studio: Links auf Zuschnittplan und PDFs; dazu ein Projekt mit allen Dateien als ZIP unter
    Ergebnisse/KI-Schneider-Mappen (kommt später die Mappe dazu, übernimmt sie das ZIP)."""
    titel = " und ".join(k["name"] for k in result.get("kleidung") or []) or "Schnittmuster"
    gross, teile = [], []
    for teil in result["teile"]:
        name = PATTERN_PARTS.get(teil["teil"], teil["teil"])
        if teil.get("pdf"):
            gross.append({"teil": name, "url": pattern_link(teil["pdf"])})
            teile.append((name, teil["pdf"]))
    projekt = save_project(stamp, titel, None, result["zuschnittplan"],
                           pattern_files(result["zuschnittplan"], result["a4"], teile, source), ablauf=ablauf, art="schnitt")
    return {"bild": pattern_link(result["zuschnittplan"]), "a4": pattern_link(result["a4"]),
            "a4_seiten": result.get("a4_seiten"), "stoffbedarf_m": result.get("stoffbedarf_m"), "gross": gross,
            "kleidung": result.get("kleidung") or [], "schnittteile": result.get("schnittteile") or [],
            "masse": result.get("masse"), "eigene_masse": bool(result.get("eigene_masse")),
            "nahtzugabe_cm": result.get("nahtzugabe_cm", 0), "sekunden": result.get("sekunden"),
            "projekt": projekt["id"], "ablage": project_place(projekt)}


PATTERN_MEMORY_FULL = 3  # Exit-Code von schnittmuster.py: Grafikspeicher beim Schreiben vollgelaufen


def pattern_process(state, source, out, extra, protocol, options, note=""):
    """Ein Lauf von chatgarment/schnittmuster.py – gibt (Exit-Code, Ergebnis, letzte Zeilen) zurück."""
    proc = subprocess.Popen([os.path.join(PATTERN_DIR, "venv", "bin", "python"), "-I",
                             os.path.join(PATTERN_DIR, "schnittmuster.py"), source, out, "--mehr-int8", str(extra),
                             "--masse", json.dumps(options["masse"]), "--naht", str(options["naht"])],
                            cwd=PATTERN_DIR, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    state["prozess"] = proc
    result, tail = None, []
    try:
        for line in proc.stdout:
            line = line.rstrip()
            if line.startswith("ERGEBNIS "):
                result = json.loads(line[len("ERGEBNIS "):])
                continue
            protocol.write(line + "\n")
            protocol.flush()
            if line.startswith("SCHRITT "):
                state["schritt"] = line[len("SCHRITT "):] + note
            elif line.strip():
                tail = (tail + [line])[-25:]
        proc.wait()
    finally:
        state.pop("prozess", None)
    return proc.returncode, result, tail


def run_pattern(request_id, source, allowed, options):
    state = pattern_jobs[request_id]
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    out = os.path.join(OUTPUT_DIR, "studio", "schnittmuster", stamp)
    protocol = None
    try:
        # Läuft der Speicher beim Schreiben doch voll (ein anderes Programm wollte zwischendurch Platz),
        # startet ChatGarment frisch und sparsamer neu – im selben Prozess weiterzurechnen ist auf ROCm unsicher.
        for attempt in range(3):
            if request_id in canceled:
                state.update(status="canceled", schritt="abgebrochen")
                return
            if not make_room(state, allowed):
                return
            if protocol is None:
                os.makedirs(out, exist_ok=True)
                protocol = open(os.path.join(out, "protokoll.txt"), "w")  # Speicher, int8-Blöcke, Zeiten
                state["start"] = time.time()
            state.update(status="in_progress", schritt="Modell wird geladen")
            code, result, tail = pattern_process(state, source, out, 4 * attempt, protocol, options,
                                                 " · Speicher war knapp, rechnet sparsamer" if attempt else "")
            if code != PATTERN_MEMORY_FULL:
                break
            protocol.write(f"--- Grafikspeicher voll: neuer Versuch mit {4 * (attempt + 1)} zusätzlichen int8-Blöcken\n")
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
        elif code or not result:
            print("[bruecke] ChatGarment gescheitert:\n" + "\n".join(tail), flush=True)
            state.update(status="failed", fehler=pattern_error(tail))
        else:
            remember_duration(duration_key("chatgarment", {}), time.time() - state["start"])
            state.update(status="completed", schritt="fertig",
                         ergebnis=pattern_result(result, source, stamp, options.get("ablauf", "schneiderei")))
    except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
        state.update(status="failed", fehler=str(err)[:300])
        print(f"[bruecke] ChatGarment {request_id}: {err}", flush=True)
    finally:
        if protocol:
            protocol.close()


# --- Fashion-Werkstatt: 3D-Kleidung aus dem Schnittmuster -------------------------------------------
# Aus denselben Schnittdaten wie die Druck-PDFs (GarmentCode-Spezifikation: Teile, Kanten, Nähte) näht GarmentCodes
# eigene Stoffsimulation (pygarment.meshgen, XPBD im Warp-Fork von GarmentCodeData) das Kleidungsstück zusammen und
# lässt es auf den Körper fallen – eine echte Simulation, keine nur geometrische Ansicht. Warp rechnet hier auf der
# CPU (CUDA gibt es auf der AMD-Karte nicht), je Teil einige Minuten, außerhalb der Warteschlange und alle Teile
# gleichzeitig. Danach rendert Blender in der Warteschlange (EEVEE im Studiolicht, die Stofftextur backt Cycles):
# Ansicht, Nahaufnahme, Drehansicht, Blender-Szene, GLB und OBJ. Umgebung: kleidung3d/ (siehe drapieren.py und
# blender_kleidung.py).
# Der Warp-Fork steht unter der NVIDIA Source Code License – nur für Forschung und Evaluation.
GARMENT3D_DIR = os.path.join(STUDIO_DIR, "kleidung3d")
GARMENT3D_PYTHON = os.path.join(GARMENT3D_DIR, "venv", "bin", "python")
GARMENT3D_OUT = os.path.join(OUTPUT_DIR, "studio", "kleidung3d")
GARMENT3D_FABRICS = ("uni", "karo", "streifen", "jeans")
GARMENT3D_DEFAULT = {"upper": {"muster": "uni", "farbe": "#b5482f"}, "lower": {"muster": "karo", "farbe": "#2f4f7f"},
                     "wholebody": {"muster": "uni", "farbe": "#4b3f72"}}
GARMENT3D_FRAMES = 405  # GarmentCode hält den Bund 400 Bilder lang fest (attachment_frames) – so lange mindestens
# GarmentCodes Fehlerarten, nach denen kein brauchbares Kleidungsstück herauskommt (die übrigen sind Hinweise)
GARMENT3D_FATAL = {"crashes", "gt_edges_creation", "fast_finish", "frame_timeout", "simulation_timeout"}
GARMENT3D_HINTS = {"static_equilibrium": "nicht ganz zur Ruhe gekommen",
                   "cloth_body_intersection": "stellenweise im Körper", "cloth_self_intersection": "Stoff durchdringt sich"}
garment3d_jobs = {}  # Kennung → Stand für das Studio


def garment3d_missing():
    """Was für „3D-Kleidung simulieren“ auf diesem PC fehlt – leer, wenn alles da ist."""
    missing = []
    if not (os.path.exists(GARMENT3D_PYTHON) and os.path.exists(os.path.join(GARMENT3D_DIR, "drapieren.py"))):
        missing.append("die Umgebung ~/ki-studio/kleidung3d")
    if not os.path.isdir(os.path.join(PATTERN_DIR, "GarmentCodeRC", "pygarment", "meshgen")):
        missing.append("GarmentCode (~/ki-studio/chatgarment/GarmentCodeRC)")
    if not shutil.which("blender"):
        missing.append("Blender")
    return missing


def garment3d_pattern(schnitt):
    """Die Kleidungsstücke eines Schnittmusters als [(Name, Art, Spezifikation)] – gefunden über die Adresse seines
    Zuschnittplans, also nur unter output/studio/schnittmuster. Dort hat auch jedes ältere Schnittmuster seine
    Spezifikationen; an der Erzeugung der Schnittmuster ändert sich nichts."""
    plan = url_to_path((schnitt or {}).get("bild"))
    base = os.path.join(OUTPUT_DIR, "studio", "schnittmuster") + os.sep
    missing = "Zu diesem Schnitt fehlen die Schnittdaten – das Schnittmuster bitte neu erstellen."
    if not plan or not plan.startswith(base):
        raise ValueError(missing)
    folder = os.path.dirname(plan)
    try:
        with open(os.path.join(folder, "ergebnis.json")) as fh:
            result = json.load(fh)
    except (OSError, ValueError):
        raise ValueError(missing)
    teile = result.get("teile") or []
    kleidung = result.get("kleidung") or []
    parts = []
    for index, teil in enumerate(teile):
        spec = os.path.realpath(str(teil.get("spezifikation") or ""))
        art = teil.get("teil") if teil.get("teil") in GARMENT3D_DEFAULT else "upper"
        if not (spec.startswith(folder + os.sep) and os.path.isfile(spec)):
            continue
        # beide Listen in der Reihenfolge Oberteil, Unterteil, Ganzkörper (chatgarment/schnittmuster.py)
        name = kleidung[index].get("name") if len(kleidung) == len(teile) else None
        parts.append((str(name or PATTERN_PARTS.get(art, "Kleidungsstück")), art, spec))
    if not parts:
        raise ValueError("In diesem Schnittmuster stecken keine Schnittteile für GarmentCode.")
    return parts


def garment3d_folder(result_id):
    if not re.fullmatch(r"[0-9_-]{19}", str(result_id or "")):
        raise ValueError("Unbekannte 3D-Kleidung")
    folder = os.path.join(GARMENT3D_OUT, result_id)
    if not os.path.isdir(folder):
        raise ValueError("Diese 3D-Kleidung gibt es nicht mehr.")
    return folder


def enqueue_garment3d(data):
    """Baustein „3D-Kleidung simulieren“: data = {schnitt: das Ergebnis des Schnittmusters, stoffe: {upper|lower|
    wholebody: {muster, farbe}}}. Gibt die Kennung zurück; den Stand fragt das Studio mit garment3d_status ab."""
    missing = garment3d_missing()
    if missing:
        raise ValueError("Für die 3D-Kleidung fehlt auf diesem PC: " + ", ".join(missing) + ".")
    schnitt = data.get("schnitt") if isinstance(data.get("schnitt"), dict) else {}
    parts = garment3d_pattern(schnitt)
    wahl = data.get("stoffe") if isinstance(data.get("stoffe"), dict) else {}
    stoffe = {}
    for art, standard in GARMENT3D_DEFAULT.items():
        eigen = wahl.get(art) if isinstance(wahl.get(art), dict) else {}
        farbe = str(eigen.get("farbe") or "")
        stoffe[art] = {"muster": eigen.get("muster") if eigen.get("muster") in GARMENT3D_FABRICS else standard["muster"],
                       "farbe": farbe if re.fullmatch(r"#[0-9a-fA-F]{6}", farbe) else standard["farbe"]}
    request_id = str(uuid.uuid4())
    garment3d_jobs[request_id] = {"status": "in_progress", "schritt": "Schnittteile werden vernetzt",
                                  "start": time.time(), "teile": {}, "prozesse": []}
    threading.Thread(target=run_garment3d, args=(request_id, parts, stoffe, schnitt.get("projekt")),
                     daemon=True).start()
    return request_id


def garment3d_part(state, name, spec, out, protocol, lock, darunter=()):
    """Ein Kleidungsstück mit kleidung3d/drapieren.py, auf der CPU mit niedriger Priorität (der PC bleibt bedienbar).
    darunter: schon drapierte Kleidung (…_sim.obj), über die es fällt. Gibt (Exit-Code, Ergebnis, letzte Zeilen)
    zurück."""
    info = state["teile"][name] = {"schritt": "vernetzen", "bild": 0}
    proc = subprocess.Popen(["nice", "-n", "10", GARMENT3D_PYTHON, "-I", os.path.join(GARMENT3D_DIR, "drapieren.py"),
                             spec, out, *[arg for obj in darunter for arg in ("--darunter", obj)]],
                            cwd=GARMENT3D_DIR, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    state["prozesse"].append(proc)
    result, tail = None, []
    for line in proc.stdout:
        line = line.rstrip()
        if line.startswith("ERGEBNIS "):
            result = json.loads(line[len("ERGEBNIS "):])
            continue
        with lock:
            protocol.write(f"[{name}] {line}\n")
            protocol.flush()
        if line.startswith("SCHRITT "):
            info["schritt"] = line[len("SCHRITT "):]
        elif line.startswith("FORTSCHRITT "):
            info["bild"] = int(line.split()[1])
        elif line.strip():
            tail = (tail + [line])[-20:]
    proc.wait()
    info["fertig"] = True
    return proc.returncode, result, tail


def garment3d_failed(answer):
    """Warum aus einem Kleidungsstück (Antwort von garment3d_part) nichts Brauchbares wurde – None, wenn es gut ist."""
    code, result, tail = answer or (1, None, [])
    fails = set(((result or {}).get("simulation") or {}).get("fehler") or {})
    if code or not result or not result.get("drapiert") or fails & GARMENT3D_FATAL:
        return ", ".join(sorted(fails & GARMENT3D_FATAL)) or (tail[-1] if tail else f"Exit-Code {code}")
    return None


def garment3d_hints(result):
    """GarmentCodes Hinweise zu einem Kleidungsstück als Text. Liegt es über anderer Kleidung, gehört die (3 mm dicker)
    zu dem Hindernis, an dem GarmentCode Durchdringungen zählt – steckt dann kein Punkt im Körper, liegt es nur auf."""
    ueber = " und ".join(result.get("ueber") or [])
    im_koerper = (result.get("drapiert") or {}).get("punkte_im_koerper")
    hints = []
    for fail in (result.get("simulation") or {}).get("fehler") or {}:
        if fail == "cloth_body_intersection" and ueber:
            hints.append(f"stellenweise im Körper oder in „{ueber}“" if im_koerper else f"liegt stellenweise eng auf „{ueber}“")
        elif fail in GARMENT3D_HINTS:
            hints.append(GARMENT3D_HINTS[fail])
    return hints


def garment3d_blender(state, out, done, stoffe, protocol, lock):
    """Blender: Szene mit Körper, Stoffmaterial (auf GarmentCodes UV-Layout, also im Fadenlauf), Licht und Kamera;
    Ansicht, Nahaufnahme, Drehansicht, .blend, GLB und OBJ. Zuerst auf der Grafikkarte, sonst auf der CPU."""
    os.makedirs(os.path.join(out, "obj"), exist_ok=True)
    auftrag = {"kleidung": [{"obj": result["drapiert"]["datei"], "uv_cm": result["uv_cm"], "name": name,
                             **stoffe[art]} for name, art, result in done],
               "koerper": done[0][2]["koerper"], "bild": os.path.join(out, "ansicht.png"),
               "detail": os.path.join(out, "nahaufnahme.png"),
               # 96 Bilder rundherum = eine Umdrehung in 4 s (24 Bilder/s): daraus wird drehung.mp4, und im Studio
               # dreht sich die Figur damit von selbst
               "drehung": {"ordner": os.path.join(out, "drehung"), "bilder": 96, "aufloesung": [480, 600], "samples": 12},
               "blend": os.path.join(out, "szene.blend"), "glb": os.path.join(out, "kleidung.glb"),
               "obj": os.path.join(out, "obj", "kleidung.obj"), "aufloesung": [1024, 1280], "samples": 96}
    # Fedoras Blender bringt eine OCIO-2.5-Farbkonfiguration mit, liest aber nur 2.4 – die Kopie in kleidung3d/ocio
    # (nur die Versionszeile geändert) gibt ihm sein Farbmanagement (AgX) zurück
    env = dict(os.environ, OCIO=os.path.join(GARMENT3D_DIR, "ocio", "config.ocio"))
    for gpu in (True, False):
        auftrag["gpu"] = gpu
        write_json(os.path.join(out, "auftrag.json"), auftrag)
        proc = subprocess.Popen([shutil.which("blender"), "-b", "--factory-startup", "--python",
                                 os.path.join(GARMENT3D_DIR, "blender_kleidung.py"), "--",
                                 os.path.join(out, "auftrag.json")],
                                cwd=out, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        state["prozesse"].append(proc)
        result = None
        for line in proc.stdout:
            if line.startswith("ERGEBNIS "):
                result = json.loads(line[len("ERGEBNIS "):])
                continue
            with lock:
                protocol.write("[Blender] " + line)
        proc.wait()
        if result and proc.returncode == 0:
            return result
        if state.get("abgebrochen"):
            break
        with lock:
            protocol.write(f"--- Blender ist {'auf der Grafikkarte' if gpu else 'auf der CPU'} gescheitert "
                           f"(Exit-Code {proc.returncode})\n")
    raise ValueError("Blender konnte das Kleidungsstück nicht rendern (Einzelheiten in protokoll.txt).")


def garment3d_video(out, bilder):
    """Aus den Drehbildern das MP4 „drehung.mp4“ (eine Umdrehung, in Schleife abspielbar) – None, wenn es nicht klappt
    oder es (wie bei älteren Aufträgen) nur wenige Bilder sind."""
    if len(bilder) < 24:
        return None
    video = os.path.join(out, "drehung.mp4")
    enc = subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "24", "-i", os.path.join(out, "drehung", "%02d.jpg"),
                          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", video],
                         capture_output=True, text=True, timeout=300)
    return video if enc.returncode == 0 and os.path.exists(video) else None


def garment3d_report(done, failed, files, koerper_angepasst):
    """Der Prüfbericht als Text: was für eine Simulation das ist, und was die Prüfung je Kleidungsstück ergab."""
    zahl = lambda wert, stellen=1: f"{wert:.{stellen}f}".replace(".", ",")  # noqa: E731
    lines = ["3D-Kleidung – Prüfbericht", time.strftime("%d.%m.%Y %H:%M"), "",
             "Art: echte Stoffsimulation – keine nur geometrische 3D-Ansicht.",
             "Schnittdaten: dieselbe GarmentCode-Spezifikation wie die Druck-PDFs (Teile, Kanten, Nähte).",
             "Simulation: GarmentCode (pygarment.meshgen), XPBD-Löser im NVIDIA-Warp-Fork von GarmentCodeData",
             "(Warp 1.0.0-beta.6), hier auf dem Prozessor. Nähte als Federn, Schwerkraft, Körper- und Selbstkollision.",
             "Körper: " + ("GarmentCodes Durchschnittskörper, zonenweise an die eigenen Maße angenähert (Näherung)."
                           if koerper_angepasst else "GarmentCodes Durchschnittskörper (mean_all)."),
             "Stoff: GarmentCodes Standardwerte (default_sim_props.yaml) – nicht der echte Stoff; das Muster im Bild",
             "ist nur aufgemalt.", ""]
    for name, _art, result in done:
        sim, drape = result.get("simulation") or {}, result["drapiert"]
        dehnung = drape.get("dehnung_prozent") or {}
        abstand = drape.get("abstand_koerper_cm") or {}
        hinweise = garment3d_hints(result)
        ueber = " und ".join(result.get("ueber") or [])
        lines += [f"{name}: {result['teile']} Schnittteile, {result['naehte']} Nähte, {drape['punkte']} Punkte, "
                  f"{drape['dreiecke']} Dreiecke",
                  *([f"  Fällt über „{ueber}“: die schon drapierte Kleidung war beim Simulieren Teil des Hindernisses"]
                    if ueber else []),
                  f"  Simulation: {sim.get('bilder')} Bilder in {zahl(sim.get('sekunden') or 0, 0)} s"
                  + (f" – Hinweis: {', '.join(hinweise)}" if hinweise else " – zur Ruhe gekommen"),
                  f"  Durchdringungen (GarmentCodes Prüfung): {f'Körper und „{ueber}“' if ueber else 'Körper'} "
                  f"{sim.get('koerper_kollisionen')}, Stoff in sich {sim.get('selbst_kollisionen')}",
                  f"  Abstand zur Körperoberfläche: mindestens {zahl(abstand.get('min', 0), 2)} cm, Median "
                  f"{zahl(abstand.get('median', 0), 2)} cm; Punkte im Körper: {drape.get('punkte_im_koerper')}",
                  f"  Stofffläche: Schnitt {zahl(result.get('schnitt_flaeche_m2') or 0, 3)} m², drapiert "
                  f"{zahl(drape['flaeche_m2'], 3)} m²",
                  f"  Dehnung der Kanten gegenüber dem Schnitt: Median {zahl(dehnung.get('median', 0))} %, "
                  f"95 % unter {zahl(dehnung.get('95_prozent', 0))} %", ""]
    for name, fehler in failed:
        lines += [f"{name}: gescheitert – {fehler}", ""]
    lines += [f"Render: Blender, EEVEE im Studiolicht; Stofftextur gebacken mit Cycles – {files.get('geraet', '?')}.",
              "Lizenzen: GarmentCode MIT; NVIDIA-Warp-Fork NVIDIA Source Code License – nur für Forschung und",
              "Evaluation, nicht kommerziell; Körpermodell auf SMPL-Grundlage (CC BY 4.0).",
              "", "Ablauf, Prüfung und Bericht: " + URHEBER + "."]
    return "\n".join(lines) + "\n"


def garment3d_summary(done, failed, files, out, koerper_angepasst, seconds):
    """Was das Studio vom Ergebnis braucht (und die Mappe später aus ergebnis.json liest)."""
    teile = []
    for name, art, result in done:
        sim, drape = result.get("simulation") or {}, result["drapiert"]
        teile.append({"name": name, "art": art, "teile": result["teile"], "naehte": result["naehte"],
                      "punkte": drape["punkte"], "dreiecke": drape["dreiecke"], "bilder": sim.get("bilder"),
                      "sekunden": sim.get("sekunden"), "ueber": result.get("ueber") or [],
                      "hinweise": garment3d_hints(result),
                      "im_koerper": drape.get("punkte_im_koerper"),
                      "abstand_min_cm": (drape.get("abstand_koerper_cm") or {}).get("min"),
                      "dehnung_median": (drape.get("dehnung_prozent") or {}).get("median"),
                      "dehnung_95": (drape.get("dehnung_prozent") or {}).get("95_prozent"),
                      "schnitt_m2": result.get("schnitt_flaeche_m2"), "drapiert_m2": drape.get("flaeche_m2")})
    return {"id": os.path.basename(out), "bild": pattern_link(files["bild"]), "detail": pattern_link(files["detail"]),
            "drehung": [pattern_link(path) for path in files.get("drehung") or []],
            **({"video": pattern_link(files["video"])} if files.get("video") else {}),
            "glb": pattern_link(files["glb"]), "blend": pattern_link(files["blend"]), "teile": teile,
            "fehlgeschlagen": [{"name": name, "fehler": fehler} for name, fehler in failed],
            "koerper": "angepasst" if koerper_angepasst else "durchschnitt", "geraet": files.get("geraet", ""),
            "sekunden": round(seconds)}


def garment3d_files(out):
    """Was von der 3D-Kleidung in ein ZIP gehört: [(Pfad, Name im ZIP)] – nur, was es wirklich gibt."""
    files = [(os.path.join(out, "ansicht.png"), "3D-Kleidung Ansicht.png"),
             (os.path.join(out, "nahaufnahme.png"), "3D-Kleidung Nahaufnahme.png"),
             (os.path.join(out, "drehung.mp4"), "3D-Kleidung Drehung.mp4"),
             (os.path.join(out, "kleidung.glb"), "3D-Kleidung.glb"),
             (os.path.join(out, "szene.blend"), "3D-Kleidung.blend"),
             (os.path.join(out, "pruefbericht.txt"), "3D-Kleidung Prüfbericht.txt")]
    obj = os.path.join(out, "obj")
    if os.path.isdir(obj):
        files += [(os.path.join(obj, name), f"3D-Kleidung OBJ/{name}") for name in sorted(os.listdir(obj))]
    return [(path, name) for path, name in files if os.path.isfile(path)]


def add_to_project_zip(project_id, files):
    """Ein Projekt nur aus dem Schnittmuster bekommt die 3D-Dateien in sein ZIP – dasselbe ZIP unter Ergebnisse.
    Alles andere darin bleibt; eine frühere 3D-Kleidung wird ersetzt. Gibt die Ablage zurück (oder None)."""
    project = load_project(project_id) if project_id else None
    if not project or not project_place(project):
        return None
    zip_path = project_file(project_id, ".zip")
    if not os.path.isfile(zip_path):
        return None
    with tempfile.TemporaryDirectory() as tmp:
        keep = []
        with zipfile.ZipFile(zip_path) as archive:
            for index, info in enumerate(archive.infolist()):
                if info.filename == "Lies mich.txt" or info.filename.startswith("3D-Kleidung") or info.is_dir():
                    continue
                target = os.path.join(tmp, str(index))
                with archive.open(info) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                keep.append((target, info.filename))
        write_zip(zip_path + ".neu", keep + files, project["titel"])
    os.replace(zip_path + ".neu", zip_path)
    if project.get("ablage_ordner"):  # als Ordner abgelegt: die 3D-Dateien kommen dort hinein
        ablage = project["ablage_ordner"]
        if not os.path.isdir(ablage):
            return None
        for name in os.listdir(ablage):
            if name.startswith("3D-Kleidung"):
                old = os.path.join(ablage, name)
                shutil.rmtree(old) if os.path.isdir(old) and not os.path.islink(old) else os.remove(old)
        fill_folder(ablage, zip_path, files)
    else:
        # unter Ergebnisse liegt ein zweiter Name der alten Datei: auf die neue zeigen lassen
        ablage = project["ablage_zip"]
        publish(zip_path, ablage + ".neu")
        os.replace(ablage + ".neu", ablage)
    project["dateien"] = [name for _, name in keep + files]
    write_json(project_file(project_id, ".json"), project)
    return ablage


def garment3d_new_folder():
    """Ein eigener Ordner je Auftrag, nach der Uhrzeit benannt – starten zwei in derselben Sekunde, bekommt der
    zweite die nächste freie (mkdir legt nur an, was es noch nicht gibt)."""
    moment = time.time()
    os.makedirs(GARMENT3D_OUT, exist_ok=True)
    while True:
        out = os.path.join(GARMENT3D_OUT, time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(moment)))
        try:
            os.mkdir(out)
            return out
        except FileExistsError:
            moment += 1


def run_garment3d(request_id, parts, stoffe, projekt):
    state = garment3d_jobs[request_id]
    out = garment3d_new_folder()
    lock = threading.Lock()
    protocol = open(os.path.join(out, "protokoll.txt"), "w")
    try:
        answers = {}

        def together(group, darunter=()):
            def one(name, art, spec):
                answers[name] = garment3d_part(state, name, spec, os.path.join(out, art), protocol, lock, darunter)

            workers = [threading.Thread(target=one, args=part, daemon=True) for part in group]
            for worker in workers:
                worker.start()
            for worker in workers:
                worker.join()

        # erst die Hose, dann fällt das Oberteil darüber – jedes allein auf dem Körper simuliert, steckten beide am
        # Bund ineinander (die Hose drückte durchs T-Shirt)
        unten = [part for part in parts if part[1] == "lower"]
        oben = [part for part in parts if part[1] != "lower"] if unten else []
        for part in unten + oben:  # in dieser Reihenfolge stehen sie auch im Studio
            state["teile"][part[0]] = {"schritt": "vernetzen", "bild": 0, "wartet": part in oben}
        together(unten or parts)
        if oben and request_id not in canceled:
            fertig = [name for name, _art, _spec in unten if not garment3d_failed(answers.get(name))]
            together(oben, [answers[name][1]["drapiert"]["datei"] for name in fertig])
            for name, _art, _spec in oben:
                result = (answers.get(name) or (1, None, []))[1]
                if result and fertig:
                    result["ueber"] = fertig
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
            return
        done, failed = [], []
        for name, art, _spec in parts:
            _code, result, tail = answers.get(name) or (1, None, [])
            reason = garment3d_failed(answers.get(name))
            if reason:
                print(f"[bruecke] 3D-Kleidung {name} gescheitert:\n" + "\n".join(tail), flush=True)
                failed.append((name, f"Simulation gescheitert ({reason[:160]})"))
            else:
                done.append((name, art, result))
        if not done:
            state.update(status="failed", fehler="; ".join(f"{name}: {why}" for name, why in failed)[:400])
            return

        # Blender rechnet auf der Grafikkarte – also in der Warteschlange, nie gleichzeitig mit ComfyUI
        finished = threading.Event()

        def render(_job):
            try:
                state.update(phase="blender", blender_start=time.time(),
                             schritt="Blender rendert Ansicht, Nahaufnahme und die 360°-Drehung")
                state["dateien"] = garment3d_blender(state, out, done, stoffe, protocol, lock)
                remember_duration(duration_key("kleidung3d", {}), time.time() - state["blender_start"])
            except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
                state["blender_fehler"] = str(err)[:300]
            finally:
                finished.set()

        state.update(phase="warten", schritt="wartet auf die Grafikkarte (Blender)")
        with render_lock:
            render_queue.append({"id": request_id, "model": "kleidung3d", "body": {}, "run": render})
            render_lock.notify_all()
        while not finished.wait(1):
            if request_id in canceled and state.get("phase") == "warten":
                state.update(status="canceled", schritt="abgebrochen")
                return
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
            return
        if not state.get("dateien"):
            state.update(status="failed", fehler=state.get("blender_fehler") or "Blender ist gescheitert.")
            return
        state["schritt"] = "macht das 360°-Video"
        video = garment3d_video(out, state["dateien"].get("drehung") or [])
        if video:
            state["dateien"]["video"] = video
        angepasst = any(result.get("koerper_angepasst") for _, _, result in done)
        with open(os.path.join(out, "pruefbericht.txt"), "w") as fh:
            fh.write(garment3d_report(done, failed, state["dateien"], angepasst))
        summary = garment3d_summary(done, failed, state["dateien"], out, angepasst, time.time() - state["start"])
        try:
            ablage = add_to_project_zip(projekt, garment3d_files(out))
        except (OSError, ValueError, zipfile.BadZipFile) as err:
            print(f"[bruecke] 3D-Kleidung: ZIP des Projekts nicht ergänzt: {err}", flush=True)
            ablage = None
        if ablage:
            summary["ablage"] = ablage.replace(os.path.expanduser("~"), "~", 1)
        write_json(os.path.join(out, "ergebnis.json"), summary)
        state.update(status="completed", schritt="fertig", ergebnis=summary)
    except Exception as err:  # noqa: BLE001
        state.update(status="failed", fehler=str(err)[:300])
        print(f"[bruecke] 3D-Kleidung {request_id}: {err}", flush=True)
    finally:
        protocol.close()


def garment3d_status(request_id):
    state = garment3d_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen 3D-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler") if key in state}
    teile = state.get("teile") or {}
    if state["status"] == "in_progress" and not state.get("phase") and teile:
        # „Stoff fällt · Hose 230, T-Shirt danach (von etwa 405 Bildern)“ – das Oberteil fällt erst über die fertige Hose
        if any(info.get("bild") for info in teile.values()):
            werte = [f"{name} " + ("fertig" if info.get("fertig") else "danach" if info.get("wartet")
                                   else str(info.get("bild") or 0))
                     for name, info in teile.items()]
            answer["schritt"] = f"Stoff fällt auf den Körper · {', '.join(werte)} (von etwa {GARMENT3D_FRAMES} Bildern)"
        else:
            answer["schritt"] = next(iter(teile.values())).get("schritt") or answer.get("schritt")
    if state.get("phase") == "warten":
        with render_lock:
            place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
        if place:
            answer["schritt"] = f"wartet auf die Grafikkarte (Platz {place + 1})"
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
        # für den Balken: die Simulation (Bilder je Teil) gut vier Fünftel, Blender den Rest
        sim = [1.0 if info.get("fertig") else min((info.get("bild") or 0) / GARMENT3D_FRAMES, 0.97)
               for info in teile.values()]
        anteil = 0.82 * (sum(sim) / len(sim) if sim else 0.0)
        if state.get("phase") == "blender":
            anteil = 0.82 + 0.18 * min((time.time() - state.get("blender_start", time.time())) /
                                       estimate_seconds("kleidung3d", {}), 0.97)
        answer["fortschritt"] = round(anteil, 3)
    return answer


def cancel_garment3d(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = garment3d_jobs.get(request_id)
    if not state:
        return
    state["abgebrochen"] = True
    for proc in state.get("prozesse") or []:
        if proc.poll() is None:
            proc.terminate()


def garment3d_action(data):
    """An einer 3D-Kleidung: „blender“ (im offenen Blender laden, sonst Blender mit der Szene starten), „zeigen“."""
    folder = garment3d_folder(data.get("id"))
    action = data.get("aktion")
    if action == "zeigen":
        show_in_file_manager(os.path.join(folder, "szene.blend"))
        return {"ok": True}
    if action == "blender":
        glb, blend = os.path.join(folder, "kleidung.glb"), os.path.join(folder, "szene.blend")
        try:  # im offenen Blender: das GLB dazuladen (die eigene Szene bleibt)
            answer = blender_send({"befehl": "import", "pfad": glb}, timeout=120)
            if not answer.get("ok"):
                raise ValueError(answer.get("fehler") or "Blender konnte die Datei nicht laden.")
            return {"ok": True, "wo": "offen"}
        except OSError:  # sonst Blender mit der ganzen Szene: Stoffmaterial, Licht und Kamera
            start_blender(blend)
            return {"ok": True, "wo": "neu"}
    raise ValueError("Unbekannte Aktion")


# --- Fashion-Werkstatt: Schneider-Mappe -------------------------------------------------------------
# Alles für die Schneiderei in einem PDF: Foto und Fashion-Sheet, Stoff-Steckbrief, Zuschnittplan,
# Schnittteile, Körpermaße. Gesetzt als HTML und gedruckt vom installierten Chrome (unsichtbar, eigenes
# Wegwerf-Profil) – dafür braucht es keine weitere Software.
# Ablage unter Ergebnisse: kind_folder("fashion") – Ergebnisse/KI-Schneider-Mappen oder der eigene Speicherort
PROJECT_DIR = os.path.join(OUTPUT_DIR, "studio", "mappen")  # Originale und je Projekt eine .json
PROJECT_FLOWS = ("schneiderei", "anprobe", "eigen", "fotoserie", "photoshoot", "lichtstudio")
# was ein Projekt unter Ergebnisse ablegt: Mappe und ZIP (Schneiderei) oder Bild und Clip (Anprobe)
PROJECT_FILES = {"pdf": "ablage_pdf", "zip": "ablage_zip", "bild": "ablage_bild", "video": "ablage_video"}
ZIP_TEXT = {"Ansicht": "eine Ansicht der Fotoserie – aus der 3D-Ausgabe fotorealistisch gemacht (FLUX.2 Klein)",
            "Szene": "eine Szene des Photoshoots – dieselbe Person, Kleidung und Umgebung (FLUX.2 Klein)",
            "3D-Ansichten": "die Ausgaben aus dem 3D-Programm, aus denen die Fotos entstanden sind",
            "Sammelordner": "die Vorlagen (Model, Kleidung, Raum), die jedes Foto bekommen hat",
            "Protokoll.txt": "Prompt, Einstellungen und Zufallswert – damit sich die Serie wiederholen lässt",
            "Zuschnittplan.png": "Lage der Teile auf 140 cm breitem Stoff",
            "Schnittmuster A4 zum Ausdrucken.pdf": "zum Zusammenkleben, bei 100 % drucken",
            "Foto": "die Vorlage", "Kleidung vorne und hinten": "das Fashion-Sheet",
            "Originalgröße": "für Plotter oder Copyshop", "Lies mich": "kurze Erklärung",
            "Foto einer Person": "das Foto der Person", "Kleidungsstück": "das Bild aus dem Webshop",
            "Anprobe": "die Person mit dem neuen Kleidungsstück", "Werbe-Szene": "das Werbebild",
            "Video": "der Clip", "Hintergrund entfernen": "freigestellt",
            "Kleidung herauslösen": "die Kleidung vorne und hinten",
            "3D-Kleidung Ansicht": "das simulierte Kleidungsstück auf dem Körper, in Blender gerendert",
            "3D-Kleidung Nahaufnahme": "Stoff und Faltenwurf aus der Nähe",
            "3D-Kleidung Drehung": "die Figur mit der Kleidung einmal rundherum (360°, in Schleife abspielbar)",
            "3D-Kleidung.glb": "3D-Modell mit Körper und Stoffmuster – für Webseiten, 3D-Viewer und 3D-Programme",
            "3D-Kleidung.blend": "die Blender-Szene: Stoffmaterial, Licht und Kamera, zum Weiterrendern",
            "3D-Kleidung OBJ": "das Kleidungsstück allein als OBJ mit Textur",
            "3D-Kleidung Prüfbericht": "wie simuliert wurde und was die Prüfung ergab"}
CHROME = shutil.which("google-chrome") or "/opt/google/chrome/chrome"
FOLDER_FACTS = (("oberstoff", "Oberstoff"), ("webart", "Webart"), ("gewicht", "Gewicht"), ("dehnbar", "Dehnbarkeit"),
                ("farbe", "Farbe"), ("verschluesse", "Verschlüsse"), ("details", "Details"),
                ("stoffbedarf", "Stoffbedarf (Schätzung)"))
FOLDER_MEASURES = (("groesse", "Körpergröße"), ("brust", "Brustumfang"), ("taille", "Taillenumfang"),
                   ("huefte", "Hüftumfang"))
FOLDER_CSS = """
@page { size: A4; margin: 16mm 15mm 18mm;
        @bottom-left { content: "Schneider-Mappe aus dem KI-Studio von Hendrik4K"; font: 7pt sans-serif; color: #999; }
        @bottom-right { content: counter(page) " / " counter(pages); font: 7pt sans-serif; color: #999; } }
* { box-sizing: border-box; }
body { font-family: Inter, "Noto Sans", "DejaVu Sans", sans-serif; color: #1d1d1f; font-size: 10pt; line-height: 1.45;
       margin: 0; }
.kicker { font-size: 8.5pt; letter-spacing: .14em; text-transform: uppercase; color: #8a5a00; font-weight: 600; }
h1 { font-size: 26pt; line-height: 1.1; margin: 4mm 0 2mm; letter-spacing: -.01em; }
h2 { font-size: 15pt; margin: 0 0 3mm; padding-bottom: 1.5mm; border-bottom: 1.5pt solid #1d1d1f; }
h3 { font-size: 11pt; margin: 5mm 0 2mm; }
.sub { color: #555; margin: 0 0 7mm; }
.page { break-before: page; }
.bilder { display: flex; gap: 6mm; align-items: flex-start; margin-bottom: 7mm; }
.bilder figure { margin: 0; flex: 1; }
.bilder figure.foto { flex: 0 0 52mm; }
.bilder img { width: 100%; max-height: 60mm; object-fit: contain; border: .5pt solid #ddd; border-radius: 2mm;
              background: #fafafa; }
figcaption { font-size: 8pt; color: #777; margin-top: 1.5mm; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; vertical-align: top; padding: 1.6mm 2mm; border-bottom: .5pt solid #e2e2e2; }
th { width: 42mm; font-weight: 600; color: #444; }
thead th { width: auto; border-bottom: 1pt solid #999; font-size: 8.5pt; text-transform: uppercase;
           letter-spacing: .06em; color: #666; }
.kasten { break-inside: avoid; border: 1pt solid #e6c87a; background: #fff8e6; border-radius: 2mm; padding: 3mm 4mm; margin-top: 6mm;
          font-size: 9pt; }
.teil { break-inside: avoid; margin-bottom: 8mm; }
.farbe { display: inline-block; width: 4mm; height: 4mm; border-radius: 1mm; border: .5pt solid #999;
         vertical-align: -.6mm; margin-right: 1.5mm; }
.plan { width: 100%; max-height: 118mm; object-fit: contain; border: .5pt solid #ddd; border-radius: 2mm; }
.liste { columns: 3; column-gap: 6mm; padding-left: 4mm; margin: 0; font-size: 9pt; }
.dateien li { margin-bottom: 1mm; }
.klein { font-size: 8.5pt; color: #666; }
.zip { break-inside: avoid; border: .5pt solid #d6d6d6; background: #f6f6f6; border-radius: 2mm; padding: 2.5mm 4mm;
       margin-top: 3mm; font-size: 8.5pt; line-height: 1.35; }
.zip p { margin: 1mm 0; }
.zip ul { margin: 0; padding-left: 4mm; columns: 2; column-gap: 6mm; }
"""


def garment3d_page(folder, mit_ansicht=True):
    """Seite der Mappe zur 3D-Kleidung: Ansicht und Nahaufnahme, je Kleidungsstück die Prüfwerte."""
    e = html.escape
    uri = lambda path: e(pathlib.Path(path).as_uri())  # noqa: E731
    try:
        with open(os.path.join(folder, "ergebnis.json")) as fh:
            summary = json.load(fh)
    except (OSError, ValueError):
        return ""
    zahl = lambda wert, stellen=1: f"{wert or 0:.{stellen}f}".replace(".", ",")  # noqa: E731
    out = ["<section class=page><h2>3D-Kleidung (simuliert)</h2><div class=bilder>"]
    for name, caption in (("ansicht.png", "Auf dem Körper, in Blender gerendert"),
                          ("nahaufnahme.png", "Stoff und Faltenwurf aus der Nähe")):
        if name == "ansicht.png" and not mit_ansicht:  # steht schon auf der ersten Seite der Mappe
            continue
        if os.path.isfile(os.path.join(folder, name)):
            out.append(f'<figure><img src="{uri(os.path.join(folder, name))}"><figcaption>{caption}</figcaption></figure>')
    out.append("</div><table><thead><tr><th>Kleidungsstück</th><th>Teile / Nähte</th><th>Im Körper</th>"
               "<th>Dehnung (Median / 95 %)</th><th>Stofffläche Schnitt → drapiert</th></tr></thead>")
    for teil in summary.get("teile") or []:
        out.append(f"<tr><td>{e(str(teil.get('name', '')))}</td><td>{teil.get('teile')} / {teil.get('naehte')}</td>"
                   f"<td>{teil.get('im_koerper')} Punkte</td><td>{zahl(teil.get('dehnung_median'))} % / "
                   f"{zahl(teil.get('dehnung_95'))} %</td><td>{zahl(teil.get('schnitt_m2'), 2)} → "
                   f"{zahl(teil.get('drapiert_m2'), 2)} m²</td></tr>")
    out.append("</table>")
    for teil in summary.get("fehlgeschlagen") or []:
        out.append(f"<p class=klein>{e(str(teil.get('name', '')))}: {e(str(teil.get('fehler', '')))}</p>")
    koerper = ("GarmentCodes Durchschnittskörper, an die eigenen Maße angenähert" if summary.get("koerper") == "angepasst"
               else "GarmentCodes Durchschnittskörper")
    out.append("<div class=kasten><b>Echte Stoffsimulation:</b> GarmentCode hat genau diese Schnittteile entlang ihrer "
               f"Nähte zusammengenäht und auf den Körper fallen lassen ({e(koerper)}). Stoffwerte sind GarmentCodes "
               "Standardwerte, nicht der echte Stoff, das Muster ist nur aufgemalt – die Passform zeigt die Richtung, "
               "ersetzt aber keine Anprobe. Im ZIP: 3D-Kleidung.glb, die Blender-Szene und das OBJ.</div></section>")
    return "".join(out)


def folder_html(titel, foto, kleidung, steckbrief, schnitt, zuschnitt, zip_name, zip_files, drei_d=None, mehr=()):
    """Die Mappe als HTML-Seite (Bilder als file://-Adressen); drei_d: der Ordner einer 3D-Kleidung."""
    e = html.escape
    uri = lambda path: e(pathlib.Path(path).as_uri())  # noqa: E731
    datum = time.strftime("%d.%m.%Y")
    teile = (steckbrief or {}).get("teile") or []
    out = [f"<!doctype html><html lang=de><meta charset=utf-8><title>{e(titel)}</title><style>{FOLDER_CSS}</style>",
           '<div class=kicker>Schneider-Mappe</div>', f"<h1>{e(titel)}</h1>",
           f"<p class=sub>{datum} · erstellt mit der Fashion-Werkstatt im KI-Studio von Hendrik4K</p>"]
    # das echte Foto groß; dazu, wenn es eine 3D-Kleidung gibt, deren Render; die Unterschrift „Fashion-Sheet,
    # KI-Bild“ nur, wenn wirklich ein herausgelöstes Bild anliegt
    render = os.path.join(drei_d, "ansicht.png") if drei_d else None
    render = render if render and os.path.isfile(render) else None
    if foto or kleidung or render or mehr:
        out.append("<div class=bilder>")
        if foto:
            out.append(f'<figure class=foto><img src="{uri(foto)}"><figcaption>Vorlage (Foto)</figcaption></figure>')
        for i, weiteres in enumerate(mehr, 2):  # weitere eigene Fotos (andere Blickwinkel)
            out.append(f'<figure><img src="{uri(weiteres)}"><figcaption>Vorlage (Foto {i})</figcaption></figure>')
        if kleidung:
            out.append(f'<figure><img src="{uri(kleidung)}"><figcaption>Kleidung vorne und hinten '
                       "(Fashion-Sheet, KI-Bild)</figcaption></figure>")
        if render:
            out.append(f'<figure><img src="{uri(render)}"><figcaption>3D-Kleidung (simuliert, in Blender '
                       "gerendert)</figcaption></figure>")
        out.append("</div>")
    # auf einen Blick
    zeilen = []
    if teile:
        zeilen.append(("Kleidung", ", ".join(t.get("name", "") for t in teile)))
        zeilen.append(("Oberstoff", "; ".join(f"{t.get('name', '')}: {t.get('oberstoff', '')}" for t in teile)))
    if schnitt:
        naht = schnitt.get("nahtzugabe_cm") or 0
        naht_text = f"{naht:g} cm".replace(".", ",") if naht else "keine"
        if not teile:
            zeilen.append(("Kleidung", ", ".join(k.get("name", "") for k in schnitt.get("kleidung") or [])))
        if schnitt.get("stoffbedarf_m"):
            zeilen.append(("Stoffbedarf", "ca. " + f"{schnitt['stoffbedarf_m']:.2f}".replace(".", ",")
                           + " m bei 140 cm Stoffbreite"
                           + (" (mit Nahtzugabe)" if naht else " (ohne Nahtzugabe)")))
        zeilen.append(("Schnittteile", str(len(schnitt.get("schnittteile") or []))))
        zeilen.append(("Nahtzugabe", naht_text))
        masse = schnitt.get("masse") or {}
        if masse:
            werte = ", ".join(f"{label} {masse[k]:g} cm".replace(".", ",") for k, label in FOLDER_MEASURES if k in masse)
            zeilen.append(("Körpermaße", ("eigene Maße: " if schnitt.get("eigene_masse") else "Durchschnitt: ") + werte))
    if zeilen:
        out.append("<h3>Auf einen Blick</h3><table>")
        out += [f"<tr><th>{e(k)}</th><td>{e(v)}</td></tr>" for k, v in zeilen]
        out.append("</table>")
    out.append("<div class=kasten><b>Wichtig:</b> Alle Angaben sind von einer KI aus einem Foto geschätzt, nicht "
               "gemessen. Vor dem Zuschnitt Stoff und Maße prüfen – am besten zuerst ein Probeteil aus Nessel "
               "nähen.</div>")
    if zip_files:
        out.append(f"<div class=zip><b>Die Dateien zu dieser Mappe</b><p>Daneben im selben Ordner liegt "
                   f"<b>{e(zip_name)}</b>: alle Dateien zum Projekt, platzsparend zusammengepackt "
                   "(doppelt anklicken oder „Hier entpacken“):</p><ul>")
        out += [f"<li><b>{e(name)}</b> – {e(zip_text(name))}</li>" for name in zip_files]
        out.append("</ul></div>")
    # Stoff-Steckbrief
    if teile:
        out.append("<section class=page><h2>Stoff-Steckbrief</h2>")
        for teil in teile:
            farbe = teil.get("farbcode") or ""
            swatch = f'<span class=farbe style="background:{e(farbe)}"></span>' if re.fullmatch(
                r"#[0-9a-fA-F]{6}", farbe) else ""
            out.append(f"<div class=teil><h3>{swatch}{e(teil.get('name', ''))}</h3><table>")
            out += [f"<tr><th>{label}</th><td>{e(str(teil.get(key) or '–'))}</td></tr>" for key, label in FOLDER_FACTS]
            out.append("</table>")
            stuecke = teil.get("schnittteile") or []
            if stuecke:
                out.append("<h3>Schnittteile und Stoff</h3><table><thead><tr><th>Teil</th><th>Anzahl</th>"
                           "<th>Stoff</th></tr></thead>")
                out += [f"<tr><td>{e(str(st.get('teil', '')))}</td><td>{e(str(st.get('anzahl', '')))}×</td>"
                        f"<td>{e(str(st.get('stoff', '')))}</td></tr>" for st in stuecke]
                out.append("</table>")
            if teil.get("naehhinweise"):
                out.append(f"<h3>Nähhinweise</h3><p>{e(teil['naehhinweise'])}</p>")
            out.append("</div>")
        if steckbrief.get("hinweis"):
            out.append(f"<p class=klein>{e(steckbrief['hinweis'])}</p>")
        out.append("</section>")
    # Schnittmuster
    if schnitt:
        out.append("<section class=page><h2>Schnittmuster und Zuschnitt</h2>")
        if zuschnitt:
            out.append(f'<img class=plan src="{uri(zuschnitt)}">')
        stuecke = schnitt.get("schnittteile") or []
        if stuecke:
            out.append(f"<h3>Schnittteile ({len(stuecke)})</h3><ul class=liste>")
            out += [f"<li>{e(name)}</li>" for name in stuecke]
            out.append("</ul>")
        out.append(f"<h3>Zum Ausdrucken (in {e(zip_name)})</h3><ul class=dateien>")
        if schnitt.get("a4_seiten"):
            out.append(f"<li><b>Schnittmuster A4 zum Ausdrucken.pdf</b> – {schnitt['a4_seiten']} Seiten, bei 100 % "
                       "drucken (5-cm-Prüfquadrat auf der ersten Seite)</li>")
        for gross in schnitt.get("gross") or []:
            out.append(f"<li><b>Originalgröße {e(gross.get('teil', ''))} (Plotter).pdf</b> – für Plotter oder "
                       "Copyshop</li>")
        out.append("</ul>")
        out.append("<p class=klein>Schnitt erstellt mit ChatGarment und GarmentCode (Forschungs-KI): kennt keine "
                   "Taschen, Knöpfe oder offenen Jacken – diese Details nach dem Steckbrief ergänzen.</p></section>")
    if drei_d:
        out.append(garment3d_page(drei_d, mit_ansicht=not render))
    out.append("</html>")
    return "".join(out)


def zip_text(name):
    # der längste passende Anfang gewinnt ("Foto einer Person" vor "Foto")
    return next((ZIP_TEXT[key] for key in sorted(ZIP_TEXT, key=len, reverse=True) if name.startswith(key)), "")


def publish(source, target):
    """Unter Ergebnisse ablegen: als zweiter Name derselben Datei (kostet keinen Platz), sonst als Kopie. Gibt den
    Namen zurück. Ist er schon vergeben (zwei Ergebnisse mit gleichem Titel in derselben Minute), heißt das neue
    „… (2)“ – nie in die vorhandene Datei schreiben: sie ist meist ein zweiter Name des früheren Originals."""
    stem, ext = os.path.splitext(target)
    number = 2
    while os.path.lexists(target):
        if os.path.exists(target) and os.path.samefile(source, target):
            return target
        target, number = f"{stem} ({number}){ext}", number + 1
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target + ".kopie")
        os.replace(target + ".kopie", target)
    return target


def write_zip(path, files, titel):
    """Das ZIP eines Projekts, mit einer kurzen Erklärung als „Lies mich.txt“. Blender-Ergebnisse (Licht-,
    Tiefenschärfe-, Brennweiten-, Kamera-Tutorials, Fotoserie aus 3D …) bekommen einen eigenen kurzen Text:
    welche KI beteiligt war, welches Blender, womit erstellt und welche Lizenzen gelten (Professor 20.11.2026) –
    nicht den Fashion-Text mit Stoffmuster und GarmentCode."""
    names = [name for _, name in files]
    fashion = any(name.startswith(("Zuschnittplan", "Schnittmuster", "3D-Kleidung", "Foto einer Person",
                                   "Kleidungsstück", "Anprobe", "Kleidung vorne und hinten")) for name in names)
    blender = not fashion and (
        any(name.startswith(("Blender/", "3D-Ansichten/")) or "Blender" in name or name.lower().endswith(".blend")
            for name in names)
        or titel.startswith(("Lichtstufen", "Tiefenschärfe", "Brennweite", "Kamera", "Fotoserie")))
    if blender:
        text = [titel, "", f"Erstellt am {time.strftime('%d.%m.%Y um %H:%M')} mit dem KI-Studio "
                           "(Workflow-Werkstatt).", "In diesem ZIP:", ""]
        text += [f"- {name}" + (f": {zip_text(name)}" if zip_text(name) else "") for name in names]
        # das Blender, das die Brücke wirklich aufruft (dasselbe wie bei jedem Render) – einmal gefragt
        version = getattr(write_zip, "blender_version", None)
        if version is None:
            try:
                found = subprocess.run([shutil.which("blender") or "blender", "--version"], capture_output=True,
                                       text=True, timeout=30).stdout
                version = next((line.strip() for line in found.splitlines() if line.startswith("Blender ")), "")
            except (OSError, subprocess.SubprocessError):
                version = ""
            write_zip.blender_version = version
        # was Blender selbst in seine Bilder schreibt: Render-Engine und die Szene (eine DAZ-Figur?)
        engine, daz = "", False
        for source, name in files:
            if not name.lower().endswith(".png"):
                continue
            try:
                from PIL import Image
                with Image.open(source) as image:
                    info = dict(image.info)
            except (OSError, ValueError):
                continue
            if not info.get("File"):
                continue
            engine = engine or ("Cycles" if any(key.startswith("cycles.") for key in info) else "")
            daz = daz or "/DAZ/" in str(info.get("File"))
        # welche KI: aus dem Protokoll („Werkzeug: …“), sonst an den Namen erkennbar („+ KI“, „fotorealistisch“)
        ki = ""
        for source, name in files:
            if name == "Protokoll.txt":
                try:
                    with open(source, encoding="utf-8") as fh:
                        ki = next((line.split(":", 1)[1].strip() for line in fh if line.startswith("Werkzeug:")), "")
                except OSError:
                    pass
        if not ki:
            # sonst eine Bild-KI aus KNOWN_MODELS im Titel oder in den Bildnamen („Blender + FLUX.2 Klein“,
            # „Foto – Krea 2.png“): verglichen wird das erste Wort des Modellnamens (FLUX, Krea, Qwen …)
            def erstes_wort(text):
                return re.split(r"[\s.\-]", text.strip(), maxsplit=1)[0].lower()
            familien = {erstes_wort(name) for art, name in KNOWN_MODELS.values() if art == "Bild"}
            teile = [teil.strip() for text_ in [titel] + [os.path.splitext(os.path.basename(n))[0] for n in names]
                     for teil in re.split(r"[+–]", text_)]
            ki = next((teil for teil in teile if teil and erstes_wort(teil) in familien), "")
        mit_ki = bool(ki) or "fotorealistisch" in titel or any(re.search(r"\bKI\b", name) for name in names) \
            or any(name.startswith("Ansicht") for name in names)
        text += ["", "Wie es entstanden ist:",
                 "- 3D: " + (version or "Blender") + (f", Render-Engine {engine}" if engine else "")
                 + " – Figur, Licht und Kamera als 3D-Szene, im Hintergrund vom KI-Studio gesteuert."]
        if mit_ki:
            text.append("- KI: " + (ki or "eine lokale Bild-KI des KI-Studios (im Baustein gewählt, z. B. FLUX 3 Klein "
                                          "oder Krea 2 Turbo)")
                        + " – hat aus dem Blender-Bild ein Foto gemacht. Bilder mit „KI“ im Namen sind KI-Bilder,")
            text.append("  keine echten Aufnahmen; Bilder mit nur „Blender“ im Namen kommen direkt aus Blender.")
        else:
            text.append("- KI: keine – alle Bilder kommen direkt aus Blender.")
        text += ["- Software: KI-Studio (Workflow-Werkstatt)", "",
                 "© Hendrik Göpel – entwickelt mit Claude (Anthropic)", "",
                 "Lizenzen – bitte beachten:",
                 "- Blender steht unter der GNU GPL. Die GPL gilt für das Programm, nicht für die damit gerenderten "
                 "Bilder:", "  die Bilder gehören dem, der sie erstellt hat.",
                 "- Figur und Kleidung stammen aus dem DAZ-Shop (DAZ 3D). Für sie gilt die Lizenz des DAZ-Shops:"
                 if daz else
                 "- Stammen Figur oder Kleidung aus dem DAZ-Shop (DAZ 3D), gilt für sie die Lizenz des DAZ-Shops:",
                 "  gerenderte Bilder dürfen gezeigt und genutzt werden; die 3D-Dateien selbst (Figur, Kleidung, "
                 "Texturen –", "  auch in einer .blend-Datei) dürfen nicht weitergegeben werden.",
                 "- KI-Bilder: es gelten die Lizenzbedingungen des jeweiligen KI-Modells.", ""]
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            archive.writestr("Lies mich.txt", "\n".join(text))
            for source, name in files:
                archive.write(source, name)
        return
    text = [f"{titel}", "", "Erstellt mit der Fashion-Werkstatt im KI-Studio von Hendrik Göpel (Hendrik4K),",
            "entwickelt mit Claude (Anthropic). In diesem ZIP:", ""]
    text += [f"- {name}" + (f": {zip_text(name)}" if zip_text(name) else "") for _, name in files]
    if any(name.startswith(("Zuschnittplan", "Schnittmuster")) for _, name in files):
        text += ["", "Alle Angaben sind von einer KI aus einem Foto geschätzt, nicht gemessen. Vor dem Zuschnitt",
                 "Stoff und Maße prüfen – am besten zuerst ein Probeteil aus Nessel nähen.", ""]
    else:
        text += ["", "Die Bilder und der Clip sind mit KI erzeugt – keine echten Aufnahmen.", ""]
    if any(name.startswith("3D-Kleidung") for _, name in files):
        text += ["Die 3D-Kleidung ist echt simuliert: GarmentCodes Stoffsimulation hat genau diese Schnittteile",
                 "zusammengenäht und auf einen Körper fallen lassen. Körper und Stoffwerte sind Standardwerte, das",
                 "Stoffmuster ist aufgemalt – Einzelheiten im Prüfbericht.", ""]
    text += ["Schnittmuster und Stoffsimulation: ChatGarment und GarmentCode (Forschungsprojekte, eigene Lizenzen);",
             "Ablauf, Prüfung und Mappe: " + URHEBER + ".", ""]
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.writestr("Lies mich.txt", "\n".join(text))
        for source, name in files:
            archive.write(source, name)


def project_file(project_id, suffix):
    if not re.fullmatch(r"[0-9_-]{19}", str(project_id or "")):
        raise ValueError("Unbekanntes Projekt")
    return os.path.join(PROJECT_DIR, project_id + suffix)


def load_project(project_id):
    try:
        with open(project_file(project_id, ".json")) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def drop_project(project, trash):
    """Ein Projekt entfernen. trash: die Dateien unter Ergebnisse in den Papierkorb (wiederherstellbar);
    sonst nur weg, weil ein neueres Projekt sie schon enthält."""
    for key in PROJECT_FILES.values():
        target = project.get(key)
        if target and os.path.exists(target):
            to_trash(target) if trash else os.remove(target)
    folder = project.get("ablage_ordner")  # Schalter „Ordner“: alle Dateien ausgepackt unter Workflows
    if folder and os.path.isdir(folder) and not os.path.islink(folder):
        to_trash(folder) if trash else shutil.rmtree(folder)
    for suffix in (".pdf", ".zip", ".png", ".mp4", "-vergleich.jpg", ".json"):
        path = project_file(project["id"], suffix)
        if os.path.exists(path):
            os.remove(path)


def fill_folder(target, zip_path, files):
    """Die Dateien eines Projekts als normaler Ordner: jede als zweiter Name ihrer Datei (kostet keinen Platz),
    dazu „Lies mich.txt“ aus dem ZIP."""
    root = os.path.realpath(target)
    for source, name in files:
        dest = os.path.realpath(os.path.join(target, name))
        if not dest.startswith(root + os.sep):  # nichts außerhalb des Ordners
            continue
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        publish(source, dest)
    with zipfile.ZipFile(zip_path) as archive, open(os.path.join(target, "Lies mich.txt"), "wb") as fh:
        fh.write(archive.read("Lies mich.txt"))


def save_project(stamp, titel, pdf, bild, files, seiten=0, ablauf="schneiderei", art="mappe"):
    """Ein Projekt der Fashion-Werkstatt unter Ergebnisse/Workflows/<Workflow>: PDF (falls es eine Mappe gibt) und
    ZIP mit gleichem Namen – mit dem Schalter „Ordner“ statt des ZIPs ein normaler Ordner mit allen Dateien (die
    Mappe liegt dann darin). Originale, ZIP und Beschreibung unter output/studio/mappen."""
    os.makedirs(PROJECT_DIR, exist_ok=True)
    where = workflow_folder(ablauf)
    name = f"{stamp[:16].replace('_', ' ')} {safe_name(titel, 90)}"
    base = os.path.join(where, name)
    folder = None
    if files and workshop_state().get("packen") == "ordner":
        folder, number = base, 2
        while os.path.lexists(folder):
            folder, number = f"{base} ({number})", number + 1
        os.makedirs(folder)
        base = os.path.join(folder, name)
    project = {"id": stamp, "titel": titel, "erstellt": time.time(), "seiten": seiten, "ablauf": ablauf,
               "art": art, "ablage_pdf": None, "ablage_zip": None}
    if pdf:
        project["ablage_pdf"] = publish(pdf, base + ".pdf")
    if bild and os.path.abspath(bild) != project_file(stamp, ".png"):
        shutil.copy2(bild, project_file(stamp, ".png"))
    if files:
        write_zip(project_file(stamp, ".zip"), files, titel)
        if folder:
            fill_folder(folder, project_file(stamp, ".zip"), files)
            project["ablage_ordner"] = folder
        else:
            project["ablage_zip"] = publish(project_file(stamp, ".zip"), base + ".zip")
        project["dateien"] = [name for _, name in files]
    write_json(project_file(stamp, ".json"), project)
    newest_first(where)
    return project


def project_place(project):
    """Wo ein Projekt unter Ergebnisse liegt: sein Ordner (Schalter „Ordner“) oder sein ZIP."""
    return project.get("ablage_zip") or project.get("ablage_ordner") or ""


def make_folder(data, job_id=None):
    """Baustein „Schneider-Mappe“: PDF aus dem, was angeschlossen ist – mindestens ein Eingang. Daneben das
    ZIP mit allen Dateien; ein Projekt nur aus dem Schnittmuster geht darin auf."""
    foto, kleidung = url_to_path(data.get("foto")), url_to_path(data.get("kleidung"))
    steckbrief = data.get("steckbrief") if isinstance(data.get("steckbrief"), dict) else None
    schnitt = data.get("schnitt") if isinstance(data.get("schnitt"), dict) else None
    drei_d = garment3d_folder(data["drei_d"].get("id")) if isinstance(data.get("drei_d"), dict) else None
    if not (kleidung or steckbrief or schnitt or drei_d):
        raise ValueError("Für die Mappe fehlt alles – Kleidung, Schnitt oder Steckbrief anschließen.")
    # das Foto kommt direkt an „Kleidung“ (ohne „Kleidung herauslösen“): dasselbe Bild nicht zweimal zeigen
    if kleidung and foto and os.path.exists(kleidung) and os.path.exists(foto) and os.path.samefile(kleidung, foto):
        kleidung = None
    # weitere Fotos derselben Vorlage (der Baustein „Foto einer Person“ nimmt mehrere): alle in die Mappe
    fotos = [path for path in (url_to_path(u) for u in (data.get("fotos") or [])[:12] if isinstance(u, str)) if path
             and os.path.isfile(path)]
    mehr = [path for path in fotos if not (foto and os.path.exists(foto) and os.path.samefile(path, foto))]
    if not foto and fotos:
        foto, mehr = fotos[0], fotos[1:]
    zuschnitt = url_to_path(schnitt.get("bild")) if schnitt else None
    namen = [t.get("name") for t in (steckbrief or {}).get("teile") or [] if t.get("name")] or \
        [k.get("name") for k in (schnitt or {}).get("kleidung") or [] if k.get("name")]
    namen = list(dict.fromkeys(str(n) for n in namen))
    titel = (", ".join(namen[:-1]) + " und " + namen[-1]) if len(namen) > 1 else (namen[0] if namen else "Kleidungsstück")
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    gross = [(g.get("teil", ""), url_to_path(g.get("url"))) for g in (schnitt or {}).get("gross") or []]
    files = pattern_files(zuschnitt, url_to_path((schnitt or {}).get("a4")), gross, foto, kleidung)
    files += [(path, "Foto %d%s" % (i, os.path.splitext(path)[1])) for i, path in enumerate(mehr, 2)]
    files += garment3d_files(drei_d) if drei_d else []
    zip_name = f"{stamp[:16].replace('_', ' ')} {safe_name(titel, 90)}.zip"
    os.makedirs(PROJECT_DIR, exist_ok=True)
    pdf = project_file(stamp, ".pdf")
    with tempfile.TemporaryDirectory() as tmp:
        page = os.path.join(tmp, "mappe.html")
        with open(page, "w") as fh:
            fh.write(folder_html(titel, foto, kleidung, steckbrief, schnitt, zuschnitt, zip_name,
                                 ["Lies mich.txt"] + [name for _, name in files] if files else [], drei_d, mehr))
        # eigene Prozessgruppe: Abbruch und Zeitlimit beenden Chrome samt seinen Unterprozessen
        proc = subprocess.Popen([CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                                 "--allow-file-access", f"--user-data-dir={os.path.join(tmp, 'profil')}",
                                 f"--print-to-pdf={pdf}", pathlib.Path(page).as_uri()],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                                start_new_session=True)
        if job_id:
            with text_jobs_lock:
                if job_id in text_jobs:
                    text_jobs[job_id]["prozess"] = proc
        try:
            proc.wait(timeout=90)
        except subprocess.TimeoutExpired:
            import signal
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
    if job_id and job_id in canceled:
        if os.path.exists(pdf):
            os.remove(pdf)
        raise ValueError("Abgebrochen.")
    if not os.path.exists(pdf):
        raise ValueError("Chrome konnte die Mappe nicht als PDF drucken.")
    subprocess.run(["pdftoppm", "-r", "72", "-f", "1", "-l", "1", "-png", "-singlefile", pdf, pdf[:-4]],
                   capture_output=True, timeout=60)
    info = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout
    seiten = int((re.search(r"Pages:\s+(\d+)", info) or [0, 0])[1])
    # das Projekt nur aus dem Schnittmuster steckt jetzt ganz in diesem – nicht doppelt aufheben
    vorher = load_project((schnitt or {}).get("projekt")) if schnitt else None
    if vorher and not vorher.get("ablage_pdf"):
        drop_project(vorher, trash=False)
    project = save_project(stamp, titel, pdf, project_file(stamp, ".png"), files, seiten, ablauf=flow_of(data))
    return {"pdf": pattern_link(pdf), "bild": pattern_link(project_file(stamp, ".png")), "seiten": seiten,
            "titel": titel, "projekt": stamp, "ablage": project["ablage_pdf"].replace(os.path.expanduser("~"), "~", 1)}


def make_project(data):
    """Am Ende eines Ablaufs ohne Mappe (Anprobe, eigener Ablauf): das Ziel – das letzte Bild und, falls es
    einen gibt, der Clip – unter Ergebnisse/KI-Schneider-Mappen. Kein ZIP: alle Zwischenbilder liegen schon in
    der Galerie. Beide Dateien sind nur zweite Namen der Ergebnisse, kosten also keinen Platz.
    Eine Fotoserie (3D → Fotoserie) bringt alle ihre Bilder mit: sie kommen zusammen in ein ZIP."""
    serie = [path for path in (url_to_path(url) for url in (data.get("bilder") or [])[:60]
                               if isinstance(url, str)) if path]
    if serie and data.get("dazu"):  # Lichtstufen „Neu rendern“: in das Projekt des letzten Laufs
        ergaenzt = projekt_ergaenzen(data, serie)
        if ergaenzt:
            return ergaenzt
    if serie:
        return series_project(data, serie)
    bild, video = url_to_path(data.get("bild")), url_to_path(data.get("video"))
    if not bild:
        raise ValueError("Dieser Ablauf hat noch kein fertiges Bild.")
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    titel = safe_name(data.get("titel"), 90) or "Projekt"
    os.makedirs(PROJECT_DIR, exist_ok=True)
    where = workflow_folder(flow_of(data))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", bild, project_file(stamp, ".png")], capture_output=True,
                   timeout=60)
    base = os.path.join(where, f"{stamp[:16].replace('_', ' ')} {titel}")
    project = {"id": stamp, "titel": titel, "erstellt": time.time(), "seiten": 0, "ablauf": flow_of(data),
               "art": "bilder", "ablage_bild": base + os.path.splitext(bild)[1]}
    project["ablage_bild"] = publish(bild, project["ablage_bild"])
    if video:
        publish(video, project_file(stamp, ".mp4"))
        project["ablage_video"] = publish(video, base + ".mp4")
    write_json(project_file(stamp, ".json"), project)
    newest_first(where)
    return {"projekt": stamp, "ablage": project["ablage_bild"].replace(os.path.expanduser("~"), "~", 1)}


VERGLEICH_SCHRIFTEN = ("/usr/share/fonts/rsms-inter-fonts/Inter-Bold.ttf",
                       "/usr/share/fonts/google-noto/NotoSans-Bold.ttf",
                       "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf")


def vergleichsbild(data, ziel):
    """Runde 4, Punkt 11 (Hendrik 22.11.2026): alle Bilder einer Reihe (Lichtstudio, Brennweite, Schärfentiefe,
    Kameraposition …) als ein beschriftetes Vergleichsbild. „uebereinander“ (auch beim Schieber): jede Reihe
    (Blender, die KI) eine Zeile, die Stufen/Varianten als Spalten; „nebeneinander“: Blender und KI als Spalten,
    eine Zeile je Stufe. Mehrere Abschnitte (Brennweiten-Studio mit zwei Reihen) stehen untereinander, jeder mit
    seinem Namen. Das Studio schickt die Angaben (lib/studio/ergebnis-namen.ts, vergleichsBild). True: das Bild
    liegt als JPEG unter `ziel`."""
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    angaben = data.get("vergleichsbild")
    if not isinstance(angaben, dict):
        return False
    quer = angaben.get("anordnung") == "nebeneinander"
    abschnitte = []
    for ab in (angaben.get("abschnitte") or [])[:6]:
        if not isinstance(ab, dict):
            continue
        reihen = []
        for reihe in (ab.get("reihen") or [])[:4]:
            if not isinstance(reihe, dict):
                continue
            pfade = [url_to_path(u) if isinstance(u, str) else None for u in (reihe.get("bilder") or [])[:24]]
            if any(pfade):
                reihen.append((str(reihe.get("name") or "")[:60], pfade))
        if not reihen:
            continue
        spalten = [str(s or "")[:60] for s in (ab.get("spalten") or [])[:24]]
        anzahl = max(len(spalten), *(len(p) for _, p in reihen))
        spalten += [f"Bild {i + 1:02d}" for i in range(len(spalten), anzahl)]
        reihen = [(name, p + [None] * (anzahl - len(p))) for name, p in reihen]
        if quer:  # Blender und KI als Spalten, eine Zeile je Stufe
            kopf, links = [name for name, _ in reihen], spalten
            zellen = [[p[i] for _, p in reihen] for i in range(anzahl)]
        else:
            kopf, links = spalten, [name for name, _ in reihen]
            zellen = [p for _, p in reihen]
        abschnitte.append((str(ab.get("titel") or "")[:80], kopf, links, zellen))
    if not abschnitte:
        return False

    def schrift(groesse):
        for pfad in VERGLEICH_SCHRIFTEN:
            if os.path.isfile(pfad):
                return ImageFont.truetype(pfad, groesse)
        return ImageFont.load_default(groesse)

    # die Zelle: so geformt wie das erste Bild, höchstens ~6000 px breit insgesamt
    erstes = next(p for _, _, _, z in abschnitte for zeile in z for p in zeile if p)
    with Image.open(erstes) as bild:
        b, h = ImageOps.exif_transpose(bild).size
    spalten_max = max(len(k) for _, k, _, _ in abschnitte)
    hoehe = 720
    breite = max(1, round(hoehe * b / h))
    if spalten_max * breite > 5600:
        breite = 5600 // spalten_max
        hoehe = max(1, round(breite * h / b))
    titel_s, abschnitt_s, kopf_s, zeile_s = schrift(46), schrift(34), schrift(28), schrift(30)
    rand, luecke, kopf_h = 40, 14, 64
    messen = ImageDraw.Draw(Image.new("RGB", (1, 1)))

    def umbrechen(text, font, max_breite):
        zeilen, jetzt = [], ""
        for wort in text.split():
            probe = f"{jetzt} {wort}".strip()
            if jetzt and messen.textlength(probe, font=font) > max_breite:
                zeilen.append(jetzt)
                jetzt = wort
            else:
                jetzt = probe
        return [*zeilen, jetzt] if jetzt else zeilen

    # die Spalte der Zeilennamen: so breit wie der längste Name, höchstens 320 px (dann umgebrochen)
    links_b = min(320, max([160, *(int(messen.textlength(t, font=zeile_s)) + 2 * 24
                                  for _, _, links, _ in abschnitte for t in links)]))
    titel = str(angaben.get("titel") or "Vergleich")[:90]
    gesamt_b = rand + links_b + spalten_max * (breite + luecke) - luecke + rand
    gesamt_h = rand + 60 + 24
    for name, _, links, _ in abschnitte:
        gesamt_h += (56 if name else 0) + kopf_h + len(links) * (hoehe + luecke) + 24
    gesamt_h += rand - 24
    leinwand = Image.new("RGB", (gesamt_b, gesamt_h), "#141414")
    zeichnen = ImageDraw.Draw(leinwand)
    zeichnen.text((rand, rand), titel, font=titel_s, fill="#d4ff3a")
    zeichnen.text((gesamt_b - rand, rand + 14), time.strftime("%d.%m.%Y %H:%M"), font=kopf_s,
                  fill="#8a8a8a", anchor="ra")
    y = rand + 60 + 24

    def farbe(text):
        return "#f0a050" if text.lower().startswith("blender") else "#ffffff"

    for name, kopf, links, zellen in abschnitte:
        if name:
            zeichnen.text((rand, y + 8), name, font=abschnitt_s, fill="#ffffff")
            y += 56
        x0 = rand + links_b
        for i, text in enumerate(kopf):
            zeilen = umbrechen(text, kopf_s, breite - 12)[:2]
            mitte = x0 + i * (breite + luecke) + breite // 2
            for n, z in enumerate(zeilen):
                zeichnen.text((mitte, y + kopf_h - 12 - (len(zeilen) - 1 - n) * 32), z, font=kopf_s,
                              fill=farbe(text), anchor="ms")
        y += kopf_h
        for r, text in enumerate(links):
            zeilen = umbrechen(text, zeile_s, links_b - 2 * 24)[:6]
            oben = y + hoehe // 2 - (len(zeilen) * 38) // 2
            for n, z in enumerate(zeilen):
                zeichnen.text((rand, oben + n * 38), z, font=zeile_s, fill=farbe(text))
            for c, pfad in enumerate(zellen[r]):
                x = x0 + c * (breite + luecke)
                zeichnen.rectangle((x, y, x + breite - 1, y + hoehe - 1), fill="#1f1f1f")
                if not pfad:
                    zeichnen.text((x + breite // 2, y + hoehe // 2), "–", font=abschnitt_s, fill="#555555",
                                  anchor="mm")
                    continue
                try:
                    with Image.open(pfad) as bild:
                        bild = ImageOps.exif_transpose(bild)
                        bild = ImageOps.contain(bild.convert("RGBA"), (breite, hoehe), Image.LANCZOS)
                        leinwand.paste(bild, (x + (breite - bild.width) // 2, y + (hoehe - bild.height) // 2), bild)
                except OSError:
                    continue
            y += hoehe + luecke
        y += 24
    leinwand.save(ziel, "JPEG", quality=90, optimize=True)
    return True


def vergleichsbild_dazu(data, tmp, name):
    """vergleichsbild in den Projektordner: (Pfad, Name) zum Anhängen an die Dateien – [] ohne Angaben oder wenn
    das Zusammensetzen scheitert (das Projekt entsteht trotzdem)."""
    ziel = os.path.join(tmp, "vergleich.jpg")
    try:
        return [(ziel, name)] if vergleichsbild(data, ziel) else []
    except Exception as err:  # noqa: BLE001 – nur das Vergleichsbild fehlt dann
        print(f"Vergleichsbild nicht möglich: {err}", flush=True)
        return []


def projekt_ergaenzen(data, bilder):
    """Lichtstufen „Neu rendern“ (Professor 20.11.2026): die neuen KI-Bilder kommen in das bestehende Projekt (ZIP
    oder Ordner) unter „Neu gerendert 2/“, „… 3/“ – kein neues Projekt, nichts wird ersetzt. Bilder, die schon
    drin sind (gleicher Inhalt), kommen nicht doppelt. None: das Projekt gibt es nicht mehr – dann ein neues."""
    stamp = str(data.get("dazu") or "")
    try:
        project = load_project(stamp)
    except ValueError:
        return None
    if not project or project.get("art") != "bilder":
        return None
    ordner = project.get("ablage_ordner")
    zip_pfad = project_file(stamp, ".zip")
    if not (ordner and os.path.isdir(ordner)) and not os.path.isfile(zip_pfad):
        return None

    def inhalt(daten):
        return hashlib.sha1(daten).hexdigest()
    bild_endungen = (".png", ".jpg", ".jpeg", ".webp")
    if ordner and os.path.isdir(ordner):
        namen = [os.path.relpath(os.path.join(w, n), ordner) for w, _, ns in os.walk(ordner) for n in ns]
        vorhanden = set()
        for name in namen:
            if name.lower().endswith(bild_endungen):
                with open(os.path.join(ordner, name), "rb") as fh:
                    vorhanden.add(inhalt(fh.read()))
    else:
        with zipfile.ZipFile(zip_pfad) as archiv:
            namen = archiv.namelist()
            vorhanden = {inhalt(archiv.read(n)) for n in namen if n.lower().endswith(bild_endungen)}
    eigene = [safe_name(n, 120) if isinstance(n, str) else "" for n in (data.get("namen") or [])[:120]]
    neu = []
    for i, pfad in enumerate(bilder):
        with open(pfad, "rb") as fh:
            if inhalt(fh.read()) in vorhanden:
                continue
        neu.append((pfad, (eigene[i] if i < len(eigene) and eigene[i] else f"Bild {i + 1:02d}") +
                    os.path.splitext(pfad)[1]))
    ablage = project_place(project).replace(os.path.expanduser("~"), "~", 1)
    if not neu:
        return {"projekt": stamp, "ablage": ablage, "neu": 0}
    nummer = 2
    while any(n.startswith(f"Neu gerendert {nummer}/") for n in namen):
        nummer += 1
    unter = f"Neu gerendert {nummer}"
    with tempfile.TemporaryDirectory() as tmp:
        dateien = [(pfad, f"{unter}/{name}") for pfad, name in neu]
        notiz = str(data.get("notiz") or "").strip()[:4000]
        if notiz:
            text = os.path.join(tmp, "Einstellungen.txt")
            with open(text, "w") as fh:
                fh.write(f"{unter} – {time.strftime('%d.%m.%Y %H:%M')}\n\n{notiz}\n")
            dateien.append((text, f"{unter}/Einstellungen.txt"))
        # Runde 4, Punkt 11: auch der neue Lauf als ein Vergleichsbild aller Bilder
        dateien += vergleichsbild_dazu(data, tmp, f"{unter}/00 Vergleich.jpg")
        if ordner and os.path.isdir(ordner):
            for pfad, name in dateien:
                os.makedirs(os.path.dirname(os.path.join(ordner, name)), exist_ok=True)
                publish(pfad, os.path.join(ordner, name))
        if os.path.isfile(zip_pfad):
            # das ZIP neu schreiben (alles Alte bleibt drin) und beide Namen auf die neue Datei setzen
            teil = zip_pfad + ".teil"
            with zipfile.ZipFile(zip_pfad) as alt, zipfile.ZipFile(teil, "w", zipfile.ZIP_DEFLATED) as neu_zip:
                for eintrag in alt.infolist():
                    neu_zip.writestr(eintrag, alt.read(eintrag.filename))
                for pfad, name in dateien:
                    neu_zip.write(pfad, name)
            os.replace(teil, zip_pfad)
            if project.get("ablage_zip"):
                ziel = project["ablage_zip"]
                try:
                    os.link(zip_pfad, ziel + ".teil")
                except OSError:
                    shutil.copy2(zip_pfad, ziel + ".teil")
                os.replace(ziel + ".teil", ziel)
    project["dateien"] = [*(project.get("dateien") or []), *(name for _, name in dateien)]
    project["geaendert"] = time.time()
    write_json(project_file(stamp, ".json"), project)
    return {"projekt": stamp, "ablage": ablage, "neu": len(neu), "ordner": unter}


def series_project(data, bilder):
    """Fotoserie: alle Ansichten als ZIP („Ansicht 01.png“ …) unter Ergebnisse/KI-Schneider-Mappen, die erste
    daneben als Titelbild."""
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    titel = safe_name(data.get("titel"), 90) or "Fotoserie"
    log = data.get("protokoll") if isinstance(data.get("protokoll"), dict) else None
    szenen = bool(log) and log.get("weg") == "szenen"  # Photoshoot: Bilder aus Szenen statt aus 3D-Ansichten
    files = [(path, f"{'Szene' if szenen else 'Ansicht'} {i:02d}{os.path.splitext(path)[1]}")
             for i, path in enumerate(bilder, 1)]
    # Der Professor will „einen Ordner mit allen Bildern und den Prompts“, nachvollziehbar und wiederholbar:
    # dazu die 3D-Ansichten, die Vorlagen der Sammelordner und ein Protokoll mit Prompt, Einstellungen, Zufallswert
    ansichten = [path for path in (url_to_path(url) for url in (data.get("ansichten") or [])[:60]
                                   if isinstance(url, str)) if path]
    # Lichtstufen/Vergleich: die Blender-Bilder neben den KI-Fotos heißen „Blender/…“
    unter = "Blender" if data.get("ansichten_ordner") == "Blender" else "3D-Ansichten"
    files += [(path, f"{unter}/Ansicht {i:02d}{os.path.splitext(path)[1]}") for i, path in enumerate(ansichten, 1)]
    # Lichtstufen: eigene Namen für jedes Bild („01 Führung + Blender“, „02 Führung + Blender + KI“), alle im
    # Ordner selbst – in der Reihenfolge der Bilder, dann der Blender-Bilder; ein fehlender Name bleibt beim alten
    namen = [safe_name(n, 120) if isinstance(n, str) else "" for n in (data.get("namen") or [])[:120]]
    if any(namen):
        neu = []
        for i, (path, name) in enumerate(files):
            eigen = namen[i] if i < len(namen) else ""
            neu.append((path, eigen + os.path.splitext(path)[1] if eigen else name))
        files = neu
    # Lichtstufen (Professor 20.11.2026): die Blender-Szene der Bilder kommt mit, damit man die Beleuchtung später
    # nachsehen kann – modell_aufnahmen.py legt sie bei jeder Lichtreihe als szene.blend neben die Bilder
    for path in [*bilder, *ansichten]:
        szene_blend = os.path.join(os.path.dirname(path), "szene.blend")
        if os.path.dirname(os.path.realpath(path)).startswith(MODELL_OUT + os.sep) and os.path.isfile(szene_blend):
            files.append((szene_blend, "Blender-Szene.blend"))
            break
    vorlagen = []
    for item in (data.get("vorlagen") or [])[:6]:
        path = url_to_path(item.get("url")) if isinstance(item, dict) else None
        if path:
            rolle = safe_name(item.get("rolle"), 40) or "Vorlage"
            vorlagen.append((rolle, str(item.get("text") or "").strip()[:500]))
            files.append((path, f"Sammelordner/{len(vorlagen)} {rolle}{os.path.splitext(path)[1]}"))
    # Photoshoot: die Referenz-Pose einer Szene (in der Reihenfolge der Szenen, leer: keine) als „Posen/Szene 02.png“
    posen = {}
    for i, url in enumerate(((log or {}).get("posen") or [])[:60] if szenen else [], 1):
        path = url_to_path(url) if isinstance(url, str) else None
        if path:
            posen[i] = f"Posen/Szene {i:02d}{os.path.splitext(path)[1]}"
            files.append((path, posen[i]))
    with tempfile.TemporaryDirectory() as tmp:
        if log:
            lines = [titel, "", f"Erstellt: {time.strftime('%d.%m.%Y %H:%M')}",
                     *(["Werkzeug: Krea 2 Turbo, „Bild als Vorlage“ (lokal) – keine Vorlagenbilder, nur Text",
                        f"Stärke (wie viel neu gemalt wird): {log.get('staerke', 0.3)}"]
                       if log.get("weg") == "krea" else
                       ["Werkzeug: Szenen (FLUX.2 Klein 4B, lokal) – Person, Kleidung und Ambiente als Vorlagen"]
                       if szenen else
                       ["Werkzeug: 3D-Ansicht veredeln (FLUX.2 Klein 4B, lokal)",
                        f"Nähe zur 3D-Ansicht: {log.get('naehe') or 'nah'}"]),
                     *([] if szenen else [f"Licht: {log.get('licht') or 'wie 3D'}"]),
                     f"Zufallswert (Seed): {log.get('seed', '–')} – derselbe für alle Bilder", "",
                     *(["Szenen (je eine Zeile, ein Bild):"]
                       + [f"{i:02d}: {str(x)[:300]}" + (f" – Pose wie {posen[i]}" if i in posen else "")
                          for i, x in enumerate((log.get("szenen") or [])[:60], 1)] + [""]
                       if szenen else []),
                     *([f"Ambiente angepasst: {str(log['angepasst'])[:300]}", ""] if szenen and log.get("angepasst")
                       else []),
                     "Prompt (so eingegeben, die Brücke übersetzt ihn ins Englische):",
                     str(log.get("prompt") or "–").strip()[:4000], ""]
            krea = log.get("weg") == "krea"  # Krea: Licht steht schon im Prompt, Gemma schaut nicht hin
            light = "" if krea else VEREDELN_LICHT.get(str(log.get("licht") or ""), "")
            if light:
                lines += ["Dazu der Licht-Satz:", light, ""]
            if vorlagen:
                lines += ["Sammelordner:"] + [f"- {rolle}" + (f": {text}" if text else "") for rolle, text in vorlagen]
                lines.append("")
            notes = [] if krea else [view_note(path, cached_only=True) for path in ansichten]
            if any(notes):
                lines += ["Was Gemma in jeder 3D-Ansicht gesehen hat (steht so im Prompt des Bilds):"]
                lines += [f"- Ansicht {i:02d}: {note or '–'}" for i, note in enumerate(notes, 1)]
                lines.append("")
            protocol = os.path.join(tmp, "Protokoll.txt")
            with open(protocol, "w") as fh:
                fh.write("\n".join(lines))
            files.append((protocol, "Protokoll.txt"))
        # Runde 4, Punkt 11 (Lichtstudio, Vergleich): alle Bilder zusammen als ein beschriftetes Vergleichsbild
        files += vergleichsbild_dazu(data, tmp, "00 Vergleich.jpg")
        project = save_project(stamp, titel, None, bilder[0], files, ablauf=flow_of(data), art="bilder")
    if project.get("ablage_ordner"):  # das erste Bild liegt schon im Ordner
        project["ablage_bild"] = os.path.join(project["ablage_ordner"], files[0][1])
    else:
        base = os.path.join(workflow_folder(project["ablauf"]), f"{stamp[:16].replace('_', ' ')} {titel}")
        project["ablage_bild"] = publish(bilder[0], base + os.path.splitext(bilder[0])[1])
    write_json(project_file(stamp, ".json"), project)
    return {"projekt": stamp, "ablage": project_place(project).replace(os.path.expanduser("~"), "~", 1)}


def vergleich_link(folder, own):
    """08.12.2026 (Hendrik): das fertige Vergleichsbild eines Projektordners („00 Vergleich.jpg“) fürs Studio –
    ein Klick aufs Projektbild zeigt es groß, bevor man den Ordner öffnet. Die Brücke gibt nur Dateien unter
    ComfyUI/output aus, daher liegt neben dem Projekt ein harter Link darauf (kein Platz, bei Fehler eine Kopie)."""
    src = os.path.join(folder, "00 Vergleich.jpg") if folder else None
    if not src or not os.path.isfile(src):
        return None
    try:
        if not os.path.exists(own) or os.stat(own).st_ino != os.stat(src).st_ino:
            if os.path.exists(own):
                os.remove(own)
            try:
                os.link(src, own)
            except OSError:
                shutil.copy2(src, own)
    except OSError:
        return None
    return pattern_link(own) + f"?v={int(os.path.getmtime(src))}"


def list_projects():
    """Die Projekte der Fashion-Werkstatt, neueste zuerst – nur, was unter Ergebnisse noch liegt."""
    out = []
    for name in sorted(os.listdir(PROJECT_DIR) if os.path.isdir(PROJECT_DIR) else [], reverse=True):
        project = load_project(name[:-5]) if name.endswith(".json") else None
        if not project:
            continue
        pdf = project.get("ablage_pdf") if project.get("ablage_pdf") and os.path.exists(project["ablage_pdf"]) else None
        zipped = project.get("ablage_zip") if project.get("ablage_zip") and os.path.exists(project["ablage_zip"]) else None
        cover = project.get("ablage_bild") if project.get("ablage_bild") and os.path.exists(project["ablage_bild"]) else None
        clip = project.get("ablage_video") if project.get("ablage_video") and os.path.exists(project["ablage_video"]) else None
        folder = project.get("ablage_ordner") if project.get("ablage_ordner") and os.path.isdir(project["ablage_ordner"]) \
            else None
        if not (pdf or zipped or cover or clip or folder):
            continue
        own = lambda suffix: project_file(project["id"], suffix)  # noqa: E731
        out.append({
            "vergleich": vergleich_link(folder, own("-vergleich.jpg")),
            "id": project["id"], "titel": project.get("titel", ""), "erstellt": project.get("erstellt"),
            "bild": pattern_link(own(".png")) if os.path.exists(own(".png")) else None,
            "pdf": pattern_link(own(".pdf")) if pdf and os.path.exists(own(".pdf")) else None,
            "pdf_name": os.path.basename(pdf) if pdf else None, "seiten": project.get("seiten") or 0,
            "zip": pattern_link(own(".zip")) if (zipped or folder) and os.path.exists(own(".zip")) else None,
            "zip_name": os.path.basename(zipped) if zipped else (os.path.basename(folder) + ".zip" if folder else None),
            "zip_groesse": os.path.getsize(zipped or own(".zip")) if (zipped or folder) and
            os.path.exists(zipped or own(".zip")) else 0,
            "video": pattern_link(own(".mp4")) if clip and os.path.exists(own(".mp4")) else None,
            "video_name": os.path.basename(clip) if clip else None,
            "bild_name": os.path.basename(cover) if cover else None,
            "dateien": project.get("dateien") or [],
            "ablauf": project.get("ablauf") or "schneiderei", "art": project.get("art") or
            ("mappe" if project.get("ablage_pdf") else "schnitt"),
            "ausgepackt": bool(folder),
            "ordner": (folder or os.path.dirname(pdf or zipped or cover or clip)).replace(os.path.expanduser("~"), "~", 1)})
    return {"projekte": out}


def downloads_dir():
    """Der Downloads-Ordner des Nutzers (xdg-user-dir), sonst ~/Downloads."""
    try:
        found = subprocess.run(["xdg-user-dir", "DOWNLOAD"], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        found = ""
    home = os.path.expanduser("~")
    return found if found and found != home and os.path.isdir(found) else os.path.join(home, "Downloads")


def unpack_project(project, open_folder=True):
    """Schalter „Ordner“ bei den Ergebnissen: das ZIP des Projekts als normaler Ordner in Downloads, gleich
    geöffnet. Schon ausgepackt: derselbe Ordner wird nur geöffnet, nichts doppelt."""
    zipped = project.get("ablage_zip")
    if not (zipped and os.path.exists(zipped)):
        zipped = project_file(project["id"], ".zip")
    if not os.path.exists(zipped):
        raise ValueError("Zu diesem Projekt gibt es keine Dateien zum Auspacken.")
    name = os.path.splitext(os.path.basename(project.get("ablage_zip") or zipped))[0]
    target = os.path.join(downloads_dir(), safe_name(name, 120) or project["id"])
    extract_zip(zipped, target)
    if open_folder:
        show_in_file_manager(target, folder=True)
    return {"pfad": target.replace(os.path.expanduser("~"), "~", 1)}


def open_project(project, folder, select=False):
    """Klick aufs erste Vorschaubild einer Ergebnis-Karte: der Ordner mit allen Dateien unter Workflows. Liegt das
    Projekt als Ordner dort, öffnet er sich; mit dem Schalter „Ordner“ wird ein ZIP dort daneben ausgepackt (einmal);
    sonst zeigt der Dateimanager das ZIP – oder die Mappe, das Bild. select: der Ordner selbst nicht geöffnet, sondern
    markiert in seinem Überordner – zum Kopieren oder Verschieben (die Dateien darin sind zweite Namen der Originale,
    halb Herausgezogenes macht nichts kaputt; ist der Ordner weg, verschwindet das Projekt aus der Liste)."""
    target = project.get("ablage_ordner")
    zipped = project.get("ablage_zip")
    if not (target and os.path.isdir(target)) and folder and zipped and os.path.exists(zipped):
        target = os.path.splitext(zipped)[0]
        extract_zip(zipped, target)
        project["ablage_ordner"] = target
        write_json(project_file(project["id"], ".json"), project)
    if target and os.path.isdir(target):
        show_in_file_manager(target, folder=not select)
        return {"pfad": target}
    shown = next((project[k] for k in ("ablage_zip", "ablage_pdf", "ablage_bild", "ablage_video")
                  if project.get(k) and os.path.exists(project[k])), None)
    if not shown:
        raise ValueError("Die Dateien liegen nicht mehr unter Ergebnisse.")
    show_in_file_manager(shown)
    return {"pfad": shown}


def extract_zip(zipped, target):
    """Ein ZIP als normaler Ordner target – gibt es den schon, bleibt er, wie er ist (nichts doppelt)."""
    if not os.path.isdir(target):
        part = target + ".teil"
        shutil.rmtree(part, ignore_errors=True)
        os.makedirs(part)
        root = os.path.realpath(part)
        with zipfile.ZipFile(zipped) as archive:
            for member in archive.infolist():
                dest = os.path.realpath(os.path.join(part, member.filename))
                if not dest.startswith(root + os.sep):  # nichts außerhalb des Ordners
                    continue
                archive.extract(member, part)
        os.rename(part, target)


def project_action(data):
    """Am Projekt im Studio: „zeigen“ (Dateimanager, Datei markiert), „pfad“ (für die Zwischenablage),
    „auspacken“ (als Ordner in Downloads), „oeffnen“ (der Ordner unter Workflows) oder „loeschen“ (alle seine Dateien unter Ergebnisse in den Papierkorb)."""
    project = load_project(data.get("id"))
    if not project:
        raise ValueError("Dieses Projekt gibt es nicht (mehr).")
    if data.get("aktion") == "auspacken":
        return unpack_project(project)
    if data.get("aktion") == "oeffnen":  # Klick aufs erste Vorschaubild: der Ordner mit allen Dateien
        return open_project(project, data.get("datei") == "ordner")
    if data.get("aktion") == "markieren":  # 08.12.2026 (Hendrik): „Ordner“-Kachel – eine Ebene höher, der Ordner markiert
        return open_project(project, True, select=True)
    if data.get("aktion") == "herunterladen":  # wie „auspacken“, aber ohne den Ordner zu öffnen
        return unpack_project(project, open_folder=False)
    target = project.get(PROJECT_FILES.get(data.get("datei"), "ablage_pdf"))
    if not (target and os.path.exists(target)):
        target = next((project[k] for k in PROJECT_FILES.values() if project.get(k) and os.path.exists(project[k])),
                      None)
    if data.get("aktion") == "loeschen":
        drop_project(project, trash=True)
        return {"geloescht": project["id"]}
    if not target or not os.path.exists(target):
        raise ValueError("Die Datei liegt nicht mehr unter Ergebnisse.")
    if data.get("aktion") == "zeigen":
        show_in_file_manager(target)
    return {"pfad": target}


def pattern_status(request_id):
    state = pattern_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen Schnittmuster-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    with render_lock:
        place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler", "platz") if key in state}
    if place is not None:
        answer["schritt"] = "wartet auf die Grafikkarte" + (f" (Platz {place + 1})" if place else "")
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
    return answer


def cancel_pattern(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = pattern_jobs.get(request_id)
    if not state:
        return
    proc = state.get("prozess")
    if proc and proc.poll() is None:
        proc.terminate()
    if state["status"] == "queued":
        state.update(status="canceled", schritt="abgebrochen")


# --- Vocals: Text zu Sprache mit Qwen3-TTS ----------------------------------------------------
# Eigene Python-Umgebung unter vocals/ (nutzt das PyTorch von ComfyUI mit, siehe vocals/sprechen.py). Läuft als
# Auftrag in der Warteschlange wie das Schnittmuster: vorher räumen ComfyUI und Ollama die Grafikkarte. Danach
# formt ffmpeg Tempo und Helligkeit und gleicht die Lautstärke an. Ergebnis als WAV unter Ergebnisse/KI-Vocals.
VOCALS_DIR = os.path.join(STUDIO_DIR, "vocals")
VOCALS_OUT = os.path.join(OUTPUT_DIR, "studio", "vocals")
# Ablage unter Ergebnisse: kind_folder("vocals") – Ergebnisse/KI-Vocals oder der eigene Speicherort
VOCALS_VOICES = os.path.join(VOCALS_DIR, "stimmen.json")
VOCALS_LANGUAGES = {"Deutsch": "German", "Englisch": "English", "Französisch": "French", "Spanisch": "Spanish",
                    "Italienisch": "Italian", "Portugiesisch": "Portuguese", "Russisch": "Russian",
                    "Japanisch": "Japanese", "Koreanisch": "Korean", "Chinesisch": "Chinese", "Automatisch": "Auto"}
vocals_jobs = {}


def clamp_number(value, low, high, default):
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and low <= value <= high \
        else default


# Die Betonung liest Qwen3-TTS fast nur aus den Satzzeichen: „Hallo wie geht es dir“ klang ohne Komma und
# Fragezeichen flach (getestet am 3.11.2026). Fehlt das Satzende, ergänzt die Brücke es – bei Fragewörtern ein
# Fragezeichen –, und nach einem Gruß am Anfang ein Komma. Gesprochen wird so, gespeichert der Text wie getippt.
VOCALS_GREETINGS = r"(hallo|hi|hey|moin|servus|grüß gott|guten (morgen|tag|abend)|hello|good (morning|evening))"
VOCALS_QUESTIONS = ("wie", "was", "wo", "wann", "warum", "wieso", "weshalb", "wer", "wen", "wem", "wessen", "welche",
                    "welcher", "welches", "woher", "wohin", "kannst", "könntest", "hast", "bist", "ist", "sind", "gibt",
                    "darf", "willst", "magst", "möchtest", "weißt", "kennst", "how", "what", "where", "why", "who",
                    "when", "do", "does", "are", "is", "can", "could")


def speakable(text):
    """Der Text, wie ihn das Modell bekommt: mit Satzzeichen, die es zum Betonen braucht."""
    sentences = re.split(r"(?<=[.!?…])\s+", text.strip())
    out = []
    for sentence in sentences:
        sentence = re.sub(rf"^({VOCALS_GREETINGS})\s+(?=\w)", r"\1, ", sentence, count=1, flags=re.I)
        if not re.search(r"[.!?…:;\"“”»«)]$", sentence):
            # eine Frage, wenn der Satz oder sein letzter Teil mit einem Fragewort beginnt
            parts = [re.sub(rf"^({VOCALS_GREETINGS}),?\s*", "", sentence, flags=re.I), sentence.split(",")[-1]]
            firsts = [(p.strip(" ,").split() or [""])[0].lower() for p in parts]
            sentence += "?" if any(w in VOCALS_QUESTIONS for w in firsts) else "."
        out.append(sentence)
    return " ".join(out)


def vocals_options(data):
    """Was das Studio schickt – geprüft und in Grenzen."""
    modus = "klonen" if data.get("modus") == "klonen" else "gestalten"
    text = str(data.get("text") or "").strip()[:5000]
    if not text:
        raise ValueError("Bitte gib den Text ein, der gesprochen werden soll.")
    # Auto-Satzzeichen macht das Studio sichtbar im Textfeld; ältere Studios schicken es nicht mit
    options = {"modus": modus, "text": text,
               "gesprochen": speakable(text) if data.get("satzzeichen", True) else text,
               "sprache": VOCALS_LANGUAGES.get(str(data.get("sprache")), "German"),
               "stimme": str(data.get("stimme") or "").strip()[:600],
               "stil": str(data.get("stil") or "").strip()[:300],
               "variation": clamp_number(data.get("variation"), 0.3, 1.3, 0.9),
               "tempo": clamp_number(data.get("tempo"), 0.5, 2.0, 1.0),
               "hoehe": clamp_number(data.get("hoehe"), -10, 10, 0.0),
               "vorlage_text": str(data.get("vorlage_text") or "").strip()[:1000],
               # Chatterbox: eigene Umgebung, Gefühl (exaggeration) und Ruhe (cfg_weight)
               "modell": "chatterbox" if data.get("modell") == "chatterbox" else "qwen",
               "gefuehl": clamp_number(data.get("gefuehl"), 0.25, 2.0, 0.5),
               "ruhe": clamp_number(data.get("ruhe"), 0.0, 1.0, 0.5)}
    if modus == "klonen":
        options["vorlage"] = url_to_path(data.get("vorlage_url"))
        if not options["vorlage"]:
            raise ValueError("Für „Stimme klonen“ brauchst du eine Stimmprobe (Ton oder Video, ein paar Sekunden).")
    return options


def enqueue_vocals(data):
    options = vocals_options(data)
    if options["modell"] == "chatterbox":
        if not os.path.exists(os.path.join(VOCALS_DIR, "modelle", "chatterbox", "t3_mtl23ls_v3.safetensors")):
            raise ValueError("Chatterbox ist auf diesem PC noch nicht eingerichtet (Ordner vocals/modelle/chatterbox).")
    else:
        model = {"gestalten": "Qwen3-TTS-12Hz-1.7B-VoiceDesign", "klonen": "Qwen3-TTS-12Hz-1.7B-Base"}[options["modus"]]
        if not os.path.exists(os.path.join(VOCALS_DIR, "modelle", model, "model.safetensors")):
            raise ValueError("Qwen3-TTS ist auf diesem PC noch nicht eingerichtet (Ordner vocals/modelle).")
    request_id = str(uuid.uuid4())
    vocals_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time()}
    with render_lock:
        render_queue.append({"id": request_id, "model": "vocals", "body": {},
                             "run": lambda job: run_vocals(job["id"], options)})
        render_lock.notify_all()
    return request_id


def vocals_title(text):
    words = re.sub(r"\s+", " ", text).strip().split(" ")
    return safe_name(" ".join(words[:8]) + (" …" if len(words) > 8 else ""), 60) or "Sprache"


def run_vocals(request_id, options):
    state = vocals_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    free_ollama_vram()
    if comfy_idle_to_free():
        free_comfy_vram()
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    os.makedirs(VOCALS_OUT, exist_ok=True)
    roh, fertig = os.path.join(VOCALS_OUT, f"{stamp}_roh.wav"), os.path.join(VOCALS_OUT, f"{stamp}.wav")
    lines = []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            auftrag = {**options, "text": options["gesprochen"]}
            if options["modus"] == "klonen":
                # Stimmprobe: aus Ton oder Video die ersten 30 Sekunden als 24-kHz-Mono-WAV
                probe = os.path.join(tmp, "probe.wav")
                done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", options["vorlage"], "-vn", "-ac", "1",
                                       "-ar", "24000", "-t", "30", probe], capture_output=True, text=True)
                if done.returncode != 0 or not os.path.exists(probe):
                    raise ValueError("In der Stimmprobe ist kein lesbarer Ton.")
                auftrag["vorlage"] = probe
            with open(os.path.join(tmp, "auftrag.json"), "w", encoding="utf-8") as fh:
                json.dump(auftrag, fh, ensure_ascii=False)
            venv, script = (("chatterbox-venv", "sprechen_chatterbox.py") if options["modell"] == "chatterbox"
                            else ("venv", "sprechen.py"))
            proc = subprocess.Popen([os.path.join(VOCALS_DIR, venv, "bin", "python"), "-I",
                                     os.path.join(VOCALS_DIR, script), os.path.join(tmp, "auftrag.json"), roh],
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=VOCALS_DIR)
            state["prozess"] = proc
            result = None
            for line in proc.stdout:
                line = line.rstrip()
                lines.append(line)
                if line.startswith("[vocals] "):
                    state["schritt"] = line[len("[vocals] "):]
                    print(line, flush=True)
                elif line.startswith("ERGEBNIS "):
                    result = json.loads(line[len("ERGEBNIS "):])
            proc.wait()
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
            return
        if proc.returncode != 0 or not result:
            errors = [l for l in lines if "Error" in l or "Fehler" in l or l.startswith("SystemExit")]
            raise ValueError((errors[-1] if errors else (lines[-1] if lines else "Qwen3-TTS ist ohne Meldung "
                                                         "abgebrochen."))[:300])
        # Tempo (Tonhöhe bleibt), Helligkeit (Höhen anheben/senken), gleichmäßige Lautstärke
        filters = []
        tempo = options["tempo"]
        if abs(tempo - 1) > 0.01:
            filters.append(f"atempo={tempo:.2f}")
        if abs(options["hoehe"]) > 0.1:
            filters.append(f"treble=g={options['hoehe']:.1f}:f=3000")
        filters.append("loudnorm=I=-16:TP=-1.5:LRA=11")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", roh, "-af", ",".join(filters), "-ar", "48000", fertig],
                       capture_output=True, timeout=300)
        if not os.path.exists(fertig):
            raise ValueError("ffmpeg konnte die Sprache nicht fertig machen.")
        os.remove(roh)
        if request_id in canceled:
            # während des Nachbearbeitens abgebrochen: nichts davon wird aufgehoben
            os.remove(fertig)
            state.update(status="canceled", schritt="abgebrochen")
            return
        info = ffprobe_dauer(fertig)
        os.makedirs(kind_folder("vocals"), exist_ok=True)
        ablage = os.path.join(kind_folder("vocals"), f"{stamp[:16].replace('_', ' ')} {vocals_title(options['text'])}.wav")
        ablage = publish(fertig, ablage)
        newest_first(kind_folder("vocals"))
        entry = {"id": stamp, "erstellt": time.time(), "ablage": ablage,
                 "sekunden": round(float(info or result.get("sekunden") or 0), 1),
                 "rechenzeit": round(time.time() - state["start"]),
                 # welches Modell genau gesprochen hat (mit Version) – fürs Studio und zum Vergleichen
                 "modellname": result.get("modell"),
                 **{k: options[k] for k in ("modus", "text", "sprache", "stimme", "stil", "variation", "tempo", "hoehe",
                                            "vorlage_text", "modell", "gefuehl", "ruhe")}}
        write_json(os.path.join(VOCALS_OUT, f"{stamp}.json"), entry)
        state.update(status="completed", schritt="fertig", ergebnis=vocals_entry(entry))
        naming_queue.put(("vocals", stamp))
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error))
    finally:
        state.pop("prozess", None)
        if os.path.exists(roh):
            os.remove(roh)


def vocals_entry(entry):
    """Ein Ergebnis fürs Studio: Adresse der Sprache und alles, womit sie gemacht wurde."""
    sprache = next((de for de, en in VOCALS_LANGUAGES.items() if en == entry.get("sprache")), "Deutsch")
    return {**{k: v for k, v in entry.items() if k != "ablage"}, "sprache": sprache,
            "url": pattern_link(os.path.join(VOCALS_OUT, f"{entry['id']}.wav")),
            "name": os.path.basename(entry["ablage"]),
            "ordner": os.path.dirname(entry["ablage"]).replace(os.path.expanduser("~"), "~", 1)}


def list_vocals():
    """Alle Sprachaufnahmen, neueste zuerst – nur, was unter Ergebnisse/KI-Vocals noch liegt."""
    out = []
    for name in sorted(os.listdir(VOCALS_OUT) if os.path.isdir(VOCALS_OUT) else [], reverse=True):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(VOCALS_OUT, name), encoding="utf-8") as fh:
                entry = json.load(fh)
        except (OSError, ValueError):
            continue
        if os.path.exists(entry.get("ablage") or ""):
            out.append(vocals_entry(entry))
    return {"aufnahmen": out}


def vocals_status(request_id):
    state = vocals_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen Vocals-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    with render_lock:
        place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler") if key in state}
    if place is not None:
        answer["platz"] = place + 1
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
    return answer


def cancel_vocals(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = vocals_jobs.get(request_id)
    if not state:
        return
    proc = state.get("prozess")
    if proc and proc.poll() is None:
        proc.terminate()
    if state["status"] == "queued":
        state.update(status="canceled", schritt="abgebrochen")
    elif state["status"] == "completed" and state.get("ergebnis"):
        # das X kam in der Sekunde, in der die Aufnahme fertig wurde: sie wird wieder entfernt
        # (in den Papierkorb), wie gewollt
        try:
            vocals_action({"id": state["ergebnis"]["id"], "aktion": "loeschen"})
        except ValueError:
            pass
        state.update(status="canceled", schritt="abgebrochen")


def vocals_action(data):
    """An einer Aufnahme: „zeigen“ (Dateimanager), „pfad“ oder „loeschen“ (in den Papierkorb)."""
    stamp = str(data.get("id") or "")
    if not re.fullmatch(r"[0-9_-]{19}", stamp):
        raise ValueError("Unbekannte Aufnahme")
    sidecar = os.path.join(VOCALS_OUT, f"{stamp}.json")
    try:
        with open(sidecar, encoding="utf-8") as fh:
            entry = json.load(fh)
    except (OSError, ValueError):
        raise ValueError("Diese Aufnahme gibt es nicht (mehr).")
    if data.get("aktion") == "loeschen":
        trash_all([entry["ablage"]], [sidecar, os.path.join(VOCALS_OUT, f"{stamp}.wav")])
        return {"geloescht": stamp}
    if data.get("aktion") == "zeigen":
        show_in_file_manager(entry["ablage"])
    return {"pfad": entry["ablage"]}


# --- Vocals: Audio zu Text --------------------------------------------------------------------------------
# Aus einer Aufnahme (Ton oder Video) wird Text: Qwen3-ASR 1.7B (genau, Zeitstempel pro Wort über den Qwen3-
# ForcedAligner) oder Whisper large-v3-turbo (schnell). Eigene Umgebung vocals/asr-venv, nutzt das PyTorch von
# ComfyUI mit. Läuft in der Warteschlange wie die Sprachausgabe; Status und Abbruch über vocals_jobs.
# Ergebnis: Text (.txt) und – mit Zeitstempeln – Untertitel (.srt) unter Ergebnisse/KI-Vocals/Texte.
TEXT_OUT = os.path.join(VOCALS_OUT, "texte")


def text_results():
    """Die Texte liegen im Unterordner Texte des Vocals-Ordners (er zieht beim Wechsel des Speicherorts mit)."""
    return os.path.join(kind_folder("vocals"), "Texte")


TEXT_MODELS = {"qwen": ["Qwen3-ASR-1.7B"], "whisper": ["whisper-large-v3-turbo"]}
TEXT_ALIGNER = "Qwen3-ForcedAligner-0.6B"


def text_options(data):
    modell = "whisper" if data.get("modell") == "whisper" else "qwen"
    quelle = url_to_path(data.get("url"))
    if not quelle:
        raise ValueError("Bitte zuerst eine Aufnahme hinzufügen (Ton oder Video).")
    zeitstempel = data.get("zeitstempel") is not False
    sprache = VOCALS_LANGUAGES.get(str(data.get("sprache")), "Auto")
    needed = TEXT_MODELS[modell] + ([TEXT_ALIGNER] if modell == "qwen" and zeitstempel else [])
    missing = [m for m in needed if not os.path.isdir(os.path.join(VOCALS_DIR, "modelle", m))]
    if missing or not os.path.exists(os.path.join(VOCALS_DIR, "asr-venv", "bin", "python")):
        raise ValueError("Audio zu Text ist auf diesem PC noch nicht eingerichtet"
                         + (f" – es fehlt {', '.join(missing)}." if missing else " (vocals/asr-venv)."))
    return {"modell": modell, "quelle": quelle, "zeitstempel": zeitstempel,
            "sprache": "" if sprache == "Auto" else sprache,
            "name": str(data.get("name") or os.path.basename(quelle))[:120],
            # "Stimme klonen": nur der Text einer Stimmprobe – nichts wird abgelegt, nichts in der Liste
            "probe": data.get("probe") is True}


def enqueue_text(data):
    options = text_options(data)
    request_id = str(uuid.uuid4())
    vocals_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time()}
    with render_lock:
        render_queue.append({"id": request_id, "model": "vocals-probe" if options["probe"] else "vocals-text", "body": {},
                             "run": lambda job: run_text(job["id"], options)})
        render_lock.notify_all()
    return request_id


def srt_time(seconds):
    ms = int(round(seconds * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def run_text(request_id, options):
    state = vocals_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    free_ollama_vram()
    if comfy_idle_to_free():
        free_comfy_vram()
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    lines = []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            ton = os.path.join(tmp, "ton.wav")
            state["schritt"] = "liest die Aufnahme"
            done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", options["quelle"], "-vn", "-ac", "1",
                                   "-ar", "16000", ton], capture_output=True, text=True)
            if done.returncode != 0 or not os.path.exists(ton):
                raise ValueError("In der Datei ist kein lesbarer Ton.")
            with open(os.path.join(tmp, "auftrag.json"), "w", encoding="utf-8") as fh:
                json.dump({**options, "ton": ton}, fh, ensure_ascii=False)
            proc = subprocess.Popen([os.path.join(VOCALS_DIR, "asr-venv", "bin", "python"), "-I",
                                     os.path.join(VOCALS_DIR, "transkribieren.py"), os.path.join(tmp, "auftrag.json")],
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=VOCALS_DIR,
                                    env=dict(os.environ, HIP_VISIBLE_DEVICES="0", HF_HUB_OFFLINE="1",
                                             TRANSFORMERS_OFFLINE="1"))
            state["prozess"] = proc
            result = None
            for line in proc.stdout:
                line = line.rstrip()
                lines.append(line)
                if line.startswith("[vocals] "):
                    state["schritt"] = line[len("[vocals] "):]
                elif line.startswith("ERGEBNIS "):
                    result = json.loads(line[len("ERGEBNIS "):])
            proc.wait()
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
            return
        if proc.returncode != 0 or not result:
            errors = [l for l in lines if "Error" in l or "Fehler" in l or l.startswith("SystemExit")
                      or "keine Sprache" in l]
            raise ValueError((errors[-1] if errors else (lines[-1] if lines else "Die Erkennung ist ohne Meldung "
                                                         "abgebrochen."))[:300])
        if options["probe"]:
            state.update(status="completed", schritt="fertig", ergebnis={"text": result["text"]})
            return
        os.makedirs(TEXT_OUT, exist_ok=True)
        os.makedirs(text_results(), exist_ok=True)
        title = f"{stamp[:16].replace('_', ' ')} {vocals_title(result['text'])}"
        txt = os.path.join(TEXT_OUT, f"{stamp}.txt")
        with open(txt, "w", encoding="utf-8") as fh:
            fh.write(result["text"] + "\n")
        ablage = publish(txt, os.path.join(text_results(), f"{title}.txt"))
        srt = None
        if result.get("abschnitte"):
            srt = os.path.join(TEXT_OUT, f"{stamp}.srt")
            with open(srt, "w", encoding="utf-8") as fh:
                for i, a in enumerate(result["abschnitte"], 1):
                    fh.write(f"{i}\n{srt_time(a['start'])} --> {srt_time(a['ende'])}\n{a['text']}\n\n")
            publish(srt, os.path.splitext(ablage)[0] + ".srt")  # derselbe Name wie der Text, auch als „… (2)“
        newest_first(text_results())
        sprache = next((de for de, en in VOCALS_LANGUAGES.items() if en == result.get("sprache")), "")
        entry = {"id": stamp, "erstellt": time.time(), "ablage": ablage,
                 "text": result["text"], "abschnitte": result.get("abschnitte") or [], "sprache": sprache,
                 "modell": options["modell"], "modellname": result.get("modell"), "quelle": options["name"],
                 "sekunden": result.get("sekunden"), "rechenzeit": round(time.time() - state["start"])}
        write_json(os.path.join(TEXT_OUT, f"{stamp}.json"), entry)
        state.update(status="completed", schritt="fertig", ergebnis=text_entry(entry))
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error))
    finally:
        state.pop("prozess", None)


def text_entry(entry):
    """Ein Text fürs Studio: der Text selbst, Untertitel-Abschnitte und die Adressen der Dateien."""
    stamp = entry["id"]
    srt = os.path.join(TEXT_OUT, f"{stamp}.srt")
    return {**{k: v for k, v in entry.items() if k != "ablage"},
            "txt_url": pattern_link(os.path.join(TEXT_OUT, f"{stamp}.txt")),
            "srt_url": pattern_link(srt) if os.path.exists(srt) else None,
            "name": os.path.basename(entry["ablage"]),
            "ordner": os.path.dirname(entry["ablage"]).replace(os.path.expanduser("~"), "~", 1)}


def list_texts():
    """Alle Texte, neueste zuerst – nur, was unter Ergebnisse/KI-Vocals/Texte noch liegt."""
    out = []
    for name in sorted(os.listdir(TEXT_OUT) if os.path.isdir(TEXT_OUT) else [], reverse=True):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(TEXT_OUT, name), encoding="utf-8") as fh:
                entry = json.load(fh)
        except (OSError, ValueError):
            continue
        if os.path.exists(entry.get("ablage") or ""):
            out.append(text_entry(entry))
    return {"texte": out}


def text_action(data):
    """An einem Text: „zeigen“ (Dateimanager) oder „loeschen“ (Text und Untertitel in den Papierkorb)."""
    stamp = str(data.get("id") or "")
    if not re.fullmatch(r"[0-9_-]{19}", stamp):
        raise ValueError("Unbekannter Text")
    sidecar = os.path.join(TEXT_OUT, f"{stamp}.json")
    try:
        with open(sidecar, encoding="utf-8") as fh:
            entry = json.load(fh)
    except (OSError, ValueError):
        raise ValueError("Diesen Text gibt es nicht (mehr).")
    if data.get("aktion") == "loeschen":
        trash_all([entry["ablage"], entry["ablage"][:-4] + ".srt"],
                  [os.path.join(TEXT_OUT, stamp + ext) for ext in (".json", ".txt", ".srt")])
        return {"geloescht": stamp}
    if data.get("aktion") == "zeigen":
        show_in_file_manager(entry["ablage"])
    return {"pfad": entry["ablage"]}


def load_voices():
    try:
        with open(VOCALS_VOICES, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def change_voices(data):
    """Meine Stimmen: eine gestaltete (Beschreibung und Stil) oder geklonte (Probe und ihr Text) Stimme unter
    einem Namen aufheben – oder wieder entfernen."""
    voices = load_voices()
    if data.get("loeschen"):
        voices = [v for v in voices if v.get("id") != data["loeschen"]]
    else:
        name = safe_name(data.get("name"), 40)
        if not name:
            raise ValueError("Bitte gib der Stimme einen Namen.")
        voice = {"id": uuid.uuid4().hex[:12], "name": name, "modus": "klonen" if data.get("modus") == "klonen"
                 else "gestalten", "stimme": str(data.get("stimme") or "")[:600], "stil": str(data.get("stil") or "")[:300]}
        if voice["modus"] == "klonen":
            if not url_to_path(data.get("vorlage_url")):
                raise ValueError("Die Stimmprobe gibt es nicht (mehr).")
            voice["vorlage_url"] = data["vorlage_url"]
            voice["vorlage_text"] = str(data.get("vorlage_text") or "")[:1000]
        voices = [v for v in voices if v.get("name") != name] + [voice]
    os.makedirs(VOCALS_DIR, exist_ok=True)
    write_json(VOCALS_VOICES, voices)
    return {"stimmen": voices}


# --- Musik: Songs mit Gesang (ACE-Step 1.5), Songtexter, Studio, Meine Stimme ----------------------------------------
# Vorlage war der „Music Generator“ von EdgeBird-Lab (MIT-Lizenz, siehe musik/LIZENZ-music-generator.txt und
# docs/musik/vorlage.md); Prompts des Songtexters, Ablauf am Modellserver und Klang-Werkzeuge sind daraus übernommen.
# Alles läuft auf diesem PC und wird mit musik/einrichten.sh aus den Originalquellen eingerichtet: acestep.cpp (ace-server,
# Vulkan) erzeugt die Songs, Ollama schreibt die Texte, musik/venv misst Tempo und trennt Spuren, Applio (musik/stimme-venv)
# trainiert „Meine Stimme“. Der Modellserver läuft nur für Musik-Aufträge: In der Warteschlange gestartet, lädt er jedes
# Modul (Sprachmodell, Klangmodell, VAE) einzeln und gibt es gleich wieder frei; ist kein Musik-Auftrag mehr dran, wird er
# beendet, und die Karte gehört wieder ComfyUI und Ollama. Ergebnisse unter Ergebnisse/KI-Musik (Ordner = Bibliotheksordner).
MUSIK_DIR = os.path.join(STUDIO_DIR, "musik")
MUSIK_OUT = os.path.join(OUTPUT_DIR, "studio", "musik")
# Ablage unter Ergebnisse: kind_folder("musik") – Ergebnisse/KI-Musik oder der eigene Speicherort
MUSIK_STEMS = "Spuren"   # Unterordner der Spuren aus dem Studio, kein Bibliotheksordner
MUSIK_PY = os.path.join(MUSIK_DIR, "venv", "bin", "python")
MUSIK_VOICES = os.path.join(MUSIK_DIR, "stimmen")   # Klangfarben-Referenzen für „Stimme verwenden“
ACE_SERVER = os.path.join(MUSIK_DIR, "acestep.cpp", "build", "ace-server")
ACE_MODELS = os.path.join(MUSIK_DIR, "modelle", "ace-step")
ACE_LM, ACE_DIT = "acestep-5Hz-lm-4B-Q8_0.gguf", "acestep-v15-xl-sft-Q8_0.gguf"
ACE_URL = "http://127.0.0.1:8085"
ACE_LOG = os.path.join(MUSIK_DIR, "ace-server.log")
ACE_PID = os.path.join(MUSIK_DIR, "ace-server.pid")   # damit eine neu gestartete Brücke den Server der vorigen beenden kann
# Die RX 7800 XT fest: Mit DRI_PRIME=1 stürzte der Modellserver ab (05.11.2026), ohne Einschränkung sieht Vulkan auch die
# Prozessorgrafik. Cooperative Matrix aus, weil das Sprachmodell damit auf Mesa/RADV unbrauchbare Ausgaben lieferte.
ACE_ENV = {"DRI_PRIME": "0", "GGML_VK_VISIBLE_DEVICES": "0", "GGML_VK_DISABLE_COOPMAT": "1",
           "GGML_VK_DISABLE_COOPMAT2": "1"}
MUSIK_LANGUAGES = {"Deutsch": ("de", "German"), "Englisch": ("en", "English"), "Französisch": ("fr", "French"),
                   "Spanisch": ("es", "Spanish"), "Italienisch": ("it", "Italian"),
                   "Portugiesisch": ("pt", "Portuguese"), "Japanisch": ("ja", "Japanese"),
                   "Koreanisch": ("ko", "Korean"), "Chinesisch": ("zh", "Chinese"), "Russisch": ("ru", "Russian")}
MUSIK_MAX_SECONDS = 600   # mehr schafft die Klangerzeugung nicht (3000 Audio-Codes)
MUSIK_TEXTER = REWRITE_MODEL   # gemma4:26b-a4b: schreibt Deutsch am besten von den Modellen hier (Test 05.11.2026)
musik_jobs = {}
ace_lock = threading.Lock()
ace_state = {"proc": None}


class MusikAbbruch(Exception):
    """Der Auftrag wurde im Studio abgebrochen."""


def musik_missing():
    """Was für Songs noch fehlt – leer heißt bereit (eingerichtet wird mit musik/einrichten.sh)."""
    missing = [] if os.access(ACE_SERVER, os.X_OK) else ["Modellserver acestep.cpp"]
    missing += [name for name in (ACE_LM, ACE_DIT, "Qwen3-Embedding-0.6B-Q8_0.gguf", "vae-BF16.gguf")
                if not os.path.isfile(os.path.join(ACE_MODELS, name))]
    if not os.path.exists(MUSIK_PY):
        missing.append("Python-Umgebung musik/venv")
    return missing


def vram_used():
    """Belegter Speicher der großen Grafikkarte in Byte (card1 = RX 7800 XT; card0 ist die Prozessorgrafik)."""
    best = (0, None)
    for card in os.listdir("/sys/class/drm") if os.path.isdir("/sys/class/drm") else []:
        folder = os.path.join("/sys/class/drm", card, "device")
        if not re.fullmatch(r"card\d+", card):
            continue
        try:
            with open(os.path.join(folder, "mem_info_vram_total")) as fh:
                total = int(fh.read())
            with open(os.path.join(folder, "mem_info_vram_used")) as fh:
                used = int(fh.read())
        except (OSError, ValueError):
            continue
        best = max(best, (total, used))
    return best[1]


def free_gpu_for_music():
    """Wie vor einem Vocals-Auftrag: Sprachmodelle entladen, ComfyUI leeren. Danach warten, bis der Speicher wirklich frei
    ist – Ollama meldet sich schon ab, während die Karte noch belegt ist (gemessen 19 GiB für 0,2 s)."""
    free_ollama_vram()
    try:
        if comfy_idle_to_free():
            free_comfy_vram()
    except ComfyDown:
        pass   # ComfyUI läuft nicht: dann belegt es auch nichts
    for _ in range(40):
        used = vram_used()
        if used is None or used < 3 * 2 ** 30:
            break
        time.sleep(0.25)


def ace_alive():
    try:
        with urllib.request.urlopen(ACE_URL + "/health", timeout=2) as resp:
            return resp.status == 200
    except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
        return False


def ace_start():
    """ace-server starten (oder den laufenden nehmen) und warten, bis er antwortet."""
    with ace_lock:
        if ace_alive():
            return
        with open(ACE_LOG, "w") as log:
            ace_state["proc"] = subprocess.Popen(
                [ACE_SERVER, "--host", "127.0.0.1", "--port", "8085", "--models", ACE_MODELS, "--max-batch", "1",
                 "--device", "Vulkan0"], stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                env={**os.environ, **ACE_ENV}, start_new_session=True)
        try:
            with open(ACE_PID, "w") as fh:
                fh.write(str(ace_state["proc"].pid))
        except OSError:
            pass
        for _ in range(120):
            if ace_alive():
                print("[bruecke] Musik: ace-server läuft (Vulkan0 = RX 7800 XT, Protokoll musik/ace-server.log)",
                      flush=True)
                return
            if ace_state["proc"].poll() is not None:
                break
            time.sleep(0.5)
    raise ValueError("Der Musik-Modellserver startet nicht – siehe musik/ace-server.log.")


def ace_foreign_pid():
    """PID eines ace-server aus einer früheren Brücken-Sitzung (ace-server läuft in eigener Sitzung weiter, wenn die
    Brücke neu startet) – nur aus der eigenen PID-Datei und nur, wenn /proc/<pid>/cmdline wirklich unser ace-server
    auf Port 8085 ist (die PID könnte inzwischen ein anderer Prozess haben). Sonst None."""
    try:
        with open(ACE_PID) as fh:
            pid = int(fh.read().strip())
        with open(f"/proc/{pid}/cmdline", "rb") as fh:
            args = [a.decode(errors="replace") for a in fh.read().split(b"\0") if a]
    except (OSError, ValueError):
        return None
    if pid <= 1 or not args or os.path.realpath(args[0]) != os.path.realpath(ACE_SERVER):
        return None
    if "--port" not in args or args[args.index("--port") + 1:args.index("--port") + 2] != ["8085"]:
        return None
    return pid


def ace_stop():
    import signal
    with ace_lock:
        proc, ace_state["proc"] = ace_state["proc"], None
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        elif proc is None:
            # übernommener Server aus einer früheren Sitzung: über die gespeicherte PID beenden
            pid = ace_foreign_pid()
            if pid:
                print(f"[bruecke] Musik: beende ace-server der vorigen Sitzung (PID {pid})", flush=True)
                try:
                    os.kill(pid, signal.SIGTERM)
                    for _ in range(60):
                        if ace_foreign_pid() != pid:
                            break
                        time.sleep(0.25)
                    else:
                        os.kill(pid, signal.SIGKILL)
                except (ProcessLookupError, PermissionError):
                    pass
        try:
            os.remove(ACE_PID)
        except OSError:
            pass


def ace_stop_if_done():
    """Nach einem Musik-Auftrag: Kommt als Nächstes keiner, gehört die Karte wieder den anderen Bereichen."""
    with render_lock:
        music_next = bool(render_queue) and render_queue[0].get("model") in ACE_JOBS
    if not music_next:
        ace_stop()


def ace_request(method, path, body=None, files=None, timeout=60):
    """Aufruf an ace-server. Mit files ({Feld: (Name, Bytes, Typ)}) als multipart, die Anfrage steht dann im Feld
    „request“. Gibt (Content-Type, Bytes) zurück."""
    headers, data = {}, None
    if files:
        boundary = uuid.uuid4().hex
        chunks = []
        if body is not None:
            chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="request"\r\n\r\n'.encode()
                          + json.dumps(body).encode() + b"\r\n")
        for field, (name, content, ctype) in files.items():
            chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{name}"\r\n'
                          f'Content-Type: {ctype}\r\n\r\n'.encode() + content + b"\r\n")
        data = b"".join(chunks) + f"--{boundary}--\r\n".encode()
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif body is not None:
        data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
    request = urllib.request.Request(ACE_URL + path, data=data, method=method, headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as resp:
        return resp.headers.get("Content-Type", ""), resp.read()


def ace_parts(ctype, payload):
    """multipart/mixed von /synth und /understand in [(Typ, Bytes)] zerlegen."""
    import email
    import email.policy
    if not ctype.startswith("multipart"):
        return [(ctype.split(";")[0], payload)]
    message = email.message_from_bytes(f"Content-Type: {ctype}\r\n\r\n".encode() + payload,
                                       policy=email.policy.HTTP)
    return [(part.get_content_type(), part.get_payload(decode=True)) for part in message.iter_parts()]


def ace_problem():
    """Warum der Modellserver gescheitert ist, in einem Satz – aus den letzten Zeilen seines Protokolls."""
    try:
        with open(ACE_LOG, "rb") as fh:
            fh.seek(max(0, os.path.getsize(ACE_LOG) - 20000))
            tail = fh.read().decode("utf-8", "replace").lower()
    except OSError:
        return ""
    if "exceeds silence_latent" in tail:
        return "Der Song ist für die Klangerzeugung zu lang (höchstens 10 Minuten)."
    if "out of memory" in tail or "failed to allocate" in tail or "outofdevicememory" in tail:
        return "Der Grafikspeicher reicht für diese Songlänge nicht – bitte einen kürzeren Song wählen."
    if "devicelost" in tail or "device lost" in tail:
        return "Die Grafikkarte hat den Auftrag verloren (Vulkan „device lost“) – bitte noch einmal versuchen."
    return ""


def ace_wait(request_id, ace_id, label):
    """Auftrag beim Modellserver abwarten. Wird er im Studio abgebrochen, rechnet auch der Server nicht weiter."""
    misses = 0
    while True:
        if request_id in canceled:
            try:
                ace_request("POST", f"/job?id={ace_id}&cancel=1", timeout=5)
            except (urllib.error.URLError, OSError):
                pass
            raise MusikAbbruch()
        try:
            status = str(json.loads(ace_request("GET", f"/job?id={ace_id}")[1]).get("status", "")).lower()
            if status == "done":
                return ace_request("GET", f"/job?id={ace_id}&result=1", timeout=300)
            misses = 0
        except (urllib.error.URLError, ConnectionError, TimeoutError) as err:
            # bricht die Verbindung kurz ab (etwa beim Abholen des fertigen Songs), liegt das Ergebnis weiter dort
            misses += 1
            if misses > 4:
                raise ValueError(f"{label}: Verbindung zum Modellserver verloren ({err}).")
            status = ""
        if any(word in status for word in ("err", "fail", "cancel")):
            raise ValueError(ace_problem() or f"{label} ist fehlgeschlagen.")
        time.sleep(1)


def no_vocals(lyrics):
    """Gesang bestellt, aber kein Wort außer Abschnittsmarken (z. B. nur „[Instrumental]“)."""
    return not re.search(r"\w", re.sub(r"\[[^\]]*\]", "", str(lyrics or "")))


# Lyrics schreiben, wenn das Feld leer ist und gesungen werden soll (aus engines.py der Vorlage): Ein Sprachmodell über
# Ollama schreibt deutlich besser als das kleine Sprachmodell von ACE-Step; klappt es nicht, erfindet ACE-Step den Text.
MUSIK_LYRICS_PROMPT = (
    "You are an experienced songwriter. Write complete, original song lyrics in {language} for this song idea:\n"
    "\"{idea}\"\nLength: about {seconds} seconds of music. Use these section tags, each on its own line: {sections}\n"
    "Rules: concrete images instead of cliches, a memorable chorus that comes back with the same words, verses that "
    "tell a story and do not repeat each other, natural rhythm and rhyme, singable lines of 6-10 syllables. Output only "
    "the lyrics with their section tags, no explanation, no stage directions.")


def lyrics_sections(seconds):
    if seconds < 60:
        return "[Verse] [Chorus]"
    if seconds < 240:
        return "[Intro] [Verse 1] [Pre-Chorus] [Chorus] [Verse 2] [Pre-Chorus] [Chorus] [Bridge] [Chorus] [Outro]"
    return ("[Intro] [Verse 1] [Pre-Chorus] [Chorus] [Verse 2] [Pre-Chorus] [Chorus] [Instrumental Break] [Verse 3] "
            "[Bridge] [Chorus] [Verse 4] [Chorus] [Outro]")


def clean_lyrics(text):
    """Nur Text und Abschnittsmarken: Regieanweisungen in runden Klammern würden mitgesungen."""
    lines = [line.rstrip() for line in str(text or "").strip().splitlines() if not line.strip().startswith("```")]
    return "\n".join(line for line in lines if not re.fullmatch(r"\s*\(.*\)\s*", line)).strip()


def musik_lyrics(idea, language, seconds):
    body = {"model": MUSIK_TEXTER, "stream": False, "think": False, "keep_alive": 0,
            "prompt": MUSIK_LYRICS_PROMPT.format(language=language, idea=idea, seconds=int(seconds),
                                                 sections=lyrics_sections(seconds)),
            "options": {"temperature": 0.8, "num_predict": 2500}}
    request = urllib.request.Request(OLLAMA + "/api/generate", data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=600) as resp:
            text = clean_lyrics(json.loads(resp.read()).get("response"))
    except (urllib.error.URLError, OSError, ValueError) as err:
        print(f"[bruecke] Musik: Songtexter nicht nutzbar ({err}) – ACE-Step erfindet den Text", flush=True)
        text = ""
    free_gpu_for_music()
    return "" if no_vocals(text) else text


def musik_estimate(seconds):
    """Geschätzte Rechenzeit: Verhältnis Rechenzeit zu Songlänge der letzten fünf Songs, sonst ein Richtwert."""
    ratios = [e["rechenzeit"] / e["sekunden"] for e in musik_entries()[:5]
              if e.get("rechenzeit") and e.get("sekunden") and not e.get("herkunft")]
    ratio = sorted(ratios)[len(ratios) // 2] if ratios else 0.75
    return 8 + ratio * (seconds or 120)


def musik_options(data):
    """Was das Studio für einen Song schickt – geprüft und in Grenzen."""
    stil = str(data.get("stil") or "").strip()[:500]
    prompt = str(data.get("prompt") or "").strip()[:1500]
    if not (stil or prompt):
        raise ValueError("Beschreibe den Song (Prompt) oder wähle einen Stil.")
    instrumental = bool(data.get("instrumental"))
    sprache = str(data.get("sprache") or "Deutsch")
    sprache = sprache if sprache in MUSIK_LANGUAGES else "Deutsch"
    stimme = str(data.get("stimme") or "")
    if stimme and not (re.fullmatch(r"[0-9_-]{19}", stimme) and os.path.isfile(os.path.join(MUSIK_VOICES, f"{stimme}.wav"))):
        raise ValueError("Die gewählte Stimme gibt es nicht mehr.")
    sekunden = int(clamp_number(data.get("sekunden"), 0, MUSIK_MAX_SECONDS, 0))   # 0 = das Sprachmodell entscheidet
    bpm = int(clamp_number(data.get("bpm"), 0, 200, 0))                            # 0 = Auto
    seed = str(data.get("seed") if data.get("seed") is not None else "").strip()
    return {"titel": safe_name(data.get("titel"), 80), "prompt": prompt, "stil": stil,
            "lyrics": "" if instrumental else str(data.get("lyrics") or "").strip()[:8000],
            "instrumental": instrumental, "sprache": sprache, "sekunden": sekunden if sekunden >= 10 else 0,
            "bpm": bpm if bpm >= 40 else 0, "tonart": str(data.get("tonart") or "").strip()[:20],
            "takt": str(data.get("takt") or "").strip()[:2],
            "schritte": int(clamp_number(data.get("schritte"), 10, 100, 50)),
            "varianz": round(clamp_number(data.get("varianz"), 0.3, 1.5, 0.85), 2),
            "seed": int(seed) if seed.isdigit() else -1, "stimme": stimme, "hoehen": bool(data.get("hoehen")),
            "ordner": musik_folder_name(data.get("ordner"))}


def musik_folder_name(name):
    name = safe_name(name, 60)
    return "" if name in ("", MUSIK_STEMS) else name


def enqueue_musik(data):
    """Einen Song in einer oder mehreren Versionen (A, B, C …) in die Warteschlange: jede Version ein eigener Auftrag mit
    eigenem Seed – fester Seed: Seed, Seed+1, …; „Weitere Version“ hängt sich mit gruppe an eine vorhandene Gruppe an."""
    missing = musik_missing()
    if missing:
        raise ValueError("Musik ist noch nicht eingerichtet (fehlt: " + ", ".join(missing) + ") – musik/einrichten.sh "
                         "ausführen.")
    options = musik_options(data)
    versions = int(clamp_number(data.get("versionen"), 1, 10, 1))
    group = str(data.get("gruppe") or "")
    group = group if re.fullmatch(r"[0-9a-f]{12}", group) else uuid.uuid4().hex[:12]
    # nächster Buchstabe nach dem höchsten vergebenen (nicht nach der Anzahl: nach dem Löschen von B gäbe es sonst
    # zweimal C); ein Song ohne Buchstaben zählt als A, laufende Aufträge der Gruppe zählen mit
    letters = [e.get("version") or "A" for e in musik_entries() if e.get("gruppe") == group]
    letters += [s.get("version") or "A" for s in musik_jobs.values()
                if s.get("gruppe") == group and s["status"] in ("queued", "in_progress")]
    taken = max([len(letters)] + [ord(v) - 64 for v in letters if len(v) == 1 and "A" <= v <= "Z"])
    ids = []
    for index in range(versions):
        song = dict(options, seed=options["seed"] + index if options["seed"] >= 0 else random.randint(0, 2 ** 31 - 1),
                    gruppe=group, version=chr(65 + taken + index) if versions > 1 or taken else "")
        request_id = str(uuid.uuid4())
        musik_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                                  "art": "song", "gruppe": group, "version": song["version"],
                                  "schaetzung": round(musik_estimate(song["sekunden"]))}
        with render_lock:
            render_queue.append({"id": request_id, "model": "musik", "body": {},
                                 "run": lambda job, song=song: run_musik(job["id"], song)})
            render_lock.notify_all()
        ids.append(request_id)
    return {"ids": ids, "gruppe": group}


def run_musik(request_id, song):
    state = musik_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    with render_lock:
        render_running["schaetzung"] = state["schaetzung"]
    code, language = MUSIK_LANGUAGES[song["sprache"]]
    try:
        free_gpu_for_music()
        lyrics, quelle = ("[Instrumental]", "") if song["instrumental"] else (song["lyrics"], "eigene")
        if not song["instrumental"] and not lyrics:
            state["schritt"] = "Songtexter schreibt den Text"
            lyrics = musik_lyrics(song["prompt"] or song["stil"], language, song["sekunden"] or 120)
            quelle = "songtexter" if lyrics else "ace-step"
        if request_id in canceled:
            raise MusikAbbruch()
        state["schritt"] = "startet den Modellserver"
        ace_start()
        caption = ", ".join(part for part in (song["stil"], song["prompt"]) if part)
        request = {"caption": caption, "lyrics": lyrics, "seed": song["seed"], "lm_temperature": song["varianz"],
                   "inference_steps": song["schritte"], "use_cot_caption": False, "lm_model": ACE_LM,
                   "synth_model": ACE_DIT, "output_format": "wav16",
                   # sonst normiert ace-server aufs 99,999. Perzentil und schneidet darüber hart ab (Knacken)
                   "peak_clip": 0}
        for key, value in (("duration", song["sekunden"]), ("bpm", song["bpm"]), ("keyscale", song["tonart"]),
                           ("timesignature", song["takt"])):
            if value:
                request[key] = value
        # An das Sprachmodell geht die Sprache ausgeschrieben („de“ versteht es nicht, heraus kam z. B. Türkisch);
        # erfindet es den Text, höchstens Temperatur 0,85, sonst zerfallen die Zeilen in fremde Zeichen.
        lm_request = dict(request, vocal_language=language if not song["instrumental"] else "unknown")
        if not lyrics:
            lm_request["lm_temperature"] = min(song["varianz"], 0.85)
        state["schritt"] = "Sprachmodell plant den Song"
        for _ in range(3):   # liefert es bei Gesang nur „[Instrumental]“, noch einmal würfeln (das LM würfelt intern neu)
            _, raw = ace_wait(request_id, json.loads(ace_request("POST", "/lm", lm_request)[1])["id"], "Sprachmodell")
            planned = json.loads(raw)
            planned = planned[0] if isinstance(planned, list) else planned
            if song["instrumental"] or not no_vocals(planned.get("lyrics")):
                break
        codes = [c for c in str(planned.get("audio_codes") or "").split(",") if c.strip()]
        if not codes:
            raise ValueError("Das Sprachmodell hat keine Audio-Codes geliefert – bitte noch einmal versuchen.")
        # höchstens Länge × 5 Codes: Das Sprachmodell liefert manchmal ein paar mehr, dann bräche die Synthese ab
        want = song["sekunden"] or float(planned.get("duration") or 0) or MUSIK_MAX_SECONDS
        planned.update(audio_codes=",".join(codes[:int(round(min(want, MUSIK_MAX_SECONDS) * 5))]),
                       vocal_language=code if not song["instrumental"] else "unknown", output_format="wav16",
                       peak_clip=0, synth_model=ACE_DIT, inference_steps=song["schritte"], seed=song["seed"])
        state["schritt"] = f"Klang entsteht ({song['schritte']} Schritte)"
        voice = None
        if song["stimme"]:
            with open(os.path.join(MUSIK_VOICES, f"{song['stimme']}.wav"), "rb") as fh:
                voice = {"ref_audio": ("stimme.wav", fh.read(), "audio/wav")}
        ace_job = ace_request("POST", "/synth", planned, files=voice) if voice else ace_request("POST", "/synth", planned)
        ctype, payload = ace_wait(request_id, json.loads(ace_job[1])["id"], "Klangerzeugung")
        audio = next((data for kind, data in ace_parts(ctype, payload) if kind.startswith("audio/")), None)
        if not audio:
            raise ValueError(ace_problem() or "Der Modellserver hat keinen Ton geliefert.")
        stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
        os.makedirs(MUSIK_OUT, exist_ok=True)
        path = os.path.join(MUSIK_OUT, f"{stamp}.wav")
        with open(path, "wb") as fh:
            fh.write(audio)
        if song["hoehen"]:
            state["schritt"] = "gleicht die Höhen aus"
            done = subprocess.run([MUSIK_PY, "-I", os.path.join(MUSIK_DIR, "klang.py"), "hoehen", path, path + ".tmp.wav"],
                                  capture_output=True, text=True, timeout=300)
            if done.returncode == 0:
                os.replace(path + ".tmp.wav", path)
        if request_id in canceled:
            os.remove(path)
            raise MusikAbbruch()
        info = ffprobe_dauer(path)
        entry = {"id": stamp, "erstellt": time.time(), "gruppe": song["gruppe"], "version": song["version"],
                 "titel": song["titel"], "prompt": song["prompt"], "stil": song["stil"],
                 "lyrics": "" if song["instrumental"] else str(planned.get("lyrics") or lyrics),
                 "lyrics_quelle": quelle, "instrumental": song["instrumental"], "sprache": song["sprache"],
                 "sekunden": round(float(info or 0), 1), "bpm": planned.get("bpm"), "tonart": planned.get("keyscale"),
                 "takt": planned.get("timesignature"), "seed": song["seed"], "schritte": song["schritte"],
                 "varianz": song["varianz"], "stimme": song["stimme"], "hoehen": song["hoehen"], "favorit": False,
                 "rechenzeit": round(time.time() - state["start"]),
                 "modelle": {"lm": ACE_LM, "dit": ACE_DIT, "acestep_cpp": ace_version()}}
        entry["ablage"] = musik_publish(path, entry, song["ordner"])
        write_json(os.path.join(MUSIK_OUT, f"{stamp}.json"), entry)
        if entry["version"]:
            musik_letter_first(entry["gruppe"])
        state.update(status="completed", schritt="fertig", ergebnis=musik_entry(entry))
        print(f"[bruecke] Musik fertig: {os.path.basename(entry['ablage'])} ({entry['sekunden']} s Ton, "
              f"{entry['rechenzeit']} s gerechnet)", flush=True)
    except MusikAbbruch:
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, KeyError, OSError, urllib.error.URLError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])
        print(f"[bruecke] Musik gescheitert: {error}", flush=True)
    finally:
        ace_stop_if_done()


def ace_version():
    try:
        return subprocess.run(["git", "-C", os.path.join(MUSIK_DIR, "acestep.cpp"), "rev-parse", "--short", "HEAD"],
                              capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def musik_letter_first(group):
    """Bekommt ein einzelner Song später eine weitere Version, heißt er ab dann „A“ (auch sein Dateiname)."""
    for entry in musik_entries():
        if entry.get("gruppe") == group and not entry.get("version"):
            entry["version"] = "A"
            musik_move(entry, musik_entry(entry)["ordner"])
            write_json(os.path.join(MUSIK_OUT, f"{entry['id']}.json"), entry)


def musik_title(entry):
    return entry.get("titel") or (entry.get("stil") or entry.get("prompt") or "Song").split(",")[0].strip()[:60] or "Song"


def musik_filename(entry):
    """„2026-11-05 20-31 Neon Harbor A.wav“ – Datum, Titel, Version."""
    parts = [entry["id"][:16].replace("_", " "), safe_name(musik_title(entry), 60), entry.get("version") or ""]
    return " ".join(p for p in parts if p) + ".wav"


def musik_publish(path, entry, folder):
    """Unter Ergebnisse/KI-Musik[/Ordner] mit lesbarem Namen ablegen (zweiter Name derselben Datei)."""
    target_dir = os.path.join(kind_folder("musik"), folder or "")
    new_dir = not os.path.isdir(target_dir)
    os.makedirs(target_dir, exist_ok=True)
    if new_dir:
        newest_first(target_dir)
    target, number = os.path.join(target_dir, musik_filename(entry)), 2
    while os.path.exists(target):
        target, number = os.path.join(target_dir, musik_filename(entry)[:-4] + f" ({number}).wav"), number + 1
    publish(path, target)
    return target


def musik_entries():
    """Alle Songs (Sidecar-Dateien), neueste zuerst – nur, was unter Ergebnisse/KI-Musik noch liegt."""
    out = []
    for name in sorted(os.listdir(MUSIK_OUT) if os.path.isdir(MUSIK_OUT) else [], reverse=True):
        if not re.fullmatch(r"[0-9_-]{19}\.json", name):
            continue
        try:
            with open(os.path.join(MUSIK_OUT, name), encoding="utf-8") as fh:
                entry = json.load(fh)
        except (OSError, ValueError):
            continue
        if os.path.exists(entry.get("ablage") or ""):
            out.append(entry)
    return out


def musik_entry(entry):
    """Ein Song fürs Studio: Adresse, Ordner, alles, womit er gemacht wurde."""
    home = os.path.expanduser("~")
    folder = os.path.dirname(entry["ablage"])
    return {**{k: v for k, v in entry.items() if k != "ablage"},
            "url": pattern_link(os.path.join(MUSIK_OUT, f"{entry['id']}.wav")),
            "name": os.path.basename(entry["ablage"]),
            "ordner": "" if folder == kind_folder("musik") else os.path.basename(folder),
            "pfad": folder.replace(home, "~", 1)}


def musik_import_template():
    """Einmalig: die zwei aus dem „Music Generator“ geretteten Songs (musik/vorlage-songs.json) in die Bibliothek."""
    source = os.path.join(MUSIK_DIR, "vorlage-songs.json")
    try:
        with open(source, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return
    if data.get("importiert"):
        return
    os.makedirs(MUSIK_OUT, exist_ok=True)
    for song in data.get("songs") or []:
        wav = os.path.join(kind_folder("musik"), song["datei"])
        stamp = song["fertig"][:19].replace("T", "_").replace(":", "-")
        if not os.path.isfile(wav) or os.path.exists(os.path.join(MUSIK_OUT, f"{stamp}.json")):
            continue
        publish(wav, os.path.join(MUSIK_OUT, f"{stamp}.wav"))
        language = next((de for de, (c, _en) in MUSIK_LANGUAGES.items() if c == song.get("sprache")), "Deutsch")
        write_json(os.path.join(MUSIK_OUT, f"{stamp}.json"), {
            "id": stamp, "erstellt": time.mktime(time.strptime(song["fertig"][:19], "%Y-%m-%dT%H:%M:%S")),
            "gruppe": uuid.uuid4().hex[:12], "version": "", "titel": song.get("titel") or "", "prompt": song.get("prompt") or "",
            "stil": song.get("stil") or "", "lyrics": song.get("lyrics") or "", "lyrics_quelle": "songtexter",
            "instrumental": False, "sprache": language, "sekunden": song.get("sekunden"), "bpm": song.get("bpm"),
            "tonart": song.get("tonart"), "takt": song.get("takt"), "seed": song.get("seed"),
            "schritte": song.get("schritte"), "varianz": song.get("lm_temperatur"), "stimme": "", "hoehen": False,
            "favorit": False, "rechenzeit": None, "modelle": song.get("modelle"), "herkunft": song.get("herkunft"),
            "spuren": song.get("spuren") or [], "ablage": wav})
    data["importiert"] = True
    write_json(source, data)


def list_musik():
    """Bibliothek: Songs mit Buchstaben der Versionen, Ordner, Stimmen, und ob alles eingerichtet ist."""
    musik_import_template()
    entries = musik_entries()
    top = kind_folder("musik")
    folders = sorted(name for name in (os.listdir(top) if os.path.isdir(top) else [])
                     if os.path.isdir(os.path.join(top, name)) and name != MUSIK_STEMS)
    voices = []
    for name in sorted(os.listdir(MUSIK_VOICES) if os.path.isdir(MUSIK_VOICES) else [], reverse=True):
        if name.endswith(".json"):
            try:
                with open(os.path.join(MUSIK_VOICES, name), encoding="utf-8") as fh:
                    voices.append(json.load(fh))
            except (OSError, ValueError):
                continue
    return {"songs": [musik_entry(e) for e in entries], "ordner": folders, "stimmen": voices,
            "fehlt": musik_missing(), "pfad": top.replace(os.path.expanduser("~"), "~", 1)}


def musik_status(request_id):
    state = musik_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen Musik-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    with render_lock:
        place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler", "art", "schaetzung", "text",
                                          "hinweise") if key in state}
    if place is not None:
        answer["platz"] = place + 1
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
    return answer


def cancel_musik(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = musik_jobs.get(request_id)
    if state and state["status"] == "queued":
        state.update(status="canceled", schritt="abgebrochen")
    proc = (state or {}).get("prozess")
    if proc and proc.poll() is None:   # Spurtrennung oder Applio: die ganze Prozessgruppe beenden
        try:
            os.killpg(proc.pid, 9)
        except OSError:
            pass


def musik_sidecar(song_id):
    if not re.fullmatch(r"[0-9_-]{19}", str(song_id or "")):
        raise ValueError("Unbekannter Song")
    path = os.path.join(MUSIK_OUT, f"{song_id}.json")
    try:
        with open(path, encoding="utf-8") as fh:
            return path, json.load(fh)
    except (OSError, ValueError):
        raise ValueError("Diesen Song gibt es nicht (mehr).")


def musik_move(entry, folder, title=None):
    """Datei unter Ergebnisse umbenennen bzw. in einen anderen Ordner legen (die Bibliothek folgt der Ablage)."""
    if title is not None:
        entry["titel"] = title
    target_dir = os.path.join(kind_folder("musik"), folder or "")
    os.makedirs(target_dir, exist_ok=True)
    target, number = os.path.join(target_dir, musik_filename(entry)), 2
    while os.path.exists(target) and not os.path.samefile(target, entry["ablage"]):
        target, number = os.path.join(target_dir, musik_filename(entry)[:-4] + f" ({number}).wav"), number + 1
    if target != entry["ablage"]:
        os.rename(entry["ablage"], target)
        entry["ablage"] = target


def musik_action(data):
    """An einem Song: zeigen, pfad, loeschen (Papierkorb), favorit, titel, ordner, mp3 (für den Download), stimme
    (Klangfarbe für neue Songs merken)."""
    sidecar, entry = musik_sidecar(data.get("id"))
    action = data.get("aktion")
    if action == "loeschen":
        if os.path.exists(entry["ablage"]):
            to_trash(entry["ablage"])
        for path in (sidecar, *(os.path.join(MUSIK_OUT, f"{entry['id']}.{ext}") for ext in ("wav", "mp3"))):
            if os.path.exists(path):
                os.remove(path)
        return {"geloescht": entry["id"]}
    if action == "zeigen":
        show_in_file_manager(entry["ablage"])
    elif action == "favorit":
        entry["favorit"] = not entry.get("favorit")
    elif action == "titel":
        musik_move(entry, musik_entry(entry)["ordner"], safe_name(data.get("titel"), 80))
    elif action == "ordner":
        musik_move(entry, musik_folder_name(data.get("ordner")))
    elif action == "mp3":
        wav, mp3 = os.path.join(MUSIK_OUT, f"{entry['id']}.wav"), os.path.join(MUSIK_OUT, f"{entry['id']}.mp3")
        if not os.path.exists(mp3) or os.path.getmtime(mp3) < os.path.getmtime(wav):
            done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "192k",
                                   "-metadata", f"title={musik_title(entry)}", mp3], capture_output=True, timeout=300)
            if done.returncode != 0:
                raise ValueError("ffmpeg konnte die MP3 nicht erzeugen.")
        return {"url": pattern_link(mp3), "name": os.path.basename(entry["ablage"])[:-4] + ".mp3"}
    elif action == "stimme":
        os.makedirs(MUSIK_VOICES, exist_ok=True)
        target = os.path.join(MUSIK_VOICES, f"{entry['id']}.wav")
        if not os.path.exists(target):
            done = subprocess.run([MUSIK_PY, "-I", os.path.join(MUSIK_DIR, "klang.py"), "stimme",
                                   os.path.join(MUSIK_OUT, f"{entry['id']}.wav"), target],
                                  capture_output=True, text=True, timeout=300)
            if done.returncode != 0 or not os.path.exists(target):
                raise ValueError("Aus diesem Song ließ sich keine Stimme schneiden.")
        voice = {"id": entry["id"], "name": musik_title(entry) + (f" {entry['version']}" if entry.get("version") else "")}
        write_json(os.path.join(MUSIK_VOICES, f"{entry['id']}.json"), voice)
        return voice
    elif action != "pfad":
        raise ValueError("Unbekannte Aktion")
    write_json(sidecar, entry)
    return musik_entry(entry)


def musik_folder(data):
    """Bibliotheksordner = Unterordner von Ergebnisse/KI-Musik: neu, umbenennen, loeschen (Songs werden unsortiert)."""
    action, name = data.get("aktion"), musik_folder_name(data.get("name"))
    if not name:
        raise ValueError("Bitte gib dem Ordner einen Namen.")
    top = kind_folder("musik")
    folder = os.path.join(top, name)
    if action == "neu":
        os.makedirs(folder, exist_ok=True)
        newest_first(folder)
    elif action == "umbenennen":
        new = musik_folder_name(data.get("neu"))
        if not new or os.path.exists(os.path.join(top, new)):
            raise ValueError("Diesen Ordnernamen gibt es schon (oder er ist leer).")
        members = [e for e in musik_entries() if os.path.dirname(e["ablage"]) == folder]
        os.rename(folder, os.path.join(top, new))
        for entry in members:
            entry["ablage"] = os.path.join(top, new, os.path.basename(entry["ablage"]))
            write_json(os.path.join(MUSIK_OUT, f"{entry['id']}.json"), entry)
    elif action == "loeschen":
        # nur der Ordner verschwindet; seine Songs liegen danach wieder direkt unter KI-Musik
        for entry in musik_entries():
            if os.path.dirname(entry["ablage"]) == folder:
                musik_move(entry, "")
                write_json(os.path.join(MUSIK_OUT, f"{entry['id']}.json"), entry)
        if os.path.isdir(folder) and not os.listdir(folder):
            os.rmdir(folder)
    else:
        raise ValueError("Unbekannte Aktion")
    return list_musik()


def musik_voice_delete(data):
    voice = str(data.get("id") or "")
    if not re.fullmatch(r"[0-9_-]{19}", voice):
        raise ValueError("Unbekannte Stimme")
    for ext in ("wav", "json"):
        path = os.path.join(MUSIK_VOICES, f"{voice}.{ext}")
        if os.path.exists(path):
            os.remove(path)
    return {"geloescht": voice}


# Song als Vorlage und Melodie summen: ace-server beschreibt eine Aufnahme (/understand) – Stil, Tempo, Tonart, Takt,
# Sprache. Läuft in der Warteschlange, weil das Sprachmodell dafür auf die Grafikkarte muss.
def enqueue_musik_analyse(data):
    missing = musik_missing()
    if missing:
        raise ValueError("Musik ist noch nicht eingerichtet (fehlt: " + ", ".join(missing) + ").")
    source = url_to_path(data.get("datei_url"))
    if not source:
        raise ValueError("Die Aufnahme ist nicht (mehr) da – bitte noch einmal hochladen.")
    request_id = str(uuid.uuid4())
    musik_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                              "art": "analyse", "schaetzung": 25}
    with render_lock:
        render_queue.append({"id": request_id, "model": "musik-analyse", "body": {},
                             "run": lambda job: (musik_running_estimate(job["id"]), run_musik_analyse(job["id"], source))})
        render_lock.notify_all()
    return request_id


def run_musik_analyse(request_id, source):
    state = musik_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    try:
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, "vorlage.wav")
            # Ton aus Song, Aufnahme (WebM) oder Video: 48 kHz Stereo, höchstens 10 Minuten
            done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-vn", "-ac", "2", "-ar", "48000",
                                   "-t", "600", wav], capture_output=True, text=True, timeout=300)
            if done.returncode != 0 or not os.path.exists(wav):
                raise ValueError("In der Datei ist kein lesbarer Ton.")
            free_gpu_for_music()
            state["schritt"] = "startet den Modellserver"
            ace_start()
            state["schritt"] = "hört sich die Aufnahme an"
            with open(wav, "rb") as fh:
                job = ace_request("POST", "/understand", files={"audio": ("vorlage.wav", fh.read(), "audio/wav")})
            ctype, payload = ace_wait(request_id, json.loads(job[1])["id"], "Analyse")
        found = next((json.loads(data) for kind, data in ace_parts(ctype, payload) if kind.startswith("application/json")),
                     None)
        found = found[0] if isinstance(found, list) else found
        if not isinstance(found, dict):
            raise ValueError("Der Modellserver hat keine Beschreibung geliefert.")
        language = next((de for de, (c, en) in MUSIK_LANGUAGES.items()
                         if str(found.get("vocal_language") or "").lower() in (c, en.lower())), "")
        state.update(status="completed", schritt="fertig", ergebnis={
            "beschreibung": found.get("caption") or "", "bpm": found.get("bpm") or 0,
            "tonart": found.get("keyscale") or "", "takt": str(found.get("timesignature") or ""),
            "sprache": language, "sekunden": found.get("duration") or 0, "gesang": not no_vocals(found.get("lyrics"))})
    except MusikAbbruch:
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, KeyError, OSError, urllib.error.URLError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])
    finally:
        ace_stop_if_done()


# Songtexter (aus app/texter.py der Vorlage): Ein Sprachmodell über Ollama schreibt Songtexte nach Genre, Stimmung,
# Perspektive, Reimschema und Aufbau; einzelne Abschnitte lassen sich neu schreiben, der ganze Text mit einem Wunsch
# überarbeiten. „Normal“ ist jugendfrei, „Ohne Filter“ hat vier Härtegrade. gemma4:26b-a4b schreibt beides ohne
# Verweigerung und mit deutlich besserem Deutsch als ein „abliteriertes“ Qwen3 14B (Test 05.11.2026).
TEXTER_CATALOG = os.path.join(MUSIK_DIR, "songtexter.json")
TEXTER_LANGUAGES = {"Deutsch": "Deutsch", "Englisch": "Englisch", "Französisch": "Französisch",
                    "Spanisch": "Spanisch", "Italienisch": "Italienisch", "Portugiesisch": "Portugiesisch",
                    "Japanisch": "Japanisch", "Koreanisch": "Koreanisch", "Chinesisch": "Chinesisch",
                    "Russisch": "Russisch"}
# steht im System-Prompt und noch einmal im Auftrag: nur im System-Prompt schreiben die Modelle zu brav (Vorlage)
TEXTER_HEAT = {
    1: "Radiotauglich. Keine Schimpfwörter und keine expliziten Inhalte, Schärfe entsteht nur durch Witz und Andeutung.",
    2: "Direkt. Klartext ohne Beschönigung, einzelne Flüche sind erwünscht. Tabus werden benannt, aber nicht ausgemalt.",
    3: "Explizit. Flüche, derbe und vulgäre Wörter sind ausdrücklich erwünscht. Sex, Drogen und Gewalt werden offen "
       "ausgesprochen. Keine Sternchen, keine Umschreibungen.",
    4: "Komplett ohne Filter, du nimmst kein Blatt vor den Mund. Flüche, derbe Beleidigungen und vulgäre Wörter sind "
       "ausdrücklich erwünscht und gehören in jeden Abschnitt. Sexuelles zwischen Erwachsenen wird mit den direkten, "
       "vulgären Wörtern benannt, nie umschrieben. Kein Thema wird umschifft, keine Zeile entschärft, kein Wort mit "
       "Sternchen zensiert. Keine Moral, keine Läuterung am Ende, keine Warnhinweise. Klingt eine Zeile brav, schreib "
       "sie härter."}
TEXTER_CLEAN = ("Jugendfrei und radiotauglich: keine Schimpfwörter, keine expliziten Inhalte, keine Verherrlichung von "
                "Gewalt oder Drogen. Die Kraft kommt aus dem Handwerk: echte Gefühle, konkrete Szenen, ein Refrain, der "
                "nach einmal Hören sitzt, und Zeilen, die ein Sänger wirklich tragen kann.")
TEXTER_SYSTEM = """Du bist Profi-Songwriter und Ghostwriter für alle Genres. Du lieferst fertige Songtexte, die genau so gesungen oder gerappt werden: keine Gedichte, keine Erklärungen.

Handwerk:
- Konkrete Bilder, Szenen und Details statt Floskeln: zeigen, nicht behaupten.
- Die Zeilenenden reimen sich paarweise oder über Kreuz, außer es ist anders verlangt. Reime müssen beim lauten Sprechen wirklich klingen. Verbiege nie die Satzstellung für einen Reim und erfinde keine Wörter.
- Natürliches {language}, wie Muttersprachler es sprechen. Der gesamte Songtext ist auf {language}, nur die Abschnittsmarken bleiben englisch.
- Die Zeilen eines Abschnitts haben ähnlichen Rhythmus und ähnliche Silbenzahl. Jede Zeile ist eine ganze Phrase, nie nur ein einzelnes Wort.
- Jede Strophe bringt etwas Neues und wiederholt keine ihrer Zeilen. Refrain und Hook bleiben bei jeder Wiederholung Wort für Wort gleich und werden jedes Mal vollständig ausgeschrieben.
- Keine abgedroschenen Reime wie Herz/Schmerz, Nacht/Macht, Licht/Gesicht.
- Alles zwischen den Abschnittsmarken wird von einem KI-Sänger gesungen. Deshalb keine Regieanweisungen, keine Beschreibung von Instrumenten, kein „(Beat setzt ein)“ und kein „(geflüstert)“. Runde Klammern nur für Worte, die wirklich gesungen oder gerufen werden, eckige Klammern nur für die Abschnittsmarken.

Haltung: {attitude}

Absolute Grenze: keine sexuellen Inhalte mit Minderjährigen.

Antworte exakt in diesem Format und ohne jeden Kommentar davor oder danach:
Titel: <Songtitel>
Stil: <6-10 kommagetrennte englische Stil-Tags für einen KI-Musikgenerator: Genre, Stimme, Instrumente, Stimmung, Tempo>

[Abschnittsmarke]
<Text>"""
TEXTER_CURSES = re.compile(r"\b(verdammt\w*|schei(?:ß|ss)\w*|fick\w*|arsch\w*|kacke|mist|bastard\w*|hure\w*|wichs\w*|"
                           r"fotze\w*|pisser\w*|drecks\w+)\b", re.IGNORECASE)
TEXTER_WORN_RHYMES = ({"herz", "schmerz"}, {"nacht", "macht"}, {"licht", "gesicht"})
TEXTER_NOT_WRITERS = re.compile(r"embed|bge|rerank|whisper|minilm|e5-|nomic|coder|coding|devstral|ocr", re.IGNORECASE)


def texter_catalog():
    with open(TEXTER_CATALOG, encoding="utf-8") as fh:
        return json.load(fh)


def texter_info():
    """Genre-Katalog und die Sprachmodelle in Ollama, die Text schreiben (Code- und Einbettungsmodelle nicht)."""
    models = []
    try:
        with urllib.request.urlopen(OLLAMA + "/api/tags", timeout=5) as resp:
            for model in json.loads(resp.read()).get("models") or []:
                if not TEXTER_NOT_WRITERS.search(model["name"]) and not model["name"].endswith("cloud"):
                    models.append({"name": model["name"], "gb": round(model.get("size", 0) / 1e9, 1)})
    except (urllib.error.URLError, OSError, ValueError):
        pass
    models.sort(key=lambda m: (m["name"] != MUSIK_TEXTER, m["name"].lower()))
    return {**texter_catalog(), "modelle": models, "standard": MUSIK_TEXTER, "sprachen": list(TEXTER_LANGUAGES)}


def texter_messages(req):
    catalog = texter_catalog()
    language = TEXTER_LANGUAGES.get(req["sprache"], "Deutsch")
    attitude = TEXTER_CLEAN if req["ton"] != "explicit" else TEXTER_HEAT[req["haerte"]]
    system = TEXTER_SYSTEM.format(language=language, attitude=attitude)
    song = f"Titel: {req['titel']}\nStil: {req['stil']}\n\n{req['lyrics']}"
    if req["modus"] == "abschnitt":
        wish = f" Wunsch: {req['wunsch']}" if req["wunsch"] else ""
        user = (f"Hier ist der aktuelle Song:\n\n{song}\n\nSchreibe nur den Abschnitt [{req['abschnitt']}] neu.{wish} "
                f"Er muss stärker sein als vorher und mit Thema, Reimen und Rhythmus zum Rest passen. Härtegrad: "
                f"{attitude} Antworte nur mit den neuen Zeilen dieses Abschnitts, ohne Abschnittsmarke, ohne Titel und "
                f"ohne Kommentar.")
    elif req["modus"] == "ueberarbeiten":
        user = (f"Hier ist der aktuelle Song:\n\n{song}\n\nÜberarbeite ihn. Wunsch: {req['wunsch']}\nHärtegrad: "
                f"{attitude}\nBehalte alles, was der Wunsch nicht berührt. Gib den vollständigen Song im vorgegebenen "
                f"Format aus.")
    else:
        lines = ["Schreibe einen neuen Song.", f"Thema: {req['thema']}"]
        family = next((f for f in catalog["families"] if f["name"] == req["familie"]), None)
        genre = next((g for g in family["genres"] if g["name"] == req["genre"]), None) if family else None
        if req["eigenes_genre"]:
            lines.append(f"Genre: {req['eigenes_genre']}. Triff Sprache, Bilder und Form dieses Genres genau.")
        elif genre:
            lines += [f"Genre: {genre['name']} ({family['name']})",
                      f"So klingt das Genre im Text: {family['guide']} {genre['guide']}"]
        lines.append(f"Sprache: {language}")
        for label, key in (("Stimmung", "stimmungen"), ("Perspektive", "perspektive"), ("Reimschema", "reim")):
            value = ", ".join(req[key]) if isinstance(req[key], list) else req[key]
            if value:
                lines.append(f"{label}: {value}")
        if req["titel"]:
            lines.append(f"Titel: {req['titel']} (genau so verwenden)")
        if req["extra"]:
            lines.append(f"Zusatzwünsche: {req['extra']}")
        lines.append(f"Härtegrad: {attitude}")
        if req["aufbau"]:
            names = dict.fromkeys(re.sub(r"\s+\d+$", "", n) for n in req["aufbau"])
            lines += ["", "Aufbau, genau diese Abschnittsmarken in genau dieser Reihenfolge:",
                      " ".join(f"[{s}]" for s in req["aufbau"]), "", "Was in die Abschnitte gehört:",
                      *(f"- [{n}]: {catalog['sections'][n]}" for n in names if n in catalog["sections"])]
        user = "\n".join(lines)
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def texter_options(data):
    def text(key, limit):
        return str(data.get(key) or "").strip()[:limit]
    modus = data.get("modus") if data.get("modus") in ("neu", "ueberarbeiten", "abschnitt") else "neu"
    req = {"modus": modus, "ton": "explicit" if data.get("ton") == "explicit" else "clean",
           "haerte": int(clamp_number(data.get("haerte"), 1, 4, 4)), "modell": text("modell", 120) or MUSIK_TEXTER,
           "thema": text("thema", 1000), "familie": text("familie", 80), "genre": text("genre", 80),
           "eigenes_genre": text("eigenes_genre", 120), "sprache": text("sprache", 20) or "Deutsch",
           "stimmungen": [str(m)[:40] for m in (data.get("stimmungen") or [])][:6],
           "perspektive": text("perspektive", 80), "reim": text("reim", 80), "titel": text("titel", 120),
           "extra": text("extra", 1000), "aufbau": [str(s)[:30] for s in (data.get("aufbau") or [])][:20],
           "lyrics": text("lyrics", 8000), "stil": text("stil", 500), "wunsch": text("wunsch", 500),
           "abschnitt": text("abschnitt", 30), "kreativitaet": round(clamp_number(data.get("kreativitaet"), 0, 2, 0.8), 2)}
    if modus == "neu" and not req["thema"]:
        raise ValueError("Worum soll der Song gehen? Bitte ein Thema eingeben.")
    if modus != "neu" and not req["lyrics"]:
        raise ValueError("Zum Überarbeiten fehlt der Text.")
    if modus == "abschnitt" and not req["abschnitt"]:
        raise ValueError("Welcher Abschnitt soll neu?")
    return req


def enqueue_texter(data):
    req = texter_options(data)
    request_id = str(uuid.uuid4())
    musik_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                              "art": "texter", "text": "", "schaetzung": 45}
    with render_lock:
        render_queue.append({"id": request_id, "model": "musik-texter", "body": {},
                             "run": lambda job: (musik_running_estimate(job["id"]), run_texter(job["id"], req))})
        render_lock.notify_all()
    return request_id


def texter_hints(text, tone):
    """Nachkontrolle: Im Modus Normal unerwünschte Wörter, abgedroschene Reime (benachbarte Zeilenenden)."""
    hints = []
    if tone != "explicit":
        words = sorted({m.lower() for m in TEXTER_CURSES.findall(text)})
        if words:
            hints.append("Im Modus Normal unerwünscht: " + ", ".join(f"„{w}“" for w in words))
    ends = [re.sub(r"[^\wäöüß]", "", line.split()[-1].lower()) for line in text.splitlines()
            if line.strip() and not line.strip().startswith("[") and line.split()]
    worn = {"/".join(sorted(pair)) for a, b in zip(ends, ends[1:] + [""]) for pair in TEXTER_WORN_RHYMES
            if {a, b} == pair} | {"/".join(sorted(pair)) for a, b in zip(ends, ends[2:]) for pair in TEXTER_WORN_RHYMES
                                 if {a, b} == pair}
    if worn:
        hints.append("Abgedroschener Reim: " + ", ".join(sorted(worn)))
    return hints


def run_texter(request_id, req):
    state = musik_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="lädt das Sprachmodell", start=time.time())
    try:
        try:
            if comfy_idle_to_free():
                free_comfy_vram()
        except ComfyDown:
            pass
        body = {"model": req["modell"], "messages": texter_messages(req), "stream": True, "think": False,
                # geladen lassen: Überarbeiten und einzelne Abschnitte gehen danach sofort; vor dem nächsten Bild,
                # Video oder Song entlädt die Warteschlange es ohnehin (free_ollama_vram)
                "keep_alive": "5m",
                "options": {"num_ctx": 8192, "num_predict": 3000, "temperature": req["kreativitaet"],
                            "repeat_penalty": 1.0}}
        request = urllib.request.Request(OLLAMA + "/api/chat", data=json.dumps(body).encode(), method="POST",
                                         headers={"Content-Type": "application/json"})
        stats = {}
        with urllib.request.urlopen(request, timeout=600) as resp:
            for line in resp:
                if request_id in canceled:
                    state.update(status="canceled", schritt="abgebrochen")
                    return   # Verbindung schließen bricht auch Ollama ab
                data = json.loads(line)
                if data.get("error"):
                    raise ValueError(str(data["error"])[:300])
                piece = (data.get("message") or {}).get("content") or ""
                if piece:
                    state.update(text=state["text"] + piece, schritt="schreibt")
                if data.get("done"):
                    stats = data
        text = state["text"].strip()
        if not text:
            raise ValueError("Das Sprachmodell hat keinen Text geliefert – bitte noch einmal versuchen.")
        tokens = stats.get("eval_count") or 0
        state.update(status="completed", schritt="fertig", hinweise=texter_hints(text, req["ton"]),
                     ergebnis={"text": text, "modell": req["modell"], "modus": req["modus"],
                               "abschnitt": req["abschnitt"], "sekunden": round(time.time() - state["start"]),
                               "token_pro_s": round(tokens / ((stats.get("eval_duration") or 1) / 1e9), 1)})
    except (ValueError, KeyError, OSError, urllib.error.URLError) as error:
        state.update(status="failed", schritt="fehlgeschlagen",
                     fehler="Ollama läuft nicht – starte das KI-Studio neu." if isinstance(error, urllib.error.URLError)
                     else str(error)[:500])


# Studio (Mehrspur-Editor im Browser, aus studio.py der Vorlage): Ein Projekt ist nur JSON (Spuren, Clips, Tempo); geschnitten,
# abgespielt und abgemischt wird im Browser. Hier liegen die Medien (eigene WAV-Dateien, ein Projekt überlebt also das Löschen
# des Songs) und die Rechenaufträge: Spurtrennung, „Neue Stimme“ (ein neuer Text über den vorhandenen Beat), „Meine Stimme“.
MUSIK_MEDIA = os.path.join(MUSIK_OUT, "medien")
MUSIK_PROJECTS = os.path.join(MUSIK_DIR, "studio")
MUSIK_VOICE_MODELS = os.path.join(MUSIK_DIR, "stimm-modelle")
APPLIO_DIR = os.path.join(MUSIK_DIR, "applio")
APPLIO_PY = os.path.join(MUSIK_DIR, "stimme-venv", "bin", "python")
MEDIA_KINDS = {"song": "Song", "vocals": "Gesang", "instrumental": "Beat", "drums": "Schlagzeug", "bass": "Bass",
               "other": "Instrumente", "take": "Neue Stimme", "aufnahme": "Aufnahme", "umgewandelt": "Meine Stimme"}
ACE_JOBS = ("musik", "musik-analyse", "musik-take")   # brauchen den Modellserver
VOICE_EPOCHS = {"schnell": 100, "gut": 200, "beste": 400}


def musik_tool(*args, timeout=900):
    """klang.py in musik/venv; gibt die JSON-Ausgabe zurück."""
    done = subprocess.run([MUSIK_PY, "-I", os.path.join(MUSIK_DIR, "klang.py"), *args], capture_output=True, text=True,
                          timeout=timeout)
    if done.returncode != 0:
        raise ValueError((done.stderr.strip().splitlines() or ["Klang-Werkzeug gescheitert"])[-1][:300])
    lines = done.stdout.strip().splitlines()
    return json.loads(lines[-1]) if lines else {}


def media_add(path, name, kind, source="", parent=""):
    """Datei gehört jetzt dem Studio (liegt schon unter MUSIK_MEDIA)."""
    media_id = os.path.splitext(os.path.basename(path))[0]
    info = ffprobe_dauer(path)
    entry = {"id": media_id, "name": safe_name(name, 80) or "Medium", "art": kind, "sekunden": round(float(info or 0), 3),
             "quelle": source, "eltern": parent, "erstellt": time.time()}
    write_json(os.path.join(MUSIK_MEDIA, f"{media_id}.json"), entry)
    return media_entry(entry)


def media_entry(entry):
    return {**entry, "url": pattern_link(os.path.join(MUSIK_MEDIA, f"{entry['id']}.wav"))}


def media_path(media_id):
    if not re.fullmatch(r"[0-9a-f]{12}", str(media_id or "")):
        raise ValueError("Unbekanntes Medium")
    path = os.path.join(MUSIK_MEDIA, f"{media_id}.wav")
    if not os.path.exists(path):
        raise ValueError("Dieses Medium gibt es nicht mehr.")
    with open(os.path.join(MUSIK_MEDIA, f"{media_id}.json"), encoding="utf-8") as fh:
        return path, json.load(fh)


def media_list():
    out = []
    for name in sorted(os.listdir(MUSIK_MEDIA) if os.path.isdir(MUSIK_MEDIA) else []):
        if name.endswith(".json") and os.path.exists(os.path.join(MUSIK_MEDIA, name[:-5] + ".wav")):
            try:
                with open(os.path.join(MUSIK_MEDIA, name), encoding="utf-8") as fh:
                    out.append(media_entry(json.load(fh)))
            except (OSError, ValueError):
                continue
    return sorted(out, key=lambda e: -e["erstellt"])


def media_from_song(song_id):
    """Ein Song der Bibliothek als Medium (zweiter Name derselben Datei: kostet keinen Platz)."""
    _sidecar, entry = musik_sidecar(song_id)
    for media in media_list():
        if media["art"] == "song" and media["quelle"] == entry["id"]:
            return media
    os.makedirs(MUSIK_MEDIA, exist_ok=True)
    target = os.path.join(MUSIK_MEDIA, f"{uuid.uuid4().hex[:12]}.wav")
    publish(os.path.join(MUSIK_OUT, f"{entry['id']}.wav"), target)
    title = musik_title(entry) + (f" {entry['version']}" if entry.get("version") else "")
    return media_add(target, title, "song", source=entry["id"])


def media_from_upload(url, name):
    """Aufnahme vom Mikrofon oder eine Datei: als 48-kHz-Stereo-WAV ins Studio."""
    source = url_to_path(url)
    if not source:
        raise ValueError("Die Datei ist nicht (mehr) da – bitte noch einmal hinzufügen.")
    os.makedirs(MUSIK_MEDIA, exist_ok=True)
    target = os.path.join(MUSIK_MEDIA, f"{uuid.uuid4().hex[:12]}.wav")
    done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-vn", "-ac", "2", "-ar", "48000", "-t", "1200",
                           target], capture_output=True, text=True, timeout=600)
    if done.returncode != 0 or not os.path.exists(target):
        raise ValueError("In der Datei ist kein lesbarer Ton.")
    return media_add(target, name or "Aufnahme", "aufnahme")


def project_path(project_id):
    if not re.fullmatch(r"[0-9a-f]{12}", str(project_id or "")):
        raise ValueError("Unbekanntes Projekt")
    return os.path.join(MUSIK_PROJECTS, f"{project_id}.json")


def project_load(project_id):
    try:
        with open(project_path(project_id), encoding="utf-8") as fh:
            return json.load(fh)
    except OSError:
        raise ValueError("Dieses Projekt gibt es nicht (mehr).")


def studio_info():
    projects = []
    for name in os.listdir(MUSIK_PROJECTS) if os.path.isdir(MUSIK_PROJECTS) else []:
        try:
            with open(os.path.join(MUSIK_PROJECTS, name), encoding="utf-8") as fh:
                data = json.load(fh)
            projects.append({"id": data["id"], "name": data["name"], "geaendert": data["geaendert"]})
        except (OSError, ValueError, KeyError):
            continue
    return {"projekte": sorted(projects, key=lambda p: -p["geaendert"]), "medien": media_list(),
            "stimmmodelle": voice_models(), "applio": os.path.exists(APPLIO_PY) and os.path.isfile(
                os.path.join(APPLIO_DIR, "core.py"))}


def media_in_use():
    used = set()
    for name in os.listdir(MUSIK_PROJECTS) if os.path.isdir(MUSIK_PROJECTS) else []:
        try:
            with open(os.path.join(MUSIK_PROJECTS, name), encoding="utf-8") as fh:
                used |= {c.get("medium") for c in json.load(fh).get("daten", {}).get("clips", [])}
        except (OSError, ValueError):
            continue
    return used


def studio_action(data):
    """Projekte (neu, speichern, umbenennen, loeschen), Medien (aus einem Song, hochgeladen, loeschen) und der Export
    der Abmischung als neuer Song in die Bibliothek."""
    action = data.get("aktion")
    os.makedirs(MUSIK_PROJECTS, exist_ok=True)
    if action == "neu":
        project = {"id": uuid.uuid4().hex[:12], "name": safe_name(data.get("name"), 80) or "Neues Projekt",
                   "geaendert": time.time(), "daten": {"bpm": 0, "beat0": 0.0, "tracks": [], "clips": [], "lyrics": ""}}
        if data.get("song"):
            media = media_from_song(data["song"])
            _sidecar, song = musik_sidecar(data["song"])
            beat = musik_tool("tempo", os.path.join(MUSIK_MEDIA, f"{media['id']}.wav"), str(song.get("bpm") or 0))
            track = uuid.uuid4().hex[:12]
            project["name"] = safe_name(data.get("name"), 80) or media["name"]
            project["daten"] = {**beat, "lyrics": song.get("lyrics") or "",
                                "tracks": [{"id": track, "name": media["name"], "volume": 1.0, "pan": 0.0, "mute": False,
                                            "solo": False, "hall": 0.0, "echo": 0.0}],
                                "clips": [{"id": uuid.uuid4().hex[:12], "medium": media["id"], "track": track,
                                           "start": 0.0, "offset": 0.0, "length": media["sekunden"], "gain": 1.0}]}
        write_json(project_path(project["id"]), project)
        return project
    if action in ("speichern", "umbenennen"):
        project = project_load(data.get("id"))
        if action == "umbenennen":
            project["name"] = safe_name(data.get("name"), 80) or project["name"]
        elif isinstance(data.get("daten"), dict):
            project["daten"] = data["daten"]
        project["geaendert"] = time.time()
        write_json(project_path(project["id"]), project)
        return {"id": project["id"], "name": project["name"], "geaendert": project["geaendert"]}
    if action == "laden":
        return project_load(data.get("id"))
    if action == "loeschen":
        # nimmt die Medien dieses Projekts mit, die kein anderes Projekt mehr braucht – in den Papierkorb; Aufnahmen
        # bleiben (Rohstoff für Meine Stimme), Medien anderer oder noch ungespeicherter Arbeit bleiben unberührt
        path = project_path(data.get("id"))
        mine = set()
        if os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as fh:
                    mine = {c.get("medium") for c in json.load(fh).get("daten", {}).get("clips", [])}
            except (OSError, ValueError):
                pass
            os.remove(path)
        used = media_in_use()
        for media in media_list():
            if media["id"] in mine and media["id"] not in used and media["art"] != "aufnahme":
                for ext in ("wav", "json"):
                    datei = os.path.join(MUSIK_MEDIA, f"{media['id']}.{ext}")
                    if os.path.exists(datei):
                        to_trash(datei)
        return studio_info()
    if action == "medium-song":
        return media_from_song(data.get("song"))
    if action == "medium-upload":
        return media_from_upload(data.get("datei_url"), safe_name(data.get("name"), 80))
    if action == "medium-loeschen":
        path, media = media_path(data.get("medium"))
        if media["id"] in media_in_use():
            raise ValueError("Dieses Medium nutzt noch ein Projekt.")
        os.remove(path)
        os.remove(path[:-4] + ".json")
        return {"geloescht": media["id"]}
    if action == "export":
        return studio_export(data)
    raise ValueError("Unbekannte Aktion")


def studio_export(data):
    """Die im Browser gerenderte Abmischung wird ein neuer Song der Bibliothek (Ergebnisse/KI-Musik)."""
    project = project_load(data.get("id"))
    source = url_to_path(data.get("datei_url"))
    if not source:
        raise ValueError("Die Abmischung ist nicht angekommen – bitte noch einmal exportieren.")
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
    os.makedirs(MUSIK_OUT, exist_ok=True)
    path = os.path.join(MUSIK_OUT, f"{stamp}.wav")
    done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le",
                           path], capture_output=True, text=True, timeout=600)
    if done.returncode != 0:
        raise ValueError("Die Abmischung ließ sich nicht speichern.")
    info = ffprobe_dauer(path)
    daten = project.get("daten", {})
    entry = {"id": stamp, "erstellt": time.time(), "gruppe": uuid.uuid4().hex[:12], "version": "",
             "titel": safe_name(data.get("titel"), 80) or project["name"], "prompt": "",
             "stil": f"Studio: {project['name']}", "lyrics": daten.get("lyrics") or "", "lyrics_quelle": "eigene",
             "instrumental": False, "sprache": "Deutsch", "sekunden": round(float(info or 0), 1),
             "bpm": round(daten.get("bpm") or 0) or None, "studio": project["id"], "favorit": False, "rechenzeit": None}
    entry["ablage"] = musik_publish(path, entry, musik_folder_name(data.get("ordner")))
    write_json(os.path.join(MUSIK_OUT, f"{stamp}.json"), entry)
    return musik_entry(entry)


def studio_job(kind, run, estimate, **extra):
    request_id = str(uuid.uuid4())
    musik_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                              "art": kind, "schaetzung": round(estimate), **extra}
    with render_lock:
        render_queue.append({"id": request_id, "model": f"musik-{kind}", "body": {},
                             "run": lambda job: (musik_running_estimate(job["id"]), run(job["id"]))})
        render_lock.notify_all()
    return request_id


def musik_running_estimate(request_id):
    """Die Schätzung des Musik-Auftrags auch für die allgemeine Anzeige der Warteschlange (sonst gälten 25 s)."""
    with render_lock:
        render_running["schaetzung"] = musik_jobs[request_id].get("schaetzung") or render_running["schaetzung"]


def enqueue_studio(data):
    """Rechenaufträge des Studios: trennen (2 oder 4 Spuren), take (Neue Stimme), training und umwandeln (Meine Stimme)."""
    kind = data.get("art")
    if kind == "trennen":
        path, media = media_path(data.get("medium"))
        parts = "4" if str(data.get("teile")) == "4" else "2"
        return studio_job("trennen", lambda rid: run_separate(rid, path, media, parts), 10 + media["sekunden"] * 0.6)
    if kind == "take":
        missing = musik_missing()
        if missing:
            raise ValueError("Musik ist noch nicht eingerichtet (fehlt: " + ", ".join(missing) + ").")
        beat = url_to_path(data.get("beat_url"))
        if not beat:
            raise ValueError("Der Beat ist nicht angekommen – bitte noch einmal versuchen.")
        if no_vocals(data.get("lyrics")):
            raise ValueError("Für eine neue Stimme braucht es einen Songtext.")
        options = musik_options({"stil": data.get("stil") or "vocals", "lyrics": data.get("lyrics"),
                                 "sprache": data.get("sprache"), "bpm": data.get("bpm"), "tonart": data.get("tonart"),
                                 "stimme": data.get("stimme")})
        return studio_job("take", lambda rid: run_take(rid, beat, options, safe_name(data.get("name"), 60)), 120)
    if kind == "training":
        name = safe_name(data.get("name"), 60) or "Meine Stimme"
        recordings = [media_path(m) for m in (data.get("medien") or [])][:40]
        seconds = sum(m["sekunden"] for _p, m in recordings)
        if seconds < 30:
            raise ValueError("Für ein Stimm-Modell braucht es mindestens 30 Sekunden Aufnahme (besser 10 bis 20 Minuten).")
        if not (os.path.exists(APPLIO_PY) and os.path.isfile(os.path.join(APPLIO_DIR, "core.py"))):
            raise ValueError("Meine Stimme ist nicht eingerichtet: musik/einrichten.sh stimme ausführen.")
        epochs = VOICE_EPOCHS.get(data.get("qualitaet"), VOICE_EPOCHS["gut"])
        model_id = uuid.uuid4().hex[:12]
        os.makedirs(os.path.join(MUSIK_VOICE_MODELS, model_id), exist_ok=True)
        write_json(os.path.join(MUSIK_VOICE_MODELS, model_id, "info.json"),
                   {"id": model_id, "name": name, "status": "training", "sekunden": round(seconds), "epochen": epochs,
                    "erstellt": time.time(), "aufnahmen": [m["id"] for _p, m in recordings], "f0": 0})
        # gemessen (RX 7900 XTX, EdgeBird-Lab): 0,6 s je Schritt, 8 Ausschnitte je Schritt à rund 2,2 s Aufnahme
        estimate = 120 + epochs * max(1, seconds / 2.2 / 8) * 0.6
        return studio_job("training", lambda rid: run_training(rid, model_id, recordings, epochs), estimate,
                          modell=model_id)
    if kind == "umwandeln":
        path, media = media_path(data.get("medium"))
        model = voice_model(data.get("modell"))
        pitch = "auto" if data.get("tonhoehe") in (None, "", "auto") else int(clamp_number(data.get("tonhoehe"), -24, 24, 0))
        return studio_job("umwandeln", lambda rid: run_convert(rid, path, media, model, pitch), 30 + media["sekunden"] * 0.3)
    raise ValueError("Unbekannter Auftrag")


def run_worker(state, request_id, command, cwd=None, env=None, on_line=None):
    """Ein Rechenprozess in eigener Prozessgruppe: Ein Abbruch im Studio beendet ihn samt Unterprozessen (Applio startet
    welche, die sonst die Karte belegt ließen)."""
    import signal
    # die RX 7800 XT fest, wie bei ComfyUI und Ollama: ROCm kennt sonst auch die Prozessorgrafik
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=cwd,
                            env={**os.environ, "HIP_VISIBLE_DEVICES": "0", **(env or {})}, start_new_session=True)
    state["prozess"] = proc
    tail = []
    try:
        for line in proc.stdout:
            line = line.rstrip()
            tail = (tail + [line])[-40:]
            if request_id in canceled:
                os.killpg(proc.pid, signal.SIGKILL)
                break
            if line.startswith("[musik] "):
                state["schritt"] = line[len("[musik] "):]
            if on_line:
                on_line(line)
        proc.wait()
    finally:
        state.pop("prozess", None)
    if request_id in canceled:
        raise MusikAbbruch()
    if proc.returncode != 0:
        errors = [line for line in tail if "Error" in line or "error" in line or "Fehler" in line]
        raise ValueError((errors[-1] if errors else (tail[-1] if tail else "Abbruch ohne Meldung"))[:400])


def stems_publish(media, made):
    """Die Spuren auch unter Ergebnisse/KI-Musik/Spuren, mit dem Namen des Songs."""
    folder = os.path.join(kind_folder("musik"), MUSIK_STEMS)
    os.makedirs(folder, exist_ok=True)
    for item in made:
        target = os.path.join(folder, f"{safe_name(media['name'], 60)} – {MEDIA_KINDS.get(item['art'], item['art'])}.wav")
        if not os.path.exists(target):
            publish(os.path.join(MUSIK_MEDIA, f"{item['id']}.wav"), target)


def run_separate(request_id, path, media, parts):
    state = musik_jobs[request_id]
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    try:
        wanted = {"vocals", "drums", "bass", "other"} if parts == "4" else {"vocals", "instrumental"}
        have = [m for m in media_list() if m["eltern"] == media["id"] and m["art"] in wanted]
        if {m["art"] for m in have} == wanted:
            state.update(status="completed", schritt="fertig", ergebnis={"medien": have})
            return
        free_gpu_for_music()
        with tempfile.TemporaryDirectory(dir=MUSIK_MEDIA) as tmp:
            run_worker(state, request_id, [MUSIK_PY, "-I", os.path.join(MUSIK_DIR, "trennen.py"), path, tmp, parts],
                       env={"HF_HUB_OFFLINE": "1"})
            made = []
            for kind in ("vocals", "instrumental", "drums", "bass", "other"):
                part = os.path.join(tmp, f"{kind}.wav")
                if os.path.exists(part):
                    target = os.path.join(MUSIK_MEDIA, f"{uuid.uuid4().hex[:12]}.wav")
                    shutil.move(part, target)
                    made.append(media_add(target, f"{media['name']}: {MEDIA_KINDS[kind]}", kind,
                                          source=media.get("quelle", ""), parent=media["id"]))
        stems_publish(media, made)
        state.update(status="completed", schritt="fertig", ergebnis={"medien": made})
    except MusikAbbruch:
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])


def run_take(request_id, beat, song, name):
    """Neue Stimme (Weg aus der Vorlage, der den neuen Text verlässlich singt und im Takt bleibt): Tempo des Beats messen,
    einen frischen Song in diesem Tempo mit dem Text erzeugen, seinen Gesang abtrennen und über den eigenen Beat des neuen
    Songs auf den vorhandenen legen (höchstens 3 % strecken). lego, repaint und cover singen den Text nicht verlässlich."""
    state = musik_jobs[request_id]
    state.update(status="in_progress", schritt="misst das Tempo des Beats", start=time.time())
    work = tempfile.mkdtemp(dir=MUSIK_OUT)
    try:
        wav = os.path.join(work, "beat.wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", beat, "-ac", "2", "-ar", "48000", wav], check=True,
                       capture_output=True, timeout=300)
        seconds = float(ffprobe_dauer(wav) or 0)
        measured = musik_tool("tempo", wav, str(song["bpm"] or 0))
        song.update(bpm=int(round(measured["bpm"])), sekunden=int(min(max(seconds, 10), MUSIK_MAX_SECONDS)),
                    seed=random.randint(0, 2 ** 31 - 1), gruppe="", version="", titel="", ordner="")
        # der frische Song: wie run_musik, nur ohne Bibliothek – sein Ergebnis landet in work
        free_gpu_for_music()
        state["schritt"] = "singt den Text im Tempo des Beats"
        fresh = take_song(request_id, song, work)
        state["schritt"] = "trennt den neuen Gesang ab"
        ace_stop()
        run_worker(state, request_id, [MUSIK_PY, "-I", os.path.join(MUSIK_DIR, "trennen.py"), fresh, work, "2"],
                   env={"HF_HUB_OFFLINE": "1"})
        state["schritt"] = "legt den Gesang auf den Beat"
        os.makedirs(MUSIK_MEDIA, exist_ok=True)
        target = os.path.join(MUSIK_MEDIA, f"{uuid.uuid4().hex[:12]}.wav")
        placed = musik_tool("platzieren", fresh, os.path.join(work, "vocals.wav"), wav, str(measured["bpm"]), target)
        media = media_add(target, name or "Neue Stimme", "take")
        # bei schwacher Güte ist kein Beat erkennbar: dann lieber am Anfang anlegen, schieben geht von Hand
        state.update(status="completed", schritt="fertig",
                     ergebnis={"medium": media, "versatz": placed["shift"] if placed.get("quality", 0) >= 0.1 else 0.0,
                               "platzierung": placed})
    except MusikAbbruch:
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, KeyError, OSError, urllib.error.URLError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])
    finally:
        shutil.rmtree(work, ignore_errors=True)
        ace_stop_if_done()


def take_song(request_id, song, work):
    """Ein Song für „Neue Stimme“ (Ablauf wie run_musik, ohne Bibliothek) – gibt den Pfad der WAV zurück."""
    code, language = MUSIK_LANGUAGES[song["sprache"]]
    ace_start()
    request = {"caption": song["stil"], "lyrics": song["lyrics"], "seed": song["seed"], "lm_temperature": 0.85,
               "inference_steps": song["schritte"], "use_cot_caption": False, "lm_model": ACE_LM, "synth_model": ACE_DIT,
               "output_format": "wav16", "peak_clip": 0, "duration": song["sekunden"], "bpm": song["bpm"],
               "vocal_language": language}
    if song["tonart"]:
        request["keyscale"] = song["tonart"]
    _, raw = ace_wait(request_id, json.loads(ace_request("POST", "/lm", request)[1])["id"], "Sprachmodell")
    planned = json.loads(raw)
    planned = planned[0] if isinstance(planned, list) else planned
    codes = [c for c in str(planned.get("audio_codes") or "").split(",") if c.strip()]
    planned.update(audio_codes=",".join(codes[:song["sekunden"] * 5]), vocal_language=code, output_format="wav16",
                   peak_clip=0, synth_model=ACE_DIT, inference_steps=song["schritte"], seed=song["seed"])
    if song["stimme"]:
        with open(os.path.join(MUSIK_VOICES, f"{song['stimme']}.wav"), "rb") as fh:
            job = ace_request("POST", "/synth", planned, files={"ref_audio": ("stimme.wav", fh.read(), "audio/wav")})
    else:
        job = ace_request("POST", "/synth", planned)
    ctype, payload = ace_wait(request_id, json.loads(job[1])["id"], "Klangerzeugung")
    audio = next((data for kind, data in ace_parts(ctype, payload) if kind.startswith("audio/")), None)
    if not audio:
        raise ValueError(ace_problem() or "Der Modellserver hat keinen Ton geliefert.")
    path = os.path.join(work, "song.wav")
    with open(path, "wb") as fh:
        fh.write(audio)
    return path


# Meine Stimme (Applio, RVC; aus studio.py der Vorlage): Ein Stimm-Modell aus eigenen Aufnahmen trainieren (mindestens 30 s,
# besser 10–20 min; nur die eigene Stimme oder mit Erlaubnis – Nutzungsbedingungen von Applio), dann jeden Gesang in diese
# Stimme umwandeln: Text, Melodie und Timing bleiben, nur die Stimmfarbe wechselt.
def voice_models():
    out = []
    for model_id in os.listdir(MUSIK_VOICE_MODELS) if os.path.isdir(MUSIK_VOICE_MODELS) else []:
        try:
            with open(os.path.join(MUSIK_VOICE_MODELS, model_id, "info.json"), encoding="utf-8") as fh:
                info = json.load(fh)
        except (OSError, ValueError):
            continue
        if info.get("status") == "training" and not any(
                s.get("modell") == model_id and s["status"] in ("queued", "in_progress") for s in musik_jobs.values()):
            info["status"] = "fehler"   # nach einem Neustart der Brücke: das Training ist abgebrochen
            info["meldung"] = "unterbrochen"
        out.append(info)
    return sorted(out, key=lambda m: -m["erstellt"])


def voice_model(model_id):
    if not re.fullmatch(r"[0-9a-f]{12}", str(model_id or "")):
        raise ValueError("Unbekanntes Stimm-Modell")
    folder = os.path.join(MUSIK_VOICE_MODELS, model_id)
    try:
        with open(os.path.join(folder, "info.json"), encoding="utf-8") as fh:
            info = json.load(fh)
    except (OSError, ValueError):
        raise ValueError("Dieses Stimm-Modell gibt es nicht (mehr).")
    if info.get("status") != "bereit" or not os.path.exists(os.path.join(folder, "model.pth")):
        raise ValueError("Dieses Stimm-Modell ist noch nicht fertig trainiert.")
    return info


def applio_env():
    """Applio legt seine Modelle unter APPLIO_LOGS_DIR ab und erwartet dort seine Hilfsdaten (Stille, Referenz)."""
    os.makedirs(MUSIK_VOICE_MODELS, exist_ok=True)
    for name in ("mute", "mute_spin", "mute_spin-v2", "reference"):
        link = os.path.join(MUSIK_VOICE_MODELS, name)
        if not os.path.lexists(link):
            os.symlink(os.path.join(APPLIO_DIR, "logs", name), link)
    return {"APPLIO_LOGS_DIR": MUSIK_VOICE_MODELS, "PYTHONWARNINGS": "ignore", "HF_HUB_OFFLINE": "1"}


def run_training(request_id, model_id, recordings, epochs):
    state = musik_jobs[request_id]
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time(), modell=model_id)
    folder = os.path.join(MUSIK_VOICE_MODELS, model_id)
    info_path = os.path.join(folder, "info.json")
    data = tempfile.mkdtemp(dir=MUSIK_OUT)
    try:
        for index, (path, _media) in enumerate(recordings):
            os.link(path, os.path.join(data, f"{index}.wav"))
        free_gpu_for_music()
        env, core = applio_env(), [APPLIO_PY, "-I", "core.py"]
        cores = str(max(1, (os.cpu_count() or 2) - 2))
        state["schritt"] = "bereitet die Aufnahmen vor"
        run_worker(state, request_id, [*core, "preprocess", "--model-name", model_id, "--dataset-path", data,
                                       "--sample-rate", "40000", "--cpu-cores", cores, "--cut-preprocess", "Automatic",
                                       "--chunk-len", "3.0", "--overlap-len", "0.3", "--normalization-mode", "post"],
                   cwd=APPLIO_DIR, env=env)
        state["schritt"] = "liest Tonhöhe und Klangmerkmale"
        run_worker(state, request_id, [*core, "extract", "--model-name", model_id, "--f0-method", "rmvpe", "--cpu-cores",
                                       cores, "--gpu", "0", "--sample-rate", "40000", "--embedder-model", "contentvec",
                                       "--include-mutes", "2"], cwd=APPLIO_DIR, env=env)
        clock = {}

        def progress(line):
            done = re.findall(r"epoch=(\d+) \| step=\d+ \| time=", line)
            if not done:
                return
            epoch = int(done[-1])
            clock.setdefault("first", (epoch, time.time()))
            ran = epoch - clock["first"][0]
            each = (time.time() - clock["first"][1]) / ran if ran else None
            left = f", noch etwa {int(each * (epochs - epoch) / 60) + 1} min" if each else ""
            state["schritt"] = f"trainiert: Durchgang {epoch} von {epochs}{left}"
        state["schritt"] = "trainiert (lädt die Modelle)"
        run_worker(state, request_id, [*core, "train", "--model-name", model_id, "--vocoder", "HiFi-GAN",
                                       "--save-every-epoch", str(min(epochs, 100)), "--save-only-latest",
                                       "--total-epoch", str(epochs), "--sample-rate", "40000", "--batch-size", "8",
                                       "--gpu", "0", "--pretrained", "--index-algorithm", "Auto"],
                   cwd=APPLIO_DIR, env=env, on_line=progress)
        weights = sorted((os.path.join(folder, f) for f in os.listdir(folder) if re.fullmatch(rf"{model_id}_\d+e_\d+s\.pth", f)),
                         key=os.path.getmtime)
        if not weights:
            raise ValueError("Das Training hat kein Stimm-Modell geliefert.")
        os.replace(weights[-1], os.path.join(folder, "model.pth"))
        # nur das fertige Modell und seinen Index behalten: die Zwischenstände kosten über 1 GB
        for name in os.listdir(folder):
            path = os.path.join(folder, name)
            if name not in ("model.pth", "info.json") and not name.endswith(".index"):
                shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
        # Grundton der Stimme (für die Oktav-Automatik beim Umwandeln), aus der längsten Aufnahme
        f0 = musik_tool("grundton", max(recordings, key=lambda r: r[1]["sekunden"])[0]).get("f0") or 0
        with open(info_path, encoding="utf-8") as fh:
            info = json.load(fh)
        info.update(status="bereit", f0=f0, rechenzeit=round(time.time() - state["start"]))
        write_json(info_path, info)
        state.update(status="completed", schritt="fertig", ergebnis=info)
    except MusikAbbruch:
        shutil.rmtree(folder, ignore_errors=True)
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        try:
            with open(info_path, encoding="utf-8") as fh:
                info = json.load(fh)
            info.update(status="fehler", meldung=str(error)[:300])
            write_json(info_path, info)
        except (OSError, ValueError):
            pass
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])
    finally:
        shutil.rmtree(data, ignore_errors=True)


def run_convert(request_id, path, media, model, pitch):
    state = musik_jobs[request_id]
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    try:
        free_gpu_for_music()
        if pitch == "auto":
            state["schritt"] = "vergleicht die Tonlage"
            pitch = musik_tool("oktave", str(model.get("f0") or 0), path)["halbtoene"]
        os.makedirs(MUSIK_MEDIA, exist_ok=True)
        folder = os.path.join(MUSIK_VOICE_MODELS, model["id"])
        index = next((os.path.join(folder, f) for f in sorted(os.listdir(folder)) if f.endswith(".index")), "")
        with tempfile.TemporaryDirectory(dir=MUSIK_MEDIA) as tmp:
            out = os.path.join(tmp, "umgewandelt.wav")
            state["schritt"] = f"wandelt in „{model['name']}“ um" + (f" ({pitch:+d} Halbtöne)" if pitch else "")
            run_worker(state, request_id, [APPLIO_PY, "-I", "core.py", "infer", "--input-path", path, "--output-path", out,
                                           "--pth-path", os.path.join(folder, "model.pth"), "--index-path", index,
                                           "--pitch", str(pitch), "--index-rate", "0.5", "--protect", "0.33",
                                           "--volume-envelope", "0.0", "--f0-method", "rmvpe", "--export-format", "WAV",
                                           "--embedder-model", "contentvec"], cwd=APPLIO_DIR, env=applio_env())
            if not os.path.exists(out):
                raise ValueError("Applio hat kein Ergebnis geliefert.")
            target = os.path.join(MUSIK_MEDIA, f"{uuid.uuid4().hex[:12]}.wav")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", out, "-ac", "2", "-ar", "48000", target], check=True,
                           capture_output=True, timeout=300)
        name = f"{media['name']} → {model['name']}" + (f" ({pitch:+d})" if pitch else "")
        state.update(status="completed", schritt="fertig",
                     ergebnis={"medium": media_add(target, name, "umgewandelt", source=media.get("quelle", ""),
                                                   parent=media["id"]), "halbtoene": pitch})
    except MusikAbbruch:
        state.update(status="canceled", schritt="abgebrochen")
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error)[:500])


def voice_model_delete(data):
    model_id = str(data.get("id") or "")
    if not re.fullmatch(r"[0-9a-f]{12}", model_id):
        raise ValueError("Unbekanntes Stimm-Modell")
    for request_id, state in musik_jobs.items():
        if state.get("modell") == model_id and state["status"] in ("queued", "in_progress"):
            cancel_musik(request_id)
    shutil.rmtree(os.path.join(MUSIK_VOICE_MODELS, model_id), ignore_errors=True)
    return studio_info()


# --- Fashion-Werkstatt: Baustein „Blender-Modell“ ----------------------------------------------------------
# Eine fertige Figur aus Blender (Person + Kleidung, z. B. ein Rig-Baukasten mit Texturen im selben Ordner) wird
# zur Quelle einer Fotoserie: Blender rendert sie im Hintergrund aus festen Blickwinkeln, Abständen und mit
# verschiedenem Licht (blender/modell_aufnahmen.py). Weil jedes Bild aus demselben Modell kommt, passen Gesicht,
# Figur und Anzug in allen Aufnahmen genau zusammen. Die .blend des Nutzers wird nur gelesen, nie gespeichert.

MODELL_SKRIPT = os.path.join(STUDIO_DIR, "blender", "modell_aufnahmen.py")
MODELL_OUT = os.path.join(OUTPUT_DIR, "studio", "blendermodell")
MODELL_WINKEL_MAX = 48
MODELL_ABSTAENDE = ("ganz", "halbnah", "nah", "detail", "portraet", "closeup")
MODELL_HOEHEN = ("auge", "oben", "unten")
MODELL_LICHTER = ("datei", "studio", "hdr", "seitenlicht", "gegenlicht", "stufe1", "stufe2", "stufe3", "stufe4",
                  "portraet", "raum")
MODELL_HINTERGRUENDE = ("datei", "grau", "transparent", "hohlkehle")
# Professor-Studios: Räume aus .blend-Dateien (blender/studio_raum.py). Nur per Pfad – nie kopieren, nie ins Repo
# (der Salon ist ein gekauftes Evermotion-Modell des Professors). ort = Füße der Figur (Meter), blick = wohin sie
# schaut; die Kamera steht bei winkel 0 vor ihr. Fehlt die Datei, läuft die Reihe mit dem Hintergrund aus dem
# Modellordner weiter und meldet das (Hinweis im Ergebnis).
MODELL_RAEUME = {
    "salon": {"titel": "Der Salon des Professors (Step03.blend)",
              # liegt seit 19.11.2026 bei der Figur in Bibliothek/Blender/Personen (in Räume und Tutorials stehen
              # Wegweiser dorthin)
              "blend": os.path.join(STUDIO_DIR, "Bibliothek", "Blender", "Personen", "Professor – FemaleBase",
                                    "Step03.blend"),
              "muster": "^AI33_004_", "lichter": ["Light", "Area", "Light.001"], "welt": "World",
              # Stellplatz „Fenster“ (vermessen vom Brennweiten-Studio): 2,4 m vor der Fensterwand, Raum um 11,49° gedreht
              "ort": [1.045, -0.458, 0.0], "blick": [0.199, -0.980],
              # Fensterlicht (Brennweiten-Studio): Fläche Ø 1,8 m, 300 W in der Fensteröffnung, auf den Kopf gerichtet
              "lampen": [{"ort": [1.008, 2.3, 1.9], "energie": 300, "groesse": 1.8}]},
    # Hendriks eigener Raum (28.11.2026, statt des Salons): The Lotus Suite aus seiner DAZ-Bibliothek, Schlafzimmer.
    # Stellplatz per Strahlen vermessen (28.11.): 0,2 m vor dem Fußende des Betts, Blick in die Halle – vorn 3,8 m frei
    # (in jeder Höhe), hinten in 2,8 m Bett und Shoji-Wand. Das Schlafzimmer liegt in der .blend anders als im DAZ-Plan;
    # die Datei hat weder Lampen noch Welt – drei weiche Flächenlampen machen das Licht (Haupt links vorn, Aufheller
    # rechts, Raumlicht über dem Bett für den Hintergrund).
    "lotus": {"titel": "The Lotus Suite – Schlafzimmer (Hendriks DAZ-Raum)",
              "blend": os.path.join(STUDIO_DIR, "Bibliothek", "DAZ", "Blender", "LotusSuite.blend"),
              # „… REF“ = unsichtbare Vorlage-Objekte der DAZ-Instanzen (Gebäude, Zaun, Bäume) im Ursprung – nicht mitnehmen
              "muster": r"^(?!.* REF$)", "lichter": [], "welt": "",
              "ort": [-0.7, -1.75, 0.03], "blick": [0.0, -1.0],
              "lampen": [{"ort": [-2.2, -3.6, 2.3], "energie": 450, "groesse": 2.0},
                         {"ort": [0.9, -3.4, 1.8], "energie": 140, "groesse": 1.6},
                         {"ort": [-0.7, 0.0, 2.4], "energie": 300, "groesse": 2.0}]},
    # Bau-Skript (blender/raeume/fabrikhalle.py, Einstellungs-Studio, lizenzfrei): baut um die Figur herum, bringt
    # Softboxen und Tageslicht mit
    "halle": {"titel": "Die Fabrikhalle (Bau-Skript)", "skript": "fabrikhalle"},
}
MODELL_RAUM_RAM_GB = 8  # Blender mit Figur und Salon braucht bis 6,5 GB Arbeitsspeicher (gemessen 18.11.2026)
modell_jobs = {}
# Baustein „Raum“: die Beispiel-Räume – Bilder in diesem Ordner, austauschbar (Name = Titel im Studio)
RAEUME_DIR = os.path.join(STUDIO_DIR, "werkstatt-raeume")
RAEUME_OUT = os.path.join(OUTPUT_DIR, "studio", "raeume")
# Hintergrund-Unschärfe je Abstand (Anteil der Bildbreite): je näher die Kamera, desto weicher der Raum
MODELL_UNSCHAERFE = {"ganz": 0.002, "halbnah": 0.005, "nah": 0.009, "detail": 0.014}


def list_raeume():
    """Die Beispiel-Räume: [{name, titel, url}] – werden für die Brücke unter output/studio/raeume gespiegelt."""
    if not os.path.isdir(RAEUME_DIR):
        return []
    os.makedirs(RAEUME_OUT, exist_ok=True)
    raeume = []
    for name in sorted(os.listdir(RAEUME_DIR)):
        quelle = os.path.join(RAEUME_DIR, name)
        if not (os.path.isfile(quelle) and name.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))):
            continue
        ziel = os.path.join(RAEUME_OUT, name)
        if not os.path.isfile(ziel) or os.path.getmtime(ziel) < os.path.getmtime(quelle):
            shutil.copy2(quelle, ziel)
        titel = re.sub(r"^\d+[ _-]*", "", os.path.splitext(name)[0]).replace("_", " ").strip()
        raeume.append({"name": name, "titel": titel or name,
                       "url": file_url({"subfolder": "studio/raeume", "filename": name}) +
                              f"?v={int(os.path.getmtime(quelle))}"})
    return raeume


def modell_szene(roh, ziel, abstand, raum=None, farbe="#ffffff"):
    """Die Figur (transparent gerendert) vor ihren Raum setzen – das Raumbild füllt das Format (Mitte), je nach
    Abstand weichgezeichnet – oder vor eine einfarbige Fläche. Daraus macht die KI danach das Foto."""
    from PIL import Image, ImageFilter
    figur = Image.open(roh).convert("RGBA")
    if raum:
        grund = Image.open(raum).convert("RGB")
        massstab = max(figur.width / grund.width, figur.height / grund.height)
        grund = grund.resize((max(1, round(grund.width * massstab)), max(1, round(grund.height * massstab))),
                             Image.LANCZOS)
        links, oben = (grund.width - figur.width) // 2, (grund.height - figur.height) // 2
        grund = grund.crop((links, oben, links + figur.width, oben + figur.height))
        radius = MODELL_UNSCHAERFE.get(abstand, 0.004) * figur.width
        if radius >= 0.5:
            grund = grund.filter(ImageFilter.GaussianBlur(radius))
    else:
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(farbe or "")):
            farbe = "#ffffff"
        grund = Image.new("RGB", figur.size, farbe)
    grund = grund.convert("RGBA")
    grund.alpha_composite(figur)
    grund.convert("RGB").save(ziel)


def modell_env():
    # wie bei der 3D-Kleidung: Fedoras Blender braucht die OCIO-Kopie für AgX
    ocio = os.path.join(GARMENT3D_DIR, "ocio", "config.ocio")
    return dict(os.environ, **({"OCIO": ocio} if os.path.isfile(ocio) else {}))


def modell_quelle(pfad, blend=None):
    """Ordner (oder .blend) des Nutzers → (Ordner, gewählte .blend, alle .blend darin). Nur unter dem eigenen
    Benutzerordner – das Studio liest hier fremde Dateien, also keine Systemordner."""
    home = os.path.realpath(os.path.expanduser("~"))
    voll = os.path.realpath(os.path.expanduser(str(pfad or "").strip()))
    if not pfad or not (voll == home or voll.startswith(home + os.sep)):
        raise ValueError("Bitte einen Ordner in deinem Benutzerordner angeben.")
    if os.path.isfile(voll):
        if not voll.lower().endswith(".blend"):
            raise ValueError("Das ist keine Blender-Datei (.blend).")
        ordner = os.path.dirname(voll)
        blend = blend or os.path.basename(voll)
    elif os.path.isdir(voll):
        ordner = voll
    else:
        raise ValueError("Diesen Ordner gibt es nicht.")
    blends = sorted((name for name in os.listdir(ordner) if name.lower().endswith(".blend")),
                    key=lambda name: -os.path.getmtime(os.path.join(ordner, name)))
    if not blends:
        raise ValueError("In diesem Ordner liegt keine Blender-Datei (.blend).")
    if blend not in blends:
        blend = blends[0]  # die zuletzt gespeicherte
    return ordner, os.path.join(ordner, blend), blends


def modell_pruefen(data):
    """Was in der .blend steckt (Person, Kleidung, Accessoires, Steuerung), welche Texturen fehlen, dazu ein
    Vorschaubild. Gemerkt je Datei und Änderungszeit – ein zweites Mal geht sofort."""
    ordner, blend, blends = modell_quelle(data.get("pfad"), data.get("blend"))
    if not shutil.which("blender"):
        raise ValueError("Blender ist auf diesem PC nicht installiert.")
    info = os.stat(blend)
    schluessel = hashlib.sha1(f"{blend}|{info.st_mtime_ns}|{info.st_size}|"
                              f"{os.path.getmtime(MODELL_SKRIPT)}".encode()).hexdigest()[:16]
    ziel = os.path.join(MODELL_OUT, "pruefung", schluessel)
    ergebnis_json = os.path.join(ziel, "ergebnis.json")
    if not os.path.isfile(ergebnis_json):
        os.makedirs(ziel, exist_ok=True)
        start = time.time()
        done = subprocess.run([shutil.which("blender"), "-b", blend, "--python-exit-code", "1", "--python",
                               MODELL_SKRIPT, "--", "pruefen", ergebnis_json, os.path.join(ziel, "vorschau.png")],
                              cwd=ziel, env=modell_env(), capture_output=True, text=True, timeout=300)
        if done.returncode != 0 or not os.path.isfile(ergebnis_json):
            fehler = [z for z in (done.stdout + done.stderr).splitlines() if "Error" in z or "SystemExit" in z]
            raise ValueError("Blender konnte die Datei nicht lesen" + (f": {fehler[-1][:200]}" if fehler else "."))
        print(f"[bruecke] Blender-Modell geprüft in {time.time() - start:.1f} s: {blend}", flush=True)
    with open(ergebnis_json) as fh:
        ergebnis = json.load(fh)
    rel = os.path.relpath(ziel, OUTPUT_DIR)
    home = os.path.expanduser("~")
    return {**ergebnis, "ordner": ordner, "ordner_kurz": ordner.replace(home, "~", 1),
            "blend": os.path.basename(blend), "blends": blends,
            "vorschau": file_url({"subfolder": rel, "filename": "vorschau.png"}) + f"?v={schluessel}"}


# die 3D-Bibliothek des Studios (nie im Repo): Personen, Kleidung, Räume, Animationen – auf dem Desktop liegt
# eine Verknüpfung „Blender“ dorthin. Der Baustein „Blender-Modell“ bietet die Personen an.
BLENDER_BIBLIOTHEK = os.path.join(STUDIO_DIR, "Bibliothek", "Blender")
MODELL_SAMMLUNG = os.path.join(BLENDER_BIBLIOTHEK, "Personen")

# Posen für DAZ-Figuren (Hendrik4K's Eight …): je Figurengeneration die Gruppen, die das Studio anbietet – Pfade unter
# Bibliothek/DAZ/Inhalte. „Grundposen“ = die Base Poses von DAZ, „Karate“ = Zeddicuss Mixed Martial Arts (ganze Figur).
DAZ_INHALT = os.path.join(STUDIO_DIR, "Bibliothek", "DAZ", "Inhalte")
DAZ_BIBLIOTHEK = os.path.realpath(os.path.join(STUDIO_DIR, "Bibliothek", "DAZ"))  # DAZ-Figuren als .blend
DAZ_POSEN = {
    "Genesis 9": [("Grundposen", "People/Genesis 9/Poses/Daz Originals/Base Poses/Base Feminine"),
                  ("Karate", "People/Genesis 9/Poses/Zeddicuss/Z Mixed Martial Arts/01 Full Body")],
    # 09.12.2026: Genesis-8-Grundfiguren im Kleiderschrank – dazu die Base Poses der G8 Starter Essentials
    "Genesis 8": [("Grundposen", "People/Genesis 8 Female/Poses/Base Poses"),
                  ("Karate", "People/Genesis 8 Female/Poses/Zeddicuss/Z Mixed Martial Arts/01 Full Body")],
}
DAZ_POSEN_BILDER = os.path.join(OUTPUT_DIR, "studio", "daz-posen")


def daz_posen(data):
    """Die Posen für eine DAZ-Figur ({figur: "Genesis 9"}): [{gruppe, name, pfad, bild}]. Die kleinen Bilder der
    Posen (.png neben der .duf) werden einmal in die Ausgabe kopiert, damit das Studio sie zeigen kann (nur hier
    auf dem PC, nie hochgeladen)."""
    posen = []
    for gruppe, rel in DAZ_POSEN.get(str(data.get("figur") or ""), []):
        ordner = os.path.join(DAZ_INHALT, rel)
        if not os.path.isdir(ordner):
            continue
        for datei in sorted(os.listdir(ordner), key=str.lower):
            if not datei.lower().endswith(".duf"):
                continue
            eintrag = {"gruppe": gruppe, "name": daz_pose_name(datei[:-4]), "pfad": f"{rel}/{datei}"}
            # .tip.png ist 256×256, die .png nur 91×91 – das größere zuerst (Hendrik 19.11.2026: zu unscharf)
            for bild in (datei[:-4] + ".tip.png", datei[:-4] + ".png", datei + ".png"):
                quelle = os.path.join(ordner, bild)
                if os.path.isfile(quelle):
                    ziel = os.path.join(DAZ_POSEN_BILDER, rel, datei[:-4] + (".tip.png" if bild.endswith(".tip.png") else ".png"))
                    if not os.path.isfile(ziel):
                        os.makedirs(os.path.dirname(ziel), exist_ok=True)
                        shutil.copyfile(quelle, ziel)
                    eintrag["bild"] = file_url({"subfolder": os.path.relpath(os.path.dirname(ziel), OUTPUT_DIR),
                                                "filename": os.path.basename(ziel)})
                    break
            posen.append(eintrag)
    # jede Pose auch als rechte Seite (Hendrik 19.11.2026): wo keine eigene Spiegel-Datei da ist (alle Grundposen),
    # spiegelt Blender sie beim Laden (pose_spiegeln in blender/daz/daz_gemeinsam.py); das Bild zeigt das Studio
    # gespiegelt („spiegeln“)
    da = {(p["gruppe"], p["name"]) for p in posen}
    alle = []
    for p in posen:
        alle.append(p)
        if not p["name"].endswith(" gespiegelt") and (p["gruppe"], p["name"] + " gespiegelt") not in da:
            alle.append({**p, "name": p["name"] + " gespiegelt", "pfad": p["pfad"] + DAZ_POSE_GESPIEGELT, "spiegeln": True})
    return {"posen": alle}


def daz_pose_name(name):
    """„G9 Base Pose 13 Walking G9F“ → „13 Walking“, „Z MIXMA Full 07 G9F Martial Art Pose Mirror“ → „07 gespiegelt“."""
    name = re.sub(r"\s+G[89][FBM]?$", "", name)
    name = re.sub(r"^G9 Base Pose\s+", "", name)
    treffer = re.match(r"^Z MIXMA Full (\d+) G[89]F? Martial Art Pose( Mirror)?$", name)
    if treffer:
        return treffer.group(1) + (" gespiegelt" if treffer.group(2) else "")
    return "00 Grundhaltung" if re.match(r"^Z MIXMA 00 Zero", name) else name


DAZ_POSE_GESPIEGELT = "#gespiegelt"  # hinter dem Pfad: Blender spiegelt die Pose (pose_teilen in daz_gemeinsam.py)


def daz_mimik_erlaubt(mid):
    """Nur ein Gesichtsausdruck, den es in blender/daz/mimik.json gibt (Hendrik 20.11.2026) – oder Augen und Mund
    verbunden, mit „+“ (Runde 3, 22.11.2026: „flirtaugen05+flirtmund11“; mimik_rezept in daz_gemeinsam.py)."""
    if not isinstance(mid, str) or not mid or len(mid) > 64:
        return False
    teile = mid.split("+")
    if len(teile) > 2 or len(set(teile)) != len(teile):
        return False
    try:
        with open(os.path.join(STUDIO_DIR, "blender", "daz", "mimik.json"), encoding="utf-8") as fh:
            ids = {a.get("id") for a in json.load(fh).get("ausdruecke", [])}
        return all(t in ids for t in teile)
    except (OSError, ValueError):
        return False


def daz_pose_erlaubt(rel):
    """Nur eine .duf aus den angebotenen Posen-Ordnern (kein Pfad irgendwohin) – auch mit „#gespiegelt“ dahinter."""
    if isinstance(rel, str) and rel.endswith(DAZ_POSE_GESPIEGELT):
        rel = rel[: -len(DAZ_POSE_GESPIEGELT)]
    if not isinstance(rel, str) or not rel.lower().endswith(".duf") or ".." in rel:
        return False
    ordner, datei = rel.rsplit("/", 1)
    return any(ordner == r for gruppen in DAZ_POSEN.values() for _, r in gruppen) and \
        os.path.isfile(os.path.join(DAZ_INHALT, ordner, datei))


def modell_sammlung(data):
    """Die Personen der Blender-Bibliothek (Bibliothek/Blender/Personen): jedes Modell ein Unterordner mit seiner .blend, eine .blend
    oder eine Verknüpfung dorthin (die Modelle des Professors bleiben so, wo sie sind – nie kopiert). Gibt die Liste
    für den Baustein „Blender-Modell“; {oeffnen: true} zeigt den Ordner im Dateimanager. Fehlt er, wird er angelegt."""
    os.makedirs(MODELL_SAMMLUNG, exist_ok=True)
    if data.get("oeffnen"):
        subprocess.Popen(["xdg-open", MODELL_SAMMLUNG], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    modelle = []
    for name in sorted(os.listdir(MODELL_SAMMLUNG), key=str.lower):
        if name.startswith("."):
            continue
        try:
            ordner, blend, blends = modell_quelle(os.path.join(MODELL_SAMMLUNG, name))
        except (ValueError, OSError):
            continue  # kein Modell darin (oder eine Verknüpfung ins Leere)
        # mehrere .blend im Ordner (beim Professor: Figur und Übungsszenen): die Figur mit Rig zuerst
        if not os.path.isfile(os.path.join(MODELL_SAMMLUNG, name)):
            figur = [b for b in blends if re.search(r"rig", b, re.I)]
            if figur:
                blend = os.path.join(ordner, figur[0])
        eintrag = {"name": re.sub(r"\.blend$", "", name, flags=re.I), "ordner": ordner,
                   "blend": os.path.basename(blend)}
        # schon einmal geprüft (gleiche Datei, gleiches Skript): das Vorschaubild gleich mitgeben – wie in modell_pruefen
        try:
            info = os.stat(blend)
            schluessel = hashlib.sha1(f"{blend}|{info.st_mtime_ns}|{info.st_size}|"
                                      f"{os.path.getmtime(MODELL_SKRIPT)}".encode()).hexdigest()[:16]
            ziel = os.path.join(MODELL_OUT, "pruefung", schluessel)
            if os.path.isfile(os.path.join(ziel, "ergebnis.json")) and os.path.isfile(os.path.join(ziel, "vorschau.png")):
                eintrag["vorschau"] = file_url({"subfolder": os.path.relpath(ziel, OUTPUT_DIR),
                                                "filename": "vorschau.png"}) + f"?v={schluessel}"
        except OSError:
            pass
        modelle.append(eintrag)
    home = os.path.expanduser("~")
    return {"ordner": MODELL_SAMMLUNG, "ordner_kurz": MODELL_SAMMLUNG.replace(home, "~", 1), "modelle": modelle}


def modell_ordner_waehlen(data):
    start = str(data.get("start") or "")
    if not os.path.isdir(start):
        start = os.path.join(os.path.expanduser("~"), "Desktop")
    done = subprocess.run(["zenity", "--file-selection", "--directory", "--title=Ordner mit dem Blender-Modell wählen",
                           f"--filename={start.rstrip('/')}/"], capture_output=True, text=True, timeout=600)
    if done.returncode != 0 or not done.stdout.strip():
        return {"abgebrochen": True}
    return {"pfad": done.stdout.strip()}


MODELL_ZIELE = ("hand_links", "hand_rechts", "fuss_links", "fuss_rechts", "haende", "fuesse")


def modell_reihe_werte(a):
    """Studio-Reihen (Brennweite, Einstellung, Tiefenschärfe, Position): die Kamera-Werte einer Aufnahme, geprüft –
    rahmen [von, bis] als Anteil der Figurhöhe, brennweite und kamera_fest in mm, neigung in Grad, blende als f-Zahl
    (siehe kamera_setzen in blender/modell_aufnahmen.py). Was fehlt oder nicht passt, bleibt weg."""
    def zahl(wert, unten, oben):
        try:
            wert = float(wert)
        except (TypeError, ValueError):
            return None
        return wert if unten <= wert <= oben else None  # NaN und unendlich fallen hier mit heraus
    werte = {}
    rahmen = a.get("rahmen")
    if isinstance(rahmen, list) and len(rahmen) == 2:
        von, bis = zahl(rahmen[0], -4.0, 6.0), zahl(rahmen[1], -4.0, 6.0)  # Weit/Totale: viel Raum um die Figur
        if von is not None and bis is not None and bis - von >= 0.02:
            werte["rahmen"] = [round(von, 4), round(bis, 4)]
    # fahrt: Mausrad (08.12.2026) – Meter entlang des Blicks vor (+) oder zurück (−), bei 1,7 m Figur
    for name, unten, oben in (("brennweite", 8, 400), ("kamera_fest", 8, 400), ("neigung", -89, 89),
                              ("blende", 0.7, 64), ("fahrt", -40, 40)):
        wert = zahl(a.get(name), unten, oben)
        if wert is not None:
            werte[name] = round(wert, 3)
    # Positions-Studio: die Kamera kreist um die Augen, abstand_m in echten Metern, Augen aufs obere Drittel
    if a.get("drehpunkt") == "augen":
        werte["drehpunkt"] = "augen"
        # Einstellungs-Studio: Detail 0,19 m vor den Augen, Weit 30,5 m (Halle)
        abstand = zahl(a.get("abstand_m"), 0.1, 40)
        if abstand is not None:
            werte["abstand_m"] = round(abstand, 3)
        werte["drittel"] = a.get("drittel") is True
    # Einstellungs-Studio: Kamera auf Augenhöhe der Figur, nur zur Mitte des Rahmens geneigt (Normalsicht)
    if a.get("kamera_hoehe") == "augen":
        werte["kamera_hoehe"] = "augen"
    # Nahaufnahme von Hand oder Fuß (08.12.2026): die Bildmitte sitzt auf dem Knochen (ZIEL_KNOCHEN in Blender)
    if a.get("ziel") in MODELL_ZIELE:
        werte["ziel"] = a["ziel"]
    return werte


def modell_aufnahmen_lesen(data):
    aufnahmen = []
    for a in (data.get("aufnahmen") or [])[:MODELL_WINKEL_MAX]:
        if not isinstance(a, dict):
            continue
        try:
            winkel = float(a.get("winkel") or 0) % 360
        except (TypeError, ValueError):
            winkel = 0.0
        aufnahme = {"winkel": round(winkel if winkel <= 180 else winkel - 360),
                    "hoehe": a.get("hoehe") if a.get("hoehe") in MODELL_HOEHEN else "auge",
                    "abstand": a.get("abstand") if a.get("abstand") in MODELL_ABSTAENDE else "ganz",
                    "licht": a.get("licht") if a.get("licht") in MODELL_LICHTER else "studio"}
        aufnahme.update(modell_reihe_werte(a))
        aufnahmen.append(aufnahme)
    if not aufnahmen:
        raise ValueError("Es ist keine Aufnahme gewählt.")
    return aufnahmen


LICHT_ROLLEN = ("fuehrung", "aufheller", "streif", "hintergrund")
LICHT_GRENZEN = {"winkel": (-180, 180), "abstand": (0.3, 6.0), "hoehe": (-80, 85), "weich": (0, 1), "hell": (-3, 3)}


def lichter_lesen(roh):
    """Licht-Panel der Lichtstufen: {fuehrung|aufheller|streif|hintergrund: {winkel, abstand, hoehe, weich, hell}}
    – nur Zahlen in ihren Grenzen; was fehlt, nimmt Blender als Standard (LICHT_STANDARD in modell_aufnahmen.py)."""
    lichter = {}
    for rolle in LICHT_ROLLEN:
        werte = (roh or {}).get(rolle) if isinstance(roh, dict) else None
        if not isinstance(werte, dict):
            continue
        gut = {}
        for name, (lo, hi) in LICHT_GRENZEN.items():
            v = werte.get(name)
            if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf"):
                gut[name] = max(lo, min(hi, float(v)))
        if gut:
            lichter[rolle] = gut
    # HDRI-Umgebung (21.11.2026): {datei: Pfad unter der DAZ-Bibliothek, .hdr/.exr, staerke, drehung, hintergrund}
    # – Blender sucht die Datei selbst in der Bibliothek (hdri_finden in modell_aufnahmen.py)
    u = roh.get("umgebung") if isinstance(roh, dict) else None
    if isinstance(u, dict) and isinstance(u.get("datei"), str):
        datei = u["datei"].strip().replace("\\", "/")
        if 0 < len(datei) <= 400 and datei.lower().endswith((".hdr", ".exr")) and ".." not in datei.split("/"):
            gut = {"datei": datei, "hintergrund": bool(u.get("hintergrund"))}
            for name, (lo, hi) in (("staerke", (0, 10)), ("drehung", (-360, 360))):
                v = u.get(name)
                if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf"):
                    gut[name] = max(lo, min(hi, float(v)))
            lichter["umgebung"] = gut
    return lichter


# Inhaltsregel (geschmackvoll, 19.11.2026): die Professorin rendert immer aus ihrer Teile-Datei (blender/professorin_teilen.py),
# wo Bikini und Hose nie ausgeblendet werden. Die Originaldatei (Anzug in einem Stück – ausgeblendet bliebe nur der Bikini)
# und die alte FemaleBase-Datei (eine andere Frau im Bikini) werden hier umgeleitet; was dort „CoatPaintOutfit“ hieß, sind
# in der Teile-Datei Jacke, Bluse und Schuhe (die Hose bleibt an).
MODELL_UMLEITUNG = {"ProfessionalGirl(AutoRig).blend", "FemapleBase(AutoRig).blend"}
PROFESSORIN_TEILE = os.path.join(STUDIO_DIR, "Bibliothek", "Blender", "Personen", "Professor – ProfessionalGirl",
                                 "ProfessionalGirl-Teile.blend")


def modell_ersatz(blend):
    """(zu rendernde .blend, {alter Objektname: neue Namen}) – siehe MODELL_UMLEITUNG."""
    if os.path.basename(blend) not in MODELL_UMLEITUNG:
        return blend, {}
    if not os.path.isfile(PROFESSORIN_TEILE):
        raise ValueError("Die Professorin fehlt in ihrer Teile-Datei (ProfessionalGirl-Teile.blend) – bitte "
                         "blender/professorin_teilen.py laufen lassen.")
    return PROFESSORIN_TEILE, {"CoatPaintOutfit": ["Jacket_Geo", "Blouse_Geo", "Shoes_Geo"]}


def enqueue_modell(data):
    """Aufnahmen rendern: data = {pfad, blend, aufnahmen: [{winkel, hoehe, abstand, licht}], hintergrund,
    ausblenden: [Objektnamen], format: "4:5"|"2:3"|"1:1"|"16:9", qualitaet: "schnell"|"fein"}."""
    _, blend, _ = modell_quelle(data.get("pfad"), data.get("blend"))
    blend, ersatz_aus = modell_ersatz(blend)
    aufnahmen = modell_aufnahmen_lesen(data)
    lang = 1280 if data.get("qualitaet") != "fein" else 1536
    formate = {"4:5": (4, 5), "2:3": (2, 3), "1:1": (1, 1), "16:9": (16, 9), "9:16": (9, 16)}
    bw, bh = formate.get(str(data.get("format")), (4, 5))
    # Lichtstufen: Auflösung in Megapixeln (1 oder 2) – dieselbe wie bei der KI danach
    if data.get("mp") in (1, 2):
        lang = int((data["mp"] * 1_000_000 * max(bw, bh) / min(bw, bh)) ** 0.5)
    aufloesung = [lang * bw // max(bw, bh) // 8 * 8, lang * bh // max(bw, bh) // 8 * 8]
    # Lichtstufen: eine eigene Größe in Pixeln (Zahnrad im Format), je Seite 256 bis 2048, höchstens 4 MP
    groesse = data.get("groesse")
    if isinstance(groesse, list) and len(groesse) == 2:
        try:
            gw, gh = (int(x) for x in groesse)
        except (TypeError, ValueError):
            raise ValueError("Die eigene Größe muss aus zwei Zahlen bestehen.")
        if not (256 <= gw <= 2048 and 256 <= gh <= 2048 and gw * gh <= 4_000_000):
            raise ValueError("Eigene Größe: jede Seite 256 bis 2048 Pixel, zusammen höchstens 4 Megapixel.")
        aufloesung = [gw // 8 * 8, gh // 8 * 8]
    auftrag = {"aufnahmen": aufnahmen, "aufloesung": aufloesung,
               "hintergrund": data.get("hintergrund") if data.get("hintergrund") in MODELL_HINTERGRUENDE else "datei",
               "ausblenden": [m for n in (data.get("ausblenden") or []) if isinstance(n, str)
                              for m in ersatz_aus.get(n, [n])][:200],
               "qualitaet": "fein" if data.get("qualitaet") == "fein" else "schnell", "gpu": True,
               **({"pose": "locker"} if data.get("pose") == "locker" else {}),  # Positions-Studio: Arme anlegen
               # DAZ-Figuren: eine Pose aus der DAZ-Bibliothek – nur Pfade, die daz_posen() auch anbietet
               **({"daz_pose": data["daz_pose"]} if daz_pose_erlaubt(data.get("daz_pose")) else {}),
               # DAZ-Figuren mit Pose, nur beim feinen Render: weite dForce-Kleidung fällt mit Blender Cloth in die
               # Pose (blender/daz/daz_stoffsim.py, Schalter in den Einstellungen, Pilot 26.11.2026; CPU, ~40–60 s)
               **({"stoffsim": True} if data.get("qualitaet") == "fein" and daz_pose_erlaubt(data.get("daz_pose"))
                  and load_settings().get("stoffsim") else {}),
               # DAZ-Figuren: ein Gesichtsausdruck aus blender/daz/mimik.json (mimik_setzen)
               **({"mimik": data["mimik"]} if daz_mimik_erlaubt(data.get("mimik")) else {}),
               # Live-Blender im Licht-Studio: grau wie Ton, Drahtgitter oder nur die Farben (ansicht_setzen)
               **({"ansicht": data["ansicht"]} if data.get("ansicht") in ("clay", "mesh", "flach") else {})}
    lichter = lichter_lesen(data.get("lichter"))
    if lichter:  # Lichtstufen: das Licht-Panel
        auftrag["lichter"] = lichter
    # Blender-Modelle: Farben einzelner Stücke {Objektname: "#rrggbb"} – Blender nimmt nur Farben, die das Stück
    # selbst anbietet (ki_farben, z. B. die Professorin aus professorin_teilen.py)
    farben = data.get("farben")
    if isinstance(farben, dict):
        farben = {str(k)[:200]: str(v).lower() for k, v in list(farben.items())[:50]
                  if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v)}
        if farben:
            auftrag["farben"] = farben
    # Professor-Studios: die Figur steht in einem Raum aus einer .blend (MODELL_RAEUME)
    if data.get("raum"):
        raum = MODELL_RAEUME.get(str(data.get("raum")))
        if not raum:
            raise ValueError("Diesen Raum kennt die Brücke nicht.")
        quelle = raum.get("blend") or os.path.join(STUDIO_DIR, "blender", "raeume", f"{raum.get('skript')}.py")
        if os.path.isfile(quelle):
            auftrag.update(raum={**{k: v for k, v in raum.items() if k != "titel"}, "name": str(data["raum"])},
                           hintergrund="datei")
        else:
            auftrag.update(hintergrund="grau",
                           hinweis=f"{raum['titel']} ist nicht da – die Bilder zeigen den Hintergrund aus dem "
                                   "Modellordner.")
    if not auftrag.get("raum"):
        for a in aufnahmen:  # Licht „raum“ ohne Raum: das HDR aus dem Modellordner
            if a["licht"] == "raum":
                a["licht"] = "hdr"
    # Shots: jede Aufnahme kommt in ihren Raum (ein Bild aus output/) oder vor eine Farbe
    szene = data.get("szene") if isinstance(data.get("szene"), dict) else None
    if szene is not None:
        auftrag["hintergrund"] = "transparent"
        raum = szene.get("raum")
        raum_pfad = url_to_path(raum) if raum else None
        if raum and not raum_pfad:
            raise ValueError("Das Raumbild ist nicht (mehr) da – bitte neu wählen.")
        auftrag["szene"] = {"raum": raum_pfad, "farbe": str(szene.get("farbe") or "#ffffff")}
    request_id = str(uuid.uuid4())
    modell_jobs[request_id] = {"status": "in_progress", "schritt": "wartet auf die Grafikkarte (Blender)",
                               "start": time.time(), "fertig": 0, "anzahl": len(aufnahmen), "prozess": None}
    threading.Thread(target=run_modell, args=(request_id, blend, auftrag), daemon=True).start()
    return request_id


def run_modell(request_id, blend, auftrag):
    state = modell_jobs[request_id]
    moment = time.time()
    os.makedirs(MODELL_OUT, exist_ok=True)
    while True:
        out = os.path.join(MODELL_OUT, time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(moment)))
        try:
            os.mkdir(out)
            break
        except FileExistsError:
            moment += 1
    auftrag["ordner"] = out
    write_json(os.path.join(out, "auftrag.json"), {**auftrag, "blend": blend})
    finished = threading.Event()

    def render(_job):
        try:
            if auftrag.get("raum"):
                # mit Raum braucht Blender bis 6,5 GB – erst starten, wenn so viel frei ist (17./18.11.: Speicher voll)
                bis = time.time() + 300
                while auftrag["raum"].get("blend") and ram_free_gb() < MODELL_RAUM_RAM_GB:
                    if time.time() > bis or state.get("abgebrochen"):
                        raise RuntimeError(f"Zu wenig freier Arbeitsspeicher für den Raum: {ram_free_gb():.0f} GB "
                                           f"frei, {MODELL_RAUM_RAM_GB} GB nötig.")
                    state["schritt"] = "wartet auf freien Arbeitsspeicher (Raum)"
                    time.sleep(5)
                free_comfy_vram()  # ComfyUI ruht (Warteschlange) – Platz auf der Karte für Raum und Texturen
            elif auftrag.get("daz_pose") or os.path.realpath(blend).startswith(DAZ_BIBLIOTHEK + os.sep):
                # DAZ-HD-Figuren brauchen viel Grafikspeicher – 19.11.: „CS has been rejected (-12)“, als
                # ComfyUI noch 11,8 GB hielt. ComfyUI ruht hier (Warteschlange), also erst leeren.
                free_comfy_vram()
            state.update(schritt="Blender öffnet das Modell", phase="blender", blender_start=time.time())
            proc = subprocess.Popen([shutil.which("blender"), "-b", blend, "--python-exit-code", "1", "--python",
                                     MODELL_SKRIPT, "--", "rendern", os.path.join(out, "auftrag.json")],
                                    cwd=out, env=modell_env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    text=True)
            state["prozess"] = proc
            with open(os.path.join(out, "protokoll.txt"), "w") as protocol:
                for line in proc.stdout:
                    if line.startswith("ERGEBNIS "):
                        state["roh"] = json.loads(line[len("ERGEBNIS "):])
                        continue
                    if line.startswith("BILD "):
                        _, i, n, _pfad = line.rstrip("\n").split(" ", 3)
                        state.update(fertig=int(i), schritt=f"rendert Aufnahme {int(i) + 1 if int(i) < int(n) else n}"
                                                            f" von {n}")
                    protocol.write(line)
            proc.wait()
            if proc.returncode != 0 and not state.get("abgebrochen"):
                state["blender_fehler"] = "Blender ist beim Rendern gescheitert (Einzelheiten in protokoll.txt)."
        except Exception as err:  # noqa: BLE001 – der Auftrag scheitert, die Warteschlange läuft weiter
            state["blender_fehler"] = str(err)[:300]
        finally:
            finished.set()

    with render_lock:
        render_queue.append({"id": request_id, "model": "blendermodell", "body": {}, "run": render})
        render_lock.notify_all()
    while not finished.wait(1):
        if request_id in canceled and not state.get("phase"):
            state.update(status="canceled", schritt="abgebrochen")
            return
    if request_id in canceled or state.get("abgebrochen"):
        state.update(status="canceled", schritt="abgebrochen")
        return
    roh = state.get("roh")
    if not roh or not roh.get("bilder"):
        state.update(status="failed", fehler=state.get("blender_fehler") or "Blender hat keine Bilder geliefert.")
        return
    rel = os.path.relpath(out, OUTPUT_DIR)
    bilder = []
    szene = auftrag.get("szene")
    for b in roh["bilder"]:
        name = os.path.basename(b["datei"])
        eintrag = {**{k: b.get(k) for k in ("winkel", "hoehe", "abstand", "licht")},
                   "url": file_url({"subfolder": rel, "filename": name})}
        if szene:
            fertig = name[:-4] + "_szene.png"
            try:
                modell_szene(b["datei"], os.path.join(out, fertig), b.get("abstand"), szene.get("raum"),
                             szene.get("farbe"))
            except (OSError, ValueError) as err:
                state.update(status="failed", fehler=f"Der Raum ließ sich nicht einsetzen: {err}")
                return
            eintrag.update(roh=eintrag["url"], url=file_url({"subfolder": rel, "filename": fertig}))
        bilder.append(eintrag)
    ergebnis = {"id": os.path.basename(out), "bilder": bilder, "geraet": roh.get("geraet"),
                "sekunden": round(time.time() - state["start"]), "repariert": roh.get("repariert") or [],
                "fehlt": roh.get("fehlt") or [], "ordner": out.replace(os.path.expanduser("~"), "~", 1),
                **({"hinweis": auftrag["hinweis"]} if auftrag.get("hinweis") else {}),
                **({"raum": roh["raum"]} if roh.get("raum") else {})}
    write_json(os.path.join(out, "ergebnis.json"), ergebnis)
    state.update(status="completed", schritt="fertig", ergebnis=ergebnis)


def modell_status(request_id):
    state = modell_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen Render-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler") if key in state}
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
        answer["fortschritt"] = round(state.get("fertig", 0) / max(state.get("anzahl", 1), 1), 3)
        if not state.get("phase"):
            with render_lock:
                place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
            if place:
                answer["schritt"] = f"wartet auf die Grafikkarte (Platz {place + 1})"
    return answer


def cancel_modell(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = modell_jobs.get(request_id)
    if not state:
        return
    state["abgebrochen"] = True
    proc = state.get("prozess")
    if proc and proc.poll() is None:
        proc.terminate()


# --- „Blend“-Knopf im Licht-Baustein (Professor 20.11.2026) ------------------------------------------------
# Der Professor will selbst sehen, dass die Lichtbilder aus Blender kommen: die Brücke baut die Szene des Bausteins
# (Figur, graue Wand, die vier Lampen wie eingestellt, Kamera) im Hintergrund auf – nur auf dem Prozessor, ohne
# Render, mit nice – und speichert sie als KOPIE unter Ergebnisse/Blender-Szenen (modell_aufnahmen.py, szene_sichern).
# Dann öffnet Blender diese Kopie als eigenes Fenster. Was dort verschoben wird, betrifft nur die Kopie; Vorlage,
# Figur und Raum werden nie gespeichert. Immer nur ein Blender-Fenster gleichzeitig.
SZENEN_KOPIEN_DIR = os.path.join(RESULTS_DIR, "Blender-Szenen")
SZENE_KOPIE_RAM_GB = 12  # Blender baut eine DAZ-HD-Figur mit bis 11 GB auf (gemessen 20.11.2026), das Fenster danach
szene_kopie_lock = threading.Lock()
szene_kopie = {"status": "zu"}  # zu | baut | offen | fehler – und das Fenster (prozess), die Datei


def szene_kopie_stand():
    with szene_kopie_lock:
        proc = szene_kopie.get("prozess")
        if szene_kopie["status"] == "offen" and proc and proc.poll() is not None:
            szene_kopie.update(status="zu", schritt="Blender ist wieder zu")
        antwort = {k: szene_kopie[k] for k in ("status", "schritt", "fehler", "datei", "mb") if k in szene_kopie}
    if antwort.get("datei"):
        antwort["datei"] = antwort["datei"].replace(os.path.expanduser("~"), "~", 1)
    return antwort


def szene_kopie_oeffnen(data):
    """data wie beim Live-Blender: {pfad, blend, ausblenden, lichter, pose, daz_pose, mimik, farben, name}."""
    blender = shutil.which("blender")
    if not blender:
        raise ValueError("Blender ist auf diesem PC nicht installiert.")
    _, blend, _ = modell_quelle(data.get("pfad"), data.get("blend"))
    blend, ersatz_aus = modell_ersatz(blend)
    with szene_kopie_lock:
        proc = szene_kopie.get("prozess")
        if szene_kopie["status"] == "baut":
            raise ValueError("Die Szene wird gerade schon aufgebaut – einen Moment.")
        if proc and proc.poll() is None:
            raise ValueError("Blender ist schon offen – bitte erst das Blender-Fenster schließen.")
        try:  # das Blender-Fenster des Studios (Code, Text zu 3D) – nur ein Blender gleichzeitig
            socket.create_connection(("127.0.0.1", BLENDER_PORT), timeout=0.5).close()
            raise ValueError("Ein anderes Blender-Fenster ist schon offen – bitte erst schließen.")
        except OSError:
            pass
        if ram_free_gb() < SZENE_KOPIE_RAM_GB:
            raise ValueError(f"Zu wenig freier Arbeitsspeicher für Blender ({ram_free_gb():.0f} GB frei, "
                             f"{SZENE_KOPIE_RAM_GB} GB nötig).")
        szene_kopie.clear()
        szene_kopie.update(status="baut", schritt="Blender baut die Szene auf (ohne Grafikkarte)")
    stamp = time.strftime("%Y-%m-%d %H-%M")
    name = safe_name(data.get("name"), 60) or os.path.splitext(os.path.basename(blend))[0][:60]
    ziel, nummer = os.path.join(SZENEN_KOPIEN_DIR, f"{stamp} Licht – {name}.blend"), 2
    while os.path.lexists(ziel):
        ziel, nummer = os.path.join(SZENEN_KOPIEN_DIR, f"{stamp} Licht – {name} ({nummer}).blend"), nummer + 1
    auftrag = {"aufnahmen": [{"winkel": 0, "hoehe": "auge", "abstand": "portraet", "licht": "stufe4"}],
               "aufloesung": [1024, 1280], "hintergrund": "grau", "qualitaet": "vorschau", "gpu": False,
               "nur_szene": True, "szene_speichern": ziel,
               "ausblenden": [m for n in (data.get("ausblenden") or []) if isinstance(n, str)
                              for m in ersatz_aus.get(n, [n])][:200],
               **({"pose": "locker"} if data.get("pose") == "locker" else {}),
               **({"daz_pose": data["daz_pose"]} if daz_pose_erlaubt(data.get("daz_pose")) else {}),
               **({"mimik": data["mimik"]} if daz_mimik_erlaubt(data.get("mimik")) else {})}
    lichter = lichter_lesen(data.get("lichter"))
    if lichter:
        auftrag["lichter"] = lichter
    farben = data.get("farben")
    if isinstance(farben, dict):
        farben = {str(k)[:200]: str(v).lower() for k, v in list(farben.items())[:50]
                  if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v)}
        if farben:
            auftrag["farben"] = farben
    threading.Thread(target=szene_kopie_laufen, args=(blender, blend, ziel, auftrag), daemon=True).start()
    return szene_kopie_stand()


def szene_kopie_laufen(blender, blend, ziel, auftrag):
    os.makedirs(MODELL_OUT, exist_ok=True)
    out = tempfile.mkdtemp(prefix="szene-", dir=MODELL_OUT)
    try:
        auftrag["ordner"] = out
        write_json(os.path.join(out, "auftrag.json"), {**auftrag, "blend": blend})
        with open(os.path.join(out, "protokoll.txt"), "w") as protocol:
            done = subprocess.run(["nice", "-n", "15", blender, "-b", blend, "--python-exit-code", "1", "--python",
                                   MODELL_SKRIPT, "--", "rendern", os.path.join(out, "auftrag.json")],
                                  cwd=out, env=modell_env(), stdout=protocol, stderr=subprocess.STDOUT,
                                  timeout=900)
        if done.returncode != 0 or not os.path.isfile(ziel):
            raise RuntimeError("Blender konnte die Szene nicht aufbauen (Einzelheiten in "
                               f"{os.path.join(out, 'protokoll.txt').replace(os.path.expanduser('~'), '~', 1)}).")
        with szene_kopie_lock:
            szene_kopie.update(schritt="Blender öffnet die Kopie", datei=ziel,
                               mb=round(os.path.getsize(ziel) / 1e6, 1))
        # als eigenes Fenster, ohne Hintergrund-Render und ohne Add-on: die Kopie gehört dem Professor
        proc = subprocess.Popen(["nice", "-n", "10", blender, ziel], cwd=os.path.dirname(ziel), env=modell_env(),
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        with szene_kopie_lock:
            szene_kopie.update(status="offen", prozess=proc, schritt="Blender ist offen")
        shutil.rmtree(out, ignore_errors=True)
    except Exception as err:  # noqa: BLE001 – das Studio zeigt den Fehler am Knopf
        with szene_kopie_lock:
            szene_kopie.update(status="fehler", fehler=str(err)[:300])


# --- Live-Blender (Licht-Studio, Hendrik 19.11.2026, docs/live-blender-plan.md) ---------------------------
# Solange der Schalter im Studio an ist, bleibt EIN Blender mit der Figur offen (modell_aufnahmen.py „live“, Cycles
# mit Persistent Data) – jede Änderung schickt nur die Lampen, Blender rendert ein Bild. Die Sitzung ist ein
# Auftrag der Warteschlange und gibt die Karte frei: sobald ein anderer Auftrag wartet (sofort), nach
# LIVE_LEERLAUF Sekunden ohne Änderung oder wenn das Studio sie beendet. Danach startet das Studio bei Bedarf eine neue.
LIVE_LEERLAUF = 300  # 60 s waren zu kurz: wer das Bild ansieht und überlegt, wartete danach wieder auf den Start
LIVE_ANSICHTEN = ("textur", "clay", "mesh", "flach", "grau")
live_sitzungen = {}


# --- Stoffsimulation für die Live-Vorschau (Runde 6, Hendrik 26.11.2026) ------------------------------------------
# Schalter „Stoffsimulation“ in den Einstellungen + DAZ-Pose: ein eigener Blender auf der CPU (nice, llvmpipe, 4
# Kerne – keine Grafikkarte, kein Platz in der Warteschlange) rechnet die Simulation EINMAL (blender/modell_aufnahmen.py
# „stoffsim“, ~40–60 s) und legt die eingefrorenen Punkte der Stücke als .npz in den Zwischenspeicher. Schlüssel: Figur
# (Datei + Zeit), Pose, Ausblendliste und die Stoff-Werte (Sim-Regler, Abstand, Formen). Jedes weitere Live-Bild mit
# demselben Schlüssel bekommt nur den Pfad; der Live-Blender legt das Ergebnis auf (daz_stoffsim.netz_anwenden).
STOFFSIM_CACHE = os.path.join(MODELL_OUT, "stoffsim-cache")
STOFFSIM_VERSION = 1  # bei Änderungen an der Rechnung hochzählen: alte Ergebnisse gelten dann nicht mehr
STOFFSIM_BEHALTEN = 12  # so viele Ergebnisse bleiben, die ältesten fliegen raus
STOFFSIM_WARTE = 3.0  # Sekunden, ehe die Rechnung beginnt: wer am Regler zieht, bestellt nicht jeden Zwischenwert
# Live-Vorschau (08.12.2026): zuerst eine grobe Fassung (daz_stoffsim.SCHNELL: 15 statt 40 Bilder, halbe Schritte, ohne
# Selbstkollision), das Live-Bild zeigt sie sofort; die volle Rechnung kommt danach und ersetzt sie.
STOFFSIM_GROB = "-grob"  # Endung des Schlüssels der groben Fassung
stoffsim_jobs = {}  # Schlüssel → {"status": "laeuft" | "fehler", "text", "start"}
stoffsim_lock = threading.Lock()
stoffsim_platz = threading.Semaphore(1)  # nur eine Simulation zugleich (Arbeitsspeicher, ~9,5 GB)


def stoffsim_datei(key):
    return os.path.join(STOFFSIM_CACHE, key + ".npz")


def stoffsim_stand(key):
    """Für das Studio: {"status": "laeuft" | "fertig" | "fehler"} (+ "text") oder None, wenn nichts bestellt ist.
    Ist erst die grobe Fassung fertig: "fertig" mit ihrem Schlüssel und "grob": true (die volle läuft noch)."""
    if not key:
        return None
    if os.path.isfile(stoffsim_datei(key)):
        return {"status": "fertig", "schluessel": key}
    job = stoffsim_jobs.get(key)
    if os.path.isfile(stoffsim_datei(key + STOFFSIM_GROB)):
        return {"status": "fertig", "schluessel": key + STOFFSIM_GROB, "grob": True,
                **({"voll": job["status"]} if job else {})}
    if job:
        return {"status": job["status"], "schluessel": key, **({"text": job["text"]} if job.get("text") else {})}
    return None


def stoffsim_aufraeumen():
    try:
        dateien = sorted((f for f in os.listdir(STOFFSIM_CACHE) if f.endswith(".npz")),
                         key=lambda f: os.path.getmtime(os.path.join(STOFFSIM_CACHE, f)), reverse=True)
        for alt in dateien[STOFFSIM_BEHALTEN:]:
            for ende in (".npz", ".log"):
                try:
                    os.remove(os.path.join(STOFFSIM_CACHE, alt[:-4] + ende))
                except OSError:
                    pass
    except OSError:
        pass


def stoffsim_gewollt(key):
    return any(st.get("stoffsim_key") == key and st["status"] not in ("ende", "fehler") and not st["ende"]
               for st in list(live_sitzungen.values()))


def stoffsim_rechnen(key, blend, auftrag):
    """Thread: wartet kurz und auf den freien Platz, rechnet dann in einem CPU-Blender erst die grobe, dann die volle
    Fassung (Live-Vorschau 08.12.2026); Fehler bleiben ein Hinweis."""
    time.sleep(STOFFSIM_WARTE)
    with stoffsim_platz:
        if not stoffsim_gewollt(key):  # inzwischen anderer Wert oder Sitzung zu: nicht mehr nötig
            with stoffsim_lock:
                stoffsim_jobs.pop(key, None)
            return
        os.makedirs(STOFFSIM_CACHE, exist_ok=True)
        # die grobe Fassung zuerst (ein Fehler dort hält die volle nicht auf)
        if not os.path.isfile(stoffsim_datei(key + STOFFSIM_GROB)):
            stoffsim_einmal(key + STOFFSIM_GROB, blend, dict(auftrag, schnell=True))
        if not stoffsim_gewollt(key):
            with stoffsim_lock:
                stoffsim_jobs.pop(key, None)
            stoffsim_aufraeumen()
            return
        text = stoffsim_einmal(key, blend, auftrag)
        with stoffsim_lock:
            if text:
                stoffsim_jobs[key] = {"status": "fehler", "text": text, "start": time.time()}
            else:
                stoffsim_jobs.pop(key, None)
        stoffsim_aufraeumen()


def stoffsim_einmal(key, blend, auftrag):
    """Eine Rechnung in einem CPU-Blender → None (fertig, .npz liegt da) oder der Fehlertext."""
    auftrag_datei = os.path.join(STOFFSIM_CACHE, key + ".auftrag.json")
    logdatei = os.path.join(STOFFSIM_CACHE, key + ".log")
    write_json(auftrag_datei, dict(auftrag, ziel=stoffsim_datei(key)))
    blender = shutil.which("blender")
    text = None
    try:
        if not blender:
            raise RuntimeError("Blender wurde nicht gefunden.")
        env = dict(modell_env(), LIBGL_ALWAYS_SOFTWARE="1")
        with open(logdatei, "w") as protokoll:
            proc = subprocess.run(["nice", "-n", "15", blender, "-b", blend, "--gpu-backend", "opengl", "-t", "4",
                                   "--python-exit-code", "1", "--python", MODELL_SKRIPT, "--", "stoffsim",
                                   auftrag_datei], cwd=STOFFSIM_CACHE, env=env, stdin=subprocess.DEVNULL,
                                  stdout=protokoll, stderr=subprocess.STDOUT, timeout=900)
        if proc.returncode != 0 or not os.path.isfile(stoffsim_datei(key)):
            with open(logdatei) as fh:
                zeilen = [z for z in fh.read().splitlines() if z.startswith("FEHLER ")]
            text = (zeilen[-1][7:] if zeilen else "Blender hat kein Ergebnis geliefert")[:300]
    except (OSError, subprocess.SubprocessError, RuntimeError) as err:
        text = str(err)[:300]
    finally:
        try:
            os.remove(auftrag_datei)
        except OSError:
            pass
    return text


def stoffsim_live(state, stoff):
    """Live-Bild mit Stoffsimulation: gibt den Pfad des fertigen Ergebnisses (Zwischenspeicher) oder None; startet bei
    Bedarf die Rechnung im Hintergrund. Merkt sich den Schlüssel in der Sitzung (live_status meldet den Stand)."""
    if not (load_settings().get("stoffsim") and state.get("daz_pose")):
        state["stoffsim_key"] = None
        return None
    # was die Rechnung ändert: die Sim-Regler, der Abstand und die eigenen Formen – nicht Farbe und Glanz
    stuecke = {}
    for rel, w in (stoff or {}).items():
        teil = {f: w[f] for f in ("sim", "abstand", "formen") if w.get(f)}
        if teil:
            stuecke[rel] = teil
    try:
        zeit = os.path.getmtime(state["blend"])
    except OSError:
        zeit = 0
    key = hashlib.sha1(json.dumps([STOFFSIM_VERSION, state["blend"], zeit, state["daz_pose"],
                                   sorted(state.get("ausblenden") or []), stuecke],
                                  sort_keys=True).encode()).hexdigest()[:24]
    state["stoffsim_key"] = key
    state["stoffsim_angewendet"] = None
    datei = stoffsim_datei(key)
    if os.path.isfile(datei):
        try:
            os.utime(datei)  # zuletzt gebraucht: bleibt beim Aufräumen
        except OSError:
            pass
        state["stoffsim_angewendet"] = key
        return datei
    grob = stoffsim_datei(key + STOFFSIM_GROB)
    if os.path.isfile(grob):  # die volle Rechnung kommt noch (unten gestartet, falls nicht schon)
        state["stoffsim_angewendet"] = key + STOFFSIM_GROB
    with stoffsim_lock:
        if key not in stoffsim_jobs:
            stoffsim_jobs[key] = {"status": "laeuft", "start": time.time()}
            auftrag = {"daz_pose": state["daz_pose"], "ausblenden": state.get("ausblenden") or [],
                       "stoffsim_werte": {r: w["sim"] for r, w in stuecke.items() if isinstance(w.get("sim"), dict)}}
            threading.Thread(target=stoffsim_rechnen, args=(key, state["blend"], auftrag), daemon=True).start()
    return grob if state["stoffsim_angewendet"] else None


# --- Shot-Planer „Speed“ (08.12.2026) -------------------------------------------------------------------------
# Die Figur EINMAL als GLB (blender/modell_aufnahmen.py „glb“: Pose und Modifier angewandt, vereinfacht, ohne
# Materialien), daneben ein JSON mit unten/oben/vorne und den Zielpunkten – der Browser zeichnet sie mit three.js und
# stellt die Kamera wie kamera_setzen. Ein eigener Blender auf der CPU (nice, llvmpipe, 4 Kerne – keine Grafikkarte,
# kein Platz in der Warteschlange), wie die Stoffsimulation. Zwischenspeicher: output/studio/glb/<Hash der Angaben>.
GLB_OUT = os.path.join(OUTPUT_DIR, "studio", "glb")
GLB_VERSION = 1  # bei Änderungen am Export hochzählen: alte Dateien gelten dann nicht mehr
GLB_BEHALTEN = 16  # so viele Figuren bleiben, die ältesten fliegen raus
glb_jobs = {}  # Schlüssel → {"status": "laeuft" | "fehler", "text", "start"}
glb_lock = threading.Lock()
glb_platz = threading.Semaphore(1)  # nur ein Export zugleich


def modell_glb(data):
    """POST /local/modell-glb {pfad, blend, ausblenden, pose, daz_pose, mimik} (wie der Live-Start) → fertig:
    {"status": "fertig", "glb": URL, "info": URL}; sonst {"status": "laeuft"} – das Studio fragt dann wieder (der
    Export startet beim ersten Mal) – oder {"status": "fehler", "text"} (beim nächsten Aufruf neuer Versuch)."""
    _, blend, _ = modell_quelle(data.get("pfad"), data.get("blend"))
    blend, ersatz_aus = modell_ersatz(blend)
    if not shutil.which("blender"):
        raise ValueError("Blender ist auf diesem PC nicht installiert.")
    auftrag = {"ausblenden": sorted({m for n in (data.get("ausblenden") or []) if isinstance(n, str)
                                     for m in ersatz_aus.get(n, [n])})[:200],
               **({"pose": "locker"} if data.get("pose") == "locker" else {}),
               **({"daz_pose": data["daz_pose"]} if daz_pose_erlaubt(data.get("daz_pose")) else {}),
               **({"mimik": data["mimik"]} if daz_mimik_erlaubt(data.get("mimik")) else {})}
    info = os.stat(blend)
    key = hashlib.sha1(json.dumps([GLB_VERSION, blend, info.st_mtime_ns, info.st_size,
                                   os.path.getmtime(MODELL_SKRIPT), auftrag], sort_keys=True).encode()).hexdigest()[:20]
    ordner = os.path.join(GLB_OUT, key)
    glb, info_json = os.path.join(ordner, "figur.glb"), os.path.join(ordner, "figur.json")
    if os.path.isfile(glb) and os.path.isfile(info_json):
        try:
            os.utime(ordner)  # zuletzt gebraucht: bleibt beim Aufräumen
        except OSError:
            pass
        rel = os.path.relpath(ordner, OUTPUT_DIR)
        stand = int(os.path.getmtime(glb))
        return {"status": "fertig", "schluessel": key,
                "glb": file_url({"subfolder": rel, "filename": "figur.glb"}) + f"?v={stand}",
                "info": file_url({"subfolder": rel, "filename": "figur.json"}) + f"?v={stand}"}
    with glb_lock:
        job = glb_jobs.get(key)
        if job and job["status"] == "fehler":
            glb_jobs.pop(key, None)  # der Fehler wird einmal gemeldet, danach ein neuer Versuch
            return {"status": "fehler", "text": job["text"]}
        if not job:
            glb_jobs[key] = {"status": "laeuft", "start": time.time()}
            threading.Thread(target=glb_rechnen, args=(key, blend, auftrag), daemon=True).start()
    return {"status": "laeuft", "schluessel": key,
            "sekunden": round(time.time() - glb_jobs.get(key, {}).get("start", time.time()), 1)}


def glb_rechnen(key, blend, auftrag):
    """Thread: ein CPU-Blender exportiert die Figur; Fehler bleiben ein Hinweis für das Studio."""
    with glb_platz:
        ordner = os.path.join(GLB_OUT, key)
        teil = ordner + ".teil"
        shutil.rmtree(teil, ignore_errors=True)
        os.makedirs(teil, exist_ok=True)
        auftrag_datei = os.path.join(teil, "auftrag.json")
        write_json(auftrag_datei, dict(auftrag, ziel=os.path.join(teil, "figur.glb"),
                                       info=os.path.join(teil, "figur.json")))
        text = None
        try:
            env = dict(modell_env(), LIBGL_ALWAYS_SOFTWARE="1", GALLIUM_DRIVER="llvmpipe")
            with open(os.path.join(teil, "protokoll.txt"), "w") as protokoll:
                proc = subprocess.run(["nice", "-n", "10", shutil.which("blender"), "-b", blend, "--gpu-backend",
                                       "opengl", "-t", "4", "--python-exit-code", "1", "--python", MODELL_SKRIPT,
                                       "--", "glb", auftrag_datei], cwd=teil, env=env, stdin=subprocess.DEVNULL,
                                      stdout=protokoll, stderr=subprocess.STDOUT, timeout=600)
            if proc.returncode != 0 or not os.path.isfile(os.path.join(teil, "figur.glb")):
                with open(os.path.join(teil, "protokoll.txt")) as fh:
                    zeilen = [z for z in fh.read().splitlines() if z.startswith("FEHLER ")]
                try:
                    text = json.loads(zeilen[-1][7:]).get("text") if zeilen else None
                except ValueError:
                    text = None
                text = f"Blender konnte die Figur nicht als 3D-Datei speichern: {text or 'kein Ergebnis'}"[:300]
            else:
                shutil.rmtree(ordner, ignore_errors=True)
                os.replace(teil, ordner)
        except subprocess.TimeoutExpired:
            text = "Blender hat zu lange für die 3D-Datei gebraucht (über 10 Minuten)."
        except (OSError, subprocess.SubprocessError) as err:
            text = f"Die 3D-Datei ging nicht: {err}"[:300]
        with glb_lock:
            if text:
                glb_jobs[key] = {"status": "fehler", "text": text, "start": time.time()}
            else:
                glb_jobs.pop(key, None)
        try:  # aufräumen: nur die zuletzt gebrauchten Figuren bleiben
            alle = sorted((os.path.join(GLB_OUT, d) for d in os.listdir(GLB_OUT) if not d.endswith(".teil")),
                          key=os.path.getmtime, reverse=True)
            for alt in alle[GLB_BEHALTEN:]:
                shutil.rmtree(alt, ignore_errors=True)
        except OSError:
            pass


def live_starten(data):
    _, blend, _ = modell_quelle(data.get("pfad"), data.get("blend"))
    blend, ersatz_aus = modell_ersatz(blend)
    for alt, st in list(live_sitzungen.items()):  # vergessene Sitzungen (älter als eine Stunde) vergessen
        if st["status"] in ("ende", "fehler") and time.time() - st["start"] > 3600:
            live_sitzungen.pop(alt, None)
    sid = str(uuid.uuid4())
    out = os.path.join(MODELL_OUT, "live", sid)
    os.makedirs(out, exist_ok=True)
    start = {"ordner": out, "gpu": True, "hintergrund": "grau",
             "ausblenden": [m for n in (data.get("ausblenden") or []) if isinstance(n, str)
                            for m in ersatz_aus.get(n, [n])][:200],
             **({"pose": "locker"} if data.get("pose") == "locker" else {}),
             **({"daz_pose": data["daz_pose"]} if daz_pose_erlaubt(data.get("daz_pose")) else {}),
             **({"mimik": data["mimik"]} if daz_mimik_erlaubt(data.get("mimik")) else {})}
    farben = data.get("farben")
    if isinstance(farben, dict):
        farben = {str(k)[:200]: str(v).lower() for k, v in list(farben.items())[:50]
                  if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v)}
        if farben:
            start["farben"] = farben
    write_json(os.path.join(out, "start.json"), start)
    live_sitzungen[sid] = {"status": "wartet", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                           "zuletzt": time.time(), "auftrag": None, "nummer": 0, "rendert": None, "bild": None,
                           "fehler": None, "ende": False, "bedingung": threading.Condition(),
                           # Stoffsimulation (Runde 6): was die Sitzung braucht, um das Ergebnis zu bestellen
                           "blend": blend, "daz_pose": start.get("daz_pose"), "ausblenden": start["ausblenden"],
                           "stoffsim_key": None}
    with render_lock:
        render_queue.append({"id": sid, "model": "live-blender", "body": {},
                             "run": lambda _job: live_laufen(sid, blend, out)})
        render_lock.notify_all()
    return sid


def live_sitzung(sid):
    state = live_sitzungen.get(sid)
    if not state:
        raise ValueError("Diese Live-Sitzung kennt die Brücke nicht (mehr).")
    return state


def live_bild(sid, data):
    """Ein Bild bestellen: {lichter, licht: stufe1–4, ansicht, groesse: [b, h], samples} – ein neueres ersetzt ein
    noch nicht begonnenes."""
    state = live_sitzung(sid)
    if state["status"] in ("ende", "fehler"):
        raise ValueError("Die Live-Sitzung ist zu Ende – bitte eine neue starten.")
    groesse = data.get("groesse") or [640, 512]
    try:
        b, h = (int(x) for x in groesse[:2])
    except (TypeError, ValueError):
        raise ValueError("Die Größe muss aus zwei Zahlen bestehen.")
    if not (64 <= b <= 2048 and 64 <= h <= 2048):
        raise ValueError("Live-Größe: jede Seite 64 bis 2048 Pixel.")
    # „studio“: das Studiolicht der fertigen Shots (Shot-Planer „Licht“, 08.12.2026)
    licht = data.get("licht") if data.get("licht") in ("stufe1", "stufe2", "stufe3", "stufe4", "studio") else "stufe1"
    auftrag = {"licht": licht, "aufloesung": [b // 8 * 8, h // 8 * 8],
               "samples": max(1, min(64, int(data.get("samples") or 12))),
               "ansicht": data.get("ansicht") if data.get("ansicht") in LIVE_ANSICHTEN else "textur"}
    lichter = lichter_lesen(data.get("lichter"))
    if lichter:
        auftrag["lichter"] = lichter
    if data.get("teile"):  # danach jede Lampe einzeln: die Helligkeit mischt das Studio selbst (live_teile)
        auftrag["teile"] = True
    # Kleiderschrank (K3, 21.11.2026): Kamera auf die ganze Figur oder nah auf ein Stück (gedreht) und die Stoff-Regler
    # je Stück – Blender prüft die Werte selbst noch einmal (blender/daz/daz_stoff.py)
    kamera = data.get("kamera")
    if isinstance(kamera, dict) and kamera.get("art") in ("ganz", "teil"):
        try:
            drehung = round(float(kamera.get("drehung") or 0) % 360, 1)
        except (TypeError, ValueError):
            drehung = 0.0
        auftrag["kamera"] = {"art": kamera["art"], "drehung": drehung,
                             **({"teil": str(kamera.get("teil"))[:400]} if kamera["art"] == "teil" else {})}
    elif isinstance(kamera, dict) and kamera.get("art") == "shot":
        # Shot-Planer (08.12.2026): freie Kamera wie eine Aufnahme der Studio-Reihen – winkel 0–360 (0 = von vorne),
        # neigung −89..89, rahmen [von, bis] als Anteil der Figurhöhe, brennweite 10–300 mm, ziel Hand/Fuß
        try:
            winkel = float(kamera.get("winkel") or 0)
        except (TypeError, ValueError):
            winkel = float("nan")
        if not 0 <= winkel <= 360:
            raise ValueError("Shot-Kamera: winkel muss zwischen 0 und 360 Grad liegen.")
        rahmen = kamera.get("rahmen")
        try:
            von, bis = (float(x) for x in rahmen)
        except (TypeError, ValueError):
            raise ValueError("Shot-Kamera: rahmen muss aus zwei Zahlen [von, bis] bestehen.")
        if not (-0.1 <= von < bis <= 1.1):
            raise ValueError("Shot-Kamera: rahmen von < bis, beide zwischen -0,1 und 1,1.")
        if kamera.get("ziel") not in (None, "") and kamera.get("ziel") not in MODELL_ZIELE:
            raise ValueError("Shot-Kamera: unbekanntes ziel.")
        werte = modell_reihe_werte({"rahmen": [von, bis], "neigung": kamera.get("neigung") or 0,
                                    "brennweite": kamera.get("brennweite") or 50, "ziel": kamera.get("ziel"),
                                    "fahrt": kamera.get("fahrt")})
        if "rahmen" not in werte or "neigung" not in werte:
            raise ValueError("Shot-Kamera: neigung −89 bis 89 Grad, rahmen mindestens 0,02 hoch.")
        if not (10 <= werte.get("brennweite", 0) <= 300):
            raise ValueError("Shot-Kamera: brennweite 10 bis 300 mm.")
        auftrag["kamera"] = {"art": "shot", "winkel": round(winkel % 360, 2), **werte}
    stoff = data.get("stoff")
    if isinstance(stoff, dict) and len(json.dumps(stoff)) <= 20000:
        auftrag["stoff"] = {str(k)[:400]: v for k, v in list(stoff.items())[:40] if isinstance(v, dict)}
        # Stoffsimulation (Runde 6, 26.11.2026): mit DAZ-Pose und Schalter „an“ rechnet ein CPU-Blender das Ergebnis
        # einmal im Hintergrund; ist es fertig, bekommt das Live-Bild es als Netz, bis dahin die Kleidung wie bisher
        netz = stoffsim_live(state, auftrag["stoff"])
        if netz:
            auftrag["stoffsim_netz"] = netz
        auftrag["stoff"] = {k: {f: x for f, x in v.items() if f != "sim"} for k, v in auftrag["stoff"].items()}
    else:
        state["stoffsim_key"] = None
    with state["bedingung"]:
        state["nummer"] += 1
        auftrag["nummer"] = state["nummer"]
        state["auftrag"] = auftrag
        state["zuletzt"] = time.time()
        state["bedingung"].notify_all()
    return {"nummer": auftrag["nummer"],
            **({"stoffsim_netz": state.get("stoffsim_angewendet") or state["stoffsim_key"]}
               if auftrag.get("stoffsim_netz") else {})}


def live_ende(sid):
    state = live_sitzungen.get(sid)
    if not state:
        return
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != sid]
    with state["bedingung"]:
        state["ende"] = True
        state["bedingung"].notify_all()
    if state["status"] == "wartet":
        state.update(status="ende", schritt="beendet", grund="beendet")


def live_status(sid):
    state = live_sitzung(sid)
    answer = {k: state[k] for k in ("status", "schritt", "bild", "teile", "fehler", "geraet", "grund", "nummer",
                                    "fortschritt")
              if state.get(k) is not None}
    if state["status"] == "wartet":
        with render_lock:
            place = next((i for i, job in enumerate(render_queue) if job["id"] == sid), None)
        if place:
            answer["schritt"] = f"wartet auf die Grafikkarte (Platz {place + 1})"
    sim = stoffsim_stand(state.get("stoffsim_key"))
    if sim:
        answer["stoffsim"] = sim
    return answer


def live_laufen(sid, blend, out):
    state = live_sitzungen.get(sid)
    if not state or state["ende"]:
        return
    bedingung = state["bedingung"]
    free_comfy_vram()  # ComfyUI ruht (Warteschlange) – die Figur braucht den Grafikspeicher
    state.update(status="startet", schritt="Blender öffnet das Modell")
    proc = subprocess.Popen([shutil.which("blender"), "-b", blend, "--python-exit-code", "1", "--python",
                             MODELL_SKRIPT, "--", "live", os.path.join(out, "start.json")],
                            cwd=out, env=modell_env(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, bufsize=1)
    state["prozess"] = proc
    rel = os.path.relpath(out, OUTPUT_DIR)

    def lesen():
        with open(os.path.join(out, "protokoll.txt"), "w") as protocol:
            for line in proc.stdout:
                protocol.write(line)
                protocol.flush()
                try:
                    if line.startswith("BEREIT"):
                        state.update(status="bereit", schritt="bereit", geraet=line[6:].strip())
                    elif line.startswith("BILD "):
                        b = json.loads(line[5:])
                        with bedingung:
                            state["bild"] = {"nummer": b["nummer"], "sekunden": b["sekunden"],
                                             "url": file_url({"subfolder": rel,
                                                              "filename": os.path.basename(b["datei"])}),
                                             **({"hinweis": str(b["hinweis"])[:300]} if b.get("hinweis") else {})}
                            state["rendert"] = None
                            state["fortschritt"] = None
                            bedingung.notify_all()
                    elif line.startswith("FORTSCHRITT "):  # „7 von 16“ unter dem Kreis im Studio (21.11.2026)
                        f = json.loads(line[12:])
                        state["fortschritt"] = {"nummer": int(f.get("nummer") or 0), "x": int(f.get("x") or 0),
                                                "y": int(f.get("y") or 0),
                                                **({"je": float(f["je"])} if f.get("je") else {})}
                    elif line.startswith("TEILE "):
                        t = json.loads(line[6:])
                        with bedingung:
                            state["teile"] = {"nummer": t["nummer"], "hell": t.get("hell") or {},
                                              "kopf": t.get("kopf", 2), "sekunden": t.get("sekunden"),
                                              "urls": {teil: file_url({"subfolder": rel,
                                                                       "filename": os.path.basename(datei)})
                                                       for teil, datei in t["dateien"].items()}}
                    elif line.startswith("FEHLER "):
                        f = json.loads(line[7:])
                        with bedingung:
                            state["fehler"] = {"nummer": f.get("nummer"), "text": str(f.get("text"))[:300]}
                            state["rendert"] = None
                            bedingung.notify_all()
                except (ValueError, KeyError):
                    pass
        with bedingung:
            state["prozess_ende"] = True
            bedingung.notify_all()

    threading.Thread(target=lesen, daemon=True).start()
    grund = "beendet"
    try:
        with bedingung:
            while True:
                if state["ende"]:
                    break
                if state.get("prozess_ende"):
                    grund = "blender"
                    break
                if state["auftrag"] and state["rendert"] is None:
                    auftrag, state["auftrag"] = state["auftrag"], None
                    state["rendert"] = auftrag["nummer"]
                    if state["status"] == "bereit":
                        state["schritt"] = "rendert"
                    proc.stdin.write(json.dumps(auftrag) + "\n")
                    proc.stdin.flush()
                    continue
                if state["rendert"] is None and state["status"] == "bereit":
                    if time.time() - state["zuletzt"] > LIVE_LEERLAUF:
                        grund = "leerlauf"
                        break
                    with render_lock:
                        andere = bool(render_queue)
                    if andere:  # ein anderer Auftrag wartet: die Karte ist für ihn
                        grund = "andere"
                        break
                bedingung.wait(0.5)
    except (OSError, ValueError) as err:
        state["fehler"] = {"nummer": None, "text": str(err)[:300]}
        grund = "blender"
    finally:
        try:
            proc.stdin.write(json.dumps({"ende": True}) + "\n")
            proc.stdin.flush()
            proc.stdin.close()
        except (OSError, ValueError):
            pass
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            proc.kill()
        if grund == "blender" and proc.returncode not in (0, None):
            state.update(status="fehler", schritt="Blender ist gescheitert (Einzelheiten in protokoll.txt)",
                         grund=grund)
        else:
            state.update(status="ende", schritt="beendet", grund=grund)


# --- 3D: Bild zu 3D-Objekt (TRELLIS.2), Bewegung aus Video (SAM 3D Body), Blender-Chat -------------------
# TRELLIS.2 (Microsoft, MIT) und SAM 3D Body (Meta, SAM-Lizenz) laufen fest eingebaut in ComfyUI, ohne
# CUDA-Sonderteile – also auch auf der AMD-Karte. Ergebnisse: GLB (Objekt mit Texturen, animierte Figur) und
# BVH (Bewegung) unter Ergebnisse/KI-3D; ein Vorschaubild rendert Blender im Hintergrund. Der Blender-Chat
# lässt ein Sprachmodell aus Ollama Python für Blender schreiben und schickt es an das Add-on
# blender/ki_studio_blender.py im offenen Blender (nur 127.0.0.1, mit Schlüssel).

THREED_OUT = os.path.join(OUTPUT_DIR, "studio", "3d")
# Ablage unter Ergebnisse: kind_folder("3d") – Ergebnisse/KI-3D oder der eigene Speicherort
BLENDER_DIR = os.path.join(STUDIO_DIR, "blender")
BLENDER_ADDON = os.path.join(BLENDER_DIR, "ki_studio_blender.py")
BLENDER_PREVIEW = os.path.join(BLENDER_DIR, "vorschau.py")
BLENDER_TURN = os.path.join(BLENDER_DIR, "drehung.py")
BLENDER_UV = os.path.join(BLENDER_DIR, "uv_aufraeumen.py")
BLENDER_TOKEN = os.path.join(BLENDER_DIR, "schluessel.txt")
BLENDER_SZENE = os.path.join(BLENDER_DIR, "szene.py")
SZENEN_DIR = os.path.join(THREED_OUT, "szenen")
BLENDER_PORT = 9877
TRELLIS_UNET = next((name for name in ("trellis_2_int8_convrot.safetensors", "trellis_2_bf16.safetensors")
                     if os.path.exists(os.path.join(COMFY_DIR, "models", "diffusion_models", name))),
                    "trellis_2_int8_convrot.safetensors")  # kiste hat die bf16-Fassung
TRELLIS = {"unet": TRELLIS_UNET, "form_vae": "trellis_2_shape_vae_bf16.safetensors",
           "textur_vae": "trellis_2_texture_vae_bf16.safetensors", "sehen": "dino_v3_vit_l.safetensors",
           "freisteller": "birefnet.safetensors"}
BODY = {"modell": "sam_3d_body_dinov3_bf16.safetensors", "moge": "moge_2_vitl_normal_fp16.safetensors",
        "finder": "rt_detr_v4-x-hgnet_fp32.safetensors"}
# Schnell: Form direkt aus der ersten Stufe; Fein: Form auf 1024 nach oben gerechnet, feineres Netz
THREED_QUALITY = {"schnell": {"hoch": None, "netz": 512, "flaechen": 300_000},
                  "fein": {"hoch": 1024, "netz": 768, "flaechen": 600_000}}
threed_jobs = {}
blender_chat_state = {"laeuft": False, "schritt": "", "projekt": None, "abbrechen": threading.Event(), "auftrag": None}
blender_chat_lock = threading.Lock()


def threed_options(data):
    art = "bewegung" if data.get("art") == "bewegung" else "objekt"
    options = {"art": art, "seed": random.randint(0, 2**31),
               "qualitaet": data.get("qualitaet") if data.get("qualitaet") in THREED_QUALITY else "schnell",
               "dauer": clamp_number(data.get("dauer"), 2, 20, 10),
               "uv": data.get("uv_aufraeumen") is True and art == "objekt" and bool(shutil.which("blender")),
               "drehung": data.get("drehung") is True and art == "objekt" and bool(shutil.which("blender"))}
    key = "video_url" if art == "bewegung" else "bild_url"
    path = url_to_path(data.get(key))
    if not path:
        raise ValueError("Bitte füge zuerst ein Video mit einer Person hinzu." if art == "bewegung"
                         else "Bitte füge zuerst ein Bild hinzu – am besten ein Objekt oder eine Figur, frei stehend.")
    options["quelle"] = path
    options["quelle_url"] = data.get(key)
    options["name"] = safe_name(data.get("name") or os.path.splitext(os.path.basename(path))[0], 50) or "3D"
    return options


def trellis_workflow(options):
    require_files([("diffusion_models", TRELLIS["unet"]), ("vae", TRELLIS["form_vae"]), ("vae", TRELLIS["textur_vae"]),
                   ("clip_vision", TRELLIS["sehen"]), ("background_removal", TRELLIS["freisteller"])], "Bild zu 3D")
    quality = THREED_QUALITY[options["qualitaet"]]
    seed = options["seed"]

    def sampler(model, stage, steps, cfg, scheduler="normal"):
        return {"class_type": "KSampler", "inputs": {"model": model, "seed": seed, "steps": steps, "cfg": cfg,
                                                     "sampler_name": "euler", "scheduler": scheduler,
                                                     "positive": [stage, 0], "negative": [stage, 1],
                                                     "latent_image": [stage, 2], "denoise": 1.0}}
    g = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": TRELLIS["unet"], "weight_dtype": "default"}},
        "form_vae": {"class_type": "VAELoader", "inputs": {"vae_name": TRELLIS["form_vae"]}},
        "textur_vae": {"class_type": "VAELoader", "inputs": {"vae_name": TRELLIS["textur_vae"]}},
        "sehen": {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": TRELLIS["sehen"]}},
        "freisteller": {"class_type": "LoadBackgroundRemovalModel",
                        "inputs": {"bg_removal_name": TRELLIS["freisteller"]}},
        "bild": {"class_type": "LoadImage", "inputs": {"image": upload_file(options["quelle"], False)}},
        "maske": {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["freisteller", 0],
                                                               "image": ["bild", 0]}},
        "zuschnitt": {"class_type": "ImageCropToMask", "inputs": {"images": ["bild", 0], "masks": ["maske", 0],
                                                                  "width": 1024, "height": 1024, "pad_factor": 1.1,
                                                                  "grow_mask": 0, "background": "#000000"}},
        "bedingung": {"class_type": "Trellis2Conditioning", "inputs": {"clip_vision_model": ["sehen", 0],
                                                                       "image": ["zuschnitt", 0]}},
        # 1. grobe Struktur (Voxel) – mit den CFG-Einstellungen der Original-Pipeline
        "cfg_struktur": {"class_type": "CFGOverride", "inputs": {"model": ["unet", 0], "cfg": 1.0,
                                                                 "start_percent": 0.667, "end_percent": 1.0}},
        "rescale_struktur": {"class_type": "RescaleCFG", "inputs": {"model": ["cfg_struktur", 0], "multiplier": 0.7}},
        "shift": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["rescale_struktur", 0], "shift": 5.0}},
        "leer": {"class_type": "EmptyTrellis2LatentStructure", "inputs": {"batch_size": 1}},
        "struktur": {"class_type": "KSampler", "inputs": {"model": ["shift", 0], "seed": seed, "steps": 12, "cfg": 7.5,
                                                          "sampler_name": "euler", "scheduler": "normal",
                                                          "positive": ["bedingung", 0], "negative": ["bedingung", 1],
                                                          "latent_image": ["leer", 0], "denoise": 1.0}},
        "voxel": {"class_type": "VaeDecodeStructureTrellis2", "inputs": {"samples": ["struktur", 0],
                                                                         "vae": ["form_vae", 0], "resolution": "32"}},
        # 2. Form
        "cfg_form": {"class_type": "CFGOverride", "inputs": {"model": ["unet", 0], "cfg": 1.0,
                                                             "start_percent": 0.769, "end_percent": 1.0}},
        "rescale_form": {"class_type": "RescaleCFG", "inputs": {"model": ["cfg_form", 0], "multiplier": 0.5}},
        "form_stufe": {"class_type": "Trellis2ShapeStage", "inputs": {"positive": ["bedingung", 0],
                                                                      "negative": ["bedingung", 1],
                                                                      "voxel": ["voxel", 0]}},
    }
    g["form"] = sampler(["rescale_form", 0], "form_stufe", 20, 7.5)
    shape, stage = ["form", 0], "form_stufe"
    if quality["hoch"]:
        g["fein_stufe"] = {"class_type": "Trellis2UpsampleStage", "inputs": {
            "positive": ["form_stufe", 0], "negative": ["form_stufe", 1], "shape_latent": ["form", 0],
            "vae": ["form_vae", 0], "target_resolution": quality["hoch"]}}
        g["fein"] = sampler(["rescale_form", 0], "fein_stufe", 12, 7.5, "simple")
        shape, stage = ["fein", 0], "fein_stufe"
    # 3. Farben (Textur-Voxel)
    g["netz"] = {"class_type": "VaeDecodeShapeTrellis", "inputs": {"samples": shape, "vae": ["form_vae", 0]}}
    g["textur_stufe"] = {"class_type": "Trellis2TextureStage", "inputs": {"positive": [stage, 0],
                                                                         "negative": [stage, 1], "shape_latent": shape}}
    g["textur"] = sampler(["unet", 0], "textur_stufe", 12, 1.0)
    g["farben"] = {"class_type": "VaeDecodeTextureTrellis", "inputs": {"samples": ["textur", 0], "vae": ["textur_vae", 0],
                                                                       "shape_subdivides": ["netz", 1]}}
    # 4. sauberes Netz, abwickeln, Texturen backen (Farbe, Metall, Rauheit, Schatten, Normalen)
    g["info"] = {"class_type": "GetMeshInfo", "inputs": {"mesh": ["netz", 0]}}
    g["neu"] = {"class_type": "RemeshMesh", "inputs": {
        "mesh": ["info", 0], "resolution": quality["netz"], "sign_mode": "solid", "sign_mode.fill": 20.0,
        "sign_mode.qef": False, "band": 1.0, "project_back": 0.0, "fix_poles": False, "smooth_iters": 20,
        "drop_small_components": 0.01, "precluster_max_verts": 20_000_000}}
    g["reduziert"] = {"class_type": "DecimateMesh", "inputs": {"mesh": ["neu", 0],
                                                               "target_face_count": quality["flaechen"],
                                                               "placement_mode": "midpoint"}}
    g["glatt"] = {"class_type": "MeshSmoothNormals", "inputs": {"mesh": ["reduziert", 0], "crease_angle": 180.0}}
    g["abgewickelt"] = {"class_type": "UnwrapMesh", "inputs": {"mesh": ["glatt", 0], "segmenter": "pec",
                                                               "resolution": 2048, "padding": 1,
                                                               "weld_distance": 0.0002}}
    g["backen"] = {"class_type": "BakeTextureFromVoxel", "inputs": {"mesh": ["abgewickelt", 0],
                                                                    "voxel_colors": ["farben", 0],
                                                                    "reference_mesh": ["netz", 0],
                                                                    "texture_size": 2048}}
    g["schatten"] = {"class_type": "BakeAmbientOcclusion", "inputs": {"low_poly": ["abgewickelt", 0],
                                                                      "high_poly": ["neu", 0], "resolution": 1024,
                                                                      "samples": 64, "max_distance": 0.71,
                                                                      "strength": 1.0, "bias": 0.01}}
    g["normalen"] = {"class_type": "BakeNormalMapFromMesh", "inputs": {"low_poly": ["abgewickelt", 0],
                                                                       "high_poly": ["neu", 0], "resolution": 2048,
                                                                       "cage_distance": 0.05, "ignore_backfaces": True}}
    g["texturiert"] = {"class_type": "ApplyTextureToMesh", "inputs": {
        "mesh": ["abgewickelt", 0], "base_color": ["backen", 0], "metallic": ["backen", 1],
        "roughness": ["backen", 2], "occlusion": ["schatten", 0], "normal_map": ["normalen", 0]}}
    g["fertig"] = {"class_type": "MeshSmoothNormals", "inputs": {"mesh": ["texturiert", 0], "crease_angle": 180.0}}
    g["speichern"] = {"class_type": "SaveGLB", "inputs": {"mesh": ["fertig", 0], "filename_prefix": "studio/3d/objekt"}}
    return g


def body_workflow(options):
    require_files([("detection", BODY["modell"]), ("geometry_estimation", BODY["moge"]),
                   ("diffusion_models", BODY["finder"])], "Bewegung aus Video")
    pose = ["ruhig", 0]
    model = ["koerper", 0]
    return {
        "video": {"class_type": "LoadVideo", "inputs": {"file": upload_file(options["quelle"], False)}},
        "ausschnitt": {"class_type": "Video Slice", "inputs": {"video": ["video", 0], "start_time": 0.0,
                                                               "duration": float(options["dauer"]),
                                                               "strict_duration": False}},
        "teile": {"class_type": "GetVideoComponents", "inputs": {"video": ["ausschnitt", 0]}},
        "finder": {"class_type": "UNETLoader", "inputs": {"unet_name": BODY["finder"], "weight_dtype": "default"}},
        "personen": {"class_type": "RTDETR_detect", "inputs": {"model": ["finder", 0], "image": ["teile", 0],
                                                               "threshold": 0.5, "class_name": "person",
                                                               "max_detections": 100}},
        # der Kamerawinkel ändert sich im Clip nicht: ihn aus dem ersten Bild schätzen reicht (statt aus allen)
        "erstes": {"class_type": "ImageFromBatch", "inputs": {"image": ["teile", 0], "batch_index": 0, "length": 1}},
        "moge": {"class_type": "LoadMoGeModel", "inputs": {"model_name": BODY["moge"]}},
        "tiefe": {"class_type": "MoGeInference", "inputs": {"moge_model": ["moge", 0], "image": ["erstes", 0],
                                                            "resolution_level": 9, "fov_x_degrees": 0.0,
                                                            "batch_size": 4, "force_projection": True,
                                                            "apply_mask": True, "refine_steps": 3}},
        "winkel": {"class_type": "MoGeGeometryToFOV", "inputs": {"moge_geometry": ["tiefe", 0], "axis": "vertical",
                                                                 "unit": "degrees"}},
        "koerper": {"class_type": "SAM3DBody_Loader", "inputs": {"model_file": BODY["modell"]}},
        "posen": {"class_type": "SAM3DBody_Predict", "inputs": {"sam3d_body_model": model, "image": ["teile", 0],
                                                                "run_hand_refinement": True, "fov": ["winkel", 0],
                                                                "batch_size": 32, "bboxes": ["personen", 0]}},
        "ruhig": {"class_type": "SAM3DBody_Smooth", "inputs": {"mhr_pose_data": ["posen", 0], "strength": 1.0,
                                                               "method": "gaussian", "window": 7,
                                                               "rotation_threshold_degrees": 15.0}},
        # BVH: das übliche Motion-Capture-Format (Blender: Datei › Importieren › BVH)
        "bvh": {"class_type": "BuildPoseFile", "inputs": {"pose_data": pose, "format": "bvh", "format.units": "cm",
                                                          "fps": ["teile", 2], "camera_translation": "centered",
                                                          "track_index": 0, "sam3d_body_model": model}},
        "bvh_speichern": {"class_type": "SaveGLB", "inputs": {"mesh": ["bvh", 0], "filename_prefix": "studio/3d/bewegung"}},
        # dieselbe Bewegung als animierte Figur (GLB mit Körper und Skelett)
        "figur": {"class_type": "BuildPoseFile", "inputs": {
            "pose_data": pose, "format": "glb", "format.mesh_style": "body_mesh",
            "format.mesh_style.bone_vis": "off", "format.mesh_style.shader": "default",
            "format.bone_smooth_window": 0, "fps": ["teile", 2], "camera_translation": "centered",
            "track_index": 0, "sam3d_body_model": model}},
        "figur_speichern": {"class_type": "SaveGLB", "inputs": {"mesh": ["figur", 0], "filename_prefix": "studio/3d/figur"}},
        # Vorschau: die erkannte Figur über dem Video
        "bilder": {"class_type": "SAM3DBody_Render", "inputs": {
            "pose_data": pose, "width": 0, "height": 0, "render_style": "mesh", "render_style.shader": "default",
            "render_style.opacity": 0.8, "render_style.person_palette_falloff": 0.6,
            "render_style.region": "full_body", "background": ["teile", 0]}},
        "clip": {"class_type": "CreateVideo", "inputs": {"images": ["bilder", 0], "fps": ["teile", 2]}},
        "clip_speichern": {"class_type": "SaveVideo", "inputs": {"video": ["clip", 0],
                                                                 "filename_prefix": "studio/3d/bewegung_vorschau",
                                                                 "format": "mp4"}},
    }


def enqueue_threed(data):
    options = threed_options(data)
    # die Modelldateien gleich prüfen, nicht erst, wenn der Auftrag in der Schlange dran ist
    require_files([("diffusion_models", TRELLIS["unet"])] if options["art"] == "objekt"
                  else [("detection", BODY["modell"])], "3D")
    request_id = str(uuid.uuid4())
    threed_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                               "art": options["art"]}
    with render_lock:
        render_queue.append({"id": request_id, "model": "3d", "body": {},
                             "run": lambda job: run_threed(job["id"], options)})
        render_lock.notify_all()
    return request_id


def saved_outputs(entry):
    """Alle Dateien, die ComfyUI für einen Auftrag gespeichert hat: [(Knoten, Pfad)]."""
    found = []
    for node, outputs in (entry.get("outputs") or {}).items():
        for items in outputs.values():
            for item in items if isinstance(items, list) else []:
                if isinstance(item, dict) and item.get("filename") and item.get("type", "output") == "output":
                    found.append((node, os.path.join(OUTPUT_DIR, item.get("subfolder") or "", item["filename"])))
    return found


def blender_job(state, args, timeout):
    """Blender für einen 3D-Auftrag starten und abwarten (wie subprocess.run). Der Prozess steht so lange in
    state["blender"]: cancel_threed beendet genau diesen Prozess, statt bis zu 13 Minuten auf das Ende zu warten."""
    # mit der lesbaren OCIO-Kopie (siehe garment3d_blender), sonst fehlt dem Studiolicht AgX
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                            text=True, errors="replace",
                            env=dict(os.environ, OCIO=os.path.join(GARMENT3D_DIR, "ocio", "config.ocio")))
    state["blender"] = proc
    try:
        out, _ = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.communicate()
        raise
    finally:
        state.pop("blender", None)
    return subprocess.CompletedProcess(args, proc.returncode, out or "", "")


def render_preview(model_path, image_path, state):
    """Vorschaubild mit Blender im Hintergrund – fehlt Blender oder klappt es nicht, gibt es eben keins."""
    blender = shutil.which("blender")
    if not blender:
        return False
    try:
        blender_job(state, [blender, "-b", "--factory-startup", "--python", BLENDER_PREVIEW, "--", model_path,
                            image_path], timeout=180)
    except (OSError, subprocess.SubprocessError):
        return False
    return os.path.exists(image_path)


def render_turntable(model_path, video_path, state):
    """Schalter „360°-Vorschau“: Blender (blender/drehung.py) dreht das Modell einmal ganz herum, ffmpeg macht
    daraus ein MP4 in Schleife. Gibt Punkte und Flächen des Modells zurück; ValueError, wenn es scheitert."""
    with tempfile.TemporaryDirectory() as tmp:
        done = blender_job(state, [shutil.which("blender") or "blender", "-b", "--factory-startup", "--python",
                                   BLENDER_TURN, "--", model_path, tmp, "96"], timeout=600)
        werte = next((json.loads(l[6:]) for l in done.stdout.splitlines() if l.startswith("WERTE ")), None)
        if not os.path.exists(os.path.join(tmp, "0096.png")) or werte is None:
            raise ValueError("Blender hat die Drehung nicht gerendert.")
        enc = subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "24", "-i", os.path.join(tmp, "%04d.png"),
                              "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart",
                              video_path], capture_output=True, text=True, timeout=300)
        if enc.returncode != 0 or not os.path.exists(video_path):
            raise ValueError("ffmpeg konnte das Drehvideo nicht schreiben.")
    return werte


def run_threed(request_id, options):
    state = threed_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    try:
        free_ollama_vram()
        comfy("POST", "/free", {"unload_models": True, "free_memory": True})
        graph = trellis_workflow(options) if options["art"] == "objekt" else body_workflow(options)
        names = list(graph)
        workflow = numbered(graph)
        state["schritt"] = ("baut Form und Texturen" if options["art"] == "objekt"
                            else "erkennt die Bewegung Bild für Bild")
        prompt_id = comfy("POST", "/prompt", {"prompt": workflow})["prompt_id"]
        state["prompt"] = prompt_id
        silent_since, lost = None, [0]
        while True:
            try:
                entry = comfy_entry(prompt_id, lost)
                silent_since = None
            except ComfyDown:
                # unter Volllast antwortet ComfyUI manchmal länger nicht (wie im render_worker): erst nach 5 Minuten
                silent_since = silent_since or time.time()
                if time.time() - silent_since > 300:
                    raise
                time.sleep(2)
                continue
            if entry:
                break
            if request_id in canceled:
                comfy("POST", "/interrupt", {})
            time.sleep(1)
        state.pop("prompt", None)  # ComfyUI ist fertig: ein Abbruch trifft ab jetzt nur noch Blender
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
            return
        if (entry.get("status") or {}).get("status_str") != "success":
            messages = (entry.get("status") or {}).get("messages", [])
            detail = next((m[1].get("exception_message") for m in messages if m[0] == "execution_error"), None)
            if detail and "out of memory" in detail.lower():
                detail = ("Der Grafikspeicher hat nicht gereicht. Mit „Schnell“ statt „Fein“ oder einem anderen Bild "
                          "nochmal versuchen – und Programme schließen, die die Grafikkarte nutzen.")
            raise ValueError(f"ComfyUI-Fehler: {(detail or 'unbekannt').strip()[:400]}")
        by_name = {names[int(node) - 1]: path for node, path in saved_outputs(entry) if node.isdigit()}
        stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
        os.makedirs(THREED_OUT, exist_ok=True)
        files = {}
        wanted = ({"speichern": ("modell", ".glb")} if options["art"] == "objekt" else
                  {"bvh_speichern": ("bewegung", ".bvh"), "figur_speichern": ("modell", ".glb"),
                   "clip_speichern": ("video", ".mp4")})
        for node, (key, ext) in wanted.items():
            if node in by_name and os.path.exists(by_name[node]):
                target = os.path.join(THREED_OUT, f"{stamp}_{key}{ext}")
                shutil.move(by_name[node], target)
                files[key] = target
        if "modell" not in files and "bewegung" not in files:
            raise ValueError("ComfyUI hat keine 3D-Datei gespeichert.")

        def abgebrochen():
            """Während Vorschau oder Drehung abgebrochen: nichts ablegen, die halben Dateien wegräumen."""
            if request_id not in canceled:
                return False
            for path in list(files.values()) + [os.path.join(THREED_OUT, f"{stamp}_{k}") for k in
                                                ("vorschau.png", "drehung.mp4")]:
                if os.path.exists(path):
                    os.remove(path)
            state.update(status="canceled", schritt="abgebrochen")
            return True

        if options["art"] == "objekt":
            state["schritt"] = "rendert ein Vorschaubild in Blender"
            preview = os.path.join(THREED_OUT, f"{stamp}_vorschau.png")
            if render_preview(files["modell"], preview, state):
                files["vorschau"] = preview
        if abgebrochen():
            return
        extra = {}
        if options.get("drehung") and "modell" in files:
            # die Drehung gehört zum Ergebnis; scheitert sie, ist das Objekt trotzdem fertig – nur ein Hinweis
            state["schritt"] = "rendert die 360°-Vorschau in Blender"
            turn_start = time.time()
            turn = os.path.join(THREED_OUT, f"{stamp}_drehung.mp4")
            try:
                extra = render_turntable(files["modell"], turn, state)
                files["drehung"] = turn
                extra["drehung_sekunden"] = round(time.time() - turn_start)
            except (ValueError, OSError, subprocess.SubprocessError) as error:
                state["hinweis"] = f"Das 3D-Objekt ist fertig, die 360°-Vorschau aber nicht: {error}"
            if abgebrochen():
                return
        os.makedirs(kind_folder("3d"), exist_ok=True)
        title = f"{stamp[:16].replace('_', ' ')} {options['name']}"
        ablage = {}
        for key, path in files.items():
            if key in ("modell", "bewegung", "video", "drehung"):
                suffix = {"modell": "" if options["art"] == "objekt" else " Figur", "bewegung": " Bewegung",
                          "video": " Vorschau", "drehung": " Drehung"}[key]
                ablage[key] = os.path.join(kind_folder("3d"), f"{title}{suffix}{os.path.splitext(path)[1]}")
                ablage[key] = publish(path, ablage[key])
        newest_first(kind_folder("3d"))
        record = {"id": stamp, "art": options["art"], "erstellt": time.time(), "name": options["name"],
                  "qualitaet": options["qualitaet"], "rechenzeit": round(time.time() - state["start"]),
                  "dateien": {k: os.path.basename(v) for k, v in files.items()}, "ablage": ablage,
                  "quelle_url": options["quelle_url"], "seed": options["seed"], **extra,
                  # die Schalter, mit denen es gemacht wurde – für „Settings übernehmen“ und die Details
                  "uv_automatisch": bool(options.get("uv")), "drehung_an": bool(options.get("drehung")),
                  "dauer": options["dauer"] if options["art"] == "bewegung" else None}
        write_json(os.path.join(THREED_OUT, f"{stamp}.json"), record)
        if options.get("uv") and options["art"] == "objekt":
            # Schalter „UV aufräumen“: gleich im Anschluss, die Grafikkarte bleibt dafür belegt. Scheitert es,
            # ist das Objekt trotzdem fertig – dann nur ein Hinweis.
            state.pop("prompt", None)
            try:
                record = uv_aufraeumen(request_id, stamp)
            except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
                state["hinweis"] = f"Das 3D-Objekt ist fertig, UV aufräumen aber nicht: {error}"
        state.update(status="completed", schritt="fertig", ergebnis=threed_entry(record))
        naming_queue.put(("3d", stamp))
    except (ValueError, OSError, KeyError, subprocess.SubprocessError, ComfyDown) as error:
        state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error) or type(error).__name__)


def threed_entry(record):
    links = {key: pattern_link(os.path.join(THREED_OUT, name)) for key, name in record.get("dateien", {}).items()}
    first = next(iter(record.get("ablage", {}).values()), "")
    return {**{k: v for k, v in record.items() if k not in ("ablage", "dateien")}, "links": links,
            "ordner": os.path.dirname(first).replace(os.path.expanduser("~"), "~", 1),
            "ablage": {k: os.path.basename(v) for k, v in record.get("ablage", {}).items()}}


def list_threed(art=None):
    out = []
    for name in sorted(os.listdir(THREED_OUT) if os.path.isdir(THREED_OUT) else [], reverse=True):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(THREED_OUT, name), encoding="utf-8") as fh:
                record = json.load(fh)
        except (OSError, ValueError):
            continue
        if art and record.get("art") != art:
            continue
        if any(os.path.exists(p) for p in record.get("ablage", {}).values()):
            out.append(threed_entry(record))
    return {"ergebnisse": out}


def threed_status(request_id):
    state = threed_jobs.get(request_id)
    if not state:
        raise ValueError("Diesen 3D-Auftrag kennt die Brücke nicht (mehr) – wurde sie neu gestartet?")
    with render_lock:
        place = next((i for i, job in enumerate(render_queue) if job["id"] == request_id), None)
    answer = {key: state[key] for key in ("status", "schritt", "ergebnis", "fehler", "hinweis", "art") if key in state}
    if place is not None:
        answer["platz"] = place + 1
    if state["status"] == "in_progress":
        answer["sekunden"] = round(time.time() - state["start"])
    return answer


def cancel_threed(request_id):
    canceled.add(request_id)
    with render_lock:
        render_queue[:] = [job for job in render_queue if job["id"] != request_id]
    state = threed_jobs.get(request_id)
    blender = (state or {}).get("blender")  # einmal lesen: blender_job räumt den Eintrag am Ende selbst weg
    if state and state["status"] == "queued":
        state.update(status="canceled", schritt="abgebrochen")
    elif state and state["status"] == "in_progress" and blender:
        # Vorschaubild, 360°-Drehung oder UV aufräumen: genau diesen Blender-Prozess beenden (eigene Popen-Referenz)
        if blender.poll() is None:
            blender.terminate()
            # reagiert Blender nicht auf SIGTERM, nach 10 s hart beenden
            timer = threading.Timer(10, lambda: blender.poll() is None and blender.kill())
            timer.daemon = True
            timer.start()
    elif state and state["status"] == "in_progress" and state.get("prompt"):
        comfy("POST", "/interrupt", {})


def enqueue_uv(record):
    """„UV aufräumen“ an einem 3D-Objekt: in die Warteschlange der Grafikkarte, weil Blender dort backt."""
    if record.get("art") != "objekt":
        raise ValueError("UV aufräumen gibt es nur für 3D-Objekte.")
    if not shutil.which("blender"):
        raise ValueError("Blender ist auf diesem PC nicht installiert.")
    if not os.path.exists(os.path.join(THREED_OUT, record.get("dateien", {}).get("modell", "-"))):
        raise ValueError("Die 3D-Datei dieses Ergebnisses fehlt.")
    request_id = str(uuid.uuid4())
    threed_jobs[request_id] = {"status": "queued", "schritt": "wartet auf die Grafikkarte", "start": time.time(),
                               "art": "objekt"}
    with render_lock:
        render_queue.append({"id": request_id, "model": "3d", "body": {},
                             "run": lambda job: run_uv(job["id"], record["id"])})
        render_lock.notify_all()
    return request_id


def run_uv(request_id, stamp):
    """„UV aufräumen“ an einem fertigen Objekt (Knopf an der Ergebniszeile)."""
    state = threed_jobs[request_id]
    if request_id in canceled:
        state.update(status="canceled", schritt="abgebrochen")
        return
    state.update(status="in_progress", schritt="macht die Grafikkarte frei", start=time.time())
    try:
        free_ollama_vram()
        try:
            comfy("POST", "/free", {"unload_models": True, "free_memory": True})
        except ComfyDown:
            pass  # Blender braucht ComfyUI nicht
        record = uv_aufraeumen(request_id, stamp)
        state.update(status="completed", schritt="fertig", ergebnis=threed_entry(record))
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
        if request_id in canceled:
            state.update(status="canceled", schritt="abgebrochen")
        else:
            state.update(status="failed", schritt="fehlgeschlagen", fehler=str(error) or type(error).__name__)


def uv_aufraeumen(request_id, stamp):
    """Blender (blender/uv_aufraeumen.py) macht aus der zerstückelten UV-Karte eine mit wenigen Teilen und
    überträgt die Texturen; dazu zwei Bilder der UV-Karte (vorher/nachher) und die Kennzahlen. Gibt den
    ergänzten Eintrag zurück – ValueError, wenn es scheitert oder abgebrochen wird."""
    state = threed_jobs[request_id]
    start = time.time()
    files = {"uv_modell": f"{stamp}_modell_uv.glb", "uv_vorher": f"{stamp}_uv_vorher.png",
             "uv_nachher": f"{stamp}_uv_nachher.png"}
    werte = os.path.join(THREED_OUT, f"{stamp}_uv.tmp.json")
    try:
        record = threed_record(stamp)
        quelle = os.path.join(THREED_OUT, record["dateien"]["modell"])
        # mit der lesbaren OCIO-Kopie (siehe garment3d_blender): im Notbetrieb ohne Farbmanagement backt Blender die
        # Farben gut 7 % zu hell (am Kinderschuh vom 07.11. nachgemessen)
        proc = subprocess.Popen([shutil.which("blender") or "blender", "-b", "--factory-startup", "--python",
                                 BLENDER_UV, "--", quelle, *(os.path.join(THREED_OUT, files[k]) for k in files),
                                 werte],
                                env=dict(os.environ, OCIO=os.path.join(GARMENT3D_DIR, "ocio", "config.ocio")),
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
        state["blender"] = proc
        letzte = []
        for line in proc.stdout:
            if line.startswith("SCHRITT "):
                state["schritt"] = "UV: " + line[8:].strip()
            elif line.strip():
                letzte = (letzte + [line.strip()])[-6:]
        proc.wait()
        if request_id in canceled:
            raise ValueError("UV aufräumen abgebrochen.")
        if proc.returncode or not os.path.exists(os.path.join(THREED_OUT, files["uv_modell"])):
            raise ValueError("Blender hat abgebrochen: " + " · ".join(letzte)[-400:])
        with open(werte, encoding="utf-8") as fh:
            kennzahlen = json.load(fh)
        record = threed_record(stamp)  # neu lesen: die Benennung kann inzwischen umbenannt haben
        modell = record["ablage"].get("modell", "")
        ziel = os.path.join(kind_folder("3d"), f"{os.path.splitext(os.path.basename(modell))[0] or stamp} UV.glb")
        if os.path.exists(ziel):
            os.remove(ziel)  # nochmal aufgeräumt: die neue Fassung ersetzt die alte
        publish(os.path.join(THREED_OUT, files["uv_modell"]), ziel)
        record["dateien"].update(files)
        record["ablage"]["uv_modell"] = ziel
        record["uv"] = {**kennzahlen, "sekunden": round(time.time() - start)}
        write_json(os.path.join(THREED_OUT, f"{stamp}.json"), record)
        return record
    finally:
        state.pop("blender", None)
        if os.path.exists(werte):
            os.remove(werte)


def threed_record(stamp):
    if not re.fullmatch(r"[0-9_-]{19}", str(stamp or "")):
        raise ValueError("Unbekanntes 3D-Ergebnis")
    try:
        with open(os.path.join(THREED_OUT, f"{stamp}.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        raise ValueError("Dieses 3D-Ergebnis gibt es nicht (mehr).")


def threed_action(data):
    """An einem Ergebnis: „blender“ (laden, im offenen Blender oder in einem neuen; mit welche="uv" die
    aufgeräumte Fassung), „zeigen“, „loeschen“, „uv“ (UV aufräumen, antwortet mit der Auftrags-id)."""
    record = threed_record(data.get("id"))
    action = data.get("aktion")
    if action == "uv":
        return {"id": enqueue_uv(record)}
    if action == "loeschen":
        trash_all(list(record.get("ablage", {}).values()),
                  [os.path.join(THREED_OUT, name) for name in [*record.get("dateien", {}).values(),
                                                                f"{record['id']}.json"]])
        return {"geloescht": record["id"]}
    if action == "zeigen":
        show_in_file_manager(next(iter(record["ablage"].values())))
        return {"ok": True}
    if action == "blender":
        # die Figur (mit Körper) statt der reinen Bewegung, wenn es beides gibt
        path = (record["ablage"].get("uv_modell") if data.get("welche") == "uv"
                else record["ablage"].get("modell") or record["ablage"].get("bewegung"))
        if not path or not os.path.exists(path):
            raise ValueError("Die 3D-Datei fehlt unter Ergebnisse/KI-3D.")
        try:
            answer = blender_send({"befehl": "import", "pfad": path}, timeout=120)
            if not answer.get("ok"):
                raise ValueError(answer.get("fehler") or "Blender konnte die Datei nicht laden.")
            return {"ok": True, "wo": "offen"}
        except OSError:
            start_blender(path)
            return {"ok": True, "wo": "neu"}
    raise ValueError("Unbekannte Aktion")


# --- Blender-Verbindung ------------------------------------------------------------------------

def blender_token():
    """Der Schlüssel, mit dem das Add-on Aufträge annimmt – einmal erzeugt, nur für diesen Benutzer lesbar."""
    try:
        with open(BLENDER_TOKEN, encoding="utf-8") as fh:
            token = fh.read().strip()
        if token:
            return token
    except OSError:
        pass
    os.makedirs(BLENDER_DIR, exist_ok=True)
    token = uuid.uuid4().hex + uuid.uuid4().hex
    fd = os.open(BLENDER_TOKEN, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(token)
    return token


def blender_send(request, timeout=60):
    """Ein Auftrag an das Add-on im offenen Blender; OSError, wenn keins zuhört."""
    with socket.create_connection(("127.0.0.1", BLENDER_PORT), timeout=2) as conn:
        conn.settimeout(timeout)
        conn.sendall((json.dumps({**request, "schluessel": blender_token()}) + "\n").encode())
        data = b""
        while not data.endswith(b"\n"):
            chunk = conn.recv(65536)
            if not chunk:
                break
            data += chunk
    try:
        return json.loads(data)
    except ValueError:
        raise OSError("Keine Antwort von Blender")


def start_blender(path=None):
    """Blender öffnen, mit der Verbindung für diese Sitzung (und gleich die Datei geladen)."""
    blender = shutil.which("blender")
    if not blender:
        raise ValueError("Blender ist auf diesem PC nicht installiert.")
    blender_token()
    if path and path.endswith(".blend"):  # eine ganze Szene: als Datei öffnen, nicht dazuladen
        args = [blender, path, "--python", BLENDER_ADDON]
    else:
        args = [blender, "--python", BLENDER_ADDON] + (["--", path] if path else [])
    subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    return {"ok": True}


# --- Text zu 3D: jedes Projekt eine eigene Blender-Szene ------------------------------------------------
# Ein Text-zu-3D-Projekt ist ein Projekt des Studios (Seitenleiste, "art": "3d"). Unter studio/3d/szenen/<id>/
# liegen seine Szene (szene.blend), sein Verlauf (chat.json – das Gedächtnis des Projekts), projekt.json,
# vorschau.png und szene.glb; die .blend steht zusätzlich unter Ergebnisse/KI-3D. Gebaut wird im offenen
# Blender (Add-on ki_studio_blender.py): vor jedem Schritt öffnet die Brücke dort die Szene des Projekts,
# danach speichert sie sie. Eine fremde Datei mit ungespeicherten Änderungen ersetzt sie nie.

def szene_ordner(pid):
    if not re.fullmatch(r"[A-Za-z0-9-]{8,64}", str(pid or "")):
        raise ValueError("Unbekanntes 3D-Projekt")
    return os.path.join(SZENEN_DIR, pid)


def szene_datei(pid, name="szene.blend"):
    return os.path.join(szene_ordner(pid), name)


def szene_meta(pid):
    try:
        with open(szene_datei(pid, "projekt.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def szene_verlauf(pid):
    try:
        with open(szene_datei(pid, "chat.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def szene_eintrag(meta):
    """Für das Studio: Name, Schritte, Vorschau, GLB und wo die .blend liegt."""
    pid, stand = meta["id"], int(meta.get("geaendert") or 0)

    def link(name):  # ?v=…: nach jedem Schritt das neue Bild, nicht das alte aus dem Speicher des Browsers
        return f"{pattern_link(szene_datei(pid, name))}?v={stand}" if os.path.exists(szene_datei(pid, name)) else None
    ablage = meta.get("ablage") or ""
    return {"id": pid, "titel": meta.get("titel", ""), "erstellt": meta.get("erstellt"),
            "geaendert": meta.get("geaendert"), "schritte": meta.get("schritte", 0),
            "vorschau": link("vorschau.png"), "glb": link("szene.glb"),
            "ablage": os.path.basename(ablage) if ablage and os.path.exists(ablage) else None,
            "ordner": os.path.dirname(ablage).replace(os.path.expanduser("~"), "~", 1) if ablage else None}


def list_szenen():
    out = []
    for pid in os.listdir(SZENEN_DIR) if os.path.isdir(SZENEN_DIR) else []:
        try:
            meta = szene_meta(pid)
        except ValueError:  # kein Projektordner
            continue
        if meta:
            out.append(szene_eintrag(meta))
    return {"szenen": sorted(out, key=lambda e: e.get("geaendert") or 0, reverse=True)}


def blender_code(code, timeout=60):
    """Ein kurzes Stück bpy im offenen Blender: die letzte Ausgabezeile, ValueError bei einem Fehler dort."""
    answer = blender_send({"befehl": "code", "code": code}, timeout=timeout)
    if not answer.get("ok"):
        raise ValueError("Blender: " + (answer.get("fehler") or "unbekannter Fehler").strip().splitlines()[-1][:300])
    lines = [line for line in (answer.get("ausgabe") or "").splitlines() if line.strip()]
    return lines[-1] if lines else ""


# Dateibefehle brauchen ein Fenster. Geladen wird erst im nächsten Timer-Durchlauf, nicht mitten im Befehl des
# Add-ons – load_ui=False lässt die Oberfläche, wie der Nutzer sie eingerichtet hat.
SZENE_LADEN = """def _laden():
    with bpy.context.temp_override(window=bpy.context.window_manager.windows[0]):
        bpy.ops.wm.open_mainfile(filepath={pfad!r}, load_ui=False)
bpy.app.timers.register(_laden, first_interval=0.1)
print("lädt")"""
SZENE_SPEICHERN = """if bpy.data.filepath != {pfad!r}:
    raise RuntimeError("In Blender ist inzwischen eine andere Datei offen.")
with bpy.context.temp_override(window=bpy.context.window_manager.windows[0]):
    bpy.ops.wm.save_mainfile()
print("gespeichert")"""


def szene_speichern(pid):
    """Die offene Szene des Projekts sichern (ohne Blenders .blend1-Kopie) und unter Ergebnisse/KI-3D ablegen."""
    pfad = szene_datei(pid)
    blender_code(SZENE_SPEICHERN.format(pfad=pfad))
    if os.path.exists(pfad + "1"):
        os.remove(pfad + "1")
    meta = szene_meta(pid) or {"id": pid}
    ablage = meta.get("ablage") or os.path.join(
        kind_folder("3d"), f"{time.strftime('%Y-%m-%d %H-%M')} {safe_name(meta.get('titel'), 60) or '3D-Projekt'}.blend")
    os.makedirs(os.path.dirname(ablage), exist_ok=True)
    if os.path.exists(ablage):
        os.remove(ablage)  # Blender schreibt die Datei jedes Mal neu: der zweite Name zeigte noch auf den alten Stand
    publish(pfad, ablage)
    meta["ablage"] = ablage
    write_json(szene_datei(pid, "projekt.json"), meta)
    return meta


def szene_oeffnen(pid):
    """Sorgt dafür, dass im offenen Blender die Szene dieses Projekts offen ist – eine neue legt sie erst an.
    Eine fremde Datei mit ungespeicherten Änderungen bleibt offen (ValueError mit der Bitte, sie zu speichern);
    OSError, wenn kein Blender mit der Verbindung läuft."""
    pfad = szene_datei(pid)
    hallo = blender_send({"befehl": "hallo"}, timeout=10)
    offen = hallo.get("datei") or ""
    if offen == pfad:
        return
    if offen.startswith(SZENEN_DIR + os.sep):
        # ein anderes Projekt: sein Stand gehört ihm, also sichern (nach jedem Befehl gilt es ohnehin als geändert)
        try:
            szene_speichern(os.path.basename(os.path.dirname(offen)))
        except (ValueError, OSError):
            pass
    elif "geaendert" not in hallo:
        raise ValueError("Diese Blender-Verbindung ist noch von vorher und kann nicht melden, ob ungespeicherte "
                         "Änderungen offen sind. Blender bitte einmal schließen und hier neu starten – dann öffnet "
                         "das Studio die Projekte selbst.")
    elif hallo["geaendert"]:
        name = os.path.basename(offen) if offen.startswith(os.sep) else "eine neue Datei"
        raise ValueError(f"In Blender ist noch „{name}“ mit ungespeicherten Änderungen offen. Bitte dort erst "
                         "speichern (Strg+S) oder verwerfen – dann öffnet das Studio das Projekt.")
    if not os.path.exists(pfad):
        os.makedirs(os.path.dirname(pfad), exist_ok=True)
        subprocess.run([shutil.which("blender") or "blender", "-b", "--factory-startup", "--python", BLENDER_SZENE,
                        "--", "neu", pfad], capture_output=True, timeout=120)
        if not os.path.exists(pfad):
            raise ValueError("Blender konnte keine neue Szene anlegen.")
    blender_code(SZENE_LADEN.format(pfad=pfad))
    ende = time.time() + 60
    while time.time() < ende:
        time.sleep(0.5)
        try:
            if blender_send({"befehl": "hallo"}, timeout=5).get("datei") == pfad:
                return
        except OSError:
            pass  # beim Laden antwortet Blender kurz nicht
    raise ValueError("Blender hat die Szene des Projekts nicht geöffnet.")


def szene_vorschau(pid):
    """Vorschaubild und GLB im Hintergrund aus der gespeicherten Szene – klappt es nicht, bleibt das alte."""
    subprocess.run([shutil.which("blender") or "blender", "-b", "--factory-startup", szene_datei(pid),
                    "--python", BLENDER_SZENE, "--", "vorschau", szene_datei(pid, "vorschau.png"),
                    szene_datei(pid, "szene.glb")], capture_output=True, timeout=300)


def szene_loeschen(pid):
    """Im Studio gelöschtes Projekt: die .blend unter Ergebnisse und der Projektordner in den Papierkorb."""
    try:
        ordner = szene_ordner(pid)
    except ValueError:
        return
    if not os.path.isdir(ordner):
        return
    if blender_chat_state.get("projekt") == pid:
        blender_chat_state["abbrechen"].set()
    ablage = (szene_meta(pid) or {}).get("ablage")
    if ablage and os.path.exists(ablage):
        to_trash(ablage)
    to_trash(ordner)


def blender_info(projekt=None):
    """Verbunden? Version und welche Datei offen ist – mit projekt dazu dessen Verlauf und Szene."""
    try:
        hello = blender_send({"befehl": "hallo"}, timeout=5)
        status = {"verbunden": bool(hello.get("ok")), "version": hello.get("version"),
                  "datei": hello.get("datei"), "anzahl": hello.get("anzahl"),
                  # Add-on von vor Text zu 3D: meldet keine ungespeicherten Änderungen, öffnet also keine Projekte
                  "veraltet": "geaendert" not in hello}
    except OSError:
        status = {"verbunden": False}
    info = {**status, "installiert": bool(shutil.which("blender")),
            "addon": BLENDER_ADDON.replace(os.path.expanduser("~"), "~", 1),
            "laeuft": blender_chat_state["laeuft"], "schritt": blender_chat_state["schritt"],
            "projekt_laeuft": blender_chat_state["projekt"],
            "modelle": [{"id": tag, "name": label} for tag, label in CODE_MODELS.values()]}
    if projekt:
        meta = szene_meta(projekt)
        info.update(verlauf=szene_verlauf(projekt)[-60:], szene=szene_eintrag(meta) if meta else None,
                    offen=status.get("datei") == szene_datei(projekt))
    return info


BLENDER_SYSTEM = """Du steuerst ein offenes Blender 5.2 über Python (bpy). Der Nutzer schreibt auf Deutsch, was in der
Szene passieren soll. Antworte mit GENAU EINEM ```python-Codeblock und sonst nichts.

Für Bauten nimm diese Bausteine – sie sind schon da, NICHT importieren (Maße in Metern, Z ist oben):
- kasten(name, breite, tiefe, hoehe, x=0, y=0, unten=0, farbe=None)  Quader; „unten“ = Höhe seiner Unterkante
- zylinder(name, radius, hoehe, x=0, y=0, unten=0, farbe=None)      stehender Zylinder
- kugel(name, radius, x=0, y=0, unten=0, farbe=None)
- oben(obj)       Höhe der Oberkante – zum Daraufstellen: unten=oben(platte)
- frei(breite)    X-Position einer freien Stelle rechts neben allem, was schon steht
- beine(name, unter, radius=0.035, farbe=None)  vier Beine vom Boden genau unter die Ecken von „unter“ (Liste)
- gruppe(name, [teile])   mehrteilige Dinge zusammenfassen
- material(obj, farbe, rau=0.5, metall=0.0)
Farben als Name: rot, grün, blau, gelb, orange, weiß, schwarz, grau, holz, braun, metall, gold, glas, rosa, lila,
beige, stein – oder als (r, g, b) von 0 bis 1. Alle Bausteine geben das Objekt zurück.

Beispiel „Bau eine Holzbank mit einem blauen Kissen“:
```python
x = frei(1.4)
sitz = kasten("Sitzfläche", 1.4, 0.4, 0.05, x=x, unten=0.45, farbe="holz")
bank_beine = beine("Bankbein", sitz, radius=0.03, farbe="holz")
kissen = kasten("Kissen", 0.4, 0.35, 0.08, x=x - 0.3, unten=oben(sitz), farbe="blau")
gruppe("Holzbank", [sitz, *bank_beine, kissen])
print("Eine Holzbank mit blauem Kissen steht jetzt rechts neben der Szene.")
```
x und y sind die Mitte eines Teils: alles, was zu einem Ding gehört, bekommt dasselbe x (± Versatz) und y=0
(± Versatz) – nie x in y einsetzen.

Beispiel „Stell eine Stehlampe hin“:
```python
x = frei(0.5)
fuss = zylinder("Lampenfuß", 0.18, 0.04, x=x, farbe="metall")
stange = zylinder("Lampenstange", 0.02, 1.5, x=x, unten=oben(fuss), farbe="metall")
schirm = zylinder("Lampenschirm", 0.22, 0.3, x=x, unten=oben(stange) - 0.1, farbe="beige")
gruppe("Stehlampe", [fuss, stange, schirm])
print("Eine Stehlampe steht jetzt rechts neben der Szene.")
```

Regeln:
- Möbel bestehen aus dünnen Platten (0,03–0,06 m dick) auf ihrer Höhe (Tisch 0,75 m, Sitz 0,45 m, Bett 0,4 m)
  und beine(...) darunter – keine massiven Klötze bis zum Boden. Eine Lehne ist eine dünne, stehende Platte,
  die auf der Sitzfläche steht (unten=oben(sitz)) an deren hinterem Rand.
- Flache runde Dinge (Teppich, runde Tischplatte, Teller, Untersetzer) sind flache Zylinder:
  zylinder(name, radius, 0.01 bis 0.04, …) – kugel() nur für wirklich kugelrunde Körper (Ball, Lampenkugel).
- Farbe von etwas Vorhandenem ändern: material(bpy.data.objects["Name"], "blau") – nicht obj.color.
- Namen nur auf Deutsch mit normalen Buchstaben (keine anderen Schriften).
- Für Änderungen an Vorhandenem (verschieben, drehen, färben, löschen) nimm bpy.data.objects["Name"] aus der
  Szene unten. Lösche nur, was der Nutzer ausdrücklich nennt.
- Nur bpy, bmesh, math, mathutils und random importieren. Keine Dateien lesen, schreiben oder löschen.
- Am Ende genau EIN print() mit einer kurzen deutschen Zusammenfassung (ein Satz)."""


def extract_code(text):
    match = re.search(r"```(?:python|py)?\s*\n(.*?)```", text, re.S)
    return (match.group(1) if match else text).strip()


BLENDER_IMPORTS = {"bpy", "bmesh", "math", "mathutils", "random", "colorsys"}
BLENDER_NAMES = {"exec", "eval", "compile", "open", "__import__", "getattr", "setattr", "delattr", "globals",
                 "locals", "vars", "input", "breakpoint", "memoryview", "exit", "quit"}
# was Dateien schreibt, Blender umstellt oder Code beim nächsten Öffnen von selbst laufen ließe
BLENDER_ATTRS = {"wm", "script", "preferences", "utils", "app", "handlers", "driver_namespace", "texts",
                 "save", "save_as", "save_render", "save_mainfile", "export_scene", "export_mesh", "export_anim",
                 "addon_utils", "use_autoexec", "use_scripts_auto_execute", "system"}


def blender_code_problem(code):
    """Sicherheitsprüfung vor dem Ausführen in Blender (Sicherheitsprüfung 17.11.2026): Das Sprachmodell darf
    nur bauen – keine fremden Module, keine Dateien, keine Blender-Einstellungen, kein Code, der später von selbst
    läuft. Eine Sperrliste ist kein vollständiger Schutz, fängt aber eingeschleuste Befehle (z. B. aus
    Objektnamen eines fremden Modells) ab. None = in Ordnung, sonst der Grund."""
    import ast
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return None  # den Syntaxfehler meldet Blender selbst
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            names = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""]
            bad = [n for n in names if n.split(".")[0] not in BLENDER_IMPORTS]
            if bad:
                return f"Import von {', '.join(bad)} ist nicht erlaubt (nur {', '.join(sorted(BLENDER_IMPORTS))})."
        elif isinstance(node, ast.Name) and node.id in BLENDER_NAMES:
            return f"„{node.id}“ ist nicht erlaubt."
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_"):
                return f"Zugriff auf „{node.attr}“ ist nicht erlaubt."
            if node.attr in BLENDER_ATTRS:
                return f"„.{node.attr}“ ist nicht erlaubt (keine Dateien, Einstellungen oder Autostart-Skripte)."
    return None


def blender_chat_run(pid, titel, text, tag):
    """Ein Schritt in einem Text-zu-3D-Projekt: Szene öffnen, Sprachmodell schreibt den Befehl, Blender baut,
    die Szene wird gespeichert und bekommt ein neues Vorschaubild."""
    state = blender_chat_state
    if state["abbrechen"].is_set():  # noch wartend abgebrochen oder das Projekt gelöscht: nichts anlegen
        state.update(laeuft=False, schritt="", projekt=None, auftrag=None)
        return
    os.makedirs(szene_ordner(pid), exist_ok=True)
    meta = szene_meta(pid)
    if not meta:
        meta = {"id": pid, "titel": titel, "erstellt": time.time(), "geaendert": time.time(), "schritte": 0}
        write_json(szene_datei(pid, "projekt.json"), meta)
    history = szene_verlauf(pid)
    turn = {"id": uuid.uuid4().hex[:12], "frage": text, "zeit": time.time(), "modell": tag}
    write_json(szene_datei(pid, "chat.json"), history + [turn])
    try:
        state["schritt"] = "öffnet die Szene in Blender"
        szene_oeffnen(pid)
        scene = blender_send({"befehl": "hallo"}, timeout=10)
        free_comfy_vram() if comfy_idle_to_free() else None
        # Gedächtnis des Projekts: die letzten Wünsche mit ihrem Code, die älteren als je ein Satz – was gebaut
        # ist, steht ohnehin in der Szene (Objektliste unten)
        gelungen = [t for t in history if t.get("code") and t.get("antwort") and not t.get("fehler")]
        messages = [{"role": "system", "content": BLENDER_SYSTEM}]
        for old in gelungen[-6:]:
            messages += [{"role": "user", "content": old["frage"]},
                         {"role": "assistant", "content": f"```python\n{old['code']}\n```"}]
        frueher = "".join(f"\n- {t['antwort']}" for t in gelungen[:-6][-40:])
        kontext = f"Projekt „{meta.get('titel') or titel}“." + (f" Früher darin gebaut:{frueher}" if frueher else "")
        szene = json.dumps({k: scene.get(k) for k in ("anzahl", "objekte")}, ensure_ascii=False)
        szene = re.sub(r"[^\w äöüÄÖÜß.,:;\-\[\]{}\"'()/#+*=<>]", "", szene)[:6000]  # nur harmlose Zeichen
        messages.append({"role": "user", "content": f"{kontext}\n\nSzene jetzt: {szene}\n\nWunsch: {text}"})
        for attempt in range(3):
            if state["abbrechen"].is_set():
                raise ValueError("abgebrochen")
            state["schritt"] = ("schreibt den Blender-Befehl" if attempt == 0
                                else "korrigiert den Befehl nach einem Fehler")
            started = time.time()
            try:  # gestreamt: ein Abbruch schließt die Verbindung, statt auf die ganze Antwort zu warten
                content = gemma_chat({"model": tag, "keep_alive": "10m",
                                      "options": {"num_ctx": 16384, "temperature": 0.2}, "messages": messages},
                                     None, timeout=600, stop=state["abbrechen"])
            except (urllib.error.URLError, TimeoutError, http.client.HTTPException) as error:
                # sonst hieße es „Blender nicht verbunden“
                raise ValueError(f"Das Sprachmodell antwortet nicht ({error}).") from error
            code = extract_code(re.sub(r"<think>.*?</think>", "", content, flags=re.S))
            turn.update(code=code, denkzeit=round(time.time() - started))
            state["schritt"] = "baut in Blender"
            szene_oeffnen(pid)  # falls in Blender inzwischen eine andere Datei offen ist
            problem = blender_code_problem(code)
            answer = ({"ok": False, "fehler": f"Sicherheitsprüfung: {problem} Nur mit den Bausteinen und bpy bauen."}
                      if problem else blender_send({"befehl": "code", "code": code}, timeout=300))
            if answer.get("ok"):
                lines = [l for l in (answer.get("ausgabe") or "").strip().splitlines() if l.strip()]
                turn.update(antwort=lines[-1] if lines else "Erledigt.", fehler=None, anzahl=answer.get("anzahl"))
                break
            turn["fehler"] = (answer.get("fehler") or "Unbekannter Fehler").strip().splitlines()[-1][:300]
            messages += [{"role": "assistant", "content": content},
                         {"role": "user", "content": "Das gab in Blender diesen Fehler (alles, was der Code "
                                                     "angelegt hatte, ist wieder entfernt):\n"
                                                     f"{(answer.get('fehler') or '')[-1500:]}\nSchreib den ganzen Code "
                                                     "noch einmal, korrigiert."}]
        if turn.get("antwort") and not turn.get("fehler"):
            state["schritt"] = "speichert die Szene"
            meta = szene_speichern(pid)
            meta.update(schritte=meta.get("schritte", 0) + 1, geaendert=time.time())
            write_json(szene_datei(pid, "projekt.json"), meta)
            state["schritt"] = "rendert ein Vorschaubild"
            szene_vorschau(pid)
            meta["geaendert"] = time.time()
            write_json(szene_datei(pid, "projekt.json"), meta)
    except OSError:
        turn["fehler"] = "Blender ist nicht (mehr) verbunden."
    except (ValueError, subprocess.SubprocessError) as error:
        turn["fehler"] = str(error)[:300]
    finally:
        if os.path.isdir(szene_ordner(pid)):  # das Projekt kann inzwischen gelöscht sein
            history = [t for t in szene_verlauf(pid) if t.get("id") != turn["id"]] + [turn]
            write_json(szene_datei(pid, "chat.json"), history[-400:])
        state.update(laeuft=False, schritt="", projekt=None, auftrag=None)


def blender_chat(data):
    text = str(data.get("text") or "").strip()[:2000]
    if not text:
        raise ValueError("Schreib, was in Blender entstehen oder sich ändern soll.")
    pid = data.get("projekt")
    szene_ordner(pid)  # prüft die id
    titel = safe_name(data.get("titel"), 60) or safe_name(text, 40) or "3D-Projekt"
    tag = data.get("modell") if data.get("modell") in {t for t, _ in CODE_MODELS.values()} else "qwen3-coder:30b"
    with blender_chat_lock:
        if blender_chat_state["laeuft"]:
            raise ValueError("Text zu 3D arbeitet noch am letzten Wunsch.")
        blender_chat_state.update(laeuft=True, schritt="wartet auf die Grafikkarte", projekt=pid)
        blender_chat_state["abbrechen"].clear()
        # als Auftrag in der Warteschlange: das Sprachmodell (bis 30B) lädt erst, wenn ComfyUI und die anderen
        # Aufträge fertig sind – sonst liefe es neben einem Video in die volle Karte
        request_id = f"text-zu-3d-{uuid.uuid4()}"
        blender_chat_state["auftrag"] = request_id
        with render_lock:
            render_queue.append({"id": request_id, "model": "text-zu-3d", "body": {},
                                 "run": lambda job: blender_chat_run(pid, titel, text, tag)})
            render_lock.notify_all()
    return {"ok": True}


def blender_action(data):
    """„starten“ (Blender mit der Verbindung, mit projekt gleich dessen Szene), „abbrechen“, „addon“ (Datei
    zeigen), „oeffnen“ (die Szene des Projekts im offenen Blender) und „zeigen“ (seine .blend im Ordner)."""
    action, pid = data.get("aktion"), data.get("projekt")
    if action == "starten":
        return start_blender(szene_datei(pid) if pid and os.path.exists(szene_datei(pid)) else None)
    if action == "abbrechen":
        blender_chat_state["abbrechen"].set()
        request_id = blender_chat_state.get("auftrag")
        with render_lock:
            before = len(render_queue)
            render_queue[:] = [job for job in render_queue if job["id"] != request_id]
            waiting = len(render_queue) < before
        if waiting:  # wartete noch: der Worker sieht ihn nie, also hier freigeben
            with blender_chat_lock:
                blender_chat_state.update(laeuft=False, schritt="", projekt=None, auftrag=None)
        return {"ok": True}
    if action == "addon":
        show_in_file_manager(BLENDER_ADDON)
        return {"ok": True}
    if action == "oeffnen":
        if blender_chat_state["laeuft"]:
            raise ValueError("Text zu 3D baut gerade – gleich nochmal versuchen.")
        try:
            szene_oeffnen(pid)
        except OSError:
            raise ValueError("Blender ist nicht verbunden.")
        return {"ok": True}
    if action == "zeigen":
        ablage = (szene_meta(pid) or {}).get("ablage")
        if not ablage or not os.path.exists(ablage):
            raise ValueError("Die Szene liegt erst unter Ergebnisse, wenn etwas gebaut ist.")
        show_in_file_manager(ablage)
        return {"ok": True}
    raise ValueError("Unbekannte Aktion")


# Ersatz für localStorage/sessionStorage in abgeschotteten Code-Seiten (siehe Handler.send_page)
PAGE_STORAGE_SHIM = (b"<script>(function(){try{window.localStorage.getItem('x');return}catch(e){}"
                     b"function m(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty"
                     b".call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete"
                     b" d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length()"
                     b"{return Object.keys(d).length}}}try{Object.defineProperty(window,'localStorage',{value:m(),"
                     b"configurable:true});Object.defineProperty(window,'sessionStorage',{value:m(),"
                     b"configurable:true})}catch(e){}})();</script>")


# Hendrik 09.12.2026: „was läuft gerade“ – vor einem Neustart der Brücke abfragen (GET /local/beschaeftigt).
# Die eigenen Aufträge der Brücke (Blatt, Kette, Vivix, Blender …) sieht die ComfyUI-Warteschlange nicht.
BESCHAEFTIGT_STATUS = {"queued", "in_progress", "laeuft", "wartet", "training", "running"}


def beschaeftigt():
    """Zahl der laufenden oder wartenden eigenen Aufträge je Art (nur die mit mehr als 0)."""
    arten = {"kette": chain_jobs, "vivix": vivix_jobs, "code": code_jobs, "muster": pattern_jobs,
             "erweitern": extend_jobs, "vocals": vocals_jobs, "musik": musik_jobs, "modell": modell_jobs,
             "stoffsim": stoffsim_jobs, "glb": glb_jobs, "3d": threed_jobs}
    out = {}
    for art, jobs in arten.items():
        n = sum(1 for v in list(jobs.values()) if isinstance(v, dict) and str(v.get("status")) in BESCHAEFTIGT_STATUS)
        if n:
            out[art] = n
    with render_lock:
        n = len(render_queue) + (1 if render_running.get("id") else 0)
    if n:
        out["grafikkarte"] = n
    n = sum(1 for v in list(text_jobs.values()) if isinstance(v, dict) and v.get("prozess"))
    if n:
        out["text"] = n
    return {"summe": sum(out.values()), "arten": out}


class Handler(BaseHTTPRequestHandler):
    server_version = "ComfyBruecke/1"

    def serve_current_workflow(self):
        """Nur für die ComfyUI-Seite (Origin 127.0.0.1:8188): der Workflow, den das Studio gerade zeigt."""
        origin = self.headers.get("Origin")
        if origin not in COMFY_ORIGINS:
            return self.fail(403, "Nicht erlaubt")
        life_sign()  # die ComfyUI-Seite ist offen (erst nach der Prüfung: fremde Seiten wecken ComfyUI nicht)
        with current_workflow_lock:
            data = json.dumps(current_workflow).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        # Tacho, Lebenszeichen und Leerlauf-Abfrage kommen ständig: die würden das Protokoll nur zuschütten.
        if self.path in ("/local/system", "/workflow/aktuell", "/local/lebenszeichen", "/local/leerlauf") and len(args) > 1 and str(args[1]) == "200":
            return
        print("[bruecke]", fmt % args, flush=True)

    def send_json(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("X-KI-Studio", URHEBER_ASCII)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_png(self, path):
        with open(path, "rb") as fh:
            data = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def fail(self, status, detail):
        self.send_json(status, {"detail": detail})

    def trusted(self):
        """Nur das Studio (Node-Server, ohne Origin) darf Aufträge schicken, keine fremden Webseiten. Browser senden
        immer Sec-Fetch-Site, der Node-Server und das ComfyUI-Symbol nicht: so kommt auch eine Seite, die von der
        Brücke selbst stammt (z. B. erzeugter Code), nicht an Verlauf, Prompts oder Einstellungen."""
        origin = self.headers.get("Origin")
        schluessel = (self.headers.get("Authorization") or "").rpartition(" ")[2]
        if ZUGANG and not hmac.compare_digest(schluessel.encode(), ZUGANG.encode()):
            return False  # kiste: nur das eigene Studio (mit Schlüssel), kein anderes Konto
        return ((origin is None or origin in STUDIO_ORIGINS) and self.headers.get("Authorization")
                and not self.headers.get("Sec-Fetch-Site"))

    def studio_cookie(self):
        """kiste: Rolle aus dem signierten Studio-Cookie (studio/lib/studio/zugang.ts) oder None."""
        try:
            wert = http.cookies.SimpleCookie(self.headers.get("Cookie") or "").get("ki_zugang")
        except http.cookies.CookieError:
            return None
        teile = (wert.value if wert else "").split(".")
        if (len(teile) != 4 or teile[0] != "v1" or teile[1] not in ("fern", "zuschauer", "vor-ort", VIDEO01)
                or not teile[2].isdigit() or int(teile[2]) < time.time()):
            return None
        soll = hmac.new(ZUGANG.encode(), f"cookie.{teile[1]}.{teile[2]}".encode(), hashlib.sha256).hexdigest()
        return teile[1] if hmac.compare_digest(soll, teile[3]) else None

    def addressed_here(self):
        """Nur Anfragen an diesen PC selbst. Eine Webseite, die ihren eigenen Namen auf 127.0.0.1 umbiegt
        (DNS-Rebinding), erreicht zwar den Port, schickt aber ihren eigenen Namen als Host – die wird abgewiesen."""
        return ON_KISTE or self.headers.get("Host") in LOCAL_HOSTS

    def _read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        body = json.loads(raw) if raw else {}
        if not isinstance(body, dict):
            raise ValueError("Ungültige Anfrage")
        return body

    def do_GET(self):
        if not self.addressed_here():
            return self.fail(403, "Nur lokal erreichbar")
        path = unquote(urlparse(self.path).path)
        if path.startswith("/files/"):
            # kiste: Dateien nur mit Studio-Cookie – außer den Seiten aus „Code“ (zufällige Kennung; ihre Bilder,
            # Stile und Skripte lädt eine abgeschottete Seite ohne Cookie)
            if ZUGANG and not CODE_SEITE.match(path) and not self.studio_cookie():
                return self.fail(403, "Kein Zugang")
            return self.serve_file(path[len("/files/"):])
        if path.startswith(("/vergleiche/", "/vergleiche-vorschau/")):
            # KI-Vergleiche auf Home: wie /files nur mit Studio-Cookie
            if ZUGANG and not self.studio_cookie():
                return self.fail(403, "Kein Zugang")
            vorschau = path.startswith("/vergleiche-vorschau/")
            full = vergleiche_datei(path.split("/", 2)[2])
            if not full:
                return self.fail(404, "Datei nicht gefunden")
            if vorschau and full.lower().endswith(VERGLEICHE_BILDER):
                try:
                    full = vergleiche_vorschau(full)
                except Exception:  # noqa: BLE001 – kaputtes Bild: lieber das Original als gar nichts
                    pass
            info = os.stat(full)
            etag = f'"{info.st_mtime_ns:x}-{info.st_size:x}"'
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                return
            with open(full, "rb") as fh:
                return self.send_file_range(fh, full, etag)
        if path == "/workflow/aktuell":
            if ZUGANG and not self.studio_cookie():
                return self.fail(403, "Kein Zugang")
            return self.serve_current_workflow()
        if not self.trusted():
            return self.fail(403, "Nicht erlaubt")
        if path == "/local/beschaeftigt":  # vor einem Neustart: laufen noch eigene Aufträge?
            return self.send_json(200, beschaeftigt())
        if path == "/local/state":
            with state_lock:
                return self.send_json(200, with_locations(load_state()))
        if path == "/local/einstellungen":
            return self.send_json(200, settings_info())
        if path == "/local/vergleiche":  # Home: die Ordner unter Ergebnisse/KI-Vergleiche
            return self.guarded(lambda: self.send_json(200, vergleiche_liste()))
        if path == "/local/symbole":  # eigene Symbole der Bereiche und Modelle – für Seitenleiste und Kacheln
            return self.send_json(200, load_symbols())
        if path == "/local/app-symbole":
            return self.guarded(lambda: self.send_json(200, app_icon_info()))
        if path == "/local/app-symbol-bild":
            query = dict(p.split("=", 1) for p in urlparse(self.path).query.split("&") if "=" in p)
            return self.guarded(lambda: self.send_png(app_icon_file(unquote(query.get("name", "")) or None)))
        if path == "/labor/status":
            return self.send_json(200, labor_status())
        if path == "/local/system":
            life_sign()
            return self.send_json(200, local_system())
        if path == "/local/leerlauf":
            return self.send_json(200, idle_info())
        if path == "/local/models/auto":
            return self.send_json(200, auto_models())
        if path == "/local/translation":
            return self.guarded(lambda: self.send_json(200, translation_info()))
        if path == "/local/queue":
            return self.send_json(200, queue_info())
        if path == "/local/info":
            query = dict(p.split("=", 1) for p in urlparse(self.path).query.split("&") if "=" in p)
            return self.guarded(lambda: self.send_json(200, result_info(unquote(query.get("url", "")))))
        if path == "/local/tool-prompts":
            return self.send_json(200, tool_prompts_info())
        if path == "/local/tool-styles":
            return self.guarded(lambda: self.send_json(200, tool_styles_info()))
        if path == "/local/projekte":
            return self.guarded(lambda: self.send_json(200, list_projects()))
        parts = path.strip("/").split("/")
        if path == "/local/vocals":
            return self.guarded(lambda: self.send_json(200, list_vocals()))
        if path == "/local/musik":
            return self.guarded(lambda: self.send_json(200, list_musik()))
        if path == "/local/musik/texter":
            return self.guarded(lambda: self.send_json(200, texter_info()))
        if path == "/local/musik/studio":
            return self.guarded(lambda: self.send_json(200, studio_info()))
        if len(parts) == 3 and parts[:2] == ["local", "musik"]:
            return self.guarded(lambda: self.send_json(200, musik_status(parts[2])))
        if path == "/local/stimmen":
            return self.send_json(200, {"stimmen": load_voices()})
        if path == "/local/3d":
            query = dict(p.split("=", 1) for p in urlparse(self.path).query.split("&") if "=" in p)
            return self.guarded(lambda: self.send_json(200, list_threed(query.get("art"))))
        if len(parts) == 3 and parts[:2] == ["local", "3d"]:
            return self.guarded(lambda: self.send_json(200, threed_status(parts[2])))
        if len(parts) == 3 and parts[:2] == ["local", "erweitern"]:
            return self.guarded(lambda: self.send_json(200, extend_status(parts[2])))
        if path == "/local/blender":
            query = dict(p.split("=", 1) for p in urlparse(self.path).query.split("&") if "=" in p)
            return self.guarded(lambda: self.send_json(200, blender_info(unquote(query.get("projekt", "")) or None)))
        if path == "/local/szenen":
            return self.guarded(lambda: self.send_json(200, list_szenen()))
        if path == "/local/vocals/texte":
            return self.guarded(lambda: self.send_json(200, list_texts()))
        if len(parts) == 3 and parts[:2] == ["local", "vocals"]:
            return self.guarded(lambda: self.send_json(200, vocals_status(parts[2])))
        if len(parts) == 3 and parts[:2] == ["local", "pattern"]:
            return self.guarded(lambda: self.send_json(200, pattern_status(parts[2])))
        if path == "/local/kleidung3d":
            return self.guarded(lambda: self.send_json(200, {"fehlt": garment3d_missing()}))
        if path == "/local/werkstatt-ablaeufe":
            return self.guarded(lambda: self.send_json(200, load_ablaeufe()))
        if parts[:2] == ["local", "modelltraining"] and len(parts) <= 3:
            return self.guarded(lambda: self.send_json(200, modelltraining_abfrage(parts)))
        if path == "/local/raeume":
            return self.guarded(lambda: self.send_json(200, {"raeume": list_raeume()}))
        if path == "/local/szene-kopie":  # „Blend“-Knopf im Licht-Baustein: Stand der Kopie und des Fensters
            return self.guarded(lambda: self.send_json(200, szene_kopie_stand()))
        if len(parts) == 3 and parts[:2] == ["local", "modell"]:
            return self.guarded(lambda: self.send_json(200, modell_status(parts[2])))
        if len(parts) == 3 and parts[:2] == ["local", "live"]:  # Live-Blender: Stand und neuestes Bild
            return self.guarded(lambda: self.send_json(200, live_status(parts[2])))
        if len(parts) == 3 and parts[:2] == ["local", "kleidung3d"]:
            return self.guarded(lambda: self.send_json(200, garment3d_status(parts[2])))
        if len(parts) == 3 and parts[0] == "requests" and parts[2] == "status":
            return self.guarded(lambda: self.send_json(200, code_status(parts[1]) or chain_status(parts[1]) or
                                                       vivix_status(parts[1]) or status_of(parts[1])))
        if path == "/local/vivix/guthaben":  # Generieren-Knopf: Kosten und Kontostand (W und A)
            return self.guarded(lambda: self.send_json(200, vivix_guthaben()))
        self.fail(404, "Unbekannte Adresse")

    def do_POST(self):
        if not self.addressed_here():
            return self.fail(403, "Nur lokal erreichbar")
        path = unquote(urlparse(self.path).path)
        if not self.trusted():
            return self.fail(403, "Nicht erlaubt")
        parts = path.strip("/").split("/")
        rolle = self.headers.get("X-KI-Rolle") if ZUGANG else None  # nur mit Schlüssel (trusted) gesetzt
        self.besitzer = None  # dieselbe Verbindung (keep-alive) trägt mehrere Anfragen
        if rolle == VIDEO01:
            nein = self.video01_sperre(path, parts)
            if nein:
                return self.fail(403, nein)
        if path == "/local/lebenszeichen":
            life_sign()
            return self.send_json(200, {"ok": True})
        if len(parts) == 3 and parts[0] == "requests" and parts[2] == "cancel":
            if cancel_text_job(parts[1]):  # Steckbrief, Anprobe-Text oder Mappe der Werkstatt
                return self.send_json(202, {"status": "canceled"})
            if parts[1] in code_jobs:
                code_jobs[parts[1]]["cancel"].set()
                with render_lock:
                    render_queue[:] = [job for job in render_queue if job["id"] != parts[1]]
                if code_jobs[parts[1]]["status"] == "queued":
                    code_jobs[parts[1]]["status"] = "canceled"
                return self.send_json(202, {"status": "canceled"})
            return self.guarded(lambda: (cancel(parts[1]), self.send_json(202, {"status": "canceled"})))
        if path == "/local/state":
            return self.guarded(lambda: self.send_json(200, change_state(self.read_body(), rolle)))
        if path == "/local/vivix/schluessel":  # Rechner-Menü: Schlüssel löschen oder neu eintragen
            return self.guarded(lambda: self.send_json(200, vivix_schluessel_aendern(self.read_body())))
        if path == "/local/einstellungen":
            return self.guarded(lambda: self.send_json(200, change_settings(self.read_body())))
        if path == "/local/app-symbole":
            return self.guarded(lambda: self.send_json(200, change_app_icon(self.read_body())))
        if path == "/local/einstellungen/ordner-waehlen":
            return self.guarded(lambda: self.send_json(200, choose_folder(str(self.read_body().get("art")))))
        if path.startswith("/local/website/"):  # Code-Werkstatt (code-werkstatt.py)
            return self.guarded(lambda: self.send_json(200, code_werkstatt_aktion(path[len("/local/website/"):],
                                                                                 self.read_body())))
        if path == "/local/zuschneiden":
            return self.guarded(lambda: self.send_json(200, crop_picture(self.read_body())))
        if path == "/local/erweitern":
            return self.guarded(lambda: self.send_json(200, start_extend(self.read_body())))
        if path == "/local/translation":
            return self.guarded(lambda: self.send_json(200, change_translation(self.read_body())))
        if path == "/local/tool-prompts":
            return self.guarded(lambda: self.send_json(200, change_tool_prompt(self.read_body())))
        if path == "/local/tool-styles":
            return self.guarded(lambda: self.send_json(200, change_tool_styles(self.read_body())))
        if path == "/local/show":
            return self.guarded(lambda: self.send_json(200, show_result(self.read_body().get("url"))))
        if path == "/local/fabric":
            return self.guarded(lambda: self.text_job(lambda data, job_id: fabric_profile(data.get("url"), job_id)))
        if path == "/local/mappe":
            return self.guarded(lambda: self.text_job(make_folder))
        if path == "/local/projekte":
            return self.guarded(lambda: self.send_json(200, project_action(self.read_body())))
        if path == "/local/anprobe-text":
            return self.guarded(lambda: self.text_job(tryon_instruction))
        if path == "/local/projekt":
            return self.guarded(lambda: self.send_json(200, make_project(self.read_body())))
        if path == "/local/modelltraining":
            return self.guarded(lambda: self.send_json(200, modelltraining_aktion(self.read_body())))
        if path == "/local/pattern":
            def submit_pattern():
                data = self.read_body()
                self.send_json(200, {"id": enqueue_pattern(data.get("url"), data.get("freigeben") is True,
                                                           pattern_options(data))})
            return self.guarded(submit_pattern)
        if path == "/local/vocals":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_vocals(self.read_body())}))
        if path == "/local/vocals-aktion":
            return self.guarded(lambda: self.send_json(200, vocals_action(self.read_body())))
        if path == "/local/musik":
            return self.guarded(lambda: self.send_json(200, enqueue_musik(self.read_body())))
        if path == "/local/musik-aktion":
            return self.guarded(lambda: self.send_json(200, musik_action(self.read_body())))
        if path == "/local/musik-ordner":
            return self.guarded(lambda: self.send_json(200, musik_folder(self.read_body())))
        if path == "/local/musik-stimme-loeschen":
            return self.guarded(lambda: self.send_json(200, musik_voice_delete(self.read_body())))
        if path == "/local/musik/analyse":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_musik_analyse(self.read_body())}))
        if path == "/local/musik/texter":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_texter(self.read_body())}))
        if path == "/local/musik/studio":
            return self.guarded(lambda: self.send_json(200, studio_action(self.read_body())))
        if path == "/local/musik/studio-auftrag":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_studio(self.read_body())}))
        if path == "/local/musik/stimmmodell-loeschen":
            return self.guarded(lambda: self.send_json(200, voice_model_delete(self.read_body())))
        if path == "/local/vocals/texte":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_text(self.read_body())}))
        if path == "/local/vocals/texte-aktion":
            return self.guarded(lambda: self.send_json(200, text_action(self.read_body())))
        if path == "/local/3d":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_threed(self.read_body())}))
        if path == "/local/3d-aktion":
            return self.guarded(lambda: self.send_json(200, threed_action(self.read_body())))
        if path == "/local/blender/chat":
            return self.guarded(lambda: self.send_json(200, blender_chat(self.read_body())))
        if path == "/local/blender-aktion":
            return self.guarded(lambda: self.send_json(200, blender_action(self.read_body())))
        if path == "/local/stimmen":
            return self.guarded(lambda: self.send_json(200, change_voices(self.read_body())))
        if len(parts) == 4 and parts[:2] == ["local", "vocals"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_vocals(parts[2]), self.send_json(202, {"status": "canceled"})))
        if len(parts) == 4 and parts[:2] == ["local", "musik"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_musik(parts[2]), self.send_json(202, {"status": "canceled"})))
        if len(parts) == 4 and parts[:2] == ["local", "3d"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_threed(parts[2]), self.send_json(202, {"status": "canceled"})))
        if len(parts) == 4 and parts[:2] == ["local", "pattern"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_pattern(parts[2]), self.send_json(202, {"status": "canceled"})))
        if path == "/local/kleidung3d":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_garment3d(self.read_body())}))
        if path == "/local/modell":
            return self.guarded(lambda: self.send_json(200, {"id": enqueue_modell(self.read_body())}))
        if path == "/local/szene-kopie":  # „Blend“-Knopf: die Szene als Kopie bauen und in Blender öffnen
            return self.guarded(lambda: self.send_json(200, szene_kopie_oeffnen(self.read_body())))
        if path == "/local/modell-glb":  # Shot-Planer „Speed“: die Figur als GLB für three.js
            return self.guarded(lambda: self.send_json(200, modell_glb(self.read_body())))
        if path == "/local/live":  # Live-Blender: eine Sitzung starten
            return self.guarded(lambda: self.send_json(200, {"id": live_starten(self.read_body())}))
        if len(parts) == 4 and parts[:2] == ["local", "live"] and parts[3] == "bild":
            return self.guarded(lambda: self.send_json(200, live_bild(parts[2], self.read_body())))
        if len(parts) == 4 and parts[:2] == ["local", "live"] and parts[3] == "ende":
            return self.guarded(lambda: (live_ende(parts[2]), self.send_json(202, {"status": "ende"})))
        if path == "/local/werkstatt-laeufer":
            return self.guarded(lambda: self.send_json(200, laeufer_melden(self.read_body())))
        if path == "/local/werkstatt-ablaeufe":
            length = int(self.headers.get("Content-Length") or 0)
            return self.guarded(lambda: self.send_json(200, save_ablaeufe(self.read_body(), length)))
        if path == "/local/modell-pruefen":
            return self.guarded(lambda: self.send_json(200, modell_pruefen(self.read_body())))
        if path == "/local/daz-posen":
            return self.guarded(lambda: self.send_json(200, daz_posen(self.read_body())))
        if path == "/local/modell-sammlung":
            return self.guarded(lambda: self.send_json(200, modell_sammlung(self.read_body())))
        if path == "/local/modell-ordner-waehlen":
            return self.guarded(lambda: self.send_json(200, modell_ordner_waehlen(self.read_body())))
        if len(parts) == 4 and parts[:2] == ["local", "modell"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_modell(parts[2]), self.send_json(202, {"status": "canceled"})))
        if path == "/local/kleidung3d-aktion":
            return self.guarded(lambda: self.send_json(200, garment3d_action(self.read_body())))
        if len(parts) == 4 and parts[:2] == ["local", "kleidung3d"] and parts[3] == "cancel":
            return self.guarded(lambda: (cancel_garment3d(parts[2]), self.send_json(202, {"status": "canceled"})))
        if path == "/local/models/open":
            return self.guarded(lambda: self.send_json(200, open_models_folder(self.read_body().get("art"))))
        if path == "/local/workflow/zuletzt":  # „ComfyUI-Rohform“ in der Werkstatt
            return self.guarded(lambda: self.send_json(200, show_last_sent()))
        if path == "/local/workflow/save":
            return self.guarded(lambda: self.send_json(200, save_workflow(bool(self.read_body().get("zeigen")))))
        if path == "/local/workflow":
            def preview():
                data = self.read_body()
                self.send_json(200, preview_workflow(str(data.get("model") or ""), data.get("body")))
            return self.guarded(preview)
        if path == "/local/upload/delete":
            return self.guarded(lambda: self.send_json(200, delete_upload(self.read_body().get("url"))))
        if path == "/local/sammelordner":
            return self.guarded(lambda: self.send_json(200, reference_sheet(self.read_body())))
        if path == "/local/charakter-blatt":  # Charakter-Workflow: Felder → Blatt + Ergebnis-Ordner
            return self.guarded(lambda: self.send_json(200, charakter_blatt_ablegen(self.read_body())))
        if path == "/local/shot-blatt":  # Shot-Planer „Blatt fertigstellen“: veredeln, freistellen, Blatt (Warteschlange)
            if ON_KISTE:
                return self.fail(404, "An kiste rechnen nur die Modelle mit „(Labor)“ im Namen.")
            return self.guarded(lambda: self.send_json(
                200, {"request_id": enqueue_shot_blatt(self.read_body()), "status": "queued"}))
        if path == "/local/licht-uebertragen":
            return self.guarded(lambda: self.send_json(200, licht_uebertragen(self.read_body())))
        if path == "/local/tiefenschaerfe":  # Shooting: Hintergrund unscharf, Person scharf
            return self.guarded(lambda: self.send_json(200, tiefenschaerfe(self.read_body())))
        if path == "/local/ansichten":
            return self.guarded(lambda: self.text_job(describe_views))
        if path == "/local/charakter-details":  # Character Sheet Pro: Gemma nennt die Details der Figur
            return self.guarded(lambda: self.text_job(charakter_details))
        if path == "/local/beschreiben":
            return self.guarded(lambda: self.text_job(describe_picture))
        if path == "/local/vorschlag":
            return self.guarded(lambda: self.text_job(suggest_description))
        if path == "/local/prompt-verbessern":
            return self.guarded(lambda: self.text_job(improve_prompt))
        if path == "/files/delete":
            return self.guarded(lambda: self.send_json(200, {"deleted": delete_files(self.read_body(), rolle)}))
        if path == "/files/generate-upload-url":
            return self.guarded(lambda: self.send_json(200, create_upload(self.read_body())))
        if path in ("/labor/start", "/labor/stop"):
            return self.send_json(200, labor_control(path.rsplit("/", 1)[1]))
        model = path.strip("/")
        if ON_KISTE and model in CODE_MODELS:
            return self.fail(404, "Code-Modelle laufen an kiste noch nicht – dort rechnen nur die „(Labor)“-Modelle.")
        if model in CODE_MODELS:
            return self.guarded(lambda: self.send_json(
                200, {"request_id": submit_code(model, self.read_body()), "status": "queued"}))
        if model == "labor/ltx-2.5-storyboard":  # mehrere Abschnitte nacheinander – nur auf KI-Kiste
            if not KI_KISTE:
                return self.fail(404, "Das Storyboard läuft nur im Studio auf KI-Kiste.")
            return self.guarded(lambda: self.send_json(
                200, {"request_id": enqueue_storyboard(model, self.read_body()), "status": "queued"}))
        if model in LABOR_WORKFLOWS and KI_KISTE:
            # kiste: die großen Modelle rechnen hier selbst – über die normale Warteschlange
            labor_bau = LABOR_WORKFLOWS[model][2]
            return self.guarded(lambda: self.send_json(200, {"request_id": enqueue_render(
                model, self.read_body(), lambda body: kiste_bau(model, labor_bau, body)), "status": "queued"}))
        if model in LABOR_WORKFLOWS:
            return self.guarded(lambda: self.send_json(
                200, {"request_id": submit_labor(model, self.read_body()), "status": "queued"}))
        if ON_KISTE and model in WORKFLOWS:
            return self.fail(404, "An kiste rechnen nur die Modelle mit „(Labor)“ im Namen.")
        if model in ("vivix/w1.2", "vivix/a1") and not ON_KISTE:  # Cloud: kostet Vivix-Guthaben
            starten = vivix_w_auftrag if model == "vivix/w1.2" else vivix_a_auftrag
            return self.guarded(lambda: self.send_json(
                200, {"request_id": starten(self.read_body()), "status": "queued"}))
        if model == "local/wan-2.2-5b-kette":
            return self.guarded(lambda: self.send_json(
                200, {"request_id": enqueue_keyframes(model, self.read_body()), "status": "queued"}))
        build = workflow_builder(model)
        if not build:
            return self.fail(404, f"„{model}“ gibt es hier nicht (Higgsfield-Cloud oder noch nicht "
                                  "freigeschaltet). Wähle ein Modell mit „(lokal)“ im Namen.")

        def submit():
            # in die Warteschlange; render_worker übersetzt, baut und schickt ab, wenn er dran ist
            self.send_json(200, {"request_id": enqueue_render(model, self.read_body(), build), "status": "queued"})
        self.guarded(submit)

    def video01_sperre(self, path, parts):
        """None, wenn Video 01 das darf, sonst der Grund. Erlaubt: Bild-/Video-Aufträge (mit Besitzer), Hochladen,
        Stand (nur eigene Läufe), eigene Dateien löschen, eigene Aufträge abbrechen."""
        if len(parts) == 3 and parts[0] == "requests" and parts[2] == "cancel":
            return None if parts[1] in VIDEO01_IDS else "Video 01 kann nur eigene Aufträge abbrechen."
        if path in VIDEO01_POST:
            return None
        model = path.strip("/")
        if model in LABOR_WORKFLOWS or model == "labor/ltx-2.5-storyboard" or (
                not path.startswith(("/files/", "/labor/")) and workflow_builder(model)):  # kiste: local/… sind die Erzeuger
            self.besitzer = VIDEO01
            return None
        return "Das ist für Video 01 nicht freigeschaltet – nur Bilder und Videos erstellen und ansehen."

    def read_body(self):
        body = self._read_body()
        if getattr(self, "besitzer", None):
            body["_besitzer"] = self.besitzer
        return body

    def text_job(self, run):
        """Sofort-Auftrag der Werkstatt: mit „auftrag“ in der Anfrage über /requests/<auftrag>/cancel abbrechbar."""
        data = self.read_body()
        job_id = text_job_start(data)
        try:
            result = run(data, job_id)
        finally:
            text_job_end(job_id)
        self.send_json(200, result)

    def guarded(self, action):
        try:
            action()
        except ComfyDown:
            self.fail(503, "ComfyUI läuft nicht. Starte es über das ComfyUI-Symbol auf dem Desktop.")
        except LaborDown as err:
            self.fail(503, str(err))
        except (ValueError, KeyError) as err:
            self.fail(400, str(err))
        except (OSError, subprocess.SubprocessError) as err:  # z. B. Chrome/ffmpeg-Zeitlimit, Datei fehlt
            self.fail(500, f"Das hat nicht geklappt: {err}")

    def cors(self):
        origin = self.headers.get("Origin")
        if origin in STUDIO_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            if ZUGANG:
                self.send_header("Access-Control-Allow-Credentials", "true")

    def do_OPTIONS(self):
        """Vorabfrage des Browsers vor dem Upload (PUT von Port 3000 an Port 8189)."""
        if not self.addressed_here():
            return self.fail(403, "Nur lokal erreichbar")
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "PUT")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_PUT(self):
        if not self.addressed_here():
            return self.fail(403, "Nur lokal erreichbar")
        parts = unquote(urlparse(self.path).path).strip("/").split("/")
        ticket = upload_tickets.pop(parts[1], None) if len(parts) == 2 and parts[0] == "uploads" else None
        if not ticket or ticket[2] < time.time():
            return self.fail(403, "Der Upload-Link ist ungültig oder abgelaufen.")
        name, content_type, _ = ticket
        length = int(self.headers.get("Content-Length") or 0)
        if self.headers.get("Content-Type") != content_type or not 0 < length <= MAX_UPLOAD:
            return self.fail(400, "Die Datei passt nicht zum Upload-Link oder ist größer als 2 GB.")
        target = os.path.join(OUTPUT_DIR, UPLOAD_SUBFOLDER, name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target + ".teil", "wb") as fh:
            left = length
            while left:
                chunk = self.rfile.read(min(left, 1024 * 1024))
                if not chunk:
                    break
                fh.write(chunk)
                left -= len(chunk)
        if left:
            os.remove(target + ".teil")
            return self.fail(400, "Der Upload wurde abgebrochen.")
        os.replace(target + ".teil", target)
        os.makedirs(MATERIAL_DIR, exist_ok=True)
        try:
            os.link(target, os.path.join(MATERIAL_DIR, name))
        except OSError:
            shutil.copy2(target, os.path.join(MATERIAL_DIR, name))
        print(f"[bruecke] Arbeitsmaterial gespeichert: {name}", flush=True)
        self.send_response(200)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def serve_file(self, rel):
        full = os.path.realpath(os.path.join(OUTPUT_DIR, rel))
        if not full.startswith(OUTPUT_DIR + os.sep) or not os.path.isfile(full):
            return self.fail(404, "Datei nicht gefunden")
        # ComfyUI vergibt Dateinamen neu, wenn die letzten gelöscht wurden – der Browser darf ein Bild also
        # nicht ungefragt behalten: er fragt kurz nach (ETag) und bekommt meist nur „unverändert“ (304).
        info = os.stat(full)
        etag = f'"{info.st_mtime_ns:x}-{info.st_size:x}"'
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Vary", "Origin")
            if self.headers.get("Origin") in STUDIO_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin"))
                if ZUGANG:
                    self.send_header("Access-Control-Allow-Credentials", "true")
            self.end_headers()
            return
        if full.lower().endswith((".html", ".htm", ".xhtml")):
            return self.send_page(full, etag)
        # Nur den angefragten Bereich lesen und in Blöcken schicken: Videos (bis 2 GB) nicht bei jeder
        # Range-Anfrage ganz in den Speicher laden – der Browser schickt beim Spulen viele davon.
        with open(full, "rb") as fh:
            self.send_file_range(fh, full, etag)

    def send_page(self, full, etag):
        """Erzeugte Webseiten (Bereich Code) laufen abgeschottet mit eigener, undurchsichtiger Herkunft: Sie
        können weder /files (Bilder mit Prompts, Transkripte …) noch Ollama lesen – beide geben die Herkunft
        „null“ nicht frei. Weil localStorage dann fehlt, ersetzt ein kleines Skript ihn durch einen Speicher,
        der hält, solange die Seite offen ist (Highscores …). Sicherheitsprüfung 17.11.2026."""
        with open(full, "rb") as fh:
            page = fh.read()
        head = re.search(rb"<head[^>]*>", page, re.IGNORECASE)
        at = head.end() if head else 0
        page = page[:at] + PAGE_STORAGE_SHIM + page[at:]
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy", "sandbox allow-scripts allow-modals allow-pointer-lock")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(page)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("ETag", etag)
        self.end_headers()
        try:
            self.wfile.write(page)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_file_range(self, fh, full, etag):
        # Teilstücke (Range) erlauben, damit Browser in Videos spulen können
        size, status = os.fstat(fh.fileno()).st_size, 200
        start, end = 0, size - 1
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
        if match and any(match.groups()):
            first, last = match.groups()
            start = int(first) if first else max(0, size - int(last))
            end = min(int(last), size - 1) if first and last else size - 1
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            status = 206
        length = max(0, end - start + 1)
        self.send_response(status)
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("X-Content-Type-Options", "nosniff")
        if full.lower().endswith((".svg", ".xml")):
            self.send_header("Content-Security-Policy", "sandbox")  # direkt geöffnet: keine Skripte
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("ETag", etag)
        # wann das Ergebnis entstand: der Download-Knopf stellt es dem Dateinamen voran (siehe download-media.ts)
        self.send_header("Last-Modified", formatdate(os.path.getmtime(full), usegmt=True))
        # Kacheln laden ohne Origin (keine Freigabe), der Download-Knopf mit: getrennt zwischenspeichern,
        # sonst bekommt der Download die Kopie ohne Freigabe und scheitert.
        self.send_header("Vary", "Origin")
        origin = self.headers.get("Origin")
        if origin in STUDIO_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            if ZUGANG:
                self.send_header("Access-Control-Allow-Credentials", "true")
        self.end_headers()
        fh.seek(start)
        try:
            while length > 0:
                block = fh.read(min(length, 1 << 20))  # 1 MiB je Block
                if not block:
                    break  # Datei wurde inzwischen kürzer
                self.wfile.write(block)
                length -= len(block)
        except (BrokenPipeError, ConnectionResetError):
            pass  # der Browser bricht Range-Anfragen beim Spulen oft ab – kein Fehler


# --- Modelltraining: eigene Charaktere als LoRA für FLUX.2 Klein (eigene Datei, damit hier wenig dazukommt) ---
try:
    # hinten anhängen: training.py, venv/ … sollen keine gleichnamigen Module verdecken
    sys.path.append(os.path.join(STUDIO_DIR, "modelltraining"))
    import bruecke_training as modelltraining
except Exception as err:  # noqa: BLE001 – Ordner fehlt (kiste) oder Fehler darin: alles andere läuft weiter
    if not isinstance(err, ImportError):
        print(f"[bruecke] Modelltraining nicht geladen: {err}", flush=True)
    modelltraining = None


def mit_charakter(workflow, body):
    return modelltraining.charakter_einhaengen(workflow, body) if modelltraining else workflow


def modelltraining_abfrage(parts):
    if not modelltraining:
        raise ValueError("Modelltraining ist auf diesem Rechner nicht eingerichtet (Ordner modelltraining).")
    return modelltraining.abfrage(parts)


def modelltraining_aktion(data):
    if not modelltraining:
        raise ValueError("Modelltraining ist auf diesem Rechner nicht eingerichtet (Ordner modelltraining).")
    return modelltraining.aktion(data)


if __name__ == "__main__":
    if "--nur-modelle" in sys.argv:  # an kiste per Timer (ki-modelle.timer): Übersicht auch ohne laufendes Studio
        sync_models()
        sys.exit(0)
    read_places()
    with state_lock:
        sync_results(load_state())
    os.makedirs(MATERIAL_DIR, exist_ok=True)
    if not ON_KISTE and not KI_KISTE:  # an kiste übernimmt das der Timer bzw. ki-modelle-laden
        threading.Thread(target=keep_models_synced, daemon=True).start()
        threading.Thread(target=keep_auto_models, daemon=True).start()
    if KI_KISTE:
        threading.Thread(target=kiste_leerlauf, daemon=True).start()
    # ace-server einer früheren Sitzung beenden (hielte sonst die Grafikkarte) – vor dem Worker, damit kein Musik-Auftrag
    # ihn schon übernommen hat
    if ace_foreign_pid():
        ace_stop()
    threading.Thread(target=render_worker, daemon=True).start()
    threading.Thread(target=naming_worker, daemon=True).start()
    if modelltraining:  # unterbrochene Trainings wieder einreihen
        modelltraining.einrichten(sys.modules[__name__])
    print(f"[bruecke] {URHEBER}", flush=True)
    print(f"[bruecke] lauscht auf http://{HOST}:{PORT} -> ComfyUI {COMFY}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
