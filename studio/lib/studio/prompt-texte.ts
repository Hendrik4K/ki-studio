/**
 * Feste Prompt-Texte der Oberfläche an einer Stelle (Aufräumen 28.11.2026). Deutsch wie Hendriks eigene
 * Worte – die Brücke übersetzt sie. Neue feste Prompts der Oberfläche gehören hierher statt in einzelne
 * Bausteine; die Werkzeug-Prompts der Brücke stehen in comfy-bruecke.py (TOOL_PROMPTS, LICHT_VERFAHREN …).
 */

/** „Genau wie die Vorlage“: ein KI-Bild, das Pose, Ausschnitt, Perspektive, Formen und Farben der Vorlage
    (meist ein Blender-Render) behält. Benutzt von Lichtstufen (KREA_NAH in licht-stufen-block.tsx),
    AI-Studio-Shots (KREA_BASE in fashion-workshop.tsx) und den Vergleichen (REIHE_PROMPT_BASIS in
    lib/studio/studio-reihen.ts). */
export const VORLAGE_GENAU_PROMPT =
  "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und Brennweite, dieselben Formen und Farben."
