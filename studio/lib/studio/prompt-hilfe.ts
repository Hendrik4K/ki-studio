/**
 * Prompt-Hilfe je Baustein (Fashion-Werkstatt): was der Kreis-Knopf zufällig vorschlägt (`thema`),
 * wofür der Zauberstab den Text verbessert (`zweck`) – beides Englisch für Gemma 4 in der Brücke –
 * und Beispiele, falls die Brücke das Thema noch nicht kennt oder Gemma nicht erreichbar ist.
 *
 * `geprueft`: die Spezialisierung wurde ausprobiert und passt. Solange das fehlt, steht im (i) des
 * Bausteins rot „Prompt-Hilfe noch nicht geprüft“ (Hendrik 19.11.2026).
 */
export type PromptHilfe = {
  thema: string
  zweck: string
  art?: "bild" | "video"
  /** eine Zeile je Eintrag (Szenen) */
  liste?: boolean
  geprueft: boolean
  beispiele: string[]
}

export const PROMPT_HILFE = {
  // Blender Studio, Render with AI (Hendrik 22.11.2026, Runde 4 Punkt 6): words for the photo made of the render
  gwrender: {
    thema:
      "the words for turning a Blender render of a person in a room into a real photograph: the photo look (camera, lens, film or digital), real skin with pores, real hair and fabric texture, the colour mood and the atmosphere of the room. Keep the person, pose, clothing, room and camera angle exactly as they are – do not invent new objects.",
    zweck:
      "a prompt that turns a Blender render of a person in a room into a photorealistic photograph without changing person, pose, clothing, room or camera angle: photo look, real skin, hair and fabric, colour mood and atmosphere.",
    geprueft: false,
    beispiele: [
      "Fotorealistisches Foto genau dieser Szene, Vollformatkamera mit 35-mm-Objektiv. Echte Haut mit Poren, einzelne Haarsträhnen, Stoff mit sichtbarer Webung. Warme Abendstimmung, weiches Licht der Lampen im Raum.",
      "Natürliches Reportagefoto dieser Szene, 28 mm, leichtes Filmkorn. Echte Haut, echte Haare, matte Stoffe. Kühles Tageslicht durch die Fenster, ruhige, klare Farben.",
      "Editorial-Foto genau dieser Szene, 50 mm bei Blende 2,8. Lebendige Augen mit Glanzlicht, natürliche Hautunebenheiten, feine Einzelheiten an Möbeln und Stoffen. Elegante, gedämpfte Farbstimmung.",
    ],
  },
  lichtstufen: {
    thema:
      "the base words of a photorealistic studio portrait (head and shoulders) that are put in front of every light stage. Describe the photo look and the mood: camera and lens, real skin with pores, real hair and fabric texture, the colour of the plain studio wall, the colour mood of the picture and the person's calm expression. Do NOT say where lamps stand or where the light comes from – every stage adds its own light afterwards.",
    zweck:
      "the base prompt of a photorealistic studio portrait (head and shoulders) that is put in front of every light stage: photo realism (camera, lens, real skin, hair and fabric), the plain studio wall and the mood. Every stage adds its own light afterwards, so never add lamps, light directions or light setups.",
    geprueft: false,
    beispiele: [
      "Fotorealistisches Studioporträt, Mittelformatkamera mit 80-mm-Objektiv bei Blende 5,6. Echte Haut mit feinen Poren und leichten Sommersprossen, einzelne Haarsträhnen, matter Wollstoff. Warmgraue Studiowand, ruhige, nachdenkliche Stimmung.",
      "Natürliches Porträtfoto einer echten Person, 85 mm, Blende 2,8. Sichtbare Hautstruktur, feine Härchen an der Schläfe, Baumwollhemd mit erkennbarer Webung. Tiefblaue Studiowand, kühle, klare Farbstimmung, entspannter Blick in die Kamera.",
      "Analoger Filmlook, Kleinbild mit 90-mm-Objektiv, feines Korn. Echte, ungeschminkte Haut, leicht zerzaustes Haar, grober Strick. Olivgrüne Wand, warme, gedämpfte Farben, ein leises Lächeln.",
      "Editorial-Porträt, Vollformat, 105 mm bei Blende 4. Klare Augen mit Glanzlicht, natürliche Hautunebenheiten, Seidenbluse mit weichem Fall. Hellgraue Papierhintergrundwand, ruhige, elegante Stimmung.",
    ],
  },
  "beschreiben-raum": {
    thema:
      "a room or place for a fashion photo shoot, with no people in it: its style, floor, walls and windows, furniture and objects with materials and colours, and the daylight or lamp light.",
    zweck:
      "describing a room or place with no people in it, which an image model paints as the empty set of a fashion photo shoot.",
    geprueft: false,
    beispiele: [
      "Heller Altbau-Salon mit Fischgrätparkett, hohen Sprossenfenstern und einem petrolfarbenen Samtsofa, Morgensonne fällt schräg herein.",
      "Minimalistisches Betonloft mit einer langen Eichenholzbank, einer großen Monstera und Glasbausteinen, weiches Nachmittagslicht.",
      "Kleines Pariser Café mit Marmortischen, Thonet-Stühlen und Messinglampen, draußen regnet es leicht.",
      "Gewächshaus aus Glas und weiß lackiertem Stahl, Terrakottatöpfe mit Zitronenbäumchen, diffuses Tageslicht.",
    ],
  },
  "beschreiben-kleidung": {
    thema:
      "one garment or outfit shown on its own like a product photo on a plain light background: cut, length, fabric, colour, pattern and details such as buttons, collar or seams.",
    zweck:
      "describing one garment or outfit shown on its own like a product photo (no person): cut, length, fabric, colour, pattern and details.",
    geprueft: false,
    beispiele: [
      "Taillierter Blazer aus rostrotem Cord mit breitem Revers, aufgesetzten Taschen und Hornknöpfen.",
      "Wadenlanges Hemdblusenkleid aus salbeigrüner Leinenmischung mit Bindegürtel und Puffärmeln.",
      "Oversize-Strickpullover in Creme mit Zopfmuster, Stehkragen und gerippten Bündchen.",
      "Weite Marlenehose aus dunkelblauem Wollstoff mit Bundfalten und hohem Bund.",
    ],
  },
  "beschreiben-person": {
    thema:
      "one adult fashion model, fully clothed in simple neutral clothes: age range, hair, build, face and expression – full body, relaxed pose, plain light studio background.",
    zweck:
      "describing one adult fashion model in simple, decent clothes for a reference picture: age, hair, build, face, expression; full body, relaxed pose, plain light background.",
    geprueft: false,
    beispiele: [
      "Frau Mitte dreißig, schulterlanges kastanienbraunes Haar mit Seitenscheitel, sportlich-schlank, Sommersprossen, freundlicher Blick.",
      "Mann Anfang zwanzig, kurze schwarze Locken, schlaksig, markante Augenbrauen, zurückhaltendes Lächeln.",
      "Frau Ende fünfzig, silbergrauer Kurzhaarschnitt, aufrechte Haltung, feine Lachfalten, ruhiger, selbstbewusster Ausdruck.",
      "Mann um die vierzig, rotblonder gepflegter Bart, kräftige Statur, Brille mit dünnem Metallrahmen.",
    ],
  },
  "beschreiben-frei": {
    thema:
      "one clear, tasteful fashion or lifestyle photo: the subject, the setting, the light and the mood.",
    zweck:
      "describing one tasteful fashion or lifestyle photo for an image model: subject, setting, light and mood.",
    geprueft: false,
    beispiele: [
      "Eine Frau im camelfarbenen Mantel überquert eine regennasse Kopfsteinpflasterstraße, Abendlicht spiegelt sich im Pflaster.",
      "Ein Mann im hellen Leinenanzug lehnt an einer pastellfarbenen Hauswand am Meer, Mittagssonne.",
      "Zwei Freundinnen in Strickjacken lachen auf einer Parkbank im Herbstlaub, weiches Gegenlicht.",
    ],
  },
  sammelordner: {
    thema:
      "a short note on what the reference photos in a folder show, for example a model's hair and look or a garment's cut and fabric – it helps the image model read the photos.",
    zweck:
      "a short note on what the reference photos of a folder show (a model's look or a garment's cut and fabric), so the image model reads the photos right. Keep it to one short sentence.",
    geprueft: false,
    beispiele: [
      "Kurzer platinblonder Bob, schmales Gesicht, grüne Augen",
      "Schwarzer Nadelstreifenanzug, zweireihig, weite Hose",
      "Kamelfarbener Wollmantel, knielang, mit Gürtel",
    ],
  },
  ambiente: {
    thema:
      "one short change of the place that applies to all scenes, like season, weather or time of day (for example 'autumn, the leaves are yellow' or 'at night, wet street').",
    zweck:
      "a short change of the place that applies to all scenes: season, weather or time of day. Keep it to one short phrase.",
    geprueft: false,
    beispiele: [
      "Herbst, die Blätter sind gelb",
      "Bei Nacht, die Straße glänzt nass",
      "Frühling, alles blüht",
      "Kurz nach Sonnenaufgang, leichter Nebel",
    ],
  },
  szene: {
    thema:
      "the new background of an advertising photo while the person stays exactly the same: the place, its light and its mood.",
    zweck:
      "the new background of an advertising photo (the person stays the same): place, light and mood.",
    geprueft: false,
    beispiele: [
      "Dachterrasse über der Stadt zur blauen Stunde, warme Lichterketten",
      "Heller Strand mit Dünengras, Mittagssonne, leichter Wind",
      "Moderne Hotellobby mit Marmorboden und großen Pflanzen",
      "Großstadt bei Nacht, Neonreklamen spiegeln sich im Asphalt",
    ],
  },
  video: {
    thema:
      "what happens in a 5-second clip made from a fashion photo: one small, natural movement of the person (turning, a step, a smile, wind in the hair or the fabric) and a calm camera move.",
    zweck:
      "what happens in a 5-second clip made from a fashion photo: a small natural movement of the person and a calm camera move – nothing that changes the person or the outfit.",
    art: "video",
    geprueft: false,
    beispiele: [
      "Sie dreht sich langsam zur Kamera und lächelt, die Kamera fährt sanft heran",
      "Er macht einen Schritt nach vorn, der Mantel schwingt leicht, ruhige Seitwärtsfahrt",
      "Wind bewegt Haare und Stoff, sie blickt zur Seite, die Kamera steht still",
    ],
  },
  fotoset: {
    thema:
      "an extra wish for a character sheet of one person (front, side, back, three-quarter view and face): the expression, the gaze, what stays visible – one short sentence.",
    zweck:
      "an extra wish for a character sheet of one person (front, side, back, three-quarter view and face): expression, gaze, what must stay visible. Keep it to one short sentence.",
    geprueft: false,
    beispiele: [
      "Freundlicher Blick, die Hände sichtbar",
      "Neutraler Ausdruck, Haare hinter die Ohren gestrichen",
      "Leichtes Lächeln, gerade Haltung, Arme locker",
    ],
  },
  szenen: {
    thema:
      "one wish that applies to all scenes of a fashion photo series with the same person and outfit: the light, the season, the colour mood or the camera style.",
    zweck:
      "a wish that applies to all scenes of a fashion photo series: light, season, colour mood or camera style – never a change of the person or the outfit.",
    geprueft: false,
    beispiele: [
      "Herbst, goldenes Abendlicht",
      "Kühler Wintermorgen, gedämpfte Farben",
      "Analoger Filmlook, warme Töne, leichtes Korn",
    ],
  },
  "szenen-liste": {
    thema:
      "a list of scenes for a fashion photo series with the same person in the same outfit at the same place: one short action or pose per line (for example 'walks through the park', 'sits on the steps and laughs').",
    zweck:
      "a list of scenes for a fashion photo series (same person, same outfit, same place): one short action or pose per line.",
    liste: true,
    geprueft: false,
    beispiele: [
      "geht durch den Park\nsitzt auf einer Bank und liest\nlehnt an einem Baum und lacht",
      "steigt eine Treppe hinauf\nschaut über die Schulter zurück\nsteht mit verschränkten Armen am Geländer",
      "trinkt einen Kaffee am Fenster\nbindet sich die Schuhe\ndreht sich im Gehen um",
    ],
  },
  veredeln: {
    thema:
      "one wish that applies to all photos made from 3D views of a fashion series: the light, the mood, small props in the room – the pose and the framing stay as they are.",
    zweck:
      "a wish for all photos made from 3D views (pose and framing stay): light, mood, small props in the room – never a change of the person or the outfit.",
    geprueft: false,
    beispiele: [
      "Weiches Tageslicht, auf dem Tisch eine Vase mit Tulpen",
      "Warmes Abendlicht durchs Fenster, ruhige Stimmung",
      "Helles Studio, ein Stapel Modemagazine auf dem Boden",
    ],
  },
  shots: {
    thema:
      "one shot of a 3D figure in a fashion series. Use German camera words the studio reads: a framing (Closeup of a detail, Porträt, Hüfte, Ganzkörper, Fernshot), optionally an angle (seitlich, von hinten, von oben, von unten) and optionally Gegenlicht. One short line.",
    zweck:
      "one shot of a 3D figure in a fashion series; the studio sets the camera from German words such as Closeup, Detail, Porträt, Hüfte, Fernshot, seitlich, von hinten, von oben, von unten, Gegenlicht – keep those words and keep it one short line.",
    geprueft: false,
    beispiele: [
      "Closeup vom Knopf an der Jacke",
      "Fernshot von schräg hinten",
      "Porträt von unten, Gegenlicht",
      "Hüfte, seitlich, die Hand in der Tasche",
    ],
  },
  // KI-Bild „Gegenstand“ (AI Studio, Hendrik 21.11.2026): one prop, alone like a product photo
  "kibild-gegenstand": {
    thema:
      "one single prop or accessory for a fashion photo shoot, shown on its own like a product photo on a plain light background: what it is, its shape, material, colour and small details.",
    zweck:
      "describing one single prop or accessory shown on its own like a product photo (no person): what it is, shape, material, colour and details.",
    geprueft: false,
    beispiele: [
      "Kleine Handtasche aus cognacfarbenem Leder mit goldener Schnalle und kurzem Henkel.",
      "Runde Sonnenbrille mit dünnem Goldrahmen und grünlich getönten Gläsern.",
      "Bauchige Vase aus mattem, salbeigrünem Steingut mit drei weißen Tulpen.",
      "Aufgeschlagenes Modemagazin mit glänzenden Seiten auf einem kleinen Stapel.",
    ],
  },
  // Vergleich (Brennweite, Tiefenschärfe, Kameraposition – Hendrik 22.11.2026, Runde 3): the words before
  // every variant; the variant's own words (focal length, f-stop, camera height) come after them
  vergleich: {
    thema:
      "the base words of a photorealistic photo made from a 3D render of a person, put in front of every picture of a teaching series (focal lengths, apertures or camera positions). Ask to keep the pose, framing, perspective and proportions exactly as in the source picture, and describe the photo look: real skin with pores, real hair and fabric texture, the plain studio background and the colour mood. Do NOT name a focal length, f-stop, camera angle or distance – every picture adds its own afterwards.",
    zweck:
      "the base prompt that turns a 3D render of a person into a photo while keeping pose, framing, perspective and proportions exactly; it is put in front of every picture of a teaching series, which adds its own focal length, f-stop or camera position afterwards – so never add those.",
    geprueft: false,
    beispiele: [
      "Fotorealistisches Foto, genau wie die Vorlage: dieselbe Pose, derselbe Bildausschnitt, dieselbe Perspektive und dieselben Proportionen. Echte Haut mit feinen Poren, einzelne Haarsträhnen, Stoff mit sichtbarer Webung. Hellgraue Studiowand, natürliche Farben.",
      "Echtes Studiofoto einer echten Person, Pose, Perspektive und Bildausschnitt genau wie in der Vorlage. Natürliche Hautstruktur mit kleinen Unebenheiten, feine Härchen, matter Baumwollstoff. Neutraler grauer Hintergrund, ruhige Stimmung.",
      "Analoger Filmlook mit feinem Korn, alles andere genau wie die Vorlage: dieselbe Pose, derselbe Ausschnitt, dieselbe Perspektive. Echte Haut, echte Haare, grober Strick. Warmgraue Wand, gedämpfte Farben.",
    ],
  },
} satisfies Record<string, PromptHilfe>

export type PromptHilfeKey = keyof typeof PROMPT_HILFE

/** True while one of these fields' prompt help is not tried out yet. */
export function promptHilfeUngeprueft(keys: PromptHilfeKey[]): boolean {
  return keys.some((key) => !(PROMPT_HILFE[key] as PromptHilfe).geprueft)
}
