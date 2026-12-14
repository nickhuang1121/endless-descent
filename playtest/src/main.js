import * as THREE from './view/three.js';
import { MAX_FRAME_SECONDS } from './config.js';
import { createPlatform } from './platform.js?v=6243ed7de4';
import { createGame } from './game/game.js';
import { createRun } from './game/run.js?v=6243ed7de4';
import { createInput } from './input.js';
import { createHud } from './ui/hud.js?v=6243ed7de4';
import { createNavigation } from './ui/navigation.js?v=6243ed7de4';
import { words } from './ui/strings.js?v=6243ed7de4';
import { createCameraRig } from './view/camera.js';
import { loadCharacter } from './view/character.js';
import { loadRemnant } from './view/remnant.js?v=6243ed7de4';
import { createGameAudio } from './view/audio.js';
import { createWorldView } from './view/world.js';

const $ = id => document.getElementById(id);

export async function start() {
  let input, hud, view, audio, run, settings, paused = false, lost = false;
  let pending;
  let debug = false, practice, previewBoard, combatHud;
  let waiting = !debug;
  function suspend(value) {
    document.body.classList.toggle('suspended', value);
    input?.reset();
    run?.stop();
    audio?.setPaused(value || paused || lost || waiting);
    view?.setPaused(value || lost);
    if (!value) { pending?.(); pending = null; }
  }
  const platform = createPlatform({
    onPause: () => suspend(true), onResume: () => suspend(false),
    onAudio: enabled => audio?.setMuted(!enabled || !!settings?.muted),
  });
  document.documentElement.lang = platform.locale;
  $('loading-message').textContent = words(platform.locale)('loading');
  platform.firstFrameReady();
  const resumed = () => platform.paused ? new Promise(resolve => { pending = resolve; }) : Promise.resolve();
  await resumed();

  const game = createGame();
  const { player, action } = game;
  const camera = createCameraRig();
  let character, remnant;
  try {
    view = createWorldView($('scene'), camera, () => {});
    audio = createGameAudio({ synthetic: platform.inPlayables || platform.release, waitForStart: waiting });
    audio.setMuted(true);
    [character, remnant] = await Promise.all([
      loadCharacter(view.scene), loadRemnant(view.scene), platform.ready,
    ]);
    await resumed();
  } catch (error) {
    const t = words(platform.locale);
    $('loading-message').textContent = t('fail');
    $('loading-retry').textContent = t('again');
    $('loading-retry').hidden = false;
    throw error;
  }

  settings = {
    muted: !platform.inPlayables && platform.data.muted, firstPerson: platform.data.firstPerson,
    lang: platform.locale, reducedMotion: platform.data.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  function configure(patch) {
    if (patch) {
      Object.assign(settings, patch);
      if (!debug) platform.save(patch);
    }
    camera.setFirstPerson(settings.firstPerson);
    view.setReducedMotion(settings.reducedMotion);
    document.body.classList.toggle('reduced', settings.reducedMotion);
    audio.setMuted(!platform.audioEnabled || settings.muted);
  }
  configure();

  game.setMotionSettings(character.settings);
  run = createRun({
    game, settings: character.settings, reactions: remnant.reactionDurations,
    data: debug ? {} : platform.data, save: debug ? () => {} : platform.save, emit,
  });
  const { encounter, state, stats } = run;
  const suspended = () => platform.paused || lost;
  const blocked = () => waiting || suspended() || paused || stats.dead || stats.offers.length > 0;
  input = createInput({ layer: $('touch'), blocked });
  hud = createHud({ game, run, settings, platform, configure, blocked, toggle, retry,
    clearProgress: debug ? null : clearProgress });
  const nav = createNavigation({ blocked, suspended, toggle, device: hud.device, use: run.use });

  function begin() {
    if (!waiting || suspended()) return;
    waiting = false;
    audio.setPaused(false);
    audio.begin();
    input.reset();
    hud.reset();
    if (stats.offers.length) hud.choose();
    else hud.update(0);
  }

  function toggle() {
    if (waiting || suspended() || stats.dead || stats.offers.length) return;
    if (paused && hud.dismissReset()) return;
    paused = !paused;
    run.stop();
    input.reset();
    audio.setPaused(paused);
    hud.paused(paused);
  }
  const canvas = $('scene');
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (!blocked()) toggle();
    lost = true;
    suspend(true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    if (!platform.paused) suspend(false);
  });

  function retry() {
    if (!suspended() && stats.dead) restart(false);
  }

  async function clearProgress() {
    if (!paused || suspended() || debug || !await platform.clearProgress()) return false;
    // The menu already suspended audio. Keep it silent until Start is pressed again.
    waiting = true;
    paused = false;
    restart(true);
    return true;
  }

  function restart(clearProgress) {
    input.reset();
    practice?.clear();
    run.restart({ clearProgress });
    audio.reset();
    remnant.reset();
    character.reset();
    camera.reset();
    hud.reset();
    paint();
  }

  function emit(e) {
    hud.event(e);
    switch (e.type) {
      case 'strike':
        if (e.blocked) audio.guard();
        else if (action.name === 'Riposte') audio.cue('counter');
        else if (e.armored) audio.armorHit();
        else audio.skeletonHit();
        if (e.killed) audio.cue('death');
        break;
      case 'parry':
        remnant.parry(e.index);
        audio.cue('parry');
        break;
      case 'hurt': audio.armorHit(); break;
      case 'block': audio.guard(); break;
      case 'phase': audio.cue('boss'); break;
      case 'chest': audio.cue('chest'); break;
      case 'floor': audio.cue(e.kind === 'boss' ? 'boss' : 'floor'); break;
      case 'use': audio.cue(e.id); break;
      case 'picked':
        input.reset();
        audio.cue('upgrade');
        break;
      case 'end':
        input.reset();
        audio.cue(e.record ? 'record' : 'death');
        hud.end();
        break;
    }
  }

  const playerBlade = [new THREE.Vector3(), new THREE.Vector3()];
  function paint() {
    encounter.advance(player, 0);
    camera.update(player, 0);
    character.update(player, action, 0, camera);
    remnant.update(state, player, 0, false);
    hud.update(0);
    view.render(0, state, player);
    if (waiting) hud.welcome(begin);
    else if (stats.offers.length) hud.choose();
  }

  function simulate(command, dt, preview) {
    if (!preview) {
      game.update(command, dt, encounter.playerLimit(player));
      run.advance(dt);
    }
    camera.update(player, dt);
    character.update(player, preview ?? action, dt, camera, Boolean(preview));
    const striking = !preview && game.striking(character.swingDelay);
    if (!preview) {
      if (striking) audio.swing(action.name, action.serial, character.swordHandling.scale);
      const blade = striking && character.sampleBlade(...playerBlade) ? playerBlade : null;
      if (encounter.resolvePlayerHit(player, action, blade, run.strike)) character.impact(action.serial);
    }
    const blades = remnant.update(state, player, dt, Boolean(preview));
    if (!preview) {
      const reaction = encounter.resolveEnemyHit(player, action, blades, i => remnant.impact(i, state.enemies[i].swing));
      if (reaction && reaction !== 'Block' && game.receiveImpact(reaction)) character.update(player, action, dt, camera);
      run.finish();
    }
  }

  function frame(elapsed) {
    if (suspended()) return;
    const pad = nav.read();
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    if (waiting && !settings.reducedMotion) {
      // Keep the torchlight and idle pose alive without advancing a saved run.
      character.update(player, action, dt, camera);
      view.render(dt, state, player);
    }
    if (blocked()) return;
    game.setSwordHandling(character.swordHandling);
    const raw = input.read();
    if (pad?.axis || pad?.attack || pad?.guard || pad?.roll || pad?.technique) Object.assign(raw, pad);
    const preview = previewBoard?.sample(dt);
    const cmd = preview ? {} : run.steer(raw, dt, settings.reducedMotion);
    // A single input edge must not repeat across substeps of the swept-blade test.
    const fighting = practice?.enabled || state.engaged || action.active || game.striking(character.swingDelay);
    const steps = fighting && !preview ? Math.max(1, Math.ceil(dt * 60)) : 1;
    for (let i = 0; i < steps; i++) {
      simulate(cmd, dt / steps, preview);
      if (stats.dead || stats.offers.length) break;
      cmd.attack = cmd.roll = false;
      cmd.technique = undefined;
    }
    if (stats.offers.length) {
      input.reset();
      hud.choose();
    }
    if (!preview && !blocked()) audio.footsteps(player, action.name);
    hud.update(dt);
    view.render(dt, state, player);
  }


  paint();
  $('loading').hidden = true;
  view.start(frame);
  platform.gameReady();
}
