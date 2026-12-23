# engine-audio: BAC Mono loops (vendored)

The two `bac-mono-*.mp3` loops (the preset's on-throttle ones) come from
https://github.com/markeasting/engine-audio (commit
d246a85323e42621dc4c16455806ceeba03da098, `public/audio/BAC_Mono_*.wav`,
the "BAC Mono" preset of https://markeasting.github.io/engine/). That
repository is MIT licensed (see LICENSE) and gives no separate credit or
licence for its recordings.

They were converted to 48 kHz mono MP3 at 128 kbit/s (`ffmpeg -ac 1 -ar 48000
-b:a 128k`), from about 4 MB of WAV to about 330 KB:

| File | Source |
|---|---|
| `bac-mono-onlow.mp3` | `BAC_Mono_onlow.wav` |
| `bac-mono-onhigh.mp3` | `BAC_Mono_onhigh.wav` |

packages/web/src/engine-samples.ts mixes them by rpm the way the
original's `Engine.applySounds` does, and fades them out off the throttle.
