import { FileLoader } from './three.js';

// Pages serves .gz twins as ordinary files. Other hosts may apply
// Content-Encoding and pass browser-decoded bytes to FileLoader.
export async function loadCompressedAsset(url, decode, onProgress) {
  const loader = new FileLoader().setResponseType('arraybuffer');
  if (typeof DecompressionStream === 'function') {
    const compressed = new URL(url);
    compressed.pathname += '.gz';
    try {
      let bytes = await loader.loadAsync(compressed.href, onProgress);
      if (new DataView(bytes).getUint16(0) === 0x1f8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = await new Response(stream).arrayBuffer();
      }
      return await decode(bytes);
    } catch { /* The raw asset also supports hosts without working gzip delivery. */ }
  }
  return decode(await loader.loadAsync(url.href, onProgress));
}
