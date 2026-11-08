"""Spurtrennung im Musik-Bereich. Läuft in musik/venv auf der RX 7800 XT (ROCm-PyTorch von ComfyUI), aufgerufen von der
Brücke in der Warteschlange.

  trennen.py <eingang.wav> <ausgabeordner> 2   vocals.wav und instrumental.wav (Song minus Gesang: zusammen genau der Song)
  trennen.py <eingang.wav> <ausgabeordner> 4   vocals.wav, drums.wav, bass.wav, other.wav (other = Rest, die Summe stimmt)

Gesang und Beat trennt der Mel-Band RoFormer von Kim (huggingface.co/KimberleyJSN/melbandroformer, MIT; Architektur
BS-RoFormer 0.3.10 von lucidrains, MIT), deutlich sauberer als htdemucs (Gesang 10,98 statt 8,38 dB SDR). Schlagzeug, Bass
und Instrumente trennt danach htdemucs_ft (demucs 4.1.0, huggingface.co/adefossez/HTDemucs-ft) aus dem Beat. Die Modelle
liegen in musik/modelle/trennung (musik/einrichten.sh); hier geht nichts ins Netz.
"""
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import yaml

MODELS = Path(__file__).resolve().parent / "modelle" / "trennung"
# Einstellungen des Modells von Kim (configs/config_vocals_mel_band_roformer.yaml in seinem Repository)
KIM = dict(dim=384, depth=6, stereo=True, num_stems=1, time_transformer_depth=1, freq_transformer_depth=1, num_bands=60,
           dim_head=64, heads=8, attn_dropout=0, ff_dropout=0, flash_attn=True, dim_freqs_in=1025, sample_rate=44100,
           stft_n_fft=2048, stft_hop_length=441, stft_win_length=2048, stft_normalized=False, mask_estimator_depth=2,
           multi_stft_resolution_loss_weight=1.0, multi_stft_resolutions_window_sizes=(4096, 2048, 1024, 512, 256),
           multi_stft_hop_size=147, multi_stft_normalized=False)
KIM_RATE, KIM_CHUNK, KIM_OVERLAP = 44100, 352800, 2   # 8-s-Stücke, jedes Stück zweimal überdeckt


def step(text):
    print(f"[musik] {text}", flush=True)


def resample(audio, rate, target):
    """audio: (Kanäle, Samples) als Tensor"""
    if rate == target:
        return audio
    import torchaudio.functional as F
    return F.resample(audio, rate, target)


def roformer_vocals(mix, device):
    """Gesang aus dem Mix (2, n) bei 44,1 kHz: in überlappenden Stücken, weich überblendet."""
    from bs_roformer import MelBandRoformer
    model = MelBandRoformer(**KIM)
    state = torch.load(MODELS / "MelBandRoformer.ckpt", map_location="cpu", weights_only=True)
    model.load_state_dict(state.get("state_dict", state) if "state_dict" in state else state, strict=True)
    model.to(device).eval()
    length = mix.shape[1]
    hop = KIM_CHUNK // KIM_OVERLAP
    fade = torch.ones(KIM_CHUNK)
    ramp = torch.linspace(0, 1, hop // 2)
    fade[:len(ramp)], fade[-len(ramp):] = ramp, ramp.flip(0)
    padded = torch.nn.functional.pad(mix, (hop, hop + KIM_CHUNK))
    out = torch.zeros_like(padded)
    weight = torch.zeros(padded.shape[1])
    starts = list(range(0, length + hop, hop))
    with torch.inference_mode():
        for index, start in enumerate(starts):
            piece = padded[:, start:start + KIM_CHUNK]
            result = model(piece[None].to(device))[0].float().cpu()
            result = result[0] if result.dim() == 3 else result   # (Stimmen, 2, n) bei num_stems=1 → (2, n)
            result = torch.nn.functional.pad(result, (0, max(0, KIM_CHUNK - result.shape[1])))[:, :KIM_CHUNK]
            out[:, start:start + KIM_CHUNK] += result * fade
            weight[start:start + KIM_CHUNK] += fade
            if index % 4 == 0:
                step(f"trennt Gesang und Beat ({round(100 * (index + 1) / len(starts))} %)")
    return (out / weight.clamp(min=1e-6))[:, hop:hop + length]


def demucs_parts(beat, rate, device):
    """Schlagzeug, Bass, Instrumente aus dem Beat (2, n) – htdemucs_ft aus den heruntergeladenen Dateien."""
    from demucs.apply import BagOfModels, apply_model
    from demucs.hf import load_safetensors_model
    folder = MODELS / "htdemucs_ft"
    with open(folder / "htdemucs_ft.yaml") as fh:
        bag = yaml.safe_load(fh)
    model = BagOfModels([load_safetensors_model(folder / f"{sig}.safetensors") for sig in bag["models"]],
                        bag.get("weights"), bag.get("segment"))
    x = resample(beat, rate, model.samplerate)
    ref = x.mean(0)
    with torch.inference_mode():
        stems = apply_model(model, ((x - ref.mean()) / (ref.std() + 1e-8))[None], device=device, shifts=0, split=True,
                            overlap=0.25, progress=False)[0]
    stems = stems * (ref.std() + 1e-8) + ref.mean()
    return {name: resample(stems[model.sources.index(name)].cpu(), model.samplerate, rate)[:, :beat.shape[1]]
            for name in ("drums", "bass")}


def main():
    src, out, parts = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
    device = "cuda" if torch.cuda.is_available() else "cpu"   # ROCm-PyTorch meldet die Radeon als „cuda“
    step(f"lädt den Song ({torch.cuda.get_device_name(0) if device == 'cuda' else 'Prozessor'})")
    wav, rate = sf.read(src, dtype="float32", always_2d=True)
    if wav.shape[1] == 1:
        wav = np.repeat(wav, 2, axis=1)
    mix = torch.from_numpy(wav[:, :2].T.copy())
    vocals = resample(roformer_vocals(resample(mix, rate, KIM_RATE), device), KIM_RATE, rate)
    vocals = torch.nn.functional.pad(vocals, (0, max(0, mix.shape[1] - vocals.shape[1])))[:, :mix.shape[1]]
    beat = mix - vocals   # zusammen ergeben beide wieder genau den Song

    def save(name, data):
        sf.write(out / f"{name}.wav", np.clip(data.numpy().T, -1, 1), rate, subtype="PCM_16")

    save("vocals", vocals)
    if parts == "4":
        step("trennt Schlagzeug, Bass und Instrumente")
        found = demucs_parts(beat, rate, device)
        save("drums", found["drums"])
        save("bass", found["bass"])
        save("other", beat - found["drums"] - found["bass"])   # der Rest: die Summe der vier Spuren ist der Song
    else:
        save("instrumental", beat)
    step("fertig")


if __name__ == "__main__":
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    main()
