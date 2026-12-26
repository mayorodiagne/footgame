// Les équipes : une par dossier (assets/equipes/<code>), et ce qui n'existe qu'entre deux équipes données
// (assets/rencontres/<code>-<code>). Le jeu n'en connaît aucune d'avance : il prend celles de la liste,
// et se passe de celles dont le dossier manque.
import * as LISTE from '../assets/equipes/liste.js';
import { manques } from './fiche.js';
import { habiller } from './tenues.js';

const { EQUIPES, RENCONTRES } = LISTE;
const PATIENCE = 4000;          // dès que deux équipes sont là, temps laissé aux autres (ms)
const ESSAI = 12000;            // une fiche qui ne vient pas est redemandée une fois (ms)
const LIMITE = 45000;           // sans deux équipes au bout de ce temps, on le dit
const presentes = new Map();
let ordre = [], chargement = null;

export const dossierEquipe = (code) => `assets/equipes/${code}/`;

/** Attend une réponse, mais pas toujours. */
export function dansLeTemps(promesse, ms) {
  let fin;
  return Promise.race([promesse, new Promise((_, non) => { fin = setTimeout(non, ms, new Error('pas de réponse')); })]).finally(() => clearTimeout(fin));
}

async function lire(codes) {
  ordre = codes;
  let assez;
  const deux = new Promise((ok) => { assez = ok; });
  // Un second essai : un réseau de télévision perd parfois un fichier.
  const fiche = (c, essai) => import(`../${dossierEquipe(c)}equipe.js${essai}`).then((m) => m.default);
  const toutes = Promise.all(codes.map(async (c) => {
    const e = await dansLeTemps(fiche(c, ''), ESSAI).catch(() => fiche(c, '?encore')).catch(() => null);
    if (e && !manques(e, c).length) presentes.set(c, e);
    if (presentes.size > 1) assez();
  }));
  await dansLeTemps(Promise.race([toutes, deux]), LIMITE).catch(() => {});
  if (presentes.size < 2) throw new Error(`il faut deux équipes ; non chargées : ${codes.filter((c) => !presentes.has(c)).map((c) => LISTE.NOMS?.[c] ?? c).join(', ')}. Vérifiez le réseau, puis rechargez la page.`);
  await dansLeTemps(toutes, PATIENCE).catch(() => {});
  return equipes();
}

/** À attendre avant le premier match. Une équipe absente, abîmée ou trop lente n'est pas proposée, et rien d'autre ne change. */
export const chargerEquipes = (codes = EQUIPES) => (chargement ??= lire(codes));

export const equipes = () => ordre.filter((c) => presentes.has(c)).map((c) => presentes.get(c));

/** Les deux équipes d'un match, à partir de leurs codes, dans la tenue qu'elles porteront ; une équipe absente est remplacée par la première libre. */
export function affiche(codes) {
  const deux = [0, 1].map((i) => presentes.get(codes?.[i]));
  if (deux[0] === deux[1]) deux[1] = undefined;
  return habiller(deux.map((e, i) => e ?? (deux[i] = equipes().find((x) => !deux.includes(x)))));
}

/** L'affiche proposée tant que personne n'a choisi. */
export const ouverture = () => affiche().map((e) => e.code);

/** Le dernier choix, celui du joueur 1 d'abord ; une équipe qui n'est plus là est remplacée. */
export function dernierChoix({ equipes: codes = [], team = 0 }) {
  if (codes.length === 2) return affiche(codes).map((e) => e.code);
  return team ? ouverture().reverse() : ouverture();
}

/** Qui reçoit : l'équipe du joueur 1, sauf quand la fiche de l'autre dit qu'elle reçoit toujours celle-ci (`recoit`). */
export function camps([moi, autre]) {
  const envers = !!presentes.get(autre)?.recoit?.includes(moi);
  return { codes: envers ? [autre, moi] : [moi, autre], team: envers ? 1 : 0 };
}

/** Où sont les voix d'un match : les phrases sans nom, celles de chaque équipe, celles qui nomment les deux. */
export function dossiersVoix([a, b]) {
  const deux = [`${a}-${b}`, `${b}-${a}`].filter((r) => RENCONTRES.includes(r));
  return ['voix/', ...[a, b].map((c) => `${dossierEquipe(c)}voix/`), ...deux.map((r) => `assets/rencontres/${r}/voix/`)];
}
