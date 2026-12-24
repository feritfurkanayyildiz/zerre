// The fixed 256 colours of the screen: sixteen hues with sixteen brightness steps each, computed in OKLCH.
const HUES = [0, 25, 50, 72, 98, 122, 145, 178, 205, 235, 262, 283, 303, 328, 355, 58], CHROMA = [0, 0.21, 0.18, 0.165, 0.17, 0.2, 0.19, 0.125, 0.13, 0.16, 0.2, 0.2, 0.21, 0.23, 0.2, 0.085];
let made = null;
export function palette() {
  if (made) return made; const out = new Uint8Array(1024);
  for (let h = 0; h < 16; h++) for (let s = 0; s < 16; s++) {
    const t = s / 15, L = h === 0 ? t : 0.12 + 0.85 * t, C = CHROMA[h] * Math.min(1, 2.6 * t + 0.25) * (t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 1.5 * 0.72 : 1), a = C * Math.cos(HUES[h] * Math.PI / 180), b = C * Math.sin(HUES[h] * Math.PI / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, q = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * q, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * q, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * q];
    rgb.forEach((v, i) => { v = Math.max(0, Math.min(1, v)); out[(h * 16 + s) * 4 + i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); }); out[(h * 16 + s) * 4 + 3] = 255;
  }
  return (made = out);
}
