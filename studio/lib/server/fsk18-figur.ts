import { cookies } from "next/headers"

import {
  anatomieAusCookie,
  FSK18_COOKIE,
  istAnatomieFigur,
} from "@/lib/studio/fsk18-anatomie"

/**
 * FSK-18-Schutz beim Figurbau (09.12.2026), nur für den Server – siehe lib/studio/fsk18-anatomie.ts.
 * Fest (kiste: KI_ZUGANG, Professor-Fassung: KI_SCHUTZ_FEST=1) → nie Anatomie-Teile, egal was der Browser schickt.
 */
const SCHUTZ_FEST =
  Boolean(process.env.KI_ZUGANG) || process.env.KI_SCHUTZ_FEST === "1"

/** Bekommt die Figur dieses Auftrags Anatomie-Teile? */
export async function anatomieErlaubt(): Promise<boolean> {
  if (SCHUTZ_FEST) return false
  return anatomieAusCookie((await cookies()).get(FSK18_COOKIE)?.value, SCHUTZ_FEST)
}

/** Eine schon gebaute Figur mit Anatomie-Teilen (…-a18.blend) geht bei eingeschaltetem Schutz nicht nach Blender
    (Live-Blender, Speed-GLB, Bild, „Blend öffnen“) – etwa eine Vorlage, die gespeichert wurde, als er aus war. */
export async function anatomieFigurPruefen(blend: unknown): Promise<void> {
  if (istAnatomieFigur(blend) && !(await anatomieErlaubt()))
    throw new Error(
      "Diese Figur wurde bei ausgeschaltetem FSK-18-Schutz gebaut. Solange der Schutz an ist, bitte die Vorlage neu anziehen lassen (Kleiderschrank)."
    )
}
