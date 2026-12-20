// The brand mascot, animated (it floats, blinks and charges), over a field of drifting sparkles.
import source from '../../brand/mascot.svg?raw';

/** brand/mascot.svg without its square background, with hooks for the animations. */
export const MASCOT_SVG = source
  .replace('viewBox="0 0 1024 1024"', 'viewBox="240 150 660 800" aria-hidden="true"')
  .replace(/<rect width="1024" height="1024" fill="url\(#bgl?\)"\/>/g, '')
  .replace(/<g fill="none" stroke="#fff" stroke-opacity="\.08"[^]*?<\/g>/, '')
  // The face (eyes, cheeks, mouth, battery) slides on the body when it turns.
  .replace('<ellipse cx="430" cy="450"', '<g class="m-face"><g class="m-eyes"><ellipse cx="430" cy="450"')
  .replace('<circle cx="604" cy="479" r="6" fill="#fff" opacity=".55"/>', '$&</g>')
  .replace('</g><g transform="rotate(28 625 876)">', '</g></g><g transform="rotate(28 625 876)">')
  .replace(/<rect x="(458|495|532)" y="654"/g, '<rect class="m-bar" x="$1" y="654"');

/** Copies of the body's outline stacked behind it, so that it has some thickness when it turns. */
const DEPTH = Array.from({ length: 10 }, (_, i) => {
  const shade = i === 9 ? '#c9f2e1' : '#6fcfa8';
  return `<svg class="m-depth" style="transform:translateZ(${-(i + 1) * 2.2}px)" viewBox="240 150 660 800" aria-hidden="true"><rect x="290" y="190" width="440" height="590" rx="150" fill="${shade}" transform="rotate(-7 500 520)"/></svg>`;
}).join('');

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));
const haptic = () => window.Telegram?.WebApp.HapticFeedback;

/** Tilt of the phone, shared by every mascot on screen: [turn, lean] in degrees. */
const tilt: [number, number] = [0, 0];
let watching = 0;
let base: [number, number] | null = null;

/** Follows the phone's tilt while at least one mascot is on screen (Telegram DeviceOrientation, Bot API 8.0). */
function watchTilt(on: boolean) {
  const app = window.Telegram?.WebApp;
  const sensor = app?.DeviceOrientation;
  if (!app || !sensor || !app.isVersionAtLeast('8.0') || still) return;
  if (!watching && on) {
    // It answers to movements of the phone, not to how it is held: the way it's held is followed
    // slowly, so a still phone brings it back facing you. Big jumps (the sideways angle flips when
    // the phone is upright) are ignored.
    app.onEvent('deviceOrientationChanged', () => {
      const deg = 180 / Math.PI;
      const now: [number, number] = [sensor.gamma * deg, sensor.beta * deg];
      if (!base || Math.abs(now[0] - base[0]) > 60 || Math.abs(now[1] - base[1]) > 60) base = now;
      base = [base[0] + (now[0] - base[0]) * 0.04, base[1] + (now[1] - base[1]) * 0.04];
      const dz = (d: number) => (Math.abs(d) < 1.5 ? 0 : d); // a hand is never perfectly still
      tilt[0] = clamp(-dz(now[0] - base[0]) * 0.8, 25);
      tilt[1] = clamp(dz(now[1] - base[1]) * 0.6, 15);
    });
  }
  watching += on ? 1 : -1;
  if (on && watching === 1) sensor.start({ refresh_rate: 40 });
  if (!on && watching === 0) sensor.stop();
}

/**
 * A mascot that turns in 3D: drag it to spin it, it keeps going and settles back facing you; a tap
 * makes it hop and spin; it leans as the phone tilts.
 */
export function mascot(cls = ''): HTMLElement {
  const box = document.createElement('div');
  box.className = `mascot ${cls}`.trim();
  const jump = document.createElement('div');
  jump.className = 'm-hop';
  const spin = document.createElement('div');
  spin.className = 'm-spin';
  spin.innerHTML = DEPTH + MASCOT_SVG;
  jump.append(spin);
  box.append(jump);
  const face = spin.querySelector<SVGGElement>('.m-face')!;

  let ry = 0; // turn, degrees
  let rx = 0; // lean forward/back
  let v = 0; // turn speed, degrees per frame
  let drag: { x: number; y: number; startX: number; startY: number; moved: boolean } | null = null;
  let turns = 0;

  const hop = () => {
    jump.classList.remove('hop');
    void jump.offsetWidth; // restart the animation
    jump.classList.add('hop');
  };

  spin.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
    spin.setPointerCapture(e.pointerId);
    v = 0;
  });
  spin.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    ry += dx * 0.8;
    v = dx * 0.8;
    rx = clamp((drag.startY - e.clientY) * 0.3, 25);
    drag.x = e.clientX;
    if (Math.abs(e.clientX - drag.startX) > 6 || Math.abs(e.clientY - drag.startY) > 6) drag.moved = true;
  });
  const release = () => {
    if (drag && !drag.moved) {
      v = 13; // a tap: about one turn
      hop();
      haptic()?.notificationOccurred('success');
    }
    drag = null;
  };
  // After a payment: two turns and a hop.
  box.addEventListener('celebrate', () => {
    v = 25;
    hop();
  });
  spin.addEventListener('pointerup', release);
  spin.addEventListener('pointercancel', release);

  let visible = false;
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting !== visible) watchTilt(e.isIntersecting);
    visible = e.isIntersecting;
  }).observe(box);
  let last = performance.now();
  const frame = (now: number) => {
    // Speeds are per 60 Hz frame; dt keeps them the same at 30 or 120 Hz.
    const dt = Math.min(3, (now - last) / 16.67);
    last = now;
    if (!box.isConnected) {
      if (visible) watchTilt(false);
      return;
    }
    requestAnimationFrame(frame);
    if (!visible) return;
    if (!drag) {
      const [ty, tx] = tilt;
      if (Math.abs(v) > 2.5 && !still) {
        ry += v * dt;
        v *= 0.965 ** dt; // spins on by inertia
      } else {
        // Springs back to the nearest full turn, leaning with the phone.
        const target = Math.round((ry - ty) / 360) * 360 + ty;
        v = (v + (target - ry) * 0.07 * dt) * 0.8 ** dt;
        ry += v * dt;
      }
      rx += (tx - rx) * (1 - 0.88 ** dt);
    }
    const n = Math.round(ry / 360);
    if (n !== turns) {
      turns = n;
      haptic()?.impactOccurred?.('light');
    }
    const a = (ry * Math.PI) / 180;
    spin.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    // Faking depth: the face moves towards the side it turns to and is gone on the back.
    face.setAttribute('transform', `translate(${(Math.sin(a) * 80).toFixed(1)} ${(-rx * 1.6).toFixed(1)})`);
    face.setAttribute('opacity', Math.max(0, Math.min(1, Math.cos(a) * 3)).toFixed(2));
  };
  requestAnimationFrame(frame);
  return box;
}


/** Sparkles drifting up and twinkling, drawn while the canvas is on screen. */
export function sparkles(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')!;
  let w = 0;
  let h = 0;
  let dots: { x: number; y: number; r: number; v: number; p: number; c: string }[] = [];
  const colors = ['255,255,255', '62,224,161', '255,210,63'];
  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dots = Array.from({ length: Math.round((w * h) / 2600) }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.6 + Math.random() * 1.6,
      v: 0.05 + Math.random() * 0.25,
      p: Math.random() * Math.PI * 2,
      c: colors[Math.random() < 0.7 ? 0 : Math.random() < 0.7 ? 1 : 2],
    }));
  };
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const frame = (t: number) => {
    if (visible && w) {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        if (!still) {
          d.y -= d.v;
          if (d.y < -4) d.y = h + 4;
        }
        const a = 0.25 + 0.75 * Math.abs(Math.sin(d.p + t / 900));
        ctx.fillStyle = `rgba(${d.c},${a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!still) requestAnimationFrame(frame);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  requestAnimationFrame(frame);
}
