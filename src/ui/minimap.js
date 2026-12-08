import { DUNGEON, MINIMAP } from '../config.js';
import { PATH, pathPoint, frameAt } from '../game/path.js';

export function createMinimap(mm) {
  const ctx = mm.getContext('2d');
  const position = {};
  const sample = {};
  const mapPts = [];
  for (let v = 0; v <= PATH.FLOOR_LEN; v += MINIMAP.sampleDistance) {
    frameAt(v, sample);
    mapPts.push([sample.x, sample.z]);
  }
  const scale = (mm.width * MINIMAP.scale) / (DUNGEON.S + MINIMAP.padding);
  const mx = (x) => mm.width / 2 + x * scale, mz = (z) => mm.height / 2 + z * scale;
  let lastMapU = -1;
  return function drawMinimap(u) {
    if (Math.abs(u - lastMapU) < MINIMAP.redrawDistance) return;
    lastMapU = u;
    ctx.clearRect(0, 0, mm.width, mm.height);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 215, 170, 0.5)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    mapPts.forEach(([x, z], i) => (i ? ctx.lineTo(mx(x), mz(z)) : ctx.moveTo(mx(x), mz(z))));
    ctx.stroke();
    // stairs
    ctx.strokeStyle = 'rgba(120, 190, 255, 0.9)';
    ctx.beginPath();
    ctx.moveTo(mx(mapPts[0][0] - DUNGEON.STAIR_RUN), mz(mapPts[0][1]));
    ctx.lineTo(mx(mapPts[0][0] + DUNGEON.STAIR_RUN), mz(mapPts[0][1]));
    ctx.stroke();
    pathPoint(u, position);
    ctx.fillStyle = '#ff8a2a';
    ctx.shadowColor = '#ff8a2a'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(mx(position.x), mz(position.z), 8, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  };
}
