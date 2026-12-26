// Gardien dirigé à la main (Options, Gardien : Manuel).
//   Geste, en défense     prend le gardien ; encore Geste, ou changer de joueur : on rend la main à un joueur de champ
//   directions            il se déplace sans quitter le ballon des yeux ; avec Sprint, il court
//   Tacle + haut ou bas   il plonge de ce côté ; vers le ballon tout proche, il se couche dans les pieds
//   Tacle sans direction  il reste debout, prêt à capter ce qui vient sur lui ; ballon haut : il saute
// Le jeu règle la hauteur et la longueur du plongeon ; le côté et le moment sont au joueur.
import { ACT } from './constants.js';
import { clamp, len, lerp } from '../core/math.js';
import { PRED_N, PRED_DT } from './match.js';
import { assignSeat } from './control.js';
import { inOwnBox } from './keeper.js';
import { sauter, seCoucher } from './sortie.js';
import { doTackle } from './actions.js';
import { liberer } from './partenaire.js';

const PIEDS = 3.2;            // attaquant assez près pour se coucher dans ses pieds (m)
const LONG = 4.4, COURT = 2.2;      // vitesse du plongeon (m/s) : la même limite que le gardien de l'ordinateur

export function prendreLesGants(m, seat) {
  const k = m.keeperOf(seat.team);
  if (k.sentOff || k.human >= 0 || m.keeperFrozen > 0 ||      // penalty : le côté se choisit avant la frappe
     m.holder === k.id || m.owner === k.id) return false;
  liberer(m, seat.appel.pid, seat.index); seat.appel.pid = -1; seat.appel.pilote = false;      // le partenaire envoyé reprend sa place
  assignSeat(m, seat, k.id);
  seat.gants = true; seat.charge = ''; seat.buffer.type = ''; seat.marque = -1; seat.choix = false; seat.geste = -1;
  seat.lastManual = m.time;
  m.emit('switch', seat.team, k.id);
  return true;
}

// Où et quand le ballon passe à la hauteur du gardien.
const croise = { z: 0, y: 0, t: 9 };
function passage(m, k) {
  const d0 = m.dir(k.team), pr = m.pred, b = m.ball, ku = -k.x * d0;
  let u0 = -b.x * d0, z0 = b.z, y0 = b.y;
  croise.t = 9;
  for (let i = 1; i < PRED_N; i++) {
    const u = -pr[i * 3] * d0, z = pr[i * 3 + 2], y = pr[i * 3 + 1];
    if (u >= ku && u0 < ku) { const f = (ku - u0) / (u - u0); croise.z = lerp(z0, z, f); croise.y = lerp(y0, y, f); croise.t = (i - 1 + f) * PRED_DT; break; }
    u0 = u; z0 = z; y0 = y;
  }
  return croise;
}

export function piloterGardien(m, seat, k, input, ix, iz, plonge) {
  if (k.action === ACT.CLAIM) return;
  k.mx = ix; k.mz = iz;
  k.sprint = !!input.sprint && len(ix, iz) > 0.12;
  if (len(k.vx, k.vz) > 5.5) k.gk.parti = m.time;      // lancé, il fait barrage mais capte mal, comme dans une sortie
  if (!plonge || m.locked(k) || k.tackleCd > 0) return;
  const b = m.ball, dx = b.x - k.x, dz = b.z - k.z, d = len(dx, dz) || 1, l = len(ix, iz), d0 = m.dir(k.team);
  const vers = l > 0.2 ? (ix * dx + iz * dz) / (l * d) : 0, porte = m.owner >= 0 && m.players[m.owner].team !== k.team;
  k.gk.bon = m.time - k.gk.appui > 0.5; k.gk.appui = m.time;
  // Hors de sa surface, il n'a que ses pieds.
  if (d < 2 && !inOwnBox(m, k.team, b.x, b.z)) { doTackle(m, k, false); return; }
  if (!inOwnBox(m, k.team, k.x, k.z)) return;
  if (d < PIEDS && b.y < 1 && (l <= 0.2 ? porte : vers > 0.7)) { seCoucher(m, k); return; }
  const c = passage(m, k);
  if (l <= 0.2 || Math.abs(iz) / l < 0.35) {
    if (c.t < 0.5 && c.y > 1.9 && c.y < 2.75 && Math.abs(c.z - k.z) < 1.1) sauter(m, k, Math.max(0.06, c.t), c.y, { x: k.x, z: c.z });
    return;
  }
  const cote = Math.sign(iz), ecart = (c.z - k.z) * cote, vient = c.t < 1.2 && ecart > 0;
  m.setAction(k, ACT.DIVE, 0.95, 0, cote);
  k.vx = 0; k.vz = cote * (vient ? clamp((ecart - 0.75) / Math.max(c.t, 0.16), COURT, LONG + (k.attrs.keep - 82) * 0.04) : LONG);
  k.gk.diveSide = cote; k.gk.diveY = vient ? clamp(c.y, 0.2, 2.25) : 0.6; k.gk.cote = cote;
  k.facing = d0 > 0 ? 0 : Math.PI;
}
