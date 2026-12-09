# <img src="docs/bilder/logo.png" height="34" alt=""> KI-Studio <a href="README.en.md"><img align="right" src="docs/bilder/flagge-gb.svg" height="22" alt="English" title="English"></a><a href="README.md"><img align="right" src="docs/bilder/flagge-de.svg" height="22" alt="Deutsch" title="Deutsch"></a><img align="right" src="docs/bilder/sprache.svg" height="22" alt="Language" title="Choose language">

**Electricity and one click on Install, that's all it takes: with KI-Studio, anyone gets local image and video models. The studio takes care of the interface, so even complex systems are easy to use.**

KI-Studio is an interface for ComfyUI. It starts from an icon on the desktop, then runs on its own and keeps ComfyUI up to date automatically.

I built it during my studies so that others can use it. This lets people at educational and research institutions use the strongest open AI models without paying a single cent more than the electricity costs in the end. Teachers didn't have to take any extra time to set it up. And you can learn how to create things with AI without needing a subscription. Images in particular work really well, and you can automate it, too.

<p align="center"><img src="https://img.shields.io/badge/Status-Proof%20of%20Concept-d1fe17" alt="Proof of Concept"> <img src="https://img.shields.io/badge/Linux-Fedora%2044-294172" alt="Fedora 44"> <img src="https://img.shields.io/badge/GPU-AMD%20%C2%B7%20ROCm%20%C2%B7%20no%20Nvidia-ED1C24" alt="AMD ROCm, no Nvidia"> <img src="https://img.shields.io/badge/Cloud-none-555" alt="No cloud"> <img src="https://img.shields.io/badge/Models-open%20%26%20local-4f8cff" alt="Open models"></p>

<p align="center"><img src="docs/bilder/studio-start.gif" width="100%" alt="From an empty desktop into KI-Studio: double-click, ComfyUI loads, a prompt becomes an image"></p>

### 🧠 The local AI models

<details>
<summary><b>⚡ FLUX 3 Klein</b> · Black Forest Labs · generates and edits · 8 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/flux-3-klein.gif" width="100%" alt="FLUX 3 Klein: download, graphics card, prompt, a real image in 94 seconds, edited onto the moon, red panda, paper figure, bowling pin, fashion and character sheet, then 124 own results on the image wall"></p>

**FLUX 3 Klein** (Black Forest Labs) came out in October 2026. Black Forest Labs has not said how many people worked on it, and there is no technical report yet. It is built mainly for **editing**: you write an instruction like “put the subject on the moon”, and the model changes exactly that. It also paints images from text, up to 4 MP, and can combine up to 10 references into one image. In the studio it also makes fashion and character sheets.

It has **5.6 billion parameters**. Think of them as 5.6 billion tiny dials that were turned during training until the model knew what a fox, a knitted scarf or moon dust look like. Fewer dials than the big models, which is why it fits on smaller graphics cards.

To create the same images on your own graphics card you need **8 GB of VRAM**. Your PC needs **11.0 GB** of free space for the download (model 5.8 · text encoder 4.9 · VAE 0.3).

**Speed:** 29 s per image on average (1 MP, 121 images in a long run), 4 MP in 94 s.

**Official downloads:**
- [FLUX 3 Klein on Hugging Face](https://huggingface.co/black-forest-labs/flux-3-image-klein) (FLUX Kommunity License, accept before downloading)
- [The files for ComfyUI](https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy) and the [matching workflow](https://comfy.org/flux-3-image-klein)

<details open>
<summary><b>The best images with their prompts</b>, all generated locally with FLUX 3 Klein (Nov–Dec 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/439-chrome-infinity-sculpture.jpg" alt="Chrome infinity sculpture" width="100%"></td>
<td width="55%">

**Chrome infinity sculpture**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/128-marble-bust-in-the-studio.jpg" alt="Marble bust in the studio" width="100%"></td>
<td width="55%">

**Marble bust in the studio**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/087-double-exposure-with-a-forest.jpg" alt="Double exposure with a forest" width="100%"></td>
<td width="55%">

**Double exposure with a forest**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/086-dew-drops-on-a-spider-web.jpg" alt="Dew drops on a spider web" width="100%"></td>
<td width="55%">

**Dew drops on a spider web**

```text
Extreme macro of dew drops on a spider web at
sunrise, each drop reflecting the meadow,
bokeh, nature photography
```

<sub>1:1 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/082-floating-island-with-a-lighthouse.jpg" alt="Floating island with a lighthouse" width="100%"></td>
<td width="55%">

**Floating island with a lighthouse**

```text
Low poly floating island with a lighthouse and
a waterfall, pastel colors, soft global
illumination, game art 3D render
```

<sub>1:1 · 2 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/467-neon-sign-maple-street.jpg" alt="Neon sign “MAPLE STREET”" width="100%"></td>
<td width="55%">

**Neon sign “MAPLE STREET”**

```text
A neon sign on a brick wall with the exact
text "MAPLE STREET", glowing tubes, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/468-highland-cow.jpg" alt="Highland cow" width="100%"></td>
<td width="55%">

**Highland cow**

```text
Wildlife photo of a highland cow looking
straight into the camera, soft overcast light,
sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/472-desert-gas-station-with-fireworks.jpg" alt="Desert gas station with fireworks" width="100%"></td>
<td width="55%">

**Desert gas station with fireworks**

```text
A desert gas station at night, fireworks
above, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/473-laughing-man-with-glasses.jpg" alt="Laughing man with glasses" width="100%"></td>
<td width="55%">

**Laughing man with glasses**

```text
Close portrait of a man with glasses and grey
stubble, soft window light, natural skin
texture with pores, laughing, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/476-steaming-pho.jpg" alt="Steaming pho" width="100%"></td>
<td width="55%">

**Steaming pho**

```text
Food photo of a steaming bowl of pho, bright
airy daylight, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/483-coffee-label-the-last-orbit.jpg" alt="Coffee label “THE LAST ORBIT”" width="100%"></td>
<td width="55%">

**Coffee label “THE LAST ORBIT”**

```text
A coffee bag label with the exact text "THE
LAST ORBIT", playful script, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/500-caravan-of-mechanical-camels.jpg" alt="Caravan of mechanical camels" width="100%"></td>
<td width="55%">

**Caravan of mechanical camels**

```text
A desert caravan of mechanical camels,
editorial fashion photography, blue hour,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/565-burger-from-above.jpg" alt="Burger from above" width="100%"></td>
<td width="55%">

**Burger from above**

```text
Food photo of a burger with melting cheese,
top-down flat lay, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/567-mouse-in-a-walnut-boat.jpg" alt="Mouse in a walnut boat" width="100%"></td>
<td width="55%">

**Mouse in a walnut boat**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/584-lighthouse-in-a-bottle.jpg" alt="Lighthouse in a bottle" width="100%"></td>
<td width="55%">

**Lighthouse in a bottle**

```text
A tiny lighthouse inside a glass bottle on a
beach, low-poly game art, golden hour, highly
detailed, beautiful composition.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/572-hummingbird-made-of-fire.jpg" alt="Hummingbird made of fire" width="100%"></td>
<td width="55%">

**Hummingbird made of fire**

```text
A hummingbird made of fire and embers, low-
poly game art, dramatic stormy light, highly
detailed, beautiful composition.
```

<sub>9:16 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/616-smartwatch-on-water.jpg" alt="Smartwatch on water" width="100%"></td>
<td width="55%">

**Smartwatch on water**

```text
Premium product photo of a smartwatch with a
metal band on rippled water, hard sunlight
with sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/615-whale-above-the-city.jpg" alt="Whale above the city" width="100%"></td>
<td width="55%">

**Whale above the city**

```text
A giant whale swimming through clouds above a
city, isometric 3D render, golden hour, highly
detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/680-sea-turtle-on-the-reef.jpg" alt="Sea turtle on the reef" width="100%"></td>
<td width="55%">

**Sea turtle on the reef**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/685-boat-at-the-floating-market.jpg" alt="Boat at the floating market" width="100%"></td>
<td width="55%">

**Boat at the floating market**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/659-paper-boat-in-venice.jpg" alt="Paper boat in Venice" width="100%"></td>
<td width="55%">

**Paper boat in Venice**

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
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/635-glowing-beach.jpg" alt="Glowing beach" width="100%"></td>
<td width="55%">

**Glowing beach**

```text
A bioluminescent beach with waves glowing
blue, isometric 3D render, foggy morning,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/548-mountain-lake-as-an-oil-painting.jpg" alt="Mountain lake as an oil painting" width="100%"></td>
<td width="55%">

**Mountain lake as an oil painting**

```text
A mountain lake in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/flux-3-klein/444-exploding-sneaker.jpg" alt="Exploding sneaker" width="100%"></td>
<td width="55%">

**Exploding sneaker**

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
<summary><b>📸 Krea 2 Turbo</b> · Krea · photos that look real · 13 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/krea2-turbo.gif" width="100%" alt="Krea 2 Turbo: download, graphics card, prompt, a surfer in 118 seconds, 14 topics from food to sport, then 177 own results on the image wall"></p>

**Krea 2 Turbo** (Krea) came out in June 2026. The technical report lists 17 people from Krea's research team. The model was trained from scratch. Krea has not published how long the training took. It creates images up to 2 MP and is especially strong at photorealism (skin, light, food) and style references.

It has **12 billion parameters**. Think of them as 12 billion tiny dials that were turned during training until the model knew what skin, light or a burger look like. More dials means more knowledge, but also more memory.

To create the same images on your own graphics card you need **13 GB of VRAM**. Your PC needs **18.6 GB** of free space for the download (model 13.1 · text encoder 5.2 · VAE 0.3, in the FP8 version for ComfyUI).

**Extra in the KI-Studio: “image as template”.** You drag in an image, write what it should become, and a slider sets how much gets repainted. The layout stays, while light, season or style change. This is a feature of the studio, not of the model itself (tested on 4 Dec 2026: café in the snow, slider 0.6, 64 s).

**Speed:** typically 55 s per image (1 MP, median of 172 images), 2 MP in 95–146 s.

**Official downloads:**
- [Krea 2 Turbo on Hugging Face](https://huggingface.co/krea/Krea-2-Turbo) (Krea 2 Community License, accept before downloading)
- [Code on GitHub](https://github.com/krea-ai/krea-2)
- [The three files for ComfyUI](https://docs.comfy.org/tutorials/image/krea/krea-2) that the studio uses too

<details open>
<summary><b>The best images with their prompts</b>, all generated locally with Krea 2 Turbo (Nov–Dec 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/038-greenhouse-on-mars.jpg" alt="Greenhouse on Mars" width="100%"></td>
<td width="55%">

**Greenhouse on Mars**

```text
A greenhouse dome on Mars, lush tropical
plants inside, red desert outside, an
astronaut gardener, cinematic sci-fi
```

<sub>16:9 · 2 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/037-goldfish-above-the-old-town.jpg" alt="Goldfish above the old town" width="100%"></td>
<td width="55%">

**Goldfish above the old town**

```text
Surreal photograph of a giant goldfish
floating gracefully above a quiet European old
town at dawn, mist, Magritte inspired, dreamy
```

<sub>16:9 · 2 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/029-miniature-ramen-shop.jpg" alt="Miniature ramen shop" width="100%"></td>
<td width="55%">

**Miniature ramen shop**

```text
Isometric miniature diorama of a tiny
cyberpunk ramen shop on a floating cube of
street, glowing neon signs, steam, rain
puddles, little customers, tilt-shift, highly
detailed 3D render
```

<sub>1:1 · 1 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/069-underwater-hotel-suite.jpg" alt="Underwater hotel suite" width="100%"></td>
<td width="55%">

**Underwater hotel suite**

```text
Luxury underwater hotel suite, a huge curved
window with a humpback whale gliding past,
rays of sunlight through the water, white
linen bed, calm turquoise light, architectural
interior photography
```

<sub>16:9 · 2 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/284-glowing-jellyfish.jpg" alt="Glowing jellyfish" width="100%"></td>
<td width="55%">

**Glowing jellyfish**

```text
Bioluminescent jellyfish drifting in the deep
sea, translucent bells glowing electric blue
and pink with trailing tentacles, tiny
plankton sparkling in the dark water,
ethereal, ultra detailed.
```

<sub>3:4 · 1 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/296-holographic-bodysuit.jpg" alt="Holographic bodysuit" width="100%"></td>
<td width="55%">

**Holographic bodysuit**

```text
Editorial fashion portrait of a person in a
sculptural holographic iridescent opalescent
bodysuit with pearlescent liquid chrome
accessories, alien-core aesthetic, pale
lavender studio background, soft top light.
```

<sub>3:4 · 1 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/309-stag-in-a-hoodie.jpg" alt="Stag in a hoodie" width="100%"></td>
<td width="55%">

**Stag in a hoodie**

```text
A majestic stag with huge antlers wearing a
tiny oversized hoodie and a gold chain in a
misty forest at dawn, surreal but
photorealistic, shallow depth of field.
```

<sub>3:4 · 1 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/313-glass-mushrooms-in-a-magic-forest.jpg" alt="Glass mushrooms in a magic forest" width="100%"></td>
<td width="55%">

**Glass mushrooms in a magic forest**

```text
A magical forest at night with giant
translucent glass mushrooms glowing from
inside in blue and violet, fireflies, a small
fox, fantasy photography, extreme detail.
```

<sub>3:4 · 1 MP · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/347-snail-with-a-house.jpg" alt="Snail with a house" width="100%"></td>
<td width="55%">

**Snail with a house**

```text
A giant snail with a house on its back in a
mushroom forest, oil painting with thick
brushstrokes, moonlight, highly detailed,
beautiful composition.
```

<sub>4:3 · 1 MP · 127 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/364-cat-astronaut.jpg" alt="Cat astronaut" width="100%"></td>
<td width="55%">

**Cat astronaut**

```text
A cat astronaut floating near a window,
cinematic photo, shot on 35mm film, blue hour,
highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP · 55 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/405-overgrown-space-station.jpg" alt="Overgrown space station" width="100%"></td>
<td width="55%">

**Overgrown space station**

```text
An abandoned space station overgrown with
plants, claymation stop-motion still, foggy
morning, highly detailed, beautiful
composition.
```

<sub>1:1 · 1 MP · 55 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/416-mouse-in-a-walnut-boat.jpg" alt="Mouse in a walnut boat" width="100%"></td>
<td width="55%">

**Mouse in a walnut boat**

```text
A tiny mouse sailing a walnut shell boat
across a puddle, oil painting with thick
brushstrokes, warm candle light, highly
detailed, beautiful composition.
```

<sub>4:3 · 1 MP · 56 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/464-caravan-of-mechanical-camels.jpg" alt="Caravan of mechanical camels" width="100%"></td>
<td width="55%">

**Caravan of mechanical camels**

```text
A desert caravan of mechanical camels, surreal
minimalism, foggy morning, highly detailed,
beautiful composition.
```

<sub>16:9 · 1 MP · 50 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/470-paper-boat-in-venice.jpg" alt="Paper boat in Venice" width="100%"></td>
<td width="55%">

**Paper boat in Venice**

```text
A paper boat floating on a flooded Venice
street, double exposure art, warm candle
light, highly detailed, beautiful composition.
```

<sub>16:9 · 1 MP · 50 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/508-koi-on-a-neon-street.jpg" alt="Koi on a neon street" width="100%"></td>
<td width="55%">

**Koi on a neon street**

```text
A koi fish swimming through a neon city
street, oil painting with thick brushstrokes,
bright midday sun, highly detailed, beautiful
composition.
```

<sub>16:9 · 1 MP · 65 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/512-meditating-samurai-robot.jpg" alt="Meditating samurai robot" width="100%"></td>
<td width="55%">

**Meditating samurai robot**

```text
A samurai robot meditating in a bamboo forest,
surreal minimalism, aurora glow, highly
detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 60 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/524-koala-in-the-mist.jpg" alt="Koala in the mist" width="100%"></td>
<td width="55%">

**Koala in the mist**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP · 50 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/532-low-poly-skyline.jpg" alt="Low-poly skyline" width="100%"></td>
<td width="55%">

**Low-poly skyline**

```text
A city skyline at sunset in the style of low
poly 3D.
```

<sub>16:9 · 1 MP · 55 s · VRAM ≈ 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/557-burger-on-the-grill.jpg" alt="Burger on the grill" width="100%"></td>
<td width="55%">

**Burger on the grill**

```text
A juicy cheeseburger on a flaming charcoal
grill at night, melted cheese dripping, flames
and sparks rising, smoke, warm orange
firelight, close-up food photography, shallow
depth of field, photorealistic, highly
detailed.
```

<sub>3:4 · 2 MP · 96 s · VRAM 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/544-alpine-lake-at-sunrise.jpg" alt="Alpine lake at sunrise" width="100%"></td>
<td width="55%">

**Alpine lake at sunrise**

```text
A mirror-calm alpine lake at sunrise, morning
mist drifting over the water, the first golden
light touching the snowy peaks, perfect
reflection, pine trees on the shore, landscape
photography, highly detailed.
```

<sub>3:4 · 2 MP · 120 s · VRAM 11.6 GB</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/krea-2-turbo/543-dancer-in-a-factory-hall.jpg" alt="Dancer in a factory hall" width="100%"></td>
<td width="55%">

**Dancer in a factory hall**

```text
A young dancer in mid-leap inside an abandoned
factory hall, dusty sunbeams falling through
broken high windows, dust particles glowing in
the light, flowing clothes, cinematic photo,
highly detailed.
```

<sub>3:4 · 2 MP · 104 s · VRAM 12.2 GB</sub>

</td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🔤 Z-Image Turbo</b> · Tongyi-MAI (Alibaba) · photos and text in images · 13 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/z-image-turbo.gif" width="100%" alt="Z-Image Turbo: download, graphics card, prompt, a café with the sign “KLEINE PAUSE” in 55 seconds, 14 topics from animals to sport, then 93 own results on the image wall"></p>

**Z-Image Turbo** (Tongyi-MAI, a research team at Alibaba) came out in November 2025. The technical report lists 23 people from the Z-Image team. According to the report, the whole training took about 314,000 GPU hours, roughly 630,000 dollars. The Turbo version is tuned for speed: it is done in 8 steps instead of 28 to 50. It is especially strong at photorealism and at **text in images**.

It has **6 billion parameters**. Think of them as 6 billion tiny dials that were turned during training until the model knew what letters on a wooden sign or light on wet cobblestones look like.

To create the same images on your own graphics card you need **13 GB of VRAM** (measured over 33 images; officially a 16 GB card is enough). Your PC needs **20.6 GB** of free space for the download (model 12.3 · text encoder 8.0 · VAE 0.3).

**Extra in the KI-Studio: “image as template”.** You drag in an image, write what it should become, and a slider sets how much gets repainted. The layout stays, while light, season or style change. This is a feature of the studio, not of the model itself (tested on 4 Dec 2026: café in the snow, slider 0.6, 28 s).

**Speed:** typically 30 s per image (1 MP, median of 31 images), 2 MP in 55 s.

**Official downloads:**
- [Z-Image Turbo on Hugging Face](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) (Apache 2.0 license, free to use, also commercially)
- [Code on GitHub](https://github.com/Tongyi-MAI/Z-Image)
- [Technical report](https://arxiv.org/abs/2511.22699)

<details open>
<summary><b>The best images with their prompts</b>, all generated locally with Z-Image Turbo (Nov–Dec 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/075-boxer-in-the-gym.jpg" alt="Boxer in the gym" width="100%"></td>
<td width="55%">

**Boxer in the gym**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/071-soap-bubble-macro.jpg" alt="Soap bubble macro" width="100%"></td>
<td width="55%">

**Soap bubble macro**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/103-desert-gas-station-with-fireworks.jpg" alt="Desert gas station with fireworks" width="100%"></td>
<td width="55%">

**Desert gas station with fireworks**

```text
A desert gas station at night, fireworks
above, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP · 32 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/092-sneakers-made-of-moss-and-flowers.jpg" alt="Sneakers made of moss and flowers" width="100%"></td>
<td width="55%">

**Sneakers made of moss and flowers**

```text
A pair of sneakers made of moss and flowers,
children's book watercolor illustration, blue
hour, highly detailed, beautiful composition.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/153-street-food-in-bangkok.jpg" alt="Street food in Bangkok" width="100%"></td>
<td width="55%">

**Street food in Bangkok**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/154-tortoise-carrying-a-garden.jpg" alt="Tortoise carrying a garden" width="100%"></td>
<td width="55%">

**Tortoise carrying a garden**

```text
A giant tortoise carrying a tiny garden on its
shell, surreal minimalism, golden hour, highly
detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 48 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/184-whale-above-the-city.jpg" alt="Whale above the city" width="100%"></td>
<td width="55%">

**Whale above the city**

```text
A giant whale swimming through clouds above a
city, vaporwave retro poster, blue hour,
highly detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 48 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/243-stained-glass-jellyfish.jpg" alt="Stained-glass jellyfish" width="100%"></td>
<td width="55%">

**Stained-glass jellyfish**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/240-koala-in-the-mist.jpg" alt="Koala in the mist" width="100%"></td>
<td width="55%">

**Koala in the mist**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP · 30 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/141-cat-as-an-oil-painting.jpg" alt="Cat as an oil painting" width="100%"></td>
<td width="55%">

**Cat as an oil painting**

```text
A cat on a windowsill in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP · 42 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/097-market-on-boats.jpg" alt="Market on boats" width="100%"></td>
<td width="55%">

**Market on boats**

```text
A market on boats in a floating city, pencil
and ink sketch with color wash, neon night,
highly detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/078-tonkotsu-ramen.jpg" alt="Tonkotsu ramen" width="100%"></td>
<td width="55%">

**Tonkotsu ramen**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/072-creator-gear-flat-lay.jpg" alt="Creator gear flat lay" width="100%"></td>
<td width="55%">

**Creator gear flat lay**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/067-omakase-sushi.jpg" alt="Omakase sushi" width="100%"></td>
<td width="55%">

**Omakase sushi**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/068-capybara-in-an-onsen.jpg" alt="Capybara in an onsen" width="100%"></td>
<td width="55%">

**Capybara in an onsen**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/070-friends-running-into-the-sea.jpg" alt="Friends running into the sea" width="100%"></td>
<td width="55%">

**Friends running into the sea**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/047-ramen-shop-diorama.jpg" alt="Ramen shop diorama" width="100%"></td>
<td width="55%">

**Ramen shop diorama**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/109-steam-train-at-a-waterfall.jpg" alt="Steam train at a waterfall" width="100%"></td>
<td width="55%">

**Steam train at a waterfall**

```text
A steam train crossing a bridge over a
waterfall, vaporwave retro poster, golden
hour, highly detailed, beautiful composition.
```

<sub>3:4 · 1 MP · 28 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/128-slicing-herbs.jpg" alt="Slicing herbs" width="100%"></td>
<td width="55%">

**Slicing herbs**

```text
Close-up of a chef's hands slicing herbs on a
wooden board, natural light, sharp detail on
every finger, photo.
```

<sub>3:4 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/129-chess-cat-vs-owl.jpg" alt="Chess: cat vs. owl" width="100%"></td>
<td width="55%">

**Chess: cat vs. owl**

```text
A chess game between a cat and an owl, double
exposure art, bright midday sun, highly
detailed, beautiful composition.
```

<sub>1:1 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/130-poster-soup-of-the-day.jpg" alt="Poster “SOUP OF THE DAY”" width="100%"></td>
<td width="55%">

**Poster “SOUP OF THE DAY”**

```text
A concert poster with the exact text "SOUP OF
THE DAY", glowing tubes, clean and readable.
```

<sub>3:4 · 1 MP · 26 s</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/161-maglev-train-over-a-salt-flat.jpg" alt="Maglev train over a salt flat" width="100%"></td>
<td width="55%">

**Maglev train over a salt flat**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/147-grandma-s-cyberpunk-food-stall.jpg" alt="Grandma's cyberpunk food stall" width="100%"></td>
<td width="55%">

**Grandma's cyberpunk food stall**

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
<td width="45%"><img src="docs/bilder/modelle/z-image-turbo/200-water-bottle-on-water.jpg" alt="Water bottle on water" width="100%"></td>
<td width="55%">

**Water bottle on water**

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
<summary><b>🪄 Qwen-Image 2.1 Turbo</b> · Qwen (Alibaba) · transparent images and editing · 14 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/qwen-image-2-1-turbo.gif" width="100%" alt="Qwen-Image 2.1 Turbo: download, graphics card, prompt with the Transparent switch, an astronaut on the checkerboard, four film shots built from transparent layers (moon landing in the front yard, alley at night, child with soap bubbles moving from a car park into a wheat field, beach at sunset), three edits (moonlit night, woman with a red hat, new text), 10 topics and 50 own results on the image wall"></p>

**Qwen-Image 2.1** comes from Alibaba's Qwen team and was released on 20 September 2026, the fast **Turbo** version on 9 October 2026. There is no technical report with an author list yet. The Turbo version is done in 8 steps.

What makes it special: **one single model both generates and edits.** And it can paint images with a **transparent background** (RGBA) straight from text, for example stickers, logos or cut-outs for collages. Soft things like smoke, soap bubbles or fine fluff stay semi-transparent. Glass, on the other hand, came out rather milky and opaque in our tests. In KI-Studio you switch this on with the “Transparent” pill; editing works through “Bild bearbeiten” (edit image) with the AI model “Qwen-Image 2.1 Turbo”.

It has **7 billion parameters**. Think of them as 7 billion tiny dials that were turned during training until the model knew where a subject ends and the background begins.

To create the same images on your own graphics card you need **14 GB of VRAM** (measured peak over 19 runs up to 2 MP; at 1 MP usually 9 to 11 GB). Your PC needs **17.4 GB** of free space for the download (model 7.3 · text encoder 9.4 · VAE 0.7).

**What it is good for:** like a green screen in film. Background and figures are made separately and stacked as layers. In the GIF above every layer is a real Qwen image (background normal, figures and effects transparent, 28 to 39 s each at 1 MP). They were put together only by position and size, as in any image editor. Because the figure is its own layer, you simply swap the background: the child first blows its soap bubbles in a car park, then in a wheat field.

**What it cannot do:** cut out a finished photo. In our test only the sky became transparent; ground and house stayed. Changing clothes did not work either: in five tries, “Bild bearbeiten” (edit image) did not turn the man in the sweater (the “before” of the moon landing in the GIF) into an astronaut. So Qwen painted the astronaut fresh in the same pose. For cutting out, KI-Studio has the “Hintergrund entfernen” (remove background) tool.

**Speed:** typically 30 s per image (1 MP, median of 10 images), a transparent 2 MP sticker in 48 s. Editing at 1 MP: 90 to 92 s.

**License, please read:** Qwen-Image 2.1 is released under the **Qwen Research License**. It allows **research and evaluation only, no commercial use**. The license does not clearly say whether the generated images may be used commercially. If you want to make money with it, you need a separate license from Qwen.

**Official downloads:**
- [Qwen-Image 2.1 Turbo on Hugging Face](https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo) (Qwen Research License)
- [Code and model card on GitHub](https://github.com/QwenLM/Qwen-Image-2.1)
- [Files for ComfyUI](https://huggingface.co/Comfy-Org/Qwen-Image-2.1)

**Transparent stickers**, exactly as they come out of the studio (PNG with a transparent background):

<table>
<tr>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-cartoon-dragon.png" alt="Cartoon dragon, transparent background" width="100%"><br><sub><b>Cartoon dragon</b><br>Transparent · 2 MP · 48 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-glass-of-lemonade.png" alt="Glass of lemonade, transparent background" width="100%"><br><sub><b>Glass of lemonade</b><br>Transparent · 2 MP · 54 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-dandelion-clock.png" alt="Dandelion clock, transparent background" width="100%"><br><sub><b>Dandelion clock</b><br>Transparent · 2 MP · 52 s</sub></td>
<td width="25%" align="center"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/sticker-retro-rocket-lokal.png" alt="Retro rocket “LOKAL”, transparent background" width="100%"><br><sub><b>Retro rocket “LOKAL”</b><br>Transparent · 2 MP · 54 s</sub></td>
</tr>
</table>

<details open>
<summary><b>The best images with their prompts</b>, all generated locally with Qwen-Image 2.1 Turbo (Nov–Dec 2026)</summary>
<br>

<table>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/040-yawning-tiger.jpg" alt="Yawning tiger" width="100%"></td>
<td width="55%">

**Yawning tiger**

```text
Wildlife photo of a tiger yawning widely, soft
overcast light, sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/052-rooftop-garden-at-night.jpg" alt="Rooftop garden at night" width="100%"></td>
<td width="55%">

**Rooftop garden at night**

```text
A rooftop garden at night, warm lantern light,
cinematic photo, rich detail in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/029-coffee-label-the-last-orbit.jpg" alt="Coffee label “THE LAST ORBIT”" width="100%"></td>
<td width="55%">

**Coffee label “THE LAST ORBIT”**

```text
A coffee bag label with the exact text "THE
LAST ORBIT", playful script, clean and
readable.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/122-ferris-wheel-by-the-sea.jpg" alt="Ferris wheel by the sea" width="100%"></td>
<td width="55%">

**Ferris wheel by the sea**

```text
A ferris wheel by the sea at night, neon
reflections on wet ground, cinematic photo,
rich detail in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/111-lipstick-on-a-mirror.jpg" alt="Lipstick on a mirror" width="100%"></td>
<td width="55%">

**Lipstick on a mirror**

```text
Premium product photo of a lipstick in a gold
case on a mirror, hard sunlight with sharp
shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/100-sea-otter-in-the-morning-mist.jpg" alt="Sea otter in the morning mist" width="100%"></td>
<td width="55%">

**Sea otter in the morning mist**

```text
Wildlife photo of a sea otter sitting on a
mossy branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/101-smartwatch-on-water.jpg" alt="Smartwatch on water" width="100%"></td>
<td width="55%">

**Smartwatch on water**

```text
Premium product photo of a smartwatch with a
metal band on rippled water, hard sunlight
with sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/083-man-with-glasses-by-candlelight.jpg" alt="Man with glasses by candlelight" width="100%"></td>
<td width="55%">

**Man with glasses by candlelight**

```text
Close portrait of a man with glasses and grey
stubble, candle light, natural skin texture
with pores, calm expression, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/093-portrait-with-vitiligo.jpg" alt="Portrait with vitiligo" width="100%"></td>
<td width="55%">

**Portrait with vitiligo**

```text
Close portrait of a young woman with vitiligo,
soft window light, natural skin texture with
pores, direct confident gaze, 85mm photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/041-keyboard-with-translucent-keys.jpg" alt="Keyboard with translucent keys" width="100%"></td>
<td width="55%">

**Keyboard with translucent keys**

```text
Premium product photo of a mechanical keyboard
with translucent keys on a mirror, colored gel
lights, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/027-low-poly-cat.jpg" alt="Low-poly cat" width="100%"></td>
<td width="55%">

**Low-poly cat**

```text
A cat on a windowsill in the style of low poly
3D.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/003-movie-poster-late-for-love.jpg" alt="Movie poster “LATE FOR LOVE”" width="100%"></td>
<td width="55%">

**Movie poster “LATE FOR LOVE”**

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
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/012-rooftop-garden-at-blue-hour.jpg" alt="Rooftop garden at blue hour" width="100%"></td>
<td width="55%">

**Rooftop garden at blue hour**

```text
A rooftop garden at night, blue hour
afterglow, cinematic photo, rich detail in the
shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/020-highland-cow.jpg" alt="Highland cow" width="100%"></td>
<td width="55%">

**Highland cow**

```text
Wildlife photo of a highland cow looking
straight into the camera, soft overcast light,
sharp fur and eye detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/031-smartwatch-on-a-mirror.jpg" alt="Smartwatch on a mirror" width="100%"></td>
<td width="55%">

**Smartwatch on a mirror**

```text
Premium product photo of a smartwatch with a
metal band on a mirror, hard sunlight with
sharp shadows, ultra sharp, no logo.
```

<sub>1:1 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/056-croissants-in-moody-light.jpg" alt="Croissants in moody light" width="100%"></td>
<td width="55%">

**Croissants in moody light**

```text
Food photo of croissants on a tray, dark moody
light, appetizing, sharp detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/066-steaming-pho.jpg" alt="Steaming pho" width="100%"></td>
<td width="55%">

**Steaming pho**

```text
Food photo of a steaming bowl of pho, 45
degree angle with steam, appetizing, sharp
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/067-mountain-lake-as-an-oil-painting.jpg" alt="Mountain lake as an oil painting" width="100%"></td>
<td width="55%">

**Mountain lake as an oil painting**

```text
A mountain lake in the style of an
impressionist oil painting.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/080-red-panda.jpg" alt="Red panda" width="100%"></td>
<td width="55%">

**Red panda**

```text
Wildlife photo of a red panda sitting on a
mossy branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/102-gas-station-in-a-thunderstorm.jpg" alt="Gas station in a thunderstorm" width="100%"></td>
<td width="55%">

**Gas station in a thunderstorm**

```text
A desert gas station at night, a thunderstorm
with lightning, cinematic photo, rich detail
in the shadows.
```

<sub>16:9 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/120-koala-in-the-mist.jpg" alt="Koala in the mist" width="100%"></td>
<td width="55%">

**Koala in the mist**

```text
Wildlife photo of a koala sitting on a mossy
branch, misty morning, sharp fur and eye
detail.
```

<sub>4:3 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/128-latte-art.jpg" alt="Latte art" width="100%"></td>
<td width="55%">

**Latte art**

```text
Close-up of a barista's hands pouring latte
art into a cup, natural light, sharp detail on
every finger, photo.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/115-futuristic-train-station.jpg" alt="Futuristic train station" width="100%"></td>
<td width="55%">

**Futuristic train station**

```text
A futuristic train station, symmetrical front
view, hard midday sun, architectural
photography.
```

<sub>3:4 · 1 MP</sub>

</td>
</tr>
<tr>
<td width="45%"><img src="docs/bilder/modelle/qwen-image-2-1-turbo/116-poke-bowl-from-above.jpg" alt="Poke bowl from above" width="100%"></td>
<td width="55%">

**Poke bowl from above**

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
<summary><b>🧊 TRELLIS.2</b> · Microsoft · turns an image into a 3D model · 9 GB VRAM</summary>
<br>

<p align="center"><img src="docs/demos/modelle/trellis-2.gif" width="100%" alt="TRELLIS.2: download, graphics card, a photo is dragged into the studio, the model spins and gets sharper and sharper, then 8 own 3D models with their photo"></p>

**TRELLIS.2** (Microsoft) came out in December 2025. The research paper lists 11 people. It turns **a single photo** into a finished 3D model with shape and colour, as `.glb` for Blender, web and AR. The studio can also do text to 3D: an image model paints the photo first.

It has **about 4 billion parameters**. Think of them as 4 billion tiny dials that were turned during training until the model knew what the back of an armchair looks like, even though the photo never shows it.

Officially TRELLIS.2 needs an Nvidia card with 24 GB. Here it runs on an **AMD card with 16 GB** and needs a measured **9 GB of VRAM** or so. Your PC needs **about 8.5 GB** of free space for the download (model 5.3 · image encoder 1.2 · shape VAE 1.1 · texture VAE 0.9).

**Speed:** Fine typically about 3 min per model (median 196 s from 7 models, 128–681 s), Fast 92 s. Cleaning up in Blender comes on top.

**Official downloads:**
- [TRELLIS.2 on Hugging Face](https://huggingface.co/microsoft/TRELLIS.2-4B) (MIT license)
- [Code on GitHub](https://github.com/microsoft/TRELLIS.2)

<details open>
<summary><b>Own 3D models</b>, all generated locally with TRELLIS.2 (Nov–Dec 2026)</summary>
<br>

<table>
<tr>
<td width="62%"><img src="docs/demos/3d/croissant.gif" alt="Croissant: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Croissant**

<sub>Image to 3D · Fine · 128 s · 599,872 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/ananas.gif" alt="Golden pineapple: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Golden pineapple**

<sub>Image to 3D · Fine · 167 s · 599,896 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/marmorbueste.gif" alt="Marble bust: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Marble bust**

<sub>Image to 3D · Fine · 189 s · 599,596 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/chesterfield-sessel.gif" alt="Chesterfield armchair: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Chesterfield armchair**

<sub>Image to 3D · Fine · 681 s · 599,007 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/kinderschuh.gif" alt="Child's shoe: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Child's shoe**

<sub>Image to 3D · Fine · 261 s · 599,721 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/kaffeetasse.gif" alt="Coffee cup: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Coffee cup**

<sub>Image to 3D · Fast · 92 s · 299,934 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/schreibtisch.gif" alt="Desk: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Desk**

<sub>Image to 3D · Fine · 271 s · 598,936 faces</sub>

</td>
</tr>
<tr>
<td width="62%"><img src="docs/demos/3d/tischchen.gif" alt="Side table: photo on the left, finished 3D model on the right" width="100%"></td>
<td width="38%">

**Side table**

<sub>Image to 3D · Fine · 196 s · 598,918 faces</sub>

</td>
</tr>
</table>

</details>

</details>

- 🧑‍💻 **Usable without a tech background:** The interface is built so that everyone can work with it: German in, result out.
- 🔒 **The data stays in the building:** Studio and bridge only listen on `127.0.0.1`. No account, no upload, no usage tracking.
- 🟥 **No Nvidia card needed:** Everything runs on AMD with ROCm instead of CUDA, even tools like TRELLIS.2 that were built for Nvidia.
- 🖥️ **Two computers, one queue:** All jobs run one after another through a single queue. In theory a second computer can be connected, so one interface can address several computers.

<p align="center"><img src="docs/demos/video.gif" width="100%" alt="Demo: from a prompt and a start image the lab PC renders short videos with sound – a cathedral turned greenhouse, a skeleton watch, a floating castle"></p>

<p align="center"><img src="docs/demos/sprache.gif" width="100%" alt="Demo: a voice is recorded, learned by the lab PC and saved, then speaks a new text; sliders for emotion, age and tempo change the face"></p>

<p align="center"><img src="docs/demos/mode.gif" width="100%" alt="Demo: a photo of a T-shirt becomes a sewing pattern that is printed page by page on A4, sewn, shipped and worn"></p>

I built KI-Studio starting in autumn 2026 during my internship module at Hochschule Schmalkalden (University of Applied Sciences), together with the AI coding assistant Claude. From day one it was meant for others to rebuild and use.

> [!IMPORTANT]
> **A proof of concept, not a finished product.** The studio runs on exactly one computer (Fedora, AMD RX 7800 XT, 16 GB) plus a lab PC. You're welcome to try it, but without warranty and without support. The easiest way is with an AI agent (prompt in the quick start). The interface itself is in German.

<details>
<summary><b>🚀 Quick start</b></summary>

You need Linux, a graphics card with plenty of memory (tested with 16 GB from AMD) and disk space for the models: about 200 GB for everything, a single image model is enough to start. The detailed guide is in [WIEDERHERSTELLEN.md](WIEDERHERSTELLEN.md) (German), the models with sources and checksums in [MODELLE.md](MODELLE.md) and `umgebungen/`.

1. Clone the repo to `~/ki-studio`, install Python 3, Node.js with pnpm, Blender and ffmpeg.
2. Set up ComfyUI with the PyTorch packages for your card (ROCm for AMD, CUDA for Nvidia).
3. Get one image model, for example FLUX.2 Klein 4B with text encoder and VAE.
4. Build the interface (`studio/`: `pnpm install && pnpm build`) and start it with `ki-studio-start.sh`. The studio opens at http://127.0.0.1:3000.

**Feeling relaxed?** Just hand this prompt to your AI agent (e.g. Claude Code or Codex). It checks what's already there first and asks you before every change.

```text
Help me set up KI-Studio (github.com/Hendrik4K/ki-studio) on this Linux PC.
First read WIEDERHERSTELLEN.md and MODELLE.md from the repo (they are in German). Only check at first and ask me before every change:
1. Which graphics card, how much VRAM and RAM, which Linux? Tell me honestly whether it's enough
   (tested on an AMD RX 7800 XT with 16 GB).
2. Are Python 3, Node.js with pnpm, git, ffmpeg and Blender installed? If something is missing, give me the
   commands, I'll run sudo myself.
3. Clone the repo to ~/ki-studio and set up ComfyUI as described in WIEDERHERSTELLEN.md, with the PyTorch
   packages for my graphics card (ROCm for AMD, CUDA for Nvidia).
4. Suggest a small start: one image model (e.g. FLUX.2 Klein 4B) with text encoder and VAE.
   Name the size and official source of each file from umgebungen/modelle-quellen.tsv, only download after
   my OK and verify the SHA-256 checksum afterwards.
5. Build the interface (create studio/.env.local as described in WIEDERHERSTELLEN.md, pnpm install, pnpm build).
6. Start everything with ki-studio-start.sh and tell me how to open the studio in the browser.
Don't touch any other folders and don't download anything from unofficial sources.
```

</details>

<details>
<summary><b>🖼️ Image</b>: text in, image out, then keep editing step by step</summary>

- **Generate images** with FLUX 3 Klein, FLUX.2 Klein, Krea 2, Z-Image and SDXL, any aspect ratio, fixed seed. Same seed, same image.
- **Keep editing:** swap the background, change the clothes, switch the style. Only what you ask for changes, the person stays the same (see the demo at the top).
- **Tools:** remove background, edit image, swap person, character and fashion sheets, upscaling (SeedVR2).
- **German in, English out:** Prompts can be written in German, a local language model translates them before rendering.
- **Just drop in new models:** Put a `.safetensors` file into the model folder, the bridge detects the model family, renders a test image and unlocks the model.

<details>
<summary><b>See 15 image results</b>, all generated locally</summary>

<table>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-bar.jpg" alt="Ramen bar in Tokyo" width="100%"><br><sub><b>Ramen bar in Tokyo</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/eichhoernchen-labor.jpg" alt="Squirrel in the lab" width="100%"><br><sub><b>Squirrel in the lab</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/synthwave.jpg" alt="Synthwave road trip" width="100%"><br><sub><b>Synthwave road trip</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/pfirsich.jpg" alt="Peach in water" width="100%"><br><sub><b>Peach in water</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cafe-lumiere.jpg" alt="Art deco poster" width="100%"><br><sub><b>Art deco poster</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/sternwarte.jpg" alt="Observatory under the Milky Way" width="100%"><br><sub><b>Observatory under the Milky Way</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/fahrrad-werkstatt.jpg" alt="Isometric bike workshop" width="100%"><br><sub><b>Isometric bike workshop</b> · Krea 2 Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/doppelbelichtung.jpg" alt="Double exposure" width="100%"><br><sub><b>Double exposure</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/goldfisch.jpg" alt="Goldfish above the old town" width="100%"><br><sub><b>Goldfish above the old town</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/holo-makeup.jpg" alt="Holo make-up portrait" width="100%"><br><sub><b>Holo make-up portrait</b> · Z-Image-Turbo</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/tautropfen.jpg" alt="Dewdrops in a spider web" width="100%"><br><sub><b>Dewdrops in a spider web</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/ramen-diorama.jpg" alt="Cyberpunk ramen diorama" width="100%"><br><sub><b>Cyberpunk ramen diorama</b> · Krea 2 Turbo</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><img src="docs/demos/bild/parfuem.jpg" alt="Perfume bottle" width="100%"><br><sub><b>Perfume bottle</b> · FLUX.2 Klein</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/katze-tusche.jpg" alt="Cat in ink" width="100%"><br><sub><b>Cat in ink</b> · SDXL</sub></td>
<td width="33%" valign="top"><img src="docs/demos/bild/cappuccino.jpg" alt="Cappuccino" width="100%"><br><sub><b>Cappuccino</b> · Image editing</sub></td>
</tr>
</table>

</details>

</details>

<details>
<summary><b>🧊 3D</b>: from a photo to a model, cleaned up with Blender</summary>

TRELLIS.2 builds the model from a photo (or from an image the AI paints from text). Blender then cleans up the mesh: around 600,000 faces and thousands of UV islands become 20,000 faces with a few clean parts, and the texture is baked again.

- **Image to 3D** with TRELLIS.2, as `.glb` for Blender, web and AR.
- **UV cleanup and 360° turntable** are rendered by Blender in the background, without opening it.
- **Motion from video** with SAM 3D Body: a clip of a person becomes body motion.

All 8 own 3D models with photo, quality and generation time are listed above with the models under [**🧊 TRELLIS.2**](#-the-local-ai-models) → “Own 3D models”.

</details>

<details>
<summary><b>🎬 Video</b>: Wan 2.2, from text, from an image or between two images</summary>

<p align="center"><img src="docs/bilder/videos.gif" width="820" alt="Three videos from KI-Studio: fog over mountains, a tulip blooming, an anime-style coastal ride"></p>

- **Text or image to video** with Wan 2.2 TI2V 5B, up to 720p and 5 seconds.
- **Start and end frame:** Wan 2.2 Fun Inpaint computes the motion between two images, several images form a chain. In the middle above, a bud turns into a blossom.
- On the 16 GB card the video is decoded in tiles so the VRAM is enough.

</details>

<details>
<summary><b>👗 Fashion workshop</b>: from a photo to a sewing pattern, a 3D fitting and a tailor's folder</summary>

<p align="center"><img src="docs/bilder/werkstatt.gif" width="820" alt="Fashion sheet, cutting layout, 3D fitting and tailor's folder of a hoodie with cargo pants"></p>

From a photo of an outfit, the workshop creates in one run:

1. a **fashion sheet** with front and back view,
2. a **fabric profile** (material, weight, care, estimated by a language model),
3. real **pattern pieces with seams** (ChatGarment and GarmentCode), on A4 sheets for printing,
4. a **cloth simulation** on a standard body and from it a **3D fitting** with turntable (Warp and Blender),
5. a **tailor's folder** as PDF with cutting layout, check report and all files in a ZIP.

To be honest: all measurements are estimated from a photo, the simulation uses standard bodies and standard fabric values. It's a tool for designing and presenting, not professional pattern software.

</details>

<details>
<summary><b>🎙️ Vocals, 🎵 music and 💻 code</b></summary>

<p align="center"><img src="docs/bilder/vocals-musik.jpg" width="820" alt="Vocals and music in KI-Studio"></p>

- **Vocals:** text to speech with Qwen3-TTS and Chatterbox. A voice can be described in words (“a warm, calm female voice around 40”) or cloned from a recording. Plus speech to text with Qwen3-ASR and Whisper.
- **Music:** songs with vocals from ACE-Step 1.5, a lyricist running on a local language model, and your own voice for songs (Applio).
- **Code:** websites, small games and scripts with local code models via Ollama (e.g. Qwen3-Coder, Devstral, Gemma 4), with a live preview right in the studio.

</details>

<details>
<summary><b>📷 More pictures</b>: from the desktop into the studio</summary>

<p align="center"><img src="docs/bilder/ladefenster.png" width="440" alt="ComfyUI loading window with progress bar"></p>

- **ComfyUI in the system tray:** a loading window with progress bar at startup, then a tray icon. When a new stable ComfyUI is out, the update takes one click.
- **Sleep instead of heat:** When the studio is closed and nothing is rendering, ComfyUI shuts down after a while and frees VRAM and RAM. The menu shows the countdown.
- **Gauges for GPU and CPU:** load, temperature and memory live next to the Generate button.
- **Cancel means cancel:** one click really stops the job, even in the middle of Blender or the cloth simulation.

</details>

<details>
<summary><b>⚡ Tech and security</b></summary>

```mermaid
flowchart LR
    B[Browser] -->|127.0.0.1:3000| S[Studio<br/>Next.js]
    S -->|127.0.0.1:8189| P[Bridge<br/>Python]
    P -->|:8188| C[ComfyUI<br/>Image · Video · 3D]
    P -->|:11434| O[Ollama<br/>Language · Code]
    P --> X[Blender · ChatGarment<br/>Warp · ACE-Step · Whisper]
    P -.->|queue| L[Lab PC<br/>big models]
```

| Area | What it does | Main files |
|---|---|---|
| Image | text to image, editing, remove/swap background, upscaling | `comfy-bruecke.py`, `studio/` |
| Video | Wan 2.2 5B: text/image to video, start and end frame chains | `comfy-bruecke.py` |
| 3D | image to 3D (TRELLIS.2) with automatic UV and 360° turntable, Blender integration | `blender/`, `comfy-bruecke.py` |
| Fashion workshop | photo → fabric profile (Gemma 4), sewing pattern (ChatGarment + GarmentCode), cloth simulation, tailor's folder | `chatgarment/`, `kleidung3d/` |
| Vocals | text to speech, voice cloning, speech to text | `vocals/` |
| Music | songs with vocals (ACE-Step), your own voice (RVC) | `musik/` |
| Code | local code models via Ollama | `comfy-bruecke.py`, `code-werkstatt.py` |
| Lab PC | second computer for big models, via the same queue | `labor-*.sh`, `labor-zentrale.py`, `kiste/` |

- **Studio** (`studio/`): Next.js, React, Tailwind and shadcn, based on the Higgsfield studio template and completely rebuilt for local models.
- **Bridge** (`comfy-bruecke.py`): a Python server on `127.0.0.1` only. It turns jobs into ComfyUI workflows, runs the queue, starts Blender, the cloth simulation and the language models, and files the results into named folders.
- **One job at a time:** the bridge frees VRAM between models, so image, video, 3D, speech and music all work side by side on a 16 GB card.
- **Local only:** studio and bridge only listen on `127.0.0.1` and reject foreign host names. The only things going online are ComfyUI's update check (GitHub) and libraries that generated web pages load themselves.
- **Deliberate risk:** the Blender chat lets a local language model write Python code that Blender runs. That's intended, but it means the model can do anything your user can.

More: [ARCHITEKTUR.md](ARCHITEKTUR.md) (where things live in the code), [MODELLE.md](MODELLE.md), [IDEEN.md](IDEEN.md), `forschung/` (test reports) and `umgebungen/` (exact package versions). All in German.

</details>

<details>
<summary><b>🐞 The false-colour bug</b>: a ROCm issue, found and fixed</summary>

During the big model test in November, Z-Image at 2 megapixels suddenly produced pale, colourful pixel garbage, without any error message. Same seed, same settings: sometimes fine, sometimes broken, and the longer ComfyUI ran, the more often (in the end **5 out of 5** broken).

The trail led to ComfyUI's “dynamic VRAM” on ROCm: when a big model plus its intermediate results no longer fits completely into the 16 GB card, ComfyUI offloads in the middle of the image, and that's exactly where the garbage came from. With `--disable-dynamic-vram` it was **10 out of 10** clean images, and the same seed gave exactly the same image every time again. The price: about a third slower. The reasoning is a comment in [`comfyui-start.sh`](comfyui-start.sh), together with the other stability switches for the AMD card.

</details>

<details>
<summary><b>📜 Credits and trademarks</b></summary>

Conceived, designed, tested and owned by **Hendrik Göpel ([Hendrik4K](https://github.com/Hendrik4K))**, programmed in tandem with the AI coding assistant **Claude** (Anthropic). Details and all third-party components with their licenses are in [URHEBER.md](URHEBER.md).

**License:** free software under the [AGPL-3.0](LICENSE). Third-party components are excluded, including the parts taken from the Higgsfield template under `studio/` (see [URHEBER.md](URHEBER.md)).

The interface is based on the Higgsfield studio template. Higgsfield, ComfyUI, FLUX, Wan, Ollama, Blender, AMD, Radeon, Nvidia, Claude/Anthropic and all other names are trademarks of their owners. KI-Studio is a personal project and not affiliated with any of these companies. All sample images, videos and 3D models in this README were made with KI-Studio on my computer.

</details>
