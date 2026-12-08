// Builds the one and only map: corridor, pillars, arches, stairs, torches.
// Everything is generated in "path space": a point is given as
// (distance along the corridor, sideways offset, height) and placed with frameAt().
import { createCameraCollision } from './camera-collision.js';
import * as THREE from './three.js';
import { DUNGEON } from '../config.js';
import { PATH, ENTRY, frameAt, isEntry } from '../game/path.js';
import { createStoneMaterial, createFlameMaterial, createEmberMaterial } from './materials.js';

const { W, HC, STAIR_RUN, STAIR_RISE, STEPS, STAIR_W, STAIR_H, PILLAR_W, PILLAR_D, SPRING, BAY } = DUNGEON;
const HW = W / 2;

// ---- geometry accumulator ---------------------------------------------------
class Geo {
  constructor(withColor = false) {
    this.p = []; this.n = []; this.i = [];
    this.flag = [];                       // 1 = stair vertex (lit from two levels)
    this.c = withColor ? [] : null;
    this._o = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, r: 1, g: 1, b: 1 };
  }
  get count() { return this.p.length / 3; }

  /** Adds a (nu x nv)-cell grid. fn(s, t, o) fills position + normal for s,t in [0,1]. */
  grid(nu, nv, fn, flag = 0) {
    const base = this.count, o = this._o, row = nu + 1;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        fn(i / nu, j / nv, o);
        this.p.push(o.x, o.y, o.z);
        this.n.push(o.nx, o.ny, o.nz);
        this.flag.push(flag);
        if (this.c) this.c.push(o.r, o.g, o.b);
      }
    }
    // pick the winding that agrees with the supplied normal
    const p = this.p, a = base * 3, b = (base + 1) * 3, c = (base + row) * 3;
    const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
    const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
    const s = (e1y * e2z - e1z * e2y) * this.n[a] + (e1z * e2x - e1x * e2z) * this.n[a + 1]
      + (e1x * e2y - e1y * e2x) * this.n[a + 2];
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const v0 = base + j * row + i, v1 = v0 + 1, v2 = v0 + row, v3 = v2 + 1;
        if (s >= 0) this.i.push(v0, v1, v3, v0, v3, v2);
        else this.i.push(v0, v3, v1, v0, v2, v3);
      }
    }
  }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.lightVec) {                  // filled in by bake()
      g.setAttribute('lightVec', new THREE.BufferAttribute(this.lightVec, 3));
      g.setAttribute('phase', new THREE.BufferAttribute(this.phase, 1));
    }
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : this.i);
    return g;
  }
}

const mix = (a, b, t) => a + (b - a) * t;

/** Places a path-space point (along, lateral, height above the walking line). */
function put(o, f, a, l, y) {
  o.x = f.x + f.tx * a + f.rx * l;
  o.y = f.y + y;
  o.z = f.z + f.tz * a + f.rz * l;
}

export function buildDungeon(theme, shared, textures, pixelScale) {
  // every material exists twice: main part of the floor / entry chunk (duplicated below)
  const B = {
    stone: { m: new Geo(), e: new Geo() },
    floor: { m: new Geo(), e: new Geo() },
    iron: { m: new Geo(true), e: new Geo(true) },
  };
  const pick = (mat, v) => B[mat][isEntry(v) ? 'e' : 'm'];
  const torches = [];
  let seed = 1234567;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const fr = {};

  // ---- corridor shell -------------------------------------------------------
  function sweep(v0, v1, walls, floorCeil) {
    const len = v1 - v0, n = Math.max(1, Math.ceil(len / 0.7)), vm = (v0 + v1) / 2;
    if (floorCeil) {
      pick('floor', vm).grid(n, 6, (s, t, o) => {
        frameAt(v0 + s * len, fr); put(o, fr, 0, (t - 0.5) * W, 0);
        o.nx = 0; o.ny = 1; o.nz = 0;
      });
      pick('stone', vm).grid(n, 6, (s, t, o) => {
        frameAt(v0 + s * len, fr); put(o, fr, 0, (t - 0.5) * W, HC);
        o.nx = 0; o.ny = -1; o.nz = 0;
      });
    }
    if (walls) {
      for (const side of [-1, 1]) {
        pick('stone', vm).grid(n, 7, (s, t, o) => {
          frameAt(v0 + s * len, fr); put(o, fr, 0, side * HW, t * HC);
          o.nx = -side * fr.rx; o.ny = 0; o.nz = -side * fr.rz;
        });
      }
    }
  }

  // ---- torch (bracket geometry + light record) ------------------------------
  function obb(geo, c, ex, ey, ez, cb, ct) {
    const axes = [ex, ey, ez];
    for (let k = 0; k < 3; k++) {
      const en = axes[k], eu = axes[(k + 1) % 3], ev = axes[(k + 2) % 3];
      const nl = Math.hypot(en.x, en.y, en.z);
      for (const sgn of [-1, 1]) {
        geo.grid(1, 1, (s, t, o) => {
          const a = s * 2 - 1, b = t * 2 - 1;
          o.x = c.x + en.x * sgn + eu.x * a + ev.x * b;
          o.y = c.y + en.y * sgn + eu.y * a + ev.y * b;
          o.z = c.z + en.z * sgn + eu.z * a + ev.z * b;
          o.nx = sgn * en.x / nl; o.ny = sgn * en.y / nl; o.nz = sgn * en.z / nl;
          // colour runs along ey: fake "lit by its own flame"
          const h = ((k === 1 ? sgn : (k === 0 ? a : b)) + 1) / 2;
          o.r = mix(cb[0], ct[0], h); o.g = mix(cb[1], ct[1], h); o.b = mix(cb[2], ct[2], h);
        });
      }
    }
  }

  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  /** anchor: point on the wall/pillar face, (nx, nz): direction away from that face. */
  function addTorch(geo, ax, ay, az, nx, nz, entry) {
    const out = V3(nx, 0, nz), tan = V3(-nz, 0, nx), up = V3(0, 1, 0);
    const anchor = V3(ax, ay, az);
    const base = anchor.clone().addScaledVector(out, 0.34).addScaledVector(up, 0.5); // flame root

    const stickDir = base.clone().sub(anchor);
    const half = stickDir.clone().multiplyScalar(0.5);
    const sideAxis = tan.clone().multiplyScalar(0.028);
    const thirdAxis = V3().crossVectors(sideAxis, half).normalize().multiplyScalar(0.028);
    obb(geo, anchor.clone().add(half), thirdAxis, half, sideAxis, [0.012, 0.007, 0.004], [0.3, 0.12, 0.035]);
    obb(geo, base.clone().addScaledVector(up, -0.04),
      out.clone().multiplyScalar(0.085), up.clone().multiplyScalar(0.06), tan.clone().multiplyScalar(0.085),
      [0.12, 0.05, 0.015], [1.1, 0.5, 0.14]);
    obb(geo, anchor.clone().addScaledVector(out, 0.012),
      out.clone().multiplyScalar(0.014), up.clone().multiplyScalar(0.15), tan.clone().multiplyScalar(0.06),
      [0.01, 0.006, 0.004], [0.1, 0.045, 0.015]);

    torches.push({
      x: base.x, y: base.y, z: base.z,          // flame root
      lx: base.x, ly: base.y + 0.22, lz: base.z, // light position
      phase: rand() * Math.PI * 2, entry,
    });
  }

  // ---- pillar pair + pointed arch + torches ---------------------------------
  const ARCH_A = HW - PILLAR_D;          // half span
  const ARCH_C = 0.6;                    // > 0 makes the arch pointed
  const ARCH_R = ARCH_A + ARCH_C;
  const archY = (l) => {
    const a = Math.abs(l);
    return a >= ARCH_A ? SPRING : SPRING + Math.sqrt(Math.max(0, ARCH_R * ARCH_R - (a + ARCH_C) * (a + ARCH_C)));
  };

  function pillarPair(v) {
    const f = frameAt(v, {});
    const entry = isEntry(v);
    const st = B.stone[entry ? 'e' : 'm'];
    const hp = PILLAR_W / 2;

    // box open towards the wall: front face, two sides, optional top/bottom
    const block = (side, e, y0, y1, ny, top, bottom) => {
      const lf = side * (HW - PILLAR_D - e), lb = side * (HW + 0.12), a = hp + e;
      st.grid(1, ny, (s, t, o) => { put(o, f, (s - 0.5) * 2 * a, lf, mix(y0, y1, t)); o.nx = -side * f.rx; o.ny = 0; o.nz = -side * f.rz; });
      for (const sa of [-1, 1]) {
        st.grid(1, ny, (s, t, o) => { put(o, f, sa * a, mix(lf, lb, s), mix(y0, y1, t)); o.nx = sa * f.tx; o.ny = 0; o.nz = sa * f.tz; });
      }
      for (const [on, y, dir] of [[top, y1, 1], [bottom, y0, -1]]) {
        if (on) st.grid(1, 1, (s, t, o) => { put(o, f, (s - 0.5) * 2 * a, mix(lf, lb, t), y); o.nx = 0; o.ny = dir; o.nz = 0; });
      }
    };

    for (const side of [-1, 1]) {
      block(side, 0, 0, SPRING, 5, false, false);            // shaft
      block(side, 0.07, 0, 0.3, 1, true, false);             // plinth
      block(side, 0.07, SPRING - 0.26, SPRING, 1, false, true); // capital
      const lf = side * (HW - PILLAR_D);
      addTorch(B.iron[entry ? 'e' : 'm'], f.x + f.rx * lf, 1.5, f.z + f.rz * lf, -side * f.rx, -side * f.rz, entry);
    }

    // arch: a wall across the corridor with a pointed opening
    const K = 14, ls = [-HW];
    for (let k = 0; k <= K; k++) ls.push(-ARCH_A + (2 * ARCH_A * k) / K);
    ls.push(HW);
    for (const sa of [-1, 1]) {
      st.grid(ls.length - 1, 3, (s, t, o) => {
        const l = ls[Math.round(s * (ls.length - 1))];
        put(o, f, sa * hp, l, mix(archY(l), HC, t));
        o.nx = sa * f.tx; o.ny = 0; o.nz = sa * f.tz;
      });
    }
    // underside of the arch (each half is a circular arc, so the normal points at its centre)
    for (const half of [-1, 1]) {
      st.grid(K / 2, 1, (s, t, o) => {
        const l = half * ARCH_A * (1 - s), y = archY(l);
        put(o, f, (t - 0.5) * PILLAR_W, l, y);
        let nl = -half * ARCH_C - l, ny = SPRING - y;
        const inv = 1 / Math.hypot(nl, ny);
        nl *= inv; ny *= inv;
        o.nx = f.rx * nl; o.ny = ny; o.nz = f.rz * nl;
      });
    }
  }

  function pillarsBetween(a, b, skipLast = false) {
    const span = b - a - PILLAR_W, n = Math.max(1, Math.round(span / BAY));
    for (let k = 0; k <= (skipLast ? 0 : n); k++) pillarPair(a + PILLAR_W / 2 + (k * span) / n);
  }

  // ---- staircase + doorway (always part of the entry chunk) -----------------
  function buildStair() {
    const st = B.stone.e, fl = B.floor.e;
    const f0 = frameAt(0, {});                       // top of the stair, y = STAIR_RISE
    const n = Math.ceil(STAIR_RUN / 0.6), hs = STAIR_W / 2;
    const tread = STAIR_RUN / STEPS, rise = STAIR_RISE / STEPS;
    const slope = Math.hypot(STAIR_RUN, STAIR_RISE);

    for (const side of [-1, 1]) {
      st.grid(n, 5, (s, t, o) => {
        frameAt(s * STAIR_RUN, fr); put(o, fr, 0, side * hs, mix(-0.3, STAIR_H, t));
        o.nx = -side * fr.rx; o.ny = 0; o.nz = -side * fr.rz;
      }, 1);
    }
    // sloped ceiling: this is what hides the corridor while the player walks down
    st.grid(n, 4, (s, t, o) => {
      frameAt(s * STAIR_RUN, fr); put(o, fr, 0, (t - 0.5) * STAIR_W, STAIR_H);
      o.nx = -fr.tx * STAIR_RISE / slope; o.ny = -STAIR_RUN / slope; o.nz = -fr.tz * STAIR_RISE / slope;
    }, 1);

    for (let i = 0; i < STEPS; i++) {
      fl.grid(1, 4, (s, t, o) => {
        put(o, f0, (i + s) * tread, (t - 0.5) * STAIR_W, -(i + 1) * rise);
        o.nx = 0; o.ny = 1; o.nz = 0;
      }, 1);
      fl.grid(1, 4, (s, t, o) => {
        put(o, f0, i * tread, (t - 0.5) * STAIR_W, -(i + s) * rise);
        o.nx = f0.tx; o.ny = 0; o.nz = f0.tz;
      }, 1);
    }

    // end wall of the corridor above, with the doorway to this stair
    const panel = (l0, l1, y0, y1) => {
      st.grid(Math.max(1, Math.round(Math.abs(l1 - l0) / 0.6)), Math.max(1, Math.round((y1 - y0) / 0.7)), (s, t, o) => {
        put(o, f0, 0, mix(l0, l1, s), mix(y0, y1, t));
        o.nx = -f0.tx; o.ny = 0; o.nz = -f0.tz;
      });
    };
    panel(-HW, -hs, 0, HC);
    panel(hs, HW, 0, HC);
    panel(-hs, hs, STAIR_H, HC);
    for (const side of [-1, 1]) {
      const l = side * (hs + 0.5);
      addTorch(B.iron.e, f0.x + f0.rx * l, f0.y + 1.5, f0.z + f0.rz * l, -f0.tx, -f0.tz, true);
    }
  }

  // ---- assemble the floor ---------------------------------------------------
  const P = PATH.pieces;
  buildStair();
  for (let k = 0; k < P.length; k++) {
    const p = P[k];
    if (p.type === 'arc') {
      sweep(p.v0, p.v1, true, true);
      pillarPair((p.v0 + p.v1) / 2);
      continue;
    }
    const start = k === 0 ? STAIR_RUN : p.v0;
    // cut the straight where something changes: crossing edges, entry-chunk borders
    const cuts = [start, p.v1];
    for (const c of [PATH.CROSS1 - HW, PATH.CROSS1 + HW, PATH.CROSS2 - HW, PATH.CROSS2 + HW,
      ENTRY.END, PATH.CROSS2 - ENTRY.STUB, PATH.CROSS2 + ENTRY.STUB]) {
      if (c > start + 1e-6 && c < p.v1 - 1e-6) cuts.push(c);
    }
    cuts.sort((a, b) => a - b);
    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c], b = cuts[c + 1], mid = (a + b) / 2;
      const inCross1 = Math.abs(mid - PATH.CROSS1) < HW;
      const inCross2 = Math.abs(mid - PATH.CROSS2) < HW;
      // the crossing has no walls; its floor/ceiling is built on the first pass only
      if (!inCross2) sweep(a, b, !inCross1, true);
    }

    if (k === 0) {
      pillarsBetween(STAIR_RUN + 2, PATH.CROSS1 - HW);
      pillarsBetween(PATH.CROSS1 + HW, p.v1);
    } else if (k === 6) {
      pillarsBetween(p.v0, PATH.CROSS2 - HW);
      pillarsBetween(PATH.CROSS2 + HW, p.v1);
    } else if (k === P.length - 1) {
      pillarsBetween(p.v0, p.v1, true);   // keep the doorway wall clear
    } else {
      pillarsBetween(p.v0, p.v1);
    }
  }

  // ---- bake torch light into the stone --------------------------------------
  bake([B.stone.m, B.stone.e, B.floor.m, B.floor.e], torches);

  // ---- meshes ---------------------------------------------------------------
  const group = new THREE.Group();
  const T = PATH.FLOOR_SHIFT;
  const mats = {
    stone: createStoneMaterial(shared, theme, textures.wall, { spec: 0.1, shininess: 24 }),
    floor: createStoneMaterial(shared, theme, textures.floor, { spec: 0.4, shininess: 40 }),
    iron: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  for (const name of ['stone', 'floor', 'iron']) {
    group.add(new THREE.Mesh(B[name].m.toGeometry(), mats[name]));
    const entryGeo = B[name].e.toGeometry();
    group.add(new THREE.Mesh(entryGeo, mats[name]));
    const below = new THREE.Mesh(entryGeo, mats[name]);   // preview of the next floor
    below.position.set(T.x, T.y, T.z);
    group.add(below);
  }

  const cameraCollision = createCameraCollision(group.children);

  // flames: every torch, plus the entry-chunk torches again one floor down
  const flames = [];
  for (const t of torches) {
    flames.push([t.x, t.y, t.z, t.phase]);
    if (t.entry) flames.push([t.x + T.x, t.y + T.y, t.z + T.z, t.phase]);
  }
  const quad = new THREE.PlaneGeometry(2, 2);
  const fg = new THREE.InstancedBufferGeometry();
  fg.index = quad.index;
  fg.setAttribute('position', quad.getAttribute('position'));
  fg.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(flames.flatMap((f) => f.slice(0, 3))), 3));
  fg.setAttribute('iPhase', new THREE.InstancedBufferAttribute(new Float32Array(flames.map((f) => f[3])), 1));
  fg.instanceCount = flames.length;
  const flameMesh = new THREE.Mesh(fg, createFlameMaterial(shared, theme));
  flameMesh.frustumCulled = false;
  flameMesh.renderOrder = 2;
  group.add(flameMesh);

  const EMBERS = 3, ep = [], es = [];
  for (const f of flames) {
    for (let k = 0; k < EMBERS; k++) { ep.push(f[0], f[1], f[2]); es.push(rand()); }
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  eg.setAttribute('seed', new THREE.Float32BufferAttribute(es, 1));
  const emberMat = createEmberMaterial(shared, theme, pixelScale);
  const embers = new THREE.Points(eg, emberMat);
  embers.frustumCulled = false;
  embers.renderOrder = 3;
  group.add(embers);

  return {
    group,
    cameraCollision,
    torchCount: torches.length,
    setPixelScale: (v) => { emberMat.uniforms.uPx.value = v; },
  };
}

/**
 * For every stone vertex, sum the light arriving from nearby torches into one
 * vector (direction * strength) and store which flicker phase dominates.
 */
function bake(geos, torches) {
  const RANGE = 15, R2 = RANGE * RANGE, D0 = 1.05 * 1.05;   // D0: how tight the pool of light is
  const T = PATH.FLOOR_SHIFT, H = DUNGEON.STAIR_RISE;
  const slab = (y) => Math.floor((y + 0.75) / H);

  // The world is a stack of identical floors, so a vertex near the stairs is also lit
  // by the torches of the floor above/below. Include those copies.
  const cells = new Map();
  for (const t of torches) {
    for (const k of [-1, 0, 1]) {
      const L = { x: t.lx + k * T.x, y: t.ly + k * T.y, z: t.lz + k * T.z, phase: t.phase };
      L.slab = slab(L.y);
      const key = Math.floor(L.x / RANGE) + ',' + Math.floor(L.z / RANGE);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(L);
    }
  }

  for (const g of geos) {
    const n = g.count, lv = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const px = g.p[i * 3], py = g.p[i * 3 + 1], pz = g.p[i * 3 + 2];
      const nx = g.n[i * 3], ny = g.n[i * 3 + 1], nz = g.n[i * 3 + 2];
      const stair = g.flag[i] === 1, vs = slab(py);
      const cx = Math.floor(px / RANGE), cz = Math.floor(pz / RANGE);
      let sx = 0, sy = 0, sz = 0, sw = 0, sp = 0;
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          const list = cells.get(ix + ',' + iz);
          if (!list) continue;
          for (const L of list) {
            // floors are sealed from each other; only the stair connects two of them
            if (stair ? (L.slab !== 0 && L.slab !== 1) : L.slab !== vs) continue;
            const dx = L.x - px, dy = L.y - py, dz = L.z - pz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= R2) continue;
            const d = Math.sqrt(d2) + 1e-6;
            if ((nx * dx + ny * dy + nz * dz) <= 0) continue;    // behind the surface
            const win = 1 - d2 / R2;
            const w = (win * win) / (1 + d2 / D0);
            sx += (w * dx) / d; sy += (w * dy) / d; sz += (w * dz) / d;
            sw += w; sp += w * L.phase;
          }
        }
      }
      lv[i * 3] = sx; lv[i * 3 + 1] = sy; lv[i * 3 + 2] = sz;
      ph[i] = sw > 0 ? sp / sw : 0;
    }
    g.lightVec = lv; g.phase = ph;
  }
}
