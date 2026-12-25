"""Synthesises the music and sound effects, so nothing needs a licence. Needs numpy and ffmpeg.

Music is written to public/audio/music.m4a and effects to sfx.m4a, timed by src/cues.json.
"""
import json
import subprocess
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SR, LENGTH = 48_000, 58
N = SR * LENGTH
rng = np.random.default_rng(7)
BEAT = 0.5


def band(x, low, high):
    """Zero-phase band-pass with soft edges."""
    size = 1 << int(np.ceil(np.log2(len(x))))  # powers of two transform fastest
    f = np.fft.rfftfreq(size, 1 / SR)
    gain = 1 / (1 + (low / np.maximum(f, 1e-3)) ** 6) / (1 + (f / high) ** 6)
    return np.fft.irfft(np.fft.rfft(x, size) * gain, size)[: len(x)]


def convolve(x, ir):
    size = 1 << int(np.ceil(np.log2(len(x) + len(ir))))
    return np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[: len(x)]


def reverb(stereo, seconds=2.4, wet=0.3):
    t = np.arange(int(SR * seconds)) / SR
    out = []
    for channel in stereo:
        ir = band(rng.standard_normal(len(t)), 250, 5500) * np.exp(-t * 5.5 / seconds)
        out.append(channel + wet * convolve(channel, ir / np.sqrt((ir**2).sum())))
    return np.array(out)


def add(track, sound, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    sound = sound[..., : max(0, N - i)]
    left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    if sound.ndim == 1:
        sound = np.array([sound * left, sound * right]) * 1.2
    track[:, i : i + sound.shape[1]] += sound * gain


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def seconds(d):
    return np.arange(int(SR * d)) / SR


def pad(notes, d):
    t = seconds(d + 1.2)
    env = np.minimum(1, t / 0.5) * np.clip((d + 1.2 - t) / 1.2, 0, 1)
    out = np.zeros((2, len(t)))
    for n in notes:
        for side in (0, 1):
            for cents in (-6, 5):
                f = hz(n + (cents + side * 3) / 100)
                phase = rng.random() * 6.28
                for h in range(1, 8):
                    level = h**-1.7 * (1 if h < 4 else 0.6 + 0.4 * np.sin(1.1 * t + h))
                    out[side] += level * np.sin(2 * np.pi * f * h * t + phase * h)
    return out * env / (len(notes) * 3)


def pluck(n, bright=1.0):
    t = seconds(0.9)
    f = hz(n)
    tone = np.sin(2 * np.pi * f * t + bright * 1.6 * np.exp(-t * 16) * np.sin(2 * np.pi * 2 * f * t))
    return tone * np.exp(-t * 6.5) * np.minimum(1, t / 0.004)


def bass(n, d):
    t = seconds(d)
    env = np.minimum(1, t / 0.012) * np.clip((d - t) / 0.06, 0, 1) * np.exp(-t * 0.9)
    f = hz(n)
    return np.tanh(1.5 * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t))) * env


def kick():
    t = seconds(0.4)
    phase = 2 * np.pi * (46 * t + 95 * (1 - np.exp(-t * 32)) / 32)
    return np.sin(phase) * np.exp(-t * 10) + 0.12 * np.exp(-t * 300) * rng.standard_normal(len(t))


def hat(decay=70):
    t = seconds(0.18)
    return band(rng.standard_normal(len(t)), 7500, 15000) * np.exp(-t * decay)


def clap():
    t = seconds(0.35)
    env = sum(np.where(t >= o, np.exp(-(t - o) * 130), 0) for o in (0, 0.011, 0.021)) + np.exp(-t * 18) * 0.6
    return band(rng.standard_normal(len(t)), 900, 5200) * env * 0.6


def sweep(d, f0, f1, peak=0.6):
    """Noise through a moving band: whooshes and risers."""
    size, hop = 2048, 512
    count = int(d * SR) // hop
    out = np.zeros(count * hop + size)
    window = np.hanning(size)
    freq = np.fft.rfftfreq(size, 1 / SR)
    noise = rng.standard_normal(len(out))
    for i in range(count):
        x = i / count
        centre = f0 * (f1 / f0) ** x
        shape = np.exp(-(((np.log2(np.maximum(freq, 20) / centre)) / 0.75) ** 2))
        level = (x / peak) ** 2 if x < peak else ((1 - x) / (1 - peak)) ** 1.6
        chunk = np.fft.irfft(np.fft.rfft(noise[i * hop : i * hop + size] * window) * shape)
        out[i * hop : i * hop + size] += chunk * window * level
    return out / np.abs(out).max()


# --- music ---------------------------------------------------------------------------------------
CHORDS = [  # Am9, Fmaj7, C, Gsus: root, then a close voicing
    (45, [57, 60, 64, 67, 71]),
    (41, [57, 60, 64, 65, 69]),
    (48, [55, 60, 64, 67, 71]),
    (43, [55, 59, 62, 67, 69]),
]
pads, plucks, low, drums = (np.zeros((2, N)) for _ in range(4))
KICK, HAT, HAT_OPEN, CLAP = kick(), hat(), hat(26), clap()
kicks = []
for bar in range(29):
    start = bar * 4 * BEAT
    root, notes = CHORDS[bar % 4] if bar < 26 else [CHORDS[1], CHORDS[2], CHORDS[2]][bar - 26]
    if bar != 28:
        add(pads, pad(notes, 4 if bar == 27 else 2), start, 0.5)
    beat = 6 <= bar < 11 or 16 <= bar < 26
    full = 16 <= bar < 26
    if 3 <= bar < 26:
        pattern = [0, 2, 4, 1, 3, 2, 4, 3] if bar % 2 else [0, 2, 3, 4, 2, 1, 3, 4]
        for step, k in enumerate(pattern):
            if bar < 6 and step % 2:
                continue
            level = 0.24 if full else 0.2
            add(plucks, pluck(notes[k] + 12, 0.6 + 0.4 * full), start + step * BEAT / 2, level, 0.5 * (-1) ** step)
            if full and step % 4 == 2:
                add(plucks, pluck(notes[k] + 24, 0.4), start + step * BEAT / 2, 0.08, -0.5 * (-1) ** step)
    if 3 <= bar < 26 and not 12 <= bar < 14:
        root = root - 12 if root > 45 else root
        if full:
            for at, d in ((0, 0.7), (0.75, 0.22), (1.0, 0.45), (1.5, 0.45)):
                add(low, bass(root, d), start + at, 0.42)
        else:
            add(low, bass(root, 1.9), start, 0.36)
    if beat:
        for b in range(4):
            if full or b % 2 == 0:
                add(drums, KICK, start + b * BEAT, 0.62)
                kicks.append(start + b * BEAT)
            add(drums, HAT, start + (b + 0.5) * BEAT, 0.12 if full else 0.08, 0.2)
            if full:
                add(drums, HAT, start + (b + 0.25) * BEAT, 0.035, -0.3)
                add(drums, HAT, start + (b + 0.75) * BEAT, 0.05, -0.3)
                if b % 2:
                    add(drums, CLAP, start + b * BEAT, 0.24)
        if full and bar % 4 == 3:
            add(drums, HAT_OPEN, start + 3.5 * BEAT, 0.1)
    if bar in (14, 15):
        for step in range(8 if bar == 14 else 16):
            size = 2 / (8 if bar == 14 else 16)
            add(drums, HAT, start + step * size, 0.03 + 0.05 * step * size / 2, 0.2)
add(pads, sweep(4, 300, 6000, 0.97), 28, 0.13)  # riser into the result
add(plucks, pluck(84, 0.3), 56, 0.12)

echo = np.zeros_like(plucks)
for k in range(1, 5):
    d = int(SR * BEAT * 0.75 * k)
    echo[:, d:] += (plucks if k % 2 == 0 else plucks[::-1])[:, :-d] * 0.42**k
duck = np.ones(N)
for at in kicks:
    i = int(at * SR)
    t = seconds(0.32)[: N - i]
    duck[i : i + len(t)] = np.minimum(duck[i : i + len(t)], 1 - 0.42 * np.exp(-t * 11))
pads = np.array([band(c, 120, 5200) for c in pads])
low = np.array([band(c, 28, 900) for c in low])
music = reverb(pads * duck * 0.9 + (plucks + echo) * (0.6 + 0.4 * duck), wet=0.32) + low * duck + reverb(drums, 0.9, 0.08)
t = np.arange(N) / SR
music *= np.interp(t, [0, 1.2, 6, 55.5, 57.9], [0, 0.8, 0.9, 1, 0])


# --- effects -------------------------------------------------------------------------------------
def tones(notes, gap, decay, bright=0.3):
    t = seconds(1.6)
    out = np.zeros(len(t))
    for k, n in enumerate(notes):
        i = int(k * gap * SR)
        s = t[: len(t) - i]
        out[i:] += (np.sin(2 * np.pi * hz(n) * s) + bright * np.sin(4 * np.pi * hz(n) * s)) * np.exp(-s * decay) * np.minimum(1, s / 0.003)
    return out * 0.4


def click():
    t = seconds(0.06)
    return band(rng.standard_normal(len(t)), 1800, 7000) * np.exp(-t * 260) * 0.8 + 0.35 * np.sin(2 * np.pi * 1500 * t) * np.exp(-t * 190)


def impact():
    t = seconds(2.2)
    boom = np.sin(2 * np.pi * (38 * t + 40 * (1 - np.exp(-t * 14)) / 14)) * np.exp(-t * 2.6)
    return boom * 0.9 + band(rng.standard_normal(len(t)), 80, 1400) * np.exp(-t * 7) * 0.35


def drop():
    t = seconds(0.35)
    body = np.sin(2 * np.pi * (110 * t + 130 * (1 - np.exp(-t * 40)) / 40)) * np.exp(-t * 17)
    body[: len(click())] += click() * 0.6
    return body * 0.8


def scan():
    t = seconds(3.6)
    grains = np.zeros(len(t))
    for k in range(48):  # one soft tick for each word that forms
        i = int((0.25 + k * 3.2 / 48) * SR)
        g = t[: 2400]
        grains[i : i + 2400] += np.sin(2 * np.pi * hz([81, 84, 88, 91][k * 5 % 4]) * g) * np.exp(-g * 95) * (0.5 + 0.5 * rng.random())
    return grains * 0.32


SOUNDS = {
    "impact": impact,
    "whoosh": lambda: sweep(0.9, 280, 2600, 0.45) * 0.5,
    "shimmer": lambda: tones([84, 88, 91, 95, 96], 0.07, 3.2, 0.15) * 0.5,
    "tick": lambda: click() * 0.6,
    "click": click,
    "drop": drop,
    "success": lambda: tones([76, 83], 0.1, 6),
    "process": lambda: tones([69, 72, 76], 0.16, 14, 0.1) * 0.7,
    "scan": scan,
}
sfx = np.zeros((2, N))
for at, name, gain in json.loads((ROOT / "src/cues.json").read_text()):
    add(sfx, SOUNDS[name](), at, gain * 0.6)
sfx = reverb(sfx, 1.6, 0.16)


def save(track, name, peak):
    track = np.tanh(track / np.abs(track).max() * 1.25) / np.tanh(1.25) * peak
    out = ROOT / "public/audio" / f"{name}.wav"
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2), w.setsampwidth(2), w.setframerate(SR)
        w.writeframes((track.T * 32767).astype("<i2").tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(out), "-c:a", "aac", "-b:a", "256k", str(out.with_suffix(".m4a"))], check=True)
    out.unlink()


save(music, "music", 0.8)
save(sfx, "sfx", 0.8)

# Loudness of each sample over time, for drawing the real waveforms.
peaks = {}
for key, file in (("en", "interview-ideas.mp4"), ("ur", "travel-notes-urdu.mp3")):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(ROOT / "assets" / file), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = np.abs(np.frombuffer(raw, "<i2").astype(float))[: 8000 * 12]
    p = np.array([np.sqrt((c**2).mean()) for c in np.array_split(x, 96)])
    peaks[key] = [round(float(v), 3) for v in p / p.max()]
(ROOT / "src/peaks.json").write_text(json.dumps(peaks))
