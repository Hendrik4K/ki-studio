"""KI-Studio: zeigt im ComfyUI-Fenster „Aktuellen Workflow anzeigen“ den Workflow, den das Studio
gerade verwendet (von der Brücke ~/ki-studio/comfy-bruecke.py, /workflow/aktuell).

Die Erweiterung in js/ wird nur aktiv, wenn ComfyUI mit ?kistudio in der Adresse geöffnet wird; normales
Arbeiten in ComfyUI bleibt unberührt. Dazu ein Knoten für die Workflows der Brücke: „Speicher freigeben“.
Außerdem nimmt ComfyUI nur noch Anfragen an 127.0.0.1/localhost an (gegen DNS-Rebinding).
Auf dem Labor-PC kiste (Mehrbenutzer-PC, KI_ZUGANG_DATEI gesetzt) zusätzlich nur mit Zugang: die Brücke
schickt den Schlüssel als X-KI-Zugang, ein Browser braucht das signierte Studio-Cookie ki_zugang.
Entfernen: diesen Ordner löschen und ComfyUI neu starten.
"""
import hashlib
import hmac
import ipaddress
import os
import time

import comfy.model_management
from aiohttp import web
from server import PromptServer


class KIStudioSpeicherFreigeben:
    """Nimmt alle Modelle von der Grafikkarte und reicht das Latent unverändert weiter. Die Brücke setzt ihn bei
    Wan-Videos zwischen Rechnen und Entpacken: ohne „dynamic VRAM“ (comfyui-start.sh) blieben dort über 6 GB des
    Videomodells liegen, und das Entpacken scheiterte am Speicher (Videotest 5.11.2026)."""

    CATEGORY = "KI-Studio"
    RETURN_TYPES = ("LATENT",)
    FUNCTION = "freigeben"

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"samples": ("LATENT",)}}

    def freigeben(self, samples):
        comfy.model_management.unload_all_models()
        comfy.model_management.soft_empty_cache()
        return (samples,)


def _zugang():
    """Schlüssel für den Labor-PC kiste aus KI_ZUGANG_DATEI. None = nicht gesetzt (Hendriks PC: wie bisher),
    "" = gesetzt, aber unlesbar – dann bleibt ComfyUI ganz zu, statt ohne Prüfung offen zu sein."""
    pfad = os.environ.get("KI_ZUGANG_DATEI")
    if not pfad:
        return None
    try:
        with open(pfad) as fh:
            wert = fh.read().strip()
    except OSError:
        return ""
    return wert if len(wert) >= 32 else ""


ZUGANG = _zugang()
COOKIE_ROLLEN = ("fern", "vor-ort")  # das Zuschauerfenster braucht ComfyUI nicht


def _cookie_gueltig(wert):
    """Studio-Cookie v1.<rolle>.<ablauf>.<hmac> (siehe studio/lib/studio/zugang.ts)."""
    teile = (wert or "").split(".")
    if len(teile) != 4 or teile[0] != "v1" or teile[1] not in COOKIE_ROLLEN or not teile[2].isdigit():
        return False
    if int(teile[2]) < time.time():
        return False
    soll = hmac.new(ZUGANG.encode(), f"cookie.{teile[1]}.{teile[2]}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(soll, teile[3])


@web.middleware
async def nur_lokal(request, handler):
    """ComfyUI nimmt sonst jede Host-Kopfzeile an: Eine Webseite, die ihren Namen auf 127.0.0.1 umbiegt
    (DNS-Rebinding), könnte den Verlauf lesen und Aufträge schicken. Nur Anfragen an diesen PC selbst
    (Sicherheitsprüfung 17.11.2026). Auf kiste erreicht jedes Konto 127.0.0.x – dort zusätzlich nur mit Zugang."""
    name = (request.url.host or "").strip("[]")
    try:
        local = name == "localhost" or ipaddress.ip_address(name).is_loopback
    except ValueError:
        local = False
    if not local:
        return web.Response(status=403, text="Nur lokal erreichbar")
    if ZUGANG is not None:
        schluessel = request.headers.get("X-KI-Zugang", "")
        if not ZUGANG or not (hmac.compare_digest(schluessel.encode(), ZUGANG.encode())
                              or _cookie_gueltig(request.cookies.get("ki_zugang"))):
            return web.Response(status=403, text="Kein Zugang")
    return await handler(request)


PromptServer.instance.app.middlewares.append(nur_lokal)

NODE_CLASS_MAPPINGS = {"KIStudioSpeicherFreigeben": KIStudioSpeicherFreigeben}
NODE_DISPLAY_NAME_MAPPINGS = {"KIStudioSpeicherFreigeben": "Speicher freigeben (KI-Studio)"}
WEB_DIRECTORY = "./js"
