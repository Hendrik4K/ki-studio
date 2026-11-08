#!/usr/bin/env bash
# Richtet den Musik-Bereich des KI-Studios ein – nur aus den Originalquellen, mit festen Versionen und Prüfsummen.
# Darf beliebig oft laufen: Fertiges wird übersprungen, abgebrochene Downloads werden fortgesetzt, eine Datei mit
# falscher Prüfsumme wird gelöscht und neu geholt. Kein fremder Installer, kein Updater.
#
#   musik/einrichten.sh [songs|trennung|stimme|alles]      (ohne Angabe: alles)
#
# Herkunft (Stand 05.11.2026):
#   songs     acestep.cpp: github.com/ServeurpersoCom/acestep.cpp, Commit de858d8 (16.10.2026), MIT – mit Vulkan gebaut
#             ACE-Step 1.5: huggingface.co/Serveurperso/ACE-Step-1.5-GGUF, Revision 666ac70 (MIT): Sprachmodell 4B,
#             Klangmodell XL-sft, Text-Encoder und VAE
#   trennung  demucs 4.1.0 und BS-RoFormer 0.3.10 von PyPI (pakete-trennung.txt, mit Hashes);
#             Mel-Band RoFormer (Kim): huggingface.co/KimberleyJSN/melbandroformer, Revision ac9b061 (MIT);
#             htdemucs_ft: huggingface.co/adefossez/HTDemucs-ft, Revision d74ac89 (Lizenz der Gewichte laut Autor unklar:
#             nur privat nutzen, nicht weitergeben)
#   stimme    Applio 3.7.1: github.com/IAHispano/Applio, Commit 6f69726 (MIT + Nutzungsbedingungen: nur die eigene Stimme
#             oder mit Erlaubnis); Pakete aus pakete-stimme.txt (mit Hashes); vortrainierte Modelle von
#             huggingface.co/IAHispano/Applio, Revision 3ff370b (MIT)
# PyTorch kommt nicht aus dem Netz: Wie Vocals nutzen die Umgebungen das ROCm-PyTorch von ComfyUI mit
# (musik/comfy-torch, nur Verknüpfungen). Gebraucht werden die Fedora-Pakete gcc-c++ cmake git curl vulkan-headers
# vulkan-loader-devel glslc spirv-headers-devel (shaderc-devel gibt es unter Fedora 44 nicht, glslc reicht).
set -Eeuo pipefail

MUSIK="$(cd -- "$(dirname -- "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
STUDIO="$(dirname -- "$MUSIK")"
TEIL="${1:-alles}"

ACESTEP_REPO="https://github.com/ServeurpersoCom/acestep.cpp.git"
ACESTEP_COMMIT="de858d8e1a94f0e1939cf9bdd8ff7d9631953077"
ACESTEP_DIR="$MUSIK/acestep.cpp"
ACE_HF="https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF/resolve/666ac70204440867d8c01ba4b119cc79c95b370a"
# Zielordner, Datei, Größe in Byte, Prüfsumme (SHA-256 aus der Hugging-Face-API; „git:…“ = Git-Blob-ID kleiner Dateien)
ACE_DATEIEN="ace-step acestep-5Hz-lm-4B-Q8_0.gguf 4457323648 972f91147a167f0c041f1b158d67985a82c0f6a852e68cdf70e46030cf08b1bc
ace-step acestep-v15-xl-sft-Q8_0.gguf 5305828704 d7b06fadab214375ef5ebcfa44bf4a10489ea364b119f5b9ecbcd870408bdab9
ace-step Qwen3-Embedding-0.6B-Q8_0.gguf 784144960 972f23255e46adfe744a0eb9a0039f3c63988f65753b0968d776e8b27168c321
ace-step vae-BF16.gguf 337420928 0599862ac5d15cd308e1d2e368373aea6c02e25ebd1737ad4a4562a0901b0ef8"

KIM_HF="https://huggingface.co/KimberleyJSN/melbandroformer/resolve/ac9b0614ab3cd7f77219e18ba494dfd93956c348"
DEMUCS_HF="https://huggingface.co/adefossez/HTDemucs-ft/resolve/d74ac89c3a1e874fc78f152555cf4d8533f06cd4"
TRENN_DATEIEN="$KIM_HF trennung MelBandRoformer.ckpt 913106900 87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e
$DEMUCS_HF trennung/htdemucs_ft htdemucs_ft.yaml 149 git:ba5c69c272770f5e5db3dd5fcda75b94ba523250
$DEMUCS_HF trennung/htdemucs_ft f7e0c4bc.safetensors 84025440 2c85ab3c62dd6edd8e0b965e38b16fd1cdde357cc25de6b6bc9ce7c83f60925f
$DEMUCS_HF trennung/htdemucs_ft d12395a8.safetensors 84025440 5b01a97567ae9a3178a6236fb520251045c03eb8834bc8c24a4eec11d6c8fb56
$DEMUCS_HF trennung/htdemucs_ft 92cfc3b6.safetensors 84025440 a241863551f30d01c42bd7b97da40839922ead3acb0f1fcab25682f55b4eeb59
$DEMUCS_HF trennung/htdemucs_ft 04573f0d.safetensors 84025440 68854b0d7c2b3274723b5761f6fd9f5aec5f1bcd3f0de7c1669546fdb7871b7c"

APPLIO_REPO="https://github.com/IAHispano/Applio.git"
APPLIO_COMMIT="6f69726b140c615c8cc6831a7db8b7c5e48ba8af"   # Version 3.7.1
APPLIO_DIR="$MUSIK/applio"
APPLIO_HF="https://huggingface.co/IAHispano/Applio/resolve/3ff370b7023086f57e200ef86a9a251ddf4da472/Resources"
# Nur, was Training (HiFi-GAN, 40 kHz) und Umwandlung (RMVPE, ContentVec) brauchen; Ablage wie in Applio vorgesehen
STIMME_DATEIEN="$APPLIO_HF/pretrained_v2 rvc/models/pretraineds/hifi-gan f0G40k.pth 73106273 3b2c44035e782c4b14ddc0bede9e2f4a724d025cd073f736d4f43708453adfcb
$APPLIO_HF/pretrained_v2 rvc/models/pretraineds/hifi-gan f0D40k.pth 142875703 6b6ab091e70801b28e3f41f335f2fc5f3f35c75b39ae2628d419644ec2b0fa09
$APPLIO_HF/predictors rvc/models/predictors rmvpe.pt 181184272 6d62215f4306e3ca278246188607209f09af3dc77ed4232efdd069798c4ec193
$APPLIO_HF/embedders/contentvec rvc/models/embedders/contentvec pytorch_model.bin 378342945 d8dd400e054ddf4e6be75dab5a2549db748cc99e756a097c496c099f65a4854e
$APPLIO_HF/embedders/contentvec rvc/models/embedders/contentvec config.json 1388 git:5186a71b15933aca2d9942db95e1aff02642d1f0"

schritt() { echo; echo "▸ $*"; }
fehler() { echo "✗ $*" >&2; exit 1; }

pruefsumme() {   # pruefsumme <Datei> → SHA-256, bzw. Git-Blob-ID, wenn die erwartete Summe mit „git:“ beginnt
  if [[ "$2" == git:* ]]; then echo "git:$(git hash-object "$1")"; else sha256sum "$1" | cut -d' ' -f1; fi
}

# Datei laden (fortsetzbar) und prüfen: laden <URL> <Ziel> <Größe> <Prüfsumme>
laden() {
  local url="$1" ziel="$2" groesse="$3" summe="$4" teil="$2.part"
  if [ -f "$ziel" ]; then
    [ "$(stat -c %s "$ziel")" = "$groesse" ] && { echo "  ✓ $(basename "$ziel")"; return 0; }
    echo "  Größe von $(basename "$ziel") stimmt nicht, lade neu"; rm -f -- "$ziel"
  fi
  mkdir -p "$(dirname "$ziel")"
  echo "  ↓ $(basename "$ziel") ($(awk -v b="$groesse" 'BEGIN {printf "%.2f GB", b/1e9}'))"
  curl -L --fail --silent --show-error --retry 5 --retry-delay 5 -C - -o "$teil" "$url" \
    || fehler "Download von $(basename "$ziel") abgebrochen – erneut starten setzt fort."
  if [ "$(pruefsumme "$teil" "$summe")" != "$summe" ]; then
    rm -f -- "$teil"; fehler "Prüfsumme von $(basename "$ziel") stimmt nicht – Datei gelöscht, bitte erneut starten."
  fi
  mv -- "$teil" "$ziel"
  echo "    Prüfsumme stimmt"
}

git_stand() {   # git_stand <Repo> <Ordner> <Commit>: klonen bzw. auf den festen Stand setzen
  [ -d "$2/.git" ] || git clone --quiet "$1" "$2"
  git -C "$2" cat-file -e "$3^{commit}" 2>/dev/null || git -C "$2" fetch --quiet origin
  git -C "$2" checkout --quiet --force "$3"
  [ "$(git -C "$2" rev-parse HEAD)" = "$3" ] || fehler "$(basename "$2") steht nicht auf $3"
}

# Das ROCm-PyTorch von ComfyUI als Verknüpfungen (wie vocals/comfy-torch, aber nur PyTorch und seine ROCm-Teile, damit
# sich die übrigen Pakete von ComfyUI nicht mit denen des Musik-Bereichs in die Quere kommen)
comfy_torch() {
  local sp
  sp=$(ls -d "$STUDIO"/ComfyUI/venv/lib/python3*/site-packages 2>/dev/null | head -1)
  [ -n "$sp" ] || fehler "ComfyUI mit eigener Python-Umgebung fehlt ($STUDIO/ComfyUI/venv)"
  [ "$(basename "$(dirname "$sp")")" = "python$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')" ] \
    || fehler "ComfyUI nutzt ein anderes Python als python3 ($(basename "$(dirname "$sp")")) – PyTorch passt dann nicht"
  mkdir -p "$MUSIK/comfy-torch"
  find "$MUSIK/comfy-torch" -maxdepth 1 -xtype l -delete   # Verknüpfungen ins Leere (nach einem ComfyUI-Update)
  local e
  for e in "$sp"/torch "$sp"/torch-*.dist-info "$sp"/torchgen "$sp"/functorch "$sp"/torchaudio "$sp"/torchaudio-*.dist-info \
           "$sp"/torchvision "$sp"/torchvision.libs "$sp"/torchvision-*.dist-info "$sp"/triton "$sp"/triton_rocm-*.dist-info \
           "$sp"/rocm-*.dist-info "$sp"/rocm_sdk* "$sp"/_rocm_sdk*; do
    [ -e "$e" ] && ln -sfn "$e" "$MUSIK/comfy-torch/$(basename "$e")"
  done
  [ -e "$MUSIK/comfy-torch/torch" ] || fehler "In ComfyUI ist kein PyTorch installiert"
}

python_umgebung() {   # python_umgebung <Ordner> <Paketliste>
  comfy_torch
  [ -x "$1/bin/python" ] || python3 -m venv "$1"
  echo "$MUSIK/comfy-torch" > "$(ls -d "$1"/lib/python3*/site-packages)/comfy-torch.pth"
  "$1/bin/python" -m pip install --quiet --disable-pip-version-check --require-hashes --no-deps -r "$2" \
    || fehler "Python-Pakete aus $(basename "$2") ließen sich nicht installieren"
  "$1/bin/python" -I -c "import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)" \
    || fehler "PyTorch sieht in $(basename "$1") keine Grafikkarte"
  echo "  ✓ $(basename "$1"): $("$1/bin/python" -I -c "import torch; print('PyTorch', torch.__version__, 'auf', torch.cuda.get_device_name(0))")"
}

songs() {
  schritt "Modellserver acestep.cpp (${ACESTEP_COMMIT:0:7}, Vulkan)"
  for p in gcc-c++ cmake git curl vulkan-headers vulkan-loader-devel glslc spirv-headers-devel; do
    rpm -q "$p" >/dev/null 2>&1 || fehler "Fedora-Paket $p fehlt: sudo dnf install $p"
  done
  git_stand "$ACESTEP_REPO" "$ACESTEP_DIR" "$ACESTEP_COMMIT"
  git -C "$ACESTEP_DIR" submodule update --init --recursive --quiet
  local server="$ACESTEP_DIR/build/ace-server" gebaut=""
  # ace-server endet bei --help mit einem Fehlercode: die Version erst lesen, dann vergleichen (sonst schlägt pipefail zu)
  [ -x "$server" ] && gebaut=$("$server" --help 2>&1 | head -1 || true)
  if [[ "$gebaut" == *"${ACESTEP_COMMIT:0:7}"* ]] && grep -qx 'GGML_VULKAN:BOOL=ON' "$ACESTEP_DIR/build/CMakeCache.txt" 2>/dev/null; then
    echo "  ✓ schon gebaut"
  else
    echo "  baue mit Vulkan ($(nproc) Kerne, einige Minuten, Protokoll: musik/acestep.cpp/build.log) …"
    rm -rf -- "$ACESTEP_DIR/build"
    ( cd "$ACESTEP_DIR" && cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DGGML_VULKAN=ON -DGGML_CPU_ALL_VARIANTS=OFF \
        && cmake --build build --config Release -j "$(nproc)" ) > "$ACESTEP_DIR/build.log" 2>&1 \
      || { tail -n 15 "$ACESTEP_DIR/build.log"; fehler "Bau fehlgeschlagen (musik/acestep.cpp/build.log)"; }
    [ -x "$server" ] || fehler "ace-server fehlt nach dem Bau"
  fi
  echo "  $("$server" --help 2>&1 | head -1)"

  schritt "Modelle ACE-Step 1.5 (Revision 666ac70)"
  local ordner datei groesse summe
  while read -r ordner datei groesse summe; do
    laden "$ACE_HF/$datei" "$MUSIK/modelle/$ordner/$datei" "$groesse" "$summe"
  done <<< "$ACE_DATEIEN"
}

trennung() {
  schritt "Spurtrennung: Python-Umgebung musik/venv"
  python_umgebung "$MUSIK/venv" "$MUSIK/pakete-trennung.txt"
  schritt "Modelle Mel-Band RoFormer (Kim) und htdemucs_ft"
  local quelle ordner datei groesse summe
  while read -r quelle ordner datei groesse summe; do
    laden "$quelle/$datei" "$MUSIK/modelle/$ordner/$datei" "$groesse" "$summe"
  done <<< "$TRENN_DATEIEN"
}

stimme() {
  schritt "Meine Stimme: Applio 3.7.1 (${APPLIO_COMMIT:0:7})"
  git_stand "$APPLIO_REPO" "$APPLIO_DIR" "$APPLIO_COMMIT"
  echo "  ✓ $(git -C "$APPLIO_DIR" log -1 --format='%h vom %cs')"
  schritt "Meine Stimme: Python-Umgebung musik/stimme-venv"
  python_umgebung "$MUSIK/stimme-venv" "$MUSIK/pakete-stimme.txt"
  schritt "Vortrainierte Modelle von Applio (Revision 3ff370b)"
  local quelle ordner datei groesse summe
  while read -r quelle ordner datei groesse summe; do
    laden "$quelle/$datei" "$APPLIO_DIR/$ordner/$datei" "$groesse" "$summe"
  done <<< "$STIMME_DATEIEN"
}

case "$TEIL" in
  songs|trennung|stimme) "$TEIL" ;;
  alles) songs; trennung; stimme ;;
  *) fehler "Unbekannter Teil: $TEIL (songs, trennung, stimme, alles)" ;;
esac
echo; echo "Fertig: $TEIL"
