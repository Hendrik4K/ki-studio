# KI-Modelle

Die Modelldateien selbst (rund 200 GB) liegen nicht im Repo. Diese Liste nennt jede Datei mit ihrem Ort
auf dem Original-PC – zum Wiederherstellen dieselben Dateien (Name und Ordner) neu herunterladen, meist von Hugging Face.
Die Sprachmodelle (Code & Sprache) kommen über `ollama pull`, siehe umgebungen/system.txt.

## Lizenz-Einschränkungen (rote Fahne, seit 10.12.2026)

Einige Modelle dürfen nur lokal ausprobiert werden: MiniMax H3 Video und H3 Image (Lizenz schließt EU, UK, Südkorea
und USA aus), Qwen-Image 2.1 Turbo (nur Forschung/Evaluation) und 4x-UltraSharp V2 (CC BY-NC-SA). Die Liste mit
Kennung, Grund, Regionen/Bedingung und Quelle steht nur in `studio/lib/studio/eingeschraenkte-modelle.json`.
Keine Sperre: Ergebnisse bekommen eine rote Fahne (Studio), das Feld „Lizenz-Fahne“ in den Datei-Metadaten und
„lizenz“ im Verlauf; Hochschul- und Website-Ausgaben lassen sie standardmäßig aus
(`python3 -I lizenz_fahne.py pruefen|kopieren …`).

Internet beim lokalen Lauf (geprüft 10.12.2026 auf kiste, Quelltext und Verbindungen): Die ComfyUI-Knoten dieser
Modelle (MiniMax H3, Qwen-Image 2.1, Upscale-Modell-Loader) laden nur lokale Dateien; die Tokenizer kommen aus
ComfyUIs eigenem Ordner, es gibt keine Hugging-Face-Abfrage, keinen Lizenz-Check und keine Telemetrie in diesen
Knoten. ComfyUI setzt selbst `HF_HUB_DISABLE_TELEMETRY=1` und `DO_NOT_TRACK=1`; der kopflose H3-Image-Lauf der
Portfolio-Automatik läuft zusätzlich mit `HF_HUB_OFFLINE=1`. Nicht abgeschaltet: ComfyUIs Schalter `--offline`
(sperrt Partner-/API-Knoten und das Internet für die ComfyUI-Oberfläche) ist im Dienst `ki-comfyui` nicht gesetzt.

## 3D

| Modell | Datei auf dem PC |
|---|---|
| SAM 3D Body (Bewegung aus Video) – 2,8 GB | `ComfyUI/models/detection/sam_3d_body_dinov3_bf16.safetensors` |
| TRELLIS.2 4B int8 (Bild zu 3D-Objekt) – 5,3 GB | `ComfyUI/models/diffusion_models/trellis_2_int8_convrot.safetensors` |

## Bild

| Modell | Datei auf dem PC |
|---|---|
| FLUX 3 Klein (int8) – 5,8 GB | `ComfyUI/models/diffusion_models/flux3-image-klein-int8-convrot.safetensors` |
| FLUX.2 Klein 4B – 4,1 GB | `ComfyUI/models/diffusion_models/flux-2-klein-4b-fp8.safetensors` |
| FLUX.2 Klein Base 4B (Base-Fassung) – 7,8 GB | `ComfyUI/models/diffusion_models/flux-2-klein-base-4b.safetensors` |
| Krea 2 Stil-Referenz (LoRA) – 0,5 GB | `ComfyUI/models/loras/krea2_style_reference.safetensors` |
| Krea 2 Turbo – 13,1 GB | `ComfyUI/models/diffusion_models/krea2_turbo_fp8_scaled.safetensors` |
| Qwen-Image 2.1 Turbo (int8) – 7,3 GB | `ComfyUI/models/diffusion_models/qwen_image_2.1_turbo_int8_convrot.safetensors` |
| SDXL Base 1.0 – 6,9 GB | `ComfyUI/models/checkpoints/sd_xl_base_1.0.safetensors` |
| SeedVR2 3B (KI-Hochskalieren) – 3,4 GB | `ComfyUI/models/diffusion_models/seedvr2_3b_fp8_e4m3fn.safetensors` |
| Z-Image-Turbo – 12,3 GB | `ComfyUI/models/diffusion_models/z_image_turbo_bf16.safetensors` |

## Code & Sprache

| Modell | Datei auf dem PC |
|---|---|
| Devstral Small 2 24B – 15,2 GB | `~/.ollama/models/blobs/sha256-c580819bed79c92d01a42227bd6d8fd66b9ec60d5329f5eb73f812f156af7807` |
| Gemma 4 26B – 18,7 GB | `~/.ollama/models/blobs/sha256-a8bdd07a49b895083bb1420bb895ad9ab3e3b8f7d5cc42c7582ca0fa765eede2` |
| Qwen3-Coder 30B – 18,6 GB | `~/.ollama/models/blobs/sha256-1194192cf2a187eb02722edcc3f77b11d21f537048ce04b67ccf8ba78863006a` |
| Qwen3.6 27B Coding – 17,8 GB | `~/.ollama/models/blobs/sha256-415aad607fc297a2ad84cda238febbde295f49f17c17ad7784e2246060fb06d0` |
| gpt-oss 20B – 13,8 GB | `~/.ollama/models/blobs/sha256-8ecb5d4ad6172c63f9cbf1a07a04e525985a8a11a6e516da02b674c4010de716` |

## Mode

| Modell | Datei auf dem PC |
|---|---|
| ChatGarment 7B (Schnittmuster aus einem Foto) – 15,0 GB | `chatgarment/modell/pytorch_model.bin` |

## Musik

| Modell | Datei auf dem PC |
|---|---|
| ACE-Step 1.5 Sprachmodell 4B (plant die Songs) – 4,5 GB | `musik/modelle/ace-step/acestep-5Hz-lm-4B-Q8_0.gguf` |
| ACE-Step 1.5 VAE (Klang-Decoder) – 0,3 GB | `musik/modelle/ace-step/vae-BF16.gguf` |
| ACE-Step 1.5 XL-sft (Klang der Songs) – 5,3 GB | `musik/modelle/ace-step/acestep-v15-xl-sft-Q8_0.gguf` |
| ContentVec (Meine Stimme) – 0,4 GB | `musik/applio/rvc/models/embedders/contentvec/pytorch_model.bin` |
| HTDemucs ft (Schlagzeug, Bass und Instrumente trennen) – 0,3 GB | `musik/modelle/trennung/htdemucs_ft` |
| Mel-Band RoFormer (Gesang und Beat trennen) – 0,9 GB | `musik/modelle/trennung/MelBandRoformer.ckpt` |
| Qwen3-Embedding 0,6B (Text-Encoder für ACE-Step) – 0,8 GB | `musik/modelle/ace-step/Qwen3-Embedding-0.6B-Q8_0.gguf` |
| RMVPE (Tonhöhe für Meine Stimme) – 0,2 GB | `musik/applio/rvc/models/predictors/rmvpe.pt` |
| RVC HiFi-GAN 40 kHz D (Vortraining Meine Stimme) – 0,1 GB | `musik/applio/rvc/models/pretraineds/hifi-gan/f0D40k.pth` |
| RVC HiFi-GAN 40 kHz G (Vortraining Meine Stimme) – 0,1 GB | `musik/applio/rvc/models/pretraineds/hifi-gan/f0G40k.pth` |

## Video

| Modell | Datei auf dem PC |
|---|---|
| Wan 2.2 Fun Inpaint 5B (Start- und Endframe) – 10,0 GB | `ComfyUI/models/diffusion_models/wan2.2_fun_inpaint_5B_bf16.safetensors` |
| Wan 2.2 TI2V 5B – 10,0 GB | `ComfyUI/models/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors` |

## Vocals

| Modell | Datei auf dem PC |
|---|---|
| Chatterbox Multilingual V3 (Sprache und Stimme klonen) – 2,1 GB | `vocals/modelle/chatterbox/t3_mtl23ls_v3.safetensors` |
| Qwen3-ASR 1,7B (Audio zu Text) – 4,7 GB | `vocals/modelle/Qwen3-ASR-1.7B` |
| Qwen3-ForcedAligner 0,6B (Zeitstempel für Audio zu Text) – 1,8 GB | `vocals/modelle/Qwen3-ForcedAligner-0.6B` |
| Qwen3-TTS 1,7B Base (Stimme klonen) – 3,9 GB | `vocals/modelle/Qwen3-TTS-12Hz-1.7B-Base/model.safetensors` |
| Qwen3-TTS 1,7B VoiceDesign (Stimme beschreiben) – 3,8 GB | `vocals/modelle/Qwen3-TTS-12Hz-1.7B-VoiceDesign/model.safetensors` |
| Whisper large-v3-turbo (Audio zu Text) – 1,6 GB | `vocals/modelle/whisper-large-v3-turbo/model.safetensors` |

## Zubehör

| Modell | Datei auf dem PC |
|---|---|
| 4x-UltraSharp V2 (Hochskalieren) – 0,1 GB | `ComfyUI/models/upscale_models/4x-UltraSharpV2.safetensors` |
| BiRefNet (Hintergrund entfernen) – 0,4 GB | `ComfyUI/models/background_removal/birefnet.safetensors` |
| DINOv3 ViT-L (Bildmerkmale für TRELLIS.2) – 1,2 GB | `ComfyUI/models/clip_vision/dino_v3_vit_l.safetensors` |
| FLUX.2 VAE – 0,3 GB | `ComfyUI/models/vae/flux2-vae.safetensors` |
| Lucida (Hintergrund entfernen, Haare und feine Kanten) – 0,9 GB | `ComfyUI/models/background_removal/lucida.safetensors` |
| MoGe 2 (Kamerawinkel und Tiefe schätzen) – 0,7 GB | `ComfyUI/models/geometry_estimation/moge_2_vitl_normal_fp16.safetensors` |
| Qwen-Image 2.1 VAE – 0,7 GB | `ComfyUI/models/vae/qwen_image_2.1_vae_bf16.safetensors` |
| Qwen-Image VAE (für Qwen-Image und Krea 2) – 0,3 GB | `ComfyUI/models/vae/qwen_image_vae.safetensors` |
| Qwen3 4B Text-Encoder (für Z-Image und FLUX.2 Klein) – 8,0 GB | `ComfyUI/models/text_encoders/qwen_3_4b.safetensors` |
| Qwen3-VL 4B Text-Encoder (für Krea 2) – 5,2 GB | `ComfyUI/models/text_encoders/qwen3vl_4b_fp8_scaled.safetensors` |
| Qwen3-VL 4B Text-Encoder int8 (für FLUX 3 Klein) – 4,9 GB | `ComfyUI/models/text_encoders/qwen3vl_4b_int8_convrot.safetensors` |
| Qwen3-VL 8B Text-Encoder int8 (für Qwen-Image 2.1) – 9,4 GB | `ComfyUI/models/text_encoders/qwen3vl_8b_int8_convrot.safetensors` |
| RealESRGAN x4 (Hochskalieren, Fotos) – 0,1 GB | `ComfyUI/models/upscale_models/RealESRGAN_x4plus.safetensors` |
| RT-DETR v4 (Personen im Video finden) – 0,2 GB | `ComfyUI/models/diffusion_models/rt_detr_v4-x-hgnet_fp32.safetensors` |
| SAM 3.1 (Personen und Kleidung erkennen) – 1,7 GB | `ComfyUI/models/checkpoints/sam3.1_multiplex_fp16.safetensors` |
| SeedVR2 VAE – 0,5 GB | `ComfyUI/models/vae/seedvr2_ema_vae_fp16.safetensors` |
| TRELLIS.2 Form-VAE – 1,1 GB | `ComfyUI/models/vae/trellis_2_shape_vae_bf16.safetensors` |
| TRELLIS.2 Textur-VAE – 0,9 GB | `ComfyUI/models/vae/trellis_2_texture_vae_bf16.safetensors` |
| UMT5-XXL Text-Encoder (für Wan) – 6,7 GB | `ComfyUI/models/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors` |
| Wan 2.2 VAE – 1,4 GB | `ComfyUI/models/vae/wan2.2_vae.safetensors` |
| Z-Image VAE – 0,3 GB | `ComfyUI/models/vae/ae.safetensors` |
