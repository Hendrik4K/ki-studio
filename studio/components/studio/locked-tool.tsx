"use client"

import { Gpu } from "lucide-react"

import type { ModelEntry } from "@/generation/catalog"
import { nominalGb, shortName, useSystem } from "@/lib/studio/use-system"

/**
 * A tool too big for this card, chosen anyway: instead of an empty feed a large red card with
 * the card's own name, how much memory it has and how much the tool would need, what the tool
 * does, what one would give it and which model it runs on – so it is clear at once why nothing
 * happens here, and what it will do on the lab PC.
 */

const DETAILS: Record<
  string,
  { inputs: string[]; settings: string[]; engine: string }
> = {
  bewegung: {
    inputs: [
      "Ein Video mit der Bewegung, z. B. ein Tanz",
      "Ein Foto der Person, die sie nachmachen soll",
      "Optional ein Text zu Hintergrund und Aussehen",
    ],
    settings: ["Auflösung 480p oder 720p", "Länge wie das Bewegungsvideo"],
    engine: "Wan Animate 2 · 14 Mrd. Parameter · Modelldatei 16,7 GB",
  },
  "video-person": {
    inputs: ["Ein Video mit einer Person", "Ein Foto der neuen Person"],
    settings: ["Auflösung 480p oder 720p", "Bewegung, Licht und Ort bleiben"],
    engine: "SCAIL-2 · 14 Mrd. Parameter · Modelldatei 16,7 GB",
  },
  "video-sprechen": {
    inputs: [
      "Ein Foto oder Video der Person",
      "Eine Sprachaufnahme – z. B. eine Aufnahme aus Vocals",
    ],
    settings: ["Auflösung 480p oder 720p", "Länge wie die Sprachaufnahme"],
    engine: "Wan 2.2 S2V · 14 Mrd. Parameter · Modelldatei 16,4 GB",
  },
  "video-hintergrund": {
    inputs: [
      "Ein Video mit einer Person",
      "Ein Bild oder eine Beschreibung des neuen Orts",
    ],
    settings: ["Auflösung 480p oder 720p", "Licht und Farben passen sich an"],
    engine: "Wan VACE · 14 Mrd. Parameter · Modelldatei 17,3 GB",
  },
}

export function LockedTool({ model }: { model: ModelEntry }) {
  const gpu = useSystem()?.gpu
  const cardGb = gpu ? nominalGb(gpu.vram[1]) : null
  const need = model.info?.minVramGb ?? 0
  const details = model.tool ? DETAILS[model.tool.id] : undefined
  return (
    <div className="flex justify-center px-2 py-8">
      <div className="flex w-full max-w-3xl flex-col gap-6 rounded-3xl border border-red-400/30 bg-red-500/[0.06] p-8 shadow-[0_0_60px_-20px_rgb(239_68_68/0.6)]">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
          <span className="flex size-24 shrink-0 items-center justify-center rounded-3xl bg-red-500/15 text-red-400 ring-2 ring-red-400/60">
            <Gpu className="size-14" strokeWidth={1.5} />
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold tracking-[0.18em] text-red-300 uppercase">
              Zu groß für deine Grafikkarte
            </span>
            <h2 className="text-3xl font-bold tracking-tight text-foreground">
              {model.tool?.title} geht hier nicht
            </h2>
            <p className="text-base text-q-text-secondary">
              {gpu ? `Deine ${shortName(gpu.name)}` : "Deine Karte"} hat{" "}
              <b className="text-red-300">{cardGb ?? "?"} GB VRAM</b> – dieses
              Werkzeug braucht mindestens{" "}
              <b className="text-foreground">{need} GB</b>.
            </p>
          </div>
        </div>
        <p className="text-base text-foreground">{model.tool?.hint}</p>
        {details ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-black/20 p-4">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Was du dafür brauchst
              </span>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-q-text-secondary">
                {details.inputs.map((input) => (
                  <li key={input}>{input}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-black/20 p-4">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Einstellungen
              </span>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-q-text-secondary">
                {details.settings.map((setting) => (
                  <li key={setting}>{setting}</li>
                ))}
              </ul>
              <span className="mt-1 text-xs text-q-text-tertiary">
                {details.engine}
              </span>
            </div>
          </div>
        ) : null}
        <p className="text-sm text-q-text-secondary">
          Auf dem Labor-PC <b className="text-foreground">kiste</b> mit 48 GB
          läuft es – sobald er wieder erreichbar ist, steht es dort bereit.
        </p>
      </div>
    </div>
  )
}
