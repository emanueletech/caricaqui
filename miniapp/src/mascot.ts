// The brand mascot, animated (it floats, blinks and charges), over a field of drifting sparkles.
import source from '../../brand/mascot.svg?raw';

/** brand/mascot.svg without its square background, with hooks for the CSS animations. */
export const MASCOT_SVG = source
  .replace('viewBox="0 0 1024 1024"', 'viewBox="240 150 660 800" aria-hidden="true"')
  .replace(/<rect width="1024" height="1024" fill="url\(#bgl?\)"\/>/g, '')
  .replace(/<g fill="none" stroke="#fff" stroke-opacity="\.08"[^]*?<\/g>/, '')
  .replace('<ellipse cx="430" cy="450"', '<g class="m-eyes"><ellipse cx="430" cy="450"')
  .replace('<circle cx="604" cy="479" r="6" fill="#fff" opacity=".55"/>', '$&</g>')
  .replace(/<rect x="(458|495|532)" y="654"/g, '<rect class="m-bar" x="$1" y="654"');

/** A mascot that bounces when tapped. */
export function mascot(cls = ''): HTMLElement {
  const box = document.createElement('div');
  box.className = `mascot ${cls}`.trim();
  box.innerHTML = MASCOT_SVG;
  box.addEventListener('click', () => {
    box.classList.remove('hop');
    void box.offsetWidth; // restart the animation
    box.classList.add('hop');
    window.Telegram?.WebApp.HapticFeedback?.notificationOccurred('success');
  });
  return box;
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
