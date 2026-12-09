/**
 * Feste Prompt-Texte der Oberfläche an einer Stelle (Aufräumen 28.11.2026). Deutsch wie Hendriks eigene
 * Worte – die Brücke übersetzt sie. Neue feste Prompts der Oberfläche gehören hierher statt in einzelne
 * Bausteine; die Werkzeug-Prompts der Brücke stehen in comfy-bruecke.py (TOOL_PROMPTS, LICHT_VERFAHREN …).
 */

import type { Licht } from "./fashion-flow"

/** „Genau wie die Vorlage“: ein KI-Bild, das Pose, Ausschnitt, Perspektive, Formen und Farben der Vorlage
    (meist ein Blender-Render) behält. Benutzt von Lichtstufen (KREA_NAH in licht-stufen-block.tsx),
    AI-Studio-Shots (KREA_BASE in fashion-workshop.tsx) und den Vergleichen (REIHE_PROMPT_BASIS in
    lib/studio/studio-reihen.ts). */
export const VORLAGE_GENAU_PROMPT =
  "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und Brennweite, dieselben Formen und Farben."

/** The words the AI gets for every light stage, before the stage's own light (STUFEN_TEXT below) –
    photo words, so the figure looks like a real person. The block can change it and set it back. */
export const LICHT_PROMPT =
  "Fotorealistisches Studioporträt einer echten Person, aufgenommen mit einer Vollformatkamera und 85-mm-Objektiv bei Blende 4. Echte Haut mit sichtbaren Poren, feinen Härchen und kleinen natürlichen Unebenheiten, keine glatte Puppenhaut. Echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer Webstruktur, klare feuchte Augen mit Glanzlicht. Dunkelgraue Studiowand."

export const KREA_ECHT =
  "Echtes Foto eines echten Menschen, kein 3D-Render, keine Computergrafik, keine Puppe. Dieselbe Person in derselben Pose, derselbe Bildausschnitt, dieselbe Kleidung, dieselben Accessoires und dieselbe Frisur wie in der Vorlage – aber mit echter Haut mit Poren und feinen Härchen, echten Haaren mit einzelnen Strähnen und lebendigen Augen."

/** The words the Render's AI gets when its prompt field is left as it is (the bridge translates them). */
export const GW_PROMPT =
  "Fotorealistisches Foto genau dieser Szene: dieselbe Person, dieselbe Pose, dieselbe Kleidung, derselbe Raum und derselbe Blickwinkel. Echte Haut mit Poren, echte Haare mit einzelnen Strähnen, echter Stoff mit sichtbarer Struktur, feine Einzelheiten."

export const TRY_ON =
  "The person from image 1 puts on the garment from image 2. Reproduce it faithfully – same cut, " +
  "length, color, fabric, pattern, print and details – fitted naturally to the body with realistic " +
  "folds; a short jacket stays short. It replaces only the garment it takes the place of, " +
  "completely: where that one was longer, show the person's own trousers or legs continuing " +
  "naturally – no leftover pieces of it. The person's trousers, shoes and every other piece of " +
  "clothing stay exactly as in image 1, in their own colors. Keep the face, hair, body, pose, " +
  "lighting and background of image 1."

export const SCENE_DEFAULT = "Helles Fotostudio, weicher Schatten, Werbefoto"

export const CLIP_DEFAULT =
  "Die Person bewegt sich leicht und lächelt, ruhige Kamerafahrt"

/** Lichtstufen: each stage's light as words for the AI – it must keep it, not light anew. The words
    follow Blender's set-up (lichtstufe() in blender/modell_aufnahmen.py): key about 45° from the side
    and above, fill from the other side at about 3 : 1, a strip light behind on the shadow side, a
    spot on the dark grey wall. */
export const STUFEN_TEXT = [
  "Das Licht genau wie in der Vorlage: nur ein einziges Führungslicht von vorne seitlich oben, etwa 45 Grad, die andere Gesichtshälfte liegt in tiefem Schatten, kein Aufheller, dunkler Hintergrund.",
  "Das Licht genau wie in der Vorlage: ein Führungslicht von vorne seitlich oben und ein großes, weiches Aufhelllicht von der anderen Seite, das die Schatten auf etwa ein Drittel der Helligkeit aufhellt, dunkelgrauer Hintergrund.",
  "Das Licht genau wie in der Vorlage: Führungslicht und Aufhelllicht, dazu ein schmales Streiflicht schräg von hinten oben, das eine helle Kante an Haaren, Wange und Schulter zeichnet, dunkelgrauer Hintergrund.",
  "Das Licht genau wie in der Vorlage: Führungslicht, Aufhelllicht und Streiflicht, dazu ein Hintergrundlicht, das auf der grauen Wand hinter Kopf und Schultern einen hellen Schein macht.",
]

/** The light as words for Krea 2 (FLUX gets the bridge's VEREDELN_LICHT); "wie 3D": keep it. */
export const LICHT_TEXT: Record<Licht, string> = {
  "wie 3D": "Das Licht genau wie in der Vorlage.",
  Führungslicht:
    "Licht: ein weiches Hauptlicht von vorne seitlich, tiefe natürliche Schatten auf der anderen Seite.",
  Studio:
    "Studiolicht: ein weiches Hauptlicht von vorne seitlich und ein Aufheller von der Seite, der die Schatten sanft aufhellt.",
  "Studio + Reflex":
    "Studiolicht: weiches Hauptlicht von vorne seitlich, Aufheller von der Seite, ein Reflexlicht von hinten, das Haare, Schultern und Kanten umrandet, und ein eigenes Licht auf dem Hintergrund.",
  Tageslicht:
    "Licht: weiches natürliches Tageslicht von einem großen Fenster an der Seite, sanfte Schatten.",
  Kamerablitz:
    "Licht: direkter Kamerablitz von vorne, hartes Licht, klare Schatten direkt hinter der Person.",
}
