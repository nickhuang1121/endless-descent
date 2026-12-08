import * as THREE from './three.js';
import { CFG, PATH, pathPoint, frameAt } from './path.js';
import { createStoneTextures } from './textures.js';
import { THEME_ORANGE, createShared } from './materials.js';
import { buildDungeon } from './dungeon.js';
import { createInput } from './input.js';

const $ = (id) => document.getElementById(id);

// ---- tuning -------------------------------------------------------------------
const WALK_SPEED = 5.2;        // m/s forward
const BACK_SPEED = 3.0;        // m/s walking backwards
const STAIR_FACTOR = 0.72;     // slower on stairs
const LOOK_AHEAD = 3.2;        // camera aims at the path this far ahead -> automatic turning
const U_START = 1.5;
const U_MIN = 1.2;             // the way back up is sealed
// Halfway down the exit stair the player is moved back to the same spot on the
// entry stair. Both stairs look identical from there, so nothing visibly changes.
const TELEPORT_AT = PATH.FLOOR_LEN + CFG.STAIR_RUN * 0.5;

function start() {
  const canvas = $('scene');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    $('loading').textContent = '此裝置不支援 WebGL';
    throw err;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const theme = THEME_ORANGE;
  const scene = new THREE.Scene();
  scene.background = theme.fogColor;
  scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);   // for the built-in materials

  const camera = new THREE.PerspectiveCamera(62, 1, 0.08, 160);
  const shared = createShared(theme);
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const textures = createStoneTextures(renderer, coarse ? 512 : 1024);
  const dungeon = buildDungeon(theme, shared, textures, 1);
  scene.add(dungeon.group);

  // ---- resize / orientation ---------------------------------------------------
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep a comfortable horizontal view in portrait by widening the vertical FOV
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(46)) / camera.aspect));
    camera.fov = THREE.MathUtils.clamp(vfov, 62, 86);
    camera.updateProjectionMatrix();
    dungeon.setPixelScale((h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // ---- player: one number -----------------------------------------------------
  const input = createInput({ layer: $('touch'), stick: $('stick'), knob: $('knob') });
  const player = { u: U_START, speed: 0, floor: 1, stride: 0 };

  const toast = $('toast');
  let toastTimer = 0;
  function showFloor(announce) {
    $('floor-code').textContent = 'B' + player.floor;
    $('floor-name').textContent = `地下 ${player.floor} 層`;
    if (!announce) return;
    toast.textContent = `地下 ${player.floor} 層`;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }
  showFloor(true);

  function updatePlayer(dt) {
    const axis = input.axis;
    const onStair = player.u < CFG.STAIR_RUN || player.u > PATH.FLOOR_LEN;
    const target = (axis > 0 ? axis * WALK_SPEED : axis * BACK_SPEED) * (onStair ? STAIR_FACTOR : 1);
    player.speed += (target - player.speed) * (1 - Math.exp(-dt * 9));
    if (Math.abs(player.speed) < 0.01 && axis === 0) player.speed = 0;

    const before = player.u;
    player.u = Math.max(U_MIN, player.u + player.speed * dt);
    player.stride += Math.abs(player.u - before);

    if (player.u >= TELEPORT_AT) {
      player.u -= PATH.FLOOR_LEN;      // same place, one floor deeper
      player.floor++;
      showFloor(true);
    }
    if (axis !== 0) $('hint').classList.add('hidden');
  }

  // ---- first-person camera riding the path --------------------------------------
  const P = new THREE.Vector3(), Q = new THREE.Vector3();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3();
  const look = new THREE.Matrix4(), aim = new THREE.Quaternion();
  let cameraReady = false;

  function updateCamera(dt) {
    pathPoint(player.u, P);
    pathPoint(player.u + LOOK_AHEAD, Q);
    const pace = Math.min(1, Math.abs(player.speed) / WALK_SPEED);
    const phase = (player.stride / 0.8) * Math.PI;
    eye.set(P.x, P.y + CFG.EYE + Math.abs(Math.sin(phase)) * -0.045 * pace, P.z);
    target.set(Q.x, Q.y + CFG.EYE - 0.12, Q.z);

    look.lookAt(eye, target, UP);
    aim.setFromRotationMatrix(look);
    if (cameraReady) camera.quaternion.slerp(aim, 1 - Math.exp(-dt * 7));
    else { camera.quaternion.copy(aim); cameraReady = true; }

    RIGHT.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.copy(eye).addScaledVector(RIGHT, Math.sin(phase) * 0.025 * pace);
  }

  // ---- minimap (shows the figure-8 and where you are on it) -----------------------
  const mm = $('minimap'), ctx = mm.getContext('2d');
  const mapPts = [];
  {
    const f = {};
    for (let v = 0; v <= PATH.FLOOR_LEN; v += 1.5) { frameAt(v, f); mapPts.push([f.x, f.z]); }
  }
  const MAP_SCALE = (mm.width * 0.44) / (CFG.S + 4);
  const mx = (x) => mm.width / 2 + x * MAP_SCALE, mz = (z) => mm.height / 2 + z * MAP_SCALE;
  let lastMapU = -1;
  function drawMinimap() {
    if (Math.abs(player.u - lastMapU) < 0.3) return;
    lastMapU = player.u;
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
    ctx.moveTo(mx(mapPts[0][0] - CFG.STAIR_RUN), mz(mapPts[0][1]));
    ctx.lineTo(mx(mapPts[0][0] + CFG.STAIR_RUN), mz(mapPts[0][1]));
    ctx.stroke();
    pathPoint(player.u, P);
    ctx.fillStyle = '#ff8a2a';
    ctx.shadowColor = '#ff8a2a'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(mx(P.x), mz(P.z), 8, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  // ---- loop -----------------------------------------------------------------------
  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    shared.uTime.value += dt;
    updatePlayer(dt);
    updateCamera(dt);
    drawMinimap();
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);
  $('loading').classList.add('done');

  // handy when tuning from the console
  window.__descent = { player, camera, renderer, scene, PATH, CFG };
}

// let the "loading" text paint before the (blocking) level generation starts
requestAnimationFrame(() => setTimeout(start, 30));
