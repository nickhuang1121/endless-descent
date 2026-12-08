import { INPUT } from './config.js?v=v3-run';

// All distances are CSS pixels. A contact commits to at most one action.
export function createGesture() {
  const pointers = new Set();
  let state = 'idle';
  let startX, startY, startTime, dy, farthest;
  let attack = false;
  let roll = false;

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
    dy = farthest = 0;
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
    if (!pointers.has(id) || (state !== 'pending' && state !== 'moving')) return;
    const dx = x - startX;
    dy = y - startY;
    const duration = now - startTime;
    farthest = Math.max(farthest, Math.hypot(dx, dy));
    const vertical = Math.abs(dy) >= INPUT.verticalBias * Math.abs(dx);
    if (state === 'pending' && farthest >= INPUT.dragPx && !vertical) {
      state = 'cancelled';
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
    drop(id);
  }

  function drop(id) {
    if (!pointers.delete(id)) return;
    state = pointers.size ? 'cancelled' : 'idle';
  }

  function reset() {
    pointers.clear();
    state = 'idle';
    attack = roll = false;
  }

  function read(now) {
    classify(now);
    const travel = state === 'moving' ? Math.max(-1, Math.min(1, -dy / INPUT.fullDragPx)) : 0;
    const axis = travel > 0 ? Math.min(1, travel / INPUT.runThreshold) : travel;
    // Pointer coordinates can land a fraction of a subpixel above the boundary.
    const runAmount = travel > INPUT.runThreshold + 1e-6
      ? (travel - INPUT.runThreshold) / (1 - INPUT.runThreshold) : 0;
    const command = { axis, runAmount, guard: state === 'guard', attack, roll };
    attack = roll = false;
    return command;
  }

  return { begin, move, end, drop, reset, read };
}
