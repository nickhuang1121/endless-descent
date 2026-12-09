"""Build the shared V3 motion library and lightweight appearance.
Requires Pillow and Node.js with npm ci --prefix scripts/play-mesh.
The optional --import-packed migrates a packed exporter result into lossless offline sources.
"""
import argparse
import gzip
import hashlib
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

from web_textures import image_bytes, uri_bytes, web_image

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
            width = 3 if isinstance(channel, int) and channel < 0 else 4
            if offset < 0:
                pointers.append(~store(words(~offset, width)))
            else:
                pointers.append(store(words(offset, width*frame_count)))
        record["trackOffset"] = store(struct.pack(f"<{len(pointers)}i", *pointers))
        entries.append(record)
    return entries, bytes(binary)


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


def json_file(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)+"\n")


def compressed_twin(path, data):
    path.write_bytes(data)
    with path.with_name(path.name + ".gz").open("wb") as output:
        with gzip.GzipFile(filename="", fileobj=output, mode="wb", mtime=0, compresslevel=9) as packed:
            packed.write(data)


def rest_joints(doc, skin_index=0):
    """glTF rest-world matrices before a game character transform, in column-major order."""
    from functools import lru_cache
    nodes = doc["nodes"]
    parents = {child:i for i,node in enumerate(nodes) for child in node.get("children", [])}
    joints = doc["skins"][skin_index]["joints"]

    @lru_cache(None)
    def world(i):
        node = nodes[i]
        if "matrix" in node:
            local = node["matrix"]
        else:
            x,y,z,w = node.get("rotation", [0,0,0,1])
            sx,sy,sz = node.get("scale", [1,1,1])
            local = [
                (1-2*y*y-2*z*z)*sx, (2*x*y+2*z*w)*sx, (2*x*z-2*y*w)*sx, 0,
                (2*x*y-2*z*w)*sy, (1-2*x*x-2*z*z)*sy, (2*y*z+2*x*w)*sy, 0,
                (2*x*z+2*y*w)*sz, (2*y*z-2*x*w)*sz, (1-2*x*x-2*y*y)*sz, 0,
                *node.get("translation", [0,0,0]), 1]
        if i not in parents:
            return local
        parent = world(parents[i])
        return [sum(parent[4*k+r]*local[4*c+k] for k in range(4)) for c in range(4) for r in range(4)]

    result = []
    for i in joints:
        ancestor = parents.get(i)
        while ancestor is not None and ancestor not in joints:
            ancestor = parents.get(ancestor)
        result.append([nodes[i]["name"], nodes[ancestor]["name"] if ancestor is not None else None, world(i)])
    return result


def split_source(packed, skin, manifest):
    doc, binary = read_glb(packed)
    motion = doc["extras"].pop("knightMotion")
    index = motion.pop("bufferView")
    views = doc["bufferViews"]
    if index != len(views)-1:
        raise ValueError("Expected the packed motion view at the end of the source GLB")
    view = views.pop()
    start = view["byteOffset"]
    if any(v.get("byteOffset", 0)+v["byteLength"] > start for v in views) or start + view["byteLength"] != doc["buffers"][0]["byteLength"]:
        raise ValueError("Geometry and packed motion must use separate source buffers")
    source = view_bytes(view, binary)
    motion["channels"] = [doc["nodes"][i]["name"] if i >= 0 else i for i in motion["channels"]]
    motion["restSha256"] = doc["extras"]["v3Master"]["rest"]
    motion["restJoints"] = rest_joints(doc)
    motion.update(uri=manifest.with_suffix(".bin").name, byteLength=len(source), sha256=hashlib.sha256(source).hexdigest())
    manifest.parent.mkdir(parents=True, exist_ok=True)
    if manifest.exists():
        canonical = json.loads(manifest.read_bytes())
        if canonical != motion or manifest.with_suffix(".bin").read_bytes() != source:
            raise ValueError("Packed input differs from the existing shared canonical library")
    else:
        manifest.with_suffix(".bin").write_bytes(source)
        json_file(manifest, motion)
    skin.write_bytes(glb(doc, binary[:start]))


def can_simplify(doc):
    primitives = [primitive for mesh in doc["meshes"] for primitive in mesh["primitives"]]
    if len(primitives) != 1 or len(doc["skins"]) != 1:
        return False
    primitive = primitives[0]
    if (primitive.get("targets") or primitive.get("extensions") or
            primitive.get("mode", 4) != 4 or "indices" not in primitive):
        return False
    required = {"POSITION","NORMAL","TEXCOORD_0","JOINTS_0","WEIGHTS_0"}
    if set(primitive["attributes"]) != required:
        return False
    accessors = [doc["accessors"][i] for i in [*primitive["attributes"].values(), primitive["indices"]]]
    if len({a["bufferView"] for a in accessors if "bufferView" in a}) != len(accessors):
        return False
    return all(not (a.get("byteOffset") or a.get("sparse") or a.get("normalized") or
                    doc["bufferViews"][a["bufferView"]].get("byteStride")) for a in accessors)


def simplified_geometry(doc, buf, path, stage):
    result_path = stage/"mesh.json"
    subprocess.run(["node", str(ROOT/"scripts/play-mesh/simplify.cjs"), str(path), str(result_path)], check=True)
    mesh = json.loads(result_path.read_bytes())
    result_path.unlink()
    prim = doc["meshes"][0]["primitives"][0]
    kept = mesh["kept"]
    replacements = {}
    for accessor_id in prim["attributes"].values():
        a = doc["accessors"][accessor_id]
        view_id = a["bufferView"]
        view = doc["bufferViews"][view_id]
        if a.get("byteOffset") or view.get("byteStride") or view_id in replacements:
            raise ValueError("Expected a dedicated packed bufferView for each source attribute")
        stride = view["byteLength"] // a["count"]
        if stride*a["count"] != view["byteLength"]:
            raise ValueError("Uneven source vertex stream")
        data = view_bytes(view, buf)
        trimmed = b"".join(data[i*stride:(i+1)*stride] for i in kept)
        replacements[view_id] = trimmed
        a["count"] = len(kept)
        if "min" in a or "max" in a:
            if accessor_id != prim["attributes"]["POSITION"]:
                raise ValueError("Unexpected min/max on a non-position attribute")
            axes = list(zip(*struct.iter_unpack("<3f", trimmed)))
            a.update(min=[min(axis) for axis in axes], max=[max(axis) for axis in axes])
    ia = doc["accessors"][prim["indices"]]
    indices = mesh["indices"]
    code = {5123:"H", 5125:"I"}[ia["componentType"]]
    replacements[ia["bufferView"]] = struct.pack(f"<{len(indices)}{code}", *indices)
    ia["count"] = len(indices)
    if "min" in ia or "max" in ia:
        ia.update(min=[min(indices)], max=[max(indices)])
    print(f"Skin triangles {mesh['sourceTriangles']:,} → {mesh['triangles']:,}, retained {len(kept):,} vertices")
    return replacements


def skin_bytes(path, stage, canonical):
    doc, buf = read_glb(path)
    verify_skin(doc, canonical)
    if len(doc["buffers"]) != 1 or "uri" in doc["buffers"][0]:
        raise ValueError("Skinned geometry must use a single embedded GLB buffer")
    if "knightMotion" in doc["extras"] or doc.get("animations"):
        raise ValueError("Runtime skin sources must be appearance-only")
    if can_simplify(doc):
        replacements = simplified_geometry(doc, buf, path, stage)
    else:
        # A different material split, morph target, or interleaved mesh can share
        # the same validated animation rig. Retain its original vertex layout.
        replacements = {}
        print("Preserving the source mesh topology for this appearance layout")
    roles = {}
    for material in doc.get("materials", []):
        for role, ref in collect_texture_refs(material):
            texture = doc["textures"][ref["index"]]
            if "source" in texture:
                roles.setdefault(texture["source"], set()).add(role)
    # Inspect every image, including unreferenced entries. Embed URI-based inputs
    # so the new skin remains self-contained. Preserve the role with most detail.
    extra_images = []
    priority = ("baseColorTexture", "emissiveTexture", "normalTexture", "metallicRoughnessTexture", "occlusionTexture")
    for index, image in enumerate(doc.get("images", [])):
        uses = roles.get(index, set())
        role = next((role for role in priority if role in uses), None)
        source = image_bytes(image, doc["bufferViews"], lambda i: buf, lambda uri: uri_bytes(uri, path))
        encoded, image["mimeType"] = web_image(source, role)
        if "uri" in image:
            del image["uri"]
            image["bufferView"] = len(doc["bufferViews"])+len(extra_images)
            extra_images.append(encoded)
        else:
            replacements[image["bufferView"]] = encoded
    out = bytearray()
    for i, view in enumerate(doc["bufferViews"]):
        data = replacements[i] if i in replacements else view_bytes(view, buf)
        out.extend(b'\0' * (-len(out) % 4))
        view.update(byteOffset=len(out), byteLength=len(data))
        out.extend(data)
    for encoded in extra_images:
        out.extend(b'\0' * (-len(out) % 4))
        doc["bufferViews"].append({"buffer":0,"byteOffset":len(out),"byteLength":len(encoded)})
        out.extend(encoded)
    return glb(doc, out)


def verify_skin(doc, canonical):
    if canonical["restSha256"] != doc["extras"]["v3Master"]["rest"]:
        raise ValueError("Motion and appearance must use the same V3 rest skeleton")
    reference = {name:(parent,matrix) for name,parent,matrix in canonical["restJoints"]}
    if not doc.get("skins"):
        raise ValueError("Appearance has no V3 skin")
    for skin_index in range(len(doc["skins"])):
        actual = rest_joints(doc, skin_index)
        if len(actual) != len(reference) or {row[0] for row in actual} != set(reference):
            raise ValueError("Appearance does not contain the canonical V3 joint names")
        for name,parent,matrix in actual:
            ref_parent, ref_matrix = reference[name]
            if parent != ref_parent or max(abs(a-b) for a,b in zip(matrix,ref_matrix)) > 1e-6:
                raise ValueError(f"Appearance has a different V3 rest frame at {name}")


def build_motion(manifest, source_meta, dest):
    original = (manifest.parent/source_meta["uri"]).read_bytes()
    if len(original) != source_meta["byteLength"] or hashlib.sha256(original).hexdigest() != source_meta["sha256"]:
        raise ValueError("Offline motion data does not match its source manifest")
    channels = source_meta["channels"]
    motion = {key:source_meta[key] for key in ("version","channels","settings","restSha256","restJoints")}
    source_ids = set(re.findall(r"['\"]((?:IP|RM)/[^'\"]+)['\"]", (ROOT/"src/game/combat-moves.js").read_text()))
    if not source_ids or not source_ids.issubset({r["name"] for r in source_meta["clips"]}):
        raise ValueError("Missing gameplay clip in source bank")
    motion["catalog"] = [record["name"] for record in source_meta["clips"] if "/" in record["name"]]
    startup, preview = [], []
    for record in source_meta["clips"]:
        (startup if ("/" not in record["name"] or record["name"] in source_ids) else preview).append(record)
    motion["clips"], core = repack(startup, channels, original)
    core_name = f"v3-core-{hashlib.sha256(core).hexdigest()[:12]}.bin"
    compressed_twin(dest/core_name, core)
    motion["core"] = {"uri":core_name}
    motion["banks"] = []
    for k in range(0, len(preview), BANK_CLIPS):
        records, bank = repack(preview[k:k+BANK_CLIPS], channels, original)
        name = f"v3-{k//BANK_CLIPS:02}-{hashlib.sha256(bank).hexdigest()[:12]}.bin"
        (dest/name).write_bytes(bank)
        motion["banks"].append({"uri":name,"clips":records})
    json_file(dest/"motion.json", motion)
    print(f"{len(startup)} shared game clips, {len(preview)} preview clips, {len(core):,} core bytes")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out", type=Path, default=ROOT/"assets/play")
    cli.add_argument("--skin", type=Path, default=ROOT/"assets/knight-v3.glb")
    cli.add_argument("--source-motion", type=Path, default=ROOT/"assets/source/v3-motion.json")
    cli.add_argument("--import-packed", type=Path, help="Split an exporter GLB into --skin and --source-motion first")
    cli.add_argument("--skin-only", action="store_true", help="Build an appearance against the existing canonical library")
    cli.add_argument("--name", default="v3", help="Appearance filename stem")
    args = cli.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", args.name):
        cli.error("Invalid appearance filename")
    if args.import_packed:
        split_source(args.import_packed, args.skin, args.source_motion)
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out) as temp:
        stage = Path(temp)
        canonical = json.loads(args.source_motion.read_bytes())
        skin = skin_bytes(args.skin, stage, canonical)
        compressed_twin(stage/(args.name+".glb"), skin)
        if not args.skin_only:
            build_motion(args.source_motion, canonical, stage)
        for file in sorted(stage.iterdir(), key=lambda file: file.name == "motion.json"):
            file.replace(args.out/file.name)


if __name__ == "__main__":
    main()
