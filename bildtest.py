#!/usr/bin/env python3
"""Bildtest 2026: Benchmark aller lokalen Bildmodelle, eine Demo-Galerie und alle Bild-Werkzeuge.

Schickt die Aufträge genau so an die Brücke (comfy-bruecke.py, Port 8189), wie das Studio es tut
(toPlatform in studio/generation/catalog/models/local-*.ts), und trägt jedes Ergebnis in den Verlauf ein –
gesammelt in drei Projekten: „Bild-Benchmark <Datum>“, „Demo-Galerie 2026“ und „Werkzeugtest <Datum>“.
Jedes Bild wird geprüft (Größe, schwarz, einfarbig, verwaschen, Rauschen) und ob ComfyUI noch antwortet.
Rohdaten: forschung/bildtest-ergebnisse.json (der Bericht entsteht danach, mit Ansehen der Bilder).

Aufruf:  python3 -I ~/ki-studio/bildtest.py                       (Benchmark, Galerie, Werkzeuge)
         python3 -I ~/ki-studio/bildtest.py benchmark galerie      (nur diese Teile)
         python3 -I ~/ki-studio/bildtest.py premium premiumwerkzeuge   (Premium-Galerie)
         python3 -I ~/ki-studio/bildtest.py premium nochmal uhr wikinger  (diese Motive mit neuem Seed; das alte
                                                                        Bild kommt ins Projekt „Premium – Ausschuss“)
Die Werkzeuge nehmen Bilder aus Benchmark und Galerie (aus den Rohdaten bzw. dem Verlauf).
"""
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

from PIL import Image, ImageStat

BRUECKE = "http://127.0.0.1:8189"
COMFY = "http://127.0.0.1:8188"
DIR = os.path.dirname(os.path.abspath(__file__))
ROHDATEN = os.path.join(DIR, "forschung", "bildtest-ergebnisse.json")
ZEITLIMIT = 20 * 60  # pro Bild
HEUTE = datetime.now().strftime("%d.%m.%Y")
PROJEKTE = {
    "benchmark": {"id": f"bild-benchmark-{datetime.now():%Y-%m-%d}", "name": f"Bild-Benchmark {HEUTE}"},
    "galerie": {"id": "demo-galerie-2026", "name": "Demo-Galerie 2026"},
    "werkzeuge": {"id": f"werkzeugtest-{datetime.now():%Y-%m-%d}", "name": f"Werkzeugtest {HEUTE}"},
}
# „premium“: nur Motive, die die Modelle laut Bildtest am besten können; die Werkzeuge zeigen sich an ihnen
PROJEKTE["premium"] = {"id": "premium-galerie-2026", "name": "Premium-Galerie 2026"}
PROJEKTE["premiumwerkzeuge"] = PROJEKTE["premium"]
# Bilder, die beim Ansehen nicht überzeugt haben und neu gerechnet wurden („nochmal …“) – behalten, nicht gelöscht
AUSSCHUSS = {"id": "premium-ausschuss-2026", "name": "Premium – Ausschuss"}
STANDARD_TEILE = ["benchmark", "galerie", "werkzeuge"]

# Modell-ID im Studio → (Anzeigename, Pfad an der Brücke, Vorgaben des Studios)
MODELLE = {
    "local-flux2-klein-4b": ("FLUX.2 Klein 4B (lokal)", "local/flux2-klein-4b",
                             {"resolution": "1 MP", "steps": 4, "cfg": 1, "sampler": "euler"}),
    "local-z-image-turbo": ("Z-Image-Turbo (lokal)", "local/z-image-turbo",
                            {"resolution": "1 MP", "steps": 8, "cfg": 1, "sampler": "res_multistep",
                             "scheduler": "simple", "shift": 3}),
    "local-krea-2": ("Krea 2 Turbo (lokal)", "local/krea-2",
                     {"resolution": "1 MP", "steps": 8, "sampler": "euler", "scheduler": "simple"}),
    "local-sdxl": ("SDXL (lokal)", "local/sdxl",
                   {"steps": 30, "cfg": 7, "sampler": "dpmpp_2m", "scheduler": "karras"}),
}
EDIT = {"resolution": "1 MP", "steps": 4, "cfg": 1, "sampler": "euler"}  # Vorgaben der Bearbeitungs-Werkzeuge
# Werkzeug-Modell-ID → (Anzeigename, Werkzeug, feste Felder des KI-Modells)
WERKZEUGE = {
    "local-tool-freistellen": ("Hintergrund entfernen (lokal) · BiRefNet", "freistellen", {}),
    "local-tool-freistellen~lucida": ("Hintergrund entfernen (lokal) · Lucida", "freistellen", {"modell": "lucida"}),
    "local-tool-bearbeiten": ("Bild bearbeiten (lokal) · FLUX.2 Klein 4B", "bearbeiten", {}),
    "local-tool-hintergrund": ("Hintergrund tauschen (lokal) · FLUX.2 Klein 4B", "hintergrund", {}),
    "local-tool-person": ("Person tauschen (lokal) · FLUX.2 Klein 4B", "person", {}),
    "local-tool-charakter": ("Charakter-Sheet (lokal) · FLUX.2 Klein 4B", "charakter", {}),
    "local-tool-fashion": ("Fashion-Sheet (lokal) · FLUX.2 Klein 4B", "fashion", {}),
    "local-tool-hochskalieren": ("Hochskalieren (lokal) · 4x-UltraSharp V2", "hochskalieren", {"style": "Detailtreu"}),
    "local-tool-hochskalieren~realesrgan": ("Hochskalieren (lokal) · RealESRGAN x4", "hochskalieren", {"style": "Foto"}),
    "local-tool-hochskalieren~seedvr2": ("Hochskalieren (lokal) · SeedVR2 3B", "hochskalieren", {"style": "SeedVR2"}),
}

# --- Teil 1: Benchmark – jedes Motiv auf allen vier Modellen, gleicher Seed, Vorgaben des Studios ----------
# (Schlüssel, Titel, Seitenverhältnis, was es prüft, Prompt)
BENCHMARK = [
    ("plakat", "Plakat mit Schrift", "3:4", "Typografie, Layout, Text im Bild",
     "Swiss International Style poster, bold black grotesk headline \"KI STUDIO 2026\", a huge red circle and thin "
     "grid lines, off-white paper with risograph grain, small secondary text \"LOCAL AI · NO CLOUD\", minimal, "
     "high-end graphic design"),
    ("smartphone", "Transparentes Smartphone", "1:1", "Technik, Präzision, viele Kleinteile",
     "Exploded view of a transparent smartphone, every internal component floating in precise layers: battery, "
     "camera module, circuit board with copper traces, glass back, studio product render on a soft grey seamless "
     "background, technical illustration, crisp detail"),
    ("portraet", "Editorial-Porträt", "3:4", "Haut, Augen, Fotorealismus",
     "Editorial fashion portrait of a young woman with iridescent holographic eye makeup and silver hair clips, "
     "direct flash photography, glossy magazine look, deep blue backdrop, sharp focus on the eyes, 85mm"),
    ("chrom", "Sneaker aus flüssigem Chrom", "1:1", "Spiegelungen, Material, Y2K",
     "A sneaker made of liquid chrome, melting drops of mirror-polished metal dripping onto a glossy black floor, "
     "Y2K aesthetic, reflections of a pink and cyan studio, ultra detailed 3D render"),
    ("diorama", "Isometrisches Diorama", "1:1", "Miniatur, Komposition, viele Details",
     "Isometric miniature diorama of a tiny cyberpunk ramen shop on a floating cube of street, glowing neon signs, "
     "steam, rain puddles, little customers, tilt-shift, highly detailed 3D render"),
    ("solarpunk", "Solarpunk-Stadt", "16:9", "Weite Szene, Architektur, Licht",
     "Solarpunk city at golden hour, white curved towers covered in hanging gardens, wind turbines and glass "
     "skybridges, people cycling on green boulevards, cinematic wide shot, optimistic future"),
    ("aufblasbar", "Aufblasbare 3D-Icons", "1:1", "Moderner 3D-Look, Pastell",
     "Puffy inflatable 3D objects: a game controller, a cloud and a heart, glossy pastel balloon material with "
     "soft wrinkles, floating on a lilac background, playful modern 3D design, soft shadows"),
    ("knolling", "Knolling Gaming-Setup", "4:3", "Ordnung, Zählen, viele Gegenstände",
     "Knolling flat lay of a gaming setup arranged at perfect right angles: a handheld game console with neon "
     "controllers, wireless earbuds in a case, a mechanical mini keyboard, a stylus pen, game cartridges, cables "
     "neatly coiled, top-down view, soft daylight, beige background"),
    ("dj", "Hände am DJ-Pult", "16:9", "Hände, Finger, Clublicht",
     "Close-up of a DJ's hands on a mixing console in a dark club, fingers turning knobs, neon magenta and cyan "
     "light, haze and laser beams, shallow depth of field, photo"),
    ("ukiyoe", "Ukiyo-e trifft Cyberpunk", "16:9", "Kunststil, Farbpalette",
     "The great wave in ukiyo-e woodblock print style crashing over a neon cyberpunk Tokyo skyline, Mount Fuji "
     "with a glowing antenna, traditional paper texture, limited palette of indigo, vermilion and cream"),
]
BENCH_SEED = 20261107

# --- Teil 2: Demo-Galerie – jedes Motiv auf dem Modell, das es am besten kann, in guter Qualität ----------
FLUX_HQ = {"resolution": "2 MP", "steps": 6, "cfg": 1, "sampler": "euler"}
Z_HQ = {"resolution": "2 MP", "steps": 8, "cfg": 1, "sampler": "res_multistep", "scheduler": "simple", "shift": 3}
KREA_HQ = {"resolution": "2 MP", "steps": 8, "sampler": "euler", "scheduler": "simple"}
F, Z, K = "local-flux2-klein-4b", "local-z-image-turbo", "local-krea-2"
# (Schlüssel, Titel, Modell, Seitenverhältnis, Gruppe, Prompt)
GALERIE = [
    # Objekte zum Nah-Anschauen (gut zum Freistellen und später für 3D)
    ("spinner", "Fidget Spinner aus Titan", F, "1:1", "Objekte",
     "Product photo of a premium fidget spinner made of anodized titanium with rainbow heat-tint colors, three "
     "precision bearings, edges slightly motion-blurred from spinning, on a dark graphite pedestal, studio rim "
     "light, macro detail"),
    ("kreisel", "Kampfkreisel in der Arena", F, "16:9", "Objekte",
     "A spinning battle top toy clashing in a small stadium arena, sparks flying, metal fusion wheel with dragon "
     "engravings, dramatic low angle, motion blur, action macro photography"),
    ("rennauto", "Spielzeug-Rennauto im Looping", F, "16:9", "Objekte",
     "Die-cast toy race car with flame decals speeding through an orange plastic track loop, motion blur, macro "
     "photography, shallow depth of field, kid's room in the background, vivid colors"),
    ("bausteine", "Stadt aus Klemmbausteinen", F, "4:3", "Objekte",
     "A micro city built from colorful interlocking toy bricks, tiny skyscrapers, a monorail, trees made of bricks, "
     "macro photograph, tilt-shift, soft morning light"),
    ("fueller", "Füller mit durchsichtigem Körper", F, "16:9", "Objekte",
     "A luxury fountain pen with a translucent smoky body showing the ink reservoir, gold nib, lying on handmade "
     "paper next to an ink splash, editorial product photography, soft side light"),
    ("ohrhoerer", "Kabellose Ohrhörer", F, "1:1", "Objekte",
     "Wireless earbuds floating above an open transparent charging case with visible internal components, clean "
     "white studio, soft gradient shadows, minimal premium product render"),
    ("konsole", "Handheld-Konsole", F, "16:9", "Objekte",
     "Futuristic handheld game console with detachable neon blue and red controllers, glowing screen showing a "
     "pixel-art game, on a glossy desk with RGB reflections, product photography"),
    ("kopfhoerer", "Retro-Futur-Kopfhörer", F, "1:1", "Objekte",
     "Retro-futuristic over-ear headphones in orange and cream, 1970s space age design, soft plastic and brushed "
     "aluminium, on a round podium, studio product photo"),
    ("tastatur", "Tastenkappe mit Koi-Teich", F, "16:9", "Objekte",
     "Mechanical keyboard with artisan keycaps, one tiny resin keycap with a koi pond inside, pastel colorway, "
     "macro photography, bokeh, desk setup"),
    ("vinylfigur", "Designer-Vinylfigur", F, "3:4", "Objekte",
     "Designer vinyl art toy of a cute astronaut bear, matte pastel finish, standing on a turntable display, "
     "collectible toy photography, soft studio light"),
    ("parfum", "Glas-Parfumflakon", F, "3:4", "Objekte",
     "Sculptural glass perfume bottle with a liquid gradient from amber to violet, caustic light patterns on the "
     "table, luxury product photography, minimal stone props"),
    ("sammelkarte", "Holografische Sammelkarte", F, "3:4", "Objekte",
     "A holographic trading card of a legendary crystal dragon, rainbow foil reflections, the card held at an "
     "angle under a spotlight, macro, sharp details"),
    ("sofortbild", "Sofortbildkamera", F, "4:3", "Objekte",
     "Pastel mint instant camera ejecting a photo, on a sunny picnic blanket, 35mm film photography look, warm tones"),
    ("drohne", "Renn-Drohne", K, "16:9", "Objekte",
     "A tiny FPV racing drone hovering in a neon-lit warehouse, propellers blurred, light trails, cinematic action shot"),
    # Grafik- und Designstile
    ("bauhaus", "Bauhaus-Plakat", Z, "3:4", "Design & Grafik",
     "Bauhaus exhibition poster, geometric shapes in red, yellow and blue, bold sans-serif text \"FORM FOLGT KI\", "
     "clean layout, screenprint texture"),
    ("neonschild", "Neon-Schild", Z, "16:9", "Design & Grafik",
     "A neon sign on a dark brick wall that reads \"OPEN ALL NIGHT\" in pink cursive letters, glowing, wet street "
     "reflection below, night photo"),
    ("glas", "Glasmorphismus", F, "16:9", "Design & Grafik",
     "Abstract 3D composition of frosted glass shapes and glowing gradient orbs, glassmorphism, soft blur, pastel "
     "aurora colors, modern wallpaper"),
    ("memphis", "Memphis-Wohnzimmer", F, "1:1", "Design & Grafik",
     "Interior of a Memphis design living room, squiggles, terrazzo, bold primary colors, playful furniture, "
     "1980s revival, architectural photo"),
    ("filz", "Filz-Miniaturwelt", F, "4:3", "Design & Grafik",
     "Needle-felted wool miniature of a cozy forest village with mushroom houses and a tiny felt fox, handcrafted "
     "textures, macro photography, soft light"),
    ("papier", "Papierschnitt-Landschaft", F, "16:9", "Design & Grafik",
     "Layered papercut art of a mountain landscape at dusk, many depth layers, warm backlight shining through, "
     "shadow box style"),
    ("lowpoly", "Low-Poly-Insel", F, "1:1", "Design & Grafik",
     "Low poly floating island with a lighthouse and a waterfall, pastel colors, soft global illumination, game "
     "art 3D render"),
    ("pixel", "Pixel-Art-Café", F, "16:9", "Design & Grafik",
     "Detailed pixel art of a rainy night café in a cozy anime city, warm window light, a cat on the counter, "
     "16-bit style"),
    ("synthwave", "Synthwave-Roadtrip", K, "16:9", "Design & Grafik",
     "Retro synthwave sunset, a sports car driving on a neon grid highway towards a giant striped sun, palm "
     "silhouettes, VHS glow"),
    # Foto und Film
    ("noir", "Neon-Noir-Gasse", K, "9:16", "Foto & Film",
     "Film still, a lone figure with an umbrella in a narrow Tokyo alley at night, neon reflections in puddles, "
     "anamorphic lens flares, moody cinematic color grading"),
    ("goldfisch", "Goldfisch über der Altstadt", K, "16:9", "Foto & Film",
     "Surreal photograph of a giant goldfish floating gracefully above a quiet European old town at dawn, mist, "
     "Magritte inspired, dreamy"),
    ("brutalismus", "Brutalismus in der Wüste", F, "16:9", "Foto & Film",
     "Brutalist concrete museum in the desert at sunset, monumental cantilevered shapes, a single tiny person, "
     "long shadows, architectural photography"),
    ("pfirsich", "Pfirsich-Splash", F, "4:3", "Foto & Film",
     "High-speed food photography: a ripe peach splashing into sparkling water, droplets frozen in mid-air, vibrant "
     "orange on a deep teal background"),
    ("tau", "Tautropfen im Netz", F, "1:1", "Foto & Film",
     "Extreme macro of dew drops on a spider web at sunrise, each drop reflecting the meadow, bokeh, nature photography"),
    ("doppel", "Doppelbelichtung", F, "3:4", "Foto & Film",
     "Double exposure portrait: silhouette of a woman's profile filled with a misty pine forest and flying birds, "
     "monochrome with a touch of teal"),
    ("mars", "Gewächshaus auf dem Mars", K, "16:9", "Foto & Film",
     "A greenhouse dome on Mars, lush tropical plants inside, red desert outside, an astronaut gardener, cinematic sci-fi"),
    # Vorlagen für die Werkzeuge
    ("streetwear", "Streetwear-Lookbook", F, "3:4", "Mode & Figuren",
     "Full-body streetwear lookbook photo: a young man in an oversized techwear jacket with reflective straps, cargo "
     "pants and chunky sneakers, standing in front of a concrete wall with graffiti, flash photography"),
    ("roboter", "Roboter-Maskottchen", F, "1:1", "Mode & Figuren",
     "Character design of a cute retro robot mascot with a round CRT screen face showing a smile, orange and teal "
     "paint, full body, standing pose, plain white background, 3D toy render"),
    ("mann", "Porträt mit Bart und Brille", F, "3:4", "Mode & Figuren",
     "Portrait photo of a smiling middle-aged man with a grey beard and round glasses, wearing a denim jacket, "
     "neutral studio background, natural window light"),
]
GALERIE_EINSTELLUNGEN = {F: FLUX_HQ, Z: Z_HQ, K: KREA_HQ}

# --- Teil 3: Werkzeuge – auf Bildern aus Benchmark ("b:<schlüssel>:<modell>") und Galerie ("g:<schlüssel>") ----
# (Schlüssel, Titel, Werkzeug-Modell, Quelle, Vorlagen, Prompt, Einstellungen)
WERKZEUGTEST = [
    ("frei-spinner", "Freistellen: Fidget Spinner", "local-tool-freistellen", "g:spinner", [], "", {}),
    ("frei-portraet-b", "Freistellen: Porträt (BiRefNet)", "local-tool-freistellen", "b:portraet:local-flux2-klein-4b",
     [], "", {}),
    ("frei-portraet-l", "Freistellen: Porträt (Lucida)", "local-tool-freistellen~lucida",
     "b:portraet:local-flux2-klein-4b", [], "", {}),
    ("frei-figur", "Freistellen: Vinylfigur (Lucida)", "local-tool-freistellen~lucida", "g:vinylfigur", [], "", {}),
    ("edit-auto", "Bearbeiten: Auto mattschwarz", "local-tool-bearbeiten", "g:rennauto", [],
     "Make the toy car matte black with gold rims and gold flame decals, keep everything else the same", EDIT),
    ("edit-vorlage", "Bearbeiten mit Vorlage: Figur auf den Tisch", "local-tool-bearbeiten", "g:konsole", ["g:vinylfigur"],
     "Place the astronaut bear toy from @Bild2 on the desk next to the game console, same lighting", EDIT),
    ("edit-2mp", "Bearbeiten 2 MP: Kopfhörer in Chrom", "local-tool-bearbeiten", "g:kopfhoerer", [],
     "Turn the headphones into polished mirror chrome, keep the shape and the podium", {**EDIT, "resolution": "2 MP"}),
    ("bg-ohrhoerer", "Hintergrund: Ohrhörer auf Marmor", "local-tool-hintergrund", "g:ohrhoerer", [],
     "A polished white marble table in a sunlit modern apartment with plants, soft morning light", EDIT),
    ("bg-streetwear", "Hintergrund: Tokio bei Nacht", "local-tool-hintergrund", "g:streetwear", [],
     "A neon-lit Tokyo street at night in the rain, reflections on the wet asphalt", EDIT),
    ("person", "Person tauschen", "local-tool-person", "g:streetwear", ["g:mann"], "", EDIT),
    ("charakter", "Charakter-Sheet: Roboter", "local-tool-charakter", "g:roboter", [], "",
     {**EDIT, "aspectRatio": "16:9"}),
    ("fashion", "Fashion-Sheet: Streetwear", "local-tool-fashion", "g:streetwear", [], "", EDIT),
    ("up-ultra-2x", "Hochskalieren 2x: UltraSharp", "local-tool-hochskalieren", "b:aufblasbar:local-flux2-klein-4b",
     [], "", {"factor": "2x"}),
    ("up-ultra-4x", "Hochskalieren 4x: UltraSharp", "local-tool-hochskalieren", "b:ukiyoe:local-flux2-klein-4b",
     [], "", {"factor": "4x"}),
    ("up-esrgan", "Hochskalieren 2x: RealESRGAN", "local-tool-hochskalieren~realesrgan",
     "b:portraet:local-z-image-turbo", [], "", {"factor": "2x"}),
    ("up-seedvr2", "Hochskalieren 2x: SeedVR2", "local-tool-hochskalieren~seedvr2", "b:dj:local-flux2-klein-4b",
     [], "", {"factor": "2x"}),
    ("up-seedvr2-4x", "Hochskalieren „4x“: SeedVR2", "local-tool-hochskalieren~seedvr2",
     "b:smartphone:local-flux2-klein-4b", [], "", {"factor": "4x"}),
    # „Bild als Vorlage“ der Bildmodelle (kein eigenes Werkzeug, Quelle + Stärke)
    ("vorlage-z", "Bild als Vorlage: Kamera aus Knete (Z-Image)", "local-z-image-turbo", "g:sofortbild", [],
     "The same instant camera as a claymation figure made of colorful plasticine, handmade look",
     {**MODELLE["local-z-image-turbo"][2], "aspectRatio": "4:3", "strength": 0.6}),
    ("vorlage-k", "Bild als Vorlage: Museum im Schneesturm (Krea 2)", "local-krea-2", "g:brutalismus", [],
     "The same brutalist museum in a heavy winter snowstorm at blue hour, warm lit windows",
     {**MODELLE["local-krea-2"][2], "aspectRatio": "16:9", "strength": 0.5}),
]


# --- Premium-Galerie: jedes Modell bei dem, was es im Bildtest am besten konnte -------------------------------
# Krea 2: Licht, Menschen, Kino-Stimmung, Ordnung, kurze Schrift · FLUX.2 Klein: Produkte, Material, Kunststile ·
# Z-Image: Hände und viele einzelne Gegenstände. Keine lange Schrift bei FLUX/Z-Image, kein Pixel-Art.
KREA_P = {"resolution": "2 MP", "steps": 12, "sampler": "euler", "scheduler": "simple"}
FLUX_P = {"resolution": "2 MP", "steps": 8, "cfg": 1, "sampler": "euler"}
FLUX_4 = {**FLUX_P, "resolution": "4 MP"}
Z_P = {"resolution": "2 MP", "steps": 10, "cfg": 1, "sampler": "res_multistep", "scheduler": "simple", "shift": 3}
# (Schlüssel, Titel, Modell, Seitenverhältnis, Gruppe, Prompt, Einstellungen)
PREMIUM = [
    ("ramenbar", "Ramen-Bar im Regen", K, "16:9", "Krea 2 · Licht und Stimmung",
     "Cinematic film still of a tiny ramen bar in Tokyo at night, an old chef behind the counter, steam rising from "
     "bowls, rain running down the window, a glowing red neon sign that reads \"RAMEN\", warm and cold light, "
     "anamorphic, 35mm film grain", KREA_P),
    ("astronautin", "Astronautin", K, "3:4", "Krea 2 · Licht und Stimmung",
     "Close portrait of a female astronaut with freckles, helmet visor open, the visor reflecting planet Earth, "
     "soft blue rim light and warm key light, tiny floating dust, shallow depth of field, editorial photography",
     KREA_P),
    ("observatorium", "Observatorium unter der Milchstraße", K, "16:9", "Krea 2 · Licht und Stimmung",
     "A small mountain observatory on a snowy alpine ridge at blue hour, the milky way rising above, warm light "
     "from the open dome, a lone astronomer with a lantern, long exposure, breathtaking landscape photography",
     KREA_P),
    ("wikinger", "Wikinger im Nebel", K, "3:4", "Krea 2 · Licht und Stimmung",
     "Cinematic portrait of an old viking warrior with a braided grey beard and scars, fur cloak, fog and torch "
     "light, piercing eyes, rain drops, dark moody color grading, ultra detailed skin", KREA_P),
    ("unterwasser", "Unterwasser-Suite", K, "16:9", "Krea 2 · Licht und Stimmung",
     "Luxury underwater hotel suite, a huge curved window with a humpback whale gliding past, rays of sunlight "
     "through the water, white linen bed, calm turquoise light, architectural interior photography", KREA_P),
    ("cafeplakat", "Plakat „CAFÉ LUMIÈRE“", K, "3:4", "Krea 2 · Ordnung und Schrift",
     "Elegant art deco travel poster for a Paris café, headline \"CAFÉ LUMIÈRE\" in gold letters, a woman with "
     "a coffee cup on a balcony over Paris at dusk, flat colors, fine grain, high-end illustration", KREA_P),
    ("fotoknolling", "Knolling: Fotoausrüstung", K, "4:3", "Krea 2 · Ordnung und Schrift",
     "Knolling flat lay of vintage film photography gear arranged at perfect right angles: a rangefinder camera, "
     "three lenses, film rolls, a light meter, a lens cloth, a notebook, on a sage green background, top-down, "
     "soft daylight", KREA_P),
    ("radwerkstatt", "Isometrische Fahrradwerkstatt", K, "1:1", "Krea 2 · Ordnung und Schrift",
     "Isometric cutaway diorama of a cozy bicycle repair shop on a cube, tools on pegboards, a mechanic fixing a "
     "red bike, a cat on the counter, warm lamps, plants, highly detailed 3D render, soft shadows", KREA_P),
    ("uhr", "Uhrwerk, explodiert", F, "1:1", "FLUX.2 Klein · Produkt und Material",
     "Exploded view of a luxury mechanical wristwatch, every gear, spring and jewel bearing floating in precise "
     "layers above the open case, polished steel and rose gold, black background, studio lighting, hyper detailed",
     FLUX_4),
    ("glassneaker", "Sneaker aus Glas und Neon", F, "1:1", "FLUX.2 Klein · Produkt und Material",
     "A sneaker made of frosted glass with glowing neon tubes inside the sole, on a reflective black podium, "
     "magenta and cyan light, futuristic product render", FLUX_P),
    ("kaffeemaschine", "Kaffeemaschine im Bauhaus-Stil", F, "4:3", "FLUX.2 Klein · Produkt und Material",
     "Product photo of a minimalist home espresso machine with a chrome portafilter, a steam wand and two small "
     "espresso cups on the drip tray, 1960s German industrial design, matte white body with one orange dial, on a "
     "light grey kitchen counter, soft studio light", FLUX_P),
    ("gold", "Krone aus flüssigem Gold", F, "1:1", "FLUX.2 Klein · Produkt und Material",
     "A splash of liquid gold frozen in mid-air forming a crown, droplets flying, pure black background, "
     "high-speed photography, rich reflections", FLUX_P),
    ("keramik", "Keramik-Roboter", F, "4:3", "FLUX.2 Klein · Produkt und Material",
     "Three small glazed ceramic toy robots on a wooden shelf, speckled glaze in mint, coral and cream, "
     "handmade imperfections, soft window light, still life photography", FLUX_P),
    ("glasfrosch", "Glasfrosch", F, "4:3", "FLUX.2 Klein · Natur und Kunst",
     "Macro photograph of a glass frog on a bright green leaf, translucent belly showing its tiny heart, water "
     "droplets, rainforest bokeh", FLUX_P),
    ("kraniche", "Origami-Kraniche über Kyoto", F, "16:9", "FLUX.2 Klein · Natur und Kunst",
     "Hundreds of folded paper origami cranes with sharp creases and visible paper texture, in pastel colors, "
     "hanging and floating above a quiet Kyoto street at sunrise, traditional wooden houses, red lanterns, soft "
     "light, poetic photograph", FLUX_P),
    ("konzeptauto", "Retro-Futur-Konzeptauto", F, "16:9", "FLUX.2 Klein · Produkt und Material",
     "A 1960s retro-futuristic concept car from the space age: a transparent glass bubble canopy instead of a "
     "roof, long sharp tail fins, a jet turbine at the back, mint green and chrome, parked in a white studio with "
     "a curved cyclorama, studio product photography", FLUX_4),
    ("drache", "Ukiyo-e-Drache", F, "16:9", "FLUX.2 Klein · Natur und Kunst",
     "Ukiyo-e woodblock print of a giant dragon coiling around a modern Tokyo tower, waves and clouds in Hokusai "
     "style, indigo, vermilion and cream, traditional paper texture", FLUX_P),
    ("bonsai", "Galaxie-Bonsai", F, "1:1", "FLUX.2 Klein · Natur und Kunst",
     "A tiny bonsai tree inside a glass sphere that contains a swirling galaxy and stars, on a dark wooden "
     "stand, magical, macro product photography", FLUX_P),
    ("fuchs", "Fuchs-Abenteurer", F, "1:1", "FLUX.2 Klein · Natur und Kunst",
     "Character design of a cute fox explorer with a leather backpack, compass and goggles, full body, standing "
     "pose, plain white background, stylized 3D animation look", FLUX_P),
    ("toepfern", "Hände an der Töpferscheibe", Z, "4:3", "Z-Image · Hände und Details",
     "Close-up of two hands shaping wet clay on a spinning pottery wheel, clay dripping between the fingers, warm "
     "workshop light, shallow depth of field, photo", Z_P),
    ("latteart", "Latte Art", Z, "4:3", "Z-Image · Hände und Details",
     "Barista's hands pouring milk into a cappuccino, forming a perfect rosetta latte art, ceramic cup, wooden "
     "counter, morning light, close-up photo", Z_P),
    ("pianist", "Hände am Flügel", Z, "16:9", "Z-Image · Hände und Details",
     "Close-up of a pianist's hands on the keys of a grand piano, dramatic side light, dust in the air, shallow "
     "depth of field, black and white photography", Z_P),
    ("gewuerze", "Gewürzmarkt", Z, "16:9", "Z-Image · Hände und Details",
     "A spice market stall in Marrakech with dozens of perfect cones of colorful spices, saffron, paprika, "
     "turmeric, dried roses, brass scales, warm afternoon light, travel photography", Z_P),
    ("schach", "Schachpartie", Z, "16:9", "Z-Image · Hände und Details",
     "Close-up of a hand moving a white knight on a classic chess board with light and dark squares during a "
     "tense game, black and white wooden pieces around, warm lamp light, shallow depth of field, photo", Z_P),
]
PREMIUM_WERKZEUGE = [
    ("p-uhr-tisch", "Hintergrund: Uhrwerk auf dem Schreibtisch", "local-tool-hintergrund", "p:uhr", [],
     "On a dark walnut desk next to a leather notebook and a fountain pen, warm desk lamp light", EDIT),
    ("p-fuchs-sheet", "Charakter-Sheet: Fuchs-Abenteurer", "local-tool-charakter", "p:fuchs", [], "",
     {**EDIT, "aspectRatio": "16:9"}),
    ("p-sneaker-frei", "Freistellen: Glas-Sneaker (Lucida)", "local-tool-freistellen~lucida", "p:glassneaker", [],
     "", {}),
    ("p-sneaker-orange", "Bearbeiten: Neon in Orange", "local-tool-bearbeiten", "p:glassneaker", [],
     "Change the neon tubes and the lighting to warm orange and amber, keep the glass sneaker and the podium",
     EDIT),
    ("p-astronautin-oel", "Bild als Vorlage: Astronautin als Ölgemälde", "local-krea-2", "p:astronautin", [],
     "The same astronaut woman as a Renaissance oil painting, visible brush strokes, warm varnish",
     {**MODELLE["local-krea-2"][2], "aspectRatio": "3:4", "strength": 0.6}),
    ("p-drache-4x", "Hochskalieren 4x: Ukiyo-e-Drache", "local-tool-hochskalieren", "p:drache", [], "",
     {"factor": "4x"}),
]

def http(method, url, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Content-Type": "application/json", "Authorization": "bildtest"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    return json.loads(raw) if raw[:1] in (b"{", b"[") else raw


def fehlertext(err):
    if isinstance(err, urllib.error.HTTPError):
        try:
            return f"HTTP {err.code}: {json.loads(err.read()).get('detail') or ''}".strip()
        except ValueError:
            return f"HTTP {err.code}"
    return str(err)


def comfy_lebt():
    try:
        stats = http("GET", f"{COMFY}/system_stats", timeout=10)
        gpu = (stats.get("devices") or [{}])[0]
        return True, round((gpu.get("vram_total", 0) - gpu.get("vram_free", 0)) / 2**30, 1)
    except Exception:  # noqa: BLE001
        return False, None


def warte_auf_comfy(sekunden=180):
    ende = time.time() + sekunden
    while time.time() < ende:
        if comfy_lebt()[0]:
            return True
        time.sleep(5)
    return False


def seitenverhaeltnis(text):
    try:
        w, h = (float(x) for x in str(text).split(":"))
        return w / h
    except ValueError:
        return 1.0


def bild_pruefen(url):
    """Größe und Auffälligkeiten: schwarz, einfarbig, verwaschen, Rauschen (wie modelltest.py)."""
    raw = http("GET", url, timeout=120)
    bild = Image.open(io.BytesIO(raw))
    durchsichtig = bild.mode in ("RGBA", "LA") and bild.getchannel("A").getextrema()[0] < 255
    grau = bild.convert("L")
    stat = ImageStat.Stat(grau)
    mittel, streuung = stat.mean[0], stat.stddev[0]
    klein = grau.resize((512, max(1, round(512 * grau.height / grau.width))))
    px = klein.load()
    sprung = sum(abs(px[x + 1, y] - px[x, y]) for y in range(klein.height) for x in range(klein.width - 1))
    sprung /= (klein.width - 1) * klein.height
    rauschen = sprung / (streuung + 1e-6)
    befund = []
    if mittel < 6:
        befund.append("fast schwarz")
    elif streuung < 3:
        befund.append("einfarbig")
    elif streuung < 15:
        befund.append(f"verwaschen? (Kontrast {streuung:.0f})")
    if rauschen > 0.6:
        befund.append(f"Rauschen? ({rauschen:.2f})")
    return {"breite": bild.width, "hoehe": bild.height, "helligkeit": round(mittel, 1), "kontrast": round(streuung, 1),
            "rauschwert": round(rauschen, 3), "durchsichtig": durchsichtig, "befund": befund}


def verlauf(eintrag):
    http("POST", f"{BRUECKE}/local/state", {"upsertRuns": [eintrag]})


def auftrag(teil, schluessel, titel, modell, label, pfad, body, einstellungen, prompt):
    """Ein Auftrag wie aus dem Studio: abschicken, im Verlauf eintragen, warten, Bild prüfen."""
    ergebnis = {"teil": teil, "key": schluessel, "titel": titel, "modell": modell, "label": label,
                "einstellungen": einstellungen, "prompt": prompt, "id": None}
    eintrag = {"surface": "image", "modelId": modell, "modelLabel": label.split(" · ")[0], "prompt": prompt,
               "settings": einstellungen, "projectId": PROJEKTE[teil]["id"],
               "aspect": seitenverhaeltnis(einstellungen.get("aspectRatio")),
               "status": "running", "urls": [], "createdAt": int(time.time() * 1000)}
    start = time.time()
    try:
        antwort = http("POST", f"{BRUECKE}/{pfad}", body)
    except Exception as err:  # noqa: BLE001
        ergebnis.update(status="abgelehnt", fehler=fehlertext(err), sekunden=0)
        return ergebnis
    request_id = antwort["request_id"]
    eintrag.update(id=request_id, requestId=request_id)
    ergebnis["id"] = request_id
    verlauf(eintrag)
    status, vram_spitze = {}, 0.0
    while time.time() - start < ZEITLIMIT:
        try:
            status = http("GET", f"{BRUECKE}/requests/{request_id}/status")
        except Exception as err:  # noqa: BLE001
            status = {"status": "failed", "error": {"detail": fehlertext(err)}}
        vram = comfy_lebt()[1]
        if vram:
            vram_spitze = max(vram_spitze, vram)
        if status.get("status") in ("completed", "failed", "canceled"):
            break
        time.sleep(2)
    else:
        status = {"status": "failed", "error": {"detail": f"Zeitlimit {ZEITLIMIT // 60} min überschritten"}}
        try:
            http("POST", f"{BRUECKE}/requests/{request_id}/cancel")
        except Exception:  # noqa: BLE001
            pass
    ergebnis.update(sekunden=round(time.time() - start, 1), vram_gb=vram_spitze or None, comfy_lebt=comfy_lebt()[0])
    if status.get("status") == "completed":
        urls = [img["url"] for img in status.get("images") or []]
        ergebnis.update(status="fertig", urls=urls)
        try:
            ergebnis["bild"] = bild_pruefen(urls[0])
            eintrag.update(aspect=ergebnis["bild"]["breite"] / ergebnis["bild"]["hoehe"], measured=True)
        except Exception as err:  # noqa: BLE001
            ergebnis["bild"] = {"befund": [f"Bild nicht lesbar: {err}"]}
        eintrag.update(status="completed", urls=urls)
    else:
        detail = (status.get("error") or {}).get("detail") or status.get("status") or "unbekannt"
        ergebnis.update(status="fehler", fehler=detail)
        eintrag.update(status="failed", error=detail)
    try:
        verlauf(eintrag)
    except Exception as err:  # noqa: BLE001
        ergebnis["verlauf_fehler"] = fehlertext(err)
    return ergebnis


def bild_body(modell, einstellungen, prompt, quelle=None):
    """Wie toPlatform der Bildmodelle (local-images.ts, local-sdxl.ts)."""
    body = {"prompt": prompt, "aspect_ratio": einstellungen.get("aspectRatio")}
    if modell != "local-sdxl":
        body["resolution"] = einstellungen.get("resolution")
    if quelle:
        body.update(source_image_url=quelle, strength=einstellungen.get("strength"))
    for key in ("steps", "cfg", "sampler", "scheduler", "shift", "seed"):
        if key in einstellungen:
            body[key] = einstellungen[key]
    return body


def faelle_benchmark():
    # nach Modell gruppiert (spart das Umladen); innerhalb gleiche Reihenfolge und gleicher Seed
    for modell, (label, pfad, vorgaben) in MODELLE.items():
        for schluessel, titel, seite, _, prompt in BENCHMARK:
            e = {**vorgaben, "aspectRatio": seite, "seed": BENCH_SEED}
            yield (f"{schluessel}:{modell}", titel, modell, label, pfad, bild_body(modell, e, prompt), e, prompt)


def faelle_galerie():
    for i, (schluessel, titel, modell, seite, _, prompt) in enumerate(GALERIE):
        label, pfad, _ = MODELLE[modell]
        e = {**GALERIE_EINSTELLUNGEN[modell], "aspectRatio": seite, "seed": BENCH_SEED + 100 + i}
        yield (schluessel, titel, modell, label, pfad, bild_body(modell, e, prompt), e, prompt)


def faelle_premium(versuche):
    for i, (schluessel, titel, modell, seite, _, prompt, einstellungen) in enumerate(PREMIUM):
        label, pfad, _ = MODELLE[modell]
        # jeder neue Versuch („nochmal“) bekommt einen anderen Seed
        e = {**einstellungen, "aspectRatio": seite, "seed": BENCH_SEED + 500 + i + 7919 * versuche.get(schluessel, 0)}
        yield (schluessel, titel, modell, label, pfad, bild_body(modell, e, prompt), e, prompt)


def faelle_werkzeuge(adressen, liste=None):
    for schluessel, titel, modell, quelle, vorlagen, prompt, einstellungen in liste or WERKZEUGTEST:
        q = adressen.get(quelle)
        refs = [adressen.get(v) for v in vorlagen]
        if not q or not all(refs):
            yield (schluessel, titel, modell, None, None, {"_fehlt": [quelle, *vorlagen]}, einstellungen, prompt)
            continue
        if modell in MODELLE:  # „Bild als Vorlage“ eines Bildmodells
            label, pfad, _ = MODELLE[modell]
            yield (schluessel, titel, modell, label, pfad, bild_body(modell, einstellungen, prompt, q), einstellungen,
                   prompt)
            continue
        label, werkzeug, fest = WERKZEUGE[modell]
        body = {"prompt": prompt, "source_image_url": q, "reference_image_urls": refs, **einstellungen, **fest,
                "aspect_ratio": einstellungen.get("aspectRatio")}
        if werkzeug == "charakter":  # das Charakter-Sheet nimmt die Figur als Vorlage, nicht als Quelle
            body.update(source_image_url=None, reference_image_urls=[q, *refs])
        yield (schluessel, titel, modell, label, f"local/tool/{werkzeug}", body, einstellungen, prompt)


def adressen_aus(ergebnisse):
    """Schlüssel → gültige Adresse (die Brücke benennt fertige Bilder um; die gültige steht im Verlauf)."""
    try:
        aktuell = {r["id"]: r.get("urls") for r in http("GET", f"{BRUECKE}/local/state")["runs"]}
    except Exception:  # noqa: BLE001
        aktuell = {}
    out = {}
    for r in ergebnisse:
        urls = aktuell.get(r.get("id")) or r.get("urls")
        if r["status"] == "fertig" and urls:
            r["urls"] = urls
            vorsilbe = {"benchmark": "b:", "galerie": "g:", "premium": "p:"}.get(r["teil"], "w:")
            out[vorsilbe + r["key"]] = urls[0]
    return out


def speichern(ergebnisse):
    os.makedirs(os.path.dirname(ROHDATEN), exist_ok=True)
    with open(ROHDATEN + ".tmp", "w") as fh:
        json.dump(ergebnisse, fh, indent=1, ensure_ascii=False)
    os.replace(ROHDATEN + ".tmp", ROHDATEN)


def main():
    args = sys.argv[1:]
    teile = [t for t in args if t in PROJEKTE] or STANDARD_TEILE
    # „nachholen“: nur, was noch nicht fertig ist (z. B. nach einem Absturz); das Fertige bleibt stehen
    # „nochmal A B …“: nur diese Motive neu, mit anderem Seed; die alte Fassung wandert in den Ausschuss
    nochmal = set(args[args.index("nochmal") + 1:]) if "nochmal" in args else set()
    nachholen = "nachholen" in args or bool(nochmal)
    ergebnisse = []
    if os.path.exists(ROHDATEN):
        with open(ROHDATEN) as fh:
            ergebnisse = json.load(fh)
    versuche = {}
    jetzt = int(time.time() * 1000)
    for r in ergebnisse:
        if r["teil"] in teile and r["key"] in nochmal:
            versuche[r["key"]] = r.get("versuch", 0) + 1
            r["teil"] = "ausschuss"
            if r.get("id"):
                http("POST", f"{BRUECKE}/local/state", {"upsertProjects": [{**AUSSCHUSS, "createdAt": jetzt,
                                                                           "updatedAt": jetzt}]})
                lauf = next((x for x in http("GET", f"{BRUECKE}/local/state")["runs"] if x["id"] == r["id"]), None)
                if lauf:
                    verlauf({**lauf, "projectId": AUSSCHUSS["id"]})
    ergebnisse = [r for r in ergebnisse if r["teil"] not in teile or (nachholen and r["status"] == "fertig")]
    erledigt = {(r["teil"], r["key"]) for r in ergebnisse}
    http("POST", f"{BRUECKE}/local/state", {"upsertProjects": [
        {**PROJEKTE[t], "createdAt": jetzt, "updatedAt": jetzt} for t in teile]})
    for teil in teile:
        faelle = list(faelle_benchmark() if teil == "benchmark" else faelle_galerie() if teil == "galerie"
                      else faelle_premium(versuche) if teil == "premium"
                      else faelle_werkzeuge(adressen_aus(ergebnisse), PREMIUM_WERKZEUGE if teil == "premiumwerkzeuge"
                                            else None))
        for nummer, (schluessel, titel, modell, label, pfad, body, einstellungen, prompt) in enumerate(faelle, 1):
            if (teil, schluessel) in erledigt:
                continue
            if pfad is None:
                ergebnisse.append({"teil": teil, "key": schluessel, "titel": titel, "modell": modell,
                                   "label": modell, "status": "übersprungen",
                                   "fehler": f"Vorlage fehlt: {', '.join(body['_fehlt'])}"})
                print(f"[{teil} {nummer}/{len(faelle)}] {titel}: übersprungen (Vorlage fehlt)", flush=True)
                continue
            if not comfy_lebt()[0]:
                print("ComfyUI antwortet nicht – warte bis zu 3 Minuten …", flush=True)
                if not warte_auf_comfy():
                    print(f"Abbruch: ComfyUI war vor {teil} {nummer} nicht mehr erreichbar.", flush=True)
                    speichern(ergebnisse)
                    return
            print(f"[{teil} {nummer}/{len(faelle)}] {titel} – {label}", flush=True)
            r = auftrag(teil, schluessel, titel, modell, label, pfad, body, einstellungen, prompt)
            if versuche.get(schluessel):
                r["versuch"] = versuche[schluessel]
            befund = "; ".join((r.get("bild") or {}).get("befund") or []) or r.get("fehler") or "ok"
            groesse = f"{r['bild']['breite']}×{r['bild']['hoehe']}" if "breite" in (r.get("bild") or {}) else ""
            print(f"    → {r['status']} nach {r.get('sekunden', 0):.0f} s, {groesse}, VRAM {r.get('vram_gb')} GB: "
                  f"{befund}", flush=True)
            ergebnisse.append(r)
            speichern(ergebnisse)
    adressen_aus(ergebnisse)
    speichern(ergebnisse)
    print(f"Fertig. Rohdaten: {ROHDATEN}", flush=True)


if __name__ == "__main__":
    main()
