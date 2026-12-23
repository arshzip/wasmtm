# engine-sound-generator (vendored)

`engine_sound_generator_worklet.js` is copied unchanged from
https://github.com/Antonio-R1/engine-sound-generator
(commit c76c5adb9e63f5a54fb0def3b97e8e0ac1a7dea1, `src/engine_sound_generator/`),
MIT licensed (see LICENSE). It is an AudioWorklet that synthesizes a car
engine from a physical model (cylinders, valves, exhaust and muffler as
waveguides), after Baldan et al., "Physically informed car engine sound
synthesis for virtual and augmented environments" (2015).

packages/web/src/engine-synth.ts loads it and drives its rpm from the game.
