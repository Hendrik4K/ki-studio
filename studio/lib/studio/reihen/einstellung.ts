import type {
  ReiheVariante,
  StudioAufnahme,
  StudioReihe,
} from "../studio-reihen"

/**
 * Einstellungs-Studio: die Einstellungsgrößen von der Weit bis zum Detail (Film- und Fotolehre,
 * Ausschnitte geprüft an planet-schule.de, filmundschule.nrw.de, lernhelfer.de). Alles bleibt gleich –
 * Figur, Ort, Licht, 50 mm, die Kamera immer auf Augenhöhe –, nur der Abstand ändert sich (bei einer
 * 1,7 m großen Figur von 30 m bis 19 cm). Ort: das Fotostudio in der Fabrikhalle
 * (blender/raeume/fabrikhalle.py, lizenzfrei, groß genug für die Weit-Einstellung mit 50 mm).
 */

type Groesse = {
  kurz: string
  name: string
  aufnahme: StudioAufnahme
  /** was Krea 2 halten soll – ohne die Figur zu beschreiben (jede Figur kann es sein) */
  bild: string
}

/** Halbtotale bis Groß: diese Bildkanten (Anteil der Körperhöhe von den Füßen) – kamera_setzen gibt
    jedem Rahmen 12 % Luft, die hier schon herausgerechnet ist. */
function kanten(von: number, bis: number): [number, number] {
  const mitte = (von + bis) / 2
  const halb = (bis - von) / 2 / 1.12
  return [
    Math.round((mitte - halb) * 1000) / 1000,
    Math.round((mitte + halb) * 1000) / 1000,
  ]
}

/** Kamera auf Augenhöhe, zur Mitte der Bildkanten geneigt. */
function ausschnitt(von: number, bis: number): StudioAufnahme {
  return { rahmen: kanten(von, bis), kamera_hoehe: "augen" }
}

/** Weit, Totale, Detail: die Kamera schaut waagerecht auf die Augen, so viele Meter entfernt
    (bei 50 mm und 16:9: Weit → Figur ≈ 1/7 der Bildhöhe, Totale ≈ 38 %, Detail ≈ 4,5 %). */
function aufAugen(meter: number): StudioAufnahme {
  return { drehpunkt: "augen", abstand_m: meter }
}

const GROESSEN: Record<string, Groesse> = {
  weit: {
    kurz: "Weit",
    name: "Weit: der Ort ist die Hauptsache, der Mensch nur ein kleiner Punkt – typisch für den Anfang: Wo sind wir? Wirkt einsam, verloren oder erhaben.",
    aufnahme: aufAugen(30),
    bild: "die ganze Fabrikhalle, ganz hinten steht die Person sehr klein vor der grauen Hohlkehle zwischen den Softboxen",
  },
  totale: {
    kurz: "Totale",
    name: "Totale: der ganze Handlungsraum mit der Person darin – gibt Überblick: Wer steht wo, wie groß ist der Raum?",
    aufnahme: aufAugen(11),
    bild: "das ganze Fotoset mit grauer Hohlkehle vor einer Ziegelwand und drei Softboxen auf Stativen, in der Mitte steht die Person klein und ganz",
  },
  halbtotale: {
    kurz: "Halbtotale",
    name: "Halbtotale: die Person von Kopf bis Fuß mit einem Teil der Umgebung – Haltung, Gang und Kleidung werden lesbar.",
    aufnahme: ausschnitt(-0.16, 1.22),
    bild: "die Person von Kopf bis Fuß vor einer glatten grauen Papier-Hohlkehle, mit Betonboden",
  },
  amerikanisch: {
    kurz: "Amerikanisch",
    name: "Amerikanisch: vom Kopf bis knapp über die Knie – im Western bis zum Revolver. Zeigt Haltung und Hände, wirkt präsent.",
    aufnahme: ausschnitt(0.31, 1.05),
    bild: "die Person vom Kopf bis knapp über die Knie vor glattem grauem Papierhintergrund",
  },
  halbnah: {
    kurz: "Halbnah",
    name: "Halbnah: vom Kopf bis zur Hüfte – Gestik und Mimik zugleich, die typische Einstellung für Gespräche.",
    aufnahme: ausschnitt(0.51, 1.04),
    bild: "die Person vom Kopf bis zur Hüfte vor glattem grauem Papierhintergrund",
  },
  nah: {
    kurz: "Nah",
    name: "Nah: Kopf und Oberkörper bis zur Brust (Brustbild) – die Mimik steht im Mittelpunkt, wie bei Nachrichten und Interviews.",
    aufnahme: ausschnitt(0.71, 1.03),
    bild: "Kopf und Oberkörper bis zur Brust vor glattem grauem Papierhintergrund",
  },
  gross: {
    kurz: "Groß",
    name: "Groß: der Kopf füllt das Bild – Gefühle werden unübersehbar, der Hintergrund spielt kaum noch eine Rolle.",
    aufnahme: ausschnitt(0.81, 1.005),
    bild: "der Kopf füllt das Bild, dahinter glatter grauer Papierhintergrund",
  },
  detail: {
    kurz: "Detail",
    name: "Detail: nur ein kleiner Ausschnitt, hier die Augen – lenkt den Blick ganz auf eine Kleinigkeit, erzeugt Spannung oder große Nähe.",
    aufnahme: aufAugen(0.19),
    bild: "nur die Augenpartie, Wimpern, Augenbrauen und Hauttextur",
  },
}

const REIHEN: Record<string, string[]> = {
  alle: [
    "weit",
    "totale",
    "halbtotale",
    "amerikanisch",
    "halbnah",
    "nah",
    "gross",
    "detail",
  ],
  vergleich: ["totale", "nah"],
}

export const EINSTELLUNG: StudioReihe = {
  titel: "Einstellungsgrößen",
  hinweis:
    "Von der Weit bis zum Detail: gleiche Brennweite (50 mm), die Kamera immer auf Augenhöhe – nur der Abstand ändert, wie viel von Person und Raum zu sehen ist. Die Totale erzählt den Ort, die Nahaufnahme die Person.",
  wahl: [
    {
      id: "reihe",
      label: "Reihe",
      werte: [
        { wert: "vergleich", label: "Totale gegen Nah" },
        {
          wert: "alle",
          label: "Alle acht Größen",
          hinweis:
            "Weit, Totale, Halbtotale, Amerikanisch, Halbnah, Nah, Groß, Detail",
        },
      ],
      standard: "vergleich",
    },
  ],
  // die Fabrikhalle bringt Softboxen und Tageslicht mit; Arme locker statt A-Haltung; Cycles: in der
  // Halle wirkt EEVEE flach und überbelichtet (Versuche 18.11.2026)
  raum: "halle",
  pose: "locker",
  qualitaet: "fein",
  hintergrund: "datei",
  format: "16:9",
  kiBasis:
    "Der Bildausschnitt, die Größe der Person im Bild und die Kameraposition bleiben genau wie in der Vorlage.",
  // KI-Test 18.11.2026: Krea 2 · 0,35 macht Haut, Haare und Raum echt und hält den Ausschnitt (0 % Zoom);
  // ab 0,45 verliert der Anzug seine Nadelstreifen und die Figur wird neu erfunden. Start bei 0,57 = Krea 0,35
  kiStart: 0.57,
  kiMax: 0.4,
  varianten: (wahl): ReiheVariante[] =>
    (REIHEN[wahl.reihe] ?? REIHEN.vergleich).map((id) => {
      const g = GROESSEN[id]
      return {
        kurz: g.kurz,
        name: g.name,
        aufnahme: { winkel: 0, brennweite: 50, licht: "studio", ...g.aufnahme },
        kiText: `Einstellungsgröße ${g.kurz}: ${g.bild}.`,
      }
    }),
}
