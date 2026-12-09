import { SEED_FELD, seedBody } from "../tuning"
import type { ModelEntry } from "../types"

/** Vivix (Cloud-API, Hendrik 08.12.2026): rechnet nicht hier, sondern bei Vivix – kostet echtes Guthaben.
    Die Brücke lädt die Bilder hoch, gibt den Auftrag ab und holt das MP4 (comfy-bruecke.py, vivix_*).
    Preise: lib/studio/vivix-preise.ts (Credits auf dem Generieren-Knopf). */

/** Anzeige-Name der Tempostufe → Vivix-Modell */
export const VIVIX_TEMPO: Record<string, string> = {
  Standard: "vivix-w1.2",
  Auto: "vivix-w1.2-auto",
  Fast: "vivix-w1.2-fast",
  "Ultra Fast": "vivix-w1.2-ultrafast",
}

/** Eingabe-Arten von W1.2 (mediaModes): „frames“ heißt so wie bei den anderen Start-/Endbild-Modellen */
export const VIVIX_START_ENDE = "frames"
export const VIVIX_REFERENZEN = "referenzen"

const vivixW12: ModelEntry = {
  id: "vivix-w1.2",
  surface: "video",
  label: "Vivix W1.2 (Cloud)",
  // Start-/Endbild ODER bis zu 8 Referenzbilder (Vivix kann beides nicht zusammen): die Umschaltung
  // im Dock wählt eine der beiden Eingabe-Arten (components/studio/vivix-bedienung.tsx)
  roles: { start: 1, end: 1, reference: 8 },
  mediaModes: [
    { id: VIVIX_START_ENDE, label: "Start-/Endbild", roles: { start: 1, end: 1 } },
    { id: VIVIX_REFERENZEN, label: "Referenzen", roles: { reference: 8 } },
  ],
  // eigene Regler: Tempo unter Generate, Dauer als Schieberegler; der Seed bleibt in den Einstellungen
  dockFixed: ["tempo", "duration"],
  requirePrompt: true,
  settings: {
    tempo: { type: "enum", values: Object.keys(VIVIX_TEMPO), default: "Standard" },
    aspectRatio: { type: "enum", values: ["16:9", "9:16", "1:1", "4:3", "3:4"], default: "16:9" },
    resolution: { type: "enum", values: ["720p", "1080p", "1440p"], default: "720p" },
    duration: { type: "range", min: 5, max: 15, default: 5, step: 1 },
    seed: SEED_FELD,
  },
  order: -3,
  info: {
    runsOn: "vivix",
    vramGb: 0,
    released: "Dez. 2026",
    strengths:
      "Cloud-Video 5–15 s bis 2K, aus Text, Start-/Endbild oder bis zu 8 Referenzbildern – schnell, zahlt mit W-Credits.",
  },
  toPlatform: (plane) => {
    const referenzen = (plane.media.reference ?? []).map((item) => item.url)
    const start = plane.media.start?.[0]?.url
    const ende = plane.media.end?.[0]?.url
    if (referenzen.length && (start || ende))
      throw new Error("Vivix kann Start-/Endbild und Referenzbilder nicht zusammen – bitte eins von beiden.")
    return {
      path: "vivix/w1.2",
      body: {
        modell: VIVIX_TEMPO[String(plane.settings.tempo)] ?? "vivix-w1.2",
        prompt: plane.prompt.text.trim(),
        aspect_ratio: plane.settings.aspectRatio,
        resolution: plane.settings.resolution,
        duration: plane.settings.duration,
        start_image_url: start,
        end_image_url: ende,
        reference_image_urls: referenzen,
        ...seedBody(plane),
      },
    }
  },
}

const vivixA1: ModelEntry = {
  id: "vivix-a1",
  surface: "video",
  label: "Vivix A1 Avatar (Cloud)",
  roles: { start: 1, audio: 1 },
  requiredRoles: ["start", "audio"],
  settings: {
    aspectRatio: { type: "enum", values: ["16:9", "9:16"], default: "9:16" },
    resolution: { type: "enum", values: ["720p", "480p"], default: "720p" },
  },
  order: -2,
  info: {
    runsOn: "vivix",
    vramGb: 0,
    released: "2026",
    strengths:
      "Sprechender Avatar: ein Gesicht (Startbild) spricht zu deiner Tonspur, Lippen passend – zahlt mit A-Credits.",
  },
  toPlatform: (plane) => ({
    path: "vivix/a1",
    body: {
      prompt: plane.prompt.text.trim(),
      start_image_url: plane.media.start?.[0]?.url,
      audio_url: plane.media.audio?.[0]?.url,
      aspect_ratio: plane.settings.aspectRatio,
      resolution: plane.settings.resolution,
    },
  }),
}

const vivixModelle: ModelEntry[] = [vivixW12, vivixA1]
export default vivixModelle
