# GRAVEWIRE

A deterministic monophonic bassline cutter for halftime, speed garage, and drum & bass. Draw pitches into the 16-step matrix, articulate steps with accent and slide, shape the authored sub/reese voice, audition it natively, and export a stereo 44.1 kHz PCM WAV for Ableton or another DAW.

## control contract

- **material:** pitch matrix, accent, slide, root, mode, register, body, bite, decay, drive, space, feedback
- **performance:** play, stop
- **transport/UI:** BPM, swing, pattern length, disclosure groups
- **state:** three job recipes, exact JSON recipe export

Audition and WAV export are sourced from the same deterministic PCM renderer.

```bash
npm install
npm test
npm run build
python3 -m http.server 8080 --directory docs
```

Validate an export:

```bash
npm run validate:wav -- path/to/gravewire.wav
```
