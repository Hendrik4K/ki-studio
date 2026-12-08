/**
 * Die kuratierten Modell-Duelle der KI-Vergleiche-Seite (Hendrik 08.12.2026: „was Cooleres statt
 * random Sachen“). Grundlage ist der Benchmark vom 30.11.–05.12.2026: 123 Prompts, gleicher Seed,
 * 5 Modelle (Ergebnisse/KI-Vergleiche/Showcase/Dauerlauf). Die Bilder liegen als feste Verweise in
 * Ergebnisse/KI-Vergleiche/Modell-Duelle/<Kategorie>/<Nr> <Prompt-Anfang>.jpg (harte Links auf
 * „00 Vergleich.jpg“ im Benchmark). Die Seite zeigt statt dieses Blatts mit eingebrannten Namen die
 * Einzelbilder ohne Schrift: BENCHMARK_ORDNER/<Kategorie>/<Nr>/<Modell>.png (Hendrik 08.12.2026).
 * Sieger: Bewertung „Vergleich FLUX.2 dev (kiste).md“ (alle 5 Modelle),
 * bestes PC-Modell: „Abschlussbericht.md“ (nur die 4 PC-Modelle).
 */

export const DUELLE_ORDNER = "Modell-Duelle"
/** Einzelbilder je Lauf, relativ zu Ergebnisse/KI-Vergleiche */
export const BENCHMARK_ORDNER = "Showcase/Dauerlauf/Benchmark"

export type Modell = {
  name: string
  rolle: string
  zeit: string
  /** gerechnet auf dem Uni-Rechner statt auf dem PC */
  kiste?: boolean
}

/** Reihenfolge wie die Spalten in jedem Vergleichsstreifen. */
export const MODELLE: Modell[] = [
  { name: "Krea 2", rolle: "Stimmung, Menschen, Essen", zeit: "55 s" },
  { name: "FLUX 3 Klein", rolle: "am schnellsten", zeit: "25 s" },
  { name: "Z-Image", rolle: "am genauesten", zeit: "60 s" },
  { name: "Qwen 2.1", rolle: "Schrift und Produkte", zeit: "35 s" },
  {
    name: "FLUX.2 dev",
    rolle: "am treuesten, auf dem Uni-Rechner",
    zeit: "162 s",
    kiste: true,
  },
]

export type Duell = {
  /** Unterordner in Modell-Duelle (= Benchmark-Kategorie) */
  kategorie: string
  /** Nummer des gezeigten Laufs, z. B. "012" */
  nr: string
  prompt: string
  sieger: string
  pcSieger: string
  text: string
}

export const DUELLE: Duell[] = [
  {
    kategorie: "Schrift",
    nr: "012",
    prompt:
      'A concert poster with the exact text "NORTHERN LIGHTS", bold modern typography',
    sieger: "Krea 2 (knapp)",
    pcSieger: "Qwen 2.1",
    text: "Hier trennt sich das Feld: Krea 2 und Z-Image zerreißen das Wort, FLUX 3 Klein füllt den Rest mit Kauderwelsch. Nur Qwen 2.1 und FLUX.2 dev setzen den Titel sauber.",
  },
  {
    kategorie: "Porträt & Haut",
    nr: "009",
    prompt:
      "Close portrait of a young woman with vitiligo, natural skin texture with pores",
    sieger: "FLUX 3 Klein",
    pcSieger: "Krea 2",
    text: "Krea 2 und FLUX 3 Klein zeigen echte Poren und die Vitiligo. Qwen 2.1 glättet die Haut und lässt die Vitiligo einfach weg.",
  },
  {
    kategorie: "Essen",
    nr: "007",
    prompt: "Food photo of a burger with melting cheese, top-down flat lay",
    sieger: "Krea 2",
    pcSieger: "Krea 2",
    text: "Krea 2 macht das appetitlichste Essen. Qwen 2.1 versteht „von oben“ zu wörtlich und macht aus dem Burger eine gelbe Käsescheibe.",
  },
  {
    kategorie: "Nacht & Licht",
    nr: "002",
    prompt:
      "A desert gas station at night, fireworks above, rich detail in the shadows",
    sieger: "FLUX.2 dev (knapp)",
    pcSieger: "Z-Image",
    text: "Vier Modelle zünden das Feuerwerk. Krea 2 liefert hier ein komplett schwarzes Bild, obwohl es sonst die meiste Stimmung hat.",
  },
  {
    kategorie: "Kunststil",
    nr: "010",
    prompt: "A sailing ship in a storm in the style of a stained glass window",
    sieger: "FLUX.2 dev",
    pcSieger: "Z-Image",
    text: "Z-Image baut ein echtes Kirchenfenster, FLUX.2 dev sogar mit Rahmen. Qwen 2.1 ignoriert den Stil und malt ein Sturmfoto.",
  },
  {
    kategorie: "Architektur",
    nr: "010",
    prompt:
      "A futuristic train station, interior with light shafts, morning fog",
    sieger: "FLUX.2 dev",
    pcSieger: "Krea 2",
    text: "Lichtstrahlen und Nebel im Raum gelingen Krea 2 und FLUX.2 dev am besten. FLUX 3 Klein bleibt flach und grau.",
  },
  {
    kategorie: "Tiere",
    nr: "003",
    prompt:
      "Wildlife photo of a lynx mid-jump, misty morning, sharp fur and eye detail",
    sieger: "FLUX.2 dev",
    pcSieger: "Z-Image",
    text: "Ein Luchs im Sprung ist schwer: Z-Image ist unter den PC-Modellen am schärfsten, Krea 2 am natürlichsten.",
  },
  {
    kategorie: "Hände",
    nr: "005",
    prompt: "Close-up of a watchmaker's hands holding tiny tweezers over gears",
    sieger: "FLUX.2 dev",
    pcSieger: "unentschieden",
    text: "Pinzette, Zahnräder, zehn Finger: FLUX.2 dev macht keinen Fehler. Unter den PC-Modellen ist Z-Image bei feinem Werkzeug knapp vorn.",
  },
  {
    kategorie: "Produkt",
    nr: "004",
    prompt:
      "Premium product photo of a mechanical keyboard with translucent keys, no logo",
    sieger: "FLUX.2 dev",
    pcSieger: "Qwen 2.1",
    text: "FLUX.2 dev erfindet in 12 von 12 Produktbildern kein Logo. Qwen 2.1 ist das beste PC-Modell für Produktfotos.",
  },
  {
    kategorie: "Viele Dinge",
    nr: "012",
    prompt:
      "Knolling flat lay of watercolor painting supplies, perfect right angles",
    sieger: "FLUX.2 dev",
    pcSieger: "Z-Image",
    text: "Beim Knolling zählt Ordnung: Z-Image legt das sauberste Raster, Qwen 2.1 klont lieber denselben Farbkasten.",
  },
]
