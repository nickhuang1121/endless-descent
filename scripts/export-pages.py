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
    files.add(Path("music") / "Restrained Pulse.mp3")
    for name in [
        "daviddumaisaudio-sword-slash-and-swing-185432.mp3",
        "yodguard-heavy-greatsword-slash-in-the-air-1-450242.mp3",
        "yodguard-heavy-greatsword-slash-in-the-air-2-450243.mp3",
        "dragon-studio-bone-break-sfx-393835.mp3",
        "dragon-studio-armor-impact-from-sword-393843.mp3",
        "daviddumaisaudio-sword-slash-with-metallic-impact-185435.mp3",
        "oxidvideos-hard-footstep-453022.mp3",
    ]:
        files.add(Path("sound_effects") / name)
    # The root entry uses playtest/ as the base for its modules and packed data.
    release = ROOT / "playtest"
    if release.is_dir():
        for pattern in ("index.html", "style.css", "src/**/*.js", "vendor/**/*.js",
                        "vendor/LICENSE-three.txt", "assets/descent-*.bin"):
            files.update(p.relative_to(ROOT) for p in release.glob(pattern) if p.is_file())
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
