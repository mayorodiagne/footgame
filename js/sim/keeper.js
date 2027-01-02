// Gardiens : placement sur l'angle, sorties, plongeons avec temps de réaction, prises et relances.
import { DT, HALF_L, GOAL_HALF_W, GOAL_H, BOX_DEPTH, BOX_HALF_W, ACT, KICK } from './constants.js';
import { clamp, len, lerp } from '../core/math.js';
import { controlTouch, deflectTouch } from './possession.js';
import { doPass, doLob, openness, laneRisk, startKick } from './actions.js';
import { ARRET, freiner, bonMoment, chancePrise, enLAir, revenir, sauter, sortir, sortirSeul, seCoucher, resterDansLaSurface, relancerMain, jouerAuPied } from './sortie.js';
import { PRED_N, PRED_DT } from './match.js';

import { GESTE, MOU, aDeuxMains, couvre, dUneMain, dispute, mesurerTir, reflexe, renvoyer } from './parades.js';

export function inOwnBox(m, team, x, z, margin = 0) {
  const u = -x * m.dir(team);
  return u > HALF_L - BOX_DEPTH - margin && u < HALF_L + 2.5 && Math.abs(z) < BOX_HALF_W + margin;
}

// Le gardien a-t-il le droit de prendre ce ballon à la main ? Pas hors de sa surface, pas sur la passe
// d'un coéquipier, pas après l'avoir lui-même joué au pied.
export function mainPermise(m, k) {
  const b = m.ball, owner = m.owner >= 0 ? m.players[m.owner] : null;
  if (!inOwnBox(m, k.team, b.x, b.z)) return false;
  if (owner && owner.team === k.team && (owner !== k || k.gk.feet)) return false;
  if (!owner && k.gk.feet && m.lastTouch === k.id) return false;
  return !(m.pass.active && m.pass.team === k.team && m.pass.from !== k.id);
}

export function holdBall(m) {
  const k = m.players[m.holder];
  const b = m.ball;
  // Pris au bord de la surface en pleine course : il se retient, le ballon ne sort pas dans ses mains.
  const d0 = m.dir(k.team), bord = HALF_L - BOX_DEPTH + 0.15, reste = -k.x * d0 - bord;
  if (reste < 1.8 && k.vx * d0 > 0) k.vx *= reste < 0.9 ? 0.5 : 0.8;
  b.x = clamp(k.x + Math.cos(k.facing) * 0.4, -HALF_L + 0.25, HALF_L - 0.25);
  if (-b.x * d0 < bord) b.x = -d0 * bord;
  b.z = clamp(k.z + Math.sin(k.facing) * 0.4, -BOX_HALF_W + 0.15, BOX_HALF_W - 0.15);
  b.y = k.action === ACT.DIVE ? 0.45 : 1.15;
  b.vx = 0; b.vy = 0; b.vz = 0; b.curl = 0; b.dip = 0;
}

export function updateKeepers(m) {
  if (m.phase !== 'play') { if (m.phase !== 'setpiece') restKeepers(m); return; }
  for (let t = 0; t < 2; t++) updateKeeper(m, m.keeperOf(t), t);
}

function restKeepers(m) {
  for (let t = 0; t < 2; t++) {
    const k = m.keeperOf(t);
    k.gk.threat = false;
    moveTo(k, -m.dir(t) * (HALF_L - 2), 0, false);
  }
}

function moveTo(k, x, z, sprint, urgency = 1) {
  const dx = x - k.x, dz = z - k.z, d = len(dx, dz);
  if (d < 0.18) { k.mx = 0; k.mz = 0; return; }
  const s = clamp(d / 1.2, 0.25, 1) * urgency;
  k.mx = (dx / d) * s; k.mz = (dz / d) * s;
  k.sprint = sprint;
}

function updateKeeper(m, k, t) {
  if (k.sentOff) return;
  const gk = k.gk;
  const d0 = m.dir(t);
  const gx = -d0 * HALF_L;
  const b = m.ball;
  const diff = m.diff[t];
  if (gk.sort > 0) gk.sort -= DT; else gk.vise = false;
  if (gk.prend > 0) gk.prend -= DT;

  if (m.holder === k.id) {
    if (k.plan) return;      // relance en cours
    if (k.action === ACT.NONE) m.setAction(k, ACT.HOLD, 99);      // retombé ou relevé : ballon contre la poitrine
    gk.threat = false;
    gk.holdT += DT;
    if (k.human >= 0) {
      if (gk.holdT > 5) distribute(m, k);
      return;
    }
    // Il avance un peu dans sa surface puis relance.
    moveTo(k, gx + d0 * 9, k.z * 0.6, false, 0.5);
    resterDansLaSurface(m, k);
    if (gk.holdT > 1.7) distribute(m, k);
    return;
  }
  if (k.action === ACT.PARADE && bonMoment(m, k)) k.gk.geste = GESTE.MAINS;      // bras écartés, mais l'appui vient au bon moment : ses deux mains reviennent sur le ballon
  if (k.action === ACT.DIVE || k.action === ACT.FALL || k.action === ACT.TACKLE || k.action === ACT.PARADE) return;
  if (k.action === ACT.CLAIM) { enLAir(k); if (k.actionT < k.contact) k.gk.geste = dispute(m, k) ? GESTE.POINGS : GESTE.MAINS; return; }
  if (m.keeperFrozen > 0) return;
  // Ballon au pied : le joueur dirige, sinon il relance seul.
  if (m.owner === k.id) { if (k.human < 0) jouerAuPied(m, k, t); return; }
  if (k.human >= 0 && m.period < 5) return;      // aux tirs au but, son plongeon fait, il se relève et reprend le ballon de lui-même

  // --- Passe en retrait : il va la chercher au pied, il ne plonge pas dessus.
  if (m.owner < 0 && m.pass.active && m.pass.team === t && m.pass.from !== k.id && (m.receiver === k.id || inOwnBox(m, t, b.x, b.z)) && -b.vx * d0 > 0.5) {
    gk.threat = false;
    m.timeToBall(k);
    const loin = len(m.ipX - k.x, m.ipZ - k.z);
    moveTo(k, m.ipX, m.ipZ, loin > 5 * Math.max(0.1, m.ipT - 0.25), loin < 1.5 ? 0.5 : 1);      // il l'attend plutôt que de lui foncer dessus
    return;
  }

  // --- Détection d'une menace ---
  const pr = m.pred;
  let threat = false, tc = 0;
  const towards = -b.vx * d0;      // vitesse vers notre but
  const ownCarrier = m.owner >= 0 && m.players[m.owner].team === t;
  if (towards > 6 && !ownCarrier && m.owner < 0) {
    for (let i = 1; i < PRED_N; i++) {
      if (-pr[i * 3] * d0 >= HALF_L - 0.4) {
        if (Math.abs(pr[i * 3 + 2]) < GOAL_HALF_W + 1.3 && pr[i * 3 + 1] < GOAL_H + 0.7) {
          threat = true; tc = i * PRED_DT;
        }
        break;
      }
    }
    if (tc > 1.8) threat = false;
  }
  if (threat) {
    if (!gk.threat) {
      gk.threat = true; gk.vu = m.time;
      const soft = m.shot.by >= 0 && m.players[m.shot.by].human >= 0 ? diff.vsHuman : null;
      // Le gardien d'une équipe dirigée garde ses réflexes : c'est le joueur qui défend devant lui.
      const V = diff.vsHuman, face = V?.contreIA !== undefined && !m.seats.some((q) => q.team !== k.team);
      const reflexe = V?.gardien && m.seats.some((q) => q.team === k.team) ? (face ? V.contreIA : V.gardien) : m.seats.length ? diff.keeperReact : diff.reflexeIA ?? diff.keeperReact;
      gk.react = Math.max(0.07, reflexe * (1 + 0.25 * m.rng.gauss()) - (k.attrs.keep - 82) * 0.004) + (soft ? soft.keeperReact : 0);
      // Surpris en pleine course, il doit d'abord freiner : coûteux de près, presque rien de loin. Arrêté à temps sur ses
      // appuis (l'attaquant armait), il est prêt.
      if (m.time - gk.fige < 0.3) gk.react *= b.vy > 0.4 * len(b.vx, b.vz) ? PRET_PIQUE : PRET;      // un ballon piqué le surprend un peu
      else if (lance(m, k)) gk.react += SURPRIS * clamp((13 - len(b.x - k.x, b.z - k.z)) / 6, 0, 1);
      gk.err = clamp(m.rng.gauss(), -2, 2) * (diff.keeperErr + (soft ? soft.keeperErr : 0));  // erreur de lecture (m) : il part d'abord où il croit voir le ballon, puis se reprend
      gk.lecture = Math.abs(gk.err) * LECTURE;
      gk.manque = lerp(...MANQUE, (gk.react * 37) % 1);      // sans tirage de plus : les mêmes matchs se rejouent
      gk.surpris = surprise(m, k, t, diff.keeperErr + (soft ? soft.keeperErr : 0)); gk.croit = passe.z; gk.pied = m.lastTouch; gk.geste = 0; mesurerTir(m, k, passe);
    }
    else if (!gk.surpris && m.lastTouch !== gk.pied && Math.abs(trajet(m, k, t).z - gk.croit) > DEVIE) gk.surpris = 'dévié';
    gk.react -= DT;
    if (reflexe(m, k, t, trajet(m, k, t))) return;      // de trop près pour plonger
    if (m.time - gk.parti < 0.6 && len(b.x - k.x, b.z - k.z) > ARRET) freiner(k);      // le tir part pendant sa sortie : il plante ses appuis
    if (gk.react <= 0) { reactToShot(m, k, t); return; }
    essayer(m, k, t);
    return;   // temps de réaction : le gardien reste sur ses appuis, et s'il part trop tard, il part quand même
  }
  gk.threat = false;

  const owner = m.owner >= 0 ? m.players[m.owner] : null;

  // --- Le joueur le fait sortir ---
  if (gk.sort > 0 && !(owner && owner.team === t)) { sortir(m, k, t); return; }
  // --- Il sort de lui-même sur un centre ou une passe qu'il est sûr d'avoir ---
  if (!owner && sortirSeul(m, k, t)) return;

  // --- Sortie sur ballon libre dans la surface ---
  if (!owner && inOwnBox(m, t, b.x, b.z, 1.5) && len(b.vx, b.vz) < 17) {
    const mine = m.timeToBall(k);
    const ix = m.ipX, iz = m.ipZ;
    let theirs = 99;
    for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
      const o = m.players[i];
      if (o.sentOff || len(o.x - b.x, o.z - b.z) > 25) continue;
      const v = m.timeToBall(o);
      if (v < theirs) theirs = v;
    }
    if (mine < theirs + 0.1 && inOwnBox(m, t, ix, iz, 0.5)) { moveTo(k, ix, iz, true); return; }
  }

  // --- Face à face : réduire l'angle et se jeter dans les pieds ---
  if (owner && owner.team !== t && inOwnBox(m, t, b.x, b.z, 4)) {
    const od = len(gx - owner.x, owner.z);
    let covered = false;
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = m.players[i];
      if (!p.sentOff && len(gx - p.x, p.z) < od - 0.5 && Math.abs(p.z - owner.z * 0.6) < 4) { covered = true; break; }
    }
    if (!covered && od < 20) {
      const dk = len(k.x - b.x, k.z - b.z);
      if (dk < 2.3 && len(owner.x - b.x, owner.z - b.z) > 0.55 && inOwnBox(m, t, b.x, b.z) && k.tackleCd <= 0) {
        seCoucher(m, k);
        return;
      }
      moveTo(k, lerp(gx, b.x, 0.58), lerp(0, b.z, 0.58), true);
      return;
    }
  }

  // --- Placement sur l'angle ---
  let nx = b.x - gx, nz = b.z;
  const D = len(nx, nz) || 1;
  nx /= D; nz /= D;
  let dd = clamp(D * 0.11, 0.7, 4.6);
  if (D > 45 && m.possTeam === t) dd = clamp((D - 45) * 0.3 + 5, 5, 15);
  let tx = gx + nx * dd, tz = nz * dd;
  // Ballon sur l'aile, un centre peut partir : quelques pas devant sa ligne, prêt à sortir.
  const aile = clamp((Math.abs(b.z) - 11) / 5, 0, 1) * clamp((34 - Math.abs(b.x - gx)) / 6, 0, 1);
  if (aile > 0 && m.possTeam !== t) { tx = lerp(tx, gx + d0 * 3.4, aile); tz = lerp(tz, Math.sign(b.z) * 0.9, aile); }
  if (dd < 5) tz = clamp(tz, -3.2, 3.2);
  if (Math.abs(tx) > HALF_L - 0.5) tx = Math.sign(tx) * (HALF_L - 0.5);
  moveTo(k, tx, tz, len(tx - k.x, tz - k.z) > 4);
}

// Lancé : en pleine sortie commandée. Celui qui se replace sur l'angle garde ses appuis, comme avant.
const SURPRIS = 0.24, PRET = 0.6, PRET_PIQUE = 0.85;
const lance = (m, k) => m.time - k.gk.parti < 0.3 && len(k.vx, k.vz) > 4 && k.action === ACT.NONE;

// ---------------------------------------------------------------- Plongeon
// Un vrai gardien ne se couche pas dans le vide. Il fait un ou deux pas chassés, pousse au dernier moment pour que ses gants
// arrivent avec le ballon, et reste battu sur ses appuis quand le ballon est hors de portée ou passe à côté.
const LECTURE = 0.13;            // temps perdu à se reprendre, par mètre d'erreur de lecture (s)
const POUSSE = 5.05;              // vitesse du plongeon au plus (m/s)
const DETENDU = 0.24, BRAS = 1.3, CORPS = 0.45;      // bras tendus après (s) ; du centre du corps aux gants (m) ; de part et d'autre des gants, il touche encore
const PAS_CHASSES = 0.4;        // allure de côté, face au ballon (part de sa course)
const FROLE = 0.45;              // il se jette aussi quand le ballon doit passer à moins de cette distance de ses gants (m)
const A_COTE = 0.3;              // il plonge jusqu'à cette distance du poteau ou de la barre (m)
const BOUGE = 0.45;              // en plein pas chassé, il capte moins bien un tir appuyé : ce qu'il y perd, au plus
const DEUX_TEMPS = 0.2;       // part des ballons repoussés devant lui qu'il rabat à ses pieds, pour les reprendre aussitôt
const CLAQUETTE = 1.75;          // ballon plus haut que cela (m) : du bout des gants, par-dessus la barre

/** Écart que les gants couvrent en `dans` secondes, à la vitesse `v`. */
export const envergure = (k, dans, v) => v * Math.min(dans, 0.5) * 0.95 + 0.3 + (BRAS - 0.3) * Math.min(1, dans / DETENDU) + (k.look.height - 1.85) * 0.6;
export const pousseMax = (k, aide) => POUSSE + (aide ? 0.5 : 0) + (k.attrs.keep - 82) * 0.04;

/** Il se jette de côté : les gants seront à `ecart` mètres dans `dans` secondes, à la hauteur `y`. */
export function plonger(m, k, side, ecart, dans, y, aide = false) {
  // Deux mains si elles suffisent, une seule pour aller plus loin.
  const deux = m.ball.speed() < MOU || ecart <= aDeuxMains(k, envergure(k, dans, pousseMax(k, aide)), aide || bonMoment(m, k)), v = clamp((ecart - envergure(k, dans, 0)) / (Math.max(Math.min(dans, 0.5), 0.12) * 0.95), 0.4, pousseMax(k, aide));
  k.gk.geste = deux ? GESTE.MAINS : dUneMain(y);
  m.setAction(k, ACT.DIVE, 0.95, 0, side);
  k.vx = 0; k.vz = side * v;
  k.gk.diveSide = side;
  k.gk.diveY = clamp(y, 0.2, 2.25);
  k.facing = m.dir(k.team) > 0 ? 0 : Math.PI;
}

// Où le ballon passe à la hauteur du gardien, et où il franchit la ligne de but.
const passe = { z: 0, y: 0, t: 9, ligneZ: 0, ligneY: 0 };
function trajet(m, k, t) {
  const d0 = m.dir(t), pr = m.pred, b = m.ball, ku = -k.x * d0, r = passe;
  let pu = -b.x * d0, pz = b.z, py = b.y;
  r.z = pr[(PRED_N - 1) * 3 + 2]; r.y = 0.5; r.t = 1.5; r.ligneZ = r.z; r.ligneY = 0.5;
  let vu = false;
  for (let i = 1; i < PRED_N; i++) {
    const u = -pr[i * 3] * d0, z = pr[i * 3 + 2], y = pr[i * 3 + 1];
    if (!vu && u >= ku) { const f = clamp((ku - pu) / (u - pu || 1), 0, 1); r.z = lerp(pz, z, f); r.y = lerp(py, y, f); r.t = (i - 1 + f) * PRED_DT; vu = true; }
    if (u >= HALF_L) { const f = clamp((HALF_L - pu) / (u - pu || 1), 0, 1); r.ligneZ = lerp(pz, z, f); r.ligneY = lerp(py, y, f); break; }
    pu = u; pz = z; py = y;
  }
  return r;
}

function reactToShot(m, k, t) {
  const d0 = m.dir(t), ku = -k.x * d0, gk = k.gk, p = trajet(m, k, t), { y, t: tc } = p;
  // Ballon piqué par-dessus lui : il court vers son but pour le reprendre avant la ligne.
  if (y > 2.62 && HALF_L - ku > 2.5 && revenir(m, k, t)) return;
  // Déjà passé : il se retourne et court après, il ne se jette pas là où le ballon n'est plus.
  if (-m.ball.x * d0 > ku + 0.15) { if (essayer(m, k, t)) return; if (!revenir(m, k, t)) { k.mx = -d0 * 0.6; k.mz = clamp((p.ligneZ - k.z) * 0.5, -0.6, 0.6); } return; }
  // Le joueur a pressé Geste vers le bon côté : lecture plus juste, plongeon plus franc.
  const aide = m.time - gk.appui < 0.6 && gk.cote !== 0 && gk.cote === Math.sign(p.z - k.z);
  // Mauvaise lecture : il s'engage d'abord vers l'endroit où il croit voir le ballon, puis reprend ses appuis.
  if (gk.lecture > 0) {
    gk.lecture -= aide ? 3 * DT : DT;
    if (essayer(m, k, t)) return;
    const dz = p.z + gk.err - k.z;
    k.mx = 0; k.mz = Math.abs(dz) < 0.25 ? 0 : Math.sign(dz) * 0.6;
    return;
  }
  const dz = p.z - k.z, adz = Math.abs(dz), side = dz >= 0 ? 1 : -1;
  // Ballon au-dessus de lui : il saute, mains hautes.
  if (adz < 0.9 && y >= 1.9 && y < 2.75) {
    if (tc <= 0.34) sauter(m, k, Math.max(0.06, tc), y, { x: k.x, z: p.z }); else { k.mx = 0; k.mz = clamp(dz * 2.5, -1, 1); }
    return;
  }
  if (adz < 0.7 && y < 2.05) {
    k.mx = 0; k.mz = clamp(dz * 2.5, -1, 1);
    return;
  }
  // Nettement à côté ou au-dessus : il l'accompagne du regard, d'un pas.
  if (Math.abs(p.ligneZ) - GOAL_HALF_W > A_COTE || p.ligneY - GOAL_H > A_COTE) { k.mx = 0; k.mz = side * 0.3; return; }
  const v = pousseMax(k, aide), loin = envergure(k, tc, v) + CORPS;
  // Le plus court élan qui amène ses gants au ballon : il part à ce moment-là, pas avant.
  let elan = 0.2;
  while (elan < 0.5 && envergure(k, elan, v * 0.92) < adz) elan += 0.02;
  if (tc > elan + 0.02) { if (adz > envergure(k, tc, v) + CORPS + FROLE && essayer(m, k, t, true)) return; k.mx = 0; k.mz = side * PAS_CHASSES; return; }
  // Hors de portée : il se détend quand même s'il peut l'approcher, sinon un pas. De peu, il tente sa chance, bras tendus.
  if (adz > loin + FROLE) { if (essayer(m, k, t, true)) return; k.mx = 0; k.mz = side * PAS_CHASSES; return; }
  plonger(m, k, side, adz, tc, y, aide);
}

// Battu, mais il essaie : son temps de réaction ou sa lecture le font partir trop tard pour arrêter ce tir. Il se jette du bon côté,
// près du ballon, et il lui manque un peu : le bras est trop court, ou la main trop molle. Ce qu'il arrête ne change pas.
const MANQUE = [0.26, 0.42];     // du ballon au bout de ses gants, quand il passe (m) : jamais de contact
const TARD = 0.32;               // il part au plus tôt ce temps avant le ballon (s)
const VOIT = 0.06;               // et jamais avant d'avoir vu partir le tir (s)
const APRES = 0.12;              // tir à bout portant : il tombe encore quand le ballon vient de passer (s)

// Une fois sur cinq, le tir le surprend : il reste debout, un sursaut, un appui, et il suit le ballon des yeux. Jamais au hasard : le tir est
// parti de près, un joueur le lui cachait, un pied l'a dévié, ou il partait de l'autre côté.
const COURT = 0.22;              // le ballon est sur lui avant cette part de son temps de réaction
const CACHE = 0.4;               // un joueur est à moins de cette distance de la ligne entre le ballon et ses yeux (m)
const DEVIE = 0.7;               // le ballon passera à cette distance de là où il allait (m)
const PIED = 1.2, VITE = 0.5;      // il se trompait de côté, plus que d'habitude, et le ballon arrive trop tôt pour se reprendre (s)
const LANCE = 2.4;               // il courait de l'autre côté, à cette vitesse au moins (m/s)
const SUR_LUI = 1.05;            // plus près, il fait toujours un geste (m)
const SURSAUT = 0.22;            // un appui, puis plus rien (s)
function surprise(m, k, t, erreur) {
  const b = m.ball, p = trajet(m, k, t), dz = p.z - k.z, x = k.x - b.x, z = k.z - b.z, d2 = x * x + z * z || 1;
  if (p.t < Math.max(COURT * k.gk.react, 0.1)) return 'de près';
  if (p.t < VITE && (dz * k.gk.err < 0 && Math.abs(k.gk.err) > PIED * erreur || dz * k.vz < 0 && Math.abs(k.vz) > LANCE)) return 'contre-pied';
  for (const q of m.players) {
    if (q === k || q.sentOff || q.id === m.lastTouch) continue;
    const f = ((q.x - b.x) * x + (q.z - b.z) * z) / d2;
    if (f > 0.05 && f < 0.9 && len(q.x - b.x - x * f, q.z - b.z - z * f) < CACHE) return 'masqué';
  }
  return '';
}

// À quelle vitesse se jeter, `elan` secondes avant le ballon, pour que ses gants en passent à `manque` : même geste que dans keeperContact.
function pousseBattu(k, elan, adz, y, manque) {
  const e = Math.min(1, elan / DETENDU), dy = y - lerp(1, clamp(y, 0.2, 2.25), e), plat = Math.sqrt(Math.max(0.0025, manque * manque - 0.6 * dy * dy));
  return (adz - plat - envergure(k, elan, 0)) / (Math.max(elan, 0.02) * 0.95);
}

// Le ballon va-t-il toucher son corps, même s'il ne fait rien ? Au plus près de son passage, en comptant l'élan qui le fait encore glisser.
function surLui(m, k) {
  const b = m.ball, T = Math.min(0.2, Math.abs(k.vz) / 24), x = b.x - k.x, z = b.z - k.z - (k.vz * T) / 2, v2 = b.vx * b.vx + b.vz * b.vz || 1, u = Math.max(0, -(x * b.vx + z * b.vz) / v2);
  return len(x + b.vx * u, z + b.vz * u) < (b.speed() < 9.5 ? 0.95 : 0.54);
}

function essayer(m, k, t, battu = false) {
  const gk = k.gk, d0 = m.dir(t), p = trajet(m, k, t), v = pousseMax(k, false), derriere = -m.ball.x * d0 + k.x * d0;
  if (k.action !== ACT.NONE || Math.abs(p.ligneZ) > GOAL_HALF_W + 0.1 || p.ligneY > GOAL_H + 0.1) return false;      // à côté : il le laisse passer
  if (derriere <= 0) gk.dz = p.z - k.z;
  const dz = gk.dz, adz = Math.abs(dz), side = dz >= 0 ? 1 : -1, tc = derriere > 0 ? 0 : p.t;
  if (derriere > APRES * Math.abs(m.ball.vx) || tc > TARD + 0.15 || m.time - gk.vu < (tc > 0 ? VOIT : 0.05)) return false;
  // Sur lui : son corps fait barrage. Et s'il lui reste assez de temps, il plongera pour de bon.
  if (p.y < 2.3 && surLui(m, k)) return false;
  const reste = tc - Math.max(0, gk.react) - Math.max(0, gk.lecture);
  if (!battu && reste > 0.02 && adz <= envergure(k, reste, v) + CORPS + FROLE * 0.5) return false;
  if (adz < 0.9 && p.y >= 1.9) {
    if (tc > 0.24) return false;
    sauter(m, k, Math.max(0.06, tc), p.y, { x: k.x, z: k.z }); gk.battu = m.time; gk.geste = GESTE.MAINS;
    return true;
  }
  if (envergure(k, TARD, v) + 0.9 < adz || (tc === 0 && adz > 1.4)) { k.mx = 0; k.mz = side * PAS_CHASSES; return true; }      // vraiment hors d'atteinte : un pas, et il le regarde passer
  if (gk.surpris && adz >= SUR_LUI) {
    if (m.time - gk.sursaut > 1) gk.sursaut = m.time;
    k.mx = 0; k.mz = m.time - gk.sursaut < SURSAUT ? side * PAS_CHASSES : 0;
    return true;
  }
  // Il part le plus tôt possible sans l'atteindre : en poussant fort s'il est loin, tout près au dernier moment.
  let elan = TARD;
  while (elan > 0.03 && pousseBattu(k, elan, adz, p.y, gk.manque) < 0.4) elan -= 0.02;
  if (tc > elan) return false;
  plonger(m, k, side, adz, tc, p.y); gk.battu = m.time; gk.geste = GESTE.MAINS;
  k.vz = side * clamp(pousseBattu(k, tc, adz, p.y, gk.manque), 0.4, v);
  return true;
}

// Le ballon file vers le but et ce gardien est battu : il plonge à côté, et ne le touche pas.
const echappe = (m, k, t) => m.time - k.gk.battu < 0.8 && -m.ball.vx * m.dir(t) >= 3;

// Contact du ballon avec un gardien : jamais de ballon qui passe à travers.
export function keeperContact(m) {
  const b = m.ball;
  if (b.goalSide !== 0 || b.outKind !== 0) return false;
  for (let t = 0; t < 2; t++) {
    const k = m.keeperOf(t);
    if (k.sentOff || k.kickCd > 0 || k.action === ACT.FALL) continue;
    if (!mainPermise(m, k)) continue;
    const diving = k.action === ACT.DIVE, saute = k.action === ACT.CLAIM, debout = k.action === ACT.PARADE;
    const speed = b.speed();
    let hit = false, stretch = 0;
    for (let s = 0; s <= 4 && !hit; s++) {
      const f = s / 4;
      const x = lerp(m.prevBX, b.x, f), z = lerp(m.prevBZ, b.z, f), y = b.y;
      if (diving) {
        const e = clamp(k.actionT / 0.24, 0, 1);
        // Étendu dans la direction du plongeon : de côté sur un tir, vers l'avant dans les pieds.
        const ux = k.actionX, uz = k.actionZ;
        const reach = 0.3 + 1.0 * e + (k.look.height - 1.85) * 0.6;
        const along = clamp((x - k.x) * ux + (z - k.z) * uz, -0.3, reach);
        const az = k.z + uz * along;
        const ay = lerp(1.0, k.gk.diveY, e) * clamp(0.35 + along / reach, 0, 1) + (1 - clamp(0.35 + along / reach, 0, 1)) * 0.6;
        const dx = x - k.x - ux * along, dz = z - az, dy = y - ay;
        if (dx * dx + dz * dz + dy * dy * 0.6 < 0.5 * 0.5) { hit = true; stretch = clamp(along / 1.7, 0, 1); }
      } else if (debout) {
        // Bras ou jambe écartés : plus large que le corps, du côté du geste.
        const u = (z - k.z) * k.gk.diveSide;
        if (Math.abs(x - k.x) < 0.34 && u > -0.52 && u < couvre(k, u, y) && y < 2.25) { hit = true; stretch = clamp(Math.abs(u) / (k.gk.geste === GESTE.MAINS ? 0.6 : 0.9), 0, 1); }
      } else {
        const d = len(x - k.x, z - k.z);
        const r = saute ? 0.5 : speed < 9 ? 0.95 : 0.52;
        // Lancé dans une sortie, il ne lève pas les bras : un ballon piqué lui passe au-dessus.
        if (d < r && y < (saute ? Math.max(2.3, 2.04 + k.actionY) : lance(m, k) ? 1.75 : 2.35)) { hit = true; stretch = clamp(Math.abs(z - k.z) / 0.6, 0, 1); }
      }
    }
    if (!hit || ((diving || saute) && echappe(m, k, t))) continue;
    const shot = m.shot.active && m.shot.team !== t;
    const bien = bonMoment(m, k), une = (debout && k.gk.geste !== GESTE.MAINS) || (diving && (k.gk.geste === GESTE.BAS || k.gk.geste === GESTE.HAUT)) || (saute && dispute(m, k));
    const caught = m.rng.chance(chancePrise(m, k, speed, stretch, b.y, diving, shot, lance(m, k)) - (shot && !diving && !bien && speed > 17.5 ? BOUGE * clamp(Math.abs(k.vz) / 1.2, 0, 1) : 0)) && !une;      // une main ne garde jamais
    const wasHeld = speed < 5 && !shot;
    if (shot) {
      m.stats[t].saves++; k.saves++;
      if (!m.shot.onTarget && m.period !== 5) { m.shot.onTarget = true; m.stats[m.shot.team].onTarget++; m.players[m.shot.by].onTarget++; }
    }
    if (caught) {
      if (!controlTouch(m, k)) return true;
      m.holder = k.id;
      k.gk.holdT = 0;
      // En plongeon ou en l'air, il finit son geste ballon serré contre lui.
      if (!diving && !saute) m.setAction(k, ACT.HOLD, 99);
      k.gk.bien = bien;
      k.gk.geste = GESTE.MAINS;
      if (shot) m.emit('save', t, k.id, m.shot.by, 1);
      else if (!wasHeld) m.emit('claim', t, k.id);
      m.shot.active = false;
      holdBall(m);
      return true;
    }
    if (!deflectTouch(m, k)) return true;
    if (saute && une) k.gk.geste = GESTE.POINGS; else if (!une) k.gk.geste = GESTE.PAUMES;
    if (shot) m.emit('save', t, k.id, m.shot.by, 0); else if (k.gk.geste === GESTE.POINGS) m.emit('poings', t, k.id);
    if (!renvoyer(m, k, t, speed)) parry(m, k, t, speed, bien);
    k.kickCd = k.touchCd = 0.4;
    if (!diving && !saute && speed > 17.5) k.stun = 0.5;      // un tir appuyé repoussé debout le déséquilibre
    return true;
  }
  return false;
}

function parry(m, k, t, speed, bien) {
  const d0 = m.dir(t);
  const gx = -d0 * HALF_L;
  const b = m.ball;
  const side = b.z - k.z >= 0 ? 1 : -1;
  const depth = Math.abs(b.x - gx);
  const out = Math.abs(b.z) > 1.7 || b.y > 1.7;
  const face = !out && speed < 27 && Math.abs(b.z - k.z) < 0.9;
  if (b.y > CLAQUETTE && Math.abs(b.z) < GOAL_HALF_W + 0.3 && depth > 0.35 && depth < 3 && m.rng.chance(0.6)) {
    // Claquette : du bout des gants, au-dessus de la barre.
    const v = 5.5, temps = depth / v;
    b.vx = -d0 * v; b.vz = side * m.rng.range(0.3, 2); b.vy = Math.max((GOAL_H + 0.35 - b.y) / temps + 4.9 * temps, 2.5);
  } else if (face && m.rng.chance(bien ? 0.7 : DEUX_TEMPS)) {
    // En deux temps : le ballon rabattu tombe devant lui, il se jette dessus.
    b.vx = d0 * m.rng.range(0.9, 1.7); b.vz = side * m.rng.range(0.1, 0.8); b.vy = m.rng.range(-0.5, 1);
  } else if (out && m.rng.chance(0.55)) {
    // Détourné en corner : assez latéral pour passer à côté du poteau.
    const s = b.z >= 0 ? 1 : -1;
    const vx = 3.5;
    const time = Math.max(0.05, depth / vx);
    const need = (GOAL_HALF_W + 0.9 - Math.abs(b.z)) / time;
    b.vx = -d0 * vx;
    b.vz = s * clamp(Math.max(need, 7) * 1.15, 7, 24);
    b.vy = b.y > 1.7 ? m.rng.range(3, 5) : m.rng.range(1, 3);
  } else {
    const v = 4 + speed * 0.22;
    const couche = k.action === ACT.DIVE;      // debout, le ballon lui rebondit dessus et revient plutôt d'où il vient
    b.vx = d0 * v * (couche ? m.rng.range(0.55, 1) : m.rng.range(0.65, 1.15));
    b.vz = side * v * (couche ? m.rng.range(0.3, 1) : m.rng.range(0.1, 0.6));
    b.vy = m.rng.range(0.5, 4);
  }
  b.curl = 0; b.dip = 0;
  b.x += d0 * 0.12;
  m.shot.active = false;
}

export function distribute(m, k) {
  const t = k.team;
  const d0 = m.dir(t);
  let best = -1, bestS = 0.35;
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const q = m.players[i];
    if (q.sentOff) continue;
    const d = len(q.x - k.x, q.z - k.z);
    if (d < 8 || d > 38) continue;
    const s = Math.min(openness(m, q), 10) * 0.12 - laneRisk(m, k.x, k.z, q.x, q.z, t) * 1.5
      + (q.x - k.x) * d0 * 0.008 + m.rng.gauss() * m.diff[t].noise;
    if (s > bestS) { bestS = s; best = i; }
  }
  k.gk.holdT = 0;
  const q = best >= 0 ? m.players[best] : null;
  let ax = q ? q.x - k.x : d0, az = q ? q.z - k.z : m.rng.range(-0.5, 0.5);
  const l = len(ax, az) || 1;
  ax /= l; az /= l;
  k.facing = Math.atan2(az, ax);
  const fini = () => {
    const seat = k.human >= 0 ? m.seats[k.human] : null;
    if (seat) seat.switchCd = 0;
    m.emit('distribute', t, k.id, best);
  };
  if (q && l < 30) { relancerMain(m, k, best, ax, az, 0.35, false, fini); return; }
  startKick(m, k, ACT.LOB, KICK.lob, ax, az, () => {
    doLob(m, k, q ? best : -1, ax, az, q ? 0.6 : 0.9);
    fini();
  }, { guide: false, maxY: 3 });
}
