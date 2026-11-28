import type { FlowBlock } from "../fashion-flow"
import type { ReiheVariante, StudioReihe } from "../studio-reihen"

/**
 * Tiefenschärfe-Studio: mit gegen ohne Schärfentiefe, Fokus auf den Augen (Chat „Tiefenschärfe-Studio“).
 *
 * Raum: Schärfentiefe sieht man nur, wenn hinter der Person etwas mit Abstand und Struktur steht (Notiz des
 * Professors: „Raum in Blender“). Die Figur steht deshalb in echter Größe im Salon des Professors (Step03.blend,
 * nur per Pfad): 3,3 m hinter ihr die Fensternische mit Vorhängen und dem Haus gegenüber – klare Linien, an denen
 * man jede Blendenstufe sieht. Licht „raum“: Fenster und Lampen des Salons plus weiches Haupt- und Aufhelllicht.
 * Fehlt die Datei, nimmt die Brücke das HDR-Bild aus dem Modellordner als Hintergrund (auch das zeigt die
 * Unschärfe gut) – deshalb „grau“: die glatte Hohlkehle der Figurdatei bleibt immer draußen.
 * Qualität „fein“ (Cycles): rechnet die Unschärfe physikalisch genau wie ein Objektiv; die Arme hängen locker.
 *
 * Die Schärfebereiche gelten für diese Kamera: 85 mm, Vollformat, halbnah, Fokus in etwa 2,4 m auf den Augen,
 * Zerstreuungskreis 0,03 mm.
 */

type Stufe = {
  blende: number | null
  kurz: string
  wirkung: string
  ki: string
}

const STUFEN: Record<string, Stufe> = {
  f14: {
    blende: 1.4,
    kurz: "f/1.4",
    wirkung:
      "sehr offene Blende: nur etwa 6 cm um die Augen sind scharf – schon Ohren und Haare werden weich, der Hintergrund zerfließt (Bokeh), die Person löst sich ganz vom Raum",
    ki: "Aufgenommen mit sehr offener Blende f/1.4: nur die Augen sind scharf, schon die Ohren werden weich, der Hintergrund ist stark und weich verschwommen.",
  },
  f28: {
    blende: 2.8,
    kurz: "f/2.8",
    wirkung:
      "offene Blende: etwa 13 cm sind scharf – das Gesicht ist scharf, der Hintergrund deutlich unscharf, seine Formen bleiben erkennbar",
    ki: "Aufgenommen mit offener Blende f/2.8: das Gesicht ist scharf, der Hintergrund deutlich unscharf, seine Formen bleiben erkennbar.",
  },
  f8: {
    blende: 8,
    kurz: "f/8",
    wirkung:
      "mittlere Blende: etwa 37 cm sind scharf – die ganze Person ist scharf, der Hintergrund nur noch leicht weich",
    ki: "Aufgenommen mit Blende f/8: die ganze Person ist scharf, der Hintergrund nur leicht weich.",
  },
  ohne: {
    blende: null,
    kurz: "ohne",
    wirkung:
      "ohne Schärfentiefe (Blenders Standard, wie eine Lochkamera): alles ist scharf, vom Gesicht bis zum Hintergrund – ein echtes Objektiv kommt dem erst bei sehr kleiner Blende (f/16, f/22) nahe",
    ki: "Alles ist durchgehend scharf, vom Gesicht bis zum Hintergrund – keine Unschärfe, kein Bokeh.",
  },
}

/** Die Blenden der Leiste (Baustein „Blende“), von offen nach zu; null = ohne Schärfentiefe (ganz rechts). */
export const BLENDEN_SKALA: readonly (number | null)[] = [
  1.4,
  2,
  2.8,
  4,
  5.6,
  8,
  11,
  16,
  22,
  null,
]

/** So viele Aufnahmen erlaubt die Leiste (das Raster zeigt vier je Zeile, darüber bricht es um). */
export const BLENDEN_ANZAHL = { min: 2, max: 6 } as const

/** Wo die Punkte stehen, wenn man die Anzahl wählt – die bewährten Reihen zuerst. */
const BLENDEN_VORGABE: Record<number, (number | null)[]> = {
  2: [1.4, null],
  3: [1.4, 5.6, null],
  4: [1.4, 2.8, 8, null],
  5: [1.4, 2.8, 5.6, 11, null],
  6: [1.4, 2, 2.8, 5.6, 11, null],
}

export function blendenVorgabe(anzahl: number): (number | null)[] {
  const n = Math.min(
    BLENDEN_ANZAHL.max,
    Math.max(BLENDEN_ANZAHL.min, Math.round(anzahl))
  )
  return [...BLENDEN_VORGABE[n]]
}

/** Die gespeicherten Blenden des Bausteins (f-Zahlen, null = ohne) – ohne Angabe die Blendenreihe. */
export function blendenVon(block: Pick<FlowBlock, "blenden">) {
  const gespeichert = block.blenden?.filter((b) => BLENDEN_SKALA.includes(b))
  return gespeichert && gespeichert.length >= BLENDEN_ANZAHL.min
    ? gespeichert
    : blendenVorgabe(4)
}

/** "f/2.8", "ohne" */
export function blendeKurz(blende: number | null): string {
  return blende === null ? "ohne" : `f/${String(blende)}`
}

/** Wie viele Zentimeter um die Augen scharf sind – 85 mm, Fokus 2,4 m, Zerstreuungskreis 0,03 mm
    (Schärfentiefe über die hyperfokale Distanz). null: ohne Schärfentiefe, alles scharf. */
export function schaerfeBereichCm(blende: number | null): number | null {
  if (blende === null) return null
  const f = 85
  const s = 2400
  const h = (f * f) / (blende * 0.03) + f
  const nah = (s * (h - f)) / (h + s - 2 * f)
  const fern = h > s ? (s * (h - f)) / (h - s) : Infinity
  return (fern - nah) / 10
}

/** Was die Blende im Bild macht – kurz für die Leiste, lang für den Hinweis, und was Krea 2 halten muss. */
export function blendeWirkung(blende: number | null): {
  kurz: string
  lang: string
  ki: string
} {
  const bekannt = Object.values(STUFEN).find((st) => st.blende === blende)
  const cm = schaerfeBereichCm(blende)
  const scharf = cm === null ? "" : `etwa ${Math.round(cm)} cm scharf`
  const kurz =
    blende === null
      ? "alles scharf"
      : blende <= 2
        ? "nur die Augen"
        : blende <= 4
          ? "Gesicht scharf"
          : blende <= 8
            ? "Person scharf"
            : "fast alles scharf"
  if (bekannt) return { kurz, lang: bekannt.wirkung, ki: bekannt.ki }
  const k = blendeKurz(blende)
  if (blende === null)
    return { kurz, lang: STUFEN.ohne.wirkung, ki: STUFEN.ohne.ki }
  if (blende <= 2)
    return {
      kurz,
      lang: `sehr offene Blende: ${scharf} – nur die Augen, der Hintergrund zerfließt weich`,
      ki: `Aufgenommen mit sehr offener Blende ${k}: nur die Augen sind scharf, der Hintergrund ist stark und weich verschwommen.`,
    }
  if (blende <= 5.6)
    return {
      kurz,
      lang: `offene Blende: ${scharf} – das Gesicht ist scharf, der Hintergrund weich, seine Formen bleiben erkennbar`,
      ki: `Aufgenommen mit Blende ${k}: das Gesicht ist scharf, der Hintergrund weich und unscharf, seine Formen bleiben erkennbar.`,
    }
  if (blende <= 11)
    return {
      kurz,
      lang: `geschlossene Blende: ${scharf} – die ganze Person ist scharf, der Hintergrund nur noch leicht weich`,
      ki: `Aufgenommen mit Blende ${k}: die ganze Person ist scharf, der Hintergrund nur leicht weich.`,
    }
  return {
    kurz,
    lang: `sehr kleine Blende: ${scharf} – fast alles ist scharf, auch der Hintergrund ist gut zu erkennen`,
    ki: `Aufgenommen mit sehr kleiner Blende ${k}: fast alles ist scharf, der Hintergrund nur ganz leicht weich.`,
  }
}

/** Ein kurzer Satz für die Leiste (passt in zwei Zeilen): „f/2.8 – Gesicht scharf (≈ 13 cm), Hintergrund weich“. */
export function blendeKurztext(blende: number | null): string {
  if (blende === null)
    return "ohne – alles scharf, Blenders Standard (wie eine Lochkamera)"
  const cm = Math.round(schaerfeBereichCm(blende) ?? 0)
  const hinten =
    blende <= 2
      ? "der Raum zerfließt"
      : blende <= 5.6
        ? "Hintergrund weich, Formen erkennbar"
        : blende <= 11
          ? "Hintergrund leicht weich"
          : "Hintergrund fast scharf"
  return `${blendeKurz(blende)} – ${blendeWirkung(blende).kurz} (≈ ${cm} cm), ${hinten}`
}

/** Je Blende eine Aufnahme – für die Wahl im Baustein „Vergleich“ und für die Leiste im Baustein „Blende“. */
export function variantenAusBlenden(
  blenden: readonly (number | null)[]
): ReiheVariante[] {
  return blenden.map((blende) => {
    const w = blendeWirkung(blende)
    const kurz = blendeKurz(blende)
    return {
      kurz,
      name:
        (blende === null ? "Ohne Tiefenschärfe" : `Blende ${kurz}`) +
        ` – ${w.lang}`,
      aufnahme: {
        // von vorne: das Fenster liegt genau hinter der Figur
        winkel: 0,
        rahmen: [0.5, 1.02],
        brennweite: 85,
        ...(blende === null ? {} : { blende }),
        licht: "raum",
      },
      kiText: `Fokus auf den Augen. ${w.ki}`,
    }
  })
}

export const TIEFENSCHAERFE: StudioReihe = {
  titel: "Tiefenschärfe",
  hinweis:
    "Der Fokus liegt auf den Augen. Die Blende bestimmt, wie viel davor und dahinter scharf ist: kleine f-Zahl (offene Blende) – nur ein schmaler Streifen ist scharf, der Hintergrund verschwimmt; große f-Zahl – fast alles ist scharf. „Ohne“ ist Blenders Standard: alles scharf, wie es kein echtes Objektiv kann.",
  // die Blenden kommen aus dem Baustein „Blende“ (orange Verbindung); ohne ihn die Blendenreihe
  hintergrund: "grau",
  raum: "lotus",
  pose: "locker",
  qualitaet: "fein",
  format: "4:5",
  // Test 18.11.2026: bei Stärke 0,3 hält Krea 2 die Unschärfe; bei 0,5 erfindet es je Bild einen neuen
  // Raum und nimmt der Figur die Brille ab – die Spalten passen dann nicht mehr zusammen
  kiMax: 0.3,
  // die KI-Einstellungen der Lichtstufen (Hendrik 19.11.2026): KI, Qualität, Format, Auflösung.
  // Start: FLUX 3 Klein wie im Licht-Studio (Hendrik 19.11.2026) – Test 19.11.: FLUX + Licht aus Blender
  // hält die Unschärfe (Hintergrund f/1.4 0,26 gegen ohne 3,70; Blender 0,16 · 2,69). Qualität „Fein“:
  // Cycles rechnet die Unschärfe genau. Krea 2 Turbo bleibt wählbar (höchstens kiMax)
  kiWie: "licht",
  kiVorgabe: { ki: "flux", qualitaet: "fein" },
  kiBasis:
    "Die Schärfe und Unschärfe bleiben genau wie in der Vorlage: die KI schärft keinen unscharfen Bereich nach und macht keinen scharfen Bereich unscharf.",
  varianten: (): ReiheVariante[] => variantenAusBlenden(blendenVorgabe(4)),
}
