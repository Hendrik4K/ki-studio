# KI-Studio wiederherstellen

Dieses Repo enthält den **eigenen Code** des Studios (≈ 13 MB). Nicht enthalten, weil zu groß oder fremd:
Modelle (≈ 200 GB), virtuelle Python-Umgebungen, ComfyUI und andere Fremdprojekte, Ergebnisse, Sicherungen und
die Verlaufsdaten (`studio-daten.json`). Alles davon lässt sich mit den Angaben hier neu aufbauen; die genauen
Stände stehen in `umgebungen/`.

Originalsystem (Stand 08.11.2026): Fedora 44, AMD Radeon RX 7800 XT (16 GB, gfx1101), 64 GB RAM, Python 3.14,
Node 24 + pnpm 10, Blender 5.2, PyTorch 2.15 + ROCm 10 aus den PyTorch-Paketen. Details: `umgebungen/system.txt`.

## 1. Repo und Grundprogramme (Linux)

```bash
git clone https://github.com/Hendrik4K/ki-studio.git ~/ki-studio
sudo dnf install python3 nodejs pnpm blender ffmpeg git
```

Ollama (neuere offizielle Version nach `~/.local/opt/ollama`, siehe `ki-studio-start.sh`), dann die Sprachmodelle
aus `umgebungen/system.txt` holen, z. B. `ollama pull gemma4:26b-a4b` (Stoff-Steckbrief, Übersetzung).

## 2. ComfyUI

```bash
cd ~/ki-studio
git clone https://github.com/comfyanonymous/ComfyUI.git
git -C ComfyUI checkout e6515b16ed360b01bd6548bffaca193f88f181fb   # Stand aus umgebungen/fremdprojekte.txt
python3 -m venv ComfyUI/venv
ComfyUI/venv/bin/pip install -r umgebungen/pip-ComfyUI-venv.txt      # torch/torchvision/torchaudio +rocm10.0
cp -r comfyui-erweiterung/ki-studio-workflow ComfyUI/custom_nodes/
```

Die `+rocm`-Pakete kommen vom PyTorch-Index (`--index-url https://download.pytorch.org/whl/rocm…`); falls `pip`
sie nicht findet, torch zuerst einzeln von dort installieren, dann den Rest der Liste.
Startoptionen und ihre Gründe (Stabilität auf der RX 7800 XT) stehen als Kommentare in `comfyui-start.sh`.

## 3. Modelle

`MODELLE.md` nennt jede Datei mit Zielordner, `umgebungen/modelle-quellen.tsv` die offiziellen Download-Adressen
und `umgebungen/modelle-pruefsummen-sha256.txt` die SHA-256-Prüfsummen (beide Stand 05.11.2026; später dazugekommene
Modelle stehen nur in MODELLE.md). Die Brücke erkennt neu eingelegte Bild- und Videomodelle bekannter Familien selbst
(siehe `IDEEN.md`, „Drop-in-Modelle“).

## 4. Studio (Oberfläche)

```bash
cd ~/ki-studio/studio && pnpm install && pnpm build
```

`studio/.env.local` ist nicht im Repo; für den lokalen Betrieb genügt die API-Adresse der Brücke
(`HF_API_BASE_URL=http://127.0.0.1:8189`). Das Profilbild oben links (`studio/public/profilbild.jpg`) ist ein
persönliches Foto und fehlt ebenfalls: ein beliebiges quadratisches JPG unter diesem Namen ablegen.

## 5. Fashion-Werkstatt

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

## 6. Vocals und Musik

- Vocals: drei Umgebungen (`umgebungen/pip-vocals-*.txt`), Modelle unter `vocals/modelle/`.
- Musik: `musik/einrichten.sh` richtet ACE-Step (acestep.cpp) und Applio ein; Anleitung in `docs/musik/`.

## 7. Starten

```bash
cp ~/ki-studio/desktop/*.desktop ~/.local/share/applications/
~/ki-studio/ki-studio-start.sh
```

Die Pfade in den Skripten gehen von `~/ki-studio` aus.

## Bewusst nicht im Repo

Neben Modellen, Umgebungen und Ergebnissen fehlen absichtlich: `labor-kiste/` und `labor-zugang-eintragen.sh`
(Programme für den Hochschul-Rechner mit Kontonamen und Notizen zu einer fremden Arbeit), die Warp-Patches in
`forschung/` (NVIDIA-Quelltext), `vocals/stimmen.json` (Verweis auf eine geklonte eigene Stimme), das Profilbild,
`blender/schluessel.txt`, die `.env`-Dateien und die Verlaufsdaten. In `labor-verbindung.sh` und `labor-zentrale.py`
steht statt der Adresse des Labor-PCs `LABOR-PC-ADRESSE` (ein Git-Filter ersetzt sie beim Einchecken).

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
