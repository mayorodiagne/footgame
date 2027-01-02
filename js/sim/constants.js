// Constantes du terrain et de la simulation (mètres, secondes).
export const DT = 1 / 60;
export const GRAVITY = 9.81;

export const HALF_L = 52.5;          // demi-longueur (axe x)
export const HALF_W = 34;            // demi-largeur (axe z)
export const GOAL_HALF_W = 3.66;
export const GOAL_H = 2.44;
export const GOAL_DEPTH = 2.0;
export const POST_R = 0.06;
export const BALL_R = 0.11;
export const BOX_DEPTH = 16.5;
export const BOX_HALF_W = 20.16;
export const SIX_DEPTH = 5.5;
export const SIX_HALF_W = 9.16;
export const SPOT_DIST = 11;
export const CIRCLE_R = 9.15;

export const PLAYER_R = 0.42;
export const TEAM_SIZE = 11;

// Actions d'un joueur (pilotent aussi les animations).
export const ACT = Object.freeze({
  NONE: 0, PASS: 1, SHOOT: 2, TACKLE: 3, SLIDE: 4, FALL: 5, HEADER: 6, VOLLEY: 7,
  SKILL: 8, DIVE: 9, HOLD: 10, THROW: 11, CELEBRATE: 12, DEJECT: 13, CONTROL: 14, LOB: 15, SHOULDER: 16,
  CLAIM: 17, RELANCE: 18,      // gardien : prise en l'air ; à la main (actionY : 0 roulée, 1 par-dessus, 2 posé au sol)
  FEINTE: 19,                  // actionY : 0 de passe, 1 de tir
  PARADE: 20,                  // gardien debout, bras ou jambe écartés (parades.js)
});

// Gestes avec élan : temps entre le début du geste et le contact avec le ballon, puis fin du geste (s).
export const KICK = Object.freeze({
  pass: { contact: 0.08, follow: 0.24 },
  driven: { contact: 0.1, follow: 0.28 },
  lob: { contact: 0.12, follow: 0.3 },
  shot: { contact: 0.12, follow: 0.34 },      // le contact recule avec la puissance
  chip: { contact: 0.11, follow: 0.28 },
  volley: { contact: 0.15, follow: 0.34 },      // le temps de s'ouvrir vers le but
  header: { contact: 0.1, follow: 0.4 },
});

// Longueur d'un cycle complet (deux pas) selon la vitesse ; partagée avec l'animation.
export const strideLength = (speed) => 1.1 + Math.min(speed, 8.5) * 0.36;

export const DIFFICULTY_NAMES = ['Amateur', 'Pro', 'Légende'];
export const SOUFFLE_REVENU = 0.3;                   // un joueur à bout de souffle le reste jusqu'à ce niveau
