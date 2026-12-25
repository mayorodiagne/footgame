// Synthèse vocale du navigateur : choix des voix françaises et repli silencieux.

// Voix métalliques ou fantaisistes (dont les voix « Eloquence » d'Apple, Jacques compris) :
// à n'utiliser que s'il n'existe rien d'autre.
const NOVELTY = /eddy|flo\b|grand|jacques|rocko|sandy|shelley|reed|zarvox|bells|boing|bubbles|cellos|whisper|trinoids|organ|jester|bahh|albert|fred|espeak/i;
const GOOD = /premium|enhanced|natural|neural|online|google|siri|audrey|aurelie|aurélie|amelie|amélie|thomas|henri|denise|paul|hortense|julie|claude|remy|rémy|vivienne/i;
const MALE = /thomas|henri|paul|claude|remy|rémy|nicolas|daniel|yannick|alain|male|homme|jean/i;

export function scoreVoice(v) {
  let s = 0;
  const id = `${v.name} ${v.voiceURI || ''}`;
  if (/fr[-_]FR/i.test(v.lang)) s += 30;
  if (/premium|enhanced|natural|neural/i.test(id)) s += 50;
  if (GOOD.test(id)) s += 20;
  if (MALE.test(v.name)) s += 8;
  if (NOVELTY.test(v.name)) s -= 60;
  if (v.localService) s += 4;
  return s;
}

export class SpeechBackend {
  constructor(prefs) {
    this.prefs = prefs;          // { com: voiceURI, cons: voiceURI }
    this.voices = [];
    this.current = null;
    this.simT = 0;
    this.unlocked = false;
    this.volume = 0.9;
    this.onVoices = null;
    this.synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (this.synth) {
      const load = () => this.loadVoices();
      this.synth.addEventListener?.('voiceschanged', load);
      load();
      setTimeout(load, 600);
      setTimeout(load, 2500);
    }
  }

  loadVoices() {
    const all = this.synth.getVoices() || [];
    this.voices = all.filter((v) => /^fr([-_]|$)/i.test(v.lang)).sort((a, b) => scoreVoice(b) - scoreVoice(a) || a.name.localeCompare(b.name));
    this.onVoices && this.onVoices(this.voices);
  }

  hasFrench() { return this.voices.length > 0; }

  // Voix d'un personnage : préférence enregistrée, sinon deux voix différentes si possible.
  voiceFor(who) {
    if (!this.voices.length) return null;
    const pref = this.voices.find((v) => v.voiceURI === this.prefs[who]);
    if (pref) return pref;
    const com = this.voices.find((v) => v.voiceURI === this.prefs.com) || this.voices[0];
    if (who === 'com') return com;
    // Mieux vaut la même voix, grave et posée, qu'une seconde voix robotique.
    const other = this.voices.find((v) => v.name !== com.name && !NOVELTY.test(v.name));
    return other || com;
  }

  // La synthèse ne démarre qu'après une interaction de l'utilisateur.
  unlock() {
    if (this.unlocked || !this.synth) return;
    this.unlocked = true;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      this.synth.speak(u);
    } catch { /* synthèse indisponible */ }
  }

  busy() { return !!this.current; }

  speak(who, text, { rate = 1, pitch = 1 } = {}) {
    const estimate = 0.45 + text.length * 0.062 / rate;
    const voice = this.voiceFor(who);
    const entry = { left: estimate, max: estimate * 2 + 2.5, real: false };
    this.current = entry;
    if (!voice || !this.synth || !this.unlocked || this.volume <= 0) return estimate;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang || 'fr-FR';
    const same = who === 'cons' && this.voiceFor('com') === voice;
    u.rate = rate * (same ? 1.08 : 1);
    u.pitch = Math.max(0.1, Math.min(2, pitch * (same ? 0.86 : 1)));
    u.volume = this.volume;
    const done = () => { if (this.current === entry) this.current = null; };
    u.onend = done;
    u.onerror = (ev) => {
      done();
      // Une voix en ligne injoignable (hors connexion) est écartée au profit des voix locales.
      if (!voice.localService && /network|synthesis-failed|voice-unavailable/.test(ev?.error || '')) this.voices = this.voices.filter((v) => v !== voice);
    };
    entry.real = true;
    entry.utterance = u;   // conservée pour que onend soit bien déclenché
    try { this.synth.speak(u); } catch { entry.real = false; }
    return estimate;
  }

  cancel() {
    this.current = null;
    if (this.synth) { try { this.synth.cancel(); } catch { /* ignore */ } }
  }

  pause(on) {
    if (!this.synth) return;
    try { if (on) this.synth.pause(); else this.synth.resume(); } catch { /* ignore */ }
  }

  tick(dt) {
    const c = this.current;
    if (!c) return;
    c.left -= dt;
    c.max -= dt;
    // Sans voix réelle : durée simulée. Avec voix : garde-fou si onend n'arrive jamais.
    if ((!c.real && c.left <= 0) || c.max <= 0) this.current = null;
  }

  preview(who) {
    const sample = who === 'com'
      ? 'Quel arrêt ! Le stade retient son souffle !'
      : 'De mon temps, je la mettais dans la lucarne. Parfois.';
    this.unlock();
    this.cancel();
    this.pause(false);   // l'écoute fonctionne aussi depuis le menu pause
    this.speak(who, sample, { rate: who === 'com' ? 1.02 : 1.06, pitch: who === 'com' ? 1 : 0.95 });
  }
}
