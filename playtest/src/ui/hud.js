import { PATH } from '../game/path.js';
import { ITEMS } from '../game/balance.js';
import { createItemBar } from './item-bar.js';
import { createUpgradeChoice } from './upgrade-choice.js?v=6243ed7de4';
import { icon, gesture } from './icons.js?v=6243ed7de4';
import { words } from './strings.js?v=6243ed7de4';

const $ = id => document.getElementById(id);
const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const show = (node, visible) => { if (node.hidden === visible) node.hidden = !visible; };
const fill = (node, ratio) => { node.style.transform = 'scaleX(' + Math.max(0, Math.min(1, ratio)).toFixed(3) + ')'; };
const duration = n => [Math.floor(n / 60), Math.floor(n % 60)].map(v => String(v).padStart(2, '0')).join(':');

export function createHud({ game, run, platform, settings, configure, toggle, retry, blocked, clearProgress }) {
  const { player, action } = game;
  const { seen, state, stats } = run;
  const wind = $('wind');
  let t;
  const title = $('title-screen'), menu = $('pause-menu'), result = $('result'), choice = $('upgrade-choice');
  const confirmation = $('reset-menu'), clear = $('clear-progress'), cancel = $('reset-cancel');
  const confirm = $('reset-confirm'), status = $('reset-status');
  let clearing = false;
  const hud = $('hud'), hint = $('hint'), notice = $('notice'), shade = $('shade');
  const enemy = $('enemy'), enemyLife = enemy.querySelector('i'), combo = $('combo');
  const life = $('life').firstElementChild, progress = $('progress').firstElementChild;
  let pad = false, touch = matchMedia('(pointer: coarse)').matches;
  let hintKey = '', noticeKey = '', noticeLeft = 0, effectLeft = 0, slotLeft = 0, tipLeft = 0, tipItem;
  let breakLeft = 0, idle = 0, lastAction;
  const itemBar = createItemBar($('item-bar'), { blocked, onUse: run.use });
  const picker = createUpgradeChoice(choice, id => {
    run.pick(id);
    modal(null);
  }, () => platform.paused);
  for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));
  $('pause').onclick = $('continue').onclick = toggle;
  $('retry').onclick = retry;
  $('sound').hidden = platform.inPlayables;
  clear.hidden = !clearProgress;
  clear.onclick = () => {
    if (platform.paused || menu.hidden || !clearProgress) return;
    status.hidden = true;
    modal(confirmation);
    cancel.focus({ preventScroll: true });
  };
  function dismissReset() {
    if (confirmation.hidden) return false;
    if (!clearing && !platform.paused) {
      modal(menu);
      clear.focus();
      clear.scrollIntoView({ block: 'nearest' });
    }
    return true;
  }
  cancel.onclick = dismissReset;
  confirm.onclick = async () => {
    if (clearing || platform.paused || confirmation.hidden) return;
    clearing = cancel.disabled = confirm.disabled = true;
    status.hidden = false;
    write(status, t('clearing'));
    const ok = await clearProgress();
    clearing = cancel.disabled = confirm.disabled = false;
    if (!ok) {
      write(status, t(platform.writable ? 'resetFailed' : 'resetUnavailable'));
      cancel.focus();
    }
  };
  for (const [id, pref] of [['camera', 'firstPerson'], ['motion', 'reducedMotion'], ['sound', 'muted'], ['language', 'lang'], ['title-language', 'lang']]) {
    $(id).onclick = () => {
      if (platform.paused) return;
      configure({ [pref]: pref === 'lang' ? (t.english ? 'zh-Hant' : 'en') : !settings[pref] });
      localize();
    };
  }

  function localize() {
    document.documentElement.lang = settings.lang;
    t = words(settings.lang);
    hintKey = null;
    for (const el of document.querySelectorAll('[data-text]')) write(el, t(el.dataset.text));
    $('pause').setAttribute('aria-label', t('pause'));
    $('item-bar').setAttribute('aria-label', t('items'));
    for (const [id, val] of [['sound', !settings.muted], ['motion', settings.reducedMotion]]) {
      $(id).setAttribute('aria-pressed', String(val));
      write($(id).querySelector('b'), t(val ? 'on' : 'off'));
    }
    write($('camera').querySelector('b'), t(settings.firstPerson ? 'first' : 'third'));
    $('title-language').title = t('switchLanguage');
    $('title-language').setAttribute('aria-label', t('languageName') + ' · ' + t('switchLanguage'));
    $('language').title = t('switchLanguage');
    labelStart();
    if (noticeLeft > 0) write(notice, t(noticeKey));
    const guide = $('controls').querySelector('dl');
    guide.replaceChildren();
    const controls = [
      ['advance', 'updown', 'W / S', '↑ ↓'], ['strike', 'tap', 'J', 'A'], ['shield', 'hold', 'K', 'X'],
      ['avoid', 'downward', 'Space', 'B'], ['swipe', 'sideways', 'A / D', 'LB / RB'],
      ['leap', 'high', 'E', 'RT'], ['deflect', 'sidewaysHold', 'F', 'Y'], ['consume', 'slots', '1 / 2', '← →'],
    ];
    for (const [name, gesture, key, button] of controls) {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = t(name);
      dd.textContent = pad ? button : t(gesture) + (touch ? '' : ' · ' + key);
      guide.append(dt, dd);
    }
    write($('controls').querySelector('p'), pad ? '' : t('fast') + (touch ? '' : ' ' + t('keyMouse')));
  }
  localize();

  function modal(dialog) {
    for (const node of [title, menu, result, choice, confirmation]) show(node, dialog === node);
    hud.inert = Boolean(dialog);
    hud.hidden = Boolean(dialog);
    if (dialog) wind.hidden = true;
    document.querySelector('.focus-pad')?.classList.remove('focus-pad');
    if (dialog) dialog.scrollTop = 0;
    else document.activeElement?.blur();
  }
  function labelStart() {
    write($('start').querySelector('span'), player.floor > 1 ? t('continueRun') + ' · B' + player.floor : t('start'));
  }
  function welcome(begin) {
    labelStart();
    const start = $('start');
    start.onclick = begin;
    modal(title);
    start.focus({ preventScroll: true });
  }
  function paused(value) {
    modal(value ? menu : null);
    $('controls').open = false;
    if (value) $('continue').focus({ preventScroll: true });
  }
  function choose() {
    modal(choice);
    picker.show(player.floor, stats.offers, t, !seen.has('pick'));
  }
  function end() {
    write($('end-floor'), 'B' + player.floor);
    write($('end-time'), duration(stats.seconds));
    write($('end-kills'), String(stats.kills));
    write($('end-best'), 'B' + run.best);
    show($('record'), stats.record);
    modal(result);
    $('retry').focus({ preventScroll: true });
  }
  function reset() {
    modal(null);
    hintKey = null;
    noticeLeft = effectLeft = slotLeft = tipLeft = breakLeft = idle = 0;
    shade.className = '';
    lastAction = null;
    clearSlots();
  }
  function clearSlots() {
    for (const el of $('item-bar').children) el.classList.remove('used', 'gained');
  }
  function flash(key, seconds = 0.6) {
    noticeKey = key;
    write(notice, t(key));
    noticeLeft = seconds;
  }
  function event(e) {
    if (e.type === 'floor' && e.kind !== 'normal') flash(e.kind, 1.5);
    if (e.type === 'hurt' || (e.type === 'use' && e.id === 'herb') || e.healed) {
      shade.classList.remove('hurt', 'heal');
      shade.classList.add(e.type === 'hurt' ? 'hurt' : 'heal');
      effectLeft = 0.6;
    }
    if (e.type === 'strike') {
      if (e.blocked) breakLeft = 2.5;
      else if (e.crit) flash('crit');
    }
    if (e.type === 'phase') flash('phase', 1);
    if (e.type === 'block' || e.type === 'dodge') flash(e.type, 0.4);
    if (e.type === 'gain' || e.type === 'use') {
      $('item-bar').querySelector('[data-id="' + e.id + '"]')?.classList.add(e.type === 'gain' ? 'gained' : 'used');
      slotLeft = 0.65;
      if (e.type === 'gain' && !seen.has('item')) {
        tipLeft = 3;
        tipItem = e.id;
      }
    }
  }

  function setHint(key, symbol, type = '') {
    if (key === hintKey) return;
    hintKey = key;
    hint.hidden = !key;
    hint.className = type;
    hint.replaceChildren();
    if (type && touch && ['up', 'tap', 'hold'].includes(type)) hint.append(gesture(type));
    else if (symbol) hint.append(icon(symbol));
    if (key) hint.append(t(key));
  }

  function coach(foe, slots) {
    if (action.name === 'Deflect') return setHint(pad ? 'attackPad' : touch ? 'counter' : 'counterMouse', 'riposte');
    const intro = player.floor === 1 && stats.kills < 2;
    const needHit = !seen.has(intro ? 'b1-hit' : 'attack');
    const needBlock = !seen.has(intro ? 'b1-block' : 'guard');
    if (needBlock && (foe?.warning || (intro && foe?.active && !foe.hitPlayer)))
      return setHint(pad ? 'guardPad' : touch ? 'guard' : 'guardMouse', 'guard', intro ? 'hold' : '');
    if (foe && needHit && action.name !== 'Hit' && state.nextDistance < (stats.cruising ? 4.5 : 2.4))
      return setHint(pad ? 'attackPad' : touch ? 'attack' : 'click', 'attack', intro ? 'tap' : '');
    const teachRoll = player.floor > 1 || (stats.kills > 0 && state.playerHp < state.maxPlayerHp);
    if (foe?.warning && !seen.has('roll') && teachRoll)
      return setHint(pad ? 'rollPad' : 'roll', 'roll');
    if ((breakLeft > 0 || foe?.blocking) && foe && !seen.has('jump'))
      return setHint(pad ? 'padJump' : touch ? 'break' : 'keyJump', 'damage');
    if (foe?.warning && foe.armored && !seen.has('parry') && action.name === 'Guard')
      return setHint(pad ? 'padParry' : touch ? 'timeParry' : 'keyParry', 'riposte');
    const onward = intro && stats.kills === 1 && !seen.has('b1-next') && !state.chestOpened && idle > 0.6;
    if (!foe && (onward || !seen.has(intro ? 'b1-move' : 'move'))) {
      const key = pad ? 'movePad' : touch ? (onward ? 'moveAgain' : 'move') : 'drag';
      return setHint(key, 'move', intro && touch ? 'up' : 'swipe');
    }
    if (!seen.has('item') && !foe) {
      if (slots[0].usable && state.playerHp / state.maxPlayerHp <= 0.7) return setHint('useHerb', null, 'tip');
      if (tipLeft > 0 && tipItem === 'rage') return setHint('useRage', null, 'tip rage');
      if (tipLeft > 0 && slots[0].usable) return setHint('useHerb', null, 'tip');
    }
    if (idle > 2.5 && !foe && needHit)
      return setHint(pad ? 'movePad' : touch ? 'move' : 'drag', 'move', intro && touch ? 'up' : 'swipe');
    setHint('');
  }

  function update(dt) {
    if ((noticeLeft -= dt) <= 0) show(notice, false);
    else show(notice, true);
    if (effectLeft > 0 && (effectLeft -= dt) <= 0) shade.classList.remove('hurt', 'heal');
    if (slotLeft > 0 && (slotLeft -= dt) <= 0) clearSlots();
    tipLeft -= dt;
    breakLeft -= dt;
    show(wind, player.speed > 10 && !settings.reducedMotion && !hud.hidden);
    show($('guarding'), action.name === 'Guard');
    write($('floor-code'), 'B' + player.floor);
    const ratio = state.playerHp / state.maxPlayerHp;
    write($('hp'), String(Math.ceil(state.playerHp * 10 - 1e-6) / 10));
    write($('hp-max'), ' / ' + state.maxPlayerHp);
    fill(life, ratio);
    fill(progress, player.u / PATH.FLOOR_LEN);
    shade.classList.toggle('low', ratio <= 0.35);
    const foe = state.enemies.find(e => e.engaged && e.hp > 0);
    show(enemy, !!foe);
    if (foe) {
      const name = t(foe.type === 'guard' ? 'guardEnemy' : foe.type);
      write($('foe-name'), name + (foe.phase === 2 ? ' Ⅱ' : ''));
      enemy.classList.toggle('boss', foe.type === 'boss');
      enemy.classList.toggle('guarding', foe.blocking);
      fill(enemyLife, foe.hp / foe.maxHp);
    }
    const slots = run.slots();
    for (const slot of slots) {
      slot.name = t(slot.id);
      if (t.english) slot.blurb = slot.id === 'herb' ? '+' + ITEMS.herb.healFraction * 100 + '% HP' :
        '+' + ITEMS.rage.damageBonus * 100 + '% damage · ' + ITEMS.rage.duration + 's';
    }
    itemBar.sync(slots);
    idle = action.name === 'Idle' && !foe ? idle + dt : 0;
    coach(foe, slots);
    const stage = { Attack: 1, Combo: 2, Finisher: 3, RightCut: 1, RightReturn: 2, RightFinish: 3 }[action.name];
    show(combo, !!stage && hint.hidden);
    if (stage && !combo.hidden) {
      const signature = stage * 10 + game.nextStrike;
      if (lastAction !== signature) {
        [...combo.children].forEach((dot, i) => {
          dot.classList.toggle('lit', i < stage);
          dot.classList.toggle('ready', i + 1 === game.nextStrike);
        });
        lastAction = signature;
      }
    }
  }

  function device(mode) {
    if (pad === (mode === 'pad') && touch === (mode === 'touch')) return;
    pad = mode === 'pad';
    touch = mode === 'touch';
    localize();
  }
  return { update, event, welcome, paused, dismissReset, choose, end, reset, device };
}
