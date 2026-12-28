// Contrôle humain : lecture des entrées abstraites, changement de joueur, jauge, mise en mémoire.
import { DT, HALF_L, ACT, KICK } from './constants.js';
import { clamp, len } from '../core/math.js';
import {
  canKick, choosePassTarget, doPass, doLob, doShot, doTackle, doSkill, doHeader, inCrossZone, startKick, doLong, ZONE_TIR, frapper, JAUGE_APRES,
  feinter, raser,
} from './actions.js';
import { humanRestart } from './rules.js';
import { rejoindre, tenirLeRythme } from './conduite.js';
import { inOwnBox } from './keeper.js';
import { commanderGardien, poserAuSol, relancerMain, resterDansLaSurface } from './sortie.js';
import { prendreLesGants, piloterGardien } from './gants.js';
import { creerAppel, commander, appeler, choisirPartenaire, proteger, serre, tournerLeDos, contenir, receveurPilote } from './partenaire.js';
import { marquer, occasion } from './defense.js';

export const PASSES = ['assistee', 'moyenne', 'manuelle'], GARDIENS = ['auto', 'aide', 'manuel'];

// `options` : aide aux passes et gardien de ce joueur (écran Options).
export function createSeat(index, team, options = {}) {
  return {
    index, team, pid: team * 11 + 9,
    passes: PASSES.includes(options.passes) ? options.passes : 'assistee', gardien: GARDIENS.includes(options.gardien) ? options.gardien : 'aide',
    gants: false,                        // il dirige lui-même son gardien, ballon loin des mains (gants.js)
    prev: { pass: false, shoot: false, lob: false, skill: false, call: false, marque: false, x: 0, z: 0 },
    garde: '',      // touche pressée avant ou pendant la course du tireur, et encore tenue
    charge: '', chargeT: 0, feinte: '', feinteT: 0, arme: 0,      // appui commencé, et Passe pressée par-dessus : ce sera peut-être une feinte
    chargeSprint: false, chargeSkill: false, chargeCall: false,
    buffer: { type: '', power: 0, t: 0, through: false, driven: false, call: false },
    inactif: 0,                          // temps depuis la dernière commande, quelle qu'elle soit (s)
    switchCd: 0, lastManual: -10, lastPid: -1, assist: false, assistX: 0, assistZ: 0,
    lastX: 1, lastZ: 0, lentX: 0, lentZ: 0, initialised: false, tenuX: 0, tenuZ: 0, ecarte: false, recoit: -9,
    geste: -1,                           // touche Geste tenue pour le gardien (s)
    marque: -1, choix: false, choixT: 0, // marquage tenu (s) ; appui bref encore possible : il changera de joueur
    repos: 0, cap: -1, capX: 1, capZ: 0,      // arrêt du porteur (s) ; celui qui a tourné le dos pour protéger, et où il regardait avant
    cible: -1, vise: null, cote: 0,      // pendant l'appui : receveur visé, ou point visé dans le but
    appel: creerAppel(),                 // partenaire commandé
    jauge: { type: '', power: 0, reste: 0, partie: false, pid: 0, rasant: false },      // force relâchée, montrée jusqu'à 0,4 s après la frappe
  };
}

// Feinte voulue : Tir ou Centre tenu depuis sept pas au moins quand Passe arrive. Deux boutons pressés à moins de 100 ms l'un de l'autre,
// c'est un pouce posé sur les deux : lus une fois par image, ils sont à six pas au plus, et le dernier ordre part.
const POUCE = 0.11;
const ENSEMBLE = 0.045;     // puis les deux tenus ensemble trois pas (s)

export function chargeDuration(type) { return type === 'shoot' ? 0.85 : 0.7; }

// Puissance courante de la jauge (0..1), lue par l'interface.
export function chargePower(seat) {
  return seat.charge ? clamp(seat.chargeT / chargeDuration(seat.charge), 0.05, 1) : 0;
}

// Au relâchement, la jauge garde la force du geste jusqu'à la frappe.
export function retenirForce(seat, type, power, partie = false) {
  const j = seat.jauge;
  j.type = type; j.power = power; j.partie = partie; j.pid = seat.pid; j.reste = partie ? JAUGE_APRES : 1; j.rasant = false;
}

function otherSeatPid(m, seat) {
  for (let i = 0; i < m.seats.length; i++) if (m.seats[i] !== seat) return m.seats[i].pid;
  return -1;
}

export function assignSeat(m, seat, pid) {
  if (seat.pid === pid && m.players[pid].human === seat.index) return;
  const old = m.players[seat.pid];
  if (old && old.human === seat.index) old.human = -1;
  seat.lastPid = seat.pid;
  seat.pid = pid;
  m.players[pid].human = seat.index;
  m.players[pid].ai.ordre = '';
  seat.assist = false;
  seat.gants = false;
}

// Meilleur joueur pour intervenir sur le ballon.
export function bestSwitch(m, seat, excludeCurrent) {
  const b = m.ball;
  const d0 = m.dir(seat.team);
  const other = otherSeatPid(m, seat);
  let best = -1, bestS = 1e9;
  for (let i = seat.team * 11 + 1; i < seat.team * 11 + 11; i++) {
    const p = m.players[i];
    if (p.sentOff || p.interdit || i === other || (excludeCurrent && i === seat.pid)) continue;
    let s = m.timeToBall(p) + len(p.x - b.x, p.z - b.z) * 0.012;
    if ((p.x - b.x) * d0 > 1) s += 0.4;    // dépassé par le ballon
    if (p.action === ACT.FALL || p.action === ACT.SLIDE) s += 2;
    if (s < bestS) { bestS = s; best = i; }
  }
  return best;
}

function manualSwitch(m, seat) {
  // Un second appui rapproché parcourt les autres candidats.
  let pid = bestSwitch(m, seat, true);
  if (m.time - seat.lastManual < 1.1 && pid === seat.lastPid) {
    const keep = seat.pid;
    seat.pid = pid;
    const alt = bestSwitch(m, seat, true);
    seat.pid = keep;
    if (alt >= 0 && alt !== keep) pid = alt;
  }
  if (pid >= 0) {
    assignSeat(m, seat, pid);
    seat.lastManual = m.time;
    seat.switchCd = 1.4;
    m.emit('switch', seat.team, pid);
  }
}

// Début d'un marquage : le meilleur défenseur d'abord. S'il est déjà dirigé, on attend de savoir si l'appui est bref.
const BREF = 0.2;
// `passe` : par la touche Passe (L2 garde le même joueur) ; `neuf` : elle vient d'être pressée, elle n'était pas déjà tenue.
function commencerMarque(m, seat, passe, neuf) {
  seat.marque = 0;
  if (!passe) return;
  const p = m.players[seat.pid];
  if (len(p.x - m.ball.x, p.z - m.ball.z) < 5 || bestSwitch(m, seat, false) === seat.pid) { seat.choix = neuf; seat.choixT = 0; } else manualSwitch(m, seat);
}

// Stick droit en défense : le partenaire de ce côté.
function choisirJoueur(m, seat, x, z) {
  const pid = choisirPartenaire(m, seat, x, z);
  if (pid < 0) return;
  assignSeat(m, seat, pid);
  seat.lastManual = m.time; seat.switchCd = 1.4;
  m.emit('switch', seat.team, pid);
}

// Consigne du défenseur qui marque, ou null s'il n'y a personne à marquer. Il pique le ballon quand il est découvert.
const versBallon = { x: 0, z: 0, sprint: true };
function suivreMarque(m, seat, p, input, ix, iz) {
  if (m.holder >= 0 || m.locked(p)) return null;
  const c = m.owner >= 0 ? m.players[m.owner] : m.pass.active && m.receiver >= 0 ? m.players[m.receiver] : null;
  if (!c) {
    // Ballon libre : il y va, là où il le rencontrera.
    m.timeToBall(p);
    const x = m.ipX - p.x, z = m.ipZ - p.z, d = len(x, z) || 1;
    versBallon.x = x / d; versBallon.z = z / d; versBallon.sprint = d > 1.5;
    return versBallon;
  }
  const M = marquer(m, p, c, input.sprint);
  // L2 : le stick déplace le défenseur, qui reste de face ; sans le stick, il se place seul.
  if (input.jockey && !input.contenir && len(ix, iz) > 0.2) { M.x = ix; M.z = iz; M.sprint = input.sprint && !p.essouffle; }
  if (m.owner === c.id && p.tackleLoad < 0.6 && occasion(m, p, c)) doTackle(m, p, false);
  return M;
}

// Attribution automatique : le contrôle suit le ballon sans surprendre.
function autoSwitch(m, seat, input) {
  const other = otherSeatPid(m, seat);
  const me = m.players[seat.pid];

  // Son penalty revient du poteau : il n'a pas le droit de le rejouer, la main passe au partenaire le plus proche.
  if (me.interdit && m.period < 5 && m.lastTouch === me.id && m.ball.vx * m.dir(me.team) < 0) { const n = bestSwitch(m, seat, true); if (n >= 0) { assignSeat(m, seat, n); seat.switchCd = 1; } return; }
  if (me.sentOff) { const n = bestSwitch(m, seat, true); if (n >= 0) assignSeat(m, seat, n); return; }

  // Gardien en possession : le joueur prend la relance.
  if (m.holder >= 0 && m.players[m.holder].team === seat.team) {
    if (seat.pid !== m.holder && other !== m.holder && claimsFirst(m, seat, m.holder)) assignSeat(m, seat, m.holder);
    return;
  }
  // Notre gardien a le ballon au pied (passe en retrait, sortie) : à nous de jouer.
  if (m.owner >= 0 && m.owner === m.keeperOf(seat.team).id) {
    if (seat.pid !== m.owner && other !== m.owner && claimsFirst(m, seat, m.owner)) assignSeat(m, seat, m.owner);
    return;
  }
  if (seat.gants && !(m.owner >= 0 && m.players[m.owner].team === seat.team)) return;      // il reste avec son gardien jusqu'à ce qu'il le rende
  if (me.role === 'GK' && m.holder !== seat.pid && !(m.phase === 'setpiece' && m.sp.taker === seat.pid)) {
    const n = bestSwitch(m, seat, true);
    if (n >= 0) assignSeat(m, seat, n);
    return;
  }
  const owner = m.owner >= 0 ? m.players[m.owner] : null;
  if (owner && owner.team === seat.team) {
    if (owner.id !== seat.pid && owner.id !== other && owner.role !== 'GK' && claimsFirst(m, seat, owner.id)) {
      assignSeat(m, seat, owner.id);
    }
    return;
  }
  if (seat.switchCd > 0 || me.action === ACT.SLIDE || me.action === ACT.TACKLE || me.action === ACT.FALL) return;
  if (m.pass.active && m.pass.team === seat.team) return;
  const b = m.ball;
  // Un partenaire envoyé au pressing y va seul : le jeu ne le met pas entre les mains du joueur en chemin.
  const envoye = seat.appel.pid;
  if (envoye >= 0 && m.players[envoye].ai.ordre !== 'marque' && len(m.players[envoye].x - b.x, m.players[envoye].z - b.z) < 18) return;
  const myD = len(me.x - b.x, me.z - b.z);
  if (myD < 9) return;
  const fresh = m.time - m.possChangeT < 0.45;
  const idle = Math.abs(input.x) < 0.2 && Math.abs(input.z) < 0.2;
  if (!fresh && !idle && myD < 20) return;
  const n = bestSwitch(m, seat, true);
  if (n < 0) return;
  const mine = m.timeToBall(me), theirs = m.timeToBall(m.players[n]);
  if (mine - theirs > 0.9) { assignSeat(m, seat, n); seat.switchCd = 1.6; }
}

// En coopération, un seul siège réclame le nouveau porteur : le passeur, sinon le plus proche.
function claimsFirst(m, seat, pid) {
  if (m.seats.length < 2) return true;
  const o = m.seats[1 - seat.index];
  if (o.team !== seat.team) return true;
  if (m.pass.from === seat.pid) return true;
  if (m.pass.from === o.pid) return false;
  const t = m.players[pid];
  const a = m.players[seat.pid], c = m.players[o.pid];
  return len(a.x - t.x, a.z - t.z) <= len(c.x - t.x, c.z - t.z);
}

export function updateHumans(m) {
  for (let i = 0; i < m.seats.length; i++) updateSeat(m, m.seats[i], m.inputs[i]);
}

const PRENDRE = 0.95;            // ballon plus près que cela : le stick oriente la première touche (m)
// Geste net du receveur : une nouvelle direction (plus de 50° de celle qu'il tenait en passant), qui ne va pas vers le ballon.
function part(seat, ix, iz, bx, bz) {
  const l = len(ix, iz) || 1, t = len(seat.tenuX, seat.tenuZ), b = len(bx, bz) || 1;
  return (t < 0.2 || (ix * seat.tenuX + iz * seat.tenuZ) / (l * t) < 0.64) && (ix * bx + iz * bz) / (l * b) < 0.3;
}

// Touches du clavier ou du tactile quand une manette sert aussi : leur sens dépend du jeu, celui des boutons est déjà traduit.
const AUCUNE = Object.freeze({ pass: false, shoot: false, lob: false, skill: false, call: false, sprint: false });

function updateSeat(m, seat, input) {
  const prev = seat.prev, clavier = input.manette ? input.clavier || AUCUNE : input;
  if (seat.jauge.reste > 0) { seat.jauge.reste -= DT; if (seat.jauge.reste <= 0) seat.jauge.type = ''; }
  if (!seat.jauge.type || seat.jauge.partie) seat.cible = -1;
  seat.vise = null;
  if (!seat.initialised) { seat.initialised = true; assignSeat(m, seat, seat.pid); m.players[seat.pid].human = seat.index; }
  if (seat.switchCd > 0) seat.switchCd -= DT;
  const ix = clamp(input.x, -1, 1), iz = clamp(input.z, -1, 1);
  const moving = len(ix, iz) > 0.12;
  if (moving) {
    const l = len(ix, iz), x = ix / l, z = iz / l;
    // Il change franchement de direction : d'un coup, ou peu à peu en marchant en rond (stick comparé à sa moyenne sur une seconde et demie).
    seat.lentX += (x - seat.lentX) * DT / 1.5; seat.lentZ += (z - seat.lentZ) * DT / 1.5;
    if (x * seat.lastX + z * seat.lastZ < 0.3 || (l > 0.35 && x * seat.lentX + z * seat.lentZ < 0.8 * len(seat.lentX, seat.lentZ))) m.players[seat.pid].volte = m.time;
    seat.lastX = x; seat.lastZ = z;
  }

  const garde = m.phase === 'play' && input[seat.garde] ? seat.garde : ''; if (m.phase === 'play') seat.garde = '';
  const pressPass = input.pass && (!prev.pass || garde === 'pass'), pressShoot = input.shoot && (!prev.shoot || garde === 'shoot');
  const pressLob = input.lob && (!prev.lob || garde === 'lob'), pressSkill = input.skill && !prev.skill;
  prev.call = !!input.call;
  const relPass = !input.pass && prev.pass, relShoot = !input.shoot && prev.shoot, relLob = !input.lob && prev.lob;
  prev.pass = input.pass; prev.shoot = input.shoot; prev.lob = input.lob; prev.skill = input.skill;
  prev.x = ix; prev.z = iz;
  // Passe tenue en défense, ✕ ou L2 : on marque.
  const passe = !!input.contenir || !!clavier.pass, tient = passe || !!input.jockey, pressMarque = passe && !prev.marque;
  prev.marque = passe;

  if (m.phase !== 'play') { seat.marque = -1; seat.choix = false; seat.repos = 0; seat.cap = -1; seat.appel.pid = -1; seat.appel.pilote = false; seat.appel.avant = !!input.call; }
  if (m.phase === 'setpiece') {
    humanRestart(m, seat, input, pressPass, pressShoot, pressLob, relPass, relShoot, relLob);
    return;
  }
  // Aux tirs au but, le ballon parti, plus aucune commande ne compte : ni course, ni tacle, ni seconde frappe. Le gardien a choisi son côté.
  if (m.phase !== 'play' || m.period === 5) { seat.charge = seat.feinte = ''; seat.buffer.type = ''; return; }

  // Possession : équipe du porteur, ou du passeur tant que la passe est en route.
  const attacking = m.holder >= 0 ? m.players[m.holder].team === seat.team
    : m.owner >= 0 ? m.players[m.owner].team === seat.team
      : m.pass.active ? m.pass.team === seat.team : m.lastTeam === seat.team;

  // Un appui bref sur Passe change de joueur, même en marquant avec L2 ; tenue, elle garde le meilleur défenseur.
  if (seat.choix) {
    seat.choixT += DT;
    if (attacking || seat.choixT > BREF) seat.choix = false;
    else if (!passe) { seat.choix = false; manualSwitch(m, seat); }
  }
  if (seat.marque >= 0) {
    if (tient) { seat.marque += DT; seat.switchCd = Math.max(seat.switchCd, 0.4); } else seat.marque = -1;
  }
  autoSwitch(m, seat, input);
  const p = m.players[seat.pid];
  p.human = seat.index;
  if (seat.gants) {
    if (m.holder === p.id || m.owner === p.id) seat.gants = false;      // ballon en main ou au pied : commandes habituelles
    else {
      seat.geste = -1; seat.appel.avant = !!input.call;
      if (pressPass || pressMarque || pressSkill || input.changer) { seat.lastManual = -9; manualSwitch(m, seat); }      // le meilleur, même s'il vient de le quitter
      else if (input.cx || input.cz) choisirJoueur(m, seat, input.cx, input.cz);
      if (seat.gants) piloterGardien(m, seat, p, input, ix, iz, (pressShoot && clavier.shoot) || input.tacle || input.glisse);
      return;
    }
  }

  // --- Déplacement ---
  // Touche Appel tenue : les directions vont au partenaire, le joueur dirigé se débrouille.
  const pilote = commander(m, seat, input, ix, iz, attacking);
  const dirige = moving && !pilote;
  let mx = pilote ? 0 : ix, mz = pilote ? 0 : iz;
  // Il reçoit : il vient au ballon, stick tenu ou non ; un contrôle raté ou un ballon dévié, il va le chercher aussi. Le stick oriente
  // sa première touche. Pour laisser filer ou partir dans l'espace : un geste net, Course avec une nouvelle direction.
  if (m.receiver === p.id && m.pass.active) seat.recoit = m.time;
  const receiving = m.receiver === p.id && m.owner < 0 && m.holder < 0 && m.time - seat.recoit < 1.5, presseCourse = input.sprint && !prev.sprint;
  prev.sprint = !!input.sprint;
  if (m.pass.active && m.pass.team === seat.team && m.pass.t < 2 * DT) { seat.tenuX = dirige ? ix : 0; seat.tenuZ = dirige ? iz : 0; seat.ecarte = false; }
  let court = false;
  if (!receiving) seat.ecarte = false;
  else {
    const b = m.ball, d = len(b.x - p.x, b.z - p.z);
    if (dirige && presseCourse && part(seat, ix, iz, b.x - p.x, b.z - p.z)) seat.ecarte = true;
    m.timeToBall(p);
    let ax = m.ipX - p.x, az = m.ipZ - p.z;
    if ((m.pass.active && m.pass.t < 0.1) || len(ax, az) < 0.35) { ax = b.x - p.x; az = b.z - p.z; }
    const al = len(ax, az) || 1;
    if (seat.ecarte && dirige) ;      // il l'a laissé filer ; stick lâché, il revient au ballon
    else if (!dirige) { if (al > 0.3) { mx = ax / al; mz = az / al; } }
    else if (d > PRENDRE) { mx = ax / al; mz = az / al; }
    court = !(seat.ecarte && dirige) && al > 2.5 && !p.essouffle;
  }
  if (receiving) ;
  else if (m.owner === p.id) {
    [mx, mz] = pilote ? rejoindre(m, p, ...proteger(m, seat, p)) : seProteger(m, seat, p, input, moving) && moving ? rejoindre(m, p, ...proteger(m, seat, p, ix, iz)) : rejoindre(m, p, ix, iz);
  } else if (pilote && !attacking) [mx, mz] = contenir(m, p);
  if (m.owner !== p.id) { seat.repos = 0; seat.cap = -1; }
  // Ballon à personne, stick au repos : s'il est le mieux placé de l'équipe (ai.js), il court le disputer.
  if (!receiving && !dirige && m.owner < 0 && m.holder < 0 && m.ai[p.team].dispute === p.id) {
    const b = m.ball;
    m.timeToBall(p);
    let ax = m.ipX - p.x, az = m.ipZ - p.z;
    if (len(ax, az) < 0.3) { ax = b.x - p.x; az = b.z - p.z; }
    const al = len(ax, az) || 1;
    mx = ax / al; mz = az / al; court = al > 2.5 && !p.essouffle;
  }
  const marque = !attacking && !pilote && seat.marque >= 0 && !receiving ? suivreMarque(m, seat, p, input, dirige ? ix : 0, dirige ? iz : 0) : null;
  if (marque) { mx = marque.x; mz = marque.z; }
  if (m.holder === p.id && m.phase === 'play') {
    // Le gardien avec le ballon reste dans sa surface.
    p.mx = mx; p.mz = mz;
    resterDansLaSurface(m, p);
    mx = p.mx; mz = p.mz;
  }
  p.mx = mx; p.mz = mz;
  p.sprint = marque ? marque.sprint : pilote ? !attacking && len(mx, mz) > 0.95 : court || (input.sprint && !input.proteger && (moving || receiving));
  if (m.owner === p.id) tenirLeRythme(m, p);

  // --- Actions ---
  // Geste, quand on n'a pas le ballon : la touche du gardien. Aussi quand il traîne devant notre but après un contre.
  const aNous = m.owner < 0 && m.holder < 0 && inOwnBox(m, seat.team, m.ball.x, m.ball.z, 4);
  if (seat.gardien === 'manuel' && (!attacking || aNous) && !seat.charge && pressSkill && prendreLesGants(m, seat)) return;
  if ((!attacking || aNous) && !seat.charge && seat.gardien === 'aide') commanderGardien(m, seat, input, pressSkill);
  else if (!input.skill || pressSkill) seat.geste = -1;      // un geste d'attaque n'est pas un ordre au gardien
  if (attacking) {
    let press = pressPass ? 'pass' : pressShoot ? 'shoot' : pressLob ? 'lob' : '';
    // Passe pendant l'appui sur Tir ou sur Centre : il ne frappe pas, il feinte. Dans l'autre sens, il a changé d'avis : il tire.
    // Le premier relâché aussitôt, c'est un doigt en retard : le second compte seul. Pas encore le ballon, ou la passe en profondeur de la manette : la passe part.
    if (press) {
      const deux = press === 'pass' && (seat.charge === 'shoot' || seat.charge === 'lob') && seat.chargeT > POUCE && m.owner === p.id && m.holder !== p.id && !input.profondeur;
      seat.feinte = deux ? seat.charge : ''; seat.feinteT = 0; seat.arme = seat.chargeT;
    } else if (seat.feinte) {
      seat.feinteT += DT;
      const tenue = !!input[seat.feinte];
      if (seat.charge && (seat.feinteT > ENSEMBLE || (tenue && !input[seat.charge]))) {
        // Pas encore le ballon, ou un geste en cours : pas de feinte, le dernier ordre reste.
        if (feinter(m, p, seat.feinte)) { seat.charge = ''; seat.buffer.type = ''; seat.cible = -1; }
        seat.feinte = '';
      } else if (!seat.charge || !tenue) seat.feinte = '';
    }
    // Second appui sur Tir, le tir à peine parti : il part au ras du sol.
    if (press === 'shoot' && !seat.charge && raser(m, p)) { press = ''; seat.jauge.rasant = true; }
    if (press) { seat.charge = press; seat.chargeT = 0; seat.cote = 0; seat.chargeSprint = false; seat.chargeSkill = false; seat.chargeCall = false; }
    if (seat.charge) {
      // Touches de modification : tenues à n'importe quel moment de l'appui.
      // Au clavier Sprint, Geste et Appel ; à la manette, chaque bouton dit lui-même ce qu'il veut (dispositions.js).
      if (clavier.sprint || input.profondeur || (input.appuye && m.holder === p.id)) seat.chargeSprint = true;
      if (seat.charge === 'lob' ? input.profondeur : clavier.skill || input.appuye) seat.chargeSkill = true;
      if (clavier.call || input.special) seat.chargeCall = true;
    }
    if (pressSkill && !seat.charge) { if (m.holder === p.id) poserAuSol(m, p); else if (clavier.skill) doSkill(m, p, ix, iz); }
    if ((input.gx || input.gz) && !seat.charge) doSkill(m, p, input.gx, input.gz);
  } else {
    seat.feinte = '';
    // Touche déjà tenue quand l'adversaire prend le ballon : elle marque aussi.
    if (tient && seat.marque < 0) commencerMarque(m, seat, passe, pressMarque);
    else if (pressMarque) { seat.choix = true; seat.choixT = 0; }
    if (input.changer) manualSwitch(m, seat);
    if (input.cx || input.cz) choisirJoueur(m, seat, input.cx, input.cz);
    const appui = pressShoot && clavier.shoot;
    if (appui || input.tacle || input.glisse) {
      const q = m.players[seat.pid];
      if (m.ball.y > 1.2 && len(m.ball.x - q.x, m.ball.z - q.z) < 3) {
        setBuffer(seat, 'shoot', 0.6, input.sprint);
      } else doTackle(m, q, !!input.glisse || (appui && !!clavier.sprint && seat.marque < 0));      // en marquant vite, il reste debout
    }
    if (clavier.lob || input.presser) m.ai[seat.team].pressRequest = 0.3;
    if (input.presser > 1) m.ai[seat.team].equipe = 0.3;
  }
  if (input.appel) appeler(m, seat, input.appel, ix, iz, attacking);

  if (seat.charge) {
    seat.chargeT += DT;
    const done = (seat.charge === 'pass' && relPass) || (seat.charge === 'shoot' && relShoot) || (seat.charge === 'lob' && relLob);
    const full = seat.chargeT > chargeDuration(seat.charge) + 0.5;
    if (done || full) {
      const type = seat.charge;
      const pw = chargePower(seat);
      seat.charge = '';
      retenirForce(seat, type, pw);
      execute(m, seat, m.players[seat.pid], type, pw, input, seat.chargeSprint, seat.chargeSkill, seat.chargeCall);
    } else if (!attacking && m.owner >= 0) {
      seat.charge = '';
    } else viser(m, seat, p, input);
  }

  // Ordre mis en mémoire : exécuté dès que le ballon arrive (une touche).
  const buf = seat.buffer;
  if (buf.type) {
    buf.t -= DT;
    const q = m.players[seat.pid];
    if (buf.t <= 0) buf.type = '';
    // Ballon amorti de la poitrine : on enchaîne pendant qu'il retombe, un tir part en demi-volée.
    else if (m.ball.y < (m.owner === q.id ? (buf.type === 'shoot' ? 1.2 : 0.8) : 0.45) && (canKick(m, q) || arriving(m, q, KICK.pass.contact))) {
      const type = buf.type;
      buf.type = '';
      execute(m, seat, q, type, buf.power, input, buf.through, buf.driven, buf.call, true);
    }
  }

  // Ce que le joueur prépare, pour qu'il s'arme dès l'appui.
  const cur = m.players[seat.pid];
  const armed = seat.feinte || seat.charge || seat.buffer.type;
  if (armed && !cur.plan && cur.action === ACT.NONE) {
    cur.prep = armed === 'pass' ? 1 : armed === 'shoot' ? 2 : 3;
    // Tir en préparation : le côté où il va s'ouvrir (la réalisation s'en sert, pas le jeu).
    if (cur.prep === 2) { const vx = m.dir(cur.team) * HALF_L - cur.x, vz = -cur.z, l = len(vx, vz) || 1; cur.actionX = vx / l; cur.actionZ = vz / l; }
    cur.prepT = seat.feinte ? seat.arme + seat.feinteT : seat.charge ? seat.chargeT : 0.15;
  }
}

// Le ballon arrive : il sera dans les pieds d'ici `t` secondes, l'élan peut commencer.
function arriving(m, p, t) {
  if (p.plan || p.kickCd > 0 || m.holder >= 0 || m.locked(p)) return false;
  const b = m.ball;
  const dx = b.x - p.x, dz = b.z - p.z, d = len(dx, dz);
  if (d > 2.4) return false;
  const vx = b.vx - p.vx, vz = b.vz - p.vz;
  if (dx * vx + dz * vz >= 0) return false;
  return len(dx + vx * t, dz + vz * t) < 0.95;
}

function setBuffer(seat, type, power, through, driven = false, call = false) {
  const b = seat.buffer;
  b.type = type; b.power = power; b.t = 0.75;
  b.through = through; b.driven = driven; b.call = call;
}

// Où part la touche tir : `but` vrai si c'est un tir, `z` le point visé sur la ligne de but.
// La visée est continue : sans direction, le petit filet opposé ; plus on tient haut ou bas, plus
// elle glisse vers ce poteau. Loin du but ou dos au but, c'est une longue frappe dans la direction tenue.
export function viserBut(m, p, input, cote = 0) {
  const d0 = m.dir(p.team), b = m.ball, l = len(input.x, input.z), dist = len(d0 * HALF_L - b.x, b.z);
  const base = (cote || -Math.sign(b.z || 1)) * 2.3, tenu = l > 0.2;
  const k = tenu ? clamp(input.z / l / 0.7, -1, 1) : 0;
  const z = k < 0 ? base + (base + 3.3) * k : base + (3.3 - base) * k;
  return { but: dist <= ZONE_TIR && !(tenu && (input.x / l) * d0 < -0.4), z, dist };
}

// Direction d'un ordre : celle du stick, sinon celle du corps ; s'il a tourné le dos pour protéger son ballon, là où il regardait avant.
function direction(seat, p, input) {
  const l = len(input.x, input.z);
  return l > 0.12 ? [input.x / l, input.z / l] : seat.cap === p.id ? [seat.capX, seat.capZ] : [Math.cos(p.facing), Math.sin(p.facing)];
}

// Le porteur se protège : L2 tenu, ou tout seul quand il s'arrête devant un adversaire. Jamais tout seul pendant qu'on prépare
// une passe ou un tir, ni face au but à distance de tir : il doit rester tourné vers son jeu.
const ABRI = 2.5;           // il ne tient pas un défenseur dans son dos plus longtemps (s)
const SOUFFLE = 0.4;        // ce qu'il en regagne par seconde, personne ne le serrant ; épuisé, il attend d'être redescendu à REPRISE
const REPRISE = 1.5;
function seProteger(m, seat, p, input, moving) {
  seat.repos = moving ? 0 : seat.repos + DT;
  const d0 = m.dir(p.team), presse = serre(m, p);
  let oui = !!input.proteger;
  if (!oui && seat.repos > 0.2 && presse && !seat.charge && !seat.buffer.type && !p.plan) oui = Math.cos(p.facing) * d0 < 0 || len(d0 * HALF_L - p.x, p.z) > ZONE_TIR || seat.cap === p.id;
  const fatigue = Math.max(0, p.abri - Math.max(0, m.time - p.abriT - 1.5 * DT) * SOUFFLE);
  if (fatigue <= REPRISE) p.abriFin = false;
  // Il ne souffle que loin des adversaires : s'arrêter et repartir sans cesse ne suffit pas.
  if (presse) { p.abri = fatigue; p.abriT = m.time; }
  if (oui && !p.abriFin) {
    if (presse) { p.abri += DT; p.abriFin = p.abri >= ABRI; }
    if (moving) { const l = len(input.x, input.z); seat.capX = input.x / l; seat.capZ = input.z / l; } else if (seat.cap !== p.id) { seat.capX = Math.cos(p.facing); seat.capZ = Math.sin(p.facing); }
    seat.cap = p.id;
    if (!moving) tournerLeDos(m, p);
    return true;
  }
  if (moving) seat.cap = -1;
  return false;
}

// Les directions dirigent un partenaire : elles ne visent pas la passe, elle est pour lui.
const pourLui = (seat) => seat.appel.promis || (seat.appel.pilote && !seat.appel.stick);

function receveur(m, seat, p, input, dx, dz, power, through) {
  if (seat.passes === 'manuelle') return -1;
  const t = receveurPilote(m, seat, pourLui(seat) || len(input.x, input.z) <= 0.12, dx, dz);
  return t >= 0 && (seat.passes === 'assistee' || pourLui(seat)) ? t : viseeAidee(m, seat, p, t >= 0 ? t : choosePassTarget(m, p, dx, dz, power, through), dx, dz);
}

// Aide aux passes. Assistée : le jeu choisit le partenaire, la direction et la force. Moyenne : il faut viser à moins de 25° du partenaire,
// et le ballon part entre ce que le joueur a visé et ce que le jeu aurait fait. Manuelle : direction et force du joueur, rien d'autre.
export const AIDE = { assistee: 1, moyenne: 0.55, manuelle: 0 };
const CONE = Math.cos(25 * Math.PI / 180);
export function viseeAidee(m, seat, p, t, dx, dz) {
  if (t < 0 || seat.passes === 'assistee') return t;
  const q = m.players[t], x = q.x - p.x, z = q.z - p.z;
  return seat.passes === 'moyenne' && (x * dx + z * dz) / (len(x, z) || 1) > CONE ? t : -1;
}

// Passe dans l'espace sans aide : le partenaire qui y sera le premier va la chercher, et le joueur le dirige.
function quiYVa(m, p) {
  m.predict();
  let best = -1, bs = 4;
  for (let i = p.team * 11 + 1; i < p.team * 11 + 11; i++) {
    const q = m.players[i];
    if (q === p || q.sentOff || q.action === ACT.FALL) continue;
    const t = m.timeToBall(q);
    if (t < bs) { bs = t; best = i; }
  }
  if (best >= 0) { m.receiver = best; m.receiverT = bs + 1.2; m.pass.active = true; }
  return best;
}

// Pendant l'appui : ce que donnerait l'ordre s'il partait maintenant (repères au sol et dans le but).
function viser(m, seat, p, input) {
  seat.cible = -1;
  if (seat.charge === 'shoot') { if (m.holder !== p.id) { if (!seat.cote) seat.cote = -Math.sign(m.ball.z || 1); seat.vise = viserBut(m, p, input, seat.cote); } return; }
  const [dx, dz] = direction(seat, p, input);
  if (seat.charge === 'lob' && inCrossZone(m, p) && seat.passes !== 'manuelle') return;
  if (m.holder === p.id && seat.passes !== 'assistee') { seat.cible = choosePassTarget(m, p, dx, dz, chargePower(seat), seat.charge !== 'pass' && seat.chargeSprint); return; }
  seat.cible = seat.charge === 'pass' ? receveur(m, seat, p, input, dx, dz, chargePower(seat), seat.chargeSprint) : viseeAidee(m, seat, p, choosePassTarget(m, p, dx, dz, chargePower(seat), seat.chargeSprint), dx, dz);
  if (seat.cible < 0 && seat.passes !== 'assistee' && m.holder !== p.id) seat.vise = { but: false };      // une flèche montre où partira le ballon
}

// Ordre donné : le geste commence tout de suite, le ballon part au contact.
// `through` : en profondeur ; `driven` : passe appuyée, frappe enroulée, ballon lobé dans la course ; `call` : une-deux, piqué.
function execute(m, seat, p, type, power, input, through, driven = false, call = false, early = false) {
  if (!early && !canKick(m, p)) {
    const near = len(m.ball.x - p.x, m.ball.z - p.z) < 9 || m.receiver === p.id;
    if (near) setBuffer(seat, type, power, through, driven, call); else seat.jauge.type = '';
    return;
  }
  let [dx, dz] = direction(seat, p, input);
  const d0 = m.dir(p.team), sprinting = input.sprint;
  // La jambe recule pendant l'appui : au relâchement, il ne reste que la fin de l'élan à jouer.
  // La durée totale du geste ne change pas.
  const held = early ? 0 : seat.chargeT;
  const wound = (t, min) => {
    const contact = Math.max(min, t.contact - held * 0.85);
    return { contact, follow: t.follow + t.contact - contact };
  };

  if (type === 'shoot') {
    if (m.holder === p.id) {
      startKick(m, p, ACT.LOB, wound(KICK.lob, 0.05), dx, dz, () => { frapper(seat, p); doLob(m, p, -1, dx, dz, power); afterKick(m, seat); });
      return;
    }
    const vise = viserBut(m, p, input, seat.cote), goalDist = vise.dist, aim = vise.z;
    if (m.ball.y > 1.2) {
      startKick(m, p, ACT.HEADER, KICK.header, dx, dz, () => { frapper(seat, p); doHeader(m, p, goalDist < 24 ? 'shot' : 'clear', aim); }, { guide: false, maxY: 3 });
      return;
    }
    if (vise.but && m.ball.y > 0.55 && goalDist < 24) {
      const x = d0 * HALF_L - p.x, z = aim - p.z, l = len(x, z) || 1;
      startKick(m, p, ACT.VOLLEY, KICK.volley, x / l, z / l, () => { frapper(seat, p); doShot(m, p, aim, power, false, 'volley'); }, { guide: false, maxY: 2 });
      return;
    }
    if (!vise.but) {
      // Sans direction tenue, elle part vers l'avant : on ne dégage pas dans son propre but.
      if (len(input.x, input.z) <= 0.12 && dx * d0 < 0.3) { dz = Math.sign(dz || p.z || 1) * Math.min(Math.abs(dz), 0.5); dx = d0 * Math.sqrt(1 - dz * dz); }
      const timing = { contact: KICK.shot.contact + power * 0.07, follow: KICK.shot.follow };
      startKick(m, p, ACT.SHOOT, wound(timing, 0.05), dx, dz, () => { frapper(seat, p); doLong(m, p, dx, dz, power); });
      return;
    }
    // Frappe enroulée : touche geste maintenue, ou puissance moyenne depuis un angle.
    const angled = Math.abs(m.ball.z) > 7 && goalDist < 28;
    const finesse = !call && (driven || (angled && power >= 0.3 && power <= 0.68 && !sprinting));
    const kind = call ? 'chip' : 'foot';
    // Plus la frappe est appuyée, plus l'élan est ample.
    const timing = call ? KICK.chip : { contact: KICK.shot.contact + power * 0.07, follow: KICK.shot.follow };
    const gx = d0 * HALF_L - p.x, gz = aim - p.z, g = len(gx, gz) || 1;
    // `tir.rasant` : second appui sur Tir avant le contact ; juste après, voir raser() (actions.js).
    const tir = { rasant: false };
    if (startKick(m, p, ACT.SHOOT, wound(timing, 0.05), gx / g, gz / g, () => { frapper(seat, p); if (doShot(m, p, aim, power, finesse, kind, tir.rasant)) m.shot.rasable = !call && !tir.rasant; }) && !call) p.plan.tir = tir;
    return;
  }
  const aide = AIDE[seat.passes];
  if (type === 'pass') {
    if (m.holder === p.id) {
      // À la main vers le partenaire visé ; en sprint, bras cassé, plus vite et plus loin.
      const t = seat.cible = choosePassTarget(m, p, dx, dz, power, false);
      relancerMain(m, p, t, dx, dz, power, through, () => { frapper(seat, p); m.emit('distribute', p.team, p.id, t); afterKick(m, seat); });
      return;
    }
    const t = seat.cible = receveur(m, seat, p, input, dx, dz, power, through);
    const q = t >= 0 ? m.players[t] : null;
    const ax = q ? q.x - p.x : dx, az = q ? q.z - p.z : dz, al = len(ax, az) || 1, aidee = q && pourLui(seat) ? 1 : aide;
    startKick(m, p, ACT.PASS, wound(driven ? KICK.driven : KICK.pass, 0.05), ax / al, az / al, () => {
      frapper(seat, p);
      if (!doPass(m, p, t, dx, dz, power, through, driven, aidee)) return;
      if (call) oneTwo(m, p);
      switchToReceiver(m, seat, t < 0 && aide < 1 ? quiYVa(m, p) : t);
    });
    return;
  }
  // Centre ou ballon lobé.
  const main = m.holder === p.id, brut = aide === 0 && !main;      // le gardien relance toujours avec l'aide
  const t = seat.cible = brut || inCrossZone(m, p) ? -1 : main ? choosePassTarget(m, p, dx, dz, power, through) : viseeAidee(m, seat, p, choosePassTarget(m, p, dx, dz, power, through), dx, dz);
  startKick(m, p, ACT.LOB, wound(KICK.lob, 0.05), dx, dz, () => {
    frapper(seat, p);
    if (!doLob(m, p, t, dx, dz, power, false, driven, main ? 1 : aide)) return;
    if (call) oneTwo(m, p);
    switchToReceiver(m, seat, m.receiver < 0 && aide < 1 && !main ? quiYVa(m, p) : m.receiver);
  });
}

// Une-deux : après sa passe, le passeur file vers l'avant et peut être relancé dans la course.
function oneTwo(m, p) {
  const d0 = m.dir(p.team);
  p.ai.runT = 2.6;
  p.ai.runX = d0 * clamp(p.x * d0 + 18, -20, HALF_L - 8);
  p.ai.runZ = clamp(p.z * 0.8, -25, 25);
}

function switchToReceiver(m, seat, pid) {
  if (pid < 0) return;
  if (pid === otherSeatPid(m, seat)) return;
  assignSeat(m, seat, pid);
  seat.switchCd = 0.8;
}

function afterKick(m, seat) {
  if (m.receiver >= 0) switchToReceiver(m, seat, m.receiver);
}
