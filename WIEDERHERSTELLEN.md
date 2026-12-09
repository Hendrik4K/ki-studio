# KI-Studio wiederherstellen

Mit dieser Anleitung ziehst du das KI-Studio auf einen anderen Linux-Rechner um oder baust es neu auf.
Das Repo enthält den **eigenen Code** des Studios (≈ 140 MB). Nicht enthalten, weil zu groß, gekauft oder privat:

- Modelle (≈ 120 GB für ComfyUI, dazu Sprachmodelle, Musik und Vocals),
- virtuelle Python-Umgebungen, ComfyUI und andere Fremdprojekte,
- die 3D-Bibliothek `Bibliothek/` mit den gekauften DAZ-Figuren (≈ 60 GB),
- Ergebnisse, Sicherungen, Verlaufsdaten (`studio-daten.json`) und alle Schlüssel.

Alles davon lässt sich mit den Angaben hier neu aufbauen. Die genauen Stände stehen in `umgebungen/`.

Originalsystem (Stand 09.12.2026): Fedora 44, AMD Radeon RX 7800 XT (16 GB, gfx1101), 64 GB RAM, Python 3.14,
Node 24 + pnpm 10, Blender 5.2 LTS, ffmpeg 8, Ollama 0.40, PyTorch 2.15 + ROCm 10 aus den PyTorch-Paketen.
Details: `umgebungen/system.txt`.

> **Stand neu erfassen:** `umgebungen/erfassen.sh` schreibt Programmversionen, Ollama-Modelle, die Commits der
> Fremdprojekte und die Paketlisten aller Python-Umgebungen neu nach `umgebungen/`. Vor jedem Umzug einmal
> laufen lassen und committen.

## 1. Repo und Grundprogramme (Linux)

```bash
git clone https://github.com/Hendrik4K/ki-studio.git ~/ki-studio
sudo dnf install python3 python3-pillow python3-numpy nodejs pnpm blender ffmpeg git rsync
```

Die Brücke (`comfy-bruecke.py`) läuft mit dem System-Python und braucht nur Pillow und NumPy.

Ollama: die neuere offizielle Version nach `~/.local/opt/ollama` (siehe `ki-studio-start.sh`), dann die
Sprachmodelle aus `umgebungen/system.txt` holen, z. B. `ollama pull gemma4:26b-a4b` (Übersetzung, Beschreibungen,
Stoff-Steckbrief).

## 2. ComfyUI

```bash
cd ~/ki-studio
git clone https://github.com/comfyanonymous/ComfyUI.git
git -C ComfyUI checkout <Commit aus umgebungen/fremdprojekte.txt>
python3 -m venv ComfyUI/venv
ComfyUI/venv/bin/pip install -r umgebungen/pip-ComfyUI-venv.txt      # torch/torchvision/torchaudio +rocm10.0
cp -r comfyui-erweiterung/ki-studio-workflow ComfyUI/custom_nodes/
```

Die `+rocm`-Pakete kommen vom PyTorch-Index (`--index-url https://download.pytorch.org/whl/rocm…`). Findet `pip`
sie nicht, zuerst torch einzeln von dort installieren, dann den Rest der Liste. Bei Nvidia die CUDA-Fassung nehmen.
Weitere Erweiterungen braucht ComfyUI nicht. Startoptionen und ihre Gründe (Stabilität auf der RX 7800 XT) stehen
als Kommentare in `comfyui-start.sh`.

## 3. Modelle

`MODELLE.md` nennt jede Datei mit Zielordner und Größe. `umgebungen/modelle-quellen.tsv` enthält die offiziellen
Download-Adressen und `umgebungen/modelle-pruefsummen-sha256.txt` die SHA-256-Prüfsummen. Beide sind vom
05.11.2026; später dazugekommene Modelle (FLUX 3 Klein, Qwen-Image 2.1, FLUX.2 Klein Base, Krea-2-Stil-LoRA und
ihre Text-Encoder) stehen nur in MODELLE.md. Die Brücke erkennt neu eingelegte Bild- und Videomodelle bekannter
Familien selbst (siehe `IDEEN.md`, „Drop-in-Modelle“). Für den Anfang reicht ein Bildmodell, z. B. FLUX.2 Klein 4B
mit Text-Encoder und VAE.

## 4. Studio (Oberfläche)

```bash
cd ~/ki-studio/studio && pnpm install && pnpm build
```

`studio/.env.local` ist nicht im Repo. Für den lokalen Betrieb genügt die API-Adresse der Brücke:

```bash
echo 'HF_API_BASE_URL=http://127.0.0.1:8189' > ~/ki-studio/studio/.env.local
```

Weitere Schalter (nur bei Bedarf): `KI_SCHUTZ_FEST=1` hält den Bedeckungs-/FSK-18-Schutz fest an
(Fassung für Hochschule und Studierende). Das Profilbild oben links (`studio/public/profilbild.jpg`) ist ein
persönliches Foto und fehlt: ein beliebiges quadratisches JPG unter diesem Namen ablegen.

Nach jeder Code-Änderung: `pnpm build` in `studio/`, dann das Studio neu starten (Abschnitt 8).

## 5. 3D-Figuren (Blender und DAZ)

- **Blender 5.2** aus Fedora (Abschnitt 1). Die Skripte liegen in `blender/` und `blender/daz/`; die Brücke ruft
  Blender selbst auf und stellt die Aufträge in ihre Warteschlange.
- **DAZ-Importer:** die Blender-Erweiterung „Diffeomorphic DAZ Importer“ (`import_daz`, Version in
  `umgebungen/system.txt`) in Blender unter *Einstellungen → Erweiterungen* von der Diffeomorphic-Seite installieren.
- **3D-Bibliothek** `~/ki-studio/Bibliothek/` (nicht im Repo, gekaufte Inhalte):
  - `Bibliothek/DAZ/Inhalte/` – der DAZ-Inhaltsordner (Genesis 8/9 und gekaufte Pakete, wie aus DAZ Studio bzw.
    dem DAZ Install Manager),
  - `Bibliothek/Blender/` – Personen, Räume, Kleidung, Accessoires, Animationen als `.blend`
    (Aufbau in `Bibliothek/Blender/LIESMICH.txt`).
  Am einfachsten den ganzen Ordner vom alten Rechner kopieren (z. B. `rsync -a`).
- **FSK-18-Schalter:** Ist der Schutz aus, setzt das Studio die Anatomie-Elemente der Genesis-Figuren ein, falls das
  DAZ-Paket „Genesis 9 Anatomical Elements“ in der Bibliothek liegt. Ohne das Paket bleiben die Figuren glatt.

## 6. Fashion-Werkstatt

- **ChatGarment** (Schnittmuster aus einem Foto):
  `git clone https://github.com/biansy000/ChatGarment.git` und `…/GarmentCodeRC.git` nach `chatgarment/`
  (Commits in `umgebungen/fremdprojekte.txt`), Umgebung aus `umgebungen/pip-chatgarment-venv.txt`, Modell nach
  `chatgarment/modell/` (siehe MODELLE.md). Die eigenen Skripte (`schnittmuster.py`, `a4_bogen.py`) liegen hier.
- **Stoffsimulation** (`kleidung3d/`): Umgebung aus `umgebungen/pip-kleidung3d-venv.txt`. Warp ist der
  GarmentCode-Fork (`maria-korosteleva/NvidiaWarp-GarmentCode`, Commit in fremdprojekte.txt) auf den offiziellen
  Binärdateien von Warp 1.0.0-beta.6; die Python-3.14- und NumPy-2-Anpassungen macht
  `python3 -I umgebungen/warp_garmentcode_py314.py kleidung3d/venv/lib/python3.14/site-packages/warp`.
  Der ganze Weg und alle Stolpersteine: `forschung/Testbericht-3D-Kleidung.md`.
  **Lizenz:** Warp-Fork nur für Forschung und Evaluation, nicht kommerziell.
- **Farbmanagement für Blender** (Fedoras Blender liest seine eigene OCIO-2.5-Datei nicht):
  ```bash
  cp -r /usr/share/blender/5.2/datafiles/colormanagement ~/ki-studio/kleidung3d/ocio
  sed -i 's/^ocio_profile_version: 2.5/ocio_profile_version: 2.4/' ~/ki-studio/kleidung3d/ocio/config.ocio
  ```

## 7. Vocals, Musik und Modelltraining

- Vocals: drei Umgebungen (`umgebungen/pip-vocals-*.txt`), Modelle unter `vocals/modelle/`.
- Musik: `musik/einrichten.sh` richtet ACE-Step (acestep.cpp) und Applio ein; Anleitung in `docs/musik/`.
- LoRA-Training: `modelltraining/musubi-tuner` (Commit in fremdprojekte.txt), Umgebung aus
  `umgebungen/pip-modelltraining-venv.txt`.

## 8. Starten und neu starten

```bash
cp ~/ki-studio/desktop/*.desktop ~/.local/share/applications/
~/ki-studio/ki-studio-start.sh
```

Das startet Brücke (Port 8189), Ollama, ComfyUI (8188) und das Studio; es öffnet sich unter http://127.0.0.1:3000.
Die Pfade in den Skripten gehen von `~/ki-studio` aus.

Brücke sicher neu starten (wartet, bis ComfyUI und die Brücke nichts mehr rechnen, damit kein Auftrag verloren geht):

```bash
cp ~/ki-studio/umgebungen/werkzeuge/ki-bruecke-neustart ~/.local/bin/
ki-bruecke-neustart
```

## Cloud-Modelle (Vivix)

Vivix Video W1.2 und Avatar A1 rechnen in der Cloud und kosten Vivix-Guthaben. Ohne Schlüssel bleiben sie aus.
Den Schlüssel im Studio im Rechner-Menü eintragen (die Brücke prüft ihn bei Vivix) oder von Hand ablegen:
`~/.config/ki-studio/vivix-api-key`, Rechte `600`. Er liegt nie im Repo und wird beim Umzug nicht mitkopiert.

## Bewusst nicht im Repo

Neben Modellen, Umgebungen, der 3D-Bibliothek und Ergebnissen fehlen absichtlich: `labor-kiste/` und
`labor-zugang-eintragen.sh` (Programme für den Hochschul-Rechner mit Kontonamen und Notizen zu einer fremden Arbeit),
die Warp-Patches in `forschung/` (NVIDIA-Quelltext), `vocals/stimmen.json` (Verweis auf eine geklonte eigene
Stimme), das Profilbild, `blender/schluessel.txt`, der Vivix-Schlüssel, die `.env`-Dateien und die Verlaufsdaten.
In `labor-verbindung.sh` und `labor-zentrale.py` steht statt der Adresse des Labor-PCs `LABOR-PC-ADRESSE`
(ein Git-Filter ersetzt sie beim Einchecken). Wie das Studio auf den Labor-PC kommt, steht in `kiste/LIESMICH.md`.

Die erste Sicherung vom 05.11.2026 liegt unverändert als `Hendrik4K/ki-studio-sicherung` (Tag `stand-2026-11-05`,
mit `setup.sh`).

## Und unter Windows?

Das Studio ist für Linux gebaut, das Repo ist trotzdem ein vollwertiges Backup:

- **Direkt unter Windows** laufen das Studio (Next.js) und große Teile der Brücke (Python), ComfyUI gibt es auch
  für Windows. Nicht ohne Anpassung laufen die Shell-Startskripte (`*.sh`), die Pfade unter `~/ki-studio`,
  Blender-Aufrufe über `/usr/share/blender` und die ROCm-spezifischen Einstellungen.
- **Am einfachsten: WSL2** (Ubuntu unter Windows). Dort lassen sich die Linux-Schritte oben fast unverändert
  ausführen; AMD-Grafikkarten werden in WSL2 über ROCm unterstützt (Treiberstand prüfen). Das Studio öffnet sich
  dann im Windows-Browser unter http://127.0.0.1:3000.
