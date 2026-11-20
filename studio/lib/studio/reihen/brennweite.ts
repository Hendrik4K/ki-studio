import {
  artVon,
  ausschnittVon,
  KAMERA_ARTEN,
  meterText,
  M_PRO_MM,
  meterVon,
  mmVon,
  perspektiveVon,
  STANDORT_MM,
} from "../kamera-weg"
import type { KameraModus } from "../kamera-weg"
import type { ReiheVariante, StudioReihe } from "../studio-reihen"

/**
 * Brennweiten-Studio (Chat „Brennweiten-Studio“): kleine gegen große Brennweite, immer im
 * Porträt-Rahmen (Kopf und Schultern). Die Brennweite bestimmt, wie viel aufs Bild passt – die
 * Perspektive macht der Abstand der Kamera.
 *
 * Zwei Reihen, jede aus einem eigenen Block mit oranger Linie (lib/studio/kamera-weg.ts, Hendrik
 * 19.11.2026), einzeln an- und ausschaltbar:
 * „Kamera wandert“ (früher „gleicher Ausschnitt“): der Kopf bleibt gleich groß, die Kamera rückt nach –
 * 24 mm aus 36 cm, 135 mm aus gut 2 m. Man sieht, wie sich Nase, Ohren und Hintergrund verändern.
 * „Objektiv wechselt“ (früher „gleicher Standort“): die Kamera bleibt, wo das 135-mm-Porträt entstand
 * (kamera_fest 135) – aus der Totale mit 24 mm wird das Porträt. Jedes Bild ist ein Ausschnitt des
 * Weitwinkelbilds, und das 135-mm-Bild ist in beiden Reihen dasselbe.
 *
 * Bildtest 18./19.11.2026 (Ergebnisse/KI-Vergleiche/Brennweiten-Studio-Vergleich-2026-11-19.jpg):
 * – vor Grau sieht man keine Brennweite: der Raum muss mit – der Salon aus Step03.blend, die Figur
 *   2,4 m vor der Fensterwand (MODELL_RAEUME „salon“). Durchgehend scharf – mit Blende 4
 *   verschwimmt bei 135 mm das Fensterkreuz, an dem man die Verdichtung sieht.
 * – EEVEE malt im hellen Raum weiße Lippen, Cycles nicht → qualitaet „fein“.
 * – Krea 2 · 0,3 macht Haut und Haare echt und lässt Gesicht und Raum stehen. Ab 0,4 „repariert“
 *   Krea das Weitwinkel-Gesicht und malt den Hintergrund neu (FLUX.2 Klein „veredeln“ ebenso, und es
 *   tauscht das Gesicht) → kiMax 0,3. Ein Satz zur Brennweite im Prompt ändert nichts Messbares.
 * – die Punkte (2–6) legt man in den Blöcken fest; ohne sie die klassischen vier: 24/50/85/135 mm.
 */

/** One series of the Brennweiten-Studio: a picture per point of its block (see kamera-weg.ts). */
export function brennweitenVarianten(
  modus: KameraModus,
  punkte: number[]
): ReiheVariante[] {
  return punkte.map((wert) => {
    const mm = mmVon(modus, wert)
    const m = meterVon(modus, wert)
    const wandert = modus === "wandert"
    return {
      kurz: wandert ? `${meterText(m)} · ${mm} mm` : `${mm} mm`,
      name: wandert
        ? `Kamera ${meterText(m)} vor der Person, ${mm} mm (${artVon(mm)}): ${perspektiveVon(m)}`
        : `${mm} mm (${artVon(mm)}) aus ${meterText(m)}: ${ausschnittVon(mm)}`,
      aufnahme: {
        winkel: 0,
        rahmen: [0.72, 1.01],
        brennweite: mm,
        ...(wandert ? {} : { kamera_fest: STANDORT_MM }),
        licht: "raum",
      },
      kiText: `Aufgenommen mit ${mm} mm Brennweite aus ${meterText(m)} Abstand.`,
    }
  })
}

/** Chained (Hendrik 20.11.2026): one picture per camera point – its own distance and its own focal
    length, a simple camera move. The camera stands where kamera_fest (mm) would put it for the
    portrait frame: metres / M_PRO_MM. */
export function kombiVarianten(
  abstaende: number[],
  brennweiten: number[]
): ReiheVariante[] {
  return abstaende.map((m, i) => {
    const mm = Math.round(brennweiten[i] ?? m / M_PRO_MM)
    return {
      kurz: `${meterText(m)} · ${mm} mm`,
      name: `Kamera ${meterText(m)} vor der Person, ${mm} mm (${artVon(mm)}): ${ausschnittVon(mm, m)}`,
      aufnahme: {
        winkel: 0,
        rahmen: [0.72, 1.01],
        brennweite: mm,
        kamera_fest: Math.round((m / M_PRO_MM) * 10) / 10,
        licht: "raum",
      },
      kiText: `Aufgenommen mit ${mm} mm Brennweite aus ${meterText(m)} Abstand.`,
    }
  })
}

export const BRENNWEITE: StudioReihe = {
  titel: "Brennweiten",
  hinweis:
    "Die Brennweite bestimmt, wie viel aufs Bild passt – die Perspektive macht der Abstand. „Kamera wandert“: der Kopf bleibt gleich groß, achte auf Nase, Ohren und Hintergrund. „Objektiv wechselt“: die Kamera bleibt stehen, aus der Totale wird das Porträt.",
  hintergrund: "grau",
  raum: "salon",
  pose: "locker",
  qualitaet: "fein",
  format: "4:5",
  kiBasis:
    "Die Perspektive, die Proportionen des Gesichts, der Bildausschnitt und der Raum im Hintergrund bleiben genau wie in der Vorlage. Echte Haut mit natürlicher Struktur, echte Haare, echter Stoff.",
  kiMax: 0.3,
  // without its two blocks (see studioTeileVon): the camera walks, the classic four
  varianten: () =>
    brennweitenVarianten("wandert", KAMERA_ARTEN.wandert.standard),
}
