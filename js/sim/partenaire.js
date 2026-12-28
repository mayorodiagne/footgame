// Commander un partenaire : touche Appel, ou stick droit d'une manette.
//   un appui        il part dans l'espace (en défense, il va marquer de ce côté)
//   deux appuis     il vient proposer une passe courte (en défense, il presse le porteur)
//   touche tenue    les directions pilotent sa course ; pendant ce temps le porteur protège son ballon
// La direction tenue choisit le partenaire ; à défaut, celle du regard.
import { DT, HALF_L, HALF_W, ACT } from './constants.js';
import { clamp, len, angleDiff } from '../core/math.js';
import { offsideLine, laneRisk } from './actions.js';
import { press } from './ai.js';

export const TENU = 0.24;          // au-delà, l'appui n'est plus bref : on pilote (s)
export const DOUBLE = 0.36;        // deux appuis plus rapprochés : « viens »
const DUREE = { espace: 2.8, vient: 4.5, marque: 4, presse: 4.5, elan: 0.9 };
const PRES = 6.4;                  // « viens » : distance proposée au porteur (m)
const COS45 = Math.SQRT1_2;

export function creerAppel() {
  return { pid: -1, mode: '', x: 0, z: 0, force: 0, tenu: 0, dernier: -9, stick: false, pilote: false, capX: 1, capZ: 0, passe: -1, passeT: 0, promis: false, px: 0, pz: 0, avant: false };
}

export const libre = (p) => p.human < 0 && p.ai.ordre === '' && !p.interdit;

// Le partenaire dans la direction (dx, dz) vue du joueur dirigé : à moins de 45°, le plus dans l'axe et le plus proche.
export function choisirPartenaire(m, seat, dx, dz, sauf = -1) {
  const p = m.players[seat.pid], l = len(dx, dz) || 1;
  let best = -1, bs = 1e9;
  for (let i = seat.team * 11 + 1; i < seat.team * 11 + 11; i++) {
    const q = m.players[i];
    if (q === p || i === sauf || q.sentOff || q.human >= 0 || q.action === ACT.FALL || m.owner === i) continue;
    const x = q.x - p.x, z = q.z - p.z, d = len(x, z) || 0.01, cos = (x * dx + z * dz) / (d * l), a = Math.acos(clamp(cos, -1, 1));
    const s = (cos >= COS45 ? 0 : 100) + a * (cos >= COS45 ? 14 : 40) + Math.abs(d - 11) * 0.45 + (d < 4 ? 6 : 0);
    if (s < bs) { bs = s; best = i; }
  }
  return best;
}

// En défense sans direction : le mieux placé pour gêner le porteur.
function plusProcheDuBallon(m, seat) {
  const b = m.ball, d0 = m.dir(seat.team);
  let best = -1, bs = 1e9;
  for (let i = seat.team * 11 + 1; i < seat.team * 11 + 11; i++) {
    const q = m.players[i];
    if (i === seat.pid || q.sentOff || q.human >= 0 || q.action === ACT.FALL) continue;
    const s = len(q.x - b.x, q.z - b.z) + ((q.x - b.x) * d0 > 0.5 ? 4 : 0);
    if (s < bs) { bs = s; best = i; }
  }
  return best;
}

function ordonner(m, seat, pid, mode, attaque) {
  const a = seat.appel;
  if (a.pid >= 0 && a.pid !== pid) liberer(m, a.pid, seat.index);
  a.pid = pid; a.mode = mode;
  // Le jeu ne change pas de joueur dirigé pendant qu'on donne un ordre.
  seat.switchCd = Math.max(seat.switchCd, 0.8);
  const q = m.players[pid], o = q.ai;
  o.ordre = mode; o.ordreT = 0; o.ordreSiege = seat.index; o.ordreAttaque = attaque; o.placeT = 0;
  o.runT = 0;
  if (mode === 'espace') {
    const d = m.dir(q.team), u = q.x * d, line = offsideLine(m, q.team), arriere = q.slot >= 1 && q.slot <= 4;
    o.runX = d * clamp(arriere ? u + 20 : Math.max(line, u) + 14, -20, HALF_L - 7);
    o.runZ = clamp(q.z * 0.75, -26, 26);
  }
}

// Ordre bref donné à la manette (L1 : dans l'espace, R1 : « viens ! », R1 deux fois : un deuxième partenaire vient aussi).
export function appeler(m, seat, ordre, ix, iz, attaque) {
  const p = m.players[seat.pid], l = len(ix, iz), dx = l > 0.2 ? ix / l : Math.cos(p.facing), dz = l > 0.2 ? iz / l : Math.sin(p.facing);
  if (!attaque) return;
  const premier = seat.appel.pid;
  if (ordre === 'vient2' && premier >= 0 && m.players[premier].ai.ordre === 'vient') {
    // Le premier vient déjà : le suivant dans la même direction le rejoint, sans lui prendre son ordre.
    const q = choisirPartenaire(m, seat, dx, dz, premier);
    if (q >= 0) { const o = m.players[q].ai; o.ordre = 'vient'; o.ordreT = 0; o.ordreSiege = seat.index; o.ordreAttaque = true; o.placeT = 0; o.runT = 0; }
    return;
  }
  const pid = choisirPartenaire(m, seat, dx, dz);
  if (pid >= 0) ordonner(m, seat, pid, ordre === 'espace' ? 'espace' : 'vient', true);
}

export function liberer(m, pid, siege = -1) {
  if (pid < 0) return;
  const o = m.players[pid].ai;
  if (siege >= 0 && o.ordreSiege !== siege) return;
  o.ordre = '';
}

// Lit la touche et le stick droit. Rend vrai quand les directions pilotent le partenaire, et non le joueur dirigé.
export function commander(m, seat, input, ix, iz, attaque) {
  const a = seat.appel, p = m.players[seat.pid], q0 = a.pid >= 0 ? m.players[a.pid] : null;
  if (q0 && (q0.human >= 0 || q0.ai.ordre === '' || q0.ai.ordreSiege !== seat.index)) { a.pid = -1; a.mode = ''; }
  const presse = !!input.call && !a.avant; a.avant = !!input.call;
  const rx = input.rx || 0, rz = input.rz || 0, rl = len(rx, rz), il = len(ix, iz);
  const gauche = il > 0.2;

  if (presse) {
    const deux = m.time - a.dernier < DOUBLE && a.pid >= 0;
    a.dernier = m.time; a.tenu = 0; a.pilote = false; a.promis = false; a.px = gauche ? ix / il : 0; a.pz = gauche ? iz / il : 0;
    if (deux) { ordonner(m, seat, a.pid, attaque ? 'vient' : 'presse', attaque); a.dernier = -9; }
    else {
      const pid = gauche ? choisirPartenaire(m, seat, ix, iz)
        : attaque ? choisirPartenaire(m, seat, Math.cos(p.facing), Math.sin(p.facing)) : plusProcheDuBallon(m, seat);
      if (pid >= 0) {
        ordonner(m, seat, pid, attaque ? 'espace' : 'marque', attaque);
        m.players[pid].ai.ordreX = gauche ? ix / il : 0; m.players[pid].ai.ordreZ = gauche ? iz / il : 0;
      }
    }
  }

  // Stick droit : il choisit le partenaire du côté où on le penche, puis dirige sa course.
  if (rl > 0.4 && !a.stick) {
    a.stick = true;
    if (a.pid < 0 || !input.call) {
      const pid = choisirPartenaire(m, seat, rx, rz);
      if (pid >= 0) ordonner(m, seat, pid, 'pilote', attaque);
    }
    demarrer(m, seat, p);
  } else if (rl < 0.25 && a.stick) { a.stick = false; if (a.pilote && !input.call) lacher(m, a); }

  if (input.call) a.tenu += DT;
  // Direction donnée ou changée après l'appui : on pilote tout de suite, sans attendre.
  const change = gauche && a.px * ix + a.pz * iz < 0.9 * il;
  const parTouche = !!input.call && (a.tenu > TENU || a.pilote || (change && a.tenu > 0.05)) && !seat.charge && !a.stick;
  if (parTouche && a.pid >= 0 && !a.pilote && gauche) demarrer(m, seat, p);
  if (a.pilote) {
    if (a.pid < 0) a.pilote = false;
    else if (a.stick) { a.x = rx / rl; a.z = rz / rl; a.force = Math.min(1, rl); }
    else if (parTouche) { if (gauche) { a.x = ix / il; a.z = iz / il; } a.force = gauche ? Math.min(1, il) : 0; }
    else {
      // Passe demandée touche Appel tenue : elle est pour lui, où que sa course l'emmène.
      if (seat.charge && input.call && !a.stick) a.promis = true;
      lacher(m, a);
    }
  }
  // Sauf si, depuis, on vise franchement ailleurs.
  if (a.promis && (a.passe < 0 || (gauche && (ix * a.x + iz * a.z) / il < 0.5))) a.promis = false;
  // Une passe pendant qu'on le pilote, ou juste après, est pour lui, sauf si on vise franchement ailleurs.
  if (a.pilote) { a.passe = a.pid; a.passeT = 0.8; }
  else if (!seat.charge && a.passeT > 0) { a.passeT -= DT; if (a.passeT <= 0) a.passe = -1; }
  if (a.pilote) seat.switchCd = Math.max(seat.switchCd, 0.3);
  return a.pilote && !a.stick;
}

function demarrer(m, seat, p) {
  const a = seat.appel;
  if (a.pid < 0) return;
  a.pilote = true;
  m.players[a.pid].ai.ordre = a.mode = 'pilote';
  // Le porteur garde son cap.
  const v = len(p.vx, p.vz);
  a.capX = v > 0.8 ? p.vx / v : Math.cos(p.facing); a.capZ = v > 0.8 ? p.vz / v : Math.sin(p.facing);
}

function lacher(m, a) {
  a.pilote = false;
  if (a.pid < 0) return;
  const o = m.players[a.pid].ai;
  if (o.ordre === 'pilote') { o.ordre = a.mode = 'elan'; o.ordreT = 0; }
}

// L'adversaire debout le plus proche, à moins de `near` mètres.
function auPlusPres(m, p, near) {
  let o = null;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const q = m.players[i];
    if (q.sentOff || q.action === ACT.FALL) continue;
    const d = len(q.x - p.x, q.z - p.z);
    if (d < near) { near = d; o = q; }
  }
  return o;
}

// Porteur qui marche, ballon au pied, en tournant le dos au plus proche : L2 et le stick, ou pendant qu'on pilote un partenaire.
export function proteger(m, seat, p, ix = 0, iz = 0) {
  const a = seat.appel, l0 = len(ix, iz);
  if (l0 > 0.2) { a.capX = ix / l0; a.capZ = iz / l0; }
  let x = a.capX, z = a.capZ;
  const o = auPlusPres(m, p, 3.4);
  if (o) {
    const near = len(o.x - p.x, o.z - p.z) || 1, k = clamp((3.4 - near) / 1.6, 0, 1), ax = (p.x - o.x) / near, az = (p.z - o.z) / near;
    x = x * (1 - k) + ax * k; z = z * (1 - k) + az * k;
  }
  // Il ne sort pas du terrain tout seul.
  if (Math.abs(p.x) > HALF_L - 4 && x * p.x > 0) x = -Math.sign(p.x) * 0.6;
  if (Math.abs(p.z) > HALF_W - 4 && z * p.z > 0) z = -Math.sign(p.z) * 0.6;
  const l = len(x, z) || 1;
  if (!o) { a.capX = x / l; a.capZ = z / l; }
  return [(x / l) * 0.42, (z / l) * 0.42];
}

// À l'arrêt, il ne recule pas : il pivote, ballon sous la semelle, pour garder son corps entre l'adversaire et le ballon.
const SERRE = 2.6, SUIT = 0.15, BORD = 1.5;      // assez près pour gêner (m) ; il vise l'endroit où l'adversaire sera (s) ; place qu'il lui faut (m)
export const serre = (m, p) => auPlusPres(m, p, SERRE) !== null;
export function tournerLeDos(m, p) {
  const o = p.role === 'GK' ? null : auPlusPres(m, p, SERRE);
  if (!o) return;
  let x = p.x - o.x - (o.vx - p.vx) * SUIT, z = p.z - o.z - (o.vz - p.vz) * SUIT;
  // Près d'une ligne, il se met de côté ; tout contre, il ne pivote pas : il sortirait le ballon, ou le pousserait dans son but.
  const bx = HALF_L - Math.abs(p.x), bz = HALF_W - Math.abs(p.z);
  if (bx < BORD || bz < BORD) return;
  if (bx < 2 * BORD && x * p.x > 0) x = 0;
  if (bz < 2 * BORD && z * p.z > 0) z = 0;
  if (len(x, z) < 0.2) return;
  p.face = Math.atan2(z, x); p.faceT = m.time;
}

// Défenseur dirigé pendant qu'on pilote un partenaire : il se tient entre le porteur et notre but.
export function contenir(m, p) {
  const c = m.owner >= 0 ? m.players[m.owner] : null, b = m.ball, gx = -m.dir(p.team) * HALF_L;
  const cx = c ? c.x : b.x, cz = c ? c.z : b.z, nx = gx - cx, nz = -cz, n = len(nx, nz) || 1;
  const x = cx + (nx / n) * 2.6 - p.x, z = cz + (nz / n) * 2.6 - p.z, d = len(x, z);
  if (d < 0.3) return [0, 0];
  const s = clamp(d / 1.8, 0.3, 1);
  return [(x / d) * s, (z / d) * s];
}

function courir(p, x, z, arret = 0.5) {
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  if (d < arret) { p.mx = 0; p.mz = 0; p.sprint = false; return d; }
  const s = clamp(d / 2.2, 0.3, 1);
  p.mx = (dx / d) * s; p.mz = (dz / d) * s; p.sprint = d > 3.5;
  return d;
}

// À chaque pas, pour un joueur qui a reçu un ordre. Rend faux quand l'ordre est fini.
export function suivreOrdre(m, p) {
  const o = p.ai, seat = m.seats[o.ordreSiege];
  o.ordreT += DT;
  const possede = m.holder >= 0 ? m.players[m.holder].team : m.owner >= 0 ? m.players[m.owner].team : m.pass.active ? m.pass.team : -1;
  const fini = !seat || m.phase !== 'play' || m.owner === p.id || (m.receiver === p.id && m.pass.active) || p.action === ACT.FALL
    || (possede >= 0 && (possede === p.team) !== o.ordreAttaque) || (o.ordre !== 'pilote' && o.ordreT > DUREE[o.ordre]);
  if (fini) { o.ordre = ''; return false; }
  const d = m.dir(p.team), a = seat.appel;

  if (o.ordre === 'pilote' || o.ordre === 'elan') {
    const f = o.ordre === 'elan' ? Math.max(a.force, 0.6) : a.force;
    // En plein élan on tourne large : il lève le pied dans le virage et se lance une fois dans l'axe demandé.
    const v = len(p.vx, p.vz), e = v < 0.5 ? 0 : Math.abs(angleDiff(Math.atan2(a.z, a.x), Math.atan2(p.vz, p.vx)));
    const g = e > 0.5 ? f * 0.55 : f;
    p.mx = a.x * g; p.mz = a.z * g;
    p.sprint = f > 0.75 && e < 0.3;
    return true;
  }
  if (o.ordre === 'espace') {
    // Course non pilotée : elle attend la ligne de hors-jeu.
    let x = o.runX;
    if (m.config.offside) x = d * Math.min(x * d, Math.max(offsideLine(m, p.team) - 0.7, p.x * d - 6));
    courir(p, x, o.runZ);
    return true;
  }
  if (o.ordre === 'vient') {
    const c = m.players[m.holder >= 0 ? m.holder : m.owner >= 0 ? m.owner : seat.pid];
    o.placeT -= DT;
    const cx = c.x + c.vx * 0.5, cz = c.z + c.vz * 0.5;
    if (o.placeT <= 0) {
      // Autour du porteur, l'endroit le plus dégagé sans faire le tour.
      o.placeT = 0.25;
      const a0 = Math.atan2(p.z - cz, p.x - cx);
      let bs = 1e9;
      for (let k = -4; k <= 4; k++) {
        const t = a0 + k * 0.28, x = cx + Math.cos(t) * PRES, z = cz + Math.sin(t) * PRES;
        if (Math.abs(x) > HALF_L - 1.5 || Math.abs(z) > HALF_W - 1.5) continue;
        let near = 4;
        for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) { const q = m.players[i]; if (!q.sentOff) near = Math.min(near, len(q.x - x, q.z - z)); }
        const s = laneRisk(m, cx, cz, x, z, p.team) + (4 - near) * 0.35 + Math.abs(k) * 0.07;
        if (s < bs) { bs = s; o.ordreX = Math.cos(t); o.ordreZ = Math.sin(t); }
      }
    }
    courir(p, cx + o.ordreX * PRES, cz + o.ordreZ * PRES, 0.45);
    return true;
  }
  const c = m.owner >= 0 && m.players[m.owner].team !== p.team ? m.players[m.owner] : null;
  if (o.ordre === 'presse') {
    if (c) { o.patience = 9; press(m, p); if (len(p.x - c.x, p.z - c.z) > 3) p.sprint = true; }
    else courir(p, m.ball.x + m.ball.vx * 0.3, m.ball.z + m.ball.vz * 0.3, 0.3);
    return true;
  }
  // Marquer : l'adversaire le plus proche du côté demandé, entre lui et notre but.
  let cible = null, bs = 1e9;
  for (let i = (1 - p.team) * 11 + 1; i < (1 - p.team) * 11 + 11; i++) {
    const q = m.players[i];
    if (q.sentOff || q === c) continue;
    const x = q.x - p.x, z = q.z - p.z, s = len(x, z) - (x * o.ordreX + z * o.ordreZ) * 0.6;
    if (s < bs) { bs = s; cible = q; }
  }
  if (!cible) return false;
  const gx = -d * HALF_L, nx = gx - cible.x, nz = -cible.z, n = len(nx, nz) || 1;
  courir(p, cible.x + cible.vx * 0.3 + (nx / n) * 1.5, cible.z + cible.vz * 0.3 + (nz / n) * 1.5, 0.4);
  return true;
}

// Receveur d'une passe demandée vers (dx, dz) : le partenaire qu'on vient de piloter, s'il est de ce côté.
export function receveurPilote(m, seat, tient, dx, dz) {
  const a = seat.appel;
  if (a.passe < 0) return -1;
  const p = m.players[seat.pid], q = m.players[a.passe], x = q.x - p.x, z = q.z - p.z, d = len(x, z);
  if (q.sentOff || q === p || q.team !== p.team || d < 2.5 || d > 45) return -1;
  return tient || (x * dx + z * dz) / d > 0.5 ? a.passe : -1;
}
