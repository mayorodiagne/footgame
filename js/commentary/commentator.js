// Mise en scène des commentaires : des événements du match vers une file de priorités.
// Les deux voix ne parlent jamais en même temps ; une phrase dépassée est abandonnée.
// Ne dépend ni du navigateur ni de la simulation : testable hors écran.
import { PHRASES, SPEAKERS, NEEDS, SECOURS, GESTES } from './phrases.js';
import { observe, describeShot, facts } from './facts.js';
import { Rng } from '../core/rng.js';
import { GOAL_FLAGS } from '../sim/rules.js';
import { personne } from '../sim/banc.js';
import { barres } from '../sim/forme.js';

const NUMBERS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const word = (n) => NUMBERS[n] ?? String(n);

export function scoreText(a, b) {
  if (a === b) return a === 0 ? 'zéro à zéro' : `${word(a)} partout`;
  return `${word(Math.max(a, b))} à ${word(Math.min(a, b))}`;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
// Pas d'élision devant le h : on dit « de Hernandez ».
const elide = (name) => (/^[aeiouyàáâäéèêëíîïóôöúûü]/i.test(name) ? `d'${name}` : `de ${name}`);

/** `qui(place)` : la personne dont on parle, si ce n'est pas forcément celle qui occupe la place maintenant. */
export function buildVars(players, { player, other, keeper, team, s0 = 0, s1 = 0, minute, qui = (i) => players[i] }) {
  const v = {};
  const p = player >= 0 ? qui(player) : null;
  const q = other >= 0 ? qui(other) : null;
  const g = keeper >= 0 ? players[keeper] : null;
  if (p) { v.j = p.call; v.de_j = elide(p.call); v.pj = [p.first, p.last].filter(Boolean).join(' '); }
  if (q) { v.j2 = q.call; v.de_j2 = elide(q.call); }
  if (g) { v.g = g.call; v.de_g = elide(g.call); }
  if (team === 0 || team === 1) {
    const [w, a] = [team, 1 - team].map((t) => players[t * 11].equipe.mots);
    Object.assign(v, { e: w.e, E: cap(w.e), de_e: w.de_e, a_e: w.a_e, les: w.les, Les: cap(w.les), des: w.des, aux: w.aux, adj: w.adj, adv: a.e, Adv: cap(a.e), de_adv: a.de_e });
  }
  // L'affiche se dit toujours dans le même sens : l'équipe qui reçoit d'abord.
  const dom = players[0].equipe, ext = players[11].equipe;
  Object.assign(v, { dom: dom.mots.e, a_ext: ext.mots.a_e, nom_dom: dom.nom, nom_ext: ext.nom, surnom_dom: dom.mots.surnom, surnom_ext: ext.mots.surnom });
  v.score = scoreText(s0, s1);
  if (minute !== undefined) v.min = minute === 1 ? '1re' : `${minute}e`;
  return v;
}

export function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k]).replace(/(^|[.!?…] )(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
}

// Une phrase est possible si ses noms sont connus et si ce qu'elle affirme est vrai.
const usable = (template, vars, known) => {
  const need = template.match(/\{(\w+)\}/g);
  if (need && !need.every((n) => vars[n.slice(1, -1)] !== undefined)) return false;
  return !NEEDS[template] || NEEDS[template].split(' ').every((fact) => known[fact]);
};

// Ce qui rend une réplique pas encore commencée fausse ou inutile.
const HIGHLIGHTS = ['shot', 'goal', 'miss', 'post', 'save', 'corner', 'penalty', 'foul', 'offside', 'red', 'halftime', 'etstart', 'shootout', 'fulltime', 'disallowed'];
const MOVED_ON = ['shot', 'goal', 'interception', 'tackle', 'dispossess', 'foul', 'restart'];
const STOPPAGE = ['taken', 'shot', 'goal'];
const OUTDATED_BY = {
  intro: ['taken'],
  kickoff: HIGHLIGHTS, secondHalf: HIGHLIGHTS, restartAfterGoal: HIGHLIGHTS, added: HIGHLIGHTS,
  corner: STOPPAGE, freekick: STOPPAGE, penaltyTaker: STOPPAGE,
  penalty: ['taken', 'goal', 'save', 'miss'],
  shot: ['save', 'miss', 'post', 'goal', 'block', 'claim'],
  longshot: ['save', 'miss', 'post', 'goal', 'block', 'claim'],
  cross: ['shot', 'goal', 'save', 'claim', 'clear', 'received', 'interception', 'restart'],
  buildup: [...MOVED_ON, 'received', 'pass'],
  danger: [...MOVED_ON, 'pass'],
  through: MOVED_ON, skill: MOVED_ON, steal: MOVED_ON,
  post: ['shot', 'goal', 'taken', 'halftime', 'fulltime'],
  advantage: ['shot', 'goal', 'foul', 'interception'],
  halftime: ['period'],
  disallowed: ['shot', 'goal'],
  change: ['shot', 'goal', 'foul', 'penalty'], changes: ['shot', 'goal', 'foul', 'penalty'],
  goalReaction: ['shot', 'goal', 'miss', 'save', 'corner', 'foul', 'halftime', 'fulltime', 'disallowed'],
  soGoal: ['taken'], soSave: ['taken'], soMiss: ['taken'],
  fulltimeWin: [], fulltimeDraw: [], soEnd: [], extratime: ['shot'], shootout: ['shot'],
};
// Le journaliste décrit sur le moment ; le consultant peut encore analyser tant que rien d'autre ne s'est produit.
const CALLED = ['save', 'miss', 'nearmiss'];
const RULED = ['foul', 'yellow', 'red', 'offside'];
function outdatedBy(category, who) {
  if (CALLED.includes(category)) {
    return who === 'com' ? ['shot', 'goal', 'miss', 'save', 'penalty', 'foul', 'offside', 'taken', 'received', 'halftime', 'fulltime']
      : ['shot', 'goal', 'penalty', 'foul', 'offside', 'received', 'halftime', 'fulltime'];
  }
  if (RULED.includes(category)) return who === 'com' ? STOPPAGE : ['shot', 'goal', 'received'];
  if (category.startsWith('goal') && category !== 'goalReaction' || category === 'ownGoal') return who === 'com' ? ['disallowed'] : ['shot', 'goal', 'disallowed'];
  return OUTDATED_BY[category] ?? HIGHLIGHTS;    // remplissage : un temps fort l'emporte
}
// Répliques d'avant-match ou de pause : la reprise du jeu peut les couper.
const BETWEEN_PLAY = ['intro', 'halftime'];
const OPENERS = ['kickoff', 'secondHalf', 'restartAfterGoal'];
// Durée probable d'une phrase dite par la synthèse.
const spokenTime = (text) => 0.45 + text.length * 0.062;

export class Commentator {
  constructor(backend, seed = 5) {
    this.backend = backend;
    this.rng = new Rng(seed);
    this.onLine = null;          // (nom, texte) pour les sous-titres
    this.onQuiet = null;
    this.log = [];
    this.reset(null);
  }

  reset(match) {
    this.match = match;
    this.queue = [];
    this.current = null;
    this.entrees = 0; this.entreeStep = this.entreeTeam = -1;
    this.used = new Map();
    this.time = 0;
    this.lastEnd = -10;
    this.gap = 0;
    this.nextFiller = 7;
    this.lastBuild = -10;
    this.introEnd = Infinity;
    this.headerStep = -1;
    this.shot = null;
    this.lastShot = -1e9;
    this.consAt = this.time;
    this.context = null;
    this.momentum = [0, 0];
    this.lastMomentum = -40;
    this.lateDone = false;
    this.entrees = 0;             // changements annoncés à cet arrêt du jeu
    this.lastFatigue = -200;
    this.started = false;
    this.afterGoal = false;
    this.carrier = -1;
    this.log.length = 0;
    this.backend.cancel();
    this.onLine && this.onLine('', '');
  }

  // Choisit une réplique jamais entendue dans le match tant qu'il en reste.
  pick(category, who, vars, known = {}) {
    const pool = PHRASES[category]?.[who];
    if (!pool) return null;
    const key = `${category}.${who}`;
    let count = this.used.get(key);
    if (!count) this.used.set(key, (count = new Map()));
    // Parmi les phrases possibles, les moins entendues du match : une inédite passe toujours devant.
    let valid = [];
    for (let i = 0; i < pool.length; i++) if (usable(pool[i], vars, known)) valid.push(i);
    // Avec des voix enregistrées, on préfère les phrases qui ont leur son ;
    // à défaut, la phrase reste possible en sous-titre seul.
    if (this.backend.voiced) {
      const heard = valid.filter((i) => this.backend.voiced(who, fill(pool[i], vars)));
      if (heard.length) valid = heard;
    }
    const noms = valid.filter((i) => !SECOURS.has(pool[i]));
    if (noms.length && (!this.backend.voiced || valid.some((i) => !SECOURS.has(pool[i]) && this.backend.voiced(who, fill(pool[i], vars))))) valid = noms;
    let options = [], least = Infinity;
    for (const i of valid) {
      const n = count.get(i) || 0;
      if (n < least) { least = n; options = []; }
      if (n === least) options.push(i);
    }
    if (!options.length) return null;
    const gestes = options.filter((i) => GESTES.has(NEEDS[pool[i]]));
    if (gestes.length) options = gestes;
    const i = options[this.rng.int(options.length)];
    count.set(i, least + 1);
    return { template: pool[i], text: fill(pool[i], vars) };
  }

  // Charge à l'avance les répliques qu'une action proche pourrait demander.
  anticipate(categories, who, vars) {
    if (!this.backend.prefetch) return;
    const texts = [];
    for (const category of categories) {
      for (const template of PHRASES[category]?.[who] || []) {
        const need = template.match(/\{(\w+)\}/g);
        if (!need || need.every((n) => vars[n.slice(1, -1)] !== undefined)) texts.push(fill(template, vars));
      }
    }
    this.backend.prefetch(who, texts);
  }

  // Le porteur du ballon approche du but : tir, arrêt, poteau et but peuvent venir.
  anticipateAttack(m, pid) {
    const p = m.players[pid];
    if (!p || !this.backend.prefetch) return;
    const t = p.team, own = m.score[t], other = m.score[1 - t];
    const goal = own + other === 0 ? 'goalOpener' : own + 1 === other ? 'goalEqualizer' : own === other ? 'goalAhead'
      : own - other >= 2 ? 'goalBigLead' : own > other ? 'goalExtend' : 'goalReduce';
    const score = t === 0 ? { s0: own + 1, s1: other } : { s0: other, s1: own + 1 };
    this.anticipate(['goal', goal, ...(m.minute() >= 80 ? ['goalLate'] : [])], 'com', buildVars(m.players, { player: pid, team: t, ...score }));
    this.anticipate(['post', 'shot', 'longshot'], 'com', buildVars(m.players, { player: pid, team: t, s0: m.score[0], s1: m.score[1] }));
    this.anticipate(['save'], 'com', buildVars(m.players, { player: pid, keeper: (1 - t) * 11, team: 1 - t, s0: m.score[0], s1: m.score[1] }));
  }

  // Met une réplique en file. priority : plus grand = plus urgent ; ttl : durée de validité.
  say(category, who, priority, ttl, vars, meta, delay = 0) {
    this.queue.push({ category, who, priority, ttl, vars, meta, at: this.time + delay, context: this.context });
    if (this.queue.length > 8) {
      this.queue.sort((a, b) => b.priority - a.priority);
      this.queue.length = 8;
    }
  }

  clearBelow(priority) {
    this.queue = this.queue.filter((q) => q.priority >= priority);
  }

  // Coupe la réplique en cours.
  interrupt() {
    this.backend.cancel();
    this.current.entry.end = this.time;
    this.current.entry.interrupted = true;
    this.current = null;
  }

  // Un nouvel événement retire ce qu'il a dépassé, avant d'ajouter ses propres répliques.
  prune(e) {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (outdatedBy(q.category, q.who).includes(e.type)) this.queue.splice(i, 1);
      // Ballon engagé : l'annonce du coup d'envoi part tout de suite ou pas du tout.
      else if (e.type === 'taken' && e.value === 0 && q.who === 'com' && OPENERS.includes(q.category)) q.ttl = Math.min(q.ttl, this.time - q.at + 1);
    }
    if (e.type === 'period' && this.current && BETWEEN_PLAY.includes(this.current.entry.category)) this.interrupt();
  }

  // Le jeu commence (fin ou saut de la présentation).
  kickoff() {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].category === 'intro') this.queue.splice(i, 1);
    if (this.current && this.current.entry.category === 'intro') this.interrupt();
    this.introEnd = Infinity;
    this.anticipateKickoff(['kickoff']);
  }

  anticipateKickoff(categories) {
    if (!this.match || !this.backend.prefetch) return;
    for (const team of [0, 1]) {
      const vars = buildVars(this.match.players, { player: -1, other: -1, team, s0: 0, s1: 0 });
      for (const who of ['com', 'cons']) this.anticipate(categories, who, vars);
    }
  }

  onEvent(m, e) {
    this.match = m;
    this.prune(e);
    // Ce que le match montre à cet instant, pour ne rien affirmer de faux ensuite.
    if (e.type === 'header' && e.value === 1) this.headerStep = e.step;
    if (e.type === 'shot') {
      this.lastShot = this.time;
      this.shot = describeShot(m, e, this.headerStep === e.step);
    }
    this.context = { e: { ...e }, seen: observe(m, e, this.shot) };
    const rng = this.rng;
    const keeper = (t) => (t === 0 || t === 1 ? t * 11 : -1);
    // Un carton et un changement peuvent tomber au même instant : on nomme celui de l'action, pas celui qui vient d'entrer à sa place.
    const qui = (i) => (i === e.player && e.qui >= 0 ? personne(m, e.qui) : i === e.other && e.qui2 >= 0 ? personne(m, e.qui2) : m.players[i]);
    const vars = (extra = {}) => buildVars(m.players, { qui, player: e.player, other: e.other, team: e.team, s0: e.s0, s1: e.s1, minute: e.minute, ...extra });
    const meta = { seq: e.seq, type: e.type, player: e.player, other: e.other, team: e.team, s0: e.s0, s1: e.s1 };
    const silent = this.time - this.lastEnd;
    const idle = !this.current && silent > 1.6;
    switch (e.type) {
      case 'restart': {
        const code = e.value;
        if (code === 0 && e.period === 1 && e.s0 + e.s1 === 0 && !this.started) {
          this.started = true;
          this.say('kickoff', 'com', 50, 4, vars(), meta);
          if (rng.chance(0.7)) this.say('kickoff', 'cons', 20, 5, vars(), meta, 1.2);
        } else if (code === 0 && this.afterGoal) {
          this.afterGoal = false;
          if (rng.chance(0.75)) this.say('restartAfterGoal', 'com', 30, 4, vars(), meta);
        } else if (code === 4) {
          // Un coup franc près du but est un temps fort : on l'annonce même si l'on parlait encore.
          const near = Math.hypot(52.5 - e.x * m.dir(e.team), e.z) < 30;
          if (near || idle) this.say('freekick', 'com', near ? 44 : 35, 3.5, vars(), meta);
          if (near && rng.chance(0.6)) this.say('freekick', 'cons', 24, 6, vars(), meta, 0.6);
        }
        else if (code === 5) this.say('penaltyTaker', 'com', 78, 3, vars({ keeper: keeper(1 - e.team) }), meta, 0.3);
        break;
      }
      case 'period':
        if (e.value === 2) {
          this.say('secondHalf', 'com', 55, 5, vars(), meta);
          this.say('secondHalf', 'cons', 25, 7, vars(), meta, 1.5);
        } else if (e.value === 3) this.say('extratime', 'com', 55, 4, vars(), meta);
        break;
      case 'received': {
        const d = m.dir(e.team);
        const u = e.x * d;
        this.momentum[e.team] += 1 + Math.max(0, u) / 30;
        this.momentum[1 - e.team] *= 0.8;
        if (u > 25 && silent > 1.1 && rng.chance(0.55)) this.say('danger', 'com', 28, 1.1, vars(), meta);
        else if (this.time - this.lastBuild > 3.2 && idle && rng.chance(0.5)) {
          this.lastBuild = this.time;
          // Le premier joueur cité est le passeur, le second le receveur.
          const v = buildVars(m.players, { player: e.other, other: e.player, team: e.team, s0: e.s0, s1: e.s1 });
          this.say('buildup', 'com', 12, 1.2, v, { ...meta, player: e.other, other: e.player });
          if (rng.chance(0.13)) this.say('buildup', 'cons', 8, 3, v, meta, 1.4);
        }
        break;
      }
      case 'pass':
        if (e.value === 1 && silent > 0.8 && rng.chance(0.6)) {
          this.say('through', 'com', 34, 1.2, vars(), meta);
          if (rng.chance(0.2)) this.say('through', 'cons', 14, 3.5, vars(), meta, 1.4);
        }
        break;
      case 'skill':
        if (rng.chance(0.75)) {
          this.say('skill', 'com', 38, 1.4, vars(), meta);
          if (rng.chance(0.35)) this.say('skill', 'cons', 18, 4, vars(), meta, 1.5);
        }
        break;
      case 'tackle':
      case 'interception':
      case 'dispossess':
        if (idle && rng.chance(e.type === 'tackle' ? 0.55 : 0.22)) {
          this.say('steal', 'com', 20, 1.3, vars(), meta);
          if (rng.chance(0.18)) this.say('steal', 'cons', 10, 3.5, vars(), meta, 1.4);
        }
        break;
      case 'cross':
        this.say('cross', 'com', 45, 1.1, vars(), meta);
        if (rng.chance(0.15)) this.say('cross', 'cons', 22, 3, vars(), meta, 1.6);
        break;
      case 'shot': {
        this.anticipateAttack(m, e.player);     // tête ou reprise : le ballon n'a appartenu à personne
        this.momentum[e.team] += 3;
        const far = e.value > 25;
        this.say(far ? 'longshot' : 'shot', 'com', 60, 0.8, vars(), meta);
        if (far && rng.chance(0.35)) this.say('longshot', 'cons', 26, 3.5, vars(), meta, 1.8);
        break;
      }
      case 'header':
        break;
      case 'post': {
        this.clearBelow(70);
        // Un défenseur peut toucher son propre montant : c'est alors l'autre camp qui attaquait.
        const own = e.x * m.dir(e.team) < 0;
        const v = own ? vars({ player: -1, team: 1 - e.team }) : vars();
        this.say('post', 'com', 82, 2.2, v, meta);
        this.say('post', 'cons', 48, 5, v, meta, 0.6);
        break;
      }
      case 'miss': {
        const cat = e.value ? 'nearmiss' : 'miss';
        this.say(cat, 'com', 62, 2, vars(), meta);
        if (rng.chance(0.65)) this.say(cat, 'cons', 40, 5, vars(), meta, 0.5);
        break;
      }
      case 'save': {
        // e.team : camp du gardien ; e.player : gardien ; e.other : tireur.
        const v = buildVars(m.players, { player: e.other, keeper: e.player, team: e.team, s0: e.s0, s1: e.s1 });
        this.say('save', 'com', 68, 1.8, v, meta);
        if (rng.chance(0.5)) this.say('save', 'cons', 36, 4.5, v, meta, 0.5);
        break;
      }
      case 'goal': {
        this.carrier = -1;             // le score a changé : d'autres phrases de but
        this.afterGoal = true;
        this.queue.length = 0;
        const f = e.value;
        const v = vars();
        let cat = 'goal';
        if (f & GOAL_FLAGS.OWN) cat = 'ownGoal';
        else if (f & GOAL_FLAGS.LATE && f & (GOAL_FLAGS.EQUALIZER | GOAL_FLAGS.GOAHEAD)) cat = 'goalLate';
        else if (f & GOAL_FLAGS.OPENER) cat = 'goalOpener';
        else if (f & GOAL_FLAGS.EQUALIZER) cat = 'goalEqualizer';
        else if (f & GOAL_FLAGS.GOAHEAD) cat = 'goalAhead';
        else if (f & GOAL_FLAGS.BIGLEAD) cat = 'goalBigLead';
        else if (f & GOAL_FLAGS.EXTEND) cat = 'goalExtend';
        else if (f & GOAL_FLAGS.REDUCE) cat = 'goalReduce';
        if (cat === 'goal' || cat === 'ownGoal') this.say(cat, 'com', 100, 3, v, meta);
        else {
          this.say('goal', 'com', 100, 3, v, meta);
          this.say(cat, 'com', 96, 5, v, meta, 0.1);
        }
        this.say(f & GOAL_FLAGS.OWN ? 'ownGoal' : 'goalReaction', 'cons', 90, 8, v, meta, 0.2);
        break;
      }
      case 'disallowed':
        this.queue.length = 0;
        this.say('disallowed', 'com', 88, 3, vars(), meta);
        this.say('disallowed', 'cons', 50, 6, vars(), meta, 0.4);
        break;
      case 'corner':
        this.say('corner', 'com', 40, 2.5, vars(), meta);
        if (rng.chance(0.25)) this.say('corner', 'cons', 18, 3.5, vars(), meta, 1);
        break;
      case 'penalty':
        this.clearBelow(80);
        this.say('penalty', 'com', 92, 3, vars(), meta);
        this.say('penalty', 'cons', 70, 5, vars(), meta, 0.4);
        break;
      case 'foul': {
        if (!e.value && (e.player < 0 || !rng.chance(0.5))) break;
        this.say('foul', 'com', e.value ? 56 : 32, 1.8, vars(), meta);
        if (rng.chance(0.3)) this.say('foul', 'cons', 24, 4, vars(), meta, 0.5);
        break;
      }
      case 'advantage':
        if (rng.chance(0.6)) this.say('advantage', 'com', 30, 1.2, vars(), meta);
        break;
      case 'yellow':
        this.say('yellow', 'com', 74, 3.5, vars(), meta);
        if (rng.chance(0.55)) this.say('yellow', 'cons', 46, 5, vars(), meta, 0.4);
        break;
      case 'red':
        this.clearBelow(80);
        this.say('red', 'com', 86, 4, vars(), meta);
        this.say('red', 'cons', 72, 7, vars(), meta, 0.4);
        break;
      case 'change': {
        this.carrier = -1;            // cet emplacement a changé de joueur : d'autres sons à préparer
        this.entrees = this.entreeStep === e.step ? this.entrees + 1 : 1; this.entreeStep = e.step;
        if (this.entrees > 1) {
          this.queue = this.queue.filter((q) => q.category !== 'change' && q.category !== 'changes');
          // Des deux côtés à la fois : aucune équipe n'est citée.
          this.say('changes', 'com', 46, 3, vars({ player: -1, team: this.entreeTeam === e.team ? e.team : -1 }), meta, 0.15);
          if (rng.chance(0.5)) this.say('changes', 'cons', 22, 5, vars({ player: -1, team: -1 }), meta, 0.5);
          if (this.entreeTeam !== e.team) this.entreeTeam = -1;
          break;
        }
        this.entreeTeam = e.team;
        const sort = personne(m, e.value), v = vars();
        v.j2 = sort.call; v.de_j2 = elide(sort.call);
        this.anticipate(['change'], 'com', v);
        this.say('change', 'com', 46, 3, v, meta, 0.15);
        if (rng.chance(0.55)) this.say('change', 'cons', 22, 5, v, meta, 0.6);
        break;
      }
      case 'offside':
        this.say('offside', 'com', 42, 2, vars(), meta);
        if (rng.chance(0.4)) this.say('offside', 'cons', 22, 4.5, vars(), meta, 0.6);
        break;
      case 'added':
        this.say('added', 'com', 33, 4, vars(), meta);
        break;
      case 'halftime':
        this.queue.length = 0;
        this.say('halftime', 'com', 80, 5, vars(), meta, 0.5);
        this.say('halftime', 'cons', 60, 8, vars(), meta, 0.8);
        break;
      case 'etstart':
        this.queue.length = 0;
        this.say('extratime', 'com', 80, 5, vars(), meta, 0.5);
        this.say('extratime', 'cons', 50, 8, vars(), meta, 0.8);
        break;
      case 'shootout':
        this.queue.length = 0;
        this.say('shootout', 'com', 90, 5, vars(), meta);
        this.say('shootout', 'cons', 60, 6, vars(), meta, 0.5);
        break;
      case 'so_ready':
        if (idle) this.say('penaltyTaker', 'com', 40, 2, vars({ keeper: keeper(1 - e.team) }), meta, 0.2);
        break;
      case 'so_goal':
        this.queue.length = 0;
        this.say('soGoal', 'com', 84, 2.2, vars(), meta);
        if (rng.chance(0.25)) this.say('soGoal', 'cons', 40, 3, vars(), meta, 0.5);
        break;
      case 'so_miss': {
        this.queue.length = 0;
        if (e.value) {
          const v = vars({ keeper: e.other });
          this.say('soSave', 'com', 85, 2.2, v, meta);
          if (rng.chance(0.4)) this.say('soSave', 'cons', 42, 3, v, meta, 0.5);
        } else {
          this.say('soMiss', 'com', 85, 2.2, vars(), meta);
          if (rng.chance(0.4)) this.say('soMiss', 'cons', 42, 3, vars(), meta, 0.5);
        }
        break;
      }
      case 'fulltime': {
        this.queue.length = 0;
        const winner = e.team;
        if (m.period === 5) {
          const v = vars();
          this.say('soEnd', 'com', 98, 7, v, meta);
          this.say('soEnd', 'cons', 70, 10, v, meta, 0.3);
        } else if (winner >= 0) {
          const v = vars();
          this.say('fulltimeWin', 'com', 95, 7, v, meta, 0.4);
          this.say('fulltimeWin', 'cons', 70, 10, v, meta, 0.6);
        } else {
          this.say('fulltimeDraw', 'com', 95, 7, vars(), meta, 0.4);
          this.say('fulltimeDraw', 'cons', 70, 10, vars(), meta, 0.6);
        }
        break;
      }
      default: break;
    }
    this.context = null;
  }

  // Présentation avant le coup d'envoi.
  intro(duration = Infinity) {
    this.introEnd = this.time + duration;
    const vars = this.match ? buildVars(this.match.players, { player: -1, other: -1 }) : {};
    this.say('intro', 'com', 60, 3, vars, { seq: -1, type: 'intro' });
    this.say('intro', 'cons', 55, 9, vars, { seq: -1, type: 'intro' }, 0.3);
    this.say('intro', 'com', 50, 14, vars, { seq: -1, type: 'intro' }, 0.6);
    this.anticipateKickoff(['intro', 'kickoff']);
  }

  // Répliques de remplissage : temps forts, temps faibles, chamailleries.
  filler(m) {
    if (m.phase !== 'play' || m.period === 5) return;
    const rng = this.rng;
    const s = m.score;
    const lead = this.momentum[0] > this.momentum[1] ? 0 : 1;
    const v = buildVars(m.players, { player: -1, other: -1, team: lead, s0: s[0], s1: s[1] });
    const meta = { seq: m.eventSeq - 1, type: 'filler', team: -1, player: -1, s0: s[0], s1: s[1] };
    const minute = m.minute();
    const gap = Math.abs(this.momentum[0] - this.momentum[1]);
    const r = rng.next();
    this.context = { lead };
    const calm = this.time - this.lastShot > 25;
    // La fin du match, pas le début d'une prolongation.
    const closing = m.period === 2 ? minute >= 82 : m.period === 4 && minute >= 112;
    if (closing && Math.abs(s[0] - s[1]) <= 1 && !this.lateDone) {
      this.lateDone = true;
      this.say('lateMatch', 'com', 26, 2.5, v, meta);
      this.say('lateMatch', 'cons', 16, 4, v, meta, 0.4);
    } else if (minute >= 60 && m.fatigue && this.time - this.lastFatigue > 60 && m.players.filter((p) => !p.sentOff && barres(p) === 1).length >= 3) {
      this.lastFatigue = this.time;
      const d = rng.chance(0.5);
      this.say('fatigue', d ? 'com' : 'cons', 17, 2.5, v, meta);
      if (d) this.say('fatigue', 'cons', 13, 5, v, meta, 0.4);
    } else if (gap > 5 && this.time - this.lastMomentum > 28) {
      this.lastMomentum = this.time;
      this.say('momentumHigh', 'com', 22, 2, v, meta);
      if (rng.chance(0.6)) this.say('momentumHigh', 'cons', 14, 4, v, meta, 0.5);
    } else if (r < 0.45 || !calm && r >= 0.65) {
      // Après une occasion, on ne parle pas de temps faible : les deux compères se chamaillent.
      // Échange entre les deux compères.
      if (rng.chance(0.55)) {
        this.say('banterCom', 'com', 16, 2, v, meta);
        this.say('banterCons', 'cons', 15, 6, v, meta, 0.3);
      } else {
        this.say('banterCons', 'cons', 16, 2, v, meta);
        this.say('banterReply', 'com', 15, 6, v, meta, 0.3);
      }
    } else if (r < 0.65 && s[0] !== s[1] && minute > 25) {
      const behind = s[0] < s[1] ? 0 : 1;
      this.say('trailing', 'cons', 16, 2.5, buildVars(m.players, { player: -1, other: -1, team: 1 - behind, s0: s[0], s1: s[1] }), meta);
    } else {
      const who = rng.chance(0.5) ? 'com' : 'cons';
      this.say('momentumLow', who, 14, 2, v, meta);
      if (who === 'cons' && rng.chance(0.4)) this.say('agree', 'com', 13, 5, v, meta, 0.3);
    }
    this.context = null;
  }

  update(dt, m) {
    this.time += dt;
    this.backend.tick(dt);
    // Celui qui porte le ballon, ou à qui il est destiné, peut frapper : on prépare ses sons.
    // Le receveur compte aussi : reprise de volée ou tête sans avoir eu le ballon.
    if (m) {
      const pid = m.owner >= 0 ? m.owner : m.receiver;
      const p = pid >= 0 ? m.players[pid] : null;
      if (p && pid !== this.carrier && p.x * m.dir(p.team) > 0) {
        this.carrier = pid;
        this.anticipateAttack(m, pid);
      }
    }
    for (let t = 0; t < 2; t++) this.momentum[t] *= Math.exp(-dt / 14);

    if (this.current && !this.backend.busy()) {
      this.current.entry.end = this.time;
      this.lastEnd = this.time;
      // Silence pour laisser entendre le stade, plus long après une phrase anodine.
      this.gap = this.current.priority < 30 ? this.rng.range(0.8, 2.2) : this.current.priority < 90 ? 0.25 : 0.12;
      this.current = null;
      this.onQuiet && this.onQuiet();
    }

    if (m && !this.current && !this.queue.length && this.time - this.lastEnd > this.nextFiller) {
      this.nextFiller = this.rng.range(3.5, 7);
      this.filler(m);
    }

    // Abandon des phrases dépassées.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (this.time > q.at + q.ttl) this.queue.splice(i, 1);
    }
    let best = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const q = this.queue[i];
      if (this.time < q.at) continue;
      if (best < 0 || q.priority > this.queue[best].priority) best = i;
    }
    if (best < 0) return;
    const next = this.queue[best];
    if (this.current) {
      // Un événement majeur coupe la parole ; une action coupe aussi le bavardage d'ambiance.
      // Un but coupe tout ce qui n'est pas déjà un but : même un carton rouge en cours de récit.
      const major = (next.priority >= 82 && next.priority >= this.current.priority + 15) || (next.priority >= 100 && this.current.priority < 90);
      const chatter = this.current.entry.type === 'filler' && next.priority >= 40 && next.meta.type !== 'filler';
      if (!major && !chatter) return;
      this.interrupt();
    } else if (this.time - this.lastEnd < this.gap && next.priority < 58) return;

    this.queue.splice(best, 1);
    // Les faits sont établis au moment de parler, pas à celui où la réplique a été prévue.
    const known = this.match ? facts(next.category, next.context, this.match, { now: this.time, lastShot: this.lastShot, consAt: this.consAt }) : {};
    const line = this.pick(next.category, next.who, next.vars, known);
    if (!line) return;
    line.facts = Object.keys(known).filter((k) => known[k]);
    // Une phrase de présentation qui déborderait sur le match n'est pas commencée.
    const length = this.backend.durationOf?.(next.who, line.text) ?? spokenTime(line.text);
    if (next.category === 'intro' && this.time + length > this.introEnd) return;
    this.speakLine(next, line);
  }

  speakLine(item, line) {
    const goal = item.priority >= 90;
    const heat = goal ? 1 : item.priority >= 60 ? 0.65 : item.priority >= 30 ? 0.3 : 0;
    const com = item.who === 'com';
    const rate = (com ? 1.02 : 1.05) + heat * (com ? 0.2 : 0.12);
    // Poussée trop haut, la synthèse sonne métallique : c'est surtout le débit qui porte la tension.
    const pitch = (com ? 1 : 0.95) + heat * (com ? 0.12 : 0.06);
    const entry = {
      start: this.time, end: -1, who: item.who, text: line.text, template: line.template, category: item.category,
      priority: item.priority, ...item.meta, interrupted: false, rate, pitch, facts: line.facts,
    };
    if (item.who === 'cons') this.consAt = this.time;
    this.log.push(entry);
    if (this.log.length > 2000) this.log.shift();
    this.current = { priority: item.priority, entry };
    this.backend.speak(item.who, line.text, { rate, pitch });
    this.onLine && this.onLine(SPEAKERS[item.who], line.text);
  }

  stop() {
    this.queue.length = 0;
    if (this.current) { this.current.entry.end = this.time; this.current.entry.interrupted = true; this.current = null; }
    this.backend.cancel();
    this.onLine && this.onLine('', '');
  }
}
