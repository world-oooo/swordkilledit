"""Queue image jobs to `codex exec` (gpt-6.2-sol, reasoning effort high).

  python3 scripts/gen_art.py [name ...]      # run named jobs (default: all missing)
  python3 scripts/gen_art.py --list

Each job = shared art bible (art/prompts/_style.md) + its own brief, with the
approved hero sheet attached as the style reference. Existing outputs are
skipped, so the script can be re-run after a failure.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
REPO = WEB.parent
SRC = WEB / "art" / "src"
LOGS = Path(os.environ.get("ART_LOGS", "/private/tmp/claude-501/s/420154648563/scratchpad/codex"))
STYLE = (WEB / "art" / "prompts" / "_style.md").read_text()
JOBS = json.loads((WEB / "art" / "prompts" / "jobs.json").read_text())
WORKERS = int(os.environ.get("ART_WORKERS", "4"))


def run(name: str) -> str:
    job = JOBS[name]
    out = SRC / f"{name}.png"
    if out.exists():
        return f"skip {name}"
    rel = out.relative_to(REPO)
    canvas = job.get("canvas", "a square canvas at the highest resolution available")
    prompt = (
        f"{STYLE}\n\nSAVE PATH (relative to the working directory): {rel}\n"
        f"CANVAS: {canvas}.\n\nBRIEF:\n{job['brief']}\n"
    )
    refs = job.get("refs", ["hero_sheet"])
    cmd = [
        "codex", "exec", "-m", "gpt-6.2-sol",
        "-c", 'model_reasoning_effort="high"',
        "-s", "workspace-write", "-C", str(REPO),
    ]
    for r in refs:
        cmd += ["-i", str(SRC / f"{r}.png")]
    cmd += ["-"]
    LOGS.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    for attempt in range(2):
        with open(LOGS / f"{name}.log", "w") as log:
            subprocess.run(cmd, input=prompt, text=True, stdout=log, stderr=subprocess.STDOUT, cwd=REPO)
        if out.exists():
            return f"ok   {name} {time.time() - t0:.0f}s"
    return f"FAIL {name} (see {LOGS / (name + '.log')})"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--list" in sys.argv:
        for k in JOBS:
            print(("done " if (SRC / f"{k}.png").exists() else "todo ") + k)
        return
    names = args or [k for k in JOBS if not (SRC / f"{k}.png").exists()]
    with ThreadPoolExecutor(WORKERS) as ex:
        for msg in ex.map(run, names):
            print(msg, flush=True)


if __name__ == "__main__":
    main()
