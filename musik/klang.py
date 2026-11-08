"""Klang-Werkzeuge des Musik-Bereichs. Läuft in musik/venv (numpy, scipy, soundfile), aufgerufen von der Brücke.

  klang.py hoehen <ein.wav> <aus.wav>     Höhen ausgleichen, die der Klang-Decoder von ACE-Step 1.5 verliert
  klang.py stimme <song.wav> <aus.wav>    Klangfarben-Referenz: die drei 10-s-Stellen mit der meisten Stimme
  klang.py tempo <song.wav> [bpm]         Tempo und erster Schlag aus dem Ton (gibt JSON aus)

Übernommen aus app/klang.py des „Music Generator“ (MIT-Lizenz):
  Copyright (c) 2026 EdgeBird-Lab
  Copyright (c) 2026 ALPHATESTER (ursprüngliches Projekt „music-generator“)
  Der vollständige Lizenztext steht in musik/LIZENZ-music-generator.txt.
"""
import json
import math
import sys

import numpy as np
import soundfile as sf
from scipy.signal import lfilter

# Höhen ausgleichen: Der VAE verliert über 16 kHz rund 8 dB und zwischen 8 und 16 kHz knapp 3 dB (gemessen von EdgeBird-Lab,
# indem ein fertiges Stück nur durch den VAE kodiert und wieder dekodiert wurde). Ausgleich wie ffmpeg
# „treble=g=6:f=12000:t=s:w=0.7“, danach die Spitze auf 0,95.
SHELF_GAIN_DB, SHELF_FREQ, SHELF_SLOPE, PEAK = 6.0, 12000.0, 0.7, 0.95


def hoehen(src, dst):
    pcm, fs = sf.read(src, dtype="float64", always_2d=True)
    if fs < 2 * SHELF_FREQ:
        sf.write(dst, pcm, fs, subtype="PCM_16")
        return
    # Biquad-High-Shelf nach dem Audio-EQ-Cookbook (R. Bristow-Johnson)
    a = 10 ** (SHELF_GAIN_DB / 40)
    w0 = 2 * math.pi * SHELF_FREQ / fs
    cw, sw = math.cos(w0), math.sin(w0)
    alpha = sw / 2 * math.sqrt((a + 1 / a) * (1 / SHELF_SLOPE - 1) + 2)
    sa = 2 * math.sqrt(a) * alpha
    b = [a * ((a + 1) + (a - 1) * cw + sa), -2 * a * ((a - 1) + (a + 1) * cw), a * ((a + 1) + (a - 1) * cw - sa)]
    den = [(a + 1) - (a - 1) * cw + sa, 2 * ((a - 1) - (a + 1) * cw), (a + 1) - (a - 1) * cw - sa]
    out = lfilter(b, den, pcm, axis=0)
    peak = float(np.abs(out).max()) if out.size else 0.0
    if peak > PEAK:
        out *= PEAK / peak
    sf.write(dst, out, fs, subtype="PCM_16")


# Stimme verwenden: drei Stellen zu je 10 s, so bildet auch ACE-Step seine Referenzen. Bewertet wird der Pegel im Stimmband
# (200–4000 Hz), soweit er in der Stereo-Mitte liegt: Gesang ist fast immer mittig gemischt, breite Gitarren fallen heraus.
REF_PARTS, REF_SECONDS, REF_FRAME = 3, 10, 4096


def _stimm_kurve(pcm, fs):
    left, right = pcm[:, 0].astype(np.float32), pcm[:, -1].astype(np.float32)
    mid, side = (left + right) / 2, (left - right) / 2
    win = np.hanning(REF_FRAME)
    freqs = np.fft.rfftfreq(REF_FRAME, 1 / fs)
    band = (freqs >= 200) & (freqs < 4000)
    curve = []
    for sec in range(len(pcm) // fs):
        starts = range(sec * fs, max(sec * fs + 1, (sec + 1) * fs - REF_FRAME), REF_FRAME // 2)
        m = np.abs(np.fft.rfft(np.stack([mid[i:i + REF_FRAME] for i in starts]) * win))[:, band]
        d = np.abs(np.fft.rfft(np.stack([side[i:i + REF_FRAME] for i in starts]) * win))[:, band]
        curve.append(float(np.sqrt((np.clip(m - d, 0, None) ** 2).mean())))
    return np.array(curve)


def stimme(src, dst):
    pcm, fs = sf.read(src, dtype="int16", always_2d=True)
    if len(pcm) <= REF_PARTS * REF_SECONDS * fs:
        sf.write(dst, pcm, fs, subtype="PCM_16")
        return
    score = np.convolve(_stimm_kurve(pcm, fs), np.ones(REF_SECONDS) / REF_SECONDS, mode="valid")
    picked = []
    for sec in np.argsort(-score):
        if all(abs(int(sec) - p) >= REF_SECONDS + 2 for p in picked):
            picked.append(int(sec))
        if len(picked) == REF_PARTS:
            break
    sf.write(dst, np.concatenate([pcm[p * fs:(p + REF_SECONDS) * fs] for p in sorted(picked)]), fs, subtype="PCM_16")


# Tempo: Das Tempo aus den Metadaten lag in Stichproben gut 1 % daneben – genug, damit zwei Spuren in 45 Sekunden eine halbe
# Sekunde auseinanderlaufen. Deshalb aus der Einsatzkurve messen: das Viertel-Raster, auf dem die meisten Einsätze liegen.
ONSET_HOP, ONSET_FFT = 256, 1024


def einsaetze(mono):
    win = np.hanning(ONSET_FFT)
    frames = np.lib.stride_tricks.sliding_window_view(mono, ONSET_FFT)[::ONSET_HOP]
    prev, out = None, []
    for start in range(0, len(frames), 2048):
        spec = np.log1p(np.abs(np.fft.rfft(frames[start:start + 2048] * win, axis=1)) * 100)
        full = spec if prev is None else np.vstack([prev, spec])
        out.append(np.clip(np.diff(full, axis=0), 0, None).sum(axis=1))
        prev = spec[-1:]
    curve = np.concatenate(out)
    return (curve - curve.mean()) / (curve.std() + 1e-9)


def beat_tempo(curve, fs, bpm_hint=0.0):
    frame_s = ONSET_HOP / fs
    if not bpm_hint:
        lags = np.arange(int(60 / 180 / frame_s), int(60 / 70 / frame_s))
        auto = np.fft.irfft(np.abs(np.fft.rfft(curve, 2 * len(curve))) ** 2)[lags]
        bpm_hint = 60 / (lags[int(np.argmax(auto))] * frame_s)
    t = np.arange(len(curve)) * frame_s
    w = np.clip(curve, 0, None)
    periods = np.linspace(0.94, 1.06, 481) * 60 / bpm_hint
    strength = [abs((w * np.exp(2j * np.pi * t / p)).sum()) for p in periods]
    return float(60 / periods[int(np.argmax(strength))])


def tempo(src, hint=0.0):
    pcm, fs = sf.read(src, dtype="float32", always_2d=True)
    curve = einsaetze(pcm.mean(axis=1))
    bpm = beat_tempo(curve, fs, hint)
    period = 60 / bpm
    t = np.arange(len(curve)) * ONSET_HOP / fs
    angle = float(np.angle((np.clip(curve, 0, None) * np.exp(2j * np.pi * t / period)).sum()))
    return {"bpm": round(bpm, 2), "beat0": round((angle / (2 * np.pi) * period) % period, 3)}


def beat_lage(target, own, fs, bpm):
    """Um wie viele Sekunden muss die Einsatzkurve own verschoben werden, damit sie auf target liegt? Gesucht wird innerhalb
    eines Takts (gleich schnelle Beats passen jeden Takt wieder); von fast gleich guten Lagen gilt die kleinste. (Versatz, Güte)"""
    n = min(len(target), len(own))
    corr = np.fft.irfft(np.fft.rfft(target[:n], 2 * n) * np.conj(np.fft.rfft(own[:n], 2 * n))) / n
    bar = int(4 * 60 / bpm * fs / ONSET_HOP)
    lags = np.r_[-bar:bar + 1]
    values = corr[lags]
    good = lags[values >= 0.9 * values.max()]
    best = int(good[int(np.argmin(np.abs(good)))])
    return best * ONSET_HOP / fs, float(max(0.0, corr[best]))


MAX_STRETCH = 0.03   # mehr wäre als Tonhöhe zu hören; dann lieber von Hand im Studio anlegen


def platzieren(song_path, vocals_path, beat_path, bpm, out_path):
    """Neue Stimme: Der Gesang eines frisch erzeugten Songs sitzt im Takt seines eigenen Beats. Dessen Tempo und Lage messen
    und auf den Ziel-Beat umrechnen (höchstens 3 % strecken, wie langsameres Abspielen). Gibt Versatz, Streckung, Güte zurück."""
    from scipy.signal import resample_poly
    song, fs = sf.read(song_path, dtype="float32", always_2d=True)
    vocals, _ = sf.read(vocals_path, dtype="float32", always_2d=True)
    target, target_fs = sf.read(beat_path, dtype="float32", always_2d=True)
    if target_fs != fs:
        target = resample_poly(target, fs, target_fs, axis=0)
    curve_target, curve_own = einsaetze(target.mean(axis=1)), einsaetze((song - vocals).mean(axis=1))
    tempo_target, tempo_own = beat_tempo(curve_target, fs, bpm), beat_tempo(curve_own, fs, bpm)
    ratio = tempo_own / tempo_target   # > 1: der neue Song ist zu schnell und wird gestreckt
    if abs(ratio - 1) > MAX_STRETCH:
        sf.write(out_path, np.clip(vocals, -1, 1), fs, subtype="PCM_16")
        return {"shift": 0.0, "ratio": 1.0, "quality": 0.0}
    up, down = int(round(ratio * 1000)), 1000
    vocals_fit = resample_poly(vocals, up, down, axis=0)
    rest_fit = resample_poly(song - vocals, up, down, axis=0)
    shift, quality = beat_lage(curve_target, einsaetze(rest_fit.mean(axis=1)), fs, tempo_target)
    sf.write(out_path, np.clip(vocals_fit, -1, 1), fs, subtype="PCM_16")
    return {"shift": round(shift, 3), "ratio": round(ratio, 4), "quality": round(quality, 3), "bpm": round(tempo_target, 2)}


def mischen(converted_path, instrumental_path, original_vocals_path, out_path):
    """Meine Stimme: umgewandelter Gesang (z. B. Mono 40 kHz aus Applio) plus Beat. Rate und Länge angleichen, Pegel per RMS an
    den ursprünglichen Gesang (höchstens ±12 dB), Spitzen auf 0,98 begrenzen."""
    from scipy.signal import resample_poly
    instr, fs = sf.read(instrumental_path, dtype="float32", always_2d=True)
    conv, conv_fs = sf.read(converted_path, dtype="float32", always_2d=True)
    orig, _ = sf.read(original_vocals_path, dtype="float32", always_2d=True)
    if conv_fs != fs:
        conv = resample_poly(conv, fs, conv_fs, axis=0)
    if conv.shape[1] != instr.shape[1]:
        conv = np.repeat(conv.mean(axis=1, keepdims=True), instr.shape[1], axis=1)
    conv = np.pad(conv[:len(instr)], ((0, max(0, len(instr) - len(conv))), (0, 0)))

    def rms(a):
        return float(np.sqrt((a ** 2).mean()) + 1e-9)
    gain = float(np.clip(rms(orig) / rms(conv), 0.25, 4.0))
    mixed = instr + conv * gain
    peak = float(np.abs(mixed).max())
    limit = 0.98 / peak if peak > 0.98 else 1.0
    sf.write(out_path, mixed * limit, fs, subtype="PCM_16")
    return {"gain_db": round(20 * math.log10(gain), 1), "limit_db": round(20 * math.log10(limit), 1)}


# Grundton (für „Meine Stimme“: Oktave automatisch wählen): YIN mit kumulativ normierter Differenzfunktion bei 16 kHz,
# Fenster 64 ms, Schritt 10 ms, 70–1000 Hz. Leise und unperiodische Fenster zählen nicht; für die Oktave reicht der Median.
F0_FS, F0_WIN, F0_HOP, F0_MIN, F0_MAX, F0_THRESHOLD = 16000, 1024, 160, 70.0, 1000.0, 0.15


def grundton(path):
    pcm, fs = sf.read(path, dtype="float32", always_2d=True)
    mono = pcm.mean(axis=1)
    step = max(1, int(round(fs / F0_FS)))
    x = mono[: len(mono) // step * step].reshape(-1, step).mean(axis=1)
    sr = fs / step
    tau_min, tau_max = int(sr / F0_MAX), int(sr / F0_MIN)
    span = F0_WIN + tau_max
    if len(x) < span + F0_HOP:
        return 0.0
    peak = float(np.abs(x).max()) or 1.0
    frames = np.lib.stride_tricks.sliding_window_view(x, span)[::F0_HOP]
    n_fft = 1 << int(np.ceil(np.log2(span + F0_WIN)))
    taus = np.arange(1, tau_max + 1)
    found = []
    for start in range(0, len(frames), 256):
        b = frames[start:start + 256]
        a = b[:, :F0_WIN]
        level = np.sqrt((a ** 2).mean(axis=1))
        r = np.fft.irfft(np.conj(np.fft.rfft(a, n_fft)) * np.fft.rfft(b, n_fft), n_fft)[:, :tau_max + 1]
        c = np.concatenate([np.zeros((len(b), 1)), np.cumsum(b.astype(np.float64) ** 2, axis=1)], axis=1)
        d = np.clip(c[:, F0_WIN][:, None] + (c[:, taus + F0_WIN] - c[:, taus]) - 2 * r[:, 1:], 0, None)
        cmnd = d * taus / (np.cumsum(d, axis=1) + 1e-12)
        for i in range(len(b)):
            if level[i] < 0.04 * peak:
                continue
            below = np.nonzero(cmnd[i][tau_min - 1:tau_max] < F0_THRESHOLD)[0]
            if not len(below):
                continue
            t = tau_min - 1 + int(below[0])
            while t + 1 < tau_max and cmnd[i][t + 1] < cmnd[i][t]:
                t += 1
            found.append(sr / (t + 1))
    return float(np.median(found)) if len(found) >= 20 else 0.0


def oktave(f0_voice, f0_singing):
    """Tonhöhenversatz (-12, 0, +12) für die Umwandlung eines Gesangs in eine Stimme, deren Aufnahmen meist Sprache sind:
    gesungen liegt eine Stimme rund 7 Halbtöne über dem Sprechen. Berichtigt wird nur um 5 (zu hoch klingt gepresst),
    dann auf ganze Oktaven gerundet – nur die bleiben in der Tonart."""
    if f0_voice <= 0 or f0_singing <= 0:
        return 0
    return int(max(-12, min(12, 12 * round((12 * math.log2(f0_voice / f0_singing) + 5) / 12))))


if __name__ == "__main__":
    befehl = sys.argv[1]
    if befehl == "hoehen":
        hoehen(sys.argv[2], sys.argv[3])
    elif befehl == "stimme":
        stimme(sys.argv[2], sys.argv[3])
    elif befehl == "tempo":
        print(json.dumps(tempo(sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.0)))
    elif befehl == "platzieren":
        print(json.dumps(platzieren(sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5]), sys.argv[6])))
    elif befehl == "mischen":
        print(json.dumps(mischen(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])))
    elif befehl == "grundton":
        print(json.dumps({"f0": round(grundton(sys.argv[2]), 1)}))
    elif befehl == "oktave":
        print(json.dumps({"halbtoene": oktave(float(sys.argv[2]), grundton(sys.argv[3]))}))
    else:
        raise SystemExit(f"unbekannter Befehl: {befehl}")
