# <img src="docs/bilder/logo.png" height="34" alt=""> KI-Studio <a href="README.en.md"><img align="right" src="docs/bilder/flagge-gb.svg" height="22" alt="English" title="English"></a><a href="README.md"><img align="right" src="docs/bilder/flagge-de.svg" height="22" alt="Deutsch" title="Deutsch"></a><img align="right" src="docs/bilder/sprache.svg" height="22" alt="Language" title="Choose language">

**Local image and video models that need nothing more than electricity and a good idea: with KI-Studio, I took them from zero to usable for everyone during my studies.**

This lets every student at our university use the strongest open AI models without paying a single cent more than the electricity costs in the end. The cost per result drops to a fraction of subscription fees, because local AI doesn't need a subscription to run 24/7.

<p align="center"><img src="https://img.shields.io/badge/Status-Proof%20of%20Concept-d1fe17" alt="Proof of Concept"> <img src="https://img.shields.io/badge/Linux-Fedora%2044-294172" alt="Fedora 44"> <img src="https://img.shields.io/badge/GPU-AMD%20%C2%B7%20ROCm%20%C2%B7%20no%20Nvidia-ED1C24" alt="AMD ROCm, no Nvidia"> <img src="https://img.shields.io/badge/Cloud-none-555" alt="No cloud"> <img src="https://img.shields.io/badge/Models-open%20%26%20local-4f8cff" alt="Open models"></p>

<p align="center"><img src="docs/bilder/studio-start.gif" width="100%" alt="From an empty desktop into KI-Studio: double-click, ComfyUI loads, a prompt becomes an image"></p>

<p align="center"><sub>Double-click the icon, ComfyUI starts with a progress bar, the studio opens in the browser. Type a sentence, and shortly after the image is there.</sub></p>

<p align="center"><img src="docs/demos/bild.gif" width="100%" alt="Demo: a prompt becomes a person who is then edited step by step – moon, plush panda suit, paper figure, meadow, bowling pin"></p>

Students and teachers want to work with AI. But unpublished work, photos of people and drafts don't belong on someone else's servers, and subscriptions for everyone are expensive. KI-Studio shows there is another way: **one computer in the lab, one interface in the browser, and every model runs on site.** Text in, image out, then just keep editing. Everything in the demo above is a real run on my PC.

- 🏫 **Made for universities:** The interface is built so that people without a technical background can use it. German in, result out.
- 🔒 **The data stays in the building:** Studio and bridge only listen on `127.0.0.1`. No account, no upload, no usage tracking.
- 🟥 **No Nvidia card needed:** Everything runs on AMD with ROCm instead of CUDA, even tools like TRELLIS.2 that were built for Nvidia.
- 🖥️ **Two computers, one queue:** My PC (Radeon RX 7800 XT, 16 GB) does the work itself, a lab PC (Radeon Pro W7900, 48 GB) can take over the big models.

<p align="center"><img src="docs/demos/3d.gif" width="100%" alt="Demo: a photo of a bust and the text “sofa armchair” become 3D models that, together with a side table, a croissant and a desk, form a small 3D scene"></p>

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
5. Build the interface (copy studio/.env.example to studio/.env.local, pnpm install, pnpm build).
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
<summary><b>🧊 3D</b>: from a photo to a model, from models to a scene</summary>

TRELLIS.2 builds the model from a photo (or from an image the AI paints from text). Blender then cleans up the mesh: around 600,000 faces and thousands of UV islands become 20,000 faces with a few clean parts, and the texture is baked again. At the end of the demo, five of these models stand together in a small room, rendered with Blender.

- **Image to 3D** with TRELLIS.2, as `.glb` for Blender, web and AR.
- **UV cleanup and 360° turntable** are rendered by Blender in the background, without opening it.
- **Motion from video** with SAM 3D Body: a clip of a person becomes body motion.

<details>
<summary><b>See 8 3D models</b>: photo on the left, finished model on the right (GLB, turned by Blender)</summary>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/demos/3d/ananas.gif" alt="Golden pineapple: photo and 3D model" width="100%"><br><sub><b>Golden pineapple</b> · TRELLIS.2 + Blender · Fine · 3:31 min</sub></td>
<td width="50%" valign="top"><img src="docs/demos/3d/marmorbueste.gif" alt="Marble bust: photo and 3D model" width="100%"><br><sub><b>Marble bust</b> · TRELLIS.2 + Blender · Fine · 3:51 min</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/demos/3d/croissant.gif" alt="Croissant: photo and 3D model" width="100%"><br><sub><b>Croissant</b> · TRELLIS.2 + Blender · Fine · 2:41 min</sub></td>
<td width="50%" valign="top"><img src="docs/demos/3d/chesterfield-sessel.gif" alt="Chesterfield armchair: photo and 3D model" width="100%"><br><sub><b>Chesterfield armchair</b> · TRELLIS.2 + Blender · Fine · 12:02 min</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/demos/3d/kinderschuh.gif" alt="Child's shoe: photo and 3D model" width="100%"><br><sub><b>Child's shoe</b> · TRELLIS.2 + Blender · Fine · 5:04 min</sub></td>
<td width="50%" valign="top"><img src="docs/demos/3d/kaffeetasse.gif" alt="Coffee cup: photo and 3D model" width="100%"><br><sub><b>Coffee cup</b> · TRELLIS.2 · Fast · 1:32 min</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/demos/3d/schreibtisch.gif" alt="Desk: image and 3D model" width="100%"><br><sub><b>Desk</b> · TRELLIS.2 + Blender · Fine · 5:10 min</sub></td>
<td width="50%" valign="top"><img src="docs/demos/3d/tischchen.gif" alt="Side table: image and 3D model" width="100%"><br><sub><b>Side table</b> · TRELLIS.2 + Blender · Fine · 3:06 min</sub></td>
</tr>
</table>

</details>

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
