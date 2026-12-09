"""Read native V3 skin transforms in glTF space, including the armature node."""

import hashlib
import json
import struct
from mathutils import Matrix, Quaternion, Vector


def model_chunks(path):
    data = path.read_bytes()
    magic, version, total, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError(f"Expected a glTF 2.0 binary model: {path}")
    doc = json.loads(data[20:20 + size])
    length, kind = struct.unpack_from("<I4s", data, 20 + size)
    if kind != b"BIN\0" or 28 + size + length != total:
        raise ValueError("Expected one embedded GLB buffer")
    return doc, data[28 + size:]


def mat4(values):
    return Matrix([values[i:i + 4] for i in range(0, 16, 4)]).transposed()


def columns(matrix):
    return [value for column in matrix.col for value in column]


class Skeleton:
    def __init__(self, doc):
        if len(doc["skins"]) != 1:
            raise ValueError("Expected a single shared character skin")
        self.nodes = doc["nodes"]
        self.joints = doc["skins"][0]["joints"]
        self.named = {self.nodes[i]["name"]: i for i in self.joints}
        if len(self.named) != len(self.joints):
            raise ValueError("Joint names must be unique")
        self.parents = {child: i for i, node in enumerate(self.nodes) for child in node.get("children", [])}
        self.worlds = {}

    def world(self, i):
        if i is None:
            return Matrix.Identity(4)
        if i not in self.worlds:
            node = self.nodes[i]
            if "matrix" in node:
                transform = mat4(node["matrix"])
            else:
                x, y, z, w = node.get("rotation", [0, 0, 0, 1])
                transform = Matrix.LocRotScale(Vector(node.get("translation", [0]*3)),
                                               Quaternion((w, x, y, z)), Vector(node.get("scale", [1]*3)))
            self.worlds[i] = self.world(self.parents.get(i)) @ transform
        return self.worlds[i]

    def signature(self):
        records = []
        for name, i in sorted(self.named.items()):
            parent = self.parents.get(i)
            records.append([name, self.nodes[parent].get("name") if parent is not None else None,
                            columns(self.world(i)), columns(self.world(parent))])
        return hashlib.sha256(json.dumps(records, allow_nan=False).encode()).hexdigest()
