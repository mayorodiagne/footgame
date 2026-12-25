// Ballon : objet physique indépendant (gravité, rebonds, frottements, effet, poteaux, filet).
import {
  GRAVITY, HALF_L, HALF_W, GOAL_HALF_W, GOAL_H, GOAL_DEPTH, POST_R, BALL_R,
} from './constants.js';

const AIR_DRAG = 0.0105;
const WALL_X = HALF_L + 5.2;
const WALL_Z = HALF_W + 4.2;

export class Ball {
  constructor() {
    this.wet = false;
    this.netHit = { side: 0, x: 0, y: 0, z: 0, power: 0, seq: 0 };
    this.reset(0, 0);
  }

  reset(x, z, y = BALL_R) {
    this.x = x; this.y = y; this.z = z;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.curl = 0;      // effet latéral (rad/s) : courbe la trajectoire
    this.dip = 0;       // effet plongeant (m/s² ajoutés vers le bas)
    this.goalSide = 0;  // +1/-1 quand le ballon a entièrement franchi la ligne dans un but
    this.outKind = 0;   // 0 en jeu, 1 touche, 2 ligne de but
    this.outX = 0; this.outZ = 0;
    this.hitPost = 0;   // vitesse d'impact sur un montant pendant le dernier pas
    this.hitBar = false; // le dernier montant touché est la barre transversale
    this.bounce = 0;
    this.netImpact = 0;
    this.outside = Math.abs(x) > HALF_L + BALL_R || Math.abs(z) > HALF_W + BALL_R;
  }

  kick(vx, vy, vz, curl = 0, dip = 0) {
    this.vx = vx; this.vy = vy; this.vz = vz; this.curl = curl; this.dip = dip;
    if (vy > 0.5 && this.y < BALL_R + 0.01) this.y = BALL_R + 0.012;
  }

  speed() { return Math.sqrt(this.vx * this.vx + this.vy * this.vy + this.vz * this.vz); }

  // Avance d'un pas fixe, avec sous-pas pour ne jamais traverser un montant ou le filet.
  step(dt) {
    this.hitPost = 0; this.bounce = 0; this.netImpact = 0;
    const n = Math.max(1, Math.ceil((this.speed() * dt) / 0.05));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.sub(h);
  }

  sub(h) {
    const px = this.x, py = this.y, pz = this.z;
    const airborne = this.y > BALL_R + 0.004 || this.vy > 0.01;
    if (airborne) {
      this.vy -= (GRAVITY + this.dip) * h;
      const s = this.speed();
      const k = Math.max(0, 1 - AIR_DRAG * s * h);
      this.vx *= k; this.vy *= k; this.vz *= k;
    } else {
      this.vy = 0;
      this.dip = 0;
      const s = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
      if (s > 0) {
        const mu = this.wet ? 1.5 : 2.3;
        const ns = Math.max(0, s - (mu + AIR_DRAG * 0.8 * s * s) * h);
        const k = ns / s;
        this.vx *= k; this.vz *= k;
      }
      this.curl *= 1 - 2.5 * h;
    }
    if (this.curl !== 0) {
      // Effet Magnus : accélération perpendiculaire à la vitesse horizontale.
      const c = this.curl * 0.16 * h;
      const vx = this.vx, vz = this.vz;
      this.vx += -vz * c;
      this.vz += vx * c;
      this.curl *= 1 - 0.55 * h;
    }
    this.x += this.vx * h;
    this.y += this.vy * h;
    this.z += this.vz * h;

    if (this.y < BALL_R) {
      this.y = BALL_R;
      if (this.vy < -1.1) {
        this.bounce = -this.vy;
        this.vy = -this.vy * (this.wet ? 0.5 : 0.6);
        const keep = this.wet ? 0.9 : 0.8;
        this.vx *= keep; this.vz *= keep;
        this.curl *= 0.5;
      } else {
        this.vy = 0;
      }
    }

    if (this.x > HALF_L - GOAL_DEPTH - 1) this.collideGoal(1, px, py, pz);
    else if (this.x < GOAL_DEPTH + 1 - HALF_L) this.collideGoal(-1, px, py, pz);
    if (this.outside || Math.abs(this.x) > HALF_L + BALL_R || Math.abs(this.z) > HALF_W + BALL_R) this.checkLines(px, py, pz);

    // Panneaux publicitaires : le ballon sorti reste dans l'enceinte.
    if (this.x > WALL_X) { this.x = WALL_X; this.vx *= -0.3; }
    if (this.x < -WALL_X) { this.x = -WALL_X; this.vx *= -0.3; }
    if (this.z > WALL_Z) { this.z = WALL_Z; this.vz *= -0.3; }
    if (this.z < -WALL_Z) { this.z = -WALL_Z; this.vz *= -0.3; }
  }

  // Collision sphère contre un point (cx,cy,cz) d'un montant.
  pushFrom(cx, cy, cz) {
    const dx = this.x - cx, dy = this.y - cy, dz = this.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    const r = BALL_R + POST_R;
    if (d2 >= r * r) return;
    const d = Math.sqrt(d2) || 1e-6;
    const nx = dx / d, ny = dy / d, nz = dz / d;
    this.x = cx + nx * r; this.y = cy + ny * r; this.z = cz + nz * r;
    const vn = this.vx * nx + this.vy * ny + this.vz * nz;
    if (vn < 0) {
      const e = 1.72; // restitution 0,72
      this.vx -= e * vn * nx; this.vy -= e * vn * ny; this.vz -= e * vn * nz;
      this.hitPost = Math.max(this.hitPost, -vn);
      this.hitBar = Math.abs(cz) < GOAL_HALF_W;
      this.curl *= 0.3; this.dip *= 0.3;
    }
  }

  collideGoal(side, px, py, pz) {
    const lineX = side * HALF_L;
    if (Math.abs(this.x - lineX) > GOAL_DEPTH + 1) return;
    // Poteaux (cylindres verticaux) et barre transversale.
    if (this.y <= GOAL_H + POST_R) {
      this.pushFrom(lineX, this.y, GOAL_HALF_W + POST_R);
      this.pushFrom(lineX, this.y, -GOAL_HALF_W - POST_R);
    } else {
      this.pushFrom(lineX, GOAL_H + POST_R, GOAL_HALF_W + POST_R);
      this.pushFrom(lineX, GOAL_H + POST_R, -GOAL_HALF_W - POST_R);
    }
    if (Math.abs(this.z) < GOAL_HALF_W + POST_R) this.pushFrom(lineX, GOAL_H + POST_R, this.z);

    // Filet : parois fines infranchissables, de l'intérieur comme de l'extérieur.
    const u = side * this.x - HALF_L;       // profondeur derrière la ligne
    const pu = side * px - HALF_L;
    if (u <= 0) return;
    const W = GOAL_HALF_W + POST_R * 2, H = GOAL_H + POST_R * 2, D = GOAL_DEPTH;
    const wasInside = pu > 0 && pu < D && Math.abs(pz) < W && py < H;
    const wasMouth = pu <= 0 && Math.abs(pz) < W && py < H;
    if (wasInside || wasMouth) {
      let power = 0;
      if (u > D - BALL_R) {
        this.x = side * (HALF_L + D - BALL_R);
        power = Math.max(power, Math.abs(this.vx));
        this.vx *= -0.08;
      }
      if (Math.abs(this.z) > W - BALL_R) {
        this.z = Math.sign(this.z) * (W - BALL_R);
        power = Math.max(power, Math.abs(this.vz));
        this.vz *= -0.08;
      }
      if (this.y > H - BALL_R) {
        this.y = H - BALL_R;
        power = Math.max(power, Math.abs(this.vy));
        this.vy *= -0.08;
      }
      if (power > 0.4) {
        this.vx *= 0.45; this.vz *= 0.45; this.curl = 0; this.dip = 0;
        this.recordNet(side, power);
      }
    } else if (u < D + BALL_R && Math.abs(this.z) < W + BALL_R && this.y < H + BALL_R) {
      // Vient de l'extérieur : repoussé par la face traversée.
      let power = 0;
      if (py >= H) {
        this.y = H + BALL_R; power = Math.abs(this.vy);
        this.vy = Math.abs(this.vy) * 0.25; this.vx *= 0.8; this.vz *= 0.8;
      } else if (Math.abs(pz) >= W) {
        this.z = Math.sign(pz) * (W + BALL_R); power = Math.abs(this.vz);
        this.vz *= -0.2; this.vx *= 0.6;
      } else if (pu >= D) {
        this.x = side * (HALF_L + D + BALL_R); power = Math.abs(this.vx);
        this.vx *= -0.2; this.vz *= 0.6;
      } else {
        // Cas rasant près du montant : on recule à la position précédente.
        this.x = px; this.y = py; this.z = pz;
        this.vx *= -0.3; this.vz *= 0.3;
      }
      this.curl = 0;
      if (power > 0.4) this.recordNet(side, power);
    }
  }

  recordNet(side, power) {
    this.netImpact = Math.max(this.netImpact, power);
    const n = this.netHit;
    if (power > 1.5) {
      n.side = side; n.x = this.x; n.y = this.y; n.z = this.z; n.power = power; n.seq++;
    }
  }

  // Franchissement des lignes : le ballon doit avoir entièrement dépassé la ligne.
  checkLines(px, py, pz) {
    const ax = Math.abs(this.x), az = Math.abs(this.z);
    const out = ax > HALF_L + BALL_R || az > HALF_W + BALL_R;
    if (out && !this.outside) {
      this.outside = true;
      if (ax > HALF_L + BALL_R && Math.abs(px) <= HALF_L + BALL_R) {
        if (az < GOAL_HALF_W && this.y < GOAL_H) {
          this.goalSide = Math.sign(this.x);
        } else {
          this.outKind = 2;
        }
      } else {
        this.outKind = 1;
      }
      this.outX = this.x; this.outZ = this.z;
    } else if (!out && this.outside && this.goalSide === 0 && this.outKind === 0) {
      this.outside = false;
    }
  }
}
