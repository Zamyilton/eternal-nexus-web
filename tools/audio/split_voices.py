#!/usr/bin/env python3
"""Split one ElevenLabs voice recording (all lines in voice-lines.json order) into clips.

Usage: python3 -I split_voices.py voice-lines.json <voice-id> <recording.mp3> <out-dir> [<calibration.json>]

ElevenLabs leaves a pause between dialogue turns, but commas inside a line can
leave pauses too. So: find every pause (ffmpeg silencedetect), then choose the
len(lines)-1 pauses that make each clip's length closest to that line's
expected length (dynamic programming). Expected lengths come from the
calibration file (seconds per line, measured on a recording that split
exactly), or else from character counts. Clips are trimmed, faded and saved as
mono 64 kbps MP3: <out-dir>/<voice-id>-<line-id>.mp3.
"""
import json
import re
import subprocess
import sys


def pauses(path):
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-af", "silencedetect=noise=-38dB:d=0.18", "-f", "null", "-"],
        capture_output=True, text=True,
    ).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", out)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", out)]
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True).stdout)
    return list(zip(starts, ends)), dur


def main():
    lines_path, voice, rec, out_dir = sys.argv[1:5]
    cal = json.load(open(sys.argv[5])) if len(sys.argv) > 5 else None
    lines = json.load(open(lines_path))["lines"]
    gaps, total = pauses(rec)
    # Drop leading/trailing silence from the candidate boundaries.
    gaps = [g for g in gaps if g[0] > 0.05 and g[1] < total - 0.05]
    n = len(lines)
    if len(gaps) < n - 1:
        sys.exit(f"{voice}: only {len(gaps)} pauses for {n} lines; regenerate line by line")
    weights = cal if cal else [max(1, len(t)) for _, t in lines]
    speech = total - sum(e - s for s, e in gaps)
    scale = speech / sum(weights)
    expect = [w * scale for w in weights]
    # Boundaries: index into gaps. Clip i runs from end of gap b[i-1] to start of gap b[i].
    INF = float("inf")
    G = len(gaps)
    start_of = lambda j: 0.0 if j < 0 else gaps[j][1]
    end_of = lambda j: total if j >= G else gaps[j][0]
    # dp[i][j]: best cost with clip i ending at gap j (clips 0..i placed).
    dp = [[INF] * (G + 1) for _ in range(n)]
    back = [[-1] * (G + 1) for _ in range(n)]
    for j in range(G):
        d = end_of(j) - 0.0
        dp[0][j] = (d - expect[0]) ** 2 / expect[0]
    for i in range(1, n):
        last = i == n - 1
        for j in (range(G, G + 1) if last else range(G)):
            for k in range(j if not last else G):
                if dp[i - 1][k] == INF:
                    continue
                d = end_of(j) - start_of(k)
                c = dp[i - 1][k] + (d - expect[i]) ** 2 / expect[i]
                if c < dp[i][j]:
                    dp[i][j], back[i][j] = c, k
    j = G
    cuts = []
    for i in range(n - 1, -1, -1):
        cuts.append(j)
        j = back[i][j]
    cuts.reverse()
    clips = []
    prev = -1
    for i, j in enumerate(cuts):
        a, b = start_of(prev), end_of(j)
        clips.append((lines[i][0], max(0.0, a - 0.03), min(total, b + 0.08)))
        prev = j
    for lid, a, b in clips:
        length = b - a
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-t", f"{length:.3f}", "-i", rec,
             "-af", f"afade=t=in:d=0.01,afade=t=out:st={max(0, length - 0.06):.3f}:d=0.06,loudnorm=I=-16:TP=-1.5",
             "-ac", "1", "-ar", "44100", "-b:a", "64k", f"{out_dir}/{voice}-{lid}.mp3"],
            check=True,
        )
    print(json.dumps({"voice": voice, "clips": [[lid, round(b - a, 2), round(e, 2)] for (lid, a, b), e in zip(clips, expect)]}))


if __name__ == "__main__":
    main()
