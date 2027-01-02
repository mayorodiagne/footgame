// Le banc et les changements. Un emplacement (p.id) porte une seule personne à la fois, mais peut en changer pendant le match :
// `p.qui` dit laquelle. Une personne a un numéro de 0 à 35 (18 par équipe : les onze, puis le banc) ; buts, cartons et notes sont à elle.
import { DT, TEAM_SIZE, HALF_L, HALF_W, ACT } from './constants.js';
import { Rng } from '../core/rng.js';
import { angleDiff, clamp, len } from '../core/math.js';
import { LIGNE, buildBanc, notesBanc } from './teams.js';
import { SEUILS, enForme, user } from './forme.js';
import { creerMains } from './sortie.js';
import { strideLength } from './constants.js';

export const GENS = 18;                         // par équipe
const MAX = 5, PROLONGATION = 1;                // changements permis, et en plus dès la prolongation
export const TENIR = 0.5;                              // touche tenue pour dire oui (s)
const VISIBLE = 5, REPIT = 8;                   // durée d'une proposition (s) ; temps entre deux, en minutes affichées
const LIRE = 3.2;                               // l'adversaire attend ce temps-là avant de jouer sa remise, pour qu'on puisse lire et répondre (s)
const SCENE = 3.2, COUPE = 0.8;                 // durée de la scène ; on peut la passer après (s)
const DERNIER = 84;                             // l'ordinateur ne demande plus de changement après cette minute
const TARD = 88;                                // plus de proposition après cette minute
const ARRET = 0;                                  // temps additionnel par changement (s affichées) : aucun, l'horloge est arrêtée pendant la scène
const BILAN = ['yellow', 'goals', 'assists', 'shots', 'onTarget', 'passOk', 'tackles', 'saves', 'fouls'];
export const CHANGEMENTS = ['proposes', 'auto', 'menu'];

export function formerBancs(m) {
  const sans = m.config.atelier || m.config.shootoutOnly;
  m.gens = [0, 1].map((t) => {
    const onze = m.players.slice(t * TEAM_SIZE, (t + 1) * TEAM_SIZE).map((p) => ({ first: p.first, last: p.last, number: p.number, short: p.short, call: p.call, look: p.look, ligne: LIGNE[p.role] }));
    return [...onze, ...(sans ? [] : buildBanc(m.equipes[t]))].map((g, n) => ({ ...g, id: t * GENS + n, team: t, n, forme: 0, energie: 1, slot: n < TEAM_SIZE ? n : -1, etat: n < TEAM_SIZE ? 'terrain' : 'banc', entre: -1, sorti: -1, bilan: null }));
  });
  for (const p of m.players) p.qui = p.team * GENS + p.slot;
  m.banc = {
    faits: [0, 0], demandes: [[], []], offre: [null, null], derniere: [-99, -99], dernierQui: [-1, -1], plans: [null, null],
    rng: new Rng(Math.imul(m.config.seed + 7, 0x85ebca6b) ^ 0x27d4eb2f), scene: null,
  };
}

export const personne = (m, id) => m.gens[Math.floor(id / GENS)][id % GENS];
/** Tous ceux qui ont joué, avec ce qu'ils ont fait : ceux du terrain, et ceux qui sont sortis. */
export function joueursDuMatch(m, t) {
  return m.gens[t].filter((g) => g.etat !== 'banc').map((g) => (g.slot >= 0 ? { ...g, ...m.players[t * TEAM_SIZE + g.slot], id: g.id, slot: g.slot, pid: t * TEAM_SIZE + g.slot } : { ...g, ...g.bilan, pid: -1 }));
}
export const permis = (m) => MAX + (m.period >= 3 ? PROLONGATION : 0);
export const reste = (m, t) => Math.max(0, permis(m) - m.banc.faits[t] - m.banc.demandes[t].length);
/** Peut-on encore changer, à ce moment du match ? */
export const possibles = (m) => m.period < 5 && !m.over && !m.atelier && !m.config.shootoutOnly;

/** Les remplaçants encore libres, ceux de sa ligne d'abord, le plus en forme en premier. */
export function remplacants(m, t, slot) {
  const l = LIGNE[m.players[t * TEAM_SIZE + slot].role], pris = m.banc.demandes[t].map((d) => d.entre);
  return m.gens[t].filter((g) => g.etat === 'banc' && !pris.includes(g.n)).sort((a, b) => (b.ligne === l) - (a.ligne === l) || b.forme - a.forme || a.n - b.n);
}

/** Pourquoi ce changement est impossible ; '' s'il est permis. */
export function refus(m, t, slot, n) {
  const p = m.players[t * TEAM_SIZE + slot], g = m.gens[t][n];
  if (!possibles(m)) return 'fini';
  if (!g || g.etat !== 'banc') return 'sorti';
  if (!p || p.sentOff) return 'exclu';
  if ((g.ligne === 'GK') !== (p.role === 'GK')) return 'gardien';
  if (m.banc.demandes[t].some((d) => d.slot === slot || d.entre === n)) return 'deja';
  return reste(m, t) > 0 ? '' : 'compte';
}

/** Demande un changement : il se fera au prochain arrêt du jeu. Rend la raison d'un refus, ou ''. */
export function demander(m, t, slot, n) {
  const non = refus(m, t, slot, n);
  if (non) return non;
  m.banc.demandes[t].push({ slot, entre: n });
  if (m.banc.offre[t]?.slot === slot) m.banc.offre[t] = null;
  return '';
}
export function annuler(m, t, slot) { m.banc.demandes[t] = m.banc.demandes[t].filter((d) => d.slot !== slot); }

// L'emplacement `p` prend le nom, le numéro, l'allure et les qualités du remplaçant `g`.
function habiller(m, p, g) {
  Object.assign(p, { qui: g.id, first: g.first, last: g.last, short: g.short, call: g.call, number: g.number, look: g.look, forme: g.forme, attrs: enForme(notesBanc(m.equipes[p.team], g.n - TEAM_SIZE, p.role), g.forme) });
}

// Le joueur `g` prend la place de celui qui est à cet emplacement.
function changer(m, t, { slot, entre }) {
  const p = m.players[t * TEAM_SIZE + slot], sort = m.gens[t][p.qui % GENS], g = m.gens[t][entre];
  sort.bilan = Object.fromEntries(BILAN.map((k) => [k, p[k]])); sort.energie = p.energie; sort.slot = -1; sort.etat = 'sorti'; sort.sorti = m.minute();
  g.slot = slot; g.etat = 'terrain'; g.entre = m.minute();
  habiller(m, p, g); p.energie = g.energie; p.stamina = 1; p.essouffle = false;
  for (const k of BILAN) p[k] = 0;
  p.gk = creerMains(); p.tackleLoad = 0; p.tackleRep = 0; p.stun = 0; p.action = ACT.NONE; p.plan = null;
  p.feinteT = p.marque = p.vite = p.faceT = p.abriT = p.volte = -9;
  user(m, p);
  m.banc.faits[t]++; m.stoppage += ARRET;
  m.emit('change', t, p.id, -1, sort.id);
  return { team: t, slot, entre: g.id, sort: sort.id };
}

/** Fait tous les changements demandés. */
export function faireChangements(m) {
  const L = [];
  for (let t = 0; t < 2; t++) { for (const d of m.banc.demandes[t]) if (!m.players[t * TEAM_SIZE + d.slot].sentOff) L.push(changer(m, t, d)); m.banc.demandes[t].length = 0; }
  return L;
}

// ---------------------------------------------------------------- Match gardé (sauvegarde.js)
const ETATS = ['terrain', 'banc', 'sorti'], rond = (v) => Math.round(v * 1000) / 1000;
/** Qui joue, qui est sorti, et où en sont les changements. */
export function photoBanc(m) {
  const B = m.banc;
  return {
    gens: m.gens.map((L) => L.map((g) => [g.forme, rond(g.energie), g.slot, ETATS.indexOf(g.etat), g.entre, g.sorti, g.bilan ? BILAN.map((k) => g.bilan[k]) : null])),
    faits: [...B.faits], demandes: B.demandes.map((L) => L.map((d) => [d.slot, d.entre])), derniere: [...B.derniere], dernierQui: [...B.dernierQui], plans: B.plans.map((P) => P && P.map((x) => [x.minute, x.n])),
  };
}
const entier = (v, a, b) => Number.isInteger(v) && v >= a && v <= b, nombre = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
const deux = (L, f) => Array.isArray(L) && L.length === 2 && L.every(f);
export function bancLisible(b) {
  return deux(b.gens, (L) => Array.isArray(L) && (L.length === TEAM_SIZE || L.length === GENS)
      && L.every((g, n) => entier(g[0], -1, 1) && nombre(g[1], 0, 1) && entier(g[2], -1, TEAM_SIZE - 1) && entier(g[3], 0, 2) && (g[3] === 0) === (g[2] >= 0) && entier(g[4], -1, 140) && entier(g[5], -1, 140) && (g[3] === 2) === !!g[6] && (!g[6] || (g[6].length === BILAN.length && g[6].every((v) => nombre(v, 0, 1e5)))) && !(n < TEAM_SIZE && g[3] === 1))
      && new Set(L.filter((g) => g[3] === 0).map((g) => g[2])).size === TEAM_SIZE && L.filter((g) => g[3] === 0).length === TEAM_SIZE && (L.find((g) => g[2] === 0) === L[0] || L.find((g) => g[2] === 0) === L[TEAM_SIZE]))
    && deux(b.faits, (n) => entier(n, 0, MAX + PROLONGATION)) && [0, 1].every((t) => b.gens[t].filter((g) => g[3] === 2).length === b.faits[t])
    && deux(b.demandes, (L) => Array.isArray(L) && L.length <= MAX + PROLONGATION && L.every((d) => entier(d[0], 0, TEAM_SIZE - 1) && entier(d[1], TEAM_SIZE, GENS - 1)))
    && deux(b.derniere, (n) => nombre(n, -99, 140)) && deux(b.dernierQui, (n) => entier(n, -1, 2 * GENS - 1))
    && deux(b.plans, (P) => P === null || (Array.isArray(P) && P.every((x) => entier(x[0], 0, 140) && entier(x[1], 1, MAX))));
}
/** Remet chacun à sa place dans ce match tout neuf. */
export function remettreBanc(m, b) {
  m.gens.forEach((L, t) => L.forEach((g, n) => {
    const x = b.gens[t][n], avant = g.forme;
    if (!x) return;
    g.forme = x[0]; g.energie = x[1]; g.slot = x[2]; g.etat = ETATS[x[3]]; g.entre = x[4]; g.sorti = x[5]; g.bilan = x[6] && Object.fromEntries(BILAN.map((k, i) => [k, x[6][i]]));
    if (g.slot < 0) return;
    const p = m.players[t * TEAM_SIZE + g.slot];
    if (n >= TEAM_SIZE) habiller(m, p, g); else { p.attrs = enForme(p.attrs, g.forme - avant); p.forme = g.forme; }
  }));
  Object.assign(m.banc, { faits: [...b.faits], derniere: [...b.derniere], dernierQui: [...b.dernierQui], plans: b.plans.map((P) => P && P.map(([minute, n]) => ({ minute, n }))) });
  m.banc.demandes = [[], []];
  b.demandes.forEach((L, t) => L.forEach(([slot, n]) => demander(m, t, slot, n)));
}

// ---------------------------------------------------------------- À chaque arrêt du jeu
const humains = (m, t) => m.seats.some((s) => s.team === t);
const mode = (m, t) => (humains(m, t) ? m.config.changements : 'auto');
const fatigues = (m, t, seuil) => m.players.slice(t * TEAM_SIZE, (t + 1) * TEAM_SIZE).filter((p) => !p.sentOff && p.role !== 'GK' && p.energie < seuil && remplacants(m, t, p.slot)[0]?.ligne === LIGNE[p.role]).sort((a, b) => a.energie - b.energie);

// L'ordinateur : trois à cinq changements entre la pause et la 85e, un ou deux à la fois, les plus fatigués d'abord.
function planifier(m) {
  // Un match court a peu d'arrêts : on vise plus tôt dans chaque tranche, sinon l'occasion passe.
  const r = m.banc.rng, k = Math.min(1, m.config.duration / 10);
  return [[45, 15, 1 + r.int(2)], [60, 10, 1 + r.int(2)], [70, 7, 1]].map(([de, dans, n]) => ({ minute: de + r.int(Math.ceil(dans * k)), n }));
}
function changerSeul(m, t) {
  const plan = (m.banc.plans[t] ??= planifier(m)), mn = m.minute();
  if (mn > DERNIER || (m.banc.demandes[1 - t].length && plan.length && mn < plan[0].minute + 4)) return;      // l'autre équipe change déjà à cet arrêt : au prochain, sauf en retard
  let n = 0;
  while (plan.length && mn >= plan[0].minute && n + plan[0].n <= 2) n += plan.shift().n;      // un ou deux à la fois
  if (n) {
    // Un remplaçant ne ressort pas, et une vedette encore fraîche reste.
    for (let k = 0; k < n; k++) { const p = fatigues(m, t, 2).find((q) => q.qui % GENS < TEAM_SIZE && !m.banc.demandes[t].some((d) => d.slot === q.slot) && !(m.equipes[t].vedettes.includes(q.number) && q.energie >= SEUILS.vert)); if (p) demander(m, t, p.slot, remplacants(m, t, p.slot)[0].n); }
  }
}

// Coup franc assez près pour tirer : on ne dérange pas celui qui vise.
const dangereux = (m, t, r) => r.type === 'penalty' || (r.type === 'freekick' && r.team === t && len(m.dir(t) * HALF_L - r.x, r.z) < 32);

function proposer(m, t, r) {
  const B = m.banc;
  if (B.offre[t] || reste(m, t) < 1 || dangereux(m, t, r) || (m.period === 2 && m.minute() > TARD) || m.clock / 60 - B.derniere[t] < REPIT) return;
  const p = fatigues(m, t, SEUILS.orange).find((q) => q.qui !== B.dernierQui[t] && !B.demandes[t].some((d) => d.slot === q.slot));
  if (!p) return;
  B.offre[t] = { slot: p.slot, sort: p.qui, entre: remplacants(m, t, p.slot)[0].n, t: 0, tenu: [0, 0], libre: [false, false], avant: [B.derniere[t], B.dernierQui[t]] };
  B.derniere[t] = m.clock / 60; B.dernierQui[t] = p.qui;
  m.emit('offre', t, p.id, -1, B.offre[t].entre);
}

/** Le ballon vient de s'arrêter ; `r` : par quoi le jeu repartira. */
export function arretDuJeu(m, r) {
  if (!possibles(m) || !m.fatigue) return;
  const ordre = m.steps & 1 ? [1, 0] : [0, 1];
  for (const t of ordre) if (mode(m, t) === 'auto' && m.period >= 2) changerSeul(m, t);
  // Un changement se fait déjà à cet arrêt : la scène cacherait la proposition. Elle viendra au prochain.
  if (!m.banc.demandes[0].length && !m.banc.demandes[1].length) for (const t of ordre) if (mode(m, t) === 'proposes') proposer(m, t, r);
}

/** À chaque pas, ballon arrêté : la proposition vit, et on lit la réponse. Vrai quand un changement vient d'être accepté. */
export function ecouterOffres(m) {
  let oui = false;
  for (let t = 0; t < 2; t++) {
    const o = m.banc.offre[t];
    if (!o) continue;
    o.t += DT;
    for (const s of m.seats) {
      if (s.team !== t) continue;
      const i = m.inputs[s.index], tient = !!(i.remplacer || i.clavier?.call || (i.ok && !(m.phase === 'setpiece' && m.sp.taker === s.pid)));
      if (!tient) { o.libre[s.index] = true; o.tenu[s.index] = 0; } else if (o.libre[s.index]) o.tenu[s.index] += DT;      // déjà tenue avant : elle ne répond pas
      if (o.tenu[s.index] >= TENIR) { m.banc.offre[t] = null; if (!demander(m, t, o.slot, o.entre)) { oui = true; m.emit('offreoui', t, t * TEAM_SIZE + o.slot, -1, o.entre); } break; }
    }
    if (m.banc.offre[t] && o.t >= VISIBLE) m.banc.offre[t] = null;
  }
  return oui;
}
export function fermerOffres(m) { m.banc.offre[0] = m.banc.offre[1] = null; }
/** La scène de l'équipe d'en face ferme une proposition encore sans réponse : elle ne compte pas, et reviendra au prochain arrêt. */
export function rendreOffres(m) { m.banc.offre.forEach((o, t) => { if (o) [m.banc.derniere[t], m.banc.dernierQui[t]] = o.avant; }); fermerOffres(m); }
/** Quelqu'un est en train de dire oui : une demi-seconde au plus. */
export const onRepond = (m) => m.banc.offre.some((o) => o && o.tenu.some((v) => v > 0));
/** On laisse le temps de lire et de répondre avant que l'ordinateur joue sa remise. */
export const onLit = (m) => m.banc.offre.some((o) => o && o.t < LIRE);
export const enAttente = (m) => m.period < 5 && m.banc.demandes.some((L) => L.length > 0);

// ---------------------------------------------------------------- La scène, devant les bancs
// Celui qui sort trottine vers la touche, l'autre l'attend derrière la ligne ; ils se tapent dans la main, et il entre en courant.
// Le premier de la liste est montré, les autres sont annoncés. Le quatrième arbitre tient le panneau (render/snapshot.js).
export const LIGNE_Z = -HALF_W;                 // la touche des bancs
export const sens = (pid) => (pid < TEAM_SIZE ? -1 : 1);      // de quel côté de la ligne médiane est son banc
export function ouvrirScene(m) {
  const L = faireChangements(m), { team, slot, sort } = L[0], p = m.players[team * TEAM_SIZE + slot], c = sens(p.id), x = c * 6;
  m.phase = 'change'; m.phaseT = 0;
  m.banc.scene = { L, pid: p.id, libre: false, loin: 9 };
  p.x = x + c * 0.36; p.z = LIGNE_Z - 0.9; p.vx = p.vz = 0; p.facing = Math.PI / 2; p.ai.tx = x; p.ai.tz = LIGNE_Z + 16;
  m.sortant = { qui: sort, pid: p.id, x0: x, x: x - c * 0.36, z: LIGNE_Z + 5.4, v: 3.4, facing: -Math.PI / 2, phase: 0, tape: 0 };
}
/** Celui qui entre attend derrière la ligne, puis part en courant ; personne d'autre ne le dirige. */
export function fairEntrer(m) {
  const S = m.banc.scene, p = m.players[S.pid], va = S.loin < 0.35;
  p.mx = 0; p.mz = va ? 1 : 0; p.sprint = S.loin < -0.5;
  if (!va) { p.facing = Math.PI / 2; p.vx = p.vz = 0; }
}
/** Un pas de la scène ; vrai quand elle est finie. */
export function suivreScene(m, presse) {
  const s = m.sortant, S = m.banc.scene, dehors = s.z < LIGNE_Z - 1.5;
  // Passé la touche, il ralentit et tourne le long des panneaux, vers son banc.
  s.v += clamp((s.z > LIGNE_Z - 0.6 ? 3.8 : 1.5) - s.v, -5 * DT, 5 * DT);
  if (dehors) s.facing += clamp(angleDiff(sens(S.pid) > 0 ? 0 : -Math.PI, s.facing), -3.2 * DT, 3.2 * DT);
  s.x += Math.cos(s.facing) * s.v * DT; s.z += Math.sin(s.facing) * s.v * DT; s.phase += (s.v * DT / strideLength(s.v)) * Math.PI * 2;
  S.loin = Math.min(S.loin, s.z - LIGNE_Z + 0.9);          // ce qu'il reste jusqu'à celui qui entre
  s.tape = clamp(1 - Math.abs(S.loin - 0.3) / 1.4, 0, 1);
  const coupe = presse && S.libre && m.phaseT > COUPE;      // une touche déjà tenue avant la scène ne la coupe pas
  if (!presse) S.libre = true;
  return m.phaseT >= SCENE || coupe;
}
export function fermerScene(m) { m.banc.scene = null; m.sortant = null; }
