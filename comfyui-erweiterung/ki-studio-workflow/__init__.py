"""KI-Studio: zeigt im ComfyUI-Fenster „Aktuellen Workflow anzeigen“ den Workflow, den das Studio
gerade verwendet (von der Brücke ~/ki-studio/comfy-bruecke.py, /workflow/aktuell).

Die Erweiterung in js/ wird nur aktiv, wenn ComfyUI mit ?kistudio in der Adresse geöffnet wird; normales
Arbeiten in ComfyUI bleibt unberührt. Dazu ein Knoten für die Workflows der Brücke: „Speicher freigeben“.
Entfernen: diesen Ordner löschen und ComfyUI neu starten.
"""
import comfy.model_management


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


NODE_CLASS_MAPPINGS = {"KIStudioSpeicherFreigeben": KIStudioSpeicherFreigeben}
NODE_DISPLAY_NAME_MAPPINGS = {"KIStudioSpeicherFreigeben": "Speicher freigeben (KI-Studio)"}
WEB_DIRECTORY = "./js"
