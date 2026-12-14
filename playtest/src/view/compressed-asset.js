const parts = [["../../assets/descent-c57caf8da24bf62c.bin", 491520], ["../../assets/descent-8d47cd1f2e31f278.bin", 491520], ["../../assets/descent-b56fcc542879710d.bin", 491520], ["../../assets/descent-f3fb4dfefebc614a.bin", 491520], ["../../assets/descent-e269218a913084b7.bin", 491520], ["../../assets/descent-5711deb3b0bda3bc.bin", 472584]];
// Shipped instead of the preview loader. export-release.py prepends the list of
// chunk URLs. All models and clips share one load, including on a slow network.
let pending;

async function unpack() {
  const chunks = await Promise.all(parts.map(async ([path, size]) => {
    const response = await fetch(new URL(path, import.meta.url));
    if (!response.ok) throw new Error('Game data returned HTTP ' + response.status);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== size) throw new Error('Incomplete game data');
    return bytes;
  }));
  const packed = await new Blob(chunks).arrayBuffer();
  const header = new DataView(packed);
  if (header.getUint32(0) !== 0x45445331) throw new Error('Unknown game data');
  let offset = 20;
  function take(index) {
    const start = offset;
    offset += header.getUint32(4 * index, true);
    if (offset > packed.byteLength) throw new Error('Invalid game data');
    return packed.slice(start, offset);
  }
  return {
    metadata: JSON.parse(new TextDecoder().decode(take(1))),
    skins: { 'v3.glb': take(2), 'remnant.glb': take(3) },
    motion: take(4),
  };
}

function load() {
  pending ??= unpack().catch(error => { pending = undefined; throw error; });
  return pending;
}

export async function loadCompressedAsset(url, decode) {
  const { skins } = await load();
  const key = url.pathname.split('/').pop();
  if (!Object.hasOwn(skins, key)) throw new Error('Unknown appearance');
  const bytes = skins[key];
  delete skins[key]; // The loaded scene owns it from here.
  return decode(bytes);
}

export async function readMotion(createKnightMotion) {
  const { metadata, motion } = await load();
  return createKnightMotion(metadata, motion);
}
