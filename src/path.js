// The dungeon is one figure-8 corridor. The player never has XYZ controls:
// the only gameplay coordinate is `u`, the distance travelled along this path.
//
// Layout (top view, -Z is up):
//
//        +-----------+
//        |  loop 1   |
//        |           |
//   +----+-----X-----+        X = crossing, passed twice
//   |  loop 2  |
//   |          |
//   +-S--------+              S = stairs (entry stair A, then exit stair C)
//
// One floor = [0, FLOOR_LEN]. It starts with a staircase coming down (v 0..STAIR_RUN)
// and ends at the top of the next staircase. Floors are physically stacked: the next
// floor is the same geometry shifted by FLOOR_SHIFT, so the exit stair of floor N *is*
// the entry stair of floor N+1. That is what makes the teleport invisible.

export const CFG = {
  S: 48,            // side of each loop (centre line)
  RC: 7,            // corner radius
  W: 5,             // corridor width
  HC: 5.4,          // corridor height
  STAIR_RUN: 12,    // horizontal length of a staircase
  STAIR_RISE: 7,    // height between two floors
  STEPS: 28,
  STAIR_W: 3,       // stair tunnel width
  STAIR_H: 3.2,     // stair tunnel clear height
  PILLAR_W: 0.9,    // pillar size along the corridor
  PILLAR_D: 0.55,   // how far pillars stick out of the wall
  SPRING: 2.6,      // height where arches start
  BAY: 5.5,         // target distance between pillars
  EYE: 1.65,
};

const { S, RC, W, STAIR_RUN, STAIR_RISE } = CFG;
const HALF_PI = Math.PI / 2;

// ---- plan (top view) pieces -------------------------------------------------
// Heading angle phi: direction = (cos phi, 0, -sin phi). Left turn = phi increases.
const pieces = [];
{
  const cur = { x: -26, z: 0, phi: 0 };
  let v = 0;
  const line = (len) => {
    pieces.push({ type: 'line', v0: v, v1: v + len, len, x: cur.x, z: cur.z, phi: cur.phi });
    cur.x += Math.cos(cur.phi) * len;
    cur.z += -Math.sin(cur.phi) * len;
    v += len;
  };
  const arc = (sign) => { // quarter turn; sign +1 = left, -1 = right
    const len = RC * HALF_PI;
    const cx = cur.x + sign * RC * -Math.sin(cur.phi);
    const cz = cur.z + sign * RC * -Math.cos(cur.phi);
    pieces.push({ type: 'arc', v0: v, v1: v + len, len, cx, cz, phi: cur.phi, sign });
    cur.phi += sign * HALF_PI;
    cur.x = cx - sign * RC * -Math.sin(cur.phi);
    cur.z = cz - sign * RC * -Math.cos(cur.phi);
    v += len;
  };

  const side = S - 2 * RC;       // 34
  const long = 2 * S - 2 * RC;   // 82, goes through the crossing
  line(26 + S - RC);             // 0: stairs, crossing #1, on to the first corner
  arc(+1);                       // 1
  line(side);                    // 2
  arc(+1);                       // 3
  line(side);                    // 4
  arc(+1);                       // 5
  line(long);                    // 6: crossing #2
  arc(-1);                       // 7
  line(side);                    // 8
  arc(-1);                       // 9
  line(side);                    // 10
  arc(-1);                       // 11
  line(3);                       // 12: short lead-in to the exit stair
}

export const PATH = {
  pieces,
  FLOOR_LEN: pieces[pieces.length - 1].v1,
  CROSS1: 26,                                   // v of crossing centre, first pass
  CROSS2: pieces[6].v0 + (S - RC),              // second pass
  FLOOR_SHIFT: { x: -STAIR_RUN, y: -STAIR_RISE, z: 0 },
};

// Part of the floor that is duplicated one level down, so the player already sees
// "the next floor" while walking down the exit stair.
const ENTRY_END = pieces[2].v0 + 14;
const ENTRY_STUB = 9;
export const ENTRY = { END: ENTRY_END, STUB: ENTRY_STUB };
export function isEntry(v) {
  return v <= ENTRY_END + 1e-6 || Math.abs(v - PATH.CROSS2) <= ENTRY_STUB + 1e-6;
}

let lastPiece = 0;
function findPiece(v) {
  let p = pieces[lastPiece];
  if (v >= p.v0 && v <= p.v1) return p;
  for (let i = 0; i < pieces.length; i++) {
    p = pieces[i];
    if (v <= p.v1) { lastPiece = i; return p; }
  }
  lastPiece = pieces.length - 1;
  return pieces[lastPiece];
}

/** Height of the walking line inside one floor. */
export function heightAt(v) {
  if (v >= STAIR_RUN) return 0;
  return STAIR_RISE * (1 - Math.max(v, 0) / STAIR_RUN);
}

/**
 * Frame of the path inside one floor (v in [0, FLOOR_LEN]).
 * out: x, y, z (point on the walking line), t* (forward), r* (right-hand side).
 */
export function frameAt(v, out) {
  const p = findPiece(v);
  const d = v - p.v0;
  let phi;
  if (p.type === 'line') {
    phi = p.phi;
    out.x = p.x + Math.cos(phi) * d;
    out.z = p.z - Math.sin(phi) * d;
  } else {
    phi = p.phi + p.sign * (d / RC);
    out.x = p.cx - p.sign * RC * -Math.sin(phi);
    out.z = p.cz - p.sign * RC * -Math.cos(phi);
  }
  out.y = heightAt(v);
  out.tx = Math.cos(phi); out.tz = -Math.sin(phi);
  out.rx = Math.sin(phi); out.rz = Math.cos(phi);
  return out;
}

const _f = {};
/**
 * World position for any travelled distance u >= 0. Past the end of the floor the
 * path simply continues into the next (stacked) floor.
 */
export function pathPoint(u, out) {
  let k = 0;
  while (u > PATH.FLOOR_LEN) { u -= PATH.FLOOR_LEN; k++; }
  frameAt(Math.max(u, 0), _f);
  out.x = _f.x + k * PATH.FLOOR_SHIFT.x;
  out.y = _f.y + k * PATH.FLOOR_SHIFT.y;
  out.z = _f.z + k * PATH.FLOOR_SHIFT.z;
  return out;
}
