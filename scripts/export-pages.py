"""Export the playable Three.js site to a new or empty directory."""
import argparse
import json
import shutil
from pathlib import Path

from web_textures import validate_web_assets

ROOT = Path(__file__).resolve().parents[1]
PLAY = Path("assets/play")


def runtime_files():
    files = {Path("index.html"), Path("style.css"), Path("vendor/LICENSE-three.txt")}
    for folder in ("src", "vendor"):
        files.update(p.relative_to(ROOT) for p in (ROOT / folder).rglob("*.js"))

    manifest = json.loads((ROOT / PLAY / "motion.json").read_text())
    core = manifest["core"]["uri"]
    banks = [bank["uri"] for bank in manifest["banks"]]
    for filename in ["v3.glb", "v3.glb.gz", "remnant.glb", "remnant.glb.gz", "motion.json", core, core + ".gz", *banks]:
        if Path(filename).name != filename:
            raise ValueError(f"Invalid motion asset filename: {filename}")
        files.add(PLAY / filename)
    return sorted(files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    out = parser.parse_args().output.resolve()
    files = runtime_files()
    for path in files:
        if not (ROOT / path).is_file():
            parser.error(f"Missing runtime file: {path}")
    try:
        textures = validate_web_assets(ROOT, files)
    except (OSError, EOFError, ValueError, KeyError, IndexError) as error:
        parser.error(str(error))
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        parser.error(f"Choose a new or empty output directory: {out}")
    for path in files:
        target = out / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / path, target)
    for label, width, height in textures:
        print(f"{label}: {width}×{height}")
    print(f"{len(files)} runtime files, {sum((out / p).stat().st_size for p in files):,} bytes")


if __name__ == "__main__":
    main()
