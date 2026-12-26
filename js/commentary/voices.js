// Les deux voix possibles derrière une seule interface : les voix enregistrées (clips.js)
// ou la synthèse du navigateur (speech.js). La voix d'un match est choisie à son début
// et ne change plus : jamais de mélange.
import { SpeechBackend } from './speech.js';
import { ClipVoices } from './clips.js';
import { dossiersVoix } from '../equipes.js';

const modeOf = (settings) => (settings.voiceMode === 'synth' ? 'synth' : 'recorded');

export class Voices {
  constructor(settings, equipes) {
    this.settings = settings;
    this.synth = new SpeechBackend(settings.voices);
    this.clips = new ClipVoices(dossiersVoix(equipes.map((e) => e.code)));
    this.mode = modeOf(settings);
  }

  equiper(equipes) { this.synth.cancel(); this.clips.equiper(dossiersVoix(equipes.map((e) => e.code))); }

  get active() { return this.mode === 'synth' ? this.synth : this.clips; }

  // Nouveau match : le choix des options prend effet maintenant.
  start() {
    this.cancel();
    this.mode = modeOf(this.settings);
    if (this.mode === 'recorded') this.clips.loadIndex();
  }

  speak(who, text, how) { return this.active.speak(who, text, how); }
  busy() { return this.active.busy(); }
  tick(dt) { this.active.tick(dt); }
  cancel() { this.synth.cancel(); this.clips.cancel(); }
  pause(on) { this.synth.pause(on); this.clips.pause(on); }
  unlock() { this.synth.unlock(); this.clips.unlock(); }
  set volume(v) { this.synth.volume = v; this.clips.volume = v; }
  get volume() { return this.synth.volume; }

  // Cette phrase peut-elle être dite ? La synthèse dit tout ; sinon il faut l'enregistrement.
  voiced(who, text) { return this.mode === 'synth' || this.clips.has(who, text); }
  durationOf(who, text) { return this.mode === 'recorded' ? this.clips.durationOf(who, text) : undefined; }
  prefetch(who, texts) { if (this.mode === 'recorded') this.clips.prefetch(who, texts); }

  // La réplique en cours s'entend-elle ? Sinon le sous-titre s'impose.
  audible() {
    if (this.mode === 'synth') return this.synth.hasFrench();
    return this.clips.audible();
  }

  preview(who) {
    this.cancel();
    (modeOf(this.settings) === 'synth' ? this.synth : this.clips).preview(who);
  }
}
