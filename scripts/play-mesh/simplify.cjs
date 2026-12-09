// Return only existing source vertex IDs. Python copies their attributes byte for byte.
const { MeshoptSimplifier } = require('meshoptimizer');
const fs = require('node:fs');

async function main() {
  const bytes = fs.readFileSync(process.argv[2]);
  const headerSize = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, 20 + headerSize));
  const primitive = doc.meshes[0].primitives[0];
  if (doc.meshes.length !== 1 || doc.meshes[0].primitives.length !== 1 ||
      doc.skins.length !== 1 || primitive.targets || primitive.extensions || primitive.mode && primitive.mode !== 4) {
    throw Error('Expected a single indexed V3 skinned triangle primitive');
  }

  function attribute(index) {
    const a = doc.accessors[index];
    const view = doc.bufferViews[a.bufferView];
    const ArrayType = {5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}[a.componentType];
    const width = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4}[a.type];
    if (!ArrayType || !width || view.byteStride || a.sparse || a.normalized)
      throw Error('Expected tightly packed source vertex attributes');
    const offset = bytes.byteOffset + 28 + headerSize + (view.byteOffset || 0) + (a.byteOffset || 0);
    return new ArrayType(bytes.buffer, offset, a.count * width);
  }

  const source = primitive.attributes;
  const indices = Uint32Array.from(attribute(primitive.indices));
  const positions = attribute(source.POSITION), normals = attribute(source.NORMAL);
  const uvs = attribute(source.TEXCOORD_0), joints = attribute(source.JOINTS_0);
  const weights = attribute(source.WEIGHTS_0);
  const jointNames = doc.skins[0].joints.map(index => doc.nodes[index].name);
  const n = positions.length / 3, stride = 9;
  const attributes = new Float32Array(n * stride), locked = new Uint8Array(n);
  const palettes = [];
  for (let v = 0; v < n; v++) {
    const influences = Array.from(weights.subarray(v*4, v*4+4), (weight, k) => [joints[v*4+k], weight])
      .filter(([, weight]) => weight > 0);
    const primary = influences.reduce((best, current) => current[1] > best[1] ? current : best);
    if (/Hand|Foot|Toe|Head/.test(jointNames[primary[0]])) locked[v] = 1;
    influences.sort((a,b) => a[0] - b[0]);
    palettes.push(influences.map(([joint]) => joint).join(','));
    attributes.set(normals.subarray(v*3,v*3+3), v*stride);
    attributes.set(uvs.subarray(v*2,v*2+2), v*stride+3);
    attributes.set(influences.map(([,weight]) => weight), v*stride+5);
  }
  // Joint-weight components can only be compared within an identical bone palette.
  // Lock transition triangles so a collapse cannot reinterpret an influence.
  for (let i = 0; i < indices.length; i += 3) {
    const [a,b,c] = indices.subarray(i,i+3);
    // Mixed-weight creases bend strongly even when neighboring vertices use
    // the same bones. Keep the original faces through steep weight gradients.
    let steep = false;
    for (let k=5; k<stride; k++) {
      const wa=attributes[a*stride+k], wb=attributes[b*stride+k], wc=attributes[c*stride+k];
      if (Math.max(wa,wb,wc)-Math.min(wa,wb,wc) > .12) steep = true;
    }
    if (steep || palettes[a] !== palettes[b] || palettes[b] !== palettes[c])
      locked[a] = locked[b] = locked[c] = 1;
  }
  // Preserve every disconnected UV island, including single-triangle armor trim.
  // Welding across shared position+UV corners mirrors how the original texture is drawn.
  const vertexByCorner = new Map(), parents = new Uint32Array(n);
  for (let v = 0; v < n; v++) {
    const key = [...positions.subarray(3*v,3*v+3), ...uvs.subarray(2*v,2*v+2)].join(',');
    if (!vertexByCorner.has(key)) vertexByCorner.set(key, v);
    parents[v] = vertexByCorner.get(key);
  }
  function root(vertex) {
    while (vertex !== parents[vertex]) {
      parents[vertex] = parents[parents[vertex]];
      vertex = parents[vertex];
    }
    return vertex;
  }
  for (let i=0; i<indices.length; i+=3) {
    const chart = root(indices[i]);
    parents[root(indices[i+1])] = chart;
    parents[root(indices[i+2])] = chart;
  }
  const charts = Uint32Array.from(parents, (_,i) => root(i));
  await MeshoptSimplifier.ready;
  let result, error;
  for (;;) {
    [result, error] = MeshoptSimplifier.simplifyWithAttributes(
      indices, positions, 3, attributes, stride, [.08,.08,.08,.5,.5,.7,.7,.7,.7], locked,
      Math.floor(indices.length * .8 / 3) * 3, .005, ['ErrorAbsolute','LockBorder']);
    const preserved = new Set(Array.from(result, i => charts[i]));
    let changed = false;
    for (let v=0; v<n; v++) {
      if (!preserved.has(charts[v]) && !locked[v]) {
        locked[v] = 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  const kept = [...new Set(result)].sort((a,b) => a-b);
  const remap = new Map(kept.map((original, compact) => [original,compact]));
  fs.writeFileSync(process.argv[3], JSON.stringify({
    kept, indices:Array.from(result, i => remap.get(i)), locked:locked.reduce((a,b) => a+b),
    sourceTriangles:indices.length / 3, triangles:result.length / 3, attributeError:error
  }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
