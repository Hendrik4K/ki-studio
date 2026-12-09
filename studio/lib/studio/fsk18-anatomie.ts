/**
 * FSK-18-Schutz → Figurbau (Hendrik 09.12.2026): Ist der Schutz aus, bekommen die DAZ-Figuren ihre Anatomie-Teile
 * (Geografts von Genesis 9), soweit die Bibliothek sie hat (blender/daz/daz_auftrag.py, anatomie_teile). Mit Schutz
 * bleiben sie glatt. In der Professor-Fassung und auf kiste (SCHUTZ_FEST) gibt es das nie.
 *
 * Der Schalter liegt im Browser (components/studio/fsk18.tsx); damit der Server ihn beim Figurbau kennt, steht er
 * zusätzlich im Cookie FSK18_COOKIE. Der Server glaubt ihm nur, wenn der Schutz nicht fest ist
 * (lib/server/fsk18-figur.ts). Pure Werte, auch im Browser nutzbar.
 */

/** "aus" = Hendrik hat den Schutz ausgeschaltet, sonst "an" */
export const FSK18_COOKIE = "ki-fsk18"

/** Gebaute Figuren mit Anatomie-Teilen heißen „…-a18.blend“ bzw. „…-a18-HD.blend“ (ANATOMIE_MARKE in daz_auftrag.py). */
const ANATOMIE_DATEI = /-a18(-HD)?\.blend$/

export function istAnatomieFigur(blend: unknown): boolean {
  return typeof blend === "string" && ANATOMIE_DATEI.test(blend)
}

/** Darf die Figur Anatomie-Teile bekommen? Nur ohne festen Schutz und wenn der Cookie „aus“ sagt. */
export function anatomieAusCookie(wert: string | undefined, fest: boolean): boolean {
  return !fest && wert === "aus"
}
