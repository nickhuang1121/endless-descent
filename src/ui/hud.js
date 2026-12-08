import { DISPLAY } from '../config.js';

export function createHud({ floorCode, floorName, toast, hint, loading }) {
  let shownFloor;
  let toastTimer;

  function update(floor, axis) {
    if (floor !== shownFloor) {
      shownFloor = floor;
      const label = `地下 ${floor} 層`;
      floorCode.textContent = 'B' + floor;
      floorName.textContent = label;
      toast.textContent = label;
      toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), DISPLAY.floorToastMs);
    }
    if (axis !== 0) hint.classList.add('hidden');
  }

  return {
    update,
    ready() { loading.classList.add('done'); },
    showWebGLError() { loading.textContent = '此裝置不支援 WebGL'; },
  };
}
