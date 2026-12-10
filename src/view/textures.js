// Procedural stone textures (no image assets). Each generator returns
//   map    : sRGB albedo
//   normal : tangent-space normal in rgb, height in alpha
// Both tile seamlessly and cover TILE_METERS x TILE_METERS of world space.
import * as THREE from './three.js';

export const TILE_METERS = 4;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable fractal value noise over the unit square. */
function makeFbm(seed) {
  const G = 256;
  const rng = mulberry32(seed);
  const tbl = new Float32Array(G * G);
  for (let i = 0; i < tbl.length; i++) tbl[i] = rng();

  function vnoise(x, y, period, o) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const xa = ((x0 % period) + o * 17) & 255, xb = (((x0 + 1) % period) + o * 17) & 255;
    const ya = ((y0 % period) + o * 31) & 255, yb = (((y0 + 1) % period) + o * 31) & 255;
    const a = tbl[ya * G + xa], b = tbl[ya * G + xb], c = tbl[yb * G + xa], d = tbl[yb * G + xb];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  return (u, v, freq, octaves) => {
    let amp = 0.5, sum = 0, norm = 0, f = freq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * vnoise(u * f, v * f, f, o);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function makeTextures(N, height, color, bumpMeters, anisotropy) {
  // normal from height (wrapping, so it stays tileable)
  const nrm = new Uint8Array(N * N * 4);
  const k = (bumpMeters * N) / (2 * TILE_METERS);
  for (let y = 0; y < N; y++) {
    const yu = ((y + 1) % N) * N, yd = ((y + N - 1) % N) * N, yy = y * N;
    for (let x = 0; x < N; x++) {
      const xr = (x + 1) % N, xl = (x + N - 1) % N;
      const dx = (height[yy + xr] - height[yy + xl]) * k;
      const dy = (height[yu + x] - height[yd + x]) * k;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (yy + x) * 4;
      nrm[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      nrm[i + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i + 3] = Math.min(1, Math.max(0, height[yy + x])) * 255;
    }
  }

  const setup = (tex, srgb) => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = anisotropy;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: setup(new THREE.DataTexture(color, N, N, THREE.RGBAFormat), true),
    normal: setup(new THREE.DataTexture(nrm, N, N, THREE.RGBAFormat), false),
  };
}

/**
 * Coursed stone blocks. Used for walls (regular running bond) and, with other
 * parameters, for the floor slabs.
 */
function stoneBlocks(N, anisotropy, o) {
  const fbm = makeFbm(o.seed);
  const rng = mulberry32(o.seed * 7 + 3);
  const { rows, cols } = o;

  const rowOffset = new Float32Array(rows);
  for (let r = 0; r < rows; r++) rowOffset[r] = o.bond(r, rng);
  const blockH = new Float32Array(rows * cols);
  const blockT = new Float32Array(rows * cols);
  const blockW = new Float32Array(rows * cols); // warm/cool shift
  for (let i = 0; i < rows * cols; i++) { blockH[i] = rng(); blockT[i] = rng(); blockW[i] = rng(); }

  const bw = TILE_METERS / cols, bh = TILE_METERS / rows;
  const height = new Float32Array(N * N);
  const color = new Uint8Array(N * N * 4);

  for (let py = 0; py < N; py++) {
    const v = py / N;
    const rowf = v * rows;
    const row = Math.floor(rowf);
    const fy = rowf - row;
    for (let px = 0; px < N; px++) {
      const u = px / N;
      const cf = u * cols + rowOffset[row];
      const colRaw = Math.floor(cf);
      const fx = cf - colRaw;
      const id = row * cols + (((colRaw % cols) + cols) % cols);

      const big = fbm(u, v, 4, 4);                                   // broad unevenness
      const fine = fbm(u + 0.31, v + 0.17, 32, 4);                   // stone grain
      const wob = (fbm(u + 0.7, v + 0.4, 16, 2) - 0.5) * o.wobble;   // chipped edges

      const d = Math.min(Math.min(fx, 1 - fx) * bw, Math.min(fy, 1 - fy) * bh) + wob;
      const m = smooth(o.mortar, o.mortar + o.bevel, d);             // 0 = joint, 1 = stone face
      const pit = smooth(0.66, 0.8, fbm(u + 0.37, v + 0.11, 48, 2)) * m;

      const h = m * (0.6 + 0.2 * blockH[id] + 0.22 * (big - 0.5) + 0.3 * (fine - 0.5))
        + (1 - m) * 0.12 * fine - pit * 0.12;
      height[py * N + px] = h;

      const stain = smooth(0.35, 0.85, fbm(u + 0.5, v + 0.2, 3, 3));
      const tint = (0.82 + 0.36 * blockT[id]) * (0.8 + 0.4 * big) * (0.8 + 0.4 * fine)
        * (1 - 0.25 * pit) * (1 - o.stain * stain) * (0.6 + 0.4 * m);
      const warm = (blockW[id] - 0.5) * 0.12;
      const i = (py * N + px) * 4;
      for (let c = 0; c < 3; c++) {
        const stone = o.base[c] * tint * (1 + (c === 0 ? warm : c === 2 ? -warm : 0));
        const joint = o.joint[c] * (0.7 + 0.6 * fine);
        color[i + c] = Math.min(255, Math.max(0, (joint + (stone - joint) * m) * 255));
      }
      color[i + 3] = 255;
    }
  }
  return makeTextures(N, height, color, o.bump, anisotropy);
}

/** One shared 512 albedo. Cracks, soot and cavity shading are baked into the color. */
export function createWornBoneMap() {
  const N = 512;
  const fbm = makeFbm(19);
  const color = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const porous = fbm(u, v, 5, 4);
      const grain = fbm(u, v, 16, 3);
      const stain = fbm(u + 9.2, v + 3.4, 3, 4);
      const ridge = fbm(u, v, 8, 2);
      const crack = smooth(0.58, 0.64, ridge) * (1 - smooth(0.72, 0.78, ridge));
      const ao = 0.62 + 0.38 * fbm(u + 2.7, v + 1.3, 2, 3);
      const yellow = 0.55 + 0.45 * porous;
      let r = 0.34 + 0.16 * yellow;
      let g = 0.26 + 0.11 * yellow;
      let b = 0.14 + 0.06 * yellow;
      const mud = smooth(0.42, 0.78, stain);
      r = r * (1 - 0.55 * mud) + 0.09 * mud;
      g = g * (1 - 0.42 * mud) + 0.07 * mud;
      b = b * (1 - 0.5 * mud) + 0.04 * mud;
      const soot = smooth(0.62, 0.9, fbm(u + 4.1, v, 6, 3));
      const crackDark = 1 - 0.78 * crack;
      const speck = (0.92 + 0.08 * grain) * ao * (1 - 0.5 * soot);
      const i = (y * N + x) * 4;
      color[i] = Math.min(255, Math.max(0, r * crackDark * speck * 255));
      color[i + 1] = Math.min(255, Math.max(0, g * crackDark * speck * (1 - 0.04 * soot) * 255));
      color[i + 2] = Math.min(255, Math.max(0, b * (1 - 0.7 * crack) * speck * 255));
      color[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(color, N, N, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 2;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

export function createStoneTextures(requestedSize) {
  const size = Math.min(requestedSize, 1024);
  const aniso = 1;
  const wall = stoneBlocks(size, aniso, {
    seed: 11, rows: 8, cols: 4,                 // 1.0 m x 0.5 m blocks
    bond: (r, rng) => (r % 2) * 0.5 + (rng() - 0.5) * 0.16,
    mortar: 0.004, bevel: 0.016, wobble: 0.012, bump: 0.035, stain: 0.3,
    base: [0.43, 0.4, 0.37], joint: [0.1, 0.09, 0.08],
  });
  const floor = stoneBlocks(size, aniso, {
    seed: 29, rows: 5, cols: 5,                 // 0.8 m slabs, random bond
    bond: (r, rng) => rng(),
    mortar: 0.006, bevel: 0.022, wobble: 0.02, bump: 0.03, stain: 0.4,
    base: [0.36, 0.34, 0.32], joint: [0.07, 0.065, 0.06],
  });
  return { wall, floor };
}
