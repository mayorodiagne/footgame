// Les sons du jeu : le stade (vrais enregistrements, stade.js) et, synthétisés avec Web Audio,
// les bruits de jeu, le sifflet et la musique d'entrée originale.
import { Rng } from '../core/rng.js';
import { audioGate } from './gate.js';
import { chargerChants, chargerCommuns, decoderSons, Stade } from './stade.js';

const MARGE_VOIX = 0.4, CREUX_VOIX = -8;   // quand un commentateur parle : tout baisse, le médium davantage

export class AudioEngine {
  constructor(volumes, equipes) {
    this.volumes = volumes;
    this.ctx = null;
    this.rng = new Rng(77);
    this.ducked = false;
    this.stade = null;
    this.sfxCount = {};
    this.tour = 0;
    this.communs = chargerCommuns().catch(() => null);       // sans ces fichiers, le jeu reste jouable
    this.equiper(equipes);
  }

  // Les chants d'une nouvelle affiche ; ceux de la précédente se taisent tout de suite.
  equiper(equipes) {
    this.equipes = equipes;
    this.stade?.equiper({});
    this.chants = chargerChants(equipes);
    this.manque = [];
    this.installer();
  }

  // Décodés dès que le son est permis ; une affiche choisie entre-temps l'emporte.
  async installer() {
    if (!this.ctx) return;
    const tour = ++this.tour;
    this.decodes ??= this.communs.then((p) => p && decoderSons(p));
    const [communs, deux] = await Promise.all([this.decodes, this.chants.then(decoderSons)]).catch(() => []);
    if (tour !== this.tour) return;
    if (!communs) { this.communs = null; return; }
    this.stade ??= new Stade(this.ctx, this.duckGain, communs);
    this.stade.equiper(deux);
    this.manque = this.equipes.flatMap((e) => Object.keys(e.chants)).filter((c) => !deux[c]);
  }

  // Ce qui a manqué est redemandé, sans rien couper ni retarder : un chant s'ajoute à ceux qu'on a.
  async completer() {
    if (!this.communs) { this.communs = chargerCommuns().catch(() => null); this.decodes = null; this.equiper(this.equipes); return; }
    const { chants, manque } = this;
    if (!manque.length) return;                         // rien ne manque, ou le stade s'installe encore : ce sera au match suivant
    this.manque = [];
    const plus = await chargerChants(this.equipes, manque).then(decoderSons).catch(() => ({}));
    if (chants !== this.chants) return;
    this.manque = manque.filter((c) => !plus[c]);
    this.stade.ajouter(plus);
  }

  // Doit être appelé depuis une interaction de l'utilisateur.
  unlock() {
    if (this.ctx) { this.gate.unlock(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch { return; }
    this.gate = audioGate(this.ctx);
    const c = this.ctx;
    this.master = c.createDynamicsCompressor();
    // Limiteur : le stade ne dépasse jamais 40 % de la pleine échelle, le reste est pour les voix.
    // Le gain de sortie annule celui que Web Audio ajoute après la compression.
    this.master.threshold.value = -10; this.master.knee.value = 6; this.master.ratio.value = 14; this.master.attack.value = 0.002;
    const sortie = this.sortie = c.createGain();
    sortie.gain.value = 0.55;
    this.master.connect(sortie);
    sortie.connect(c.destination);
    this.buses = {};
    for (const name of ['stadium', 'sfx', 'music']) {
      const g = c.createGain();
      g.connect(this.master);
      this.buses[name] = g;
    }
    this.duckGain = c.createGain();
    this.creux = this.filter('peaking', 1900, 0.6);
    this.creux.gain.value = 0;
    this.duckGain.connect(this.creux);
    this.creux.connect(this.buses.stadium);
    this.applyVolumes();
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = this.rng.next() * 2 - 1;
    this.installer();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const v = this.volumes, t = this.ctx.currentTime;
    this.buses.stadium.gain.setTargetAtTime(v.stadium, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(v.sfx * 1.2, t, 0.05);
    this.buses.music.gain.setTargetAtTime(v.music * 0.85, t, 0.05);
  }

  duck(on) {
    if (!this.ctx || on === this.ducked) return;
    this.ducked = on;
    const t = this.ctx.currentTime, tau = on ? 0.06 : 0.45;
    this.duckGain.gain.setTargetAtTime(on ? MARGE_VOIX : 1, t, tau);
    this.creux.gain.setTargetAtTime(on ? CREUX_VOIX : 0, t, tau);
  }

  suspend(on) { this.gate?.suspend(on); }

  source(buffer, loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = loop;
    return s;
  }

  filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  gain(value, dest) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  // Appelé à chaque image avec l'ambiance calculée.
  update(mood, active) {
    if (this.ctx?.state === 'running') this.stade?.update(mood, active);
  }

  rythme(out) { return this.stade ? this.stade.rythme(out) : out; }
  nouveauMatch() { this.stade?.nouveauMatch(); }

  env(dest, at, peak, attack, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(dest);
    return g;
  }

  tone(dest, type, freq, at, peak, attack, decay, endFreq = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, at + attack + decay);
    o.connect(this.env(dest, at, peak, attack, decay));
    o.start(at);
    o.stop(at + attack + decay + 0.05);
    return o;
  }

  burst(dest, at, peak, attack, decay, type, freq, q = 1) {
    const s = this.source(this.noise, true);
    const f = this.filter(type, freq, q);
    s.connect(f);
    f.connect(this.env(dest, at, peak, attack, decay));
    s.start(at, this.rng.next() * 1.5);
    s.stop(at + attack + decay + 0.05);
    return f;
  }

  count(name) { this.sfxCount[name] = (this.sfxCount[name] || 0) + 1; return this.ctx && this.ctx.state === 'running'; }

  kick(power = 0.5) {
    if (!this.count('kick')) return;
    const t = this.ctx.currentTime, v = 0.3 + power * 0.55;
    this.tone(this.buses.sfx, 'sine', 190, t, v, 0.002, 0.09, 55);
    this.burst(this.buses.sfx, t, v * 0.55, 0.001, 0.035, 'lowpass', 2600);
  }

  bounce(speed) {
    if (!this.count('bounce')) return;
    const t = this.ctx.currentTime;
    this.tone(this.buses.sfx, 'sine', 140, t, Math.min(0.25, speed * 0.03), 0.002, 0.07, 60);
  }

  post() {
    if (!this.count('post')) return;
    const t = this.ctx.currentTime;
    for (const [f, v, d] of [[523, 0.5, 0.7], [1319, 0.3, 0.5], [2093, 0.16, 0.35], [3240, 0.08, 0.25]]) {
      this.tone(this.buses.sfx, 'sine', f, t, v, 0.002, d);
    }
    this.burst(this.buses.sfx, t, 0.4, 0.001, 0.03, 'highpass', 2000);
  }

  net() {
    if (!this.count('net')) return;
    const t = this.ctx.currentTime;
    this.burst(this.buses.sfx, t, 0.5, 0.02, 0.4, 'bandpass', 2400, 0.8);
    this.burst(this.buses.sfx, t + 0.05, 0.25, 0.04, 0.5, 'lowpass', 900);
  }

  // Sifflet de l'arbitre : 'short', 'long', 'end' (trois coups).
  whistle(kind = 'short') {
    if (!this.count('whistle')) return;
    const t = this.ctx.currentTime;
    const blow = (at, dur) => {
      for (const f of [2320, 2540]) {
        const o = this.ctx.createOscillator();
        const lfo = this.ctx.createOscillator();
        const depth = this.ctx.createGain();
        o.frequency.value = f; lfo.frequency.value = 34; depth.gain.value = 60;
        lfo.connect(depth); depth.connect(o.frequency);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(0.13, at + 0.015);
        g.gain.setValueAtTime(0.13, at + dur - 0.04);
        g.gain.linearRampToValueAtTime(0.0001, at + dur);
        o.connect(g); g.connect(this.buses.sfx);
        o.start(at); lfo.start(at); o.stop(at + dur + 0.02); lfo.stop(at + dur + 0.02);
      }
    };
    if (kind === 'short') blow(t, 0.22);
    else if (kind === 'long') blow(t, 0.55);
    else { blow(t, 0.28); blow(t + 0.42, 0.28); blow(t + 0.84, 0.85); }
  }

  // Réactions du public ; camp -1 : tout le stade.
  roar(camp) { if (this.count('roar')) this.stade?.but(camp); }
  ooh(camp = -1, force = 0.9) { if (this.count('ooh')) this.stade?.oh(camp, force); }
  boo(camp, force = 0.6) { if (this.count('boo')) this.stade?.huer(camp, force); }
  clapping(force = 0.6, camp = -1) { if (this.count('applause')) this.stade?.applaudir(camp, force); }
  ole(camp, force = 0.5) { if (this.count('ole')) this.stade?.ole(camp, force); }
  surge(force = 0.4) { if (this.count('surge')) this.stade?.clameur(force); }

  uiMove() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.tone(this.buses.sfx, 'triangle', 620, this.ctx.currentTime, 0.07, 0.003, 0.05);
  }

  uiSelect() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.tone(this.buses.sfx, 'triangle', 660, t, 0.12, 0.003, 0.08);
    this.tone(this.buses.sfx, 'triangle', 990, t + 0.07, 0.12, 0.003, 0.12);
  }

  // Musique d'entrée des joueurs : composition originale (ré majeur, 112 bpm).
  anthem() {
    if (!this.count('music')) return;
    this.stopMusic();
    const c = this.ctx, t0 = c.currentTime + 0.1, beat = 60 / 112;
    const out = this.gain(1, this.buses.music);
    this.musicOut = out;
    const hz = (n) => 440 * 2 ** ((n - 69) / 12);
    const brass = (note, at, dur, level) => {
      const lp = this.filter('lowpass', 1700, 0.8);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.05);
      g.gain.setValueAtTime(level * 0.85, at + dur - 0.08);
      g.gain.linearRampToValueAtTime(0.0001, at + dur + 0.08);
      lp.connect(g); g.connect(out);
      for (const det of [-7, 6]) {
        const o = c.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = hz(note); o.detune.value = det;
        o.connect(lp); o.start(at); o.stop(at + dur + 0.12);
      }
    };
    const chords = [[50, 57, 62, 66], [47, 54, 62, 66], [43, 55, 59, 62], [45, 57, 61, 64], [50, 57, 62, 66], [43, 55, 59, 67], [45, 57, 64, 69], [50, 62, 66, 74]];
    const melody = [
      [74, 1.5], [76, 0.5], [78, 1], [81, 1], [78, 1.5], [76, 0.5], [74, 2],
      [71, 1.5], [74, 0.5], [79, 1], [78, 1], [76, 3], [73, 1],
      [74, 1.5], [76, 0.5], [78, 1], [81, 1], [83, 1.5], [81, 0.5], [79, 2],
      [81, 1], [79, 1], [78, 1], [76, 1], [74, 4],
    ];
    let at = t0;
    for (const [note, len] of melody) { brass(note, at, len * beat * 0.95, 0.1); at += len * beat; }
    chords.forEach((ch, i) => {
      const start = t0 + i * 4 * beat;
      for (const n of ch) brass(n, start, 4 * beat * 0.92, 0.028);
      for (let k = 0; k < 4; k++) {
        this.tone(out, 'sine', 100, start + k * beat, k % 2 ? 0.25 : 0.5, 0.005, 0.22, 45);
        this.burst(out, start + (k + 0.5) * beat, 0.09, 0.001, 0.05, 'highpass', 6000);
        if (k % 2) this.burst(out, start + k * beat, 0.18, 0.001, 0.12, 'bandpass', 1900, 1);
      }
    });
    brass(38, t0 + 32 * beat, 2.4, 0.07);
    this.burst(out, t0 + 32 * beat, 0.35, 0.01, 2.2, 'highpass', 4500);
  }

  stopMusic() {
    if (this.musicOut) {
      const g = this.musicOut;
      g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      setTimeout(() => g.disconnect(), 900);
      this.musicOut = null;
    }
  }
}
