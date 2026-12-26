// Le son du stade : de vrais enregistrements de foule (assets/sons et le dossier de chaque équipe,
// fabriqués par tools/sons.py).
// Un fond permanent, un grondement par camp qui monte avec le danger, les chants de chaque camp
// et les réactions. Ne dépend que d'un contexte audio : les tests le rendent hors ligne.
import { Rng } from '../core/rng.js';
import { clamp } from '../core/math.js';
import { dansLeTemps, dossierEquipe } from '../equipes.js';

const RACINE = new URL('../../', import.meta.url);
const TAUX = 32000;             // au-delà de 16 kHz ces sons ne contiennent rien : un tiers de mémoire en moins
const RACCORD = 0.05;
const SILENCE = 15000;          // quatre fois ce temps sans que rien n'arrive : on joue sans les fichiers qui manquent (ms)

let arrives = 0;                // fichiers reçus, tous dossiers confondus : les chants font la queue derrière les autres sons

async function chargerDossier(dossier, veut = () => true) {
  const base = new URL(dossier, RACINE);
  const lire = async (f, type) => { const r = await fetch(new URL(f, base)); if (!r.ok) throw new Error(`${f} : ${r.status}`); return r[type](); };
  const index = await dansLeTemps(lire('sons.json', 'json'), SILENCE * 4);
  // Un son absent, ou qui n'arrive jamais, manque seul : les autres jouent.
  let fini = false;
  const tous = Promise.all(Object.entries(index.sons).filter(([nom]) => veut(nom)).map(async ([nom, f]) => { const data = await lire(`${nom}.mp3`, 'arrayBuffer').catch(() => null); arrives++; if (!fini) f.data = data; })).then(() => true);
  for (let vides = 0, avant = arrives; !fini && vides < 4; avant = arrives) { fini = await dansLeTemps(tous, SILENCE).catch(() => false); vides = arrives > avant ? 0 : vides + 1; }
  fini = true;
  return index;
}

// Les chants des deux équipes, chacun dans son camp ; un camp sans chants reste sans chants. `seulement` : les noms voulus.
export async function chargerChants(equipes, seulement = null) {
  const veut = (nom) => !seulement || seulement.includes(nom);
  const lots = await Promise.all(equipes.map((e) => (Object.keys(e.chants).some(veut) ? chargerDossier(`${dossierEquipe(e.code)}sons/`, veut).catch(() => null) : null))), sons = {};
  let marge = 0;
  lots.forEach((lot, camp) => {
    if (!lot) return;
    marge = lot.marge;
    for (const [nom, tempo] of Object.entries(equipes[camp].chants)) if (veut(nom) && lot.sons[nom]) sons[nom] = { ...lot.sons[nom], tempo, camp };
  });
  return { marge, sons };
}

// Les sons de tous les stades.
export const chargerCommuns = () => chargerDossier('assets/sons/');

// Décode tout ; les boucles sont recollées à l'échantillon près (la marge du fichier répète le début).
export async function decoderSons(index) {
  const Hors = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const c = new Hors(2, 1, TAUX);
  const sons = {};
  for (const [nom, f] of Object.entries(index.sons)) {
    if (!f.data) continue;
    const buffer = await c.decodeAudioData(f.data).catch(() => null);
    f.data = null;
    if (!buffer) continue;
    const son = sons[nom] = { buffer, debut: 0, fin: buffer.duration, boucle: !!f.boucle, tempo: f.tempo, camp: f.camp };
    if (!f.boucle) continue;
    const a = Math.round(index.marge * TAUX), l = Math.round(f.boucle * TAUX), n = Math.round(RACCORD * TAUX);
    for (let v = 0; v < buffer.numberOfChannels; v++) {
      const d = buffer.getChannelData(v);
      for (let i = 0; i < n && a + l + i < d.length; i++) { const k = i / n; d[a + i] = d[a + l + i] * (1 - k) + d[a + i] * k; }
    }
    son.debut = a / TAUX; son.fin = (a + l) / TAUX;
  }
  return sons;
}

export class Stade {
  constructor(ctx, sortie, sons, graine = 5) {
    this.ctx = ctx; this.sons = sons; this.rng = new Rng(graine);
    this.joues = {}; this.dernier = {}; this.regles = new Map(); this.enCours = 0;
    this.camp = [-0.4, 0.4].map((p) => this.cote(p, sortie));
    this.centre = this.cote(0, sortie);
    this.fond = this.boucle('fond', this.centre, 0.24);
    this.gronde = this.camp.map((dest, s) => {
      const voile = ctx.createBiquadFilter();
      voile.type = 'lowpass'; voile.frequency.value = 1500; voile.Q.value = 0.4;
      voile.connect(dest);
      return { ...this.boucle('tension', voile, 0, s * 11.3, s ? 1.03 : 0.98), voile };
    });
    this.ajouter({});
    this.nouveauMatch();
  }

  // Les chants d'une nouvelle affiche ; ceux de la précédente se taisent et s'oublient.
  equiper(chants) {
    this.chants?.forEach((c) => this.taire(c, 0.3));
    for (const nom of Object.keys(this.sons)) if (this.sons[nom].camp !== undefined && !(nom in chants)) delete this.sons[nom];
    this.ajouter(chants);
    this.nouveauMatch();
  }

  ajouter(chants) {
    Object.assign(this.sons, chants);
    this.chantsDe = [0, 1].map((camp) => Object.keys(this.sons).filter((n) => this.sons[n].camp === camp));
  }

  cote(p, dest) {
    if (!this.ctx.createStereoPanner) return dest;
    const n = this.ctx.createStereoPanner();
    n.pan.value = p; n.connect(dest);
    return n;
  }

  boucle(nom, dest, volume, avance = 0, vitesse = 1) {
    const son = this.sons[nom], g = this.ctx.createGain();
    g.gain.value = volume; g.connect(dest);
    if (!son) return { g };
    const s = this.ctx.createBufferSource();
    s.buffer = son.buffer; s.loop = true; s.loopStart = son.debut; s.loopEnd = son.fin; s.playbackRate.value = vitesse;
    s.connect(g); s.start(0, son.debut + avance);
    return { s, g };
  }

  // Ne programme un changement que s'il s'entend.
  regler(param, v, tau) {
    const avant = this.regles.get(param);
    if (avant !== undefined && Math.abs(avant - v) <= 0.01 * Math.max(Math.abs(v), 0.05)) return;
    this.regles.set(param, v);
    param.setTargetAtTime(v, this.ctx.currentTime, tau);
  }

  nouveauMatch() {
    const t = this.ctx.currentTime;
    this.chants?.forEach((c) => this.taire(c, 0.3));
    this.chants = [0, 1].map((s) => ({ s, src: null, g: null, nom: '', fin: 0, debut: 0, reprise: t + (s ? 13 : 1.5), force: 0, tour: 0, total: 0, fini: {} }));
  }

  taire(c, duree) {
    if (!c.src) return;
    const t = this.ctx.currentTime;
    this.regles.delete(c.g.gain);
    c.g.gain.setTargetAtTime(0, t, duree / 4);
    c.src.stop(t + duree * 1.5);
    c.total += t - c.debut;
    c.fini[c.nom] = t;
    c.src = null;
  }

  update(mood, actif) {
    const danger = Math.max(mood.ex0, mood.ex1);
    this.regler(this.fond.g.gain, actif ? 0.34 + danger * 0.3 : 0.24, 0.6);
    for (let s = 0; s < 2; s++) {
      const ex = s ? mood.ex1 : mood.ex0, k = clamp((ex - 0.14) / 0.6, 0, 1), g = this.gronde[s];
      // Monte vite, retombe lentement ; de loin sourde, la foule devient claire quand elle se lève.
      this.regler(g.g.gain, actif ? 0.04 + k ** 1.4 * 0.7 : 0, k > (g.avant ?? 0) ? 0.18 : 0.9);
      this.regler(g.voile.frequency, 1500 + k * k * 9000, 0.3);
      g.avant = k;
      this.chanter(this.chants[s], mood, actif);
    }
  }

  // Un même slogan attend 45 s avant de revenir (sauf dans la joie d'un but) et n'est pas repris en boucle.
  // Un camp chante par périodes ; il se tait quand il vient d'encaisser, et baisse quand l'action chauffe.
  chanter(c, mood, actif) {
    const t = this.ctx.currentTime, autre = this.chants[1 - c.s], muet = !actif || mood.silence[c.s] > 0;
    const joie = mood.burst[c.s] > 0, enjeu = c.s ? mood.ex1 : mood.ex0;
    if (c.src) {
      if (muet || t > c.fin) {
        this.taire(c, muet ? 0.8 : 2.5);
        c.reprise = t + (muet ? 5 : 7 + this.rng.next() * 12);
        return;
      }
      this.regler(c.g.gain, c.force * (1 - 0.5 * mood.tension) * (autre.src && autre.debut > c.debut ? 0.55 : 1), 0.7);
    } else if (!muet && t > c.reprise && mood.burst[c.s] < 2.5) {
      if (autre.src && t - autre.debut < 9) { c.reprise = t + 2; return; }
      const choix = this.chantsDe[c.s].filter((n) => (joie || !(t - c.fini[n] < 45)));
      if (!choix.length) { c.reprise = t + 3; return; }
      c.nom = choix.reduce((a, n) => ((c.fini[n] ?? -1) < (c.fini[a] ?? -1) ? n : a));
      const son = this.sons[c.nom], longueur = son.fin - son.debut;
      c.force = joie || enjeu > 0.3 ? 0.75 : 0.42 + this.rng.next() * 0.16;
      Object.assign(c, this.demarrer(son, c), { debut: t, fin: t + longueur * (joie ? 2 : 1) - 0.4 });
      this.compter(c.nom);
    }
  }

  demarrer(son, c) {
    const g = this.ctx.createGain(), src = this.ctx.createBufferSource();
    g.gain.value = 0; g.connect(this.camp[c.s]);
    src.buffer = son.buffer; src.loop = true; src.loopStart = son.debut; src.loopEnd = son.fin;
    src.connect(g); src.start(0, son.debut);
    return { src, g };
  }

  // Ce que chante chaque camp et à quel temps (sur 8) : le public dessiné bouge en rythme.
  rythme(out) {
    for (const c of this.chants) {
      out[c.s].force = c.src ? c.force : 0;
      if (c.src) out[c.s].mesure = ((this.ctx.currentTime - c.debut) * this.sons[c.nom].tempo / 60) % 8;
    }
    return out;
  }

  compter(nom) { this.joues[nom] = (this.joues[nom] || 0) + 1; }

  // Une réaction ; parmi plusieurs prises, jamais deux fois la même de suite.
  jouer(noms, dest, volume, { retard = 0, vitesse = 1, sourd = 0 } = {}) {
    const libres = noms.filter((n) => this.sons[n] && (noms.length === 1 || n !== this.dernier[noms[0]]));
    if (!libres.length || this.enCours >= 8) return;
    const nom = libres[Math.floor(this.rng.next() * libres.length)];
    this.dernier[noms[0]] = nom;
    const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = this.sons[nom].buffer;
    src.playbackRate.value = vitesse * (0.97 + this.rng.next() * 0.06);
    g.gain.value = volume; g.connect(dest);
    if (sourd) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = sourd; src.connect(f); f.connect(g);
    } else src.connect(g);
    this.enCours++;
    src.onended = () => { this.enCours--; g.disconnect(); };
    src.start(c.currentTime + retard);
    this.compter(nom);
    return nom;
  }

  // L'explosion, et son retour assourdi par les autres tribunes.
  but(camp) {
    this.jouer(['but_1', 'but_2'], this.centre, 0.85);
    this.jouer(['but_1', 'but_2'], this.camp[camp], 0.4, { retard: 0.11, sourd: 2600 });
    this.chants.forEach((c) => { this.taire(c, 0.6); c.reprise = this.ctx.currentTime + 1; });
  }

  clameur(volume) { this.jouer(['but_2', 'but_1'], this.centre, volume, { sourd: 5000 }); }
  oh(camp, volume = 0.9) { this.jouer(['oh_1', 'oh_2', 'oh_3'], camp < 0 ? this.centre : this.camp[camp], volume); }
  huer(camp, volume = 0.6) {
    this.jouer(['huees'], this.camp[camp], volume);
    this.jouer(['sifflets'], this.camp[camp], volume * 0.8, { retard: 0.35 });
  }
  ole(camp, volume = 0.5) { this.jouer(['ole'], this.camp[camp], volume); }
  applaudir(camp, volume = 0.6) { this.jouer(['mains'], camp < 0 ? this.centre : this.camp[camp], volume); }
}
