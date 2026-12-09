#!/usr/bin/env python3
"""Embed native V3 gameplay and preview samples in the character GLB."""

import argparse
import json
import os
import struct
import tempfile
from pathlib import Path


def read_model(path):
    data = path.read_bytes()
    magic, version, total, json_size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Expected a glTF 2.0 model")
    document = json.loads(data[20:20 + json_size])
    position = 20 + json_size
    size, kind = struct.unpack_from("<I4s", data, position)
    if kind != b"BIN\0" or position + 8 + size != len(data) or len(document["buffers"]) != 1:
        raise ValueError("Expected one embedded binary buffer")
    binary = data[position + 8:]
    existing = document.get("extras", {}).get("knightMotion")
    if existing is not None:
        index = existing["bufferView"]
        view = document["bufferViews"][index]
        if (existing["version"] != 1 or index != len(document["bufferViews"]) - 1
                or view["buffer"] != 0 or view["byteOffset"] + view["byteLength"] != len(binary)):
            raise ValueError("Cannot replace the knight motion buffer in this model")
        document["bufferViews"].pop()
        binary = binary[:view["byteOffset"]]
    return document, binary


def chunk(kind, data, padding):
    data += padding * (-len(data) % 4)
    return struct.pack("<I4s", len(data), kind) + data


def binding_ids(names, document):
    if len(document.get("skins", [])) != 1 or not document.get("extras", {}).get("v3Master", {}).get("rest"):
        raise ValueError("Expected one native V3 character skin")
    joints = document["skins"][0]["joints"]
    nodes = {document["nodes"][i]["name"]: i for i in joints}
    positions = {"Hips.position": -1, "V3SupportGrip.position": -2}
    result = []
    for name in names:
        if name in positions:
            result.append(positions[name])
        else:
            bone, property_name = name.rsplit(".", 1)
            if property_name != "quaternion" or bone not in nodes:
                raise ValueError(f"Unknown knight binding {name}")
            result.append(nodes[bone])
    expected = {*joints, *positions.values()}
    if len(result) != len(expected) or set(result) != expected:
        raise ValueError("Motion channels must cover all native V3 joints, hips and support grip")
    return result


class PoseBank:
    """Share time arrays, constant bone poses and identical tracks across actions."""

    def __init__(self, channels, names):
        self.channels = channels
        self.names = names
        self.data = bytearray()
        self.offsets = {}

    def store(self, data):
        if data not in self.offsets:
            self.offsets[data] = len(self.data) // 4
            self.data.extend(data)
        return self.offsets[data]

    def clip(self, source):
        tracks = source["tracks"]
        name = source["name"]
        if [t["name"] for t in tracks] != self.names:
            raise ValueError(f"Inconsistent bindings in {name}")
        times = tracks[0]["times"]
        frames = len(times)
        offsets = []
        for track, channel in zip(tracks, self.channels):
            width = 4 if channel >= 0 else 3
            values = track["values"]
            if track["times"] != times or len(values) != width * frames:
                raise ValueError(f"Inconsistent keys for {name} {track['name']}")
            encoded = struct.pack(f"<{len(values)}f", *values)
            first = encoded[:width * 4]
            if first * frames == encoded:
                offsets.append(~self.store(first))
            else:
                offsets.append(self.store(encoded))
        record = {
            "name": name, "duration": source["duration"], "frames": frames,
            "timeOffset": self.store(struct.pack(f"<{frames}f", *times)),
            "trackOffset": self.store(struct.pack(f"<{len(offsets)}i", *offsets)),
        }
        if "gaitSpeed" in source:
            record["gaitSpeed"] = source["gaitSpeed"]
        return record


def pack(model, input_dir):
    document, geometry = read_model(model)
    game = json.loads((input_dir / "gameplay.json").read_bytes())
    library = input_dir / "library"
    manifest = json.loads((library / "manifest.json").read_bytes())
    names = [t["name"] for t in game["clips"][0]["tracks"]]
    channels = binding_ids(names, document)
    bank = PoseBank(channels, names)
    clips = [bank.clip(source) for source in game["clips"]]
    for entry in manifest["clips"]:
        source = json.loads((library / entry["file"]).read_bytes())
        if source["name"] != entry["id"]:
            raise ValueError(f"Clip does not match manifest entry {entry['id']}")
        clips.append(bank.clip(source))
    if len({c["name"] for c in clips}) != len(clips):
        raise ValueError("Duplicate knight animation name")
    index = len(document["bufferViews"])
    document["bufferViews"].append({
        "buffer": 0, "byteOffset": len(geometry), "byteLength": len(bank.data),
    })
    document.setdefault("extras", {})["knightMotion"] = {
        "version": 1, "bufferView": index, "channels": channels,
        "settings": game["settings"], "clips": clips,
    }
    binary = geometry + bank.data
    document["buffers"][0]["byteLength"] = len(binary)
    meta = chunk(b"JSON", json.dumps(document, separators=(",", ":")).encode(), b" ")
    body = chunk(b"BIN\0", binary, b"\0")
    header = struct.pack("<4sII", b"glTF", 2, 12 + len(meta) + len(body))
    with tempfile.NamedTemporaryFile(dir=model.parent, delete=False) as output:
        temp = Path(output.name)
        try:
            output.writelines((header, meta, body))
            output.flush()
            temp.chmod(model.stat().st_mode & 0o777)
            os.replace(temp, model)
        finally:
            temp.unlink(missing_ok=True)
    print(f"{len(clips)} clips, {len(bank.data):,} pose bytes, {model.stat().st_size:,} GLB bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path, help="Runtime knight GLB, updated in place")
    parser.add_argument("input_dir", type=Path, help="Local directory with gameplay.json and library/")
    args = parser.parse_args()
    pack(args.model, args.input_dir)
