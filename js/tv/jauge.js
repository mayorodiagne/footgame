// Jauge de puissance, près du joueur : trois formes, trois mots, trois pictogrammes.
//   PASSE  : pastille de chevrons ; TIR : coin qui s'épaissit, avec ses zones faible, idéale et trop fort ;
//   CENTRE : arc que parcourt le ballon.
// Elle montre la force exacte du geste, et reste en place 0,4 s après la frappe.
import { FAIBLE, TROP } from '../sim/actions.js';

export const L = 156, H = 46;
const FORMES = { pass: 'PASSE', shoot: 'TIR', lob: 'CENTRE' };
const TEINTES = { pass: '#6fe39a', shoot: '#ffd400', lob: '#7cc4ff' };
const X0 = 32, X1 = L - 10, BAS = H - 9;

export function motTir(power) { return power < FAIBLE ? 'faible' : power <= 0.62 ? 'placé' : power <= TROP ? 'puissant' : 'TROP FORT !'; }

export class Jauge {
  constructor(parent, index) {
    this.el = document.createElement('canvas');
    this.el.className = 'gauge';
    this.el.style.visibility = 'hidden';
    parent.appendChild(this.el);
    this.g = this.el.getContext('2d');
    this.index = index;
    this.ratio = 0;
    this.place = -1;
    this.x = 0; this.y = 0;
    this.visible = false;
    this.vu = '';
  }

  cacher() {
    if (!this.visible) return;
    this.visible = false; this.place = -1; this.vu = '';
    this.el.style.visibility = 'hidden';
  }

  // type : pass, shoot, lob ; `nom` : mot et précision ; `partie` : le ballon est frappé.
  dessiner(type, mot, detail, power, partie, t) {
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    if (ratio !== this.ratio) {
      this.ratio = ratio;
      this.el.width = L * ratio; this.el.height = H * ratio;
      this.vu = '';
    }
    const trop = type === 'shoot' && power > TROP, bat = trop && Math.floor(t * 9) % 2 === 0;
    const cle = `${type}|${mot}|${detail}|${power.toFixed(3)}|${partie}|${bat}`;
    if (!this.visible) { this.visible = true; this.el.style.visibility = 'visible'; }
    if (cle === this.vu) return;
    this.vu = cle;
    this.el.dataset.type = type; this.el.dataset.power = power.toFixed(4); this.el.dataset.mot = `${mot} ${detail}`.trim();
    const g = this.g;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, L, H);
    g.beginPath(); g.roundRect(1.5, 1.5, L - 3, H - 3, 9);
    g.fillStyle = trop ? 'rgba(96, 8, 14, 0.94)' : 'rgba(7, 12, 26, 0.88)'; g.fill();
    g.lineWidth = trop || partie ? 3 : 1.5;
    g.strokeStyle = bat ? '#fff' : trop ? '#ff4b52' : partie ? '#fff' : this.index ? '#22e5ff' : '#ffd400';
    g.stroke();

    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = '800 15px "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", Arial, sans-serif';
    g.fillStyle = '#fff';
    const titre = trop ? detail : mot;
    g.fillText(titre, X0, 17);
    const suite = trop ? '' : detail;
    if (suite) {
      const w = g.measureText(titre).width + 7;
      g.font = '600 13px "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", Arial, sans-serif';
      g.fillStyle = TEINTES[type];
      g.fillText(suite, X0 + w, 17, X1 - X0 - w);
    }
    this[type](g, power, trop);
  }

  // Chevrons qui s'allument l'un après l'autre.
  pass(g, power) {
    g.strokeStyle = TEINTES.pass; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(9, 15); g.lineTo(23, 15); g.moveTo(17, 9); g.lineTo(23, 15); g.lineTo(17, 21); g.stroke();
    const n = 9, pas = (X1 - X0) / n, y = BAS - 6;
    for (let i = 0; i < n; i++) {
      const plein = Math.max(0, Math.min(1, power * n - i)), x = X0 + i * pas;
      g.beginPath();
      g.moveTo(x, y - 6); g.lineTo(x + pas - 6, y - 6); g.lineTo(x + pas - 1, y); g.lineTo(x + pas - 6, y + 6); g.lineTo(x, y + 6); g.lineTo(x + 5, y); g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fill();
      if (plein > 0) { g.save(); g.clip(); g.fillStyle = TEINTES.pass; g.fillRect(x, y - 7, plein * (pas - 1), 14); g.restore(); }
    }
  }

  // Coin : plus on appuie, plus il est haut. Deux traits séparent les trois zones.
  shoot(g, power, trop) {
    g.strokeStyle = trop ? '#fff' : TEINTES.shoot; g.lineWidth = 2.2;
    g.beginPath(); g.arc(16, 15, 6.5, 0, Math.PI * 2); g.moveTo(16, 5); g.lineTo(16, 11); g.moveTo(16, 19); g.lineTo(16, 25); g.moveTo(6, 15); g.lineTo(12, 15); g.moveTo(20, 15); g.lineTo(26, 15); g.stroke();
    const l = X1 - X0, haut = (k) => 4 + 13 * k;
    const coin = (a, b, couleur) => {
      g.beginPath(); g.moveTo(X0 + a * l, BAS); g.lineTo(X0 + a * l, BAS - haut(a)); g.lineTo(X0 + b * l, BAS - haut(b)); g.lineTo(X0 + b * l, BAS); g.closePath();
      g.fillStyle = couleur; g.fill();
    };
    for (const [a, b, vif, pale] of [[0, FAIBLE, '#b9c4d6', 'rgba(185,196,214,0.26)'], [FAIBLE, TROP, '#46e38a', 'rgba(70,227,138,0.26)'], [TROP, 1, '#ff3b42', 'rgba(255,59,66,0.42)']]) {
      coin(a, b, pale);
      if (power > a) coin(a, Math.min(b, power), vif);
    }
    g.fillStyle = '#fff';
    for (const k of [FAIBLE, TROP]) g.fillRect(X0 + k * l - 1, BAS - haut(k) - 3, 2, haut(k) + 6);
    const x = X0 + power * l;
    g.beginPath(); g.moveTo(x, BAS + 1); g.lineTo(x - 5, BAS + 7); g.lineTo(x + 5, BAS + 7); g.closePath(); g.fill();
  }

  // Arc : le ballon avance sur la trajectoire.
  lob(g, power) {
    g.strokeStyle = TEINTES.lob; g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(8, 22); g.quadraticCurveTo(15, 2, 23, 18); g.moveTo(17, 17); g.lineTo(23, 19); g.lineTo(25, 13); g.stroke();
    const l = X1 - X0, y = (k) => BAS + 2 - 4 * 13 * k * (1 - k), n = 26;
    for (const [fin, couleur, e] of [[1, 'rgba(255,255,255,0.25)', 4], [power, TEINTES.lob, 5]]) {
      g.beginPath(); g.moveTo(X0, y(0));
      for (let i = 1; i <= n; i++) { const k = fin * i / n; g.lineTo(X0 + k * l, y(k)); }
      g.strokeStyle = couleur; g.lineWidth = e; g.stroke();
    }
    g.beginPath(); g.arc(X0 + power * l, y(power), 5.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
    g.lineWidth = 1.5; g.strokeStyle = '#0a1228'; g.stroke();
  }

  // Meilleure place autour du joueur : jamais sur le ballon, le receveur, le but ou l'autre jauge.
  // J : { x, haut, bas } du joueur à l'écran, `sens` : côté où il joue ; gene : rectangles [gauche, haut, droite, bas, poids].
  placer(J, gene, W, Ht) {
    const c = L / 2, demi = Math.max(16, (J.bas - J.haut) * 0.3), milieu = (J.haut + J.bas) / 2 - H / 2;
    const P = this.places ??= new Float32Array(24);
    P[0] = J.x; P[1] = J.bas + 14;
    P[2] = J.x + demi + 12 + c; P[3] = milieu;
    P[4] = J.x - demi - 12 - c; P[5] = milieu;
    P[6] = J.x + demi + 12 + c; P[7] = J.bas + 6;
    P[8] = J.x - demi - 12 - c; P[9] = J.bas + 6;
    P[10] = J.x + demi + 12 + c; P[11] = J.haut - H;
    P[12] = J.x - demi - 12 - c; P[13] = J.haut - H;
    P[14] = J.x; P[15] = J.haut - H - 44;
    P[16] = J.x; P[17] = J.bas + 64;
    P[18] = J.x + demi + 70 + c; P[19] = milieu;
    P[20] = J.x - demi - 70 - c; P[21] = milieu;
    P[22] = J.x; P[23] = J.haut - H - 104;
    let meilleur = -1, cout = 1e9, bx = 0, by = 0;
    for (let i = 0; i < 12; i++) {
      const x = Math.min(W - c - 6, Math.max(c + 6, P[i * 2])), y = Math.min(Ht - H - 6, Math.max(6, P[i * 2 + 1]));
      let k = i * 0.6 + (Math.abs(x - P[i * 2]) + Math.abs(y - P[i * 2 + 1])) * 0.05 - (i === this.place ? 3 : 0) + (J.sens * (x - J.x) > 20 ? 9 : 0);
      for (const r of gene) {
        const w = Math.min(x + c, r[2]) - Math.max(x - c, r[0]), h = Math.min(y + H, r[3]) - Math.max(y, r[1]);
        if (w > 0 && h > 0) k += r[4] * (0.3 + (w * h) / (L * H));
      }
      if (k < cout) { cout = k; meilleur = i; bx = x; by = y; }
    }
    this.place = meilleur; this.x = bx; this.y = by;
  }
}
