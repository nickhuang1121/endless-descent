import { INPUT } from './config.js';

// All distances are CSS pixels. A contact commits to at most one action.
export function createGesture() {
  const pointers = new Set();
  let state = 'idle';
  let startX, startY, startTime, dy, farthest;
  let lateralSign = 0;
  let technique;
  let attack = false;
  let roll = false;
  let cruise = false;

  function begin(id, x, y, now) {
    pointers.add(id);
    if (pointers.size > 1) {
      state = 'cancelled';
      return;
    }
    state = 'pending';
    startX = x;
    startY = y;
    startTime = now;
    dy = farthest = lateralSign = 0;
  }

  function classify(now) {
    if (state !== 'pending') return;
    if (farthest <= INPUT.tapSlopPx && now - startTime >= INPUT.holdMs) {
      state = 'guard';
    } else if (dy >= INPUT.dragPx && now - startTime > INPUT.rollWindowMs) {
      state = 'moving';
    }
  }

  function move(id, x, y, now) {
    if (!pointers.has(id)) return;
    const dx = x - startX;
    const nextDy = y - startY;
    const duration = now - startTime;
    // A slow frame may have polled the hold timer before an earlier pointer
    // event was delivered. Use the contact's timestamp for that gesture.
    if (state === 'guard' && duration < INPUT.holdMs) state = 'pending';
    // Resolve a stationary hold even if no render frame polled it before this event.
    if (state === 'pending' && farthest <= INPUT.tapSlopPx && duration >= INPUT.holdMs) {
      state = 'guard';
    }
    const horizontal = Math.abs(dx) >= INPUT.horizontalBias * Math.abs(nextDy);
    const vertical = Math.abs(nextDy) >= INPUT.verticalBias * Math.abs(dx);
    if (state === 'guard') {
      if (horizontal && Math.abs(dx) >= INPUT.techniquePx) {
        technique = 'parry';
        state = 'guardSpent';
      } else if (vertical && -nextDy >= INPUT.techniquePx) {
        technique = 'jump';
        state = 'guardSpent';
      }
      return;
    }
    if (state !== 'pending' && state !== 'moving' && state !== 'lateral') return;
    dy = nextDy;
    farthest = Math.max(farthest, Math.hypot(dx, dy));
    if (state === 'pending' && farthest >= INPUT.dragPx && !vertical) {
      state = horizontal ? 'lateral' : 'cancelled';
      lateralSign = Math.sign(dx);
    }
    if (state === 'lateral') {
      if (horizontal && dx * lateralSign >= INPUT.techniquePx) {
        technique = lateralSign < 0 ? 'left' : 'right';
        state = 'spent';
      }
      return;
    }
    if (state === 'pending' && vertical && Math.abs(dy) >= INPUT.dragPx) {
      const quickDown = dy > 0 && duration <= INPUT.rollWindowMs &&
        dy >= INPUT.rollSpeedPxMs * duration;
      if (quickDown && dy >= INPUT.rollPx) {
        state = 'rolled';
        roll = true;
      } else if (!quickDown) {
        state = 'moving';
      }
    }
    classify(now);
  }

  function end(id, x, y, now) {
    if (!pointers.has(id)) return;
    move(id, x, y, now);
    if (state === 'pending' && farthest <= INPUT.tapSlopPx && now - startTime < INPUT.holdMs) {
      attack = true;
    }
    if (state === 'moving' && dy <= -INPUT.rollPx && now - startTime <= 260) cruise = true;
    drop(id);
  }

  function drop(id) {
    if (!pointers.delete(id)) return;
    state = pointers.size ? 'cancelled' : 'idle';
  }

  function reset() {
    pointers.clear();
    state = 'idle';
    attack = roll = cruise = false;
    technique = undefined;
  }

  function read(now) {
    classify(now);
    const travel = state === 'moving' ? Math.max(-1, Math.min(1, -dy / INPUT.fullDragPx)) : 0;
    const axis = travel > 0 ? Math.min(1, travel / INPUT.runThreshold) : travel;
    // Pointer coordinates can land a fraction of a subpixel above the boundary.
    const runAmount = travel > INPUT.runThreshold + 1e-6
      ? (travel - INPUT.runThreshold) / (1 - INPUT.runThreshold) : 0;
    const command = { axis, runAmount, guard: state === 'guard' || state === 'guardSpent', attack, roll };
    if (cruise) command.cruise = true;
    if (technique) command.technique = technique;
    attack = roll = cruise = false;
    technique = undefined;
    return command;
  }

  return { begin, move, end, drop, reset, read };
}
