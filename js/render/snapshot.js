// Image instantanée du terrain : sert au rendu (interpolé) et aux ralentis.
import { mainPermise } from '../sim/keeper.js';
import { LIGNE_Z, sens } from '../sim/banc.js';
import { ballonVu } from './ballon-vu.js';
import { manquera } from './arret-prevu.js';

export const N_ACTORS = 23;          // 22 joueurs + arbitre
export const STRIDE = 21;
export const F = { X: 0, Z: 1, FACING: 2, PHASE: 3, SPEED: 4, ACTION: 5, T: 6, DUR: 7, AX: 8, AZ: 9, AY: 10, SIDE: 11, DIVEY: 12, ON: 13, TRAP: 14, CONTACT: 15, PREP: 16, PREPT: 17, PIED: 18, FORME: 19, APPEL: 20, MARQUE: 11 };
// PIED : secondes avant que le pied touche le ballon (conduite.js), ou temps écoulé depuis, en négatif.
// FORME : réserve de course, de 0 (vidé) à 1.
// MARQUE (à la place de SIDE, qui ne sert qu'aux gardiens) : 1 quand il marque le porteur, de face.
// APPEL : partenaire commandé, temps depuis l'ordre (s), 0 sinon ; négatif quand on lui demande de venir. Pour un gardien : 1 s'il peut prendre le ballon à la main, 0,5 s'il est battu ou va le manquer de peu (arret-prevu.js), -1 quand c'est lui qui va le frapper du pied.
export const BALL_AT = N_ACTORS * STRIDE;
// À la suite : l'énergie des 22 joueurs, puis la scène d'un changement : deux acteurs de plus, celui qui sort (23) et le quatrième
// arbitre (24), l'emplacement de celui qui entre (-1 : pas de scène), et jusqu'où les deux mains se tendent l'une vers l'autre (0 à 1).
export const N_TOUS = N_ACTORS + 2, SORTANT = 23, QUATRIEME = 24;
export const ENERGIE_AT = BALL_AT + 7, SCENE_AT = ENERGIE_AT + 22 + 2 * STRIDE;
// Enfin, le geste d'arrêt des deux gardiens (parades.js).
export const GESTE_AT = SCENE_AT + 2, FRAME_SIZE = GESTE_AT + 2;
export const placeDe = (i) => (i < N_ACTORS ? i * STRIDE : ENERGIE_AT + 22 + (i - N_ACTORS) * STRIDE);

// Gardien, ballon au pied : il tire la sortie de but, le coup franc ou le penalty, ou bien il l'a dans les pieds en plein jeu.
const vaFrapper = (m, i) => (m.phase === 'setpiece' ? m.sp.taker === i && m.sp.type !== 'throwin' : m.phase === 'play' && m.owner === i && m.holder !== i);

export function captureFrame(m, out, off = 0) {
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    const k = off + i * STRIDE;
    out[k] = p.x; out[k + 1] = p.z; out[k + 2] = p.facing; out[k + 3] = p.phase;
    out[k + 4] = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
    out[k + 5] = p.action; out[k + 6] = p.actionT; out[k + 7] = p.actionDur;
    out[k + 8] = p.actionX; out[k + 9] = p.actionZ; out[k + 10] = p.actionY;
    out[k + 11] = i % 11 === 0 ? p.gk.diveSide : m.time - p.marque < 0.1 ? 1 : 0; out[k + 12] = p.gk.diveY; out[k + 13] = p.sentOff ? 0 : 1;
    out[k + 14] = p.trapT;
    out[k + 15] = p.contact; out[k + 16] = p.prep; out[k + 17] = p.prepT;
    out[k + 18] = p.piedT > 0 ? p.piedT : -Math.min(1, p.piedAge); out[k + 19] = p.stamina;
    out[k + 20] = i % 11 === 0 ? (vaFrapper(m, i) ? -1 : m.holder < 0 && m.owner < 0 && mainPermise(m, p) ? (m.time - p.gk.battu < 1 || manquera(m, p) ? 0.5 : 1) : 0) : !p.ai.ordre ? 0 : (p.ai.ordre === 'vient' ? -1 : 1) * Math.max(0.01, p.ai.ordreT);
  }
  const r = m.ref, k = off + 22 * STRIDE;
  out[k] = r.x; out[k + 1] = r.z; out[k + 2] = r.facing; out[k + 3] = r.phase;
  out[k + 4] = Math.sqrt(r.vx * r.vx + r.vz * r.vz);
  out[k + 5] = 0; out[k + 6] = r.signalT; out[k + 7] = 1.8; out[k + 8] = r.card;
  out[k + 9] = r.signal ? 1 : 0; out[k + 10] = 0; out[k + 11] = 0; out[k + 12] = 0; out[k + 13] = m.atelier ? 0 : 1; out[k + 14] = 0;
  out[k + 15] = 0; out[k + 16] = 0; out[k + 17] = 0; out[k + 18] = -1; out[k + 19] = 1; out[k + 20] = 0;
  const b = m.ball, v = ballonVu(m), q = off + BALL_AT;
  out[q] = v.x; out[q + 1] = b.y; out[q + 2] = v.z;
  out[q + 3] = v.vx; out[q + 4] = b.vy; out[q + 5] = v.vz; out[q + 6] = b.netHit.seq;
  for (let i = 0; i < 22; i++) out[off + ENERGIE_AT + i] = m.players[i].energie;
  const s = m.sortant, e = off + SCENE_AT;
  out[e] = s ? s.pid : -1; out[e + 1] = s ? s.tape : 0;
  for (const t of [0, 1]) out[off + GESTE_AT + t] = m.players[t * 11].gk.geste;
  for (const i of [SORTANT, QUATRIEME]) {
    const a = off + placeDe(i);
    out.fill(0, a, a + STRIDE); out[a + 18] = -1; out[a + 19] = 1;
    if (!s) continue;
    out[a + 13] = 1;
    if (i === SORTANT) { out[a] = s.x; out[a + 1] = s.z; out[a + 2] = s.facing; out[a + 3] = s.phase; out[a + 4] = s.v; out[a + 19] = 0.3; }
    else { out[a] = s.x0 + sens(s.pid) * 1.9; out[a + 1] = LIGNE_Z - 0.7; out[a + 2] = Math.PI / 2; }
  }
}

const TAU = Math.PI * 2;

// Interpolation entre deux images (évite les saccades sur les écrans rapides).
export function lerpFrame(a, ao, b, bo, t, out) {
  for (let i = 0; i < N_TOUS; i++) {
    const k = placeDe(i);
    for (let j = 0; j < STRIDE; j++) out[k + j] = b[bo + k + j];
    const dx = b[bo + k] - a[ao + k], dz = b[bo + k + 1] - a[ao + k + 1];
    if (dx * dx + dz * dz < 4) {
      out[k] = a[ao + k] + dx * t;
      out[k + 1] = a[ao + k + 1] + dz * t;
      let df = b[bo + k + 2] - a[ao + k + 2];
      if (df > Math.PI) df -= TAU; else if (df < -Math.PI) df += TAU;
      out[k + 2] = a[ao + k + 2] + df * t;
      const dp = b[bo + k + 3] - a[ao + k + 3];
      if (Math.abs(dp) < 2) out[k + 3] = a[ao + k + 3] + dp * t;
      const dc = b[bo + k + 18] - a[ao + k + 18];
      if (Math.abs(dc) < 0.03) out[k + 18] = a[ao + k + 18] + dc * t;
      if (a[ao + k + 5] === b[bo + k + 5]) out[k + 6] = a[ao + k + 6] + (b[bo + k + 6] - a[ao + k + 6]) * t;
    }
  }
  const q = BALL_AT;
  for (let j = 0; j < 7 + 22; j++) out[q + j] = b[bo + q + j];      // le ballon, puis l'énergie
  for (let j = SCENE_AT; j < FRAME_SIZE; j++) out[j] = b[bo + j];
  const dx = b[bo + q] - a[ao + q], dz = b[bo + q + 2] - a[ao + q + 2];
  if (dx * dx + dz * dz < 9) {
    out[q] = a[ao + q] + dx * t;
    out[q + 1] = a[ao + q + 1] + (b[bo + q + 1] - a[ao + q + 1]) * t;
    out[q + 2] = a[ao + q + 2] + dz * t;
  }
}

// Mémoire circulaire des dernières secondes pour le ralenti.
export class ReplayBuffer {
  constructor(seconds = 12) {
    this.size = seconds * 60;
    this.data = new Float32Array(this.size * FRAME_SIZE);
    this.count = 0;
  }
  clear() { this.count = 0; }
  push(m) {
    captureFrame(m, this.data, (this.count % this.size) * FRAME_SIZE);
    this.count++;
  }
  // Lit l'image d'index absolu (fractionnaire) dans `out`.
  read(index, out) {
    const lo = Math.max(0, this.count - this.size + 1);
    const i = Math.min(Math.max(index, lo), this.count - 1);
    const a = Math.floor(i), b = Math.min(a + 1, this.count - 1);
    lerpFrame(this.data, (a % this.size) * FRAME_SIZE, this.data, (b % this.size) * FRAME_SIZE, i - a, out);
  }
}
