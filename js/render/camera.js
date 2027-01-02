// Réalisation : caméra latérale qui anticipe le ballon, zoom doux, angles spéciaux
// (penalty, ralentis, menu, présentation).
import * as THREE from '../../vendor/three.module.js';
import { HALF_L, HALF_W, SPOT_DIST } from '../sim/constants.js';
import { clamp } from '../core/math.js';
import { BALL_AT, SCENE_AT, STRIDE } from './snapshot.js';
import { LIGNE_Z } from '../sim/banc.js';

// Géométrie de la caméra de diffusion (rapportée à la distance d = 50 × zoom).
const HEIGHT = 0.4, DEPTH = 0.9, SLIDE = 0.62, AHEAD = -2.5;

// Lissage qui regarde aussi loin devant que derrière : la caméra d'un ralenti connaît la suite, elle n'est jamais en retard.
function lisser(t, sigma) {
  const n = t.length, r = Math.ceil(sigma * 2.5), out = new Float32Array(n);
  const g = Array.from({ length: r + 1 }, (_, k) => Math.exp(-k * k / (2 * sigma * sigma)));
  for (let i = 0; i < n; i++) {
    let s = 0, p = 0;
    for (let k = -r; k <= r; k++) { const w = g[Math.abs(k)]; s += t[clamp(i + k, 0, n - 1)] * w; p += w; }
    out[i] = s / p;
  }
  return out;
}

// Prépare un ralenti : le ballon et le buteur restent dans le cadre du début à la fin.
// `ballon` : x, y, z par image ; `buteur` : x, z par image. Rend position, point visé et champ de chaque image.
export function planRalenti(mode, cote, aspect, ballon, buteur) {
  if (mode !== 'replayGoal') return cadrer(mode, cote, aspect, ballon, buteur, 0).plan;
  // But d'un angle fermé : en suivant trop le buteur, la caméra s'écarte du ballon et perd l'un des deux.
  // La première place d'où l'on voit les deux, sinon celle qui en perd le moins.
  let mieux = null;
  for (const suit of [0.18, 0.09, 0, -0.09]) {
    const c = cadrer(mode, cote, aspect, ballon, buteur, suit);
    if (!mieux || c.perdus < mieux.perdus) mieux = c;
    if (!c.perdus) break;
  }
  return mieux.plan;
}

function cadrer(mode, cote, aspect, ballon, buteur, suit) {
  const n = buteur.length / 2, but = mode === 'replayGoal', de = (k) => new Float32Array(n).map((_, i) => k(i));
  const bx = (i) => ballon[i * 3], by = (i) => ballon[i * 3 + 1], bz = (i) => ballon[i * 3 + 2], sx = (i) => buteur[i * 2], sz = (i) => buteur[i * 2 + 1];
  let px, py, pz;
  if (but) {
    // Derrière le but, assez haut pour passer au-dessus des photographes.
    px = de(() => cote * (HALF_L + 8.5)); py = de(() => 4.3);
    pz = lisser(de((i) => clamp((bz(i) + sz(i)) * suit, -5, 5) + 2.5), 24);
  } else {
    // Le long de la touche, au ras de la pelouse ; plus loin quand le buteur est loin du ballon.
    px = lisser(de((i) => clamp((bx(i) + sx(i)) / 2 - cote * 4, -HALF_L, HALF_L)), 24);
    pz = lisser(de((i) => Math.min(Math.max(bz(i), sz(i)) + clamp(9 + Math.abs(bx(i) - sx(i)) * 0.5, 12, 24), HALF_W + 4)), 24);
    py = de(() => 2.1);
  }
  // Angles sous lesquels la caméra voit le ballon et le buteur, des pieds à la tête.
  const angle = (i, x, y, z) => {
    const dx = x - px[i], dy = y - py[i], dz = z - pz[i];
    return but ? [Math.atan2(dz * cote, -dx * cote), Math.atan2(dy, Math.hypot(dx, dz))] : [Math.atan2(dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))];
  };
  // Le bas de l'image appartient aux sous-titres : le ballon reste au-dessus.
  const MAX = 32 * Math.PI / 180, bord = 0.08, BAS = 0.225, large = (v) => Math.atan(Math.tan(v) * aspect);
  const vus = Array.from({ length: n }, (_, i) => {
    const b = angle(i, bx(i), by(i), bz(i));
    return [b, [b[0], b[1] - BAS], angle(i, sx(i), 0, sz(i)), angle(i, sx(i), 1.9, sz(i))];
  });
  // Le milieu des deux ; trop écartés pour un seul cadre, c'est le ballon qui compte.
  const viser = (q, lim) => lisser(de((i) => {
    const v = vus[i].map((a) => a[q]), lo = Math.min(...v), hi = Math.max(...v), b = v[0], m = (lo + hi) / 2;
    return clamp(m, b - lim, b + lim);
  }), 11);
  const lacet = viser(0, large(MAX) - bord), tangage = viser(1, MAX - bord);
  const besoin = de((i) => {
    const e = (q) => Math.max(...vus[i].map((a, k) => (k && Math.abs(a[q] - vus[i][0][q]) > 2 * (q ? MAX : large(MAX)) - 2 * bord ? 0 : Math.abs(a[q] - (q ? tangage : lacet)[i])))) + bord;
    return Math.max(e(1), Math.atan(Math.tan(Math.min(e(0), 1.4)) / aspect), 0.29);
  });
  // Le champ s'ouvre avant d'en avoir besoin, puis se referme doucement.
  const champ = lisser(de((i) => { let m = 0; for (let k = -22; k <= 22; k++) m = Math.max(m, besoin[clamp(i + k, 0, n - 1)]); return Math.min(m, MAX + 0.015); }), 12);
  let perdus = 0;
  for (let i = 0; i < n; i++) if ([2, 3].some((k) => [0, 1].some((q) => Math.abs(vus[i][k][q] - (q ? tangage : lacet)[i]) > (q ? MAX : large(MAX)) - 0.03))) perdus++;
  const plan = new Float32Array(n * 7);
  for (let i = 0; i < n; i++) {
    const h = Math.cos(tangage[i]), a = lacet[i], d = Math.hypot((bx(i) + sx(i)) / 2 - px[i], (bz(i) + sz(i)) / 2 - pz[i]);
    const ux = but ? -cote * Math.cos(a) * h : Math.sin(a) * h, uz = but ? cote * Math.sin(a) * h : -Math.cos(a) * h;
    plan.set([px[i], py[i], pz[i], px[i] + ux * d, py[i] + Math.sin(tangage[i]) * d, pz[i] + uz * d, champ[i] * 360 / Math.PI], i * 7);
  }
  return { plan, perdus };
}

export class Director {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(27, 16 / 9, 0.5, 600);
    this.pos = new THREE.Vector3(0, 26, 52);
    this.look = new THREE.Vector3(0, 0, 0);
    this.wantPos = new THREE.Vector3();
    this.wantLook = new THREE.Vector3();
    this.tx = 0; this.tz = 0; this.vx = 0; this.vz = 0;
    this.zoom = 1;
    this.mode = 'menu';
    this.t = 0;
    this.shake = 0;
  }

  cut(mode) {
    this.mode = mode;
    this.fresh = true;
    this.t = 0;
  }

  // Le point (x, y, z) reste-t-il dans la zone utile de l'écran avec ce zoom ?
  inFrame(zoom, fov, aspect, x, y, z, sideLimit, low, high) {
    const d = 50 * zoom;
    const cx = this.tx * 0.93, cy = d * HEIGHT, cz = this.tz * SLIDE + d * DEPTH;
    let fx = this.tx - cx, fy = 0.4 - cy, fz = this.tz + AHEAD - cz;
    const fl = Math.hypot(fx, fy, fz);
    fx /= fl; fy /= fl; fz /= fl;
    const rl = Math.hypot(fz, fx);
    const rx = -fz / rl, rz = fx / rl;
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
    const vx = x - cx, vy = y - cy, vz = z - cz;
    const depth = vx * fx + vy * fy + vz * fz;
    if (depth < 1) return false;
    const t = depth * Math.tan((fov * Math.PI) / 360);
    const sx = (vx * rx + vz * rz) / (t * aspect);
    const sy = (vx * ux + vy * uy + vz * uz) / t;
    return Math.abs(sx) <= sideLimit && sy >= low && sy <= high;
  }

  framed(zoom, fov, aspect, info, bx, by, bz) {
    if (!this.inFrame(zoom, fov, aspect, bx, by, bz, 0.84, -0.62, 0.8)) return false;
    const f = info.frame;
    for (let i = 0; i < info.seats.length; i++) {
      const k = info.seats[i] * STRIDE;
      if (!this.inFrame(zoom, fov, aspect, f[k], 1, f[k + 1], 0.9, -0.72, 0.82)) return false;
    }
    return true;
  }

  // Nombre de joueurs entre la caméra de célébration (côté `side`) et le buteur.
  blockers(f, pid, x, z, side) {
    let n = 0;
    for (let i = 0; i < 23; i++) {
      if (i === pid) continue;
      const dz = (f[i * STRIDE + 1] - z) * side;
      if (dz < -0.5 || dz > 9) continue;
      // La caméra est décalée vers le centre à mesure qu'elle s'éloigne.
      const lane = x - Math.sign(x || 1) * 3.5 * (dz / 8);
      if (Math.abs(f[i * STRIDE] - lane) < 1.6) n++;
    }
    return n;
  }

  // info : { seats: [pid], frame, replaySide, focusPid }
  update(dt, info) {
    this.t += dt;
    const f = info.frame;
    const bx = f[BALL_AT], by = f[BALL_AT + 1], bz = f[BALL_AT + 2];
    const cam = this.camera;
    let fov = 27;
    let stiff = 6;
    const p = this.wantPos, l = this.wantLook;

    if (this.mode === 'broadcast') {
      const lead = clamp(f[BALL_AT + 3] * 0.42, -7, 7);
      const goalX = clamp(bx + lead, -HALF_L + 15, HALF_L - 15);
      const goalZ = clamp(bz * 0.66, -16, 19);
      if (this.fresh) { this.tx = goalX; this.tz = goalZ; this.vx = 0; this.vz = 0; }
      // Ressort amorti critique : suit le ballon sans à-coups.
      const h = Math.min(dt, 0.05);
      this.vx += ((goalX - this.tx) * 14 - this.vx * 7.5) * h;
      this.vz += ((goalZ - this.tz) * 10 - this.vz * 6.3) * h;
      this.tx += this.vx * h; this.tz += this.vz * h;

      // Zoom : resserré près des buts, élargi tant que le ballon ou un joueur contrôlé sort du cadre.
      let want = 1 - clamp((Math.abs(bx) - 26) / 24, 0, 1) * 0.12;
      want += by > 3 ? Math.min(0.2, (by - 3) * 0.03) : 0;
      // Écrans étroits (mobile en portrait) : on recule davantage.
      const aspect = cam.aspect;
      if (aspect < 1.3) want *= 1 + (1.3 - aspect) * 0.45;
      const max = aspect < 1 ? 2.3 : 1.85;
      want = clamp(want, 0.86, max);
      while (want < max && !this.framed(want, fov, aspect, info, bx, by, bz)) want += 0.04;
      this.zoom += (want - this.zoom) * Math.min(1, dt * (want > this.zoom ? 4.5 : 1.1));
      if (this.fresh) this.zoom = want;
      const d = 50 * this.zoom;
      p.set(this.tx * 0.93, d * HEIGHT, this.tz * SLIDE + d * DEPTH);
      l.set(this.tx, 0.4, this.tz + AHEAD);
      stiff = 0;
    } else if (this.mode === 'penalty') {
      const d = info.penaltyDir;
      const spot = d * (HALF_L - SPOT_DIST);
      const follow = clamp((bx - spot) * d, 0, 6);
      p.set(spot - d * (10.5 - follow * 0.3), 3.9, 0.6);
      l.set(d * HALF_L, 0.9, bz * 0.25);
      fov = cam.aspect < 1 ? 54 : 34;
      stiff = 5;
    } else if (info.plan && (this.mode === 'replayGoal' || this.mode === 'replaySide')) {
      const P = info.plan, n = P.length / 7, u = clamp(info.planAt, 0, n - 1), a = Math.floor(u) * 7, b = Math.min(Math.floor(u) + 1, n - 1) * 7, w = u - Math.floor(u);
      const v = (q) => P[a + q] + (P[b + q] - P[a + q]) * w;
      p.set(v(0), v(1), v(2)); l.set(v(3), v(4), v(5)); fov = v(6);
      stiff = 0;
    } else if (this.mode === 'celebrate') {
      const k = info.focusPid * STRIDE;
      const x = f[k], z = f[k + 1];
      // On filme le buteur du côté où personne ne passe devant l'objectif.
      if (this.fresh) this.celebrateSide = this.blockers(f, info.focusPid, x, z, 1) <= this.blockers(f, info.focusPid, x, z, -1) ? 1 : -1;
      p.set(x - Math.sign(x || 1) * 3.5, 3.3, z + this.celebrateSide * 8);
      l.set(x, 1.2, z);
      fov = 36;
      stiff = 3;
    } else if (this.mode === 'change') {
      // Un changement : posée sur la pelouse, face aux bancs. Elle voit le numéro de celui qui sort et le visage de celui qui entre.
      const c = (this.quiEntre = f[SCENE_AT] >= 0 ? f[SCENE_AT] : this.quiEntre ?? 0) < 11 ? -1 : 1, x = c * 6, large = cam.aspect < 1 ? 1.9 : 1;
      p.set(x - c * 2.6, 1.95, LIGNE_Z + 10.6 * large);
      l.set(x + c * 0.45, 1.25, LIGNE_Z);
      fov = 30;
      stiff = 2;
    } else if (this.mode === 'intro') {
      const s = Math.min(1, this.t / 11);
      p.set(-20 + s * 40, 2.4 + s * 1.2, 11.5);
      l.set(-12 + s * 24, 1.2, 0);
      fov = 40;
      stiff = 3;
    } else if (this.mode === 'wide') {
      p.set(Math.sin(this.t * 0.2) * 14, 34, 64);
      l.set(0, 0, 0);
      fov = 32;
      stiff = 2;
    } else {
      // Menu : lente rotation à l'intérieur du stade.
      const a = this.t * 0.05 + 0.9;
      p.set(Math.cos(a) * 52, 17 + Math.sin(this.t * 0.11) * 4, Math.sin(a) * 34);
      l.set(bx * 0.6, 1, bz * 0.6);
      fov = 42;
      stiff = 1.6;
    }

    if (stiff === 0 || this.fresh) { this.pos.copy(p); this.look.copy(l); }
    else {
      const k = 1 - Math.exp(-stiff * dt);
      this.pos.lerp(p, k);
      this.look.lerp(l, Math.min(1, k * 1.6));
    }
    this.fresh = false;
    cam.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake -= dt;
      const a = Math.max(0, this.shake) * 0.5;
      cam.position.x += Math.sin(this.t * 61) * a;
      cam.position.y += Math.sin(this.t * 47) * a;
    }
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
}
