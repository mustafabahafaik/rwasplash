"""Voice for the demo video.

Mode A (default, placeholder): edge-tts, en-US-AndrewNeural, +8 %. Writes S01.mp3 ... S14.mp3 and the word
times in S01.json ... S14.json. Needs the internet (the script text goes to Microsoft's speech service).
Mode B: your own recording. Put S01.wav ... S14.wav in voice/own/; scripts/prepare.mjs prefers them, scene
by scene, so this script is only needed for the scenes you did not record.

Usage: python voice/tts.py [S05 S10 ...]
"""
import asyncio
import json
import re
import sys
from pathlib import Path

import edge_tts

HERE = Path(__file__).parent
VOICE = "en-US-AndrewNeural"
RATE = "+8%"

# How a few words are handed to the voice; the captions keep the spelling on the left.
SPOKEN = {
    "RWASplash": "R.W.A. Splash",
    "spUSD": "S.P. USD",
    "NAV": "nav",
    "XLM": "X.L.M.",
    "YieldBlox": "Yield Blocks",
    "CI": "C.I.",
    "DeFi": "Dee Fye",
}


def spoken(token: str) -> str:
    m = re.match(r"^(\W*)([\w-]+?)(\W*)$", token)
    if m and m.group(2) in SPOKEN:
        s = SPOKEN[m.group(2)]
        tail = m.group(3)
        return m.group(1) + (s[:-1] if s.endswith(".") and tail.startswith(".") else s) + tail
    return token


def letters(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


async def make(scene: dict) -> None:
    tokens = scene["text"].split()
    said = [spoken(t) for t in tokens]
    audio = bytearray()
    events = []
    speech = edge_tts.Communicate(" ".join(said), VOICE, rate=RATE, boundary="WordBoundary")
    async for part in speech.stream():
        if part["type"] == "audio":
            audio += part["data"]
        elif part["type"] == "WordBoundary":
            events.append((letters(part["text"]), part["offset"] / 1e7, (part["offset"] + part["duration"]) / 1e7))
    (HERE / f"{scene['id']}.mp3").write_bytes(audio)

    # walk the spoken letters and the voice's word events side by side
    spans = []  # letter position -> event times
    for text, start, end in events:
        n = max(1, len(text))
        spans += [(start + (end - start) * i / n, start + (end - start) * (i + 1) / n) for i in range(len(text))]
    words, at = [], 0
    for token, s in zip(tokens, said):
        n = len(letters(s))
        part = spans[at : at + n]
        at += n
        if not part:
            part = [(words[-1]["end"], words[-1]["end"])] if words else [(0.0, 0.0)]
        words.append({"text": token, "start": round(part[0][0], 3), "end": round(part[-1][1], 3)})
    if at != len(spans):
        print(f"  ! {scene['id']}: {at} letters in the script, {len(spans)} in the voice; caption times may drift")
    (HERE / f"{scene['id']}.json").write_text(json.dumps({"id": scene["id"], "words": words}, indent=1), encoding="utf-8")
    print(f"  {scene['id']}  last word ends at {words[-1]['end']:.2f} s")


async def main() -> None:
    only = set(sys.argv[1:])
    for scene in json.loads((HERE / "script.json").read_text(encoding="utf-8")):
        if not only or scene["id"] in only:
            await make(scene)


asyncio.run(main())
