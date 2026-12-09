# <img src="docs/bilder/logo.png" height="34" alt=""> KI-Studio <a href="README.en.md"><img align="right" src="docs/bilder/flagge-gb.svg" height="22" alt="English" title="English"></a><a href="README.md"><img align="right" src="docs/bilder/flagge-de.svg" height="22" alt="Deutsch" title="Deutsch"></a><img align="right" src="docs/bilder/sprache.svg" height="22" alt="Sprache" title="Sprache wählen">

**Strom und ein Klick auf Installieren, mehr braucht es nicht: Mit dem KI-Studio bekommt jeder lokale Bild- und Videomodelle. Das Studio übernimmt die Oberfläche, damit auch komplexe Systeme leicht zu benutzen sind.**

Das KI-Studio ist eine Oberfläche für ComfyUI. Es startet mit einem Symbol auf dem Desktop, läuft dann von selbst und bringt ComfyUI automatisch mit auf den neuesten Stand.

Aufgebaut habe ich es während meines Studiums, damit andere es nutzen können. So können Menschen an Bildungs- und Forschungseinrichtungen die stärksten offenen KI-Modelle nutzen, ohne einen Cent mehr zu bezahlen, als am Ende der Strom kostet. Die Lehrenden mussten sich keine extra Zeit nehmen, um es einzurichten. Und ihr könnt lernen, mit KI Dinge zu erstellen, ohne ein Abo zu brauchen. Gerade Bilder laufen richtig gut, und automatisieren lässt sich das auch.

<p align="center"><img src="https://img.shields.io/badge/Status-Proof%20of%20Concept-d1fe17" alt="Proof of Concept"> <img src="https://img.shields.io/badge/Linux-Fedora%2044-294172" alt="Fedora 44"> <img src="https://img.shields.io/badge/GPU-AMD%20%C2%B7%20ROCm%20%C2%B7%20ohne%20Nvidia-ED1C24" alt="AMD ROCm, ohne Nvidia"> <img src="https://img.shields.io/badge/Cloud-keine-555" alt="Keine Cloud"> <img src="https://img.shields.io/badge/Modelle-offen%20%26%20lokal-4f8cff" alt="Offene Modelle"></p>

<p align="center"><img src="docs/bilder/studio-start.gif" width="100%" alt="Vom leeren Desktop ins KI-Studio: Doppelklick, ComfyUI lädt, ein Prompt wird zum Bild"></p>

### 🧠 Die lokalen KI-Modelle

<details>
<summary><b>⚡ FLUX 3 Klein</b> · Black Forest Labs · erzeugt und bearbeitet · 8 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/flux-3-klein.gif" width="100%" alt="FLUX 3 Klein: Download, Grafikkarte, Prompt, echtes Bild in 94 Sekunden, Bearbeiten auf den Mond, roter Panda, Papierfigur, Kegel, Fashion- und Charakter-Sheet, danach 124 eigene Ergebnisse auf der Bilderwand"></p>

**FLUX 3 Klein** (Black Forest Labs) erschien im Oktober 2026. Wie viele Menschen daran gearbeitet haben, hat Black Forest Labs nicht veröffentlicht, einen technischen Bericht gibt es bisher nicht. Es ist vor allem zum **Bearbeiten** gebaut: Man schreibt eine Anweisung wie „setz das Motiv auf den Mond“, und das Modell ändert genau das. Es malt auch Bilder aus Text, bis 4 MP, und kann bis zu 10 Vorlagen zu einem Bild verbinden. Im Studio entstehen damit auch Fashion- und Charakter-Sheets.

Es hat **5,6 Milliarden Parameter**. Das kann man sich vorstellen wie 5,6 Milliarden kleine Regler, die beim Training so lange gedreht wurden, bis das Modell weiß, wie ein Fuchs, ein Strickschal oder Mondstaub aussehen. Weniger Regler als bei den großen Modellen, darum passt es auf kleinere Grafikkarten.

Damit du dieselben Bilder auf deiner Grafikkarte erzeugen kannst, brauchst du **8 GB VRAM**. Für den Download braucht dein PC **11,0 GB** freien Platz (Modell 5,8 · Text-Encoder 4,9 · VAE 0,3).

**Tempo:** im Schnitt 29 s je Bild (1 MP, 121 Bilder im Dauerlauf), 4 MP in 94 s.

**Offizielle Downloads:**
- [FLUX 3 Klein auf Hugging Face](https://huggingface.co/black-forest-labs/flux-3-image-klein) (FLUX Kommunity License, vor dem Download zustimmen)
- [Die Dateien für ComfyUI](https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy) und der [passende Workflow](https://comfy.org/flux-3-image-klein)

<details open>
<summary><b>Die besten Bilder mit Prompt</b>, alle lokal mit FLUX 3 Klein erzeugt (Nov–Dez 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/439-chrome-infinity-sculpture.jpg" alt="Chrom-Skulptur als Unendlichkeitszeichen" width="100%"></td>
<td width="55%">

**Chrom-Skulptur als Unendlichkeitszeichen**

```text
A flowing liquid chrome sculpture shaped like
an infinity symbol floating above a reflective
black floor, iridescent rainbow reflections,
dramatic studio lighting, 3D render, ultra
glossy.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/128-marble-bust-in-the-studio.jpg" alt="Marmorbüste im Studio" width="100%"></td>
<td width="55%">

**Marmorbüste im Studio**

```text
Studio product photograph of a classical white
marble bust of a bearded Greek philosopher on
a small round plinth, finely carved curls,
slightly weathered surface with subtle grey
veining. Three-quarter view from slightly
above, the entire object in frame and centered
with generous margin. Seamless warm off-white
paper backdrop, one large soft key light from
the upper left, a subtle natural contact
shadow, true-to-life colors and textures,
sharp focus throughout, shot on a 100mm lens
at f/11, high-end catalog photography.
```

<sub>1:1 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/087-double-exposure-with-a-forest.jpg" alt="Doppelbelichtung mit Wald" width="100%"></td>
<td width="55%">

**Doppelbelichtung mit Wald**

```text
Double exposure portrait: silhouette of a
woman's profile filled with a misty pine
forest and flying birds, monochrome with a
touch of teal
```

<sub>3:4 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/086-dew-drops-on-a-spider-web.jpg" alt="Tautropfen im Spinnennetz" width="100%"></td>
<td width="55%">

**Tautropfen im Spinnennetz**

```text
Extreme macro of dew drops on a spider web at
sunrise, each drop reflecting the meadow,
bokeh, nature photography
```

<sub>1:1 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/082-floating-island-with-a-lighthouse.jpg" alt="Schwebende Insel mit Leuchtturm" width="100%"></td>
<td width="55%">

**Schwebende Insel mit Leuchtturm**

```text
Low poly floating island with a lighthouse and
a waterfall, pastel colors, soft global
illumination, game art 3D render
```

<sub>1:1 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/467-neon-sign-maple-street.jpg" alt="Leuchtschrift „MAPLE STREET“" width="100%"></td>
<td width="55%">

**Leuchtschrift „MAPLE STREET“**

```text
A neon sign on a brick wall with the exact
text "MAPLE STREET", glowing tubes, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/468-highland-cow.jpg" alt="Hochlandrind" width="100%"></td>
<td width="55%">

**Hochlandrind**

```text
Wildlife photo of a highland cow looking
straight into the camera, soft overcast light,
sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/472-desert-gas-station-with-fireworks.jpg" alt="Tankstelle in der Wüste mit Feuerwerk" width="100%"></td>
<td width="55%">

**Tankstelle in der Wüste mit Feuerwerk**

```text
A desert gas station at night, fireworks
above, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/473-laughing-man-with-glasses.jpg" alt="Lachender Mann mit Brille" width="100%"></td>
<td width="55%">

**Lachender Mann mit Brille**

```text
Close portrait of a man with glasses and grey
stubble, soft window light, natural skin
texture with pores, laughing, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/476-steaming-pho.jpg" alt="Dampfende Pho" width="100%"></td>
<td width="55%">

**Dampfende Pho**

```text
Food photo of a steaming bowl of pho, bright
airy daylight, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/483-coffee-label-the-last-orbit.jpg" alt="Kaffeeetikett „THE LAST ORBIT“" width="100%"></td>
<td width="55%">

**Kaffeeetikett „THE LAST ORBIT“**

```text
A coffee bag label with the exact text "THE
LAST ORBIT", playful script, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/500-caravan-of-mechanical-camels.jpg" alt="Karawane aus Maschinenkamelen" width="100%"></td>
<td width="55%">

**Karawane aus Maschinenkamelen**

```text
A desert caravan of mechanical camels,
editorial fashion photography, blue hour,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/565-burger-from-above.jpg" alt="Burger von oben" width="100%"></td>
<td width="55%">

**Burger von oben**

```text
Food photo of a burger with melting cheese,
top-down flat lay, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/567-mouse-in-a-walnut-boat.jpg" alt="Maus im Walnussboot" width="100%"></td>
<td width="55%">

**Maus im Walnussboot**

```text
A tiny mouse sailing a walnut shell boat
across a puddle, polaroid snapshot with flash,
aurora glow, highly detailed, beautiful
composition.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/584-lighthouse-in-a-bottle.jpg" alt="Leuchtturm in der Flasche" width="100%"></td>
<td width="55%">

**Leuchtturm in der Flasche**

```text
A tiny lighthouse inside a glass bottle on a
beach, low-poly game art, golden hour, highly
detailed, beautiful composition.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/572-hummingbird-made-of-fire.jpg" alt="Kolibri aus Feuer" width="100%"></td>
<td width="55%">

**Kolibri aus Feuer**

```text
A hummingbird made of fire and embers, low-
poly game art, dramatic stormy light, highly
detailed, beautiful composition.
```

<sub>9:16 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/616-smartwatch-on-water.jpg" alt="Smartwatch auf Wasser" width="100%"></td>
<td width="55%">

**Smartwatch auf Wasser**

```text
Premium product photo of a smartwatch with a
metal band on rippled water, hard sunlight
with sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/615-whale-above-the-city.jpg" alt="Wal über der Stadt" width="100%"></td>
<td width="55%">

**Wal über der Stadt**

```text
A giant whale swimming through clouds above a
city, isometric 3D render, golden hour, highly
detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/680-sea-turtle-on-the-reef.jpg" alt="Meeresschildkröte am Riff" width="100%"></td>
<td width="55%">

**Meeresschildkröte am Riff**

```text
A sea turtle gliding over a colorful coral
reef, photorealistic underwater photography,
sun rays from the surface, clear turquoise
water, schools of small silver fish, highly
detailed, beautiful composition.
```

<sub>3:4 · 4 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/685-boat-at-the-floating-market.jpg" alt="Boot auf dem schwimmenden Markt" width="100%"></td>
<td width="55%">

**Boot auf dem schwimmenden Markt**

```text
A single wooden boat at a floating market,
packed to the brim with tropical fruit,
vegetables and flowers, one vendor in a straw
hat, close view of the one boat on calm river
water, realistic documentary travel photo,
soft morning light, highly detailed, beautiful
composition.
```

<sub>1:1 · 4 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/659-paper-boat-in-venice.jpg" alt="Papierboot in Venedig" width="100%"></td>
<td width="55%">

**Papierboot in Venedig**

```text
A paper boat floating on a flooded Venice
street, oil painting with thick brushstrokes,
blue hour, highly detailed, beautiful
composition.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/635-glowing-beach.jpg" alt="Leuchtender Strand" width="100%"></td>
<td width="55%">

**Leuchtender Strand**

```text
A bioluminescent beach with waves glowing
blue, isometric 3D render, foggy morning,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/548-mountain-lake-as-an-oil-painting.jpg" alt="Bergsee als Ölgemälde" width="100%"></td>
<td width="55%">

**Bergsee als Ölgemälde**

```text
A mountain lake in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/444-exploding-sneaker.jpg" alt="Explodierender Sneaker" width="100%"></td>
<td width="55%">

**Explodierender Sneaker**

```text
A sneaker exploding into colorful powder
clouds and paint splashes in mid-air, frozen
motion, black background, high-speed
photography, vibrant magenta, cyan and yellow.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>📸 Krea 2 Turbo</b> · Krea · Fotos, die echt aussehen · 13 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/krea2-turbo.gif" width="100%" alt="Krea 2 Turbo: Download, Grafikkarte, Prompt, Surferin in 118 Sekunden, 14 Themen von Essen bis Sport, danach 177 eigene Ergebnisse auf der Bilderwand"></p>

**Krea 2 Turbo** (Krea) erschien im Juni 2026. Auf dem technischen Bericht stehen 17 Menschen aus dem Forschungsteam von Krea. Das Modell wurde von Grund auf neu trainiert. Wie lange das Training gedauert hat, hat Krea nicht veröffentlicht. Es erzeugt Bilder bis 2 MP und ist besonders stark bei Fotorealismus (Haut, Licht, Essen) und Stilvorlagen.

Es hat **12 Milliarden Parameter**. Das kann man sich vorstellen wie 12 Milliarden kleine Regler, die beim Training so lange gedreht wurden, bis das Modell weiß, wie Haut, Licht oder ein Burger aussehen. Mehr Regler heißt mehr Wissen, aber auch mehr Speicher.

Damit du dieselben Bilder auf deiner Grafikkarte erzeugen kannst, brauchst du **13 GB VRAM**. Für den Download braucht dein PC **18,6 GB** freien Platz (Modell 13,1 · Text-Encoder 5,2 · VAE 0,3, in der FP8-Fassung für ComfyUI).

**Im KI-Studio zusätzlich: „Bild als Vorlage“.** Du ziehst ein Bild hinein, schreibst dazu, was daraus werden soll, und ein Regler bestimmt, wie viel neu gemalt wird. Der Aufbau bleibt, Licht, Jahreszeit oder Stil ändern sich. Das ist eine Funktion des Studios, nicht des Modells selbst (getestet am 04.12.2026: Café im Schnee, Regler 0,6, 64 s).

**Tempo:** typisch 55 s je Bild (1 MP, Median aus 172 Bildern), 2 MP in 95–146 s.

**Offizielle Downloads:**
- [Krea 2 Turbo auf Hugging Face](https://huggingface.co/krea/Krea-2-Turbo) (Krea 2 Community License, vor dem Download zustimmen)
- [Code auf GitHub](https://github.com/krea-ai/krea-2)
- [Die drei Dateien für ComfyUI](https://docs.comfy.org/tutorials/image/krea/krea-2), die auch das Studio nutzt

<details open>
<summary><b>Die besten Bilder mit Prompt</b>, alle lokal mit Krea 2 Turbo erzeugt (Nov–Dez 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/038-greenhouse-on-mars.jpg" alt="Gewächshaus auf dem Mars" width="100%"></td>
<td width="55%">

**Gewächshaus auf dem Mars**

```text
A greenhouse dome on Mars, lush tropical
plants inside, red desert outside, an
astronaut gardener, cinematic sci-fi
```

<sub>16:9 · 2 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/037-goldfish-above-the-old-town.jpg" alt="Goldfisch über der Altstadt" width="100%"></td>
<td width="55%">

**Goldfisch über der Altstadt**

```text
Surreal photograph of a giant goldfish
floating gracefully above a quiet European old
town at dawn, mist, Magritte inspired, dreamy
```

<sub>16:9 · 2 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/029-miniature-ramen-shop.jpg" alt="Ramen-Laden als Miniatur" width="100%"></td>
<td width="55%">

**Ramen-Laden als Miniatur**

```text
Isometric miniature diorama of a tiny
cyberpunk ramen shop on a floating cube of
street, glowing neon signs, steam, rain
puddles, little customers, tilt-shift, highly
detailed 3D render
```

<sub>1:1 · 1 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/069-underwater-hotel-suite.jpg" alt="Hotelzimmer unter Wasser" width="100%"></td>
<td width="55%">

**Hotelzimmer unter Wasser**

```text
Luxury underwater hotel suite, a huge curved
window with a humpback whale gliding past,
rays of sunlight through the water, white
linen bed, calm turquoise light, architectural
interior photography
```

<sub>16:9 · 2 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/284-glowing-jellyfish.jpg" alt="Leuchtende Quallen" width="100%"></td>
<td width="55%">

**Leuchtende Quallen**

```text
Bioluminescent jellyfish drifting in the deep
sea, translucent bells glowing electric blue
and pink with trailing tentacles, tiny
plankton sparkling in the dark water,
ethereal, ultra detailed.
```

<sub>3:4 · 1 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/296-holographic-bodysuit.jpg" alt="Holografischer Anzug" width="100%"></td>
<td width="55%">

**Holografischer Anzug**

```text
Editorial fashion portrait of a person in a
sculptural holographic iridescent opalescent
bodysuit with pearlescent liquid chrome
accessories, alien-core aesthetic, pale
lavender studio background, soft top light.
```

<sub>3:4 · 1 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/309-stag-in-a-hoodie.jpg" alt="Hirsch im Hoodie" width="100%"></td>
<td width="55%">

**Hirsch im Hoodie**

```text
A majestic stag with huge antlers wearing a
tiny oversized hoodie and a gold chain in a
misty forest at dawn, surreal but
photorealistic, shallow depth of field.
```

<sub>3:4 · 1 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/313-glass-mushrooms-in-a-magic-forest.jpg" alt="Glaspilze im Zauberwald" width="100%"></td>
<td width="55%">

**Glaspilze im Zauberwald**

```text
A magical forest at night with giant
translucent glass mushrooms glowing from
inside in blue and violet, fireflies, a small
fox, fantasy photography, extreme detail.
```

<sub>3:4 · 1 MP · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/347-snail-with-a-house.jpg" alt="Schnecke mit Haus" width="100%"></td>
<td width="55%">

**Schnecke mit Haus**

```text
A giant snail with a house on its back in a
mushroom forest, oil painting with thick
brushstrokes, moonlight, highly detailed,
beautiful composition.
```

<sub>4:3 · 1 MP · 127 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/364-cat-astronaut.jpg" alt="Katze als Astronautin" width="100%"></td>
<td width="55%">

**Katze als Astronautin**

```text
A cat astronaut floating near a window,
cinematic photo, shot on 35mm film, blue hour,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP · 55 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/405-overgrown-space-station.jpg" alt="Überwucherte Raumstation" width="100%"></td>
<td width="55%">

**Überwucherte Raumstation**

```text
An abandoned space station overgrown with
plants, claymation stop-motion still, foggy
morning, highly detailed, beautiful
composition.
```

<sub>1:1 · 1 MP · 55 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/416-mouse-in-a-walnut-boat.jpg" alt="Maus im Walnussboot" width="100%"></td>
<td width="55%">

**Maus im Walnussboot**

```text
A tiny mouse sailing a walnut shell boat
across a puddle, oil painting with thick
brushstrokes, warm candle light, highly
detailed, beautiful composition.
```

<sub>4:3 · 1 MP · 56 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/464-caravan-of-mechanical-camels.jpg" alt="Karawane aus Maschinenkamelen" width="100%"></td>
<td width="55%">

**Karawane aus Maschinenkamelen**

```text
A desert caravan of mechanical camels, surreal
minimalism, foggy morning, highly detailed,
beautiful composition.
```

<sub>16:9 · 1 MP · 50 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/470-paper-boat-in-venice.jpg" alt="Papierboot in Venedig" width="100%"></td>
<td width="55%">

**Papierboot in Venedig**

```text
A paper boat floating on a flooded Venice
street, double exposure art, warm candle
light, highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP · 50 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/508-koi-on-a-neon-street.jpg" alt="Koi in der Neonstraße" width="100%"></td>
<td width="55%">

**Koi in der Neonstraße**

```text
A koi fish swimming through a neon city
street, oil painting with thick brushstrokes,
bright midday sun, highly detailed, beautiful
composition.
```

<sub>16:9 · 1 MP · 65 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/512-meditating-samurai-robot.jpg" alt="Meditierender Samurai-Roboter" width="100%"></td>
<td width="55%">

**Meditierender Samurai-Roboter**

```text
A samurai robot meditating in a bamboo forest,
surreal minimalism, aurora glow, highly
detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 60 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/524-koala-in-the-mist.jpg" alt="Koala im Nebel" width="100%"></td>
<td width="55%">

**Koala im Nebel**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP · 50 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/532-low-poly-skyline.jpg" alt="Skyline in Low Poly" width="100%"></td>
<td width="55%">

**Skyline in Low Poly**

```text
A city skyline at sunset in the style of low
poly 3D.
```

<sub>16:9 · 1 MP · 55 s · VRAM ≈ 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/557-burger-on-the-grill.jpg" alt="Burger auf dem Grill" width="100%"></td>
<td width="55%">

**Burger auf dem Grill**

```text
A juicy cheeseburger on a flaming charcoal
grill at night, melted cheese dripping, flames
and sparks rising, smoke, warm orange
firelight, close-up food photography, shallow
depth of field, photorealistic, highly
detailed.
```

<sub>3:4 · 2 MP · 96 s · VRAM 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/544-alpine-lake-at-sunrise.jpg" alt="Bergsee bei Sonnenaufgang" width="100%"></td>
<td width="55%">

**Bergsee bei Sonnenaufgang**

```text
A mirror-calm alpine lake at sunrise, morning
mist drifting over the water, the first golden
light touching the snowy peaks, perfect
reflection, pine trees on the shore, landscape
photography, highly detailed.
```

<sub>3:4 · 2 MP · 120 s · VRAM 11,6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/543-dancer-in-a-factory-hall.jpg" alt="Tänzerin in der Fabrikhalle" width="100%"></td>
<td width="55%">

**Tänzerin in der Fabrikhalle**

```text
A young dancer in mid-leap inside an abandoned
factory hall, dusty sunbeams falling through
broken high windows, dust particles glowing in
the light, flowing clothes, cinematic photo,
highly detailed.
```

<sub>3:4 · 2 MP · 104 s · VRAM 12,2 GB</sub>

</td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🔤 Z-Image Turbo</b> · Tongyi-MAI (Alibaba) · Fotos und Schrift im Bild · 13 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/z-image-turbo.gif" width="100%" alt="Z-Image Turbo: Download, Grafikkarte, Prompt, Café mit dem Schild „KLEINE PAUSE“ in 55 Sekunden, 14 Themen von Tieren bis Sport, danach 93 eigene Ergebnisse auf der Bilderwand"></p>

**Z-Image Turbo** (Tongyi-MAI, ein Forschungsteam von Alibaba) erschien im November 2025. Auf dem technischen Bericht stehen 23 Menschen aus dem Z-Image-Team. Das ganze Training hat laut Bericht rund 314 000 Grafikkarten-Stunden gekostet, etwa 630 000 Dollar. Die Turbo-Fassung ist auf Tempo getrimmt: Sie ist in 8 Schritten fertig statt in 28 bis 50. Besonders stark ist sie bei Fotorealismus und bei **Schrift im Bild**.

Es hat **6 Milliarden Parameter**. Das kann man sich vorstellen wie 6 Milliarden kleine Regler, die beim Training so lange gedreht wurden, bis das Modell weiß, wie Buchstaben auf einem Holzschild oder Licht auf nassem Pflaster aussehen.

Damit du dieselben Bilder auf deiner Grafikkarte erzeugen kannst, brauchst du **13 GB VRAM** (gemessen bei 33 Bildern, offiziell reicht eine Karte mit 16 GB). Für den Download braucht dein PC **20,6 GB** freien Platz (Modell 12,3 · Text-Encoder 8,0 · VAE 0,3).

**Im KI-Studio zusätzlich: „Bild als Vorlage“.** Du ziehst ein Bild hinein, schreibst dazu, was daraus werden soll, und ein Regler bestimmt, wie viel neu gemalt wird. Der Aufbau bleibt, Licht, Jahreszeit oder Stil ändern sich. Das ist eine Funktion des Studios, nicht des Modells selbst (getestet am 04.12.2026: Café im Schnee, Regler 0,6, 28 s).

**Tempo:** typisch 30 s je Bild (1 MP, Median aus 31 Bildern), 2 MP in 55 s.

**Offizielle Downloads:**
- [Z-Image Turbo auf Hugging Face](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) (Apache-2.0-Lizenz, frei nutzbar, auch kommerziell)
- [Code auf GitHub](https://github.com/Tongyi-MAI/Z-Image)
- [Technischer Bericht](https://arxiv.org/abs/2511.22699)

<details open>
<summary><b>Die besten Bilder mit Prompt</b>, alle lokal mit Z-Image Turbo erzeugt (Nov–Dez 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/075-boxer-in-the-gym.jpg" alt="Boxerin im Studio" width="100%"></td>
<td width="55%">

**Boxerin im Studio**

```text
Portrait of a female boxer in a dim gym, sweat
on her skin, wrapped fists raised, dramatic
rim light and dust in the air, intense look at
camera, gritty documentary photo.
```

<sub>3:4 · 1 MP · 55 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/071-soap-bubble-macro.jpg" alt="Seifenblase im Makro" width="100%"></td>
<td width="55%">

**Seifenblase im Makro**

```text
Extreme macro of a soap bubble with swirling
rainbow colors, a tiny reflection of a window
in it, water droplets, soft dark background,
sharp film-like detail.
```

<sub>1:1 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/103-desert-gas-station-with-fireworks.jpg" alt="Tankstelle in der Wüste mit Feuerwerk" width="100%"></td>
<td width="55%">

**Tankstelle in der Wüste mit Feuerwerk**

```text
A desert gas station at night, fireworks
above, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP · 32 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/092-sneakers-made-of-moss-and-flowers.jpg" alt="Sneaker aus Moos und Blumen" width="100%"></td>
<td width="55%">

**Sneaker aus Moos und Blumen**

```text
A pair of sneakers made of moss and flowers,
children's book watercolor illustration, blue
hour, highly detailed, beautiful composition.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/153-street-food-in-bangkok.jpg" alt="Garküche in Bangkok" width="100%"></td>
<td width="55%">

**Garküche in Bangkok**

```text
A street food cook in Bangkok flipping noodles
in a flaming wok, double exposure art,
dramatic stormy light, highly detailed,
beautiful composition.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/154-tortoise-carrying-a-garden.jpg" alt="Schildkröte mit Garten" width="100%"></td>
<td width="55%">

**Schildkröte mit Garten**

```text
A giant tortoise carrying a tiny garden on its
shell, surreal minimalism, golden hour, highly
detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 48 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/184-whale-above-the-city.jpg" alt="Wal über der Stadt" width="100%"></td>
<td width="55%">

**Wal über der Stadt**

```text
A giant whale swimming through clouds above a
city, vaporwave retro poster, blue hour,
highly detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 48 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/243-stained-glass-jellyfish.jpg" alt="Qualle aus Buntglas" width="100%"></td>
<td width="55%">

**Qualle aus Buntglas**

```text
A jellyfish made of stained glass in a
cathedral, editorial fashion photography, soft
overcast light, highly detailed, beautiful
composition.
```

<sub>3:4 · 1 MP · 24 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/240-koala-in-the-mist.jpg" alt="Koala im Nebel" width="100%"></td>
<td width="55%">

**Koala im Nebel**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/141-cat-as-an-oil-painting.jpg" alt="Katze als Ölgemälde" width="100%"></td>
<td width="55%">

**Katze als Ölgemälde**

```text
A cat on a windowsill in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP · 42 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/097-market-on-boats.jpg" alt="Markt auf Booten" width="100%"></td>
<td width="55%">

**Markt auf Booten**

```text
A market on boats in a floating city, pencil
and ink sketch with color wash, neon night,
highly detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/078-tonkotsu-ramen.jpg" alt="Tonkotsu-Ramen" width="100%"></td>
<td width="55%">

**Tonkotsu-Ramen**

```text
Macro shot of a steaming bowl of tonkotsu
ramen with a soft egg, chashu, scallions and
chili oil, steam backlit, shallow depth of
field, mouthwatering food photography.
```

<sub>1:1 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/072-creator-gear-flat-lay.jpg" alt="Kamera-Ausrüstung von oben" width="100%"></td>
<td width="55%">

**Kamera-Ausrüstung von oben**

```text
Top-down flat lay of content creator gear
neatly arranged on a dark walnut desk: a
mirrorless camera without logo, two lenses, a
small shotgun microphone, memory cards, a
light meter, a notebook with sketches of
camera angles, a coffee cup, soft window
light. No text, no letters, no logos, no brand
names.
```

<sub>4:5 · 1 MP · 32 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/067-omakase-sushi.jpg" alt="Omakase-Sushi" width="100%"></td>
<td width="55%">

**Omakase-Sushi**

```text
Top-down photo of a Japanese omakase sushi
plate on a dark slate: nigiri with tuna,
salmon, sea urchin and wagyu, gold leaf, shiso
leaves, wasabi, pickled ginger, chopsticks,
moody light, sharp food photography.
```

<sub>4:3 · 1 MP · 56 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/068-capybara-in-an-onsen.jpg" alt="Capybara im Onsen" width="100%"></td>
<td width="55%">

**Capybara im Onsen**

```text
A relaxed capybara in a steaming outdoor onsen
in snowy Japan with a yuzu fruit on its head,
snow falling, wooden bucket, soft misty light,
funny wildlife photo, sharp fur detail.
```

<sub>4:3 · 1 MP · 50 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/070-friends-running-into-the-sea.jpg" alt="Freunde rennen ins Meer" width="100%"></td>
<td width="55%">

**Freunde rennen ins Meer**

```text
Imperfect 35mm film photo of friends running
into the sea at sunset, motion blur, halation
glow around the highlights, heavy grain, light
leak on the left edge, nostalgic summer,
candid snapshot.
```

<sub>4:3 · 1 MP · 34 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/047-ramen-shop-diorama.jpg" alt="Ramen-Laden als Diorama" width="100%"></td>
<td width="55%">

**Ramen-Laden als Diorama**

```text
Isometric miniature diorama of a tiny
cyberpunk ramen shop on a floating cube of
street, glowing neon signs, steam, rain
puddles, little customers, tilt-shift, highly
detailed 3D render
```

<sub>1:1 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/109-steam-train-at-a-waterfall.jpg" alt="Dampfzug am Wasserfall" width="100%"></td>
<td width="55%">

**Dampfzug am Wasserfall**

```text
A steam train crossing a bridge over a
waterfall, vaporwave retro poster, golden
hour, highly detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/128-slicing-herbs.jpg" alt="Kräuter schneiden" width="100%"></td>
<td width="55%">

**Kräuter schneiden**

```text
Close-up of a chef's hands slicing herbs on a
wooden board, natural light, sharp detail on
every finger, photo.
```

<sub>3:4 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/129-chess-cat-vs-owl.jpg" alt="Schach: Katze gegen Eule" width="100%"></td>
<td width="55%">

**Schach: Katze gegen Eule**

```text
A chess game between a cat and an owl, double
exposure art, bright midday sun, highly
detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/130-poster-soup-of-the-day.jpg" alt="Plakat „SOUP OF THE DAY“" width="100%"></td>
<td width="55%">

**Plakat „SOUP OF THE DAY“**

```text
A concert poster with the exact text "SOUP OF
THE DAY", glowing tubes, clean and readable.
```

<sub>3:4 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/161-maglev-train-over-a-salt-flat.jpg" alt="Magnetbahn über dem Salzsee" width="100%"></td>
<td width="55%">

**Magnetbahn über dem Salzsee**

```text
A futuristic maglev train crossing a salt
flat, dark fantasy matte painting, foggy
morning, highly detailed, beautiful
composition.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/147-grandma-s-cyberpunk-food-stall.jpg" alt="Oma am Cyberpunk-Imbiss" width="100%"></td>
<td width="55%">

**Oma am Cyberpunk-Imbiss**

```text
A cyberpunk street food stall run by a
grandmother, pencil and ink sketch with color
wash, neon night, highly detailed, beautiful
composition.
```

<sub>4:3 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/200-water-bottle-on-water.jpg" alt="Trinkflasche auf Wasser" width="100%"></td>
<td width="55%">

**Trinkflasche auf Wasser**

```text
Premium product photo of a stainless steel
water bottle on rippled water, colored gel
lights, ultra sharp, no logo.
```

<sub>1:1 · 1 MP · 30 s</sub>

</td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🪄 Qwen-Image 2.1 Turbo</b> · Qwen (Alibaba) · transparente Bilder und Bearbeiten · 14 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/qwen-image-2-1-turbo.gif" width="100%" alt="Qwen-Image 2.1 Turbo: Download, Grafikkarte, Prompt mit Schalter Transparent, ein Astronaut auf dem Schachbrett, vier Film-Einstellungen aus durchsichtigen Ebenen (Mondlandung im Vorgarten, Gasse bei Nacht, Kind mit Seifenblasen vom Parkplatz ins Kornfeld, Strand bei Sonnenuntergang), drei Bearbeitungen (Mondnacht, Frau mit roter Mütze, neuer Text), 10 Themen und 50 eigene Ergebnisse auf der Bilderwand"></p>

**Qwen-Image 2.1** kommt vom Qwen-Team von Alibaba und erschien am 20. September 2026, die schnelle **Turbo**-Fassung am 9. Oktober 2026. Einen technischen Bericht mit Autorenliste gibt es dazu bisher nicht. Die Turbo-Fassung ist in 8 Schritten fertig.

Das Besondere: **Ein einziges Modell erzeugt und bearbeitet.** Und es kann Bilder mit **durchsichtigem Hintergrund** (RGBA) direkt aus Text malen, zum Beispiel Sticker, Logos oder Freisteller für Collagen. Weiches wie Rauch, Seifenblasen oder feine Härchen bleibt dabei halbdurchsichtig. Glas wurde in unseren Tests dagegen eher milchig und deckend. Im KI-Studio schaltest du das mit der Pille „Transparent“ ein, bearbeitet wird über „Bild bearbeiten“ mit dem KI-Modell „Qwen-Image 2.1 Turbo“.

Es hat **7 Milliarden Parameter**. Das kann man sich vorstellen wie 7 Milliarden kleine Regler, die beim Training so lange gedreht wurden, bis das Modell weiß, wo ein Motiv aufhört und der Hintergrund anfängt.

Damit du dieselben Bilder auf deiner Grafikkarte erzeugen kannst, brauchst du **14 GB VRAM** (gemessene Spitze bei 19 Läufen bis 2 MP, bei 1 MP meist 9 bis 11 GB). Für den Download braucht dein PC **17,4 GB** freien Platz (Modell 7,3 · Text-Encoder 9,4 · VAE 0,7).

**Wofür das gut ist:** Wie beim Greenscreen im Film. Hintergrund und Figuren entstehen getrennt und werden als Ebenen übereinandergelegt. Im GIF oben sind alle Ebenen echte Qwen-Bilder (Hintergrund normal, Figuren und Effekte transparent, je 28 bis 39 s in 1 MP). Zusammengesetzt wurde nur mit Position und Größe, wie in jedem Bildprogramm. Weil die Figur ihre eigene Ebene ist, tauscht man den Hintergrund einfach aus: Das Kind pustet seine Seifenblasen erst auf dem Parkplatz, dann im Kornfeld.

**Was es nicht kann:** Ein fertiges Foto freistellen. Im Test wurde dabei nur der Himmel durchsichtig, Boden und Haus blieben. Auch umziehen klappte nicht: Den Mann im Pulli (im GIF das „Vorher“ der Mondlandung) machte „Bild bearbeiten“ in fünf Versuchen nicht zum Astronauten. Den Astronauten hat Qwen darum in derselben Pose neu gemalt. Zum Freistellen gibt es im Studio das Werkzeug „Hintergrund entfernen“.

**Tempo:** typisch 30 s je Bild (1 MP, Median aus 10 Bildern), ein transparenter Sticker in 2 MP in 48 s. Bearbeiten in 1 MP: 90 bis 92 s.

**Lizenz, bitte lesen:** Qwen-Image 2.1 steht unter der **Qwen Research License**. Erlaubt ist nur **Forschung und Ausprobieren, nicht kommerziell**. Ob die erzeugten Bilder kommerziell genutzt werden dürfen, regelt die Lizenz nicht klar. Wer damit Geld verdienen will, braucht eine eigene Lizenz von Qwen.

**Offizielle Downloads:**
- [Qwen-Image 2.1 Turbo auf Hugging Face](https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo) (Qwen Research License)
- [Code und Modellkarte auf GitHub](https://github.com/QwenLM/Qwen-Image-2.1)
- [Dateien für ComfyUI](https://huggingface.co/Comfy-Org/Qwen-Image-2.1)

**Transparente Sticker**, so wie sie aus dem Studio kommen (PNG mit durchsichtigem Hintergrund):

<table>
<tr>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-cartoon-dragon.png" alt="Cartoon-Drache, durchsichtiger Hintergrund" width="100%"><br><sub><b>Cartoon-Drache</b><br>Transparent · 2 MP · 48 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-glass-of-lemonade.png" alt="Glas Limonade, durchsichtiger Hintergrund" width="100%"><br><sub><b>Glas Limonade</b><br>Transparent · 2 MP · 54 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-dandelion-clock.png" alt="Pusteblume, durchsichtiger Hintergrund" width="100%"><br><sub><b>Pusteblume</b><br>Transparent · 2 MP · 52 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-retro-rocket-lokal.png" alt="Retro-Rakete „LOKAL“, durchsichtiger Hintergrund" width="100%"><br><sub><b>Retro-Rakete „LOKAL“</b><br>Transparent · 2 MP · 54 s</sub></td>
</tr>
</table>

<details open>
<summary><b>Die besten Bilder mit Prompt</b>, alle lokal mit Qwen-Image 2.1 Turbo erzeugt (Nov–Dez 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/040-yawning-tiger.jpg" alt="Gähnender Tiger" width="100%"></td>
<td width="55%">

**Gähnender Tiger**

```text
Wildlife photo of a tiger yawning widely, soft
overcast light, sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/052-rooftop-garden-at-night.jpg" alt="Dachgarten bei Nacht" width="100%"></td>
<td width="55%">

**Dachgarten bei Nacht**

```text
A rooftop garden at night, warm lantern light,
cinematic photo, rich detail in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/029-coffee-label-the-last-orbit.jpg" alt="Kaffee-Etikett „THE LAST ORBIT“" width="100%"></td>
<td width="55%">

**Kaffee-Etikett „THE LAST ORBIT“**

```text
A coffee bag label with the exact text "THE
LAST ORBIT", playful script, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/122-ferris-wheel-by-the-sea.jpg" alt="Riesenrad am Meer" width="100%"></td>
<td width="55%">

**Riesenrad am Meer**

```text
A ferris wheel by the sea at night, neon
reflections on wet ground, cinematic photo,
rich detail in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/111-lipstick-on-a-mirror.jpg" alt="Lippenstift auf dem Spiegel" width="100%"></td>
<td width="55%">

**Lippenstift auf dem Spiegel**

```text
Premium product photo of a lipstick in a gold
case on a mirror, hard sunlight with sharp
shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/100-sea-otter-in-the-morning-mist.jpg" alt="Seeotter im Morgennebel" width="100%"></td>
<td width="55%">

**Seeotter im Morgennebel**

```text
Wildlife photo of a sea otter sitting on a
mossy branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/101-smartwatch-on-water.jpg" alt="Smartwatch auf Wasser" width="100%"></td>
<td width="55%">

**Smartwatch auf Wasser**

```text
Premium product photo of a smartwatch with a
metal band on rippled water, hard sunlight
with sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/083-man-with-glasses-by-candlelight.jpg" alt="Mann mit Brille im Kerzenlicht" width="100%"></td>
<td width="55%">

**Mann mit Brille im Kerzenlicht**

```text
Close portrait of a man with glasses and grey
stubble, candle light, natural skin texture
with pores, calm expression, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/093-portrait-with-vitiligo.jpg" alt="Porträt mit Vitiligo" width="100%"></td>
<td width="55%">

**Porträt mit Vitiligo**

```text
Close portrait of a young woman with vitiligo,
soft window light, natural skin texture with
pores, direct confident gaze, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/041-keyboard-with-translucent-keys.jpg" alt="Tastatur mit Glastasten" width="100%"></td>
<td width="55%">

**Tastatur mit Glastasten**

```text
Premium product photo of a mechanical keyboard
with translucent keys on a mirror, colored gel
lights, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/027-low-poly-cat.jpg" alt="Katze in Low Poly" width="100%"></td>
<td width="55%">

**Katze in Low Poly**

```text
A cat on a windowsill in the style of low poly
3D.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/003-movie-poster-late-for-love.jpg" alt="Filmplakat „LATE FOR LOVE“" width="100%"></td>
<td width="55%">

**Filmplakat „LATE FOR LOVE“**

```text
A romantic comedy movie poster with the title
"LATE FOR LOVE" in playful serif letters, two
people running toward each other through a
rainy Paris street holding umbrellas, pastel
colors, tagline "Sometimes the train is just
on time."
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/012-rooftop-garden-at-blue-hour.jpg" alt="Dachgarten zur blauen Stunde" width="100%"></td>
<td width="55%">

**Dachgarten zur blauen Stunde**

```text
A rooftop garden at night, blue hour
afterglow, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/020-highland-cow.jpg" alt="Hochlandrind" width="100%"></td>
<td width="55%">

**Hochlandrind**

```text
Wildlife photo of a highland cow looking
straight into the camera, soft overcast light,
sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/031-smartwatch-on-a-mirror.jpg" alt="Smartwatch auf dem Spiegel" width="100%"></td>
<td width="55%">

**Smartwatch auf dem Spiegel**

```text
Premium product photo of a smartwatch with a
metal band on a mirror, hard sunlight with
sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/056-croissants-in-moody-light.jpg" alt="Croissants im dunklen Licht" width="100%"></td>
<td width="55%">

**Croissants im dunklen Licht**

```text
Food photo of croissants on a tray, dark moody
light, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/066-steaming-pho.jpg" alt="Dampfende Pho" width="100%"></td>
<td width="55%">

**Dampfende Pho**

```text
Food photo of a steaming bowl of pho, 45
degree angle with steam, appetizing, sharp
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/067-mountain-lake-as-an-oil-painting.jpg" alt="Bergsee als Ölgemälde" width="100%"></td>
<td width="55%">

**Bergsee als Ölgemälde**

```text
A mountain lake in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/080-red-panda.jpg" alt="Roter Panda" width="100%"></td>
<td width="55%">

**Roter Panda**

```text
Wildlife photo of a red panda sitting on a
mossy branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/102-gas-station-in-a-thunderstorm.jpg" alt="Tankstelle im Gewitter" width="100%"></td>
<td width="55%">

**Tankstelle im Gewitter**

```text
A desert gas station at night, a thunderstorm
with lightning, cinematic photo, rich detail
in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/120-koala-in-the-mist.jpg" alt="Koala im Nebel" width="100%"></td>
<td width="55%">

**Koala im Nebel**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/128-latte-art.jpg" alt="Latte Art" width="100%"></td>
<td width="55%">

**Latte Art**

```text
Close-up of a barista's hands pouring latte
art into a cup, natural light, sharp detail on
every finger, photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/115-futuristic-train-station.jpg" alt="Bahnhof der Zukunft" width="100%"></td>
<td width="55%">

**Bahnhof der Zukunft**

```text
A futuristic train station, symmetrical front
view, hard midday sun, architectural
photography.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/116-poke-bowl-from-above.jpg" alt="Poke Bowl von oben" width="100%"></td>
<td width="55%">

**Poke Bowl von oben**

```text
Food photo of a colorful poke bowl, top-down
flat lay, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🧊 TRELLIS.2</b> · Microsoft · macht aus einem Bild ein 3D-Modell · 9 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/trellis-2.gif" width="100%" alt="TRELLIS.2: Download, Grafikkarte, ein Foto wird ins Studio gezogen, das Modell dreht sich und wird immer schärfer, danach 8 eigene 3D-Modelle mit ihrem Foto"></p>

**TRELLIS.2** (Microsoft) erschien im Dezember 2025. Auf dem Forschungsbericht stehen 11 Menschen. Es macht aus **einem einzigen Foto** ein fertiges 3D-Modell mit Form und Farbe, als `.glb` für Blender, Web und AR. Im Studio geht auch Text zu 3D: Dann malt zuerst ein Bildmodell das Foto.

Es hat **rund 4 Milliarden Parameter**. Das kann man sich vorstellen wie 4 Milliarden kleine Regler, die beim Training so lange gedreht wurden, bis das Modell weiß, wie die Rückseite eines Sessels aussieht, die man auf dem Foto gar nicht sieht.

Offiziell braucht TRELLIS.2 eine Nvidia-Karte mit 24 GB. Hier läuft es auf einer **AMD-Karte mit 16 GB** und braucht gemessen **rund 9 GB VRAM**. Für den Download braucht dein PC **rund 8,5 GB** freien Platz (Modell 5,3 · Bild-Encoder 1,2 · Form-VAE 1,1 · Textur-VAE 0,9).

**Tempo:** Fein typisch rund 3 min je Modell (Median 196 s aus 7 Modellen, 128–681 s), Schnell 92 s. Dazu kommt das Aufräumen in Blender.

**Offizielle Downloads:**
- [TRELLIS.2 auf Hugging Face](https://huggingface.co/microsoft/TRELLIS.2-4B) (MIT-Lizenz)
- [Code auf GitHub](https://github.com/microsoft/TRELLIS.2)

<details open>
<summary><b>Eigene 3D-Modelle</b>, alle lokal mit TRELLIS.2 erzeugt (Nov–Dez 2026)</summary>
<br>

<table>
<tr>
<td width="62%"><img src="docs/demos/3d/croissant.gif" alt="Croissant: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Croissant**

<sub>Bild zu 3D · Fein · 128 s · 599 872 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/ananas.gif" alt="Goldene Ananas: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Goldene Ananas**

<sub>Bild zu 3D · Fein · 167 s · 599 896 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/marmorbueste.gif" alt="Marmorbüste: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Marmorbüste**

<sub>Bild zu 3D · Fein · 189 s · 599 596 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/chesterfield-sessel.gif" alt="Chesterfield-Sessel: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Chesterfield-Sessel**

<sub>Bild zu 3D · Fein · 681 s · 599 007 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/kinderschuh.gif" alt="Kinderschuh: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Kinderschuh**

<sub>Bild zu 3D · Fein · 261 s · 599 721 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/kaffeetasse.gif" alt="Kaffeetasse: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Kaffeetasse**

<sub>Bild zu 3D · Schnell · 92 s · 299 934 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/schreibtisch.gif" alt="Schreibtisch: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Schreibtisch**

<sub>Bild zu 3D · Fein · 271 s · 598 936 Flächen</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/tischchen.gif" alt="Tischchen: links das Foto, rechts das fertige 3D-Modell" width="100%"></td>
<td width="38%">

**Tischchen**

<sub>Bild zu 3D · Fein · 196 s · 598 918 Flächen</sub>

</td>
</tr>
</table>

</details>

</details>

- 🧑‍💻 **Ohne Technik-Hintergrund nutzbar:** Die Oberfläche ist so gebaut, dass alle damit arbeiten können: Deutsch rein, Ergebnis raus.
- 🔒 **Die Daten bleiben im Haus:** Studio und Brücke hören nur auf `127.0.0.1`. Kein Konto, kein Upload, keine Nutzungsdaten.
- 🟥 **Keine Nvidia-Karte nötig:** Alles läuft auf AMD mit ROCm statt CUDA, auch Werkzeuge wie TRELLIS.2, die eigentlich für Nvidia gebaut sind.
- 🖥️ **Zwei Rechner, eine Warteschlange:** Alle Aufträge laufen nacheinander über eine Warteschlange. Theoretisch lässt sich ein Zweitrechner anschließen, so spricht eine Oberfläche mehrere Rechner an.

<p align="center"><img src="docs/demos/video.gif" width="100%" alt="Demo: aus einem Prompt und einem Startbild rechnet der Labor-PC kurze Videos mit Ton – eine Kathedrale als Gewächshaus, eine Skelettuhr, eine schwebende Burg"></p>

<p align="center"><img src="docs/demos/sprache.gif" width="100%" alt="Demo: eine Stimme wird aufgenommen, vom Labor-PC gelernt und gespeichert, spricht dann einen neuen Text; Regler für Gefühl, Alter und Tempo verändern das Gesicht"></p>

<p align="center"><img src="docs/demos/mode.gif" width="100%" alt="Demo: aus dem Foto eines T-Shirts wird ein Schnittmuster, das Seite für Seite auf A4 gedruckt, genäht, verschickt und angezogen wird"></p>

Gebaut habe ich das KI-Studio ab Herbst 2026 in meinem Praxismodul an der Hochschule Schmalkalden, zusammen mit dem KI-Programmierassistenten Claude. Von Anfang an so, dass andere es nachbauen und nutzen können.

> [!IMPORTANT]
> **Proof of Concept, kein fertiges Produkt.** Das Studio läuft auf genau einem Rechner (Fedora, AMD RX 7800 XT, 16 GB) und einem Labor-PC. Du darfst es gern ausprobieren, aber ohne Gewähr und ohne Support. Am entspanntesten geht das mit einem KI-Agenten (Prompt im Schnellstart).

<details>
<summary><b>🚀 Schnellstart</b></summary>

Du brauchst Linux, eine Grafikkarte mit viel Speicher (getestet mit 16 GB von AMD) und Platz für die Modelle. Für alles sind es rund 200 GB, für den Anfang reicht ein Bildmodell. Die ausführliche Anleitung steht in [WIEDERHERSTELLEN.md](WIEDERHERSTELLEN.md), die Modelle mit Quellen und Prüfsummen in [MODELLE.md](MODELLE.md) und `umgebungen/`.

1. Repo nach `~/ki-studio` klonen, Python 3, Node.js mit pnpm, Blender und ffmpeg installieren.
2. ComfyUI mit den PyTorch-Paketen für deine Karte einrichten (ROCm für AMD, CUDA für Nvidia).
3. Ein Bildmodell holen, zum Beispiel FLUX.2 Klein 4B mit Text-Encoder und VAE.
4. Oberfläche bauen (`studio/`: `pnpm install && pnpm build`) und mit `ki-studio-start.sh` starten. Das Studio öffnet sich unter http://127.0.0.1:3000.

**Du bist ein entspannter Typ oder ein entspanntes Girl?** Dann gib einfach diesen Prompt an deinen KI-Agenten (z. B. Claude Code oder Codex). Er prüft erst, was schon da ist, und fragt dich vor jeder Änderung.

```text
Hilf mir, das KI-Studio (github.com/Hendrik4K/ki-studio) auf diesem Linux-PC einzurichten.
Lies zuerst WIEDERHERSTELLEN.md und MODELLE.md aus dem Repo. Prüfe zuerst nur und frag mich vor jeder Änderung:
1. Welche Grafikkarte, wie viel Grafik- und Arbeitsspeicher, welches Linux? Sag mir ehrlich, ob das reicht
   (getestet wurde eine AMD RX 7800 XT mit 16 GB).
2. Sind Python 3, Node.js mit pnpm, git, ffmpeg und Blender da? Fehlt etwas, nenn mir die Befehle,
   sudo führe ich selbst aus.
3. Klone das Repo nach ~/ki-studio und richte ComfyUI wie in WIEDERHERSTELLEN.md ein, mit den PyTorch-Paketen
   für meine Grafikkarte (ROCm für AMD, CUDA für Nvidia).
4. Schlag mir einen kleinen Anfang vor: ein Bildmodell (z. B. FLUX.2 Klein 4B) mit Text-Encoder und VAE.
   Nenne Größe und offizielle Quelle jeder Datei aus umgebungen/modelle-quellen.tsv, lade erst nach
   meinem OK und prüfe danach die SHA-256-Summe.
5. Baue die Oberfläche (studio/.env.local wie in WIEDERHERSTELLEN.md anlegen, pnpm install, pnpm build).
6. Starte alles mit ki-studio-start.sh und sag mir, wie ich das Studio im Browser öffne.
Fasse keine anderen Ordner an und lade nichts aus inoffiziellen Quellen.
```

</details>

<details>
<summary><b>🖼️ Bild</b>: Text rein, Bild raus, dann Schritt für Schritt weiter</summary>

- **Bild erzeugen** mit FLUX 3 Klein, FLUX.2 Klein, Krea 2, Z-Image und SDXL, mit freiem Seitenverhältnis und festem Seed. Gleicher Seed, gleiches Bild.
- **Weiter bearbeiten:** Hintergrund tauschen, Kleidung ändern, Stil wechseln. Es ändert sich nur das, worum man bittet, die Person bleibt gleich (siehe Demo ganz oben).
- **Werkzeuge:** Hintergrund entfernen, Bild bearbeiten, Person tauschen, Charakter- und Fashion-Sheet, Hochskalieren (SeedVR2).
- **Deutsch rein, Englisch raus:** Der Prompt darf deutsch sein, ein lokales Sprachmodell übersetzt ihn vor dem Rechnen.
- **Neue Modelle einfach reinlegen:** Eine `.safetensors`-Datei in den Modellordner, die Brücke erkennt die Modellfamilie, macht ein Probebild und schaltet das Modell frei.

<details>
<summary><b>15 Bildergebnisse ansehen</b>, alle lokal erzeugt</summary>

<table>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-bar.jpg" alt="Ramen-Bar in Tokio" width="100%"><br><sub><b>Ramen-Bar in Tokio</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/eichhoernchen-labor.jpg" alt="Eichhörnchen im Labor" width="100%"><br><sub><b>Eichhörnchen im Labor</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/synthwave.jpg" alt="Synthwave-Roadtrip" width="100%"><br><sub><b>Synthwave-Roadtrip</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/pfirsich.jpg" alt="Pfirsich im Wasser" width="100%"><br><sub><b>Pfirsich im Wasser</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cafe-lumiere.jpg" alt="Art-déco-Plakat" width="100%"><br><sub><b>Art-déco-Plakat</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/sternwarte.jpg" alt="Sternwarte unter der Milchstraße" width="100%"><br><sub><b>Sternwarte unter der Milchstraße</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/fahrrad-werkstatt.jpg" alt="Isometrische Fahrradwerkstatt" width="100%"><br><sub><b>Isometrische Fahrradwerkstatt</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/doppelbelichtung.jpg" alt="Doppelbelichtung" width="100%"><br><sub><b>Doppelbelichtung</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/goldfisch.jpg" alt="Goldfisch über der Altstadt" width="100%"><br><sub><b>Goldfisch über der Altstadt</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/holo-makeup.jpg" alt="Holo-Make-up-Porträt" width="100%"><br><sub><b>Holo-Make-up-Porträt</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/tautropfen.jpg" alt="Tautropfen im Spinnennetz" width="100%"><br><sub><b>Tautropfen im Spinnennetz</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-diorama.jpg" alt="Cyberpunk-Ramen-Diorama" width="100%"><br><sub><b>Cyberpunk-Ramen-Diorama</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/parfuem.jpg" alt="Parfümflakon" width="100%"><br><sub><b>Parfümflakon</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/katze-tusche.jpg" alt="Katze in Tusche" width="100%"><br><sub><b>Katze in Tusche</b> · SDXL</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cappuccino.jpg" alt="Cappuccino" width="100%"><br><sub><b>Cappuccino</b> · Bild bearbeiten</sub></td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🧊 3D</b>: vom Foto zum Modell, aufgeräumt mit Blender</summary>

Aus einem Foto (oder einem Bild, das die KI aus Text malt) baut TRELLIS.2 das Modell. Blender sortiert danach das Netz: Aus rund 600 000 Flächen und tausenden UV-Schnipseln werden 20 000 Flächen mit wenigen, sauberen Teilen, und die Textur wird neu gebacken.

- **Bild zu 3D** mit TRELLIS.2, als `.glb` für Blender, Web und AR.
- **UV aufräumen und 360°-Drehung** rechnet Blender im Hintergrund, ohne dass man es öffnen muss.
- **Bewegung aus Video** mit SAM 3D Body: Aus einem Clip mit einer Person wird eine Körperbewegung.

Alle 8 eigenen 3D-Modelle mit Foto, Qualität und Rechenzeit stehen oben bei den Modellen unter [**🧊 TRELLIS.2**](#-die-lokalen-ki-modelle) → „Eigene 3D-Modelle“.

</details>

<details>
<summary><b>🎬 Video</b>: Wan 2.2, aus Text, aus einem Bild oder zwischen zwei Bildern</summary>

<p align="center"><img src="docs/bilder/videos.gif" width="820" alt="Drei Videos aus dem KI-Studio: Nebel über Bergen, eine Tulpe erblüht, Küstenfahrt im Anime-Stil"></p>

- **Text oder Bild zu Video** mit Wan 2.2 TI2V 5B, bis 720p und 5 Sekunden.
- **Start- und Endframe:** Wan 2.2 Fun Inpaint rechnet die Bewegung zwischen zwei Bildern, mehrere Bilder ergeben eine Kette. Oben in der Mitte wird aus einer Knospe eine Blüte.
- Auf der 16-GB-Karte wird das Video in Stücken entpackt, damit der Grafikspeicher reicht.

</details>

<details>
<summary><b>👗 Fashion-Werkstatt</b>: vom Foto zum Schnittmuster, zur 3D-Anprobe und zur Schneider-Mappe</summary>

<p align="center"><img src="docs/bilder/werkstatt.gif" width="820" alt="Fashion-Sheet, Zuschnittplan, 3D-Anprobe und Schneider-Mappe eines Hoodies mit Cargo-Hose"></p>

Aus einem Foto von einem Outfit macht die Werkstatt in einem Ablauf:

1. ein **Fashion-Sheet** mit Vorder- und Rückansicht,
2. einen **Stoff-Steckbrief** (Material, Gewicht, Pflege, geschätzt von einem Sprachmodell),
3. echte **Schnittteile mit Nähten** (ChatGarment und GarmentCode), auf A4-Bögen zum Ausdrucken,
4. eine **Stoffsimulation** auf einem Standardkörper und daraus eine **3D-Anprobe** mit Drehung (Warp und Blender),
5. eine **Schneider-Mappe** als PDF mit Zuschnittplan, Prüfbericht und allen Dateien im ZIP.

Ehrlich gesagt: Alle Maße sind aus einem Foto geschätzt, die Simulation nutzt Standardkörper und Standardstoffwerte. Das ist ein Werkzeug zum Entwerfen und Zeigen, keine Profi-Schnittsoftware.

</details>

<details>
<summary><b>🎙️ Vocals, 🎵 Musik und 💻 Code</b></summary>

<p align="center"><img src="docs/bilder/vocals-musik.jpg" width="820" alt="Vocals und Musik im KI-Studio"></p>

- **Vocals:** Text zu Sprache mit Qwen3-TTS und Chatterbox. Eine Stimme lässt sich mit Worten beschreiben („eine warme, ruhige Frauenstimme um die 40“) oder aus einer Aufnahme klonen. Dazu Audio zu Text mit Qwen3-ASR und Whisper.
- **Musik:** Songs mit Gesang aus ACE-Step 1.5, ein Songtexter mit einem lokalen Sprachmodell und eine eigene Stimme für Songs (Applio).
- **Code:** Websites, kleine Spiele und Skripte mit lokalen Code-Modellen über Ollama (z. B. Qwen3-Coder, Devstral, Gemma 4), mit Vorschau direkt im Studio.

</details>

<details>
<summary><b>📷 Mehr Bilder</b>: vom Desktop ins Studio</summary>

<p align="center"><img src="docs/bilder/ladefenster.png" width="440" alt="Ladefenster von ComfyUI mit Fortschrittsbalken"></p>

- **ComfyUI im Infobereich:** Beim Start ein Ladefenster mit Fortschrittsbalken, danach ein Symbol in der Taskleiste. Gibt es ein neues stabiles ComfyUI, läuft das Update mit einem Klick.
- **Schlafen statt heizen:** Ist das Studio zu und rechnet nichts, beendet sich ComfyUI nach einer Weile und gibt Grafik- und Arbeitsspeicher frei. Im Menü steht der Countdown („ComfyUI beenden in 12:34“).
- **Tachos für Grafikkarte und Prozessor:** Last, Temperatur und Speicher live neben dem Generate-Knopf.
- **Abbrechen heißt abbrechen:** Ein Klick stoppt den Auftrag wirklich, auch mitten in Blender oder in der Stoffsimulation.

</details>

<details>
<summary><b>⚡ Technik und Sicherheit</b></summary>

```mermaid
flowchart LR
    B[Browser] -->|127.0.0.1:3000| S[Studio<br/>Next.js]
    S -->|127.0.0.1:8189| P[Brücke<br/>Python]
    P -->|:8188| C[ComfyUI<br/>Bild · Video · 3D]
    P -->|:11434| O[Ollama<br/>Sprache · Code]
    P --> X[Blender · ChatGarment<br/>Warp · ACE-Step · Whisper]
    P -.->|Warteschlange| L[Labor-PC<br/>große Modelle]
```

| Bereich | Was er kann | Wichtigste Dateien |
|---|---|---|
| Bild | Text zu Bild, Bearbeiten, Hintergrund entfernen/tauschen, Hochskalieren | `comfy-bruecke.py`, `studio/` |
| Video | Wan 2.2 5B: Text/Bild zu Video, Start- und Endframe-Ketten | `comfy-bruecke.py` |
| 3D | Bild zu 3D (TRELLIS.2) mit automatischer UV und 360°-Drehung, Blender-Anbindung | `blender/`, `comfy-bruecke.py` |
| Fashion-Werkstatt | Foto → Stoff-Steckbrief (Gemma 4), Schnittmuster (ChatGarment + GarmentCode), Stoffsimulation, Schneider-Mappe | `chatgarment/`, `kleidung3d/` |
| Vocals | Text zu Sprache, Stimmen klonen, Audio zu Text | `vocals/` |
| Musik | Songs mit Gesang (ACE-Step), eigene Stimme (RVC) | `musik/` |
| Code | lokale Code-Modelle über Ollama | `comfy-bruecke.py`, `code-werkstatt.py` |
| Labor-PC | zweiter Rechner für große Modelle, über dieselbe Warteschlange | `labor-*.sh`, `labor-zentrale.py`, `kiste/` |

- **Studio** (`studio/`): Next.js, React, Tailwind und shadcn, aufgebaut auf der Studio-Vorlage von Higgsfield und komplett umgebaut für lokale Modelle.
- **Brücke** (`comfy-bruecke.py`): ein Python-Server nur auf `127.0.0.1`. Er übersetzt Aufträge in ComfyUI-Workflows, führt die Warteschlange, startet Blender, die Stoffsimulation und die Sprachmodelle und legt die Ergebnisse in benannte Ordner.
- **Ein Auftrag nach dem anderen:** Die Brücke gibt den Grafikspeicher zwischen den Modellen frei, damit Bild, Video, 3D, Sprache und Musik auf einer 16-GB-Karte nebeneinander funktionieren.
- **Nur lokal:** Studio und Brücke lauschen nur auf `127.0.0.1` und weisen fremde Host-Namen ab. Ins Netz gehen nur die Update-Prüfung von ComfyUI (GitHub) und Bibliotheken, die erzeugte Webseiten selbst laden.
- **Bewusstes Risiko:** Der Blender-Chat lässt ein lokales Sprachmodell Python-Code schreiben, den Blender ausführt. Das ist gewollt, heißt aber: Das Modell kann alles, was dein Benutzer darf.

Mehr dazu: [ARCHITEKTUR.md](ARCHITEKTUR.md) (wo was im Code liegt), [MODELLE.md](MODELLE.md), [IDEEN.md](IDEEN.md), `forschung/` (Testberichte) und `umgebungen/` (exakte Paketstände).

</details>

<details>
<summary><b>🐞 Die Sache mit den Falschfarben</b>: ein ROCm-Fehler, gefunden und behoben</summary>

Beim großen Modelltest im November lieferte Z-Image mit 2 Megapixeln plötzlich blass-bunten Pixelmüll, ganz ohne Fehlermeldung. Gleicher Seed, gleiche Einstellungen: mal heil, mal kaputt, und je länger ComfyUI lief, desto öfter (zuletzt **5 von 5** kaputt).

Die Spur führte zu ComfyUIs „dynamic VRAM“ auf ROCm: Passt ein großes Modell mit seinen Zwischenergebnissen nicht mehr ganz in die 16-GB-Karte, lagert ComfyUI mitten im Bild aus, und genau dabei entstand der Müll. Mit `--disable-dynamic-vram` waren es danach **10 von 10** heile Bilder, und gleicher Seed ergab wieder jedes Mal exakt dasselbe Bild. Der Preis: etwa ein Drittel langsamer. Die Begründung steht als Kommentar in [`comfyui-start.sh`](comfyui-start.sh), zusammen mit den anderen Stabilitätsschaltern für die AMD-Karte.

</details>

<details>
<summary><b>📜 Urheber und Marken</b></summary>

Konzipiert, gestaltet, getestet und verantwortet von **Hendrik Göpel ([Hendrik4K](https://github.com/Hendrik4K))**, programmiert im Tandem mit dem KI-Programmierassistenten **Claude** (Anthropic). Details und alle Fremdbestandteile mit ihren Lizenzen stehen in [URHEBER.md](URHEBER.md).

**Lizenz:** freie Software unter der [AGPL-3.0](LICENSE). Ausgenommen sind die Fremdbestandteile, darunter die übernommenen Teile der Higgsfield-Vorlage unter `studio/` (siehe [URHEBER.md](URHEBER.md)).

Die Oberfläche baut auf der Studio-Vorlage von Higgsfield auf. Higgsfield, ComfyUI, FLUX, Wan, Ollama, Blender, AMD, Radeon, Nvidia, Claude/Anthropic und alle weiteren Namen sind Marken ihrer Inhaber. Das KI-Studio ist ein persönliches Projekt und mit keinem dieser Unternehmen verbunden. Alle Beispielbilder, Videos und 3D-Modelle in dieser README sind mit dem KI-Studio auf meinem Rechner entstanden.

</details>
