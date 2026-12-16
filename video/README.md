# RWASplash demo video

The whole video is made by code: Playwright records the live testnet app, a voice reads the script, and Remotion
cuts it together with captions and effects. Result: `out/rwasplash-demo.mp4` (1920x1080, 30 fps, about 2:46),
`out/rwasplash-demo.srt` for YouTube, and one frame per scene in `out/stills/`.

## Set up once

```
cd video
npm install
npx playwright install chromium
pip install edge-tts
```

ffmpeg comes with `npm install`. Music, images and sound effects are never downloaded.

## Render again

| What changed | Run |
|---|---|
| Only the edit (`src/`) | `npm run render` |
| The script (`voice/script.json`) | `npm run voice`, `npm run prepare-edit`, `npm run render` |
| The app looks different | `npm run capture`, `npm run prepare-edit`, `npm run render` |
| Fresh clone | `npm run capture`, `npm run all` |

`npm run check` measures length, loudness (-14 LUFS), captions and stills. `npm run studio` opens the timeline for a live
preview. `node scripts/render.mjs --at 12.5,40` draws single frames into `out/frames/`.

**Before recording:** `npm run capture` uses the live site and real testnet transactions. It signs up with a passkey from
a virtual authenticator, moves the shared demo clock 30 days ahead and posts the fake NAV once (the site restores it).
One part only: `node capture/run.mjs c8 c9`. c3 to c7 are one session and always run together. A transaction over 90 s
starts the clip again, two tries at most.

Clicks and results are found through `capture/out/*.events.json`, so zooms and cuts follow a new recording. Three things
in the edit are typed by hand and need a look after one: the rounded numbers in S02 and S12 ("$11.9M", "90%+"), and
"twenty-one percent" in `voice/script.json` (the fake $1.31 against the NAV of the day).

## Your own voice (mode B)

1. Read the lines in `voice/script.json`, one WAV per scene: `voice/own/S01.wav` ... `voice/own/S14.wav`.
2. `npm run prepare-edit`, then `npm run render`.

Scenes without a recording keep the generated voice, so you can do them one by one. Levels are matched for you. A longer
recording makes its scene longer and is never cut; the captions are spread over it by word count. On-screen cues move
with the words, so watch the scene once in `npm run studio`. Keep the total under 2:55 (`npm run check` tells you).

## Music

Put a track you may use at `assets/music.mp3` and run `npm run prepare-edit` and `npm run render`. It plays at -20 dB
and drops under the voice. Without the file there is no music.

## What is where

```
capture/   Playwright clips c1 to c9, the cursor, the recorder
voice/     script.json, tts.py (edge-tts; sends the script text to Microsoft's speech service), own/ for recordings
scripts/   sfx (effects made with ffmpeg), prepare (timeline and captions), render, check
src/       Remotion: Video.tsx (cuts, captions, sound), scenes/, sfx.ts (when each effect plays)
```

Recordings, voices and renders are not in git; the steps above make them again.

`capture/` hides the GitHub sidebar by framing only the README, and shows "Demo video" where the README still said
"coming soon". Waiting for testnet is shortened and marked "sped up" on screen.
