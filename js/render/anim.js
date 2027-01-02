// Machine d'animation : elle lit l'image instantanée et rend une pose par acteur.
//
// Deux parties indépendantes, pour pouvoir changer de personnages sans toucher à la simulation :
//  - `stateOf` choisit l'état (course, contrôle, frappe, tacle…) à partir de l'image ;
//  - les « clips » ci-dessous dessinent la pose de cet état.
// Entre deux états, la pose précédente s'efface en 60 à 200 ms (fondu). Le bas et le haut du corps
// sont deux couches : porter le ballon ou armer une frappe n'arrête pas les jambes de courir.
// `onContact(i, état)` est appelé à l'image où le pied (ou la tête) touche le ballon.
import { ACT } from '../sim/constants.js';
import { strideLength } from '../sim/match.js';
import { GESTE } from '../sim/parades.js';
import { N_ACTORS, STRIDE, BALL_AT, F, GESTE_AT } from './snapshot.js';
import { corps, corpsMarche, elanMarche, force, foulesFigurine, lireFigurine } from './foulee.js';

export const HIP = 0.93;

const LOWER = ['y', 'roll', 'pitch', 'yaw', 'hipL', 'hipR', 'hipLX', 'hipRX', 'kneeL', 'kneeR'];
const UPPER = ['lean', 'nod', 'tete', 'twist', 'shL', 'shR', 'shLX', 'shRX', 'elL', 'elR'];
export const JOINTS = [...LOWER, ...UPPER];
const ANGLES = new Set(['roll', 'pitch', 'yaw']);

export const STATE_NAMES = ['loco', 'ready', 'pass', 'shot', 'lob', 'volley', 'tackle', 'slide', 'fall', 'header', 'skill', 'dive', 'hold', 'throw', 'celebrate', 'deject', 'shoulder', 'claim', 'relance', 'feinte', 'parade'];
const S = Object.fromEntries(STATE_NAMES.map((n, i) => [n, i]));
const OF_ACTION = {
  [ACT.PASS]: S.pass, [ACT.SHOOT]: S.shot, [ACT.LOB]: S.lob, [ACT.VOLLEY]: S.volley, [ACT.TACKLE]: S.tackle, [ACT.SLIDE]: S.slide,
  [ACT.FALL]: S.fall, [ACT.HEADER]: S.header, [ACT.SKILL]: S.skill, [ACT.DIVE]: S.dive, [ACT.HOLD]: S.hold, [ACT.THROW]: S.throw,
  [ACT.CELEBRATE]: S.celebrate, [ACT.DEJECT]: S.deject, [ACT.SHOULDER]: S.shoulder,
  [ACT.CLAIM]: S.claim, [ACT.RELANCE]: S.relance, [ACT.FEINTE]: S.feinte, [ACT.PARADE]: S.parade,
};
// États qui ont une image de contact avec le ballon.
const BALL_STATES = new Set([S.pass, S.shot, S.lob, S.volley, S.header]);
// Durée du fondu à l'entrée de chaque état (s). Court pour les gestes qui doivent se voir de suite.
const FADE = { loco: 0.18, ready: 0.14, pass: 0.07, shot: 0.08, lob: 0.08, volley: 0.07, tackle: 0.07, slide: 0.09, fall: 0.1, header: 0.09, skill: 0.08, dive: 0.06, claim: 0.08, relance: 0.09, feinte: 0.07, parade: 0.05, hold: 0.14, throw: 0.12, celebrate: 0.2, deject: 0.2, shoulder: 0.1 };

// Touche : le ballon est immobile au-dessus du joueur, qui le tient à deux mains avant de le lancer.
export function tientTouche(frame, k, i) {
  const B = BALL_AT, y = frame[B + 1];
  return i < 22 && i % 11 !== 0 && y > 2 && y < 2.1 && !frame[B + 3] && !frame[B + 4] && !frame[B + 5]
    && Math.hypot(frame[k + F.X] - frame[B], frame[k + F.Z] - frame[B + 2]) < 0.4;
}

export function stateOf(frame, k, i) {
  const state = OF_ACTION[frame[k + F.ACTION]];
  if (state !== undefined) return state;
  if (i < 22 && i % 11 === 0 && frame[k + F.SPEED] < 2 && frame[k + F.APPEL] >= 0) return S.ready;    // gardien sur ses appuis ; ballon au pied, il se tient comme un tireur
  if (tientTouche(frame, k, i)) return S.throw;
  return S.loco;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, w) => a + (b - a) * w;
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

// ---------------------------------------------------------------- Clips
// Course : la foulée de foulee.js, à la longueur de pas de la simulation pour que les appuis ne glissent pas.
const TABLES = foulesFigurine(strideLength, { cuisse: 0.45, tibia: 0.435, semelle: 0.045, haut: HIP - 0.03 }), CORPS = {}, MARCHE = {};
function locomotion(s, c) {
  const { speed } = c, run = Math.min(1, speed / 0.8), f = c.phase / (Math.PI * 2) - 0.27, k = force(speed);
  const souffle = Math.sin(c.time * 1.9 + c.i), poids = Math.sin(c.time * 0.75 + c.i * 2.1);
  lireFigurine(TABLES, Math.max(speed, 0.9), f, s);
  corps(((f % 1) + 1) % 1, 0.3, k, CORPS);
  // Au pas, le corps et les bras sont ceux de la marche ; entre 1,9 et 2,7 m/s, il passe au trot.
  const pas = 1 - clamp01((speed - 1.9) / 0.8);
  if (pas > 0) { corpsMarche(((f % 1) + 1) % 1, 0.6, elanMarche(speed), MARCHE); for (const q in CORPS) CORPS[q] = mix(CORPS[q], MARCHE[q], pas); }
  // Arrêté : une jambe porte, l'autre se repose ; il respire et change d'appui.
  const arret = 1 - run;
  s.hipL = mix(s.hipL, 0.08 + 0.09 * Math.max(0, poids), arret); s.kneeL = mix(s.kneeL, -0.12 - 0.2 * Math.max(0, poids), arret);
  s.hipR = mix(s.hipR, 0.04 + 0.09 * Math.max(0, -poids), arret); s.kneeR = mix(s.kneeR, -0.1 - 0.2 * Math.max(0, -poids), arret);
  s.y = mix(s.y + 0.03, HIP - 0.006, arret);
  s.pitch = 0; s.yaw = 0; s.nod = c.bas * 0.8; s.tete = -c.regard;
  s.roll = c.couche + 0.02 * poids * arret;
  s.hipLX = 0.02 - 0.05 * arret; s.hipRX = -0.02 + 0.05 * arret;
  // Bras : presque tendus au pas, pliés et amples à la course, l'extérieur ouvert dans le virage.
  const ouvert = Math.abs(c.couche) * 0.9;
  s.shL = mix(0.04, CORPS.brasG, run); s.shR = mix(0.02, CORPS.brasD, run);
  s.elL = mix(0.28 + 0.03 * souffle, CORPS.coudeG, run); s.elR = mix(0.28 + 0.03 * souffle, CORPS.coudeD, run);
  s.shLX = -mix(0.13 + 0.02 * souffle, CORPS.ecartG, run) - ouvert; s.shRX = mix(0.13 + 0.02 * souffle, CORPS.ecartD, run) + ouvert;
  // Le buste se penche avec la vitesse, et selon qu'on accélère ou qu'on freine ; les épaules répondent aux hanches.
  s.lean = mix(0.05 + 0.012 * souffle, (CORPS.buste + CORPS.tangage) / 2, run) + c.push * 0.026;
  s.twist = CORPS.epaules * run - c.tourne * 0.045;
}

function ready(s) {
  s.y = HIP - 0.12; s.hipLX = 0.18; s.hipRX = -0.18; s.hipL += 0.25; s.hipR += 0.25;
  s.kneeL -= 0.45; s.kneeR -= 0.45; s.shLX = -0.55; s.shRX = 0.55; s.shL = 0.35; s.shR = 0.35; s.elL = 0.9; s.elR = 0.9; s.lean = 0.22;
}

// Contrôle : le pied intérieur va au ballon, buste en retrait, bras écartés.
function trap(s, c) {
  const w = Math.sin(Math.PI * Math.min(1, c.trap / 0.24));
  s.hipR += (0.6 - s.hipR) * w; s.kneeR += (-0.35 - s.kneeR) * w; s.hipRX -= 0.32 * w;
  s.shLX -= 0.55 * w; s.shRX += 0.55 * w; s.lean -= 0.14 * w; s.nod += 0.3 * w; s.y -= 0.06 * w;
}

// Frappe armée dès l'appui : bras écartés, jambe qui recule, sans arrêter la course.
function armed(s, c) {
  const w = clamp01(0.45 + c.prepT / 0.3);
  if (c.ballY > 1.2) {
    // Ballon en l'air : on prend ses appuis pour sauter, bras écartés, les yeux sur le ballon.
    s.y -= 0.13 * w; s.kneeL -= 0.55 * w; s.kneeR -= 0.55 * w; s.hipL += 0.3 * w; s.hipR += 0.3 * w;
    s.shL = mix(s.shL, -0.5, w); s.shR = mix(s.shR, -0.5, w); s.shLX -= 0.3 * w; s.shRX += 0.3 * w;
    s.nod -= 0.28 * w; s.lean += 0.1 * w;
    return;
  }
  const big = c.prep === 2 ? 1 : c.prep === 3 ? 0.85 : 0.6;
  s.shLX -= 0.5 * big * w; s.shRX += 0.3 * big * w; s.shL += 0.35 * big * w; s.shR -= 0.35 * big * w;
  s.lean += 0.08 * w; s.nod += 0.22 * w; s.twist += 0.16 * big * w;
  const still = 1 - clamp01(c.speed / 4);
  s.hipR = mix(s.hipR, -0.55 * big, w * (0.35 + 0.65 * still));
  s.kneeR = mix(s.kneeR, -0.9 * big, w * (0.35 + 0.65 * still));
}

// Frappe au pied. Avant le contact : la jambe part en arrière puis revient ; au contact : le pied
// est sur le ballon, un peu devant ; après : elle monte dans l'axe puis se repose.
function kick(s, c, kind) {
  const big = kind === 'pass' ? 0.6 : kind === 'lob' ? 0.85 : 1;
  const contact = c.contact || 0.1;
  const u = clamp01(c.t / contact);
  const v = clamp01((c.t - contact) / Math.max(0.05, c.dur - contact));
  let hip, knee;
  if (c.t < contact) {
    // Jambe déjà armée pendant l'appui : elle repart directement vers le ballon.
    if (c.hipNow < -0.25) { hip = mix(c.hipNow, 0.45, ease(u)); knee = mix(c.kneeNow, -0.15, ease(u)); }
    else {
      hip = u < 0.55 ? mix(c.hipNow, -0.75 * big, ease(u / 0.55)) : mix(-0.75 * big, 0.45, ease((u - 0.55) / 0.45));
      knee = u < 0.55 ? mix(c.kneeNow, -1.45 * big, ease(u / 0.55)) : mix(-1.45 * big, -0.15, ease((u - 0.55) / 0.45));
    }
  } else {
    const top = kind === 'pass' ? 0.8 : kind === 'lob' ? 1.05 : 1.55;
    hip = v < 0.35 ? mix(0.45, top, ease(v / 0.35)) : mix(top, 0.05, ease((v - 0.35) / 0.65));
    knee = v < 0.35 ? -0.1 : mix(-0.1, -0.2, v);
  }
  const bump = c.t < contact ? ease(u) : 1 - ease(clamp01((v - 0.4) / 0.6));
  s.hipR = hip; s.kneeR = knee; s.hipRX = kind === 'pass' ? -0.22 * bump : -0.08 * bump;
  s.hipL = mix(s.hipL, -0.12, bump); s.kneeL = mix(s.kneeL, -0.28, bump);
  s.shLX = -0.12 - 0.85 * big * bump; s.shRX = 0.12 + 0.45 * big * bump;
  s.shL = 0.5 * big * bump; s.shR = -0.6 * big * bump;
  s.twist = 0.28 * big * (c.t < contact ? u : 1 - 2 * v) * bump;
  s.lean = kind === 'lob' ? -0.24 * bump : kind === 'shot' ? 0.16 - 0.2 * ease(v) * bump : 0.1;
  s.nod = 0.25 * (1 - v);
  s.y = HIP - 0.05 * bump;
}

// Feinte : grand geste de frappe, buste engagé, bras écartés ; le pied s'arrête au-dessus du ballon et se repose.
function feinte(s, c) {
  const t = c.t, big = c.ay === 1 ? 1 : 0.75, u = ease(clamp01(t / 0.11)), v = ease(clamp01((t - 0.11) / 0.09)), w = ease(clamp01((t - 0.2) / 0.16)), k = t < 0.2 ? u : 1 - w;
  s.hipR = t < 0.11 ? mix(c.hipNow, -0.95 * big, u) : t < 0.2 ? mix(-0.95 * big, 0.55, v) : mix(0.55, 0.05, w);
  s.kneeR = t < 0.11 ? mix(c.kneeNow, -1.6 * big, u) : t < 0.2 ? mix(-1.6 * big, -0.65, v) : mix(-0.65, -0.15, w);
  s.hipRX = -0.1 * k; s.hipL = mix(s.hipL, -0.12, k); s.kneeL = mix(s.kneeL, -0.42, k);
  s.shLX = -0.12 - 1.05 * big * k; s.shRX = 0.12 + 0.6 * big * k; s.shL = 0.55 * big * k; s.shR = -0.7 * big * k; s.elL = mix(s.elL, 0.35, k); s.elR = mix(s.elR, 0.5, k);
  s.twist = (t < 0.11 ? -0.4 * u : mix(-0.4, 0.3, v) * (1 - w)) * big;
  s.lean = mix(s.lean, 0.3, k); s.nod = 0.3 * k; s.y = HIP - 0.07 * k;
}

function volley(s, c) {
  const contact = c.contact || 0.1;
  const bump = c.t < contact ? ease(clamp01(c.t / contact)) : 1 - ease(clamp01((c.t - contact) / (c.dur - contact)));
  s.hipR = 1.7 * bump; s.kneeR = -0.4 * (1 - clamp01(c.t / c.dur)); s.hipRX = -0.5 * bump;
  s.roll = -0.35 * bump; s.lean = -0.3 * bump; s.shLX = -1.3 * bump; s.shRX = 0.8 * bump;
  s.y = HIP + 0.15 * bump;
}

function header(s, c) {
  const contact = c.contact || 0.1;
  const u = clamp01(c.t / contact), v = clamp01((c.t - contact) / Math.max(0.05, c.dur - contact));
  const jump = c.t < contact ? ease(u) : Math.cos((v * Math.PI) / 2);
  s.y = HIP + jump * (0.42 + c.ay * 0.7);
  s.lean = c.t < contact ? mix(0, -0.35, u) : v < 0.25 ? mix(-0.35, 0.45, v / 0.25) : mix(0.45, 0.08, (v - 0.25) / 0.75);
  s.nod = c.t >= contact && v < 0.35 ? 0.45 : 0;
  s.kneeL = -0.9 * jump; s.kneeR = -0.6 * jump; s.hipL = 0.15 * jump; s.hipR = -0.25 * jump;
  s.shLX = -1.1 * jump; s.shRX = 1.1 * jump; s.shL = 0.4 * jump; s.shR = 0.4 * jump;
}

function tackle(s, c) {
  const t = clamp01(c.t / c.dur);
  const out = c.t < 0.14 ? ease(c.t / 0.14) : 1 - ease(clamp01((t - 0.6) / 0.4));
  s.hipR = 1.15 * out + 0.2; s.kneeR = -0.15; s.hipL = -0.55 * out; s.kneeL = -0.9 * out;
  s.lean = 0.35 * out; s.y = HIP - 0.24 * out; s.shLX = -0.8; s.shRX = 0.8;
}

function slide(s, c) {
  const down = Math.min(1, c.t / 0.14) * (c.t > c.dur - 0.22 ? clamp01((c.dur - c.t) / 0.22) : 1);
  s.pitch = 1.3 * down; s.y = HIP - 0.72 * down;
  s.hipR = 0.35 * down; s.hipL = -0.15 * down; s.kneeR = -0.05; s.kneeL = -1.6 * down;
  s.lean = 0.25 * down; s.shLX = -1.2 * down; s.shRX = 0.9 * down; s.shL = -0.6 * down; s.shR = -0.6 * down; s.roll = 0.25 * down;
}

function fall(s, c) {
  const t = clamp01(c.t / c.dur);
  const down = Math.min(1, t * 3.5) * (t > 0.66 ? Math.max(0, 1 - (t - 0.66) / 0.34) : 1);
  s.pitch = -1.45 * down; s.y = HIP - 0.68 * down;
  s.shL = 2.1 * down; s.shR = 1.8 * down; s.hipL = 0.3 * down; s.hipR = -0.2; s.kneeL = -1.0 * down; s.kneeR = -0.5 * down;
}

// Charge à l'épaule : le corps penche vers l'adversaire, bras du contact collé au flanc.
function shoulder(s, c) {
  const w = Math.sin(Math.PI * clamp01(c.t / c.dur));
  const side = Math.sign(Math.sin(Math.atan2(c.az, c.ax) - c.facing)) || 1;
  s.roll = side * 0.28 * w; s.lean += 0.12 * w;
  if (side > 0) { s.shRX = 0.05; s.elR = 1.4; s.shLX = -0.7 * w; } else { s.shLX = -0.05; s.elL = 1.4; s.shRX = 0.7 * w; }
}

function skill(s, c) {
  const t = clamp01(c.t / c.dur);
  if (c.ay === 3) s.yaw = t * Math.PI * 2;
  const q = Math.sin(t * Math.PI * 4);
  s.hipL = Math.max(0, q) * 0.9; s.hipR = Math.max(0, -q) * 0.9; s.kneeL = -0.4; s.kneeR = -0.4;
  s.hipLX = Math.max(0, q) * 0.3; s.hipRX = -Math.max(0, -q) * 0.3;
  s.shLX = -0.8; s.shRX = 0.8; s.y = HIP - 0.08;
}

/** L'heure annoncée du ballon ne recule pas de plus que cela (s) : s'il ralentit d'un coup, c'est qu'il a été touché, et le corps n'a plus rien à attendre en l'air. */
export const RECUL = 0.06;
/** Quand le corps est au plus haut (s), pour un ballon qui arrive à `quand`. */
export const sommet = (quand, tot = 0.22) => Math.max(tot, Math.min(0.48, quand));
/** Le vol d'un plongeon : où en est l'envol (0 à 1), puis la chute (0 à 1). Le corps est au plus haut quand le ballon arrive (`quand`, s), puis il
 * tombe comme un corps tombe : jamais suspendu, et posé avant de commencer à se relever. `haut` : de combien il tombe (m). */
export function vol(t, dur, quand, haut, tot) {
  const u = (a, b) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); }, haute = sommet(quand, tot), chute = Math.min(1.2 * Math.sqrt(2 * Math.max(haut, 0.08) / 9.81), dur * 0.77 - haute);
  return [u(0.05, haute), u(haute - 0.02, haute + Math.max(chute, 0.2))];
}
/** Dans combien de temps le ballon sera à hauteur du gardien qui plonge ; -1 s'il ne vient pas. */
export function ballonDans(frame, x, z, cap) { const c = Math.cos(cap), n = Math.sin(cap), v = -(frame[BALL_AT + 3] * c + frame[BALL_AT + 5] * n), d = (frame[BALL_AT] - x) * c + (frame[BALL_AT + 2] - z) * n - 0.3; return v < 3 || d < -0.3 ? -1 : Math.max(0, d / v); }

// Plongeon : le corps bascule du côté visé, bras tendus.
function dive(s, c) {
  const t = clamp01(c.t / c.dur);
  const side = c.side * Math.cos(c.facing);
  const e = Math.min(1, c.t / 0.24);
  const [monte, land] = vol(c.t, c.dur, c.quand, Math.min(Math.max(0.28, c.diveY), 1.7) - 0.25, 0.18);
  const up = t > 0.86 ? (t - 0.86) / 0.14 : 0;
  const high = Math.max(0.28, c.diveY);
  if (Math.abs(c.az) > 0.5) {
    s.roll = (side >= 0 ? 1 : -1) * 1.45 * e * (1 - up);
    s.y = HIP + (Math.min(high, 1.7) - HIP) * monte * (1 - land) + (0.25 - HIP) * land * (1 - up);
  } else {
    s.pitch = -1.35 * e * (1 - up);
    s.y = HIP - 0.65 * e * (1 - up);
  }
  s.shL = 3.0 * e; s.shR = 3.0 * e; s.shLX = -0.2; s.shRX = 0.2; s.elL = 0.15; s.elR = 0.15;
  s.hipL = 0.2; s.hipR = -0.25; s.kneeL = -0.35; s.kneeR = -0.55; s.lean = 0;
  uneMain(s, c.geste, side >= 0 ? 1 : -1, e * (1 - up));
}

const BRAS = (s, droite, leve, ecart, coude, w = 1) => { const c = droite ? 'R' : 'L'; s[`sh${c}`] = mix(s[`sh${c}`], leve, w); s[`sh${c}X`] = mix(s[`sh${c}X`], droite ? ecart : -ecart, w); s[`el${c}`] = mix(s[`el${c}`], coude, w); };
const JAMBE = (s, droite, avant, ecart, genou, w = 1) => { const c = droite ? 'R' : 'L'; s[`hip${c}`] = mix(s[`hip${c}`], avant, w); s[`hip${c}X`] = mix(s[`hip${c}X`], droite ? -ecart : ecart, w); s[`knee${c}`] = mix(s[`knee${c}`], genou, w); };
/** Plongeon d'une seule main : celle du bas au ras du sol, celle du dessus en lucarne. L'autre bras s'écarte du ballon. `cote` : +1 à sa droite. */
export function uneMain(s, geste, cote, w) {
  if (geste !== GESTE.BAS && geste !== GESTE.HAUT) return;
  if (geste === GESTE.BAS) BRAS(s, cote < 0, 0.35, 0.5, 0.75, w); else BRAS(s, cote > 0, 0.65, 0.3, 0.9, w);      // en lucarne, c'est le bras du dessous : plié devant lui, il amortit la chute
}

// Gardien debout, pris de près : il se fait grand d'un coup, puis il se reprend. Bras et jambe du côté du ballon d'abord.
function parade(s, c) {
  const cote = c.side * Math.cos(c.facing) >= 0 ? 1 : -1, pres = cote > 0, o = clamp01(c.t / 0.16), k = ease(o) * (1 - ease(clamp01((c.t - c.dur + 0.24) / 0.24))), bas = c.diveY < 0.6, haut = c.diveY > 1.5;
  s.pitch = 0; s.twist = 0; s.yaw = 0;
  if (c.geste === GESTE.PIED) {
    // Appui fléchi, l'autre jambe part au ras du sol ; les bras tiennent l'équilibre.
    s.y = HIP - 0.17 * k; s.roll = -0.16 * cote * k; s.lean = 0.16 * k; s.nod = 0.3 * k;
    JAMBE(s, pres, 0.3, 0.85, -0.12, k); JAMBE(s, !pres, 0.3, 0.1, -0.85, k); BRAS(s, pres, 0.35, 0.75, 0.5, k); BRAS(s, !pres, 0.3, 0.95, 0.45, k);
  } else if (c.geste === GESTE.BLOC) {
    // Un genou vers le sol, l'autre jambe ouverte, bras bas et larges, buste droit.
    s.y = HIP - 0.4 * k; s.roll = 0.08 * cote * k; s.lean = 0.26 * k; s.nod = 0.1 * k;
    JAMBE(s, pres, 0.95, 0.62, -1.15, k); JAMBE(s, !pres, 0.1, 0.16, -1.55, k); BRAS(s, pres, 0.4, 0.85, 0.25, k); BRAS(s, !pres, 0.4, 0.8, 0.25, k);
  } else {
    // Le gardien de handball : bras et jambes en étoile, tout le côté fermé.
    s.y = HIP - (bas ? 0.24 : 0.12) * k; s.roll = 0.14 * cote * k; s.lean = 0.06 * k; s.nod = (bas ? 0.3 : 0) * k;
    JAMBE(s, pres, 0.3, bas ? 1.0 : haut ? 0.45 : 0.8, -0.14, k); JAMBE(s, !pres, 0.2, 0.3, bas ? -0.8 : -0.45, k);
    BRAS(s, pres, 0.25, bas ? 0.7 : haut ? 2.25 : 1.35, 0.15, k); BRAS(s, !pres, 0.25, haut ? 1.5 : 1.25, 0.25, k);
  }
}

function hold(s) { s.shL = 0.85; s.shR = 0.85; s.shLX = -0.05; s.shRX = 0.05; s.elL = 1.25; s.elR = 1.25; }

// Prise en l'air : appel, saut mains hautes, genou protecteur ; puis le ballon descend contre la poitrine.
function claim(s, c) {
  const contact = c.contact || 0.2, avant = c.t < contact;
  const u = clamp01(c.t / contact), v = clamp01((c.t - contact) / Math.max(0.05, c.dur - contact));
  const saut = avant ? ease(u) : 1 - v * v, serre = avant ? 0 : ease(clamp01(v / 0.6));
  s.y = HIP + (0.1 + c.ay) * saut - (avant ? 0.1 * Math.sin(Math.PI * clamp01(u * 2)) : 0.12 * Math.sin(Math.PI * clamp01((v - 0.72) / 0.28)));
  s.shL = mix(mix(0.6, 2.8, ease(u)), 0.95, serre); s.shR = s.shL; s.elL = mix(0.25, 1.3, serre); s.elR = s.elL;
  s.shLX = -0.1; s.shRX = 0.1;
  s.hipL = 0.95 * saut; s.kneeL = -1.35 * saut - 0.05; s.hipR = -0.12 * saut; s.kneeR = -0.3 * saut - 0.05;
  s.lean = 0.06 - 0.12 * saut + 0.18 * serre; s.nod = -0.38 * (1 - serre) + 0.2 * serre;
  s.roll = 0; s.pitch = 0;
}

// Relance du gardien. ay : 0 ballon roulé, 1 lancé par-dessus l'épaule, 2 posé au sol.
function relance(s, c) {
  const contact = c.contact || 0.2, avant = c.t < contact;
  const u = clamp01(c.t / contact), v = clamp01((c.t - contact) / Math.max(0.05, c.dur - contact));
  if (c.ay === 2) {
    const k = Math.sin(Math.PI * clamp01(c.t / c.dur));
    s.y = HIP - 0.26 * k; s.lean = 0.7 * k; s.nod = 0.3 * k; s.hipL = 0.5 * k; s.hipR = 0.35 * k; s.kneeL = -0.8 * k; s.kneeR = -0.75 * k;
    s.shL = s.shR = 0.5 + 0.5 * k; s.elL = s.elR = 0.3;
    return;
  }
  const k = avant ? ease(u) : 1 - ease(v);
  if (c.ay === 1) {
    s.shR = avant ? mix(0.85, 2.55, ease(u)) : mix(2.55, 0.5, ease(clamp01(v * 1.6)));
    s.elR = avant ? mix(1.25, 1.05, u) : mix(1.05, 0.15, clamp01(v * 3)); s.shRX = 0.4 * k;
    s.shL = 1.25 * k; s.shLX = -0.3 * k; s.elL = 0.4;
    s.twist = avant ? -0.45 * k : 0.45 * (1 - v) * clamp01(v * 5); s.lean = avant ? -0.18 * k : 0.34 * (1 - v);
    s.hipL = 0.55 * k; s.kneeL = -0.35 * k; s.hipR = -0.45 * k; s.kneeR = -0.4 * k; s.y = HIP - 0.07 * k;
    return;
  }
  s.y = HIP - 0.33 * k; s.lean = 0.6 * k; s.nod = -0.25 * k;
  s.hipL = 1.0 * k; s.kneeL = -1.05 * k; s.hipR = -0.5 * k; s.kneeR = -0.8 * k;
  s.shR = avant ? (u < 0.5 ? mix(0.85, -0.8, ease(u * 2)) : mix(-0.8, 0.7, ease(u * 2 - 1))) : mix(0.7, 1.35, ease(clamp01(v * 2.5))) * (1 - ease(clamp01((v - 0.4) / 0.6)));
  s.elR = avant ? mix(1.2, 0.12, ease(clamp01(u * 2))) : 0.15; s.shRX = 0.12;
  s.shL = 0.9 * k; s.shLX = -0.35 * k; s.elL = 0.5;
}

function throwIn(s, c) {
  // Ballon tenu : bras levés, buste en arrière. Au lancer, il est déjà parti : les bras l'accompagnent vers l'avant.
  const t = c.tenu ? 0 : c.t, l = ease(clamp01(t / 0.2));
  s.shL = mix(3.05, 1.15, l); s.shR = s.shL; s.elL = mix(0.95, 0.1, clamp01(t / 0.09)); s.elR = s.elL; s.shLX = -0.08; s.shRX = 0.08;
  s.lean = mix(-0.16, 0.34, l); s.hipL = 0.3; s.hipR = -0.3; s.y = HIP - 0.04;
}

function celebrate(s, c) {
  const hop = Math.abs(Math.sin(c.t * 7 + c.i));
  // Lancés, certains écartent les bras en « avion » ; le passage d'un geste à l'autre suit la vitesse.
  const fly = c.i % 3 === 0 ? ease(clamp01((c.speed - 2) / 2)) : 0;
  s.y += hop * 0.22 * (1 - fly);
  s.shL = mix(2.75 + hop * 0.3, 0, fly); s.shR = s.shL; s.shLX = mix(-0.4, -1.45, fly); s.shRX = -s.shLX;
  s.elL = mix(0.3, 0.2, fly); s.elR = s.elL; s.nod = -0.25 * (1 - fly);
}

function deject(s, c) {
  s.nod = 0.5; s.lean = 0.18;
  if (c.i % 2) { s.shL = 2.3; s.shR = 2.3; s.shLX = -0.35; s.shRX = 0.35; s.elL = 2.2; s.elR = 2.2; }
  else { s.shL = 0.05; s.shR = 0.05; s.elL = 0.15; s.elR = 0.15; }
}

const CLIPS = {
  ready, tackle, slide, fall, header, skill, dive, hold, throw: throwIn, celebrate, deject, shoulder, volley, claim, relance, feinte, parade,
  pass: (s, c) => kick(s, c, 'pass'), shot: (s, c) => kick(s, c, 'shot'), lob: (s, c) => kick(s, c, 'lob'),
};

const blank = () => Object.fromEntries(JOINTS.map((j) => [j, j === 'y' ? HIP : 0]));

export class AnimationMachine {
  constructor(count = N_ACTORS) {
    this.onContact = null;
    this.actors = Array.from({ length: count }, () => ({
      state: -1, fade: 0, fadeT: 0, from: blank(), pose: blank(), x: 0, z: 0, facing: 0, speed: 0, push: 0, lastT: 0, hipNow: 0, kneeNow: 0, cours: null, tourne: 0, vTourne: 0, couche: 0, regard: 0, bas: 0,
    }));
    this.ctx = {};
    this.time = 0;
  }

  tick(dt) { this.time += dt; }

  // Pose et orientation affichées de l'acteur `i`, après `dt` secondes.
  update(i, frame, k, dt) {
    const a = this.actors[i];
    const x = frame[k + F.X], z = frame[k + F.Z], facing = frame[k + F.FACING], speed = frame[k + F.SPEED];
    const state = stateOf(frame, k, i);
    // Changement de plan (ralenti, remise en jeu) : on repart de la pose exacte, sans fondu.
    const jumped = a.state < 0 || Math.hypot(x - a.x, z - a.z) > Math.max(0.6, 24 * dt);
    // Direction de la course : elle dit le virage.
    const dx = x - a.x, dz = z - a.z, cours = Math.atan2(dz, dx), va = dt > 0 && dx * dx + dz * dz > (0.8 * dt) ** 2;
    const w = !jumped && va && a.cours !== null ? Math.max(-7, Math.min(7, wrap(cours - a.cours) / dt)) : 0;
    if (jumped) a.tourne = a.vTourne = 0; else { const u = a.tourne - w, c = (a.vTourne + 11 * u) * dt, e = Math.exp(-11 * dt); a.tourne = w + (u + c) * e; a.vTourne = (a.vTourne - 11 * c) * e; } a.cours = jumped || !va ? null : cours;
    a.x = x; a.z = z;
    if (jumped) { a.facing = facing; a.speed = speed; a.push = 0; }
    else if (dt > 0) {
      // L'orientation tourne vite mais sans saut d'une image à l'autre.
      const d = wrap(facing - a.facing);
      const max = (state === OF_ACTION[ACT.DIVE] ? 60 : 22) * dt;
      a.facing = wrap(a.facing + (d > max ? max : d < -max ? -max : d));
      const push = Math.max(-12, Math.min(12, (speed - a.speed) / dt));
      a.push += (push - a.push) * Math.min(1, dt * 12);
      a.speed = speed;
    }

    // Regard : vers le ballon, sauf quand il court en lui tournant le dos ; le porteur lève et baisse la tête.
    const bx = frame[BALL_AT] - x, bz = frame[BALL_AT + 2] - z, loin = Math.hypot(bx, bz), t = this.time + i * 1.73;
    let vers = wrap(Math.atan2(bz, bx) - a.facing), bas = Math.atan2(1.6 - frame[BALL_AT + 1], Math.max(loin, 1.2));
    if (loin < 1.7) { if (t % 1.7 < 0.95) { vers = t % 3.4 < 1.7 ? 0.45 : -0.45; bas = 0.04; } else { vers *= 0.6; bas = 0.45; } }
    else if (speed > 4 && Math.abs(vers) > 1.75 && t % 2.6 > 0.75) { vers = 0; bas = 0.06; }
    vers = Math.max(-1.2, Math.min(1.2, vers)); bas = Math.max(-0.6, Math.min(0.5, bas));
    const e0 = jumped ? 1 : Math.min(1, dt * 8);
    a.regard += Math.max(-8 * dt - (jumped ? 9 : 0), Math.min(8 * dt + (jumped ? 9 : 0), (vers - a.regard) * e0)); a.bas += (bas - a.bas) * e0;

    const c = this.ctx;
    c.regard = a.regard; c.bas = a.bas; c.tourne = a.tourne; const penche = Math.max(-0.34, Math.min(0.34, Math.atan(speed * a.tourne / 9.81) * 0.8 * Math.max(0, Math.min(1, (speed - 0.8) / 3)))); a.couche = jumped ? 0 : a.couche + Math.max(-1.5 * dt, Math.min(1.5 * dt, penche - a.couche)); c.couche = a.couche;
    c.i = i; c.time = this.time; c.speed = speed; c.phase = frame[k + F.PHASE]; c.push = a.push;
    c.t = frame[k + F.T]; c.dur = frame[k + F.DUR] || 1; c.contact = frame[k + F.CONTACT]; c.trap = frame[k + F.TRAP];
    c.ax = frame[k + F.AX]; c.az = frame[k + F.AZ]; c.ay = frame[k + F.AY]; c.side = frame[k + F.SIDE]; c.diveY = frame[k + F.DIVEY];
    if (state === S.dive) { if (a.state !== S.dive) { a.quand = 0.3; a.tard = 0; } const d = ballonDans(frame, frame[k + F.X], frame[k + F.Z], frame[k + F.FACING]); if (d >= 0 && a.quand > c.t + 0.03) a.quand = Math.min(c.t + d, a.tard ||= c.t + d + RECUL); c.quand = a.quand; }      // au contact, l'heure ne bouge plus : le ballon est déjà dévié
    c.tenu = tientTouche(frame, k, i); c.geste = i % 11 === 0 && i < 22 ? frame[GESTE_AT + i / 11] : 0;
    c.facing = facing; c.prep = frame[k + F.PREP]; c.prepT = frame[k + F.PREPT]; c.ballY = frame[BALL_AT + 1];

    if (state !== a.state) {
      // La jambe de frappe repart d'où elle était.
      a.hipNow = a.pose.hipR; a.kneeNow = a.pose.kneeR;
      if (!jumped) {
        for (const j of JOINTS) a.from[j] = ANGLES.has(j) ? wrap(a.pose[j]) : a.pose[j];
        a.fade = FADE[STATE_NAMES[state]]; a.fadeT = 0;
        // Le pied doit être au ballon à l'image de contact : le fondu ne la dépasse jamais.
        if (BALL_STATES.has(state) && c.contact > 0) a.fade = Math.min(a.fade, Math.max(0.001, c.contact - c.t));
      } else a.fade = 0;
      a.state = state;
      a.lastT = c.t;
    }
    c.hipNow = a.hipNow; c.kneeNow = a.kneeNow;

    const s = a.pose;
    locomotion(s, c);
    const clip = CLIPS[STATE_NAMES[state]];
    if (clip) clip(s, c);
    else if (c.trap > 0) trap(s, c);
    if (!clip && c.prep > 0) armed(s, c);

    if (this.onContact && BALL_STATES.has(state) && a.lastT < c.contact && c.t >= c.contact) this.onContact(i, STATE_NAMES[state]);
    a.lastT = c.t;

    if (a.fade > 0) {
      a.fadeT += dt;
      // Départ franc : un tiers du chemin est fait dès la première image.
      const w = clamp01(a.fadeT / a.fade);
      const e = 1 - (1 - w) * (1 - w);
      if (w >= 1) a.fade = 0;
      else {
        for (const j of JOINTS) s[j] = ANGLES.has(j) ? a.from[j] + wrap(s[j] - a.from[j]) * e : mix(a.from[j], s[j], e);
      }
    }
    return a;
  }
}
