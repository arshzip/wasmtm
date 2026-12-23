"""The game's checkpoint sounds (packages/web/public/vendor/sounds)
from a camera's shutter (its README.md says which recording):

    python3 tools/maps/checkpoint-sounds.py SHUTTER.aiff

checkpoint.wav is the shutter, its silence trimmed; checkpoint-ahead.wav three
semitones higher (ahead of the best), checkpoint-late.wav three lower (behind
it), lap.wav the shutter twice. A click is short, so each is limited and lightly
saturated until it is as loud over 100 ms as the game's checkpoint sound
(about -10 dB; the plain shutter is far too quiet).
Needs ffmpeg and numpy.
"""
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

RATE = 44100
OUT = Path(__file__).resolve().parents[2] / 'packages/web/public/vendor/sounds'


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def trimmed(x):
    """From just before the first click (no lag at the line) to the last one's
    end, faded at both ends; the hiss between them kept down."""
    loud = np.flatnonzero(np.abs(x) > np.abs(x).max() * 0.15)
    x = x[max(0, loud[0] - int(0.002 * RATE)):loud[-1] + int(0.04 * RATE)].copy()
    floor = np.abs(x).max() * 0.06
    envelope = np.convolve(np.abs(x), np.ones(int(0.004 * RATE)) / int(0.004 * RATE), 'same')
    x *= np.clip(envelope / floor, 0.25, 1)
    fade_in, fade_out = int(0.001 * RATE), int(0.02 * RATE)
    x[:fade_in] *= np.linspace(0, 1, fade_in)
    x[-fade_out:] *= np.linspace(1, 0, fade_out)
    return x


def pitched(x, semitones):
    """Higher or lower and shorter or longer with it, as a tape played faster."""
    ratio = 2 ** (semitones / 12)
    at = np.arange(0, len(x) - 1, ratio)
    return np.interp(at, np.arange(len(x)), x)


def limited(x, ceiling, release=0.03, ahead=0.002):
    """A peak limiter that looks 2 ms ahead: no peak over `ceiling` (of the
    loudest), back up over `release` seconds."""
    x = x / np.abs(x).max()
    need = np.minimum(1, ceiling / np.maximum(np.abs(x), 1e-9))
    n = int(ahead * RATE)
    need = np.lib.stride_tricks.sliding_window_view(np.concatenate([need, np.ones(n)]), n + 1).min(axis=1)[:len(x)]
    back = np.exp(-1 / (release * RATE))
    gain = np.empty_like(need)
    now = 1.0
    for i, v in enumerate(need):
        now = v if v < now else back * now + (1 - back) * v
        gain[i] = now
    return x * gain


def louder(x):
    """18 dB of limiting, then a soft clip: -9 dB over the loudest 100 ms."""
    x = limited(x, 0.12)
    return np.tanh(3 * x / np.abs(x).max())


def save(name, x):
    x = louder(x)
    x = x / np.abs(x).max() * 10 ** (-1 / 20)
    with wave.open(str(OUT / name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())
    print(f'{name}: {len(x) / RATE * 1000:.0f} ms')


shutter = trimmed(load(sys.argv[1]))
save('checkpoint.wav', shutter)
save('checkpoint-ahead.wav', pitched(shutter, 3))
save('checkpoint-late.wav', pitched(shutter, -3))
gap = np.zeros(int(0.12 * RATE))
second = np.concatenate([gap, shutter])
first = np.concatenate([shutter, np.zeros(len(second) - len(shutter))])
save('lap.wav', first + second)
