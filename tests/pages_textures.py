"""Texture build and the formal Pages export boundary, using small in-memory fixtures."""
import base64
from contextlib import redirect_stderr
import gzip
import importlib.util
from io import BytesIO, StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from web_textures import validate_web_assets, web_image


def load_script(stem):
    spec = importlib.util.spec_from_file_location(stem, SCRIPTS / (stem + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


build = load_script("build-play-assets")
exporter = load_script("export-pages")


def png(size):
    stream = BytesIO()
    Image.new("RGB", size, color="orange").save(stream, format="PNG")
    return stream.getvalue()


def site(root, images):
    doc = {"asset":{"version":"2.0"}, "images":[], "bufferViews":[]}
    data = bytearray()
    for payload in images:
        data.extend(b"\0" * (-len(data) % 4))
        doc["images"].append({"mimeType":"image/png", "bufferView":len(doc["bufferViews"])})
        doc["bufferViews"].append({"buffer":0, "byteOffset":len(data), "byteLength":len(payload)})
        data.extend(payload)
    play = root / "assets/play"
    play.mkdir(parents=True)
    (root / "vendor").mkdir()
    for path in ["index.html", "style.css", "vendor/LICENSE-three.txt"]:
        (root / path).write_bytes(b"")
    raw = build.glb(doc, data)
    for name in ("v3.glb", "remnant.glb"):
        (play / name).write_bytes(raw)
        (play / (name + ".gz")).write_bytes(gzip.compress(raw))
    (play / "motion.json").write_text('{"core":{"uri":"core.bin"},"banks":[]}')
    (play / "core.bin").write_bytes(b"game")
    (play / "core.bin.gz").write_bytes(gzip.compress(b"game"))
    # These cases exercise texture validation after the exporter's file check.
    with patch.object(exporter, "ROOT", root):
        for path in exporter.runtime_files():
            if path.suffix == ".mp3":
                (root / path.parent).mkdir(exist_ok=True)
                (root / path).touch()
    return play


class WebTextures(unittest.TestCase):
    def test_landscape_portrait_and_no_enlargement(self):
        for role, before, expected in [
            ("baseColorTexture", (2048,384), (1024,192)),
            ("baseColorTexture", (384,2048), (192,1024)),
            ("normalTexture", (384,1536), (128,512)),
            ("occlusionTexture", (1600,800), (384,192)),
            (None, (97,399), (97,399)),
            ("normalTexture", (89,254), (89,254)),
            ("metallicRoughnessTexture", (255,93), (255,93)),
            ("baseColorTexture", (1024,317), (1024,317)),
        ]:
            with self.subTest(role=role, original=before):
                raw, _ = web_image(png(before), role)
                self.assertEqual(Image.open(BytesIO(raw)).size, expected)

    def test_build_packs_every_image_in_mixed_source_layout(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            embedded = png((998,1800))
            data = base64.b64encode(png((2000,1000))).decode()
            (root / "tiny.png").write_bytes(png((41,63)))
            doc = {
                "asset":{"version":"2.0"}, "nodes":[{"name":"Hips"}], "skins":[{"joints":[0]}],
                "extras":{"v3Master":{"rest":"fixture"}}, "meshes":[],
                "bufferViews":[{"buffer":0,"byteLength":len(embedded)}],
                "images":[{"uri":"data:image/png;base64,"+data}, {"uri":"tiny.png"},
                          {"bufferView":0,"mimeType":"image/png"}],
            }
            path = root / "skin.glb"
            path.write_bytes(build.glb(doc, embedded))
            canonical = {"restSha256":"fixture","restJoints":build.rest_joints(doc)}
            output = root / "play.glb"
            output.write_bytes(build.skin_bytes(path, root, canonical))
            self.assertEqual([row[1:] for row in validate_web_assets(root, ["play.glb"])],
                             [(1024,512),(41,63),(568,1024)])

    def reject_export(self, root, message):
        out = root / "release"
        errors = StringIO()
        with patch.object(exporter, "ROOT", root), patch.object(sys, "argv", ["export-pages",str(out)]):
            with redirect_stderr(errors), self.assertRaises(SystemExit):
                exporter.main()
        self.assertIn(message, errors.getvalue())
        self.assertFalse(out.exists())

    def test_formal_export_checks_every_image_and_both_edges(self):
        # The second image is unreferenced by any material but still shipped.
        for size in [(1025,29),(23,1025)]:
            with self.subTest(size=size), TemporaryDirectory() as temp:
                root = Path(temp)
                site(root, [png((91,58)),png(size)])
                self.reject_export(root, f"{size[0]}×{size[1]}")

    def test_gzip_must_deliver_exactly_the_published_raw_asset(self):
        for name in ["v3.glb.gz","remnant.glb.gz","core.bin.gz"]:
            with self.subTest(name=name), TemporaryDirectory() as temp:
                root = Path(temp)
                play = site(root, [png((1024,128))])
                (play / name).write_bytes(gzip.compress(b"stale release"))
                self.reject_export(root, name+": gzip delivery differs")

    def test_external_and_data_uri_images_obey_the_same_limit(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "stone.png").write_bytes(png((1024,17)))
            data = base64.b64encode(png((17,1025))).decode()
            doc = {"asset":{"version":"2.0"}, "images":[{"uri":"stone.png"},{"uri":"data:image/png;base64,"+data}]}
            (root / "wall.glb").write_bytes(build.glb(doc,b""))
            with self.assertRaisesRegex(ValueError, "17×1025"):
                validate_web_assets(root, ["wall.glb","stone.png"])
            with self.assertRaisesRegex(ValueError, "missing from the Pages"):
                validate_web_assets(root, ["wall.glb"])
            self.assertEqual(validate_web_assets(root, ["stone.png"]), [("stone.png",1024,17)])


if __name__ == "__main__":
    unittest.main()
