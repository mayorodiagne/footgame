// Ambiance du stade : excitation de chaque camp selon l'action, le score et la minute.
import { HALF_L } from '../sim/constants.js';
import { clamp } from '../core/math.js';

export class Mood {
  constructor() { this.reset(); }

  reset() {
    this.ex0 = 0.15; this.ex1 = 0.15;
    this.tension = 0; this.dangerTeam = 0;
    this.burst = [0, 0]; this.silence = [0, 0];
    this.ola = false; this.olaT = 0; this.flash = 0.004; this.flashBoost = 0;
    this.time = 0; this.quiet = 0;
  }

  goal(team, seconds = 9) {
    this.burst[team] = seconds;
    this.silence[1 - team] = seconds * 0.8;
    this.silence[team] = 0;
    this.flashBoost = seconds * 0.6;
    this.olaT = 0;
  }

  cheer(team, amount = 2) { this.burst[team] = Math.max(this.burst[team], amount); }

  update(dt, m) {
    this.time += dt;
    let tension = 0, team = m.possTeam;
    if (m.phase === 'play') {
      const d = m.dir(team);
      const u = m.ball.x * d;
      tension = clamp((u - 14) / (HALF_L - 20), 0, 1) * clamp(1.25 - Math.abs(m.ball.z) / 34, 0.3, 1);
      if (m.shot.active) tension = Math.max(tension, 0.9);
    } else if (m.phase === 'setpiece' && (m.sp.type === 'penalty' || m.sp.type === 'corner')) {
      team = m.sp.team;
      tension = m.sp.type === 'penalty' ? 0.85 : 0.5;
    }
    this.tension += (tension - this.tension) * Math.min(1, dt * (tension > this.tension ? 5 : 1.6));
    this.dangerTeam = team;
    this.quiet = this.tension < 0.25 ? this.quiet + dt : 0;

    // Le camp qui encaisse reste abattu tant que le but se fête et se revoit.
    if (m.phase === 'goal' && m.goalTeam >= 0) this.silence[1 - m.goalTeam] = Math.max(this.silence[1 - m.goalTeam], 3);

    const minute = m.minute();
    const diff = m.score[0] - m.score[1];
    const late = minute > 70 ? (Math.abs(diff) <= 1 ? 0.12 : -0.03) : 0;
    for (let t = 0; t < 2; t++) {
      const lead = t === 0 ? diff : -diff;
      let v = 0.16 + late + clamp(lead, -3, 3) * 0.035;
      v += team === t ? this.tension * 0.55 : this.tension * 0.2;
      if (this.silence[t] > 0) { this.silence[t] -= dt; v = 0.02; }
      if (this.burst[t] > 0) { this.burst[t] -= dt; v = 1; }
      if (m.phase === 'halftime') v = 0.12;
      v = clamp(v, 0, 1);
      if (t === 0) this.ex0 = v; else this.ex1 = v;
    }

    // Ola : quand un camp domine au score, ou pendant une longue accalmie en fin de match.
    if (this.olaT > 0) this.olaT -= dt;
    else if (this.olaT > -35) this.olaT -= dt;
    else if (m.phase === 'play' && minute > 55 && (Math.abs(diff) >= 2 || this.quiet > 9)) this.olaT = 11;
    this.ola = this.olaT > 0 && this.tension < 0.6;

    if (this.flashBoost > 0) this.flashBoost -= dt;
    this.flash = this.flashBoost > 0 ? 0.09 : 0.004 + this.tension * 0.012;
  }
}
