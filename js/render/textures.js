// Textures dessinées dans des canvas (aucune image externe).
import * as THREE from '../../vendor/three.module.js';
import { HALF_L, HALF_W, BOX_DEPTH, BOX_HALF_W, SIX_DEPTH, SIX_HALF_W, SPOT_DIST, CIRCLE_R } from '../sim/constants.js';

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(c, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

// Pelouse : bandes de tonte, usure et lignes réglementaires.
// Brins d'herbe vus de dessus : une hauteur, répétée tous les 2,2 m ; la pelouse la colore et l'éclaire.
export function grassTexture() {
  const N = 512, c = canvas(N, N), g = c.getContext('2d');
  g.fillStyle = '#6e6e6e'; g.fillRect(0, 0, N, N);
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.lineCap = 'round';
  for (let i = 0; i < 26000; i++) {
    const x = rnd() * N, y = rnd() * N, l = 3 + rnd() * 9, a = -Math.PI / 2 + (rnd() - 0.5) * 1.7, v = Math.round(50 + (i / 26000) * 110 + rnd() * 70);
    g.strokeStyle = `rgba(${v},${v},${v},0.75)`; g.lineWidth = 0.7 + rnd() * 1.1;
    // Les brins qui dépassent d'un bord reviennent de l'autre : la répétition ne se voit pas.
    for (const dx of x + 12 > N ? [0, -N] : x < 12 ? [0, N] : [0]) for (const dy of y < 14 ? [0, N] : y + 14 > N ? [0, -N] : [0]) {
      g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l); g.stroke();
    }
  }
  const t = canvasTexture(c, 16);
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function flagCanvas(code, w = 192, h = 128) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  drawFlag(g, code, 0, 0, w, h);
  return c;
}

export function drawFlag(g, code, x, y, w, h) {
  const cols = code === 'SEN' ? ['#00853f', '#fdef42', '#e31b23'] : ['#0055a4', '#ffffff', '#ef4135'];
  for (let i = 0; i < 3; i++) { g.fillStyle = cols[i]; g.fillRect(x + (w / 3) * i, y, w / 3 + 0.5, h); }
  if (code === 'SEN') star(g, x + w / 2, y + h / 2, h * 0.2, '#00853f');
}

export function star(g, cx, cy, r, color) {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

// Panneaux publicitaires aux marques inventées.
export const BRANDS = [
  ['BAOBAB TÉLÉCOM', '#0b5d3b', '#ffffff'], ['MISTRAL ASSURANCES', '#102a63', '#ffd24a'],
  ['KORA ÉNERGIE', '#f2a900', '#1b1b1b'], ['LUMIÈRE BOULANGERIE', '#fff3d6', '#7a3b12'],
  ['TÉRANGA VOYAGES', '#b3202a', '#ffffff'], ['VOLTARIS AUTO', '#111318', '#35e0d0'],
  ['GAZELLE LIMONADE', '#e8f5ff', '#0a6fb8'], ['PIXEL & PALMIER', '#5b1f86', '#ffffff'],
];

export function adTexture(offset = 0) {
  const c = canvas(4096, 128);
  const g = c.getContext('2d');
  const n = 4, w = c.width / n;
  for (let i = 0; i < n; i++) {
    const [name, bg, fg] = BRANDS[(i + offset) % BRANDS.length];
    g.fillStyle = bg; g.fillRect(i * w, 0, w, 128);
    g.fillStyle = fg;
    g.font = 'bold 78px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, i * w + w / 2, 68, w - 60);
  }
  const t = canvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function numberTexture(number, color) {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  g.font = 'bold 50px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(String(number), 32, 35);
  return canvasTexture(c, 4);
}

export function ballTexture() {
  const c = canvas(256, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#17181c';
  const spots = [[20, 30], [84, 30], [148, 30], [212, 30], [52, 64], [116, 64], [180, 64], [244, 64], [20, 98], [84, 98], [148, 98], [212, 98]];
  for (const [x, y] of spots) {
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      g.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13);
    }
    g.fill();
  }
  g.fillRect(0, 0, 256, 7); g.fillRect(0, 121, 256, 7);
  return canvasTexture(c);
}

export function radialTexture(inner, outer, size = 64) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export function tifoTexture(code) {
  const c = canvas(1024, 384);
  const g = c.getContext('2d');
  drawFlag(g, code, 0, 0, 1024, 384);
  g.font = 'bold 104px Impact, "Arial Black", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 16; g.strokeStyle = '#111';
  const text = code === 'SEN' ? 'ICI, LES LIONS !' : 'DEBOUT LES COQS !';
  g.strokeText(text, 512, 320, 980);
  g.fillStyle = '#fff';
  g.fillText(text, 512, 320, 980);
  return canvasTexture(c, 4);
}
