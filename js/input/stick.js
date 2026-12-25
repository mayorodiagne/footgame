// Stick virtuel du clavier. Deux touches ne donnent que huit directions franches ; entre deux d'entre
// elles la direction tourne vite mais progressivement, donc un tapotement donne les caps du milieu.
const VITE = 9;                  // rad/s au moins ; davantage quand l'écart est grand
const FRANC = 2.2;               // au-delà (demi-tour, 135°), on change de cap d'un coup
export const GARDE = 1 / 30;      // relâcher deux touches d'une diagonale n'est jamais simultané : deux images d'attente
const tour = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class StickClavier {
  constructor() { this.raz(); }

  raz() { this.x = 0; this.z = 0; this.a = 0; this.kx = 0; this.kz = 0; this.garde = 0; }

  // kx, kz : -1, 0 ou 1 selon les touches tenues ; résultat dans x, z (longueur 0 ou 1).
  lire(kx, kz, dt = 1 / 60) {
    const avant = this.kx !== 0 || this.kz !== 0;
    if (kx === 0 && kz === 0) { this.x = 0; this.z = 0; this.kx = 0; this.kz = 0; this.garde = 0; return; }
    // Une seule des deux touches d'une diagonale est relâchée : l'autre va peut-être suivre.
    if (this.kx !== 0 && this.kz !== 0 && (kx === 0 || kz === 0) && (kx === this.kx || kz === this.kz)) this.garde = GARDE;
    else if (kx !== 0 && kz !== 0) this.garde = 0;
    this.kx = kx; this.kz = kz;
    const vise = Math.atan2(kz, kx);
    if (!avant) this.a = vise;
    else if (this.garde > 1e-6) this.garde -= dt;
    else {
      const d = tour(vise - this.a), pas = Math.max(VITE, Math.abs(d) * 16) * dt;
      this.a = Math.abs(d) > FRANC || Math.abs(d) <= pas ? vise : this.a + Math.sign(d) * pas;
    }
    this.x = Math.cos(this.a); this.z = Math.sin(this.a);
    if (Math.abs(this.x) < 1e-9) this.x = 0;
    if (Math.abs(this.z) < 1e-9) this.z = 0;
  }
}

// Stick d'une manette ou du doigt : rien au centre, puis l'allure suit l'inclinaison jusqu'à fond.
export function inclinaison(x, z, mort = 0.22, fond = 0.94) {
  const l = Math.hypot(x, z);
  if (l < mort) return 0;
  return Math.min(1, 0.18 + (0.82 * (l - mort)) / (fond - mort)) / l;
}
