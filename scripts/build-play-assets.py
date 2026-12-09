"""Build web-sized playable knights. Run from any directory with Python 3 and Pillow."""
import argparse
import gzip
import hashlib
import io
import json
import re
import struct
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BANK_CLIPS = 12


def chunk(kind, data, pad):
    value = data + pad * (-len(data) % 4)
    return struct.pack("<I4s", len(value), kind) + value


def glb(document, binary):
    document["buffers"] = [{"byteLength": len(binary)}]
    header = json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    data = chunk(b'JSON', header, b' ') + chunk(b'BIN\0', binary, b'\0')
    return struct.pack("<4sII", b'glTF', 2, 12 + len(data)) + data


def read_glb(path):
    data = path.read_bytes()
    magic, version, total, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, kind) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError(f"Invalid GLB: {path}")
    length, kind = struct.unpack_from("<I4s", data, 20+size)
    if kind != b'BIN\0' or length + size + 28 != len(data):
        raise ValueError(f"Expected one embedded buffer: {path}")
    return json.loads(data[20:20+size]), data[28+size:]


def view_bytes(view, buf):
    start = view.get("byteOffset", 0)
    return buf[start:start + view["byteLength"]]


def repack(records, channels, source):
    """Copy exact float32 streams; only relative word pointers change between banks."""
    binary = bytearray()
    offsets = {}

    def store(data):
        if data not in offsets:
            offsets[data] = len(binary) // 4
            binary.extend(data)
        return offsets[data]

    def words(start, count):
        if start < 0 or start+count > len(source)//4:
            raise ValueError("Motion stream is outside its source buffer")
        return source[4*start:4*(start+count)]

    entries = []
    for original in records:
        record = original.copy()
        frame_count = record["frames"]
        record["timeOffset"] = store(words(record["timeOffset"], frame_count))
        pointers = []
        original_pointers = struct.iter_unpack("<i", words(record["trackOffset"], len(channels)))
        for channel, (offset,) in zip(channels, original_pointers):
            width = 3 if channel < 0 else 4
            if offset < 0:
                pointers.append(~store(words(~offset, width)))
            else:
                pointers.append(store(words(offset, width*frame_count)))
        record["trackOffset"] = store(struct.pack(f"<{len(pointers)}i", *pointers))
        entries.append(record)
    return entries, bytes(binary)


def remap(items, used):
    keys = sorted(set(used))
    return [items[i] for i in keys], {old: new for new, old in enumerate(keys)}


def collect_texture_refs(material):
    refs = []
    def visit(obj):
        if isinstance(obj, dict):
            for key, x in obj.items():
                if key.endswith("Texture") and isinstance(x, dict) and "index" in x:
                    refs.append((key, x))
                else:
                    visit(x)
        elif isinstance(obj, list):
            for x in obj:
                visit(x)
    visit(material)
    return refs


def web_image(data, role):
    image = Image.open(io.BytesIO(data))
    image.load()
    # Apexes, rig, UVs and weights are kept verbatim. Larger colour maps retain
    # the painted armor detail; the normal and packed material maps are smaller.
    if role == "baseColorTexture":
        size, quality = 1024, 82
    elif role == "normalTexture":
        size, quality = 512, 93
    else:
        size, quality = 384, 82
    image.thumbnail((size, size), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    if role == "baseColorTexture" and "A" in image.getbands():
        image.save(out, format="PNG", optimize=True)
        return out.getvalue(), "image/png"
    image.convert("RGB").save(out, format="JPEG", quality=quality, optimize=True, subsampling=0)
    return out.getvalue(), "image/jpeg"


def geometry(doc, buf):
    # Preserve node and joint IDs because the motion channels address these IDs.
    # Only the never-rendered first-person meshes are removed from the playable copy.
    for node in doc["nodes"]:
        if node.get("name") in ("FP_KnightArms", "FP_Katana"):
            node.pop("mesh", None)
            node.pop("skin", None)
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    doc["meshes"], meshes = remap(doc["meshes"], (n["mesh"] for n in nodes))
    for n in nodes:
        n["mesh"] = meshes[n["mesh"]]
    prims = [p for m in doc["meshes"] for p in m["primitives"]]
    doc["materials"], materials = remap(doc["materials"], (p["material"] for p in prims))
    for p in prims:
        p["material"] = materials[p["material"]]

    refs = [r for m in doc["materials"] for r in collect_texture_refs(m)]
    doc["textures"], textures = remap(doc["textures"], (r["index"] for _, r in refs))
    for _, ref in refs:
        ref["index"] = textures[ref["index"]]
    doc["images"], images = remap(doc["images"], (t["source"] for t in doc["textures"]))
    for t in doc["textures"]:
        t["source"] = images[t["source"]]
    if "samplers" in doc:
        doc["samplers"], samplers = remap(doc["samplers"], (t["sampler"] for t in doc["textures"] if "sampler" in t))
        for t in doc["textures"]:
            if "sampler" in t:
                t["sampler"] = samplers[t["sampler"]]

    # Support the layouts actually shipped by both knights, including interleaved
    # attributes. Reject extra references instead of creating dangling indices.
    if doc.get("animations") or any(p.get("targets") or p.get("extensions") for p in prims):
        raise ValueError("Extend the play asset generator for morph, compressed, or glTF animation data")
    used = [a for p in prims for a in p["attributes"].values()] + [p["indices"] for p in prims if "indices" in p]
    used += [s["inverseBindMatrices"] for s in doc["skins"]]
    doc["accessors"], accessors = remap(doc["accessors"], used)
    for p in prims:
        p["attributes"] = {k:accessors[i] for k,i in p["attributes"].items()}
        if "indices" in p:
            p["indices"] = accessors[p["indices"]]
    for s in doc["skins"]:
        s["inverseBindMatrices"] = accessors[s["inverseBindMatrices"]]

    old = doc["bufferViews"]
    views, lookup = remap(old, [a["bufferView"] for a in doc["accessors"]] + [im["bufferView"] for im in doc["images"]])
    for a in doc["accessors"]:
        if "sparse" in a:
            raise ValueError("Sparse accessor needs separate bufferView remapping")
        a["bufferView"] = lookup[a["bufferView"]]
    for im in doc["images"]:
        im["bufferView"] = lookup[im["bufferView"]]
    image_views = {}
    for role, ref in refs:
        image = doc["images"][doc["textures"][ref["index"]]["source"]]
        image_views[image["bufferView"]] = (role, image)
    out = bytearray()
    for i, view in enumerate(views):
        data = view_bytes(view, buf)
        if i in image_views:
            role, image = image_views[i]
            data, image["mimeType"] = web_image(data, role)
        out.extend(b'\0' * (-len(out) % 4))
        view.update(buffer=0, byteOffset=len(out), byteLength=len(data))
        out.extend(data)
    doc["bufferViews"] = views
    out.extend(b'\0' * (-len(out) % 4))
    return out


def build(variant, path, dest):
    doc, binary = read_glb(path)
    motion = doc["extras"]["knightMotion"]
    original = view_bytes(doc["bufferViews"][motion["bufferView"]], binary)
    # Extract literal source clip IDs from the same definitions used by combatMoves.
    source_ids = set(re.findall(r"['\"]((?:IP|RM)/[^'\"]+)['\"]", (ROOT/"src/game/combat-moves.js").read_text()))
    if not source_ids or not source_ids.issubset({r["name"] for r in motion["clips"]}):
        raise ValueError("Missing gameplay clip in source bank")
    motion["catalog"] = [record["name"] for record in motion["clips"] if "/" in record["name"]]
    startup, preview = [], []
    for record in motion["clips"]:
        (startup if ("/" not in record["name"] or record["name"] in source_ids) else preview).append(record)
    body = geometry(doc, binary)
    motion["clips"], core = repack(startup, motion["channels"], original)
    motion["bufferView"] = len(doc["bufferViews"])
    doc["bufferViews"].append({"buffer":0,"byteOffset":len(body),"byteLength":len(core)})
    body.extend(core)
    motion["banks"] = []
    for k in range(0, len(preview), BANK_CLIPS):
        records, bank = repack(preview[k:k+BANK_CLIPS], motion["channels"], original)
        sha = hashlib.sha256(bank).hexdigest()[:12]
        name = f"{variant}-{k//BANK_CLIPS:02}-{sha}.bin"
        (dest/name).write_bytes(bank)
        motion["banks"].append({"uri":name, "clips":records})
    raw = glb(doc, bytes(body))
    (dest/(variant+".glb")).write_bytes(raw)
    packed = io.BytesIO()
    with gzip.GzipFile(fileobj=packed, mode="wb", mtime=0, compresslevel=9) as f:
        f.write(raw)
    (dest/(variant+".glb.gz")).write_bytes(packed.getvalue())
    print(f"{variant}: {len(startup)} startup clips + {len(preview)} lazy, {len(core):,} motion bytes; "
          f"{len(raw):,} GLB bytes; {packed.tell():,} gzipped bytes")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out", type=Path, default=ROOT/"assets/play")
    args = cli.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out) as temp:
        stage = Path(temp)
        for variant, filename in (("legacy", "knight.glb"), ("v3", "knight-v3.glb")):
            build(variant, ROOT/"assets"/filename, stage)
        # Write immutable preview banks first so a refreshed GLB sees all its clips.
        for suffix in ("*.bin", "*.glb", "*.gz"):
            for file in stage.glob(suffix):
                file.replace(args.out/file.name)


if __name__ == "__main__":
    main()
