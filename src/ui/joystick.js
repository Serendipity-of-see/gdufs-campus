/**
 * 手机虚拟摇杆：左下角按住拖动，输出 [-1,1] 的方向。
 * onChange(x, y, active)：x 向右为正，y 向前为正。
 */
export function createJoystick(root, onChange) {
  const base = root.querySelector('.joy-base');
  const knob = root.querySelector('.joy-knob');
  const R = 44;
  let id = null;

  const setKnob = (dx, dy) => {
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  };

  function move(e) {
    if (e.pointerId !== id) return;
    const r = base.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx = (dx / l) * R;
      dy = (dy / l) * R;
    }
    setKnob(dx, dy);
    const nx = dx / R;
    const ny = -dy / R;
    if (Math.hypot(nx, ny) < 0.2) onChange(0, 0, true);
    else onChange(nx, ny, true);
  }

  function up(e) {
    if (e.pointerId !== id) return;
    id = null;
    setKnob(0, 0);
    onChange(0, 0, false);
  }

  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    id = e.pointerId;
    root.setPointerCapture?.(e.pointerId);
    move(e);
  });
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);

  return {
    setVisible(v) {
      root.hidden = !v;
      if (!v && id !== null) {
        id = null;
        setKnob(0, 0);
        onChange(0, 0, false);
      }
    },
  };
}
