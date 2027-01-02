// Ce qui s'est réellement passé : une réplique n'annonce un détail que s'il est vrai.
// observe() note ce que le match montre à l'instant d'un événement ; facts() le traduit, au moment
// où la réplique va commencer, en conditions comparées à NEEDS (phrases.js).
import { ACT, HALF_L, GOAL_H, GOAL_HALF_W, BOX_DEPTH, BOX_HALF_W } from '../sim/constants.js';
import { GESTE } from '../sim/parades.js';

const FORWARDS = ['RW', 'ST', 'LW'];
const BACKS = ['RB', 'CB', 'LB'];
const toGoal = (m, team, x, z) => Math.hypot(HALF_L - x * m.dir(team), z);
const speedOf = (p) => Math.hypot(p.vx, p.vz);

function nearestOpponent(m, p) {
  let best = 1e9;
  for (const o of m.players) if (o.team !== p.team && !o.sentOff) best = Math.min(best, Math.hypot(o.x - p.x, o.z - p.z));
  return best;
}

// Données d'une frappe, gardées pour ce qui la suit (arrêt, poteau, but…).
export function describeShot(m, e, header) {
  return { header, dist: toGoal(m, e.team, e.x, e.z) };
}

export function observe(m, e, shot) {
  const b = m.ball;
  const s = { x: b.x, y: b.y, z: b.z, speed: b.speed(), curl: b.curl, barre: !!b.hitBar, outKind: b.outKind, lastTeam: m.lastTeam, shot };
  const p = e.player >= 0 ? m.players[e.player] : null;
  if (e.type === 'received' && p && e.other >= 0) {
    const q = m.players[e.other], d = m.dir(e.team);
    s.gain = (p.x - q.x) * d;
    s.across = Math.abs(p.z - q.z);
    s.widened = Math.abs(p.z) > Math.abs(q.z) + 6 && Math.abs(p.z) > 14;
  }
  if (e.type === 'cross' && p) {
    s.farPost = m.receiverZ * p.z < 0 && Math.abs(m.receiverZ) > 3;
    s.fromByline = Math.abs(p.z) > 18;
  }
  if (e.type === 'save' && p) { s.diving = p.action === ACT.DIVE; s.geste = e.value ? GESTE.MAINS : p.gk.geste; }
  if (e.type === 'so_goal') {
    const k = m.keeperOf(1 - e.team);
    s.wrongWay = k.action === ACT.DIVE && k.gk.diveSide * b.z < 0;
  }
  return s;
}

// ctx : { e, seen } pour une réplique d'événement, { lead } pour le remplissage.
export function facts(category, ctx, m, times) {
  const f = {};
  const e = ctx?.e, s = ctx?.seen;
  const p = e && e.player >= 0 ? m.players[e.player] : null;
  const d = e && e.team >= 0 ? m.dir(e.team) : 1;
  const total = m.score[0] + m.score[1], gap = Math.abs(m.score[0] - m.score[1]);
  const margin = e && e.team >= 0 ? (e.team === 1 ? e.s1 - e.s0 : e.s0 - e.s1) : 0;
  if (s?.shot) {
    f.header = s.shot.header;
    f.foot = !s.shot.header;
  }
  f.outfield = !!p && p.role !== 'GK';
  switch (category) {
    case 'shot':
      f.curl = s.curl !== 0;
      f.rocket = s.speed >= 24;
      break;
    case 'miss': case 'nearmiss': {
      const out = Math.max(Math.abs(s.z) - GOAL_HALF_W, s.y - GOAL_H);
      f.over = s.y > GOAL_H;
      f.wide = !f.over;
      f.fast = s.speed >= 12;
      f.goalkick = s.outKind === 2 && s.lastTeam === e.team;
      f.veryClose = out < 0.5;
      f.grazes = out < 0.9;
      f.nearPost = f.wide && Math.abs(s.z) - GOAL_HALF_W < 0.8 && s.y < GOAL_H - 0.2;
      break;
    }
    case 'post':
      f.barre = s.barre;
      f.upright = !s.barre;
      break;
    case 'save':
      f.holds = m.holder === e.player;
      f.parried = e.value === 0;
      f.diving = s.diving;
      f.oneHand = s.geste === GESTE.BAS || s.geste === GESTE.HAUT;
      f.topHand = s.geste === GESTE.HAUT;
      f.leg = s.geste === GESTE.PIED;
      f.handball = s.geste === GESTE.HANDBALL;
      f.block = s.geste === GESTE.BLOC;
      f.fists = s.geste === GESTE.POINGS;
      f.hands = !f.leg && !f.handball && !f.block;
      f.smothered = f.parried && s.diving;
      f.reflex = !!s.shot && s.shot.dist < 14;
      f.soft = e.value === 1 && s.speed < 14;
      f.high = s.y > 0.8;
      f.keepsAlive = margin <= 0 && margin >= -2;
      break;
    case 'buildup': {
      const holder = p;      // le receveur ; {j} désigne le passeur
      f.onBall = m.owner === holder.id || m.holder === holder.id || m.lastTouch === holder.id;
      f.inCircle = Math.hypot(holder.x, holder.z) < 8.5;
      f.ownHalf = holder.x * d < 0;
      f.ownThird = holder.x * d < -17.5;
      f.advancing = holder.vx * d > 1.5;
      f.calmOnBall = speedOf(holder) < 3;
      f.space = nearestOpponent(m, holder) > 6;
      f.backPass = s.gain < -3;
      f.sideways = s.gain < 2;
      f.widened = s.widened;
      f.switched = s.across > 20;
      break;
    }
    case 'danger':
      f.inBox = p.x * d > HALF_L - BOX_DEPTH && Math.abs(p.z) < BOX_HALF_W;
      f.nearBox = !f.inBox && p.x * d > HALF_L - BOX_DEPTH - 8;
      f.goalmouth = p.x * d > HALF_L - 18 && Math.abs(p.z) < 16;
      f.advancing = p.vx * d > 1.5;
      f.space = nearestOpponent(m, p) > 6;
      break;
    case 'steal':
      f.interception = e.type === 'interception';
      f.tackle = e.type === 'tackle';
      f.challenge = e.type !== 'interception';
      f.won = m.lastTeam === e.team;
      f.loserDeep = s.x * d > 3;
      f.trackedBack = s.x * d < -5;
      f.defender = BACKS.includes(p.role);
      break;
    case 'cross':
      f.farPost = s.farPost;
      f.fromByline = s.fromByline;
      break;
    case 'skill': f.chop = e.value === 1; break;
    case 'corner': f.again = m.stats[e.team].corners >= 2; break;
    case 'freekick':
      f.inRange = toGoal(m, e.team, s.x, s.z) < 30;
      f.wall = m.sp.type === 'freekick' && m.sp.wall > 0;
      break;
    case 'goalReaction':
      f.forward = FORWARDS.includes(p.role);
      f.poacher = f.forward && !!s.shot && s.shot.dist < 14;
      f.easy = !!s.shot && s.shot.dist < 10;
      f.assisted = e.other >= 0;
      break;
    case 'goalReduce': f.stillIn = margin >= -2; break;
    case 'goalLate': f.veryLate = e.minute >= 85; break;
    case 'lateMatch': f.lastMoments = m.minute() >= 86; break;
    case 'red': f.oneDown = m.stats[e.team].reds === 1 && m.stats[1 - e.team].reds === 0; break;
    case 'yellow': f.defender = BACKS.includes(p.role); break;
    case 'secondHalf': case 'halftime':
      f.fullTeams = m.stats[0].reds + m.stats[1].reds === 0;
      f.tight = gap <= 1;
      f.conceded = total >= 1;
      break;
    case 'disallowed': f.offside = e.value === 0; break;
    case 'fulltimeWin': {
      const w = m.score[0] > m.score[1] ? 0 : 1;
      f.rich = total >= 3;
      f.narrow = gap <= 2;
      f.clinical = m.stats[w].shots <= m.stats[1 - w].shots;
      break;
    }
    case 'momentumHigh': f.pinned = m.ball.x * m.dir(ctx.lead) > 8; break;
    case 'momentumLow':
      f.calm = times.now - times.lastShot > 25;
      f.midfield = Math.abs(m.ball.x) < 18;
      break;
    case 'banterCom': f.consQuiet = times.now - times.consAt > 15; break;
    case 'soGoal': f.wrongWay = s.wrongWay; break;
    default: break;
  }
  return f;
}
