// Générateur pseudo-aléatoire à graine (mulberry32) : reproductible à l'identique.
export class Rng {
  constructor(seed = 1) { this.seed(seed); }
  seed(seed) { this.state = (seed >>> 0) || 0x9e3779b9; }
  next() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(n) { return (this.next() * n) | 0; }
  chance(p) { return this.next() < p; }
  // Approximation d'une loi normale centrée réduite, sans allocation.
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732; }
}
