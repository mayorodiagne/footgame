// Préférences et bilan conservés dans localStorage (tolère son absence).
import { VIBRE, profilValide } from '../input/manettes.js';
import { DISPOSITIONS } from '../input/dispositions.js';
import { PASSES, GARDIENS } from '../sim/control.js';
import { CHANGEMENTS } from '../sim/banc.js';

const KEY = 'lions-et-coqs.v1';

export const DEFAULTS = {
  volumes: { stadium: 0.7, sfx: 0.8, voice: 0.9, music: 0.6 },
  voiceMode: 'recorded',          // 'recorded' (voix enregistrées) ou 'synth' (navigateur)
  voices: { com: '', cons: '' },
  subtitles: true,
  quality: 'high',
  aide: 'toujours',               // rappel des touches : 'toujours', 'debut' ou 'jamais'
  manettes: { mort: 0.22, vibre: 'normal', disposition: 'fc', profils: {} },      // profils : réglage guidé, par modèle
  passes: ['assistee', 'assistee'],      // aide aux passes, par joueur
  gardien: 'aide',                // 'auto', 'aide' ou 'manuel'
  changements: 'proposes',        // 'proposes', 'auto' ou 'menu'
  // `equipes` : le dernier choix, celle du joueur 1 d'abord ; `team` : son camp (0 reçoit). Avant cet écran, `team` seul disait laquelle des deux premières.
  setup: { equipes: [], team: 0, difficulty: 0, duration: 6, night: false, weather: 'clear', offside: true, drawRule: 'draw', players: 1 },
  record: {},
};

function merge(base, over) {
  if (!over || typeof over !== 'object') return structuredClone(base);
  const out = structuredClone(base);
  for (const k of Object.keys(over)) {
    if (out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = k === 'record' || k === 'profils' ? { ...over[k] } : merge(out[k], over[k]);
    } else if (typeof over[k] === typeof base[k]) out[k] = over[k];
  }
  return out;
}

// Une manette mal enregistrée ne doit pas rendre le jeu injouable.
function assainir(s) {
  const g = s.manettes;
  if (!(g.mort >= 0.05 && g.mort <= 0.5)) g.mort = DEFAULTS.manettes.mort;
  if (!(g.vibre in VIBRE)) g.vibre = DEFAULTS.manettes.vibre;
  if (!DISPOSITIONS.some((d) => d.value === g.disposition)) g.disposition = DEFAULTS.manettes.disposition;
  for (const id of Object.keys(g.profils)) { const p = profilValide(g.profils[id]); if (p) g.profils[id] = p; else delete g.profils[id]; }
  const deux = s.setup.equipes;
  if (!Array.isArray(deux) || deux.length !== 2 || !deux.every((c) => /^[a-z]{3}$/.test(c))) s.setup.equipes = [];
  if (!['toujours', 'debut', 'jamais'].includes(s.aide)) s.aide = DEFAULTS.aide;
  if (!Array.isArray(s.passes)) s.passes = [];
  s.passes = [0, 1].map((i) => (PASSES.includes(s.passes[i]) ? s.passes[i] : DEFAULTS.passes[i]));
  if (!CHANGEMENTS.includes(s.changements)) s.changements = DEFAULTS.changements;
  if (!GARDIENS.includes(s.gardien)) s.gardien = DEFAULTS.gardien;
  return s;
}

export function loadSettings() {
  try {
    return assainir(merge(DEFAULTS, JSON.parse(localStorage.getItem(KEY))));
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible : on continue */ }
}

export const MODE_NAMES = { solo: '1 joueur', duel: 'Face à face', coop: 'En équipe', shootout: 'Tirs au but' };

// result : 'v' victoire, 'n' nul, 'd' défaite (en face à face : v = joueur 1).
export function addResult(s, mode, difficulty, result) {
  const key = `${mode}.${difficulty}`;
  const r = s.record[key] || { v: 0, n: 0, d: 0 };
  r[result]++;
  s.record[key] = r;
  saveSettings(s);
}
