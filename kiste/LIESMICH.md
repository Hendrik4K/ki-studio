# KI-Kiste – das KI-Studio auf dem Labor-PC kiste

Seit 18.11.2026. Hendriks eigenes Konto `hendrik4k` auf kiste (Fedora 43, AMD Radeon Pro W7900, 48 GB). Die alte
Brücke über `KI_User` (`labor-verbindung.sh`, `LABOR-PAUSIERT`, Profil `kiste`) bleibt unberührt und pausiert.

## Was es tut

- Im Studio auf Hendriks PC: unten links auf den Namen „Dieser PC“ klicken → Menü nach oben → „KI-Kiste“. Das
  Fenster wechselt zum Studio auf kiste (`http://127.0.0.2:3100`), bedient wird es ganz normal. Zurück über
  denselben Namen („KI-Kiste“ → „Dieser PC“). Ein Klick aufs Symbol öffnet wie bisher die Speichereinstellungen.
- Solange die Fernansicht offen ist, zeigt kiste auf dem eigenen Bildschirm ein Zuschauerfenster: es spielt die
  Oberfläche live ab (rrweb). Tab zu oder zurück zu „Dieser PC“: nach 15 s geht es zu, ohne Lebenszeichen nach 90 s.
- Ergebnisse bleiben auf kiste (`~/ki-studio/Ergebnisse`), Downloads in der Fernansicht landen auf Hendriks PC.
  „Im Ordner zeigen“, Blender, „Ordner wählen“ usw. gibt es nur vor Ort an kiste.
- Bereiche dort: Home, Bild (FLUX.2 dev 32B, FLUX.2 Klein, Qwen-Image-Edit 2511 für Bearbeiten), Video
  (Wan 2.2 A14B), Code (Qwen3-Coder 30B, Gemma 4), 3D (TRELLIS.2), Übersetzen (Gemma 4). Abläufe: nur das
  Grundgerüst. Vocals und Musik: „Einrichtung in Arbeit“.

## Aufbau

| Teil | auf kiste | Dienst (systemd --user, hendrik4k) |
|---|---|---|
| Studio (Next.js, eigenständig) | 127.0.0.2:3100 | `ki-studio-web` (`~/ki-studio-app/current/studio`) |
| Brücke (`comfy-bruecke.py`, Profil `ki-kiste`) | 127.0.0.2:8199 | `ki-studio-bruecke` |
| ComfyUI (eigene Kopie, venv mit torch 2.15+rocm10.0) | 127.0.0.2:8191 | `ki-comfyui` |
| Ollama (Kopie von hier) | 127.0.0.2:11435 | `ki-ollama` |
| Zuschauerfenster (Chromium) | Bildschirm :0 | `ki-studio-zuschauer` (vorübergehend) |

`ki-studio.target` startet alle vier. 8188 und 11434 gehören auf kiste anderen Nutzern – nie anfassen.

`ki-gpu-verlauf` (eigener Dienst, startet mit der Anmeldung von hendrik4k) misst alle 2 s die Grafikkarte und hält
60 Minuten als Punkte je 30 s (Spitze, Mittel, Grafikspeicher) in `~/.cache/ki-studio/gpu-verlauf.json`. „ki-studio-dienst
status“ gibt sie mit aus; das Anwesenheits-Applet (Gold Settings) auf Hendriks PC zeigt sie beim Drüberfahren als Kurve.
Seit 19.11.2026 gibt „status“ auch die Anwesenheit auf kiste mit, ermittelt vom Helfer des Applets
(`~/.local/share/cinnamon/applets/anwesenheit@hendrik/anwesenheit.py`, nur lesend, ohne root). Sie enthält:
- Fernzugriff gerade jetzt, aus der Verbindungstabelle des Kernels und den Fern-Sitzungen in logind
- die offenen Türen fürs Netz
- die Leistung der Karte in Watt
- welche anderen Konten KI-Programme laufen haben, auch ohne Anmeldung

Es werden keine fremden IP-Adressen und keine Befehlszeilen gezeigt.

Auf Hendriks PC: `ki-kiste-tunnel.service` (`kiste/kiste-tunnel`) leitet 127.0.0.2:3100 und :8199 auf dieselben
Adressen an kiste weiter und endet nach 5 Minuten ohne Fernansicht. `kiste/kiste-verbindung status|verbinden|trennen`
ruft das Studio über `/api/kiste` auf.

## Sicherheit

- Auf kiste wird kein Netzwerk-Port geöffnet; alles läuft über SSH.
- Eigener, eingeschränkter Schlüssel `~/.ssh/kiste_studio_dienst` (Host `kiste-studio` in `~/.ssh/config`). In
  `authorized_keys` auf kiste: `restrict,port-forwarding,permitopen=127.0.0.2:3100/8199,command=ki-studio-dienst --ssh`
  – nur `start`, `status`, `einmal fern`, keine Shell.
- kiste ist ein Mehrbenutzer-PC (jedes Konto erreicht 127.0.0.x). Darum: Schlüssel `~/.config/ki-studio/zugang`
  (0600, verlässt kiste nie). Browser bekommen nur ein signiertes Cookie (`ki_zugang`, Rolle fern/zuschauer/vor-ort,
  12 h) über einen Einmal-Code (60 s). Studio (`proxy.ts`), Brücke (`trusted`, `studio_cookie`) und ComfyUI
  (Erweiterung `ki-studio-workflow`) prüfen selbst; ohne → 403.
- Vor jedem Einmal-Code und vor jedem Aufruf an ComfyUI/Ollama wird geprüft, dass der Port wirklich hendrik4k gehört
  (`/proc/net/tcp`) – gegen vorher belegte Ports. ComfyUI gilt erst als gestartet, wenn es ohne Zugang 403 antwortet.
- Grenze: Admins von kiste (root) sehen alles. `~/ki-studio` ist auf kiste für andere Konten lesbar (755), solange
  Hendrik das nicht ändert (`chmod 700 ~/ki-studio`).

## Modelltraining (eigene Charaktere als LoRA für FLUX.2 Klein)

Seit 18.11.2026 ist das Training auf kiste eingerichtet, weil Hendriks PC (RX 7800 XT) dabei zweimal eingefroren ist.
Die Seite „Modelltraining“ gibt es im KI-Kiste-Studio. Die Brücke reiht jeden Abschnitt (250 Schritte) in ihre
Warteschlange ein.

**Vorerst wird dort nicht trainiert.** Das hat Hendrik am 18.11.2026 entschieden: Auf kiste rendert zeitweise eine
andere Person, und kiste soll nie wegen vollem Speicher abstürzen. Ein Training oder ein Probeabschnitt startet nur nach
Hendriks ausdrücklichem Ja, am besten spät nachts, wenn sonst niemand rechnet.

- `~/ki-studio/modelltraining/` auf kiste enthält:
  - die Skripte (kommen mit dem Abgleich)
  - `musubi-tuner/`
  - `hf/` mit dem Qwen3-Tokenizer
  - `modelle/flux2-ae-musubi.safetensors`
- Das `venv` wurde einmal eingerichtet:
  1. `python3.14 -m venv venv`
  2. die Pakete aus dem venv dieses PCs hineinkopiert
  3. zwei `.pth`-Dateien angelegt:
     - `zz-comfyui-torch.pth` zeigt auf torch-rocm in `~/ki-studio/ComfyUI/venv`
     - `_editable_impl_musubi_tuner.pth` zeigt auf `~/ki-studio/modelltraining/musubi-tuner/src`

  Kommen hier neue Pakete dazu, `site-packages` noch einmal kopieren, aber ohne die beiden `.pth`-Dateien.
- Modell: `ComfyUI/models/diffusion_models/flux-2-klein-base-4b.safetensors` (7,75 GB). Qwen3 4B und die FLUX.2-VAE
  lagen schon dort.
- Trainingsdaten liegen in `ComfyUI/output/studio/modelltraining/<id>/`. Der Ordner hat die Rechte 700, die Fotos sieht
  also kein anderes Konto.
- Ein Abschnitt startet erst, wenn auf der ganzen Karte genug Grafikspeicher frei ist, also auch neben den anderen
  Konten. Vorher gibt die Brücke den Speicher von ComfyUI und Ollama frei.
- Das Training läuft als Unterprozess der Brücke, und `ki-studio-bruecke.service` bekommt höchstens 32 GB
  Arbeitsspeicher (MemoryMax). Läuft es aus dem Ruder, endet nur das Training.
- Steht in `auftrag.json` `"soll": "laeuft"`, setzt die Brücke das Training bei ihrem Start von selbst fort.

## Abgleich

`kiste/kiste-abgleich.sh` baut auf diesem PC den committeten Stand (eigenständige Fassung, `KI_STANDALONE=1`),
überträgt ihn nach `~/ki-studio-app/releases/<stand>` und schaltet `current` um – nur bei erfolgreichem Build und
wenn kiste gerade nichts rechnet. Die letzten drei Fassungen bleiben. Die Skripte des Modelltrainings kommen mit, das
venv und die Modelle nicht. Timer: `ki-kiste-abgleich.timer` (stündlich,
nur wenn sich HEAD geändert hat). Vor einem Commit: `--quelle <vorbereiteter Ordner>`.

**Eine Quelle, entwickelt wird auf kiste (seit 10.12.2026, Hendriks Ja):** GitHub `main` ist der einzige Code-Stand.
Studio-Entwicklung und Bild/Video-Arbeit laufen auf kiste (48 GB); der PC behält Dateien und fertige Projekte.
- Auf kiste ist GitHub angemeldet (`~/.local/bin/gh`, Konto Hendrik4K, `gh auth setup-git`). Der Kiste-Chat arbeitet im
  Repo `~/Desktop/AI Coding/KI-Studio-Portfolio/ki-studio`: vorher `git pull --ff-only`, kleine Commits, Push nach `main`.
- Gebaut wird auf kiste selbst (Node unter `~/.local/opt/node-*`, Bauskripte in `~/ki-studio-app/bau/`), mit Sicherung
  und Rückweg wie bisher, nicht während kiste rechnet.
- Der PC holt nur noch: `git pull --ff-only` in `~/ki-studio` vor eigener Arbeit. Der Timer `ki-kiste-abgleich` (PC → kiste)
  ist abgeschaltet; `kiste-abgleich.sh` nur noch von Hand, falls kiste einmal vom PC aus neu aufgesetzt werden muss.
- Zusammenführen immer mit `git merge` oder `pull`, nie per Cherry-Pick oder Abschreiben (sonst doppelte Commits).
- Live-Änderungen auf kiste (Brücke, Dienste) sofort committen und pushen.

## Nützlich

```bash
kiste/kiste-verbindung status                                   # von hier
ssh kiste-hendrik 'systemctl --user status ki-studio.target'    # Dienste auf kiste
ssh kiste-hendrik 'journalctl --user -u ki-studio-bruecke -n 50'
ssh kiste-hendrik '~/.local/bin/ki-studio-dienst zuschauer stop'
```

Wenn Hendrik an kiste nicht angemeldet ist: Reißt die Verbindung länger als ~10 s ab, beendet systemd die Dienste
(laufende Aufträge sind dann weg). Ist er dort angemeldet, laufen sie weiter; ComfyUI gibt den Grafikspeicher nach
15 min ohne Auftrag frei, Ollama nach 5 min.

## Bildschirmschoner (seit 22.11.2026)

`kiste/ki-bildschirmschoner` → auf kiste `~/.local/bin/ki-bildschirmschoner`, Autostart `~/.config/autostart/ki-bildschirmschoner.desktop`.
Spuren verblassen in 30 s ganz bis Schwarz (5-s-Scheiben, kein grauer Rest). Nach 10 Minuten ohne Maus/Tastatur wandern mathematische Endlos-Muster (Spirograph, Rosen, Farris-Räder, Harmonograph, Lissajous, Lorenz/Thomas/Aizawa, Clifford/de Jong, Sonnenblume) in Regenbogenfarben über beide Monitore und gehen ineinander über. Sperrt nichts; Maus bewegen → weg.
Geht nicht an bei offenem Zuschauerfenster, Videoplayer-Sperre oder aktiver Cinnamon-Sperre (die bleibt wie bisher nach 45 Minuten).
Minuten/an-aus: `~/.config/ki-bildschirmschoner.conf`. Probebilder hier ohne Bildschirm: `kiste/ki-bildschirmschoner --probe ORDNER`.
Abschalten: Autostart-Datei löschen, `systemctl --user stop ki-bildschirmschoner` (bis zur nächsten Anmeldung läuft er als systemd-run-Einheit).
