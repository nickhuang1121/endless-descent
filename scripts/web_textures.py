"""Encode and check texture dimensions for the Pages release."""
import base64
import gzip
import io
import json
import struct
from pathlib import Path
from urllib.parse import unquote, unquote_to_bytes, urlsplit

from PIL import Image

MAX_TEXTURE_EDGE = 1024
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".gif", ".tga", ".tif", ".tiff", ".ktx2", ".hdr", ".exr"}


def web_image(data, role):
    """Fit the longest edge inside its role budget with no enlargement or stretching."""
    if role == "normalTexture":
        limit, quality = 512, 93
    elif role in ("metallicRoughnessTexture", "occlusionTexture"):
        limit, quality = 384, 82
    else:
        limit, quality = MAX_TEXTURE_EDGE, 82
    with Image.open(io.BytesIO(data)) as image:
        image.load()
        if max(image.size) > limit:
            image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        if "A" in image.getbands() or "transparency" in image.info:
            image.convert("RGBA").save(output, format="PNG", optimize=True)
            return output.getvalue(), "image/png"
        image.convert("RGB").save(output, format="JPEG", quality=quality, optimize=True, subsampling=0)
        return output.getvalue(), "image/jpeg"


def uri_bytes(uri, model, included=None):
    parts = urlsplit(uri)
    if parts.scheme == "data":
        metadata, comma, encoded = uri.partition(",")
        if not comma:
            raise ValueError(f"{model}: invalid data URI")
        data = unquote_to_bytes(encoded)
        return base64.b64decode(data, validate=True) if metadata.endswith(";base64") else data
    if parts.scheme or parts.netloc or not parts.path or parts.path.startswith("/"):
        raise ValueError(f"{model}: expected an embedded image or a relative site asset: {uri}")
    path = (model.parent / unquote(parts.path)).resolve()
    if included is not None and path not in included:
        raise ValueError(f"{model}: referenced file is missing from the Pages release: {uri}")
    return path.read_bytes()


def image_bytes(image, views, read_buffer, read_uri):
    if "uri" in image:
        return read_uri(image["uri"])
    view = views[image["bufferView"]]
    payload = read_buffer(view["buffer"])
    start, size = view.get("byteOffset", 0), view["byteLength"]
    if start < 0 or size < 1 or start+size > len(payload):
        raise ValueError("Invalid embedded image buffer range")
    return payload[start:start+size]


def inspect_image(data, label):
    try:
        if data.startswith(b"\xabKTX 20\xbb\r\n\x1a\n"):
            width, height = struct.unpack_from("<II", data, 20)
        else:
            with Image.open(io.BytesIO(data)) as image:
                width, height = image.size
        if min(width,height) < 1 or max(width,height) > MAX_TEXTURE_EDGE:
            raise ValueError(f"{label}: {width}×{height} exceeds the allowed 1–{MAX_TEXTURE_EDGE} pixels per edge")
    except (OSError, struct.error) as error:
        raise ValueError(f"{label}: cannot read texture dimensions") from error
    return width, height


def model_textures(model, included):
    data = model.read_bytes()
    binary = None
    if model.suffix.lower() == ".glb":
        if len(data) < 20 or struct.unpack_from("<4sII", data) != (b"glTF", 2, len(data)):
            raise ValueError(f"{model}: invalid GLB header")
        size, kind = struct.unpack_from("<I4s", data, 12)
        if kind != b"JSON" or 20+size > len(data):
            raise ValueError(f"{model}: invalid GLB JSON chunk")
        document = json.loads(data[20:20+size])
        offset = 20+size
        while offset < len(data):
            if offset+8 > len(data):
                raise ValueError(f"{model}: truncated GLB chunk")
            length, kind = struct.unpack_from("<I4s", data, offset)
            offset += 8
            if offset+length > len(data):
                raise ValueError(f"{model}: invalid GLB chunk size")
            if kind == b"BIN\0":
                binary = data[offset:offset+length]
            offset += length
    else:
        document = json.loads(data)

    def read_uri(uri):
        return uri_bytes(uri, model, included)

    def read_buffer(index):
        buffer = document["buffers"][index]
        if "uri" in buffer:
            return read_uri(buffer["uri"])
        if index == 0 and binary is not None:
            return binary
        raise ValueError(f"{model}: missing glTF buffer {index}")

    results = []
    for index, image in enumerate(document.get("images", [])):
        label = f"{model.name} images[{index}] {image.get('name', '')}".strip()
        payload = image_bytes(image, document.get("bufferViews", []), read_buffer, read_uri)
        results.append((label, *inspect_image(payload, label)))
    return results


def validate_web_assets(root, relative_paths):
    """Check exactly the allowlisted release, including compressed delivery twins."""
    paths = {(root / path).resolve() for path in relative_paths}
    results = []
    for path in sorted(paths):
        suffix = path.suffix.lower()
        if suffix == ".gz":
            raw = path.with_suffix("")
            if raw not in paths or gzip.decompress(path.read_bytes()) != raw.read_bytes():
                raise ValueError(f"{path.name}: gzip delivery differs from its raw release asset")
        elif suffix in {".glb", ".gltf"}:
            results.extend(model_textures(path, paths))
        elif suffix in IMAGE_EXTENSIONS:
            results.append((path.name, *inspect_image(path.read_bytes(), path.name)))
    return results
