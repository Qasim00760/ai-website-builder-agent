// Color helpers: contrast checks and small fixes so text on the chosen colors stays readable.

export function parseHex(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export const toHex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export function normalizeHex(hex) {
  const rgb = parseHex(hex);
  return rgb ? toHex(rgb) : null;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(parseHex(a));
  const lb = luminance(parseHex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Mix two colors; amount 0 keeps a, 1 gives b. */
export function mix(a, b, amount) {
  const x = parseHex(a);
  const y = parseHex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * amount));
}

/** White or a near black, whichever reads better on the background. */
export function inkOn(bg, dark = '#0f172a') {
  return contrast('#ffffff', bg) >= contrast(dark, bg) ? '#ffffff' : dark;
}

/** Darkens (or lightens) a color until it reaches the contrast target against the background. */
export function reach(color, bg, target) {
  let c = color;
  const towards = luminance(parseHex(bg)) > 0.4 ? '#000000' : '#ffffff';
  for (let i = 0; i < 20 && contrast(c, bg) < target; i += 1) c = mix(c, towards, 0.12);
  return c;
}

export function isLight(color) {
  return luminance(parseHex(color)) > 0.45;
}
