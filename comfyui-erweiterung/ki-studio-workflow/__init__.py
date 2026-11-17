"""KI-Studio: zeigt im ComfyUI-Fenster „Aktuellen Workflow anzeigen“ den Workflow, den das Studio
gerade verwendet (von der Brücke ~/ki-studio/comfy-bruecke.py, /workflow/aktuell).

Die Erweiterung in js/ wird nur aktiv, wenn ComfyUI mit ?kistudio in der Adresse geöffnet wird; normales
Arbeiten in ComfyUI bleibt unberührt. Dazu ein Knoten für die Workflows der Brücke: „Speicher freigeben“.
Außerdem nimmt ComfyUI nur noch Anfragen an 127.0.0.1/localhost an (gegen DNS-Rebinding).
Entfernen: diesen Ordner löschen und ComfyUI neu starten.
"""
import ipaddress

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


@web.middleware
async def nur_lokal(request, handler):
    """ComfyUI nimmt sonst jede Host-Kopfzeile an: Eine Webseite, die ihren Namen auf 127.0.0.1 umbiegt
    (DNS-Rebinding), könnte den Verlauf lesen und Aufträge schicken. Nur Anfragen an diesen PC selbst
    (Sicherheitsprüfung 17.11.2026)."""
    name = (request.url.host or "").strip("[]")
    try:
        local = name == "localhost" or ipaddress.ip_address(name).is_loopback
    except ValueError:
        local = False
    if not local:
        return web.Response(status=403, text="Nur lokal erreichbar")
    return await handler(request)


PromptServer.instance.app.middlewares.append(nur_lokal)

NODE_CLASS_MAPPINGS = {"KIStudioSpeicherFreigeben": KIStudioSpeicherFreigeben}
NODE_DISPLAY_NAME_MAPPINGS = {"KIStudioSpeicherFreigeben": "Speicher freigeben (KI-Studio)"}
WEB_DIRECTORY = "./js"
