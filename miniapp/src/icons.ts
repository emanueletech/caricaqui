// Line icons (24×24, drawn with currentColor) used instead of emoji, which render differently on
// every platform and are never centred in the icon squares.
const P = {
  map: '<path d="M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  bolt: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" fill="currentColor"/>',
  coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5c0 1.2 1 1.3 1 2.5M12 3.5c0 1.2 1 1.3 1 2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>',
  navigate: '<path d="M3.5 11 20.5 3.5 13 20.5l-2-7.5z"/>',
  alert: '<path d="M10.3 4 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 17v.01"/>',
  chart: '<path d="M5 20v-9M12 20V5M19 20v-6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.3a6.5 6.5 0 0 1 3.5 5.7"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  star: '<path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z" fill="currentColor"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  bug: '<path d="M8 10h8v4a4 4 0 0 1-8 0z"/><path d="M9.5 10V8.5a2.5 2.5 0 0 1 5 0V10M4 13.5h4M16 13.5h4M5 8.5l3 2M19 8.5l-3 2M5 19l3-2M19 19l-3-2"/>',
  bulb: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  half: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  car: '<path d="M5 16.5V12l1.8-4.4A2 2 0 0 1 8.7 6.3h6.6a2 2 0 0 1 1.9 1.3L19 12v4.5zM5 12h14"/><path d="M7 16.5V19M17 16.5V19"/><circle cx="8.5" cy="14.3" r=".4"/><circle cx="15.5" cy="14.3" r=".4"/>',
  starCircle: '<g transform="translate(12 12) scale(1.3) translate(-12 -12)"><circle cx="12" cy="12" r="8.5" fill="#fff" stroke="none"/><path d="m12 7.4 1.5 3 3.2.5-2.3 2.2.5 3.2-2.9-1.5-2.9 1.5.5-3.2-2.3-2.2 3.2-.5z" fill="#f5a623" stroke="#f5a623" stroke-width="1.3"/></g>',
};

export type IconName = keyof typeof P;

export const icon = (name: IconName, cls = 'i') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

const STAR = 'm11 3.5 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8z';

/**
 * A rounded gold star; bigger amounts get `copies` more stars fanned out behind it, each one
 * cut off from the next by a thin line in the card colour, like Telegram's Stars picker.
 */
export function goldStar(copies = 0, cls = 'gold-star'): string {
  const step = 3.6;
  const layer = (dx: number, front: boolean) =>
    `<g transform="translate(${dx} 0) rotate(-12 11 12)"><path d="${STAR}" style="stroke:var(--section)" stroke-width="5.4" stroke-linejoin="round"/>` +
    `<path d="${STAR}" fill="url(#gold)" stroke="url(#gold)" stroke-width="2.8" stroke-linejoin="round"${front ? '' : ' opacity=".9"'}/></g>`;
  const back = Array.from({ length: copies }, (_, k) => layer((copies - k) * step, false)).join('');
  return `<svg class="${cls}" viewBox="-1 0 ${25 + copies * step} 24" aria-hidden="true"><defs><linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#f5a623"/></linearGradient></defs>${back}${layer(0, true)}</svg>`;
}
