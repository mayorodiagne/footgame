// Ce gardien va-t-il toucher le ballon ? Les règles le savent à l'image du contact ; le dessin doit le savoir avant, sinon il tend la main
// jusqu'à un ballon qui va entrer. On refait donc ici, à l'avance, le calcul de keeperContact (keeper.js) : même élan, même ballon, mêmes distances.
// Rien ne revient dans la simulation. Le test GM1 compare cette annonce à ce qui arrive vraiment.
import { ACT, DT } from '../sim/constants.js';
import { Ball } from '../sim/ball.js';
import { couvre } from '../sim/parades.js';

const LOIN = 48;                 // pas de jeu regardés d'avance, au plus
const VERS = 3;                  // le ballon va vers le but à cette vitesse au moins (m/s)
const b = new Ball(), K = { actionT: 0, gk: { geste: 0 } }, H = Math.hypot;
const clamp = (v, a, z) => Math.max(a, Math.min(z, v)), lerp = (a, z, t) => a + (z - a) * t;

// Le contact pendant un pas de jeu, le ballon allant de (x0, z0) à sa place actuelle : comme dans keeperContact.
function touche(k, x, z, t, x0, z0) {
  const plonge = k.action === ACT.DIVE, e = clamp(t / 0.24, 0, 1), portee = 0.3 + e + (k.look.height - 1.85) * 0.6;
  for (let s = 0; s <= 4; s++) {
    const bx = lerp(x0, b.x, s / 4), bz = lerp(z0, b.z, s / 4);
    if (plonge) {
      const ux = k.actionX, uz = k.actionZ, a = clamp((bx - x) * ux + (bz - z) * uz, -0.3, portee), w = clamp(0.35 + a / portee, 0, 1);
      const dx = bx - x - ux * a, dz = bz - z - uz * a, dy = b.y - lerp(1, k.gk.diveY, e) * w - (1 - w) * 0.6;
      if (dx * dx + dz * dz + dy * dy * 0.6 < 0.25) return true;
    } else {
      const u = (bz - z) * k.gk.diveSide; K.actionT = t; K.gk.geste = k.gk.geste;
      if (Math.abs(bx - x) < 0.34 && u > -0.52 && u < couvre(K, u, b.y) && b.y < 2.25) return true;
    }
  }
  return false;
}

/** Vrai quand il plonge ou se détend vers un ballon qui file au but et que, d'après les règles, il ne le touchera pas. */
export function manquera(m, k) {
  const r = m.ball, d = m.dir(k.team);
  if ((k.action !== ACT.DIVE && k.action !== ACT.PARADE) || m.phase !== 'play' || m.holder >= 0 || m.lastTouch === k.id || -r.vx * d < VERS) return false;
  b.x = r.x; b.y = r.y; b.z = r.z; b.vx = r.vx; b.vy = r.vy; b.vz = r.vz; b.curl = r.curl; b.dip = r.dip; b.wet = r.wet; b.goalSide = r.goalSide; b.outKind = r.outKind; b.outside = r.outside;
  let x = k.x, z = k.z, vx = k.vx, vz = k.vz, t = k.actionT;
  for (let i = 0; i < LOIN; i++) {
    if (b.goalSide || b.outKind || (b.x - x) * d < -1.6) return true;      // passé
    t += DT; if (t >= k.actionDur) return true;
    const f = 1 - (k.action === ACT.DIVE ? (t > k.actionDur * 0.55 ? 6 : 0.6) : 4.5) * DT; vx *= f; vz *= f; x += vx * DT; z += vz * DT;
    const x0 = b.x, z0 = b.z; b.step(DT);
    if (b.goalSide || b.outKind) return true;
    if (k.kickCd <= (i + 1) * DT && touche(k, x, z, t, x0, z0)) return false;
  }
  return true;
}
