"""The game's recorded sounds (packages/web/public/vendor/sounds)
from the originals they were taken from (its README.md says which):

    python3 tools/maps/sounds.py tires_squal_loop.wav <Starter-Kit-Racing> <kenney-interface-sounds>

Needs ffmpeg, numpy and scipy. The signals are made blunt on purpose: nothing
above a few hundred hertz, no tune, no ring.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, sosfiltfilt

RATE = 44100
OUT = Path(__file__).resolve().parents[2] / 'packages/web/public/vendor/sounds'


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def low(x, hz, order=4):
    return sosfilt(butter(order, hz / (RATE / 2), output='sos'), x)


def high(x, hz, order=2):
    return sosfilt(butter(order, hz / (RATE / 2), 'high', output='sos'), x)


def slower(x, speed):
    return np.interp(np.arange(0, len(x) - 1, speed), np.arange(len(x)), x)


def save(name, x, peak, rate=RATE):
    x = x * peak / np.abs(x).max()
    wavfile.write(OUT / f'{name}.wav', rate, np.round(x * 32767).astype(np.int16))


def thud(x, ms, below, above, speed):
    """Struck once and gone."""
    x = np.concatenate([np.zeros(int(RATE * 0.003)), x[np.argmax(np.abs(x) > 0.01):], np.zeros(RATE // 4)])
    x = high(low(slower(x, speed), below), above)[: int(RATE * ms / 1000)]
    t = np.arange(len(x)) / RATE
    x *= np.exp(-np.maximum(0, t - 0.015) / (ms / 1000 * 0.28))
    a, b = int(RATE * 0.003), int(RATE * 0.012)
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x


def main(squeal, racing, interface):
    OUT.mkdir(parents=True, exist_ok=True)
    # the tyres: the rumble of the place and the hiss taken off; audio.ts joins
    # the ends
    x = load(squeal)
    tone = butter(2, [350 / (RATE / 2), 4200 / (RATE / 2)], 'band', output='sos')
    save('skid', sosfiltfilt(tone, x), 0.8)
    # knocks: one sound, whole and dull
    hit = load(Path(racing) / 'audio/impact.ogg')
    # (audio.ts turns the car's sounds down below 250 Hz)
    save('crash', high(hit, 150), 0.9)
    save('knock', thud(hit, 160, 1200, 150, 0.9), 0.8)
    sounds = Path(interface) / 'addons/kenney_interface_sounds'
    back = load(sounds / 'back_002.wav')
    save('count', thud(back, 80, 700, 110, 1.0), 0.30)
    save('go', thud(back, 150, 800, 100, 0.8), 0.45)
    save('finish', thud(back, 240, 600, 70, 0.55), 0.60)
    save('medal', thud(back, 150, 600, 90, 0.7), 0.40)


if __name__ == '__main__':
    main(*sys.argv[1:4])
