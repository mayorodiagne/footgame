// Le ballon tel qu'on le voit. Pendant l'élan d'une frappe, la simulation l'amène d'elle-même sur le pied (actions.js, guideBall) : à l'image,
// il changeait de direction tout seul. Ici il garde sa route, le pied va le chercher là où il est, et l'écart se perd en roulant.
// Rien de tout cela ne revient dans la simulation : le jeu se décide toujours sur le vrai ballon.
import { DT } from '../sim/constants.js';

export const ECART = { max: 0.42, corps: 0.3, jambe: 0.52, roule: 2.6, temps: 0.5, prise: 0.68, delai: 0.09, tot: 0.025, libre: 0.45, borne: 0.15 };      // du pied (m), du corps du frappeur au plus près et au plus loin (m), distance et temps où l'écart se perd ; frappe trop proche pour commencer à le suivre (s) ; jamais plus de `libre` + `borne` du vrai ballon (m)
const vus = new WeakMap(), H = Math.hypot;

// Celui qui va frapper un ballon encore libre de ses mains, et le temps qu'il lui reste.
function frappeur(m) {
  const b = m.ball;
  if (m.phase !== 'play' || m.holder >= 0 || b.y > 0.5) return null;
  for (const p of m.players) { const f = p.plan; if (f && f.guide && p.action === f.action && f.contact - p.actionT > 1e-6 && H(b.x - p.x, b.z - p.z) <= 2.2) return p; }
  return null;
}

// Le joueur que le ballon va encore rejoindre, quand la simulation l'a déjà dévié ou donné ; null si c'est fait.
function attendre(m, s, x0, z0) {
  const b = m.ball; let q = s.attend;
  if (m.phase !== 'play' || m.holder >= 0 || b.y > 1.3) return null;
  if (!q) {
    if (H(b.vx - s.vx, b.vz - s.vz) < 3 || m.lastTouch < 0) return null;
    q = m.players[m.lastTouch]; if (q.action || q.plan || q.role === 'GK') return null;
    s.lx = x0; s.lz = z0; s.lvx = s.vx; s.lvz = s.vz; s.te = 0;
  }
  const rx = s.lx - q.x, rz = s.lz - q.z, d = H(rx, rz);
  return d > ECART.prise && d < 1.8 && s.te < ECART.delai && rx * (s.lvx - q.vx) + rz * (s.lvz - q.vz) < 0 ? q : null;
}

/** Place et vitesse du ballon à dessiner, pour l'état présent du match. Appelée autant qu'on veut par pas : elle n'avance qu'avec lui. */
export function ballonVu(m) {
  const b = m.ball; let s = vus.get(m);
  if (!s) vus.set(m, s = { pas: -9, x: 0, z: 0, vx: 0, vz: 0, ox: 0, oz: 0, lx: 0, lz: 0, lvx: 0, lvz: 0, px: 0, pz: 0, te: 0, suit: null, attend: null });
  if (m.steps === s.pas) { if (!s.suit && !s.ox && !s.oz) { s.x = b.x; s.z = b.z; s.vx = b.vx; s.vz = b.vz; } return s; }
  const suite = m.steps === s.pas + 1 && H(b.x - s.px, b.z - s.pz) < 1.2, x0 = s.x, z0 = s.z; let p = suite ? frappeur(m) : null;
  if (p && s.suit !== p && p.plan.contact - p.actionT < ECART.tot) p = null;      // le pied est déjà là : plus le temps d'y mener le ballon en douceur
  s.pas = m.steps;
  if (!suite) { s.ox = s.oz = 0; s.suit = s.attend = null; }
  else if (p) {
    s.attend = null;
    if (s.suit !== p) { s.suit = p; s.lx = x0; s.lz = z0; s.lvx = s.vx; s.lvz = s.vz; s.te = 0; }      // sa route à lui, depuis l'image d'avant
    s.lx += s.lvx * DT; s.lz += s.lvz * DT; s.te += DT;
    // Où il serait au contact, sans sortir de la portée du pied ni entrer dans le corps.
    const f = p.plan, t = f.contact - p.actionT, cx = p.x + p.vx * t, cz = p.z + p.vz * t, tx = cx + f.dx * 0.42, tz = cz + f.dz * 0.42;
    let ex = s.lx + s.lvx * t - tx, ez = s.lz + s.lvz * t - tz; const e = H(ex, ez); let k = e > ECART.max ? ECART.max / e : 1;
    const la = () => H(tx + ex * k - cx, tz + ez * k - cz); while (k > 0.05 && (la() < ECART.corps || la() > ECART.jambe)) k -= 0.05;
    // Ce qui manque pour y être se prend peu à peu, en courbe : jamais un coude.
    k = Math.max(0, k); const w = (s.te / (s.te + t)) ** 2; s.ox = s.lx - ex * (1 - k) * w - b.x; s.oz = s.lz - ez * (1 - k) * w - b.z;
  } else if ((s.attend = attendre(m, s, x0, z0))) {
    // Contrôlé ou dévié d'un mètre : il roule encore jusqu'au pied, puis seulement il change de route.
    s.suit = null; s.lx += s.lvx * DT; s.lz += s.lvz * DT; s.te += DT; s.ox = s.lx - b.x; s.oz = s.lz - b.z;
  } else {
    s.suit = null;
    if (s.ox || s.oz) {
      const k = m.holder >= 0 ? 0.6 : Math.exp(-H(b.vx, b.vz) * DT / ECART.roule - DT / ECART.temps); s.ox *= k; s.oz *= k;
      if (H(s.ox, s.oz) < 0.004) s.ox = s.oz = 0;
    }
  }
  const e = H(s.ox, s.oz); if (e > ECART.libre) { const k = (ECART.libre + ECART.borne * Math.tanh((e - ECART.libre) / ECART.borne)) / e; s.ox *= k; s.oz *= k; }      // en douceur : l'écart plafonne, il ne bute pas
  s.px = b.x; s.pz = b.z; s.x = b.x + s.ox; s.z = b.z + s.oz;
  if (suite && (p || s.attend)) { s.vx = (s.x - x0) / DT; s.vz = (s.z - z0) / DT; } else { s.vx = b.vx; s.vz = b.vz; }
  return s;
}
