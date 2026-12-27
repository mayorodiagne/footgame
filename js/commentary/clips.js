// Voix enregistrées : un fichier MP3 par réplique (<id>.mp3), décrit par l'index.json de son dossier. Un match
// se sert dans plusieurs dossiers : les phrases sans nom, celles de chaque équipe, celles de l'affiche.
// Même interface que la synthèse (speech.js). Chargement à la demande, mémoire bornée ;
// un fichier absent ou un réseau coupé ne laissent que le sous-titre.

import { audioGate } from '../audio/gate.js';
import { dansLeTemps } from '../equipes.js';

const FADE = 0.07;                 // coupure en fondu quand un but interrompt
const LATE = 0.6;                  // au-delà, le son arriverait après l'action : sous-titre seul
const BYTES_MAX = 6 * 1024 * 1024;  // MP3 gardés en mémoire
const PCM_MAX = 16 * 1024 * 1024;   // sons décodés gardés en mémoire
const PARALLEL = 3;                // préchargements simultanés
const QUEUE_MAX = 90;
const PATIENCE = 60000;            // au-delà, un index est tenu pour perdu et redemandé au match suivant (ms)
const estimateOf = (text) => 0.45 + text.length * 0.062;

// Durée d'un MP3 à débit variable, lue dans son en-tête Xing (trames de 576 échantillons à 24 kHz).
export function mp3Duration(data) {
  const b = new Uint8Array(data, 0, Math.min(data.byteLength, 4096));
  for (let i = 0; i + 12 <= b.length; i++) {
    const tag = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
    if ((tag === 'Xing' || tag === 'Info') && b[i + 7] & 1) return new DataView(data).getUint32(i + 8) * 0.024;
  }
  return undefined;
}

// Cache dans l'ordre d'utilisation, borné en octets.
export class Cache {
  constructor(max) { this.max = max; this.size = 0; this.map = new Map(); this.peak = 0; }
  get(key) {
    const e = this.map.get(key);
    if (!e) return undefined;
    this.map.delete(key);
    this.map.set(key, e);
    return e.value;
  }
  has(key) { return this.map.has(key); }
  vider() { this.map.clear(); this.size = 0; }
  set(key, value, size) {
    if (this.map.has(key)) return;
    this.map.set(key, { value, size });
    this.size += size;
    for (const [k, e] of this.map) {
      if (this.size <= this.max || k === key) break;
      this.map.delete(k);
      this.size -= e.size;
    }
    this.peak = Math.max(this.peak, this.size);
  }
}

export class ClipVoices {
  constructor(dossiers = ['voix/']) {
    this.dossiers = dossiers;
    this.lus = new Map();             // dossier → son index
    this.ou = new Map();              // identifiant → dossier
    this.index = null;                // tous les index réunis
    this.enCours = new Map();         // dossier → index demandé
    this.ctx = null;
    this.out = null;
    this.level = 0.9;
    this.paused = false;
    this.current = null;
    this.freeAt = 0;
    this.missing = new Set();         // fichiers absents du serveur
    this.bytes = new Cache(BYTES_MAX);
    this.pcm = new Cache(PCM_MAX);
    this.fetching = new Map();
    this.queue = [];
    this.played = [];                 // journal des sons réellement joués (tests)
    this.lastFade = null;
    this.onSilent = null;             // (qui, texte) : le son prévu ne viendra pas
    this.shownText = null;            // texte affiché au départ du son (tests)
    this.loadIndex();
  }

  // Une nouvelle affiche : d'autres dossiers. Ce qui attendait pour la précédente est abandonné.
  equiper(dossiers) {
    this.cancel();
    this.dossiers = dossiers;
    this.queue.length = 0;
    this.ou.clear();
    this.index = null;
    if (dossiers.some((d) => this.lus.has(d))) this.reunir();
    this.loadIndex();
  }

  loadIndex() {
    for (const d of this.dossiers) {
      if (this.lus.has(d) || this.enCours.has(d)) continue;
      const arret = new AbortController();
      this.enCours.set(d, dansLeTemps(fetch(`${d}index.json`, { signal: arret.signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))), PATIENCE)
        .then((j) => { this.lus.set(d, j); this.reunir(); })
        .catch(() => { arret.abort(); /* sous-titres seuls pour ces phrases ; nouvel essai au prochain match */ })
        .finally(() => { this.enCours.delete(d); }));
    }
    return this.enCours.size ? Promise.all(this.enCours.values()) : null;
  }

  // Ce qui est gardé en mémoire se retrouve dans les fichiers : la veille n'en a pas besoin.
  alleger() { this.queue.length = 0; this.bytes.vider(); this.pcm.vider(); }

  // À chaque index reçu : un dossier lent ou absent ne retient pas les autres.
  reunir() {
    const index = { com: new Map(), cons: new Map() };
    for (const d of this.dossiers) for (const qui of ['com', 'cons']) for (const [texte, id] of Object.entries(this.lus.get(d)?.[qui] || {})) { index[qui].set(texte, id); this.ou.set(id, d); }
    this.index = index;
  }

  fichier(id) { return `${this.ou.get(id)}${id}.mp3`; }

  idOf(who, text) {
    const id = this.index?.[who].get(text);
    return id && !this.missing.has(id) ? id : null;
  }

  has(who, text) { return this.idOf(who, text) !== null; }

  // La réplique en cours a-t-elle un son que l'on peut jouer ?
  audible() { return !!this.current?.id && this.ctx?.state === 'running'; }

  // Durée d'un son déjà chargé, sinon inconnue.
  durationOf(who, text) {
    const id = this.idOf(who, text);
    if (!id) return undefined;
    const data = this.bytes.map.get(id)?.value;
    return this.pcm.map.get(id)?.value.duration ?? (data ? mp3Duration(data) : undefined);
  }

  get volume() { return this.level; }
  set volume(v) {
    this.level = v;
    if (!this.out) return;
    const gain = this.out.gain;
    // Contexte suspendu (pause) : la valeur se pose tout de suite, sans rampe à la reprise.
    if (this.ctx.state !== 'running') { gain.cancelScheduledValues(0); gain.value = v; }
    else gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  // Doit être appelé depuis une interaction de l'utilisateur (indispensable sur mobile).
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch { return; }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.level;
      this.out.connect(this.ctx.destination);
      this.gate = audioGate(this.ctx);
      if (this.paused) this.gate.suspend(true);
    }
    this.gate.unlock();
  }

  busy() { return !!this.current; }

  speak(who, text) {
    const id = this.idOf(who, text);
    const entry = { who, text, id, left: estimateOf(text), waited: 0, source: null, gain: null, endAt: 0,
      asked: this.ctx?.currentTime ?? 0, warm: !!id && (this.bytes.has(id) || this.pcm.has(id)) };
    this.current = entry;
    if (!id || !this.ctx) return entry.left;
    this.load(id).then((buffer) => {
      // La réplique a pu être coupée, ou le fichier arriver trop tard ; un contexte
      // audio pas encore débloqué le jouerait plus tard, hors de propos.
      if (this.current !== entry) return;
      if (entry.waited <= LATE && (this.ctx.state === 'running' || this.paused)) this.start(entry, buffer);
      else this.onSilent?.(who, text);
    }).catch(() => { if (this.current === entry) this.onSilent?.(who, text); });
    return entry.left;
  }

  start(entry, buffer) {
    const c = this.ctx;
    const source = c.createBufferSource(), gain = c.createGain();
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(this.out);
    const at = Math.max(c.currentTime, this.freeAt);
    source.start(at);
    Object.assign(entry, { source, gain, endAt: at + buffer.duration, left: buffer.duration });
    const record = { who: entry.who, text: entry.text, id: entry.id, at, duration: buffer.duration, ended: null, cut: false, stopAt: null,
      warm: entry.warm, delay: at - entry.asked, shown: this.shownText?.() ?? '' };
    entry.record = record;
    this.played.push(record);
    if (this.played.length > 600) this.played.shift();
    source.onended = () => {
      record.ended = c.currentTime;
      if (this.current === entry) this.current = null;
    };
  }

  // Coupe en fondu court ; la réplique suivante ne commence qu'après.
  cancel() {
    const e = this.current;
    this.current = null;
    if (!e?.source) return;
    const now = this.ctx.currentTime;
    e.gain.gain.setValueAtTime(e.gain.gain.value, now);
    e.gain.gain.linearRampToValueAtTime(0, now + FADE);
    e.source.stop(now + FADE);
    this.freeAt = now + FADE;
    e.record.cut = true;
    e.record.stopAt = now + FADE;
    this.lastFade = { id: e.id, at: now, until: now + FADE };
  }

  pause(on) {
    this.paused = on;
    this.gate?.suspend(on);
  }

  // Appelé avec le temps du jeu : durée réelle du son quand il joue, estimée sinon.
  tick(dt) {
    const e = this.current;
    if (!e) return;
    if (e.source) {
      // onended fait foi ; ce garde-fou sert si le contexte audio n'avance pas.
      if (this.ctx.currentTime >= e.endAt + 0.05) this.current = null;
      else if (this.ctx.state !== 'running' && (e.left -= dt) <= -1) this.current = null;
      return;
    }
    e.waited += dt;
    // Chargement trop long : le sous-titre prend le relais du son.
    if (e.id && e.waited > LATE && e.waited - dt <= LATE) this.onSilent?.(e.who, e.text);
    if (e.waited >= e.left) this.current = null;
  }

  async fetchBytes(id) {
    const hit = this.bytes.get(id);
    if (hit) return hit;
    let pending = this.fetching.get(id);
    if (!pending) {
      pending = fetch(this.fichier(id)).then(async (r) => {
        if (!r.ok) { this.missing.add(id); throw new Error(String(r.status)); }
        const data = await r.arrayBuffer();
        this.bytes.set(id, data, data.byteLength);
        return data;
      }).finally(() => this.fetching.delete(id));
      this.fetching.set(id, pending);
    }
    return pending;
  }

  async load(id) {
    const hit = this.pcm.get(id);
    if (hit) return hit;
    const data = await this.fetchBytes(id);
    // decodeAudioData vide le tampon qu'on lui donne : on lui passe une copie.
    let buffer;
    try { buffer = await this.ctx.decodeAudioData(data.slice(0)); } catch (err) { this.missing.add(id); throw err; }
    this.pcm.set(id, buffer, buffer.length * buffer.numberOfChannels * 4);
    return buffer;
  }

  // Met en mémoire à l'avance les répliques qui pourraient devenir urgentes.
  prefetch(who, texts) {
    for (const text of texts) {
      const id = this.idOf(who, text);
      // Un son redemandé redevient récent : il ne sera pas le prochain évincé.
      if (id && !this.bytes.get(id) && !this.fetching.has(id) && !this.queue.includes(id)) this.queue.push(id);
    }
    if (this.queue.length > QUEUE_MAX) this.queue.splice(0, this.queue.length - QUEUE_MAX);
    this.pump();
  }

  pump() {
    while (this.fetching.size < PARALLEL && this.queue.length) {
      // Les plus récentes d'abord : elles collent à l'action en cours.
      this.fetchBytes(this.queue.pop()).catch(() => {}).finally(() => this.pump());
    }
  }

  preview(who) {
    const sample = who === 'com'
      ? ['C\'est parti !', 'Oh ! Que c\'est passé près !']
      : ['Allez, montrez-moi quelque chose !', 'Quel sang-froid !', 'Pas de calculs, on joue !'];
    this.unlock();
    this.cancel();
    this.pause(false);   // l'écoute fonctionne aussi depuis le menu pause
    const pret = () => sample.find((t) => this.has(who, t));
    if (!pret()) this.loadIndex();
    // Les phrases d'essai sont dans le premier dossier, celui des phrases sans nom.
    Promise.resolve(pret() ? null : this.enCours.get(this.dossiers[0])).then(() => {
      const text = pret() ?? this.index?.[who].keys().next().value;
      if (text) this.speak(who, text);
    });
  }

  stats() {
    return { ready: !!this.index, state: this.ctx?.state ?? 'aucun', bytes: this.bytes.size, bytesPeak: this.bytes.peak, pcm: this.pcm.size, pcmPeak: this.pcm.peak, cached: this.bytes.map.size, volume: this.out?.gain.value ?? null, lastFade: this.lastFade };
  }
}
