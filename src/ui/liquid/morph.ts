/**
 * Liquid morph: the glass leans and stretches towards the pointer and springs
 * back with a little wobble, like a drop. With a finger it follows while you
 * press (and swells a touch); with a mouse it reacts as the pointer comes near.
 *
 * It writes the `translate` and `scale` properties straight to the element
 * (never React state, never `transform`), so it composes with the press
 * feedback and other transforms, and only runs while something moves.
 */

const NEAR = 140; // px around the surface where a mouse starts to pull it
const STIFFNESS = 420;
const DAMPING = 24;

interface Pose {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

const REST: Pose = { x: 0, y: 0, sx: 1, sy: 1 };

export function attachMorph(el: HTMLElement, strength: number): () => void {
  if (strength <= 0) return () => {};
  const pose: Pose = { ...REST };
  const vel: Pose = { x: 0, y: 0, sx: 0, sy: 0 };
  let goal: Pose = REST;
  let pointer: { x: number; y: number } | null = null;
  let pressed = false;
  let raf = 0;
  let last = 0;

  const target = (): Pose => {
    if (!pointer) return REST;
    // The resting box: the on-screen box minus our own offset (scale is around the centre).
    const r = el.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const cx = r.left + r.width / 2 - pose.x;
    const cy = r.top + r.height / 2 - pose.y;
    const dx = pointer.x - cx;
    const dy = pointer.y - cy;
    const dist = Math.hypot(dx, dy);
    if (pressed) {
      // Finger on the glass: lean towards it and stretch along that direction.
      const reach = Math.min(1, Math.hypot(dx / (w / 2), dy / (h / 2)));
      const a = reach * 0.1 * strength;
      const nx = dist ? Math.abs(dx / dist) : 0;
      const ny = dist ? Math.abs(dy / dist) : 0;
      const swell = 1 + 0.035 * strength;
      const lean = Math.min(w, h) * 0.16 * strength;
      return {
        x: Math.max(-lean, Math.min(lean, dx * 0.08 * strength)),
        y: Math.max(-lean, Math.min(lean, dy * 0.08 * strength)),
        sx: swell * (1 + nx * a - ny * a * 0.5),
        sy: swell * (1 + ny * a - nx * a * 0.5),
      };
    }
    // Mouse nearby: the further from the centre and the closer to the edge, the more it leans.
    const edge = Math.hypot(Math.max(0, Math.abs(dx) - w / 2), Math.max(0, Math.abs(dy) - h / 2));
    if (edge > NEAR || dist === 0) return REST;
    const fade = 1 - edge / NEAR;
    const s = Math.min(dist / 300, 1) * strength * 0.5 * fade;
    const nx = Math.abs(dx / dist);
    const ny = Math.abs(dy / dist);
    return {
      x: dx * strength * 0.05 * fade,
      y: dy * strength * 0.05 * fade,
      sx: 1 + nx * s * 0.3 - ny * s * 0.15,
      sy: 1 + ny * s * 0.3 - nx * s * 0.15,
    };
  };

  const write = () => {
    const still = Math.abs(pose.x) < 0.05 && Math.abs(pose.y) < 0.05 && Math.abs(pose.sx - 1) < 0.0005 && Math.abs(pose.sy - 1) < 0.0005;
    el.style.translate = still ? '' : `${pose.x.toFixed(2)}px ${pose.y.toFixed(2)}px`;
    el.style.scale = still ? '' : `${pose.sx.toFixed(4)} ${pose.sy.toFixed(4)}`;
  };

  const step = (t: number) => {
    const dt = Math.min(1 / 30, last ? (t - last) / 1000 : 1 / 60);
    last = t;
    goal = target();
    let moving = false;
    for (const k of ['x', 'y', 'sx', 'sy'] as const) {
      const a = STIFFNESS * (goal[k] - pose[k]) - DAMPING * vel[k];
      vel[k] += a * dt;
      pose[k] += vel[k] * dt;
      const tol = k === 'x' || k === 'y' ? 0.05 : 0.0005;
      if (Math.abs(goal[k] - pose[k]) > tol || Math.abs(vel[k]) > tol * 10) moving = true;
    }
    if (!moving) Object.assign(pose, goal);
    write();
    raf = moving || pressed ? requestAnimationFrame(step) : 0;
    if (!raf) last = 0;
  };

  const kick = () => {
    if (!raf) raf = requestAnimationFrame(step);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || pressed) {
      pointer = { x: e.clientX, y: e.clientY };
      kick();
    }
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    pressed = true;
    pointer = { x: e.clientX, y: e.clientY };
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || !pressed) return;
    pressed = false;
    pointer = null;
    kick();
  };
  const onLeave = () => {
    if (pressed) return;
    pointer = null;
    kick();
  };

  el.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onUp, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave);
  window.addEventListener('blur', onLeave);

  return () => {
    cancelAnimationFrame(raf);
    el.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    document.documentElement.removeEventListener('mouseleave', onLeave);
    window.removeEventListener('blur', onLeave);
    el.style.translate = '';
    el.style.scale = '';
  };
}
