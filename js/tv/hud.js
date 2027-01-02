// Habillage télévisé : score, chronomètre, bandeaux, compositions, statistiques,
// homme du match, mini-carte, noms et jauges des joueurs contrôlés.
import { STRIDE, BALL_AT } from '../render/snapshot.js';
import { ROLE_LABELS, FORMATION } from '../sim/teams.js';
import { HALF_L, HALF_W, GOAL_HALF_W, GOAL_H } from '../sim/constants.js';
import { drawFlag } from '../render/textures.js';
import { chargePower } from '../sim/control.js';
import { inCrossZone } from '../sim/actions.js';
import { Jauge, motTir } from './jauge.js';
import { GOAL_FLAGS } from '../sim/rules.js';
import { TENIR, joueursDuMatch, personne } from '../sim/banc.js';
import { barres } from '../sim/forme.js';
import { KEY_LABELS, TOUCH_LABELS } from '../input/input.js';
import { rappel, situation } from '../ui/touches.js';
import { NOMS, consigne, resultat } from '../ui/entrainement.js';

const flagTag = (drapeau, cls = 'flag') => {
  const c = document.createElement('canvas');
  c.width = 36; c.height = 24;
  drawFlag(c.getContext('2d'), drapeau, 0, 0, 36, 24);
  return `<img class="${cls}" alt="" src="${c.toDataURL()}">`;
};

const fmtClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const playerName = (p) => [p.first, p.last].filter(Boolean).join(' ');

const BASE_MIN = [0, 45, 90, 105, 120];
const PERIOD_LABELS = ['', '1re MT', '2e MT', 'PROL. 1', 'PROL. 2', 'TIRS AU BUT'];
const DEBUT = 22;               // aide « au début » : chaque situation est rappelée ce temps-là par match (s)

const NOM = 60;      // demi-largeur d'un nom au-dessus d'un joueur (px)
const FLECHES = { 1: ['↗', 'haut', 'en forme'], 0: ['→', 'egal', 'normal'], [-1]: ['↘', 'bas', 'pas dans son jour'] };
/** La forme du jour : une flèche, sa couleur, et le mot pour qui lit l'écran à voix haute. */
export const fleche = (f) => `<i class="forme ${FLECHES[f][1]}" title="${FLECHES[f][2]}">${FLECHES[f][0]}</i>`;
/** L'énergie : trois, deux ou une barre, et sa couleur. */
export const pile = (n) => `<i class="pile n${n}" title="énergie : ${n} sur 3"><u></u><u></u><u></u></i>`;
const ENJEU = new Set(['play', 'halftime', 'goal', 'over']);      // pas de pile orange au-dessus des joueurs à ces moments-là

export class Hud {
  constructor(root, equipes) {
    root.innerHTML = `
      <div id="score" class="box">
        <span class="team"><img class="flag" alt=""><b></b><i class="reds" data-r="0"></i></span>
        <span class="goals"><b data-s="0">0</b><em>-</em><b data-s="1">0</b></span>
        <span class="team"><i class="reds" data-r="1"></i><b></b><img class="flag" alt=""></span>
        <span class="clock">00:00</span><span class="added"></span><span class="period">1re MT</span>
      </div>
      <div id="shootout" class="box" hidden></div>
      <div id="atelier" class="box" hidden><b class="nom"></b><div class="consigne"></div><p class="note"></p><small></small></div>
      <div id="banner" hidden></div>
      <div id="replayTag" hidden><b>RALENTI</b><span>Une touche d'action pour passer</span></div>
      <div id="subtitles" hidden></div>
      <div id="hint" hidden></div>
      <div id="aide"><div class="a1" hidden></div><div class="a2" hidden></div></div>
      <div id="offres"><div class="o1" hidden></div><div class="o2" hidden></div></div>
      <div id="labels"></div>
      <canvas id="minimap" width="220" height="144"></canvas>
      <div id="overlay" hidden></div>`;
    const $ = (s) => root.querySelector(s);
    this.root = root;
    this.el = {
      score: $('#score'), s0: $('[data-s="0"]'), s1: $('[data-s="1"]'), clock: $('.clock'), added: $('.added'), period: $('.period'),
      r0: $('[data-r="0"]'), r1: $('[data-r="1"]'), banner: $('#banner'), replay: $('#replayTag'), subtitles: $('#subtitles'),
      hint: $('#hint'), labels: $('#labels'), minimap: $('#minimap'), overlay: $('#overlay'), shootout: $('#shootout'), atelier: $('#atelier'),
    };
    this.aides = ['.a1', '.a2'].map((c) => ({ el: root.querySelector(`#aide ${c}`), quand: '', veut: '', depuis: 0, html: '', vu: {}, gene: false }));
    this.libelles = (src) => KEY_LABELS[src === 'kb2' ? 1 : 0];      // remplacé par le jeu : manettes comprises
    this.mode = 'toujours';
    this.map = this.el.minimap.getContext('2d');
    this.seatEls = [];
    for (let i = 0; i < 2; i++) {
      const d = document.createElement('div');
      d.className = `tag p${i + 1}`;
      d.innerHTML = `<span class="name"></span><span class="souffle"><span class="stamina"><i></i></span>${pile(3)}</span>`;
      d.hidden = true;
      this.el.labels.appendChild(d);
      this.seatEls.push({ d, name: d.querySelector('.name'), stamina: d.querySelector('.stamina i'), pile: d.querySelector('.pile'), barres: 3, jauge: new Jauge(d, i), qui: -1 });
    }
    this.carrier = document.createElement('div');
    this.carrier.className = 'tag carrier';
    this.el.labels.appendChild(this.carrier);
    this.piles = [];
    this.offres = ['.o1', '.o2'].map((c) => ({ el: root.querySelector(`#offres ${c}`), html: '', jauge: null }));
    this.cache = {};
    this.bannerT = 0;
    this.queue = [];
    this.screen = { x: 0, y: 0 };
    this.touches = () => KEY_LABELS[0].call;                        // idem : ce qu'il faut tenir pour accepter un changement
    this.equiper(equipes);
  }

  equiper(equipes) {
    this.equipes = equipes;
    this.flags = equipes.map((e) => flagTag(e.drapeau));
    this.root.querySelectorAll('#score .team').forEach((el, i) => {
      el.querySelector('.flag').outerHTML = this.flags[i];
      el.querySelector('b').textContent = equipes[i].court;
      // Les barres des statistiques prennent les couleurs des deux camps (css/style.css).
      document.documentElement.style.setProperty(`--camp${i}`, equipes[i].couleur);
    });
  }

  set(key, el, value) {
    if (this.cache[key] !== value) { this.cache[key] = value; el.textContent = value; }
  }

  reset() {
    this.cache = {}; this.entrees = null;
    this.bannerT = 0;
    this.queue.length = 0;
    this.el.banner.hidden = true;
    this.el.overlay.hidden = true;
    this.el.overlay.innerHTML = '';
    this.root.classList.remove('sheet');
    this.el.subtitles.hidden = true;
    this.el.shootout.hidden = true;
    this.el.atelier.hidden = true;
    this.root.classList.remove('entraine');
    this.el.replay.hidden = true;
    this.el.hint.hidden = true;
    for (const a of this.aides) { Object.assign(a, { quand: '', veut: '', depuis: 0, html: '', vu: {}, gene: false }); a.el.hidden = true; }
    for (const s of this.seatEls) { s.d.hidden = true; s.qui = -1; }
    for (const d of this.piles) d.hidden = true;
    for (const o of this.offres) { o.html = ''; o.el.hidden = true; }
    this.carrier.textContent = '';
    this.el.r0.textContent = ''; this.el.r1.textContent = '';
  }

  show(visible) { this.root.hidden = !visible; }

  banner(html, seconds = 3, cls = '', priority = 1) {
    if (this.bannerT > 0.4 && priority < this.bannerPriority) {
      if (this.queue.length < 3) this.queue.push([html, seconds, cls, priority]);
      return;
    }
    this.bannerPriority = priority;
    this.bannerT = seconds;
    this.el.banner.className = cls;
    this.el.banner.innerHTML = html;
    this.el.banner.hidden = false;
  }

  subtitle(who, text) {
    if (!text) { this.el.subtitles.hidden = true; return; }
    this.el.subtitles.hidden = false;
    this.el.subtitles.innerHTML = `<b>${who}</b> ${text}`;
  }

  matchMinute(m, e) {
    const end = BASE_MIN[e.period] || 90;
    return e.minute > end ? `${end}+${e.minute - end}'` : `${e.minute}'`;
  }

  onEvent(m, e) {
    const p = e.qui >= 0 ? personne(m, e.qui) : null;
    const team = e.team >= 0 ? this.equipes[e.team] : null;
    const card = (color, title) => this.banner(
      `<span class="card ${color}"></span><div><b>${title}</b><span>${this.flags[p.team]} ${playerName(p)} · n° ${p.number}</span></div>`, 3.5, 'lower', 5);
    switch (e.type) {
      case 'goal': {
        const own = e.value & GOAL_FLAGS.OWN;
        const other = e.other >= 0 ? `<small>Passe décisive : ${playerName(personne(m, e.qui2))}</small>` : '';
        this.banner(`<div class="goalword">BUT !</div><div class="scorer">${this.flags[e.team]}<b>${playerName(p)}</b><span>n° ${p.number} · ${this.matchMinute(m, e)}${own ? ' · contre son camp' : ''}</span>${other}</div>`, 4.5, 'goal', 9);
        break;
      }
      case 'disallowed':
        this.banner(`<div><b>BUT REFUSÉ</b><span>${e.value === 0 ? 'Hors-jeu' : 'Remise en jeu directe'}</span></div>`, 3.5, 'lower', 8);
        break;
      case 'offre': break;
      // Un seul bandeau pour tous les changements du même arrêt : celui qui sort, celui qui entre.
      case 'change': {
        const L = this.entrees = this.entrees?.step === e.step ? this.entrees : { step: e.step, html: '' };
        L.html += `<span>${this.flags[e.team]} <em class="sort">▼ ${personne(m, e.value).number} ${personne(m, e.value).short}</em> <em class="entre">▲ ${p.number} ${p.short}</em></span>`;
        this.banner(`<div><b>Changement${L.html.split('▼').length > 2 ? 's' : ''}</b>${L.html}</div>`, 3.6, `lower changement${L.html.split('▼').length > 3 ? ' nombreux' : ''}`, 5);
        break;
      }
      case 'yellow': card('yellow', 'Carton jaune'); break;
      case 'red': card('red', e.value ? 'Second jaune : expulsion' : 'Carton rouge'); break;
      case 'offside': this.banner(`<div><b>HORS-JEU</b><span>${playerName(p)}</span></div>`, 2.2, 'lower', 3); break;
      case 'penalty': this.banner(`<div><b>PENALTY</b><span>pour ${team.nom}</span></div>`, 2.6, 'lower', 6); break;
      case 'foul':
        if (!e.value && p) this.banner(`<div><b>Faute</b><span>${playerName(p)}</span></div>`, 1.6, 'lower small', 1);
        break;
      case 'advantage': this.banner('<div><b>Avantage</b></div>', 1.4, 'lower small', 2); break;
      case 'corner': this.banner(`<div><b>Corner</b><span>${team.nom}</span></div>`, 1.6, 'lower small', 1); break;
      case 'goalkick': this.banner('<div><b>Sortie de but</b></div>', 1.2, 'lower small', 1); break;
      case 'throwin': this.banner(`<div><b>Touche</b><span>${team.nom}</span></div>`, 1.0, 'lower small', 0); break;
      case 'added':
        this.banner(`<div><b>+${e.value}</b><span>${e.value > 1 ? 'minutes' : 'minute'} de temps additionnel</span></div>`, 2.5, 'lower small', 4);
        break;
      case 'etstart': this.banner('<div><b>Prolongation</b><span>Deux périodes de quinze minutes</span></div>', 5, 'lower', 7); break;
      case 'shootout': this.banner('<div><b>Tirs au but</b></div>', 3, 'lower', 7); break;
      case 'so_goal': this.banner(`<div class="goalword">BUT !</div><div class="scorer">${this.flags[e.team]}<b>${playerName(p)}</b></div>`, 2.2, 'goal', 6); break;
      case 'so_miss': this.banner(`<div><b>${e.value ? 'ARRÊTÉ !' : 'MANQUÉ !'}</b><span>${playerName(p)}</span></div>`, 2.2, 'lower', 6); break;
      default: break;
    }
  }

  // Rappel des touches lors d'un coup de pied arrêté joué par un humain.
  updateHint(m, devices, active = true, touch = false) {
    let text = '';
    if (active && m.phase === 'setpiece' && this.mode !== 'jamais') {
      for (let i = 0; i < m.seats.length; i++) {
        const seat = m.seats[i];
        const src = devices[i] || 'all';
        const L = touch ? TOUCH_LABELS : this.libelles(src);
        const type = m.sp.type;
        const who = m.seats.length > 1 ? `J${i + 1} · ` : '';
        if (seat.pid === m.sp.taker) {
          if (type === 'penalty') text += `<div>${who}Penalty : direction pour viser, maintenir <kbd>${L.shoot}</kbd> puis relâcher</div>`;
          // Au doigt, les boutons portent déjà le nom de l'action : on les cite sans le répéter.
          else if (touch && type === 'throwin') text += `<div>${who}Touche : <kbd>${L.pass}</kbd> (courte) · <kbd>${L.lob}</kbd> (longue)</div>`;
          else if (touch && type === 'corner') text += `<div>${who}Corner : <kbd>${L.pass}</kbd> (courte) · <kbd>${L.lob}</kbd> (maintenir = plus long)</div>`;
          else if (touch) text += `<div>${who}Visez avec le stick, puis <kbd>${L.pass}</kbd>, <kbd>${L.lob}</kbd> ou <kbd>${L.shoot}</kbd>${type === 'freekick' || type === 'goalkick' ? ` · <kbd>${L.sprint}</kbd> + stick : élan` : ''}</div>`;
          else if (type === 'throwin') text += `<div>${who}Touche : <kbd>${L.pass}</kbd> courte · <kbd>${L.lob}</kbd> longue</div>`;
          else if (type === 'corner') text += `<div>${who}Corner : <kbd>${L.pass}</kbd> courte · <kbd>${L.lob}</kbd> centre (maintenir = plus long)</div>`;
          else text += `<div>${who}Viser avec la direction · <kbd>${L.pass}</kbd> passe · <kbd>${L.lob}</kbd> long · <kbd>${L.shoot}</kbd> frapper${type === 'freekick' || type === 'goalkick' ? ` · ${L.places ? '<kbd>Stick droit</kbd>' : `<kbd>${L.sprint}</kbd> + direction`} élan` : ''}</div>`;
        } else if (type === 'penalty' && m.players[seat.pid].role === 'GK') {
          text += `<div>${who}Gardien : maintenez une direction au moment de la frappe pour plonger</div>`;
        }
      }
    }
    if (this.cache.hint !== text) {
      this.cache.hint = text;
      // Sur petit écran l'aide passe à la ligne : la ponctuation reste avec ce qui la précède.
      const laidOut = text.replace(/ ([:·])/g, '\u00a0$1').replace(/<kbd>[^<]*<\/kbd>(?:[,.;]| \([^)]*\))?/g, '<span class="whole">$&</span>');
      this.el.hint.innerHTML = laidOut;
      this.el.hint.hidden = !text;
    }
  }

  // Petite aide en bas de l'écran : les touches utiles du moment, une par joueur. Elle s'efface
  // devant le ballon, une jauge ou un joueur dirigé.
  updateAide(dt, m, devices, active, touch) {
    for (let i = 0; i < 2; i++) {
      const a = this.aides[i], seat = m.seats[i];
      const vue = active && !touch && seat && (this.mode !== 'jamais' || m.atelier) && !m.over;
      const veut = vue ? situation(m, seat) : '';
      if (veut !== a.veut) { a.veut = veut; a.depuis = 0; } else a.depuis += dt;
      // Un ballon disputé change de camp plusieurs fois par seconde : l'aide attend que ce soit clair.
      if (a.veut !== a.quand && (a.depuis > 0.35 || !a.quand || !vue)) a.quand = a.veut;
      let html = a.quand ? rappel(a.quand, this.libelles(devices[i] || 'all'), seat.gardien) : '';
      if (html && this.mode === 'debut' && !m.atelier) { if ((a.vu[a.quand] || 0) > DEBUT) html = ''; else a.vu[a.quand] = (a.vu[a.quand] || 0) + dt; }
      if (html !== a.html) {
        a.html = html;
        a.el.hidden = !html;
        if (html) a.el.innerHTML = (m.seats.length > 1 ? `<b>Joueur ${i + 1}</b>` : '') + html;
        a.boite = null; this.fixesT = -9;
      }
      if (!html) continue;
      if (!a.boite || (a.relue = (a.relue || 0) + dt) > 0.5) { a.boite = a.el.getBoundingClientRect(); a.relue = 0; }
      const libre = this.loinDe(m, a.boite, a.gene ? 46 : 22);
      if (libre === a.gene) { a.gene = !libre; a.el.classList.toggle('efface', a.gene); }
    }
  }

  // Atelier en cours : ce qu'il faut faire, avec les touches du joueur, et ce qui vient de se passer.
  updateAtelier(dt, m, devices, touch) {
    const A = m.atelier, el = this.el.atelier;
    this.root.classList.toggle('entraine', !!A);
    el.hidden = !A;
    if (!A) return;
    const L = touch ? TOUCH_LABELS : this.libelles(devices[0] || 'all'), n = A.note;
    const html = consigne(m, L).map((t) => `<p>${t}</p>`).join('');
    if (this.cache.consigne !== html) { this.cache.consigne = html; el.querySelector('.nom').textContent = NOMS[A.cle][0]; el.querySelector('.consigne').innerHTML = html; }
    if (this.cache.note !== n.n) { this.cache.note = n.n; this.noteT = n.n ? 3 : 0; const d = el.querySelector('.note'); d.textContent = resultat(m); d.className = `note ${n.ok ? 'ok' : 'ko'}`; }
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) el.querySelector('.note').className = 'note vieille';
    this.set('refaire', el.querySelector('small'), touch ? '' : `${L.refaire ? `Recommencer : ${L.refaire} · ` : ''}Autre atelier : pause`);
  }

  // Rien d'important sous ce cadre : ballon, joueurs dirigés et leur nom, jauges.
  loinDe(m, r, marge) {
    const S = this.screen, R = this.vue, f = this.image;
    if (!R || !f) return true;
    const dans = (x0, y0, x1, y1) => x1 > r.left - marge && x0 < r.right + marge && y1 > r.top - marge && y0 < r.bottom + marge;
    if (R.project(f[BALL_AT], f[BALL_AT + 1], f[BALL_AT + 2], S) && dans(S.x, S.y, S.x, S.y)) return false;
    for (let i = 0; i < m.seats.length; i++) {
      const k = m.seats[i].pid * STRIDE, j = this.seatEls[i].jauge;
      if (R.project(f[k], 0, f[k + 1], S)) { const x = S.x, y = S.y; R.project(f[k], 1.9, f[k + 1], S); if (dans(Math.min(x, S.x) - 12, S.y, Math.max(x, S.x) + 12, y) || dans(S.x - NOM, S.y - 30, S.x + NOM, S.y)) return false; }
      if (j.visible && dans(j.x - 78, j.y, j.x + 78, j.y + 46)) return false;
    }
    return true;
  }

  update(dt, m, renderer, frame, opts) {
    this.vue = renderer; this.image = frame;
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) {
        this.el.banner.hidden = true;
        const next = this.queue.shift();
        if (next) this.banner(...next);
      }
    }
    const so = m.period === 5;
    this.set('s0', this.el.s0, String(m.score[0]));
    this.set('s1', this.el.s1, String(m.score[1]));
    const limit = (BASE_MIN[Math.min(m.period, 4)] || 90) * 60;
    this.set('clock', this.el.clock, so ? 'T.A.B.' : fmtClock(Math.min(m.clock, limit)));
    let added = '';
    if (!so && m.added > 0 && m.clock > limit) added = `+${fmtClock(m.clock - limit)}`;
    else if (!so && m.added > 0) added = `+${m.added}`;
    this.set('added', this.el.added, added);
    this.set('period', this.el.period, PERIOD_LABELS[m.period]);
    this.set('r0', this.el.r0, '▮'.repeat(m.stats[0].reds));
    this.set('r1', this.el.r1, '▮'.repeat(m.stats[1].reds));

    if (so) {
      const row = (t) => {
        const r = m.so.results[t];
        const n = Math.max(5, r.length);
        let h = `<div class="so-row">${this.flags[t]}<b>${this.equipes[t].court}</b>`;
        for (let i = 0; i < n; i++) h += `<i class="${i < r.length ? (r[i] ? 'ok' : 'ko') : ''}"></i>`;
        return `${h}<strong>${m.so.score[t]}</strong></div>`;
      };
      const html = row(0) + row(1);
      if (this.cache.so !== html) { this.cache.so = html; this.el.shootout.innerHTML = html; }
    }
    this.el.shootout.hidden = !so;

    // Vue de penalty : caméra basse et rapprochée.
    const spotKick = m.period === 5 || (m.phase === 'setpiece' && m.sp.type === 'penalty');

    // Étiquettes des joueurs contrôlés.
    const tags = [];
    for (let i = 0; i < 2; i++) {
      const s = this.seatEls[i];
      const seat = m.seats[i];
      if (!seat || opts.replaying || opts.hideLabels || m.over) { s.d.hidden = true; continue; }
      const p = m.players[seat.pid];
      const k = seat.pid * STRIDE;
      if (!renderer.project(frame[k], spotKick ? 2.12 : 2.95, frame[k + 1], this.screen) || p.sentOff) { s.d.hidden = true; continue; }
      s.d.hidden = false;
      tags.push({ d: s.d, x: this.screen.x, y: this.screen.y });
      if (s.qui !== p.qui) {
        s.qui = p.qui;
        s.name.textContent = `${m.seats.length > 1 ? `J${i + 1} · ` : ''}${p.short} ${p.number}`;
      }
      s.stamina.style.width = `${Math.round(p.stamina * 100)}%`;
      s.stamina.className = p.stamina < 0.25 ? 'low' : '';
      const n = m.fatigue ? barres(p) : 0;
      if (s.barres !== n) { s.barres = n; s.pile.className = `pile n${n}`; }
      Object.assign(tags[tags.length - 1], { w: Math.max(s.name.textContent.length * 6.2 + 14, n ? 84 : 58), h: n ? 42 : 35, creux: 0 });
    }
    // Nom du porteur adverse ou partenaire non contrôlé.
    const o = m.owner >= 0 ? m.players[m.owner] : null;
    if (o && o.human < 0 && !opts.replaying && !opts.hideLabels && m.phase === 'play'
      && renderer.project(frame[o.id * STRIDE], 2.6, frame[o.id * STRIDE + 1], this.screen)) {
      this.set('carrier', this.carrier, o.short);
      this.carrier.hidden = false;
      tags.push({ d: this.carrier, x: this.screen.x, y: this.screen.y, w: o.short.length * 5.8, h: 20, creux: 0 });
    } else this.carrier.hidden = true;
    this.placerNoms(tags, dt);
    this.fatigues(m, renderer, frame, spotKick || opts.replaying || opts.hideLabels);
    this.proposer(m, opts.replaying);
    this.jauges(dt, m, renderer, frame, opts, tags);

    this.el.minimap.hidden = !!opts.replaying || !!opts.hideLabels || spotKick || (m.phase === 'change' && !m.over);
    this.root.classList.toggle('sanscarte', this.el.minimap.hidden);
    this.root.classList.toggle('butcrie', !this.el.banner.hidden && this.el.banner.classList.contains('goal'));
    this.root.classList.toggle('penalty', spotKick && !opts.replaying);
    if (!this.el.minimap.hidden) this.drawMap(m, frame);
  }

  // À l'arrêt du jeu, une petite pile orange au-dessus des trois joueurs les plus fatigués de son équipe ; les autres se voient sur la carte.
  fatigues(m, renderer, frame, cacher) {
    let n = 0;
    if (m.fatigue && !cacher && !ENJEU.has(m.phase)) {
      const las = (t) => m.players.filter((p) => p.team === t && !p.sentOff && p.human < 0 && barres(p) === 1).sort((a, b) => a.energie - b.energie).slice(0, 3);
      for (const p of [0, 1].flatMap((t) => (m.seats.some((s) => s.team === t) ? las(t) : []))) {
        if (!renderer.project(frame[p.id * STRIDE], 2.25, frame[p.id * STRIDE + 1], this.screen)) continue;
        const d = this.piles[n] ??= this.el.labels.appendChild(Object.assign(document.createElement('div'), { className: 'tag fatigue', innerHTML: pile(1) }));
        d.hidden = false; d.style.transform = `translate(${this.screen.x.toFixed(1)}px, ${this.screen.y.toFixed(1)}px) translate(-50%, -100%)`; n++;
      }
    }
    for (let i = n; i < this.piles.length; i++) this.piles[i].hidden = true;
  }

  // « Xavi est fatigué → Fàbregas » : une proposition, du côté de celui qui peut y répondre.
  proposer(m, cacher) {
    for (let i = 0; i < 2; i++) {
      const O = this.offres[i], seat = m.seats[i], o = seat && !cacher && m.phase !== 'change' ? m.banc.offre[seat.team] : null;
      let html = '';
      if (o) {
        const a = personne(m, o.sort), b = m.gens[seat.team][o.entre], L = this.touches(i, m.phase === 'setpiece' && m.sp.taker === seat.pid);
        html = `${m.seats.length > 1 ? `<b class="j">Joueur ${i + 1}</b>` : ''}<div>${pile(1)}<b>${a.short}</b> est fatigué</div><div><em>→</em><b>${b.short}</b> ${b.number} ${fleche(b.forme)}</div><div class="oui"><s></s>${L ? `Tenir <kbd>${L}</kbd> : Oui` : 'Oui : Pause, Changements'}</div>`;
      }
      if (html !== O.html) { O.html = html; O.el.hidden = !html; O.el.innerHTML = html; O.jauge = O.el.querySelector('s'); }
      if (o) O.jauge.style.transform = `scaleX(${Math.min(1, o.tenu[i] / TENIR).toFixed(3)})`;
    }
  }

  // Force du geste en cours, ou de celui qui vient de partir, à côté du joueur qui frappe.
  jauges(dt, m, renderer, frame, opts, tags) {
    this.temps = (this.temps || 0) + dt;
    let gene = null;
    for (let i = 0; i < 2; i++) {
      const s = this.seatEls[i], seat = m.seats[i], j = s.jauge;
      const type = seat ? seat.charge || seat.jauge.type : '';
      if (!type || seat.feinte || s.d.hidden) { j.cacher(); continue; }      // deux boutons à la fois : elle attend de savoir si c'est une feinte
      const enCours = !!seat.charge, pid = enCours ? seat.pid : seat.jauge.pid, p = m.players[pid], S = this.screen;
      const power = enCours ? chargePower(seat) : seat.jauge.power;
      if (!gene) gene = this.genes(m, renderer, frame, tags);
      const base = gene.length;
      for (const o of m.seats) if (o.cible >= 0) this.gene(gene, renderer, frame[o.cible * STRIDE], 1.95, 0, frame[o.cible * STRIDE + 1], 16, 1000);
      const k = pid * STRIDE;
      renderer.project(frame[k], 1.9, frame[k + 1], S); const J = this.joueur ??= { x: 0, haut: 0, bas: 0, sens: 0 };
      J.x = S.x; J.haut = S.y;
      renderer.project(frame[k], 0, frame[k + 1], S); J.bas = S.y;
      J.sens = Math.cos(frame[k + 2]) > 0.2 ? 1 : Math.cos(frame[k + 2]) < -0.2 ? -1 : 0;
      gene.push([J.x - 14, J.haut - 4, J.x + 14, J.bas, 60]);
      j.placer(J, gene, renderer.width, renderer.height);
      gene.length = base;
      gene.push([j.x - 78, j.y, j.x + 78, j.y + 46, 1000]);
      const cible = seat.cible >= 0 ? `→ ${m.players[seat.cible].short}` : '';
      let mot = 'PASSE', detail = cible;
      if (type === 'shoot') { mot = seat.vise && !seat.vise.but ? 'TIR long' : 'TIR'; detail = seat.jauge.rasant && !enCours ? 'rasant' : motTir(power); }
      else if (type === 'lob') mot = m.phase === 'setpiece' ? (m.sp.type === 'corner' ? 'CENTRE' : 'LOB') : inCrossZone(m, p) ? 'CENTRE' : 'LOB';
      // Appui si bref que l'écran ne l'a pas montré : pas le mot du geste d'avant.
      if (enCours || s.motDe !== type) { s.mot = mot; s.detail = detail; s.motDe = type; } else if (type === 'shoot') { s.detail = detail; }
      j.dessiner(type, s.mot || mot, enCours ? detail : s.detail, power, !enCours && seat.jauge.partie, this.temps);
      // Le nom peut avoir changé de joueur : la jauge reste, elle, près de celui qui frappe.
      const T = tags.find((t) => t.d === s.d);
      j.el.style.transform = `translate(${(j.x - 78 - T.x).toFixed(1)}px, ${(j.y - (T.y - (s.d.leve || 0))).toFixed(1)}px)`;
    }
  }

  // Ce qu'une jauge ne doit pas cacher : ballon, but attaqué, noms, boutons du téléphone.
  genes(m, renderer, frame, tags) {
    const L = [], S = this.screen, b = BALL_AT;
    if (renderer.project(frame[b], frame[b + 1], frame[b + 2], S)) L.push([S.x - 18, S.y - 18, S.x + 18, S.y + 18, 1000]);
    // Où sera le ballon dans un instant : la jauge ne se met pas sur son chemin.
    if (renderer.project(frame[b] + frame[b + 3] * 0.12, frame[b + 1], frame[b + 2] + frame[b + 5] * 0.12, S)) L.push([S.x - 16, S.y - 16, S.x + 16, S.y + 16, 300]);
    for (const c of [-1, 1]) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, vu = true;
      for (const z of [-GOAL_HALF_W, GOAL_HALF_W]) for (const y of [0, GOAL_H]) {
        vu = renderer.project(c * HALF_L, y, z, S) && vu;
        x0 = Math.min(x0, S.x); x1 = Math.max(x1, S.x); y0 = Math.min(y0, S.y); y1 = Math.max(y1, S.y);
      }
      if (vu && x1 > 0 && x0 < renderer.width && y1 > 0 && y0 < renderer.height) L.push([x0 - 4, y0 - 4, x1 + 4, y1 + 4, 1000]);
    }
    // Les autres joueurs aussi, autant que possible.
    for (let i = 0; i < 22; i++) if (!m.players[i].sentOff) this.gene(L, renderer, frame[i * STRIDE], 1.9, 0, frame[i * STRIDE + 1], 10, 14);
    for (const t of tags) L.push([t.x - t.w / 2, t.fin - t.h, t.x + t.w / 2, t.fin, 200]);
    // Carte, bandeaux, sous-titres, boutons du téléphone : relus quatre fois par seconde.
    if (this.temps - (this.fixesT ?? -9) > 0.25) {
      this.fixesT = this.temps; this.fixes = [];
      const E = this.el, note = (d, poids) => { if (!d || d.hidden) return; const r = d.getBoundingClientRect(); if (r.width > 0) this.fixes.push([r.left, r.top, r.right, r.bottom, poids]); };
      for (const d of [E.minimap, E.banner, E.subtitles, E.hint, E.score, E.shootout, E.atelier, this.aides[0].el, this.aides[1].el]) note(d, 500);
      if (document.body.classList.contains('touching')) for (const c of ['stick', 'pads']) note(document.querySelector(`#touch .${c}`), 700);
    }
    for (const r of this.fixes) L.push(r);
    return L;
  }

  gene(L, renderer, x, haut, bas, z, demi, poids) {
    const S = this.screen;
    if (!renderer.project(x, haut, z, S)) return;
    const y0 = S.y, sx = S.x;
    renderer.project(x, bas, z, S);
    L.push([Math.min(sx, S.x) - demi, y0 - 4, Math.max(sx, S.x) + demi, S.y + 8, poids]);
  }

  // Deux noms ne se recouvrent jamais : celui qui était au-dessus monte, l'autre reste sur son joueur.
  placerNoms(tags, dt) {
    tags.sort((a, b) => (b.y - (b.d.leve || 0)) - (a.y - (a.d.leve || 0)));      // du plus bas au plus haut à l'écran
    for (let i = 0; i < tags.length; i++) {
      const a = tags[i];
      let but = a.y;
      for (let j = 0; j < i; j++) { const b = tags[j]; if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4) but = Math.min(but, b.fin - b.h + a.creux); }
      a.fin = but;
      const leve = a.d.leve || 0, voulu = a.y - but;
      a.d.leve = Math.abs(voulu - leve) < 0.5 ? voulu : leve + (voulu - leve) * Math.min(1, dt * 14);
      a.d.style.transform = `translate(${a.x.toFixed(1)}px, ${(a.y - a.d.leve).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  drawMap(m, frame) {
    const g = this.map, W = 220, H = 144;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(12,40,18,0.62)';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 1;
    g.strokeRect(5.5, 5.5, W - 11, H - 11);
    g.beginPath(); g.moveTo(W / 2, 5); g.lineTo(W / 2, H - 5); g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2, 17, 0, Math.PI * 2); g.stroke();
    g.strokeRect(5.5, H / 2 - 40, 32, 80);
    g.strokeRect(W - 37.5, H / 2 - 40, 32, 80);
    const X = (x) => 5 + ((x + HALF_L) / (HALF_L * 2)) * (W - 10);
    const Z = (z) => 5 + ((z + HALF_W) / (HALF_W * 2)) * (H - 10);
    for (let i = 0; i < 22; i++) {
      const k = i * STRIDE;
      if (frame[k + 13] < 0.5) continue;
      const { fond, bord } = this.equipes[i < 11 ? 0 : 1].carte;
      g.fillStyle = fond;
      g.beginPath(); g.arc(X(frame[k]), Z(frame[k + 1]), 3, 0, Math.PI * 2); g.fill();
      if (bord) { g.strokeStyle = bord; g.stroke(); }
      // Fatigué, et de son équipe : un contour orange.
      if (m.fatigue && barres(m.players[i]) === 1 && m.seats.some((s) => s.team === m.players[i].team)) { g.strokeStyle = '#ff8a1f'; g.lineWidth = 2; g.beginPath(); g.arc(X(frame[k]), Z(frame[k + 1]), 4, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1; }
    }
    for (let i = 0; i < m.seats.length; i++) {
      const k = m.seats[i].pid * STRIDE;
      g.strokeStyle = i ? '#22e5ff' : '#ffd400';
      g.lineWidth = 2;
      g.beginPath(); g.arc(X(frame[k]), Z(frame[k + 1]), 5, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#ffd400';
    g.beginPath(); g.arc(X(frame[BALL_AT]), Z(frame[BALL_AT + 2]), 2.5, 0, Math.PI * 2); g.fill();
  }

  // ---------------- Écrans pleins ----------------
  lineups(m) {
    const banc = (t) => { const L = m.gens[t].filter((g) => g.etat === 'banc'); return L.length ? `<p class="banc"><b>Banc</b> ${L.map((g) => `<span>${g.number} ${g.short} ${fleche(g.forme)}</span>`).join(' ')}</p>` : ''; };
    const col = (t) => {
      const rows = FORMATION.map((f, s) => {
        const p = m.players[t * 11 + s];
        return `<li><i>${p.number}</i><span>${playerName(p)} ${m.fatigue ? fleche(p.forme) : ''}</span><em>${ROLE_LABELS[p.role]}</em></li>`;
      }).join('');
      return `<div class="lineup" style="--c:${this.equipes[t].couleur}"><h3>${this.flags[t]} ${this.equipes[t].nom}<small>4-3-3</small></h3><ul>${rows}</ul>${banc(t)}</div>`;
    };
    this.overlay(`<div class="lineups">${col(0)}${col(1)}</div><p class="skip">Une touche d'action pour passer</p>`);
  }

  overlay(html) {
    this.el.overlay.innerHTML = html;
    this.el.overlay.hidden = !html;
    this.root.classList.toggle('sheet', !!html);
  }

  // La suite du match a repris : le grand « BUT ! » s'efface, ce qui attendait derrière passe.
  finBut() { if (this.bannerT > 0 && this.el.banner.classList.contains('goal')) this.bannerT = 1e-6; }

  clearBanner() {
    this.bannerT = 0;
    this.queue.length = 0;
    this.el.banner.hidden = true;
  }

  // Séance seule : le tableau des tireurs, pas des statistiques de match toutes à zéro.
  seanceHtml(m, title) {
    const { results, score } = m.so, n = Math.max(results[0].length, results[1].length);
    const cote = (t, i) => {
      if (i >= results[t].length) return ['', ''];
      const ordre = m.order[t], ok = results[t][i];
      return [playerName(m.players[ordre[i % ordre.length]]), `<i class="${ok ? 'ok' : 'ko'}" title="${ok ? 'Marqué' : 'Manqué'}"></i>`];
    };
    let rows = '';
    for (let i = 0; i < n; i++) { const a = cote(0, i), b = cote(1, i); rows += `<tr><th>${a[0]}</th><td>${a[1]}</td><td>${i + 1}</td><td>${b[1]}</td><th>${b[0]}</th></tr>`; }
    return `<div class="stats seance"><h2>${title}</h2>
      <div class="head"><div>${this.flags[0]}<b>${this.equipes[0].nom}</b></div><strong>${score[0]} - ${score[1]}</strong><div><b>${this.equipes[1].nom}</b>${this.flags[1]}</div></div>
      <table>${rows}</table></div>`;
  }

  statsHtml(m, title) {
    if (m.config.shootoutOnly) return this.seanceHtml(m, title);
    const [a, b] = m.stats;
    const total = a.poss + b.poss || 1;
    const poss = Math.round((a.poss / total) * 100);
    const pct = (s) => (s.passes ? Math.round((s.passOk / s.passes) * 100) : 0);
    const line = (label, x, y, max) => {
      const m2 = max || Math.max(x, y, 1);
      return `<tr><td>${x}</td><th>${label}<div class="bars"><i style="width:${(x / m2) * 50}%"></i><i style="width:${(y / m2) * 50}%"></i></div></th><td>${y}</td></tr>`;
    };
    const scorers = (t) => m.scorers.filter((s) => s.team === t).map((s) => `${personne(m, s.qui).short} ${s.minute}'${s.own ? ' (csc)' : ''}`).join('<br>');
    const so = m.period === 5 ? `<p class="so">Tirs au but : ${m.so.score[0]} - ${m.so.score[1]}</p>` : '';
    return `<div class="stats"><h2>${title}</h2>
      <div class="head"><div>${this.flags[0]}<b>${this.equipes[0].nom}</b></div><strong>${m.score[0]} - ${m.score[1]}</strong><div><b>${this.equipes[1].nom}</b>${this.flags[1]}</div></div>
      ${so}<div class="scorers"><div>${scorers(0)}</div><div>${scorers(1)}</div></div>
      <table>
        ${line('Possession (%)', poss, 100 - poss, 100)}
        ${line('Tirs', a.shots, b.shots)}
        ${line('Tirs cadrés', a.onTarget, b.onTarget)}
        ${line('Passes', a.passes, b.passes)}
        ${line('Passes réussies (%)', pct(a), pct(b), 100)}
        ${line('Fautes', a.fouls, b.fouls)}
        ${line('Corners', a.corners, b.corners)}
        ${line('Hors-jeu', a.offsides, b.offsides)}
        ${line('Cartons jaunes', a.yellows, b.yellows)}
        ${line('Cartons rouges', a.reds, b.reds)}
      </table></div>`;
  }

  manOfTheMatch(m) {
    let best = null, bs = -1e9;
    for (const p of [...joueursDuMatch(m, 0), ...joueursDuMatch(m, 1)]) {
      const s = p.goals * 3 + p.assists * 2 + p.onTarget * 0.5 + p.passOk * 0.08 + p.tackles * 0.3 + p.saves * 0.55
        - p.fouls * 0.25 - (p.sentOff ? 3 : 0) + (p.team === m.winner ? 0.6 : 0);
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }

  // Héros d'une séance : le gardien vainqueur s'il a arrêté un tir, sinon l'auteur du dernier but.
  heros(m) {
    const t = m.winner, k = m.players[t * 11];
    if (k.saves) return [k, `${k.saves} arrêt${k.saves > 1 ? 's' : ''}`];
    const i = m.so.results[t].lastIndexOf(1);
    return [m.players[m.order[t][i % m.order[t].length]], 'Le tir au but décisif'];
  }

  motmHtml(m) {
    if (m.config.shootoutOnly) {
      const [h, quoi] = this.heros(m);
      return `<div class="motm"><small>Héros de la séance</small><b>${this.flags[h.team]} ${playerName(h)}</b><span>${quoi}</span></div>`;
    }
    const p = this.manOfTheMatch(m);
    const bits = [];
    if (p.goals) bits.push(`${p.goals} but${p.goals > 1 ? 's' : ''}`);
    if (p.assists) bits.push(`${p.assists} passe${p.assists > 1 ? 's' : ''} décisive${p.assists > 1 ? 's' : ''}`);
    if (p.saves) bits.push(`${p.saves} arrêt${p.saves > 1 ? 's' : ''}`);
    if (p.tackles) bits.push(`${p.tackles} ballon${p.tackles > 1 ? 's' : ''} récupéré${p.tackles > 1 ? 's' : ''}`);
    if (p.passOk) bits.push(`${p.passOk} passe${p.passOk > 1 ? 's' : ''} réussie${p.passOk > 1 ? 's' : ''}`);
    return `<div class="motm"><small>Homme du match</small><b>${this.flags[p.team]} ${playerName(p)}</b><span>${bits.slice(0, 3).join(' · ')}</span></div>`;
  }
}
