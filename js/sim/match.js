// Cœur de la simulation : pas fixe de 1/60 s, aucun accès au DOM, au rendu ou au son.
import { DT, HALF_L, HALF_W, PLAYER_R, ACT, TEAM_SIZE, SOUFFLE_REVENU, strideLength } from './constants.js';
import { Rng } from '../core/rng.js';
import { clamp, angleDiff, len } from '../core/math.js';
import { Ball } from './ball.js';
import { buildSquad, FORMATION } from './teams.js';
import { affiche } from '../equipes.js';
import { DIFFICULTY } from './difficulty.js';
import { updatePossession, resetPossession } from './possession.js';
import { updateTackles, updateKicks, TACKLE_RECOVERY } from './actions.js';
import { conduire, retenue, enPivot } from './conduite.js';
import { updateHumans, createSeat } from './control.js';
import { updateAI, createTeamAI } from './ai.js';
import { updateKeepers } from './keeper.js';
import { creerMains } from './sortie.js';
import { updateRules, startKickoff, startShootout, regarderTir } from './rules.js';
import { ouvrirAtelier, suivreAtelier } from './entrainement.js';
import { tirerFormes, EFFET } from './forme.js';
import { formerBancs, CHANGEMENTS, fairEntrer } from './banc.js';

export { strideLength };

export const PRED_N = 36;      // échantillons de trajectoire (un tous les 0,1 s)
export const PRED_DT = 0.1;
const EVENT_RING = 1024;
const NO_INPUT = Object.freeze({ x: 0, z: 0, pass: false, shoot: false, lob: false, skill: false, sprint: false, call: false });

// Inertie des déplacements (m/s²) : mise en vitesse, freinage, virage.
export const ACCEL = 18;
export const BRAKE = 20;
export const GRIP = 24;
export const HUMAN_SNAP = 0.45;

export class Match {
  constructor(config = {}) {
    this.config = {
      seed: 1,
      difficulty: [1, 1],     // niveau de l'IA de chaque équipe (0 Amateur, 1 Pro, 2 Légende)
      duration: 6,            // minutes réelles pour 90 minutes affichées
      offside: true,
      drawRule: 'draw',       // 'draw' ou 'et' (prolongation puis tirs au but)
      weather: 'clear',
      night: false,
      humans: [],             // [{ team: 0|1, passes: 'assistee'|'moyenne'|'manuelle', gardien: 'auto'|'aide'|'manuel' }]
      shootoutOnly: false,
      atelier: '',            // terrain d'entraînement (entrainement.js)
      fatigue: true,          // forme du jour et énergie (forme.js) ; jamais à l'entraînement ni pour une séance de tirs au but seule
      changements: 'proposes',      // pour l'équipe d'un joueur : 'proposes', 'auto' ou 'menu' (banc.js) ; l'ordinateur change toujours seul
      ...config,
    };
    const c = this.config;
    if (!Array.isArray(c.difficulty)) c.difficulty = [c.difficulty, c.difficulty];
    this.rng = new Rng(c.seed);
    this.diff = [0, 1].map((t) => { const D = DIFFICULTY[c.difficulty[t]], seul = !c.atelier && c.humans.length === 1 && c.humans[0].team !== t, E = D.vsHuman.equipe; return seul ? { ...D, ...E, vsHuman: { ...D.vsHuman, ...E.duels } } : D; });
    this.ball = new Ball();
    this.ball.wet = c.weather === 'rain';
    this.predBall = new Ball();
    this.predBall.wet = this.ball.wet;
    this.pred = new Float32Array(PRED_N * 3);

    this.equipes = affiche(c.equipes);           // les deux équipes ; le camp 0 est le premier
    this.players = [];
    for (let t = 0; t < 2; t++) {
      const squad = buildSquad(this.equipes[t]);
      for (let s = 0; s < TEAM_SIZE; s++) this.players.push(this.createPlayer(t, s, squad[s]));
    }
    this.fatigue = c.fatigue && !c.atelier && !c.shootoutOnly;
    if (!CHANGEMENTS.includes(c.changements)) c.changements = 'proposes';
    formerBancs(this);
    if (this.fatigue) tirerFormes(this);
    this.sortant = null;      // celui qui quitte le terrain, pendant la scène d'un changement
    this.ref = { x: -6, z: 8, vx: 0, vz: 0, facing: 0, phase: 0, signal: 0, signalT: 0, card: 0 };
    this.ai = [createTeamAI(), createTeamAI()];
    this.seats = c.humans.map((h, i) => createSeat(i, h.team, h));
    if (this.seats.length > 1 && this.seats[0].team === this.seats[1].team) this.seats[1].pid++;      // à deux dans la même équipe : jamais le même joueur
    this.inputs = [NO_INPUT, NO_INPUT];

    this.events = new Array(EVENT_RING);
    for (let i = 0; i < EVENT_RING; i++) {
      this.events[i] = { seq: -1, step: 0, type: '', team: -1, player: -1, other: -1, qui: -1, qui2: -1, value: 0, x: 0, z: 0, s0: 0, s1: 0, minute: 0, period: 1 };
    }
    this.eventSeq = 0;
    this.eventLog = null;     // journal complet, seulement pour les tests

    this.steps = 0;
    this.time = 0;
    this.score = [0, 0];
    this.period = 1;
    this.clock = 0;           // secondes affichées
    this.clockRate = (90 * 60) / (c.duration * 60);
    this.added = 0;
    this.stoppage = 0;
    this.phase = 'setpiece';
    this.phaseT = 0;
    this.over = false;
    this.winner = -1;
    this.sp = { type: 'kickoff', team: 0, x: 0, z: 0, taker: 9, t: 0, indirect: false, auto: 2, shootout: false, aimX: 1, aimZ: 0 };
    this.so = { score: [0, 0], results: [[], []], turn: 0, taken: [0, 0], first: 0, t: 0, resolved: false };
    this.lineup = [this.players.slice(0, 11), this.players.slice(11, 22)];

    this.stats = [this.createStats(), this.createStats()];
    this.scorers = [];
    this.keeperFrozen = 0;
    this.lastPost = -9;
    this.lastHeader = -9;
    resetPossession(this);

    this.atelier = null;
    if (c.atelier) ouvrirAtelier(this, c.atelier);
    else if (c.shootoutOnly) startShootout(this);
    else startKickoff(this, 0, true);
  }

  createPlayer(team, slot, data) {
    return {
      id: team * TEAM_SIZE + slot, team, slot, equipe: this.equipes[team], role: data.role,
      first: data.first, last: data.last, short: data.short, call: data.call, number: data.number,
      attrs: data.attrs, look: data.look,
      x: 0, z: 0, y: 0, vx: 0, vz: 0, facing: team === 0 ? 0 : Math.PI,
      mx: 0, mz: 0, sprint: false, stamina: 1, forme: 0, energie: 1, usure: 0, phase: 0,
      trapT: 0, action: ACT.NONE, actionT: 0, actionDur: 0, actionX: 0, actionZ: 0, actionY: 0, resolved: false,
      contact: 0, plan: null, striking: false, prep: 0, prepT: 0,
      feinteT: -9, feinteN: 0, piedT: 0, piedAge: 9, piedNature: '', pose: false,      // conduite : temps avant la prochaine touche, temps depuis la dernière
      touchCd: 0, kickCd: 0, tackleCd: 0, stun: 0, tackleLoad: 0, tackleRep: 0, elan: 0, marque: -9, vite: -9, essouffle: false, face: 0, faceT: -9, abri: 0, abriT: -9, abriFin: false, regard: -1, colle: 0, volte: -9, attendT: -9, evite: -1, attendVu: -9,
      yellow: 0, sentOff: false, human: -1, interdit: false,
      goals: 0, assists: 0, shots: 0, onTarget: 0, passOk: 0, tackles: 0, saves: 0, fouls: 0,
      ai: {
        tx: 0, tz: 0, job: 'shape', mark: -1, decisionT: 0, runT: 0, runX: 0, runZ: 0, patience: 0, from: -1, since: 0, serre: 0, serreVu: -9, perce: -9, perceZ: 1,
        dribX: 0, dribZ: 0, dribSprint: false, dribSpeed: 1, skillT: -9,
        ordre: '', ordreT: 0, ordreSiege: -1, ordreAttaque: true, ordreX: 0, ordreZ: 0, placeT: 0,      // partenaire.js
      },
      gk: creerMains(),
    };
  }

  createStats() {
    return { poss: 0, shots: 0, onTarget: 0, passes: 0, passOk: 0, fouls: 0, corners: 0, offsides: 0, yellows: 0, reds: 0, saves: 0 };
  }

  // Sens d'attaque de l'équipe (+1 vers x positif). Change à chaque période.
  dir(team) {
    if (this.period === 5) return team === this.so.turn ? 1 : -1;
    const s = team === 0 ? 1 : -1;
    return (this.period & 1) === 1 ? s : -s;
  }

  keeperOf(team) { return this.players[team * TEAM_SIZE]; }

  minute() {
    const base = [0, 0, 45, 90, 105, 120][this.period] || 0;
    const end = [0, 45, 90, 105, 120, 120][this.period] || 90;
    const m = Math.floor(this.clock / 60) + 1;
    return Math.min(Math.max(base + 1, m), end + this.added);
  }

  emit(type, team = -1, player = -1, other = -1, value = 0, x = this.ball.x, z = this.ball.z) {
    const e = this.events[this.eventSeq % EVENT_RING];
    e.seq = this.eventSeq++;
    e.step = this.steps; e.type = type; e.team = team; e.player = player; e.other = other;
    e.qui = player >= 0 ? this.players[player].qui : -1; e.qui2 = other >= 0 ? this.players[other].qui : -1;      // les personnes, pas les emplacements
    e.value = value; e.x = x; e.z = z; e.s0 = this.score[0]; e.s1 = this.score[1];
    e.minute = this.minute(); e.period = this.period;
    if (this.eventLog) this.eventLog.push({ ...e });
  }

  eventAt(seq) {
    const e = this.events[seq % EVENT_RING];
    return e.seq === seq ? e : null;
  }

  // Un pas de simulation. `inputs` : [entrée joueur 1, entrée joueur 2].
  step(inputs) {
    if (this.over) return;
    this.steps++;
    this.time += DT;
    this.phaseT += DT;
    this.inputs[0] = (inputs && inputs[0]) || NO_INPUT;
    this.inputs[1] = (inputs && inputs[1]) || NO_INPUT;

    if (this.steps % 3 === 0) this.predict();
    for (let i = 0; i < 22; i++) {
      const p = this.players[i];
      p.mx = 0; p.mz = 0; p.sprint = false; p.prep = 0; p.pose = false;
      if (p.touchCd > 0) p.touchCd -= DT;
      if (p.kickCd > 0) p.kickCd -= DT;
      if (p.tackleCd > 0) p.tackleCd -= DT;
      if (p.tackleLoad > 0) p.tackleLoad = Math.max(0, p.tackleLoad - DT / TACKLE_RECOVERY);
      if (p.stun > 0) p.stun -= DT;
    }

    updateAI(this);
    updateKeepers(this);
    updateHumans(this);
    if (this.period === 5 && this.phase === 'play') regarderTir(this);
    if (this.phase === 'change') fairEntrer(this);
    this.movePlayers();
    this.separatePlayers();
    this.moveReferee();

    // Les frappes partent avant que le ballon n'avance : sinon un adversaire collé le
    // reprendrait à l'instant même du contact.
    if (this.phase === 'play') { updateKicks(this); conduire(this); }
    else for (let i = 0; i < 22; i++) { const p = this.players[i]; p.plan = null; p.piedT = 0; p.piedAge = 9; }
    if (this.phase === 'play' || this.phase === 'goal' || this.phase === 'dead') this.ball.step(DT);
    if (this.phase === 'play') {
      updateTackles(this);
      updatePossession(this);
    }
    if (this.atelier) suivreAtelier(this); else updateRules(this);
  }

  predict() {
    const b = this.ball, q = this.predBall, out = this.pred;
    q.x = b.x; q.y = b.y; q.z = b.z; q.vx = b.vx; q.vy = b.vy; q.vz = b.vz;
    q.curl = b.curl; q.dip = b.dip; q.goalSide = b.goalSide; q.outKind = b.outKind; q.outside = b.outside;
    const n = q.netHit.seq;
    for (let i = 0; i < PRED_N; i++) {
      out[i * 3] = q.x; out[i * 3 + 1] = q.y; out[i * 3 + 2] = q.z;
      q.step(PRED_DT / 2);
      q.step(PRED_DT / 2);
    }
    q.netHit.seq = n;
  }

  // `frais` : sans compter la fatigue.
  maxSpeed(p, sprint, frais = false) {
    const run = 6.1 + (p.attrs.pace - 75) * 0.018;
    if (!sprint) return run;
    const top = (8.4 + (p.attrs.pace - 75) * 0.032) * (frais ? 1 : 1 - EFFET.vitesse * p.usure);
    return run + (top - run) * clamp(p.stamina * 4, 0, 1);
  }

  // Vitesse que le joueur vise en ce moment, stick à fond : allure, ballon au pied, geste en cours.
  topSpeed(p) {
    let top = this.maxSpeed(p, p.sprint && p.stamina > 0.02 && len(p.mx, p.mz) > 0.4);
    if (this.owner === p.id) top *= 0.93 + (p.attrs.tech - 75) * 0.002;      // les plus adroits perdent moins de vitesse ballon au pied
    if (p.stun > 0) top *= 0.45;
    if (p.action === ACT.SHOOT || p.action === ACT.PASS || p.action === ACT.LOB || p.action === ACT.FEINTE) top *= 0.75;
    if (p.action === ACT.HOLD || p.action === ACT.RELANCE) top *= 0.45;
    return top;
  }

  // Vivacité des appuis. Le joueur dirigé répond plus sec qu'un autre tant qu'il n'est pas lancé :
  // la manette d'abord. En plein sprint il retrouve toute son inertie.
  agility(p) {
    const a = (1 + (p.attrs.tech - 75) * 0.004) * (p.role === 'GK' ? 1.4 : 1);
    const pilote = p.ai.ordre === 'pilote';
    if (p.human < 0 && !pilote) return a;
    const run = this.maxSpeed(p, false), full = this.maxSpeed(p, true, true);      // fatigué, il répond aussi vite
    return a * (pilote ? 1.16 : 1) * (1 + HUMAN_SNAP * (1 - clamp((len(p.vx, p.vz) - run) / (full - run || 1), 0, 1)));
  }

  // Temps estimé (s) pour qu'un joueur rejoigne le ballon sur sa trajectoire prévue.
  timeToBall(p) {
    const pr = this.pred;
    const sp = this.maxSpeed(p, true) * 0.95;
    for (let i = 0; i < PRED_N; i++) {
      const t = i * PRED_DT;
      if (pr[i * 3 + 1] > 2.2) continue;
      const d = len(pr[i * 3] - p.x, pr[i * 3 + 2] - p.z);
      if (d <= sp * Math.max(0, t - 0.05) + 0.7) {
        this.ipX = pr[i * 3]; this.ipZ = pr[i * 3 + 2]; this.ipT = t;
        return t + 0.001 * d;
      }
    }
    const k = (PRED_N - 1) * 3;
    this.ipX = pr[k]; this.ipZ = pr[k + 2]; this.ipT = PRED_N * PRED_DT;
    return PRED_N * PRED_DT + len(pr[k] - p.x, pr[k + 2] - p.z) / sp;
  }

  setAction(p, action, dur, dx = 0, dz = 0) {
    p.action = action; p.actionT = 0; p.actionDur = dur; p.actionX = dx; p.actionZ = dz; p.resolved = false;
  }

  locked(p) {
    const a = p.action;
    return a === ACT.SLIDE || a === ACT.FALL || a === ACT.DIVE || a === ACT.TACKLE || a === ACT.PARADE;
  }

  movePlayers() {
    const ball = this.ball;
    for (let i = 0; i < 22; i++) {
      const p = this.players[i];
      if (p.sentOff) continue;
      if (p.trapT > 0) p.trapT = Math.max(0, p.trapT - DT);
      if (p.action !== ACT.NONE) {
        p.actionT += DT;
        if (p.actionT >= p.actionDur && p.action !== ACT.HOLD) p.action = ACT.NONE;
      }
      const sp0 = len(p.vx, p.vz);
      if (p.action === ACT.SLIDE || p.action === ACT.TACKLE || p.action === ACT.DIVE || p.action === ACT.PARADE) {
        // Élan conservé puis freiné.
        const drag = p.action === ACT.DIVE ? (p.actionT > p.actionDur * 0.55 ? 6 : 0.6) : (p.action === ACT.SLIDE ? 2.2 : 4.5);
        const k = Math.max(0, 1 - drag * DT);
        p.vx *= k; p.vz *= k;
      } else if (p.action === ACT.FALL) {
        const k = Math.max(0, 1 - 5 * DT);
        p.vx *= k; p.vz *= k;
      } else {
        let mx = p.mx, mz = p.mz;
        const ml = len(mx, mz);
        if (ml > 1) { mx /= ml; mz /= ml; }
        const top = this.topSpeed(p);
        this.accelerate(p, mx * top, mz * top, top);
      }
      p.x += p.vx * DT;
      p.z += p.vz * DT;
      p.x = clamp(p.x, -HALF_L - 4, HALF_L + 4);
      p.z = clamp(p.z, -HALF_W - 3.5, HALF_W + 3.5);

      const sp = len(p.vx, p.vz);
      // Orientation : dans le sens de la course ; à petite vitesse, face au ballon.
      if (p.action === ACT.NONE || p.action === ACT.CONTROL || p.action === ACT.HOLD) {
        let target = p.facing;
        const owns = this.owner === p.id;
        const vis = !owns && sp < 6.4 && (this.time - p.marque < 0.1 || (p.human >= 0 && this.holder !== p.id && this.seats[p.human].gants));      // un gardien dirigé à la main ne quitte pas le ballon des yeux
        const pivote = owns && enPivot(this, p);
        if (pivote) target = p.face;      // il protège son ballon
        else if (vis) target = Math.atan2(ball.z - p.z, ball.x - p.x);      // il marque : toujours face au porteur, les yeux sur le ballon
        // Arrêté et bousculé, le porteur ne pivote pas sous la poussée.
        else if (sp > 2.6 || (owns && sp > 0.6 && !(p.pose && p.mx === 0 && p.mz === 0))) target = Math.atan2(p.vz, p.vx);
        else if (p.mx !== 0 || p.mz !== 0) {
          target = owns || sp > 1.4 ? Math.atan2(p.mz, p.mx) : Math.atan2(ball.z - p.z, ball.x - p.x);
        } else if (!owns) target = Math.atan2(ball.z - p.z, ball.x - p.x);
        const d = angleDiff(target, p.facing);
        const turn = (pivote ? 5 : 15) * DT;
        p.facing += clamp(d, -turn, turn);
        if (p.facing > Math.PI) p.facing -= Math.PI * 2;
        else if (p.facing < -Math.PI) p.facing += Math.PI * 2;
      }
      // Phase de foulée proportionnelle à la distance parcourue : les pieds ne glissent pas.
      const along = p.vx * Math.cos(p.facing) + p.vz * Math.sin(p.facing);
      const stride = strideLength(sp);
      p.phase += ((along < -0.3 ? -sp : sp) * DT / stride) * Math.PI * 2;
      if (p.phase > 1000) p.phase -= Math.PI * 2 * 159;
      else if (p.phase < -1000) p.phase += Math.PI * 2 * 159;

      if (p.sprint && sp > 6.2) p.stamina = Math.max(0, p.stamina - DT * (0.15 - (p.attrs.power - 75) * 0.001));
      else if (this.time - p.vite < 0.1 && !p.essouffle) p.stamina = Math.max(0, p.stamina - DT * 0.1);      // le marquage rapide essouffle, même sans courir vite
      else p.stamina = Math.min(1, p.stamina + DT * (sp < 3 ? 0.13 : 0.07) * (1 - EFFET.souffle * p.usure));
      if (p.essouffle && p.stamina > SOUFFLE_REVENU) p.essouffle = false;      // qu'il marque encore ou non
      if (sp0 > 0 && sp < 0.05) { p.vx = 0; p.vz = 0; }
    }
  }

  // Rapproche la vitesse de celle qu'on demande : mise en vitesse progressive (plus lente près
  // de la vitesse maximale), freinage, et virage limité par l'adhérence des appuis.
  accelerate(p, tvx, tvz, top) {
    // Virage ou arrêt ballon au pied : les appuis attendent que le pied ait touché le ballon.
    const agility = this.agility(p) * retenue(p), sp = len(p.vx, p.vz), want = len(tvx, tvz);
    let ux = 1, uz = 0;
    if (sp > 0.8) { ux = p.vx / sp; uz = p.vz / sp; } else if (want > 0) { ux = tvx / want; uz = tvz / want; }
    const along = p.vx * ux + p.vz * uz;
    const target = tvx * ux + tvz * uz;
    let v;
    if (target > along) v = Math.min(target, along + ACCEL * agility * (1 - 0.6 * clamp(along / (top || 1), 0, 1)) * DT);
    else v = Math.max(target, along - BRAKE * agility * DT, target < 0 && along > 0 ? 0 : -99);
    // Composante de côté : ce qui reste du mouvement précédent s'efface, la nouvelle direction se prend.
    let sx = p.vx - along * ux, sz = p.vz - along * uz;
    const lx = tvx - target * ux - sx, lz = tvz - target * uz - sz;
    const l = len(lx, lz), max = GRIP * agility * DT;
    const k = l > max ? max / l : 1;
    sx += lx * k; sz += lz * k;
    let nx = v * ux + sx, nz = v * uz + sz;
    const n = len(nx, nz), cap = Math.max(Math.abs(v), sp);
    if (n > cap && n > 0) { nx *= cap / n; nz *= cap / n; }
    p.vx = nx; p.vz = nz;
  }

  // Empêche les joueurs de se superposer.
  separatePlayers() {
    const ps = this.players;
    const min = PLAYER_R * 2;
    for (let i = 0; i < 22; i++) {
      const a = ps[i];
      if (a.sentOff) continue;
      for (let j = i + 1; j < 22; j++) {
        const b = ps[j];
        if (b.sentOff) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        if (dx >= min || dx <= -min || dz >= min || dz <= -min) continue;
        const d = len(dx, dz);
        if (d >= min) continue;
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        const push = (min - d) * 0.5;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const k = rel * 0.3;
          a.vx += nx * k; a.vz += nz * k;
          b.vx -= nx * k; b.vz -= nz * k;
        }
      }
    }
  }

  // L'arbitre suit l'action en diagonale sans gêner.
  moveReferee() {
    const r = this.ref, b = this.ball;
    let tx = b.x * 0.82 - (b.z > 0 ? 3 : -3);
    let tz = b.z * 0.55 + (b.z > 0 ? -9 : 9);
    if (this.phase === 'setpiece' && this.sp.type === 'penalty') {
      tx = Math.sign(this.sp.x) * (HALF_L - 14); tz = 12;
    }
    for (let i = 0; i < 22; i++) {
      const p = this.players[i];
      const dx = r.x - p.x, dz = r.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 9 && d2 > 0.01 && !p.sentOff) { const k = (3 - Math.sqrt(d2)) * 2.5 / Math.sqrt(d2); tx += dx * k; tz += dz * k; }
    }
    const bx = r.x - b.x, bz = r.z - b.z, bd = len(bx, bz);
    if (bd < 7 && bd > 0.01) { tx += (bx / bd) * (7 - bd) * 2; tz += (bz / bd) * (7 - bd) * 2; }
    tx = clamp(tx, -HALF_L + 4, HALF_L - 4);
    tz = clamp(tz, -HALF_W + 2, HALF_W - 2);
    const dx = tx - r.x, dz = tz - r.z, d = len(dx, dz);
    const want = d > 1 ? Math.min(6.2, d * 1.4) : 0;
    const tvx = d > 0.01 ? (dx / d) * want : 0, tvz = d > 0.01 ? (dz / d) * want : 0;
    r.vx += clamp(tvx - r.vx, -10 * DT, 10 * DT);
    r.vz += clamp(tvz - r.vz, -10 * DT, 10 * DT);
    r.x += r.vx * DT; r.z += r.vz * DT;
    const sp = len(r.vx, r.vz);
    const target = sp > 1.5 ? Math.atan2(r.vz, r.vx) : Math.atan2(b.z - r.z, b.x - r.x);
    r.facing += clamp(angleDiff(target, r.facing), -8 * DT, 8 * DT);
    const along = r.vx * Math.cos(r.facing) + r.vz * Math.sin(r.facing);
    r.phase += ((along < -0.3 ? -sp : sp) * DT / strideLength(sp)) * Math.PI * 2;
    if (r.signalT > 0) { r.signalT -= DT; if (r.signalT <= 0) { r.signal = 0; r.card = 0; } }
  }

  formation(slot) { return FORMATION[slot]; }
}
