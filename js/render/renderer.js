// Scène 3D : assemble stade, public, joueurs, ballon et réalisation.
import * as THREE from '../../vendor/three.module.js';
import { Stadium } from './stadium.js';
import { Crowd } from './crowd.js';
import { PlayerRenderer } from './players.js';
import { BallRenderer, Markers, Rain } from './effects.js';
import { Director } from './camera.js';
import { Reperes } from './reperes.js';

export class GameRenderer {
  constructor(canvas, equipes) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87b9e8);
    this.hemi = new THREE.HemisphereLight(0xdfeeff, 0x3d5a32, 1.6);
    this.sun = new THREE.DirectionalLight(0xfff2da, 1.9);
    this.sun.position.set(30, 60, 25);
    this.fill = new THREE.DirectionalLight(0xcfe0ff, 0.5);
    this.fill.position.set(-35, 40, -20);
    // Ombres portées des joueurs : une seule lumière, une zone de 64 m qui suit le jeu.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.soleil = new THREE.Vector3(30, 60, 25);
    const o = this.sun.shadow;
    o.mapSize.set(2048, 2048);
    Object.assign(o.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 10, far: 140 });
    o.camera.updateProjectionMatrix();
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill);
    this.stadium = new Stadium(this.scene, equipes);
    this.crowd = new Crowd(this.scene, this.renderer, this.stadium, equipes);
    this.chargerPublic();
    this.players = new PlayerRenderer(this.scene, equipes);
    this.ball = new BallRenderer(this.scene);
    this.markers = new Markers(this.scene);
    this.reperes = new Reperes(this.scene);
    this.rain = new Rain(this.scene);
    this.director = new Director();
    this.quality = '';
    this.projected = new THREE.Vector3();
    this.netSeq = 0;
    this.setQuality('high');
    this.setWeather('clear', false);
    this.resize();
  }

  chargerPublic() {
    this.publicManque = false;
    this.publicPret = this.crowd.charger().then(() => { this.warmUpNeeded = true; return true; }, () => { this.publicManque = true; return false; });
  }

  // Redemande ce qui a manqué ; faux s'il ne manquait rien.
  completer() {
    const joueurs = this.players.completer(), gens = this.publicManque;
    if (gens) this.chargerPublic();
    return joueurs || gens;
  }

  // Une autre affiche dans le même stade : tribunes, bancs, écrans et joueurs. Rien de la précédente ne reste.
  equiper(equipes) {
    this.stadium.equiper(equipes);
    this.crowd.equiper(equipes);
    this.players.equiper(equipes);
    this.warmUpNeeded = true;
  }

  // Envoie tout de suite à la carte graphique ce qui n'apparaît que rarement (carton, repères, cible…) :
  // aucun à-coup à sa première apparition, et la mémoire graphique reste fixe d'un match à l'autre.
  warmUp() {
    const hidden = [], culled = [];
    this.scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    this.renderer.render(this.scene, this.director.camera);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  setQuality(q) {
    if (q === this.quality) return;
    this.quality = q;
    this.players.detail = q !== 'low'; this.players.economie = q === 'low';
    this.renderer.shadowMap.enabled = this.sun.castShadow = q !== 'low';
    this.crowd.build(q);
    this.resize();
    this.warmUpNeeded = true;      // fait au prochain rendu
  }

  setWeather(weather, night) {
    const wet = weather === 'rain';
    this.stadium.setWeather(wet, night);
    this.crowd.setLight(night, wet);
    this.players.night = night;
    this.rain.lines.visible = wet;
    const sky = night ? (wet ? 0x0b0f18 : 0x0a1226) : (wet ? 0x6f7d8c : 0x8fc0ee);
    this.scene.background.set(sky);
    if (night) {
      this.hemi.color.set(0x8fa6d8); this.hemi.groundColor.set(0x141f16); this.hemi.intensity = 0.7;
      this.sun.color.set(0xe6efff); this.sun.intensity = 1.9; this.soleil.set(-30, 45, 30);
      this.fill.intensity = 0.85;
    } else {
      this.hemi.color.set(wet ? 0xcfd8e3 : 0xdfeeff); this.hemi.groundColor.set(0x3d5a32); this.hemi.intensity = wet ? 1.7 : 1.6;
      this.sun.color.set(wet ? 0xdde5ee : 0xfff2da); this.sun.intensity = wet ? 0.8 : 1.9; this.soleil.set(30, 60, 25);
      this.fill.intensity = 0.5;
    }
  }

  // La carte graphique a tout oublié. Les fichiers sont encore là et y retournent d'eux-mêmes ; reste ce qu'elle avait peint.
  reconstruire() {
    // Personne ne doit plus demander à l'ancienne carte d'effacer ce qu'elle n'a plus.
    const oublier = (o) => { if (o?._listeners) delete o._listeners.dispose; };
    const E = this.players.effectif;
    this.scene.traverse((o) => { oublier(o); oublier(o.geometry); oublier(o.skeleton); oublier(o.skeleton?.boneTexture); for (const m of [o.material].flat()) if (m) { oublier(m); for (const v of [...Object.values(m), ...Object.values(m.uniforms ?? {}).map((u) => u.value)]) if (v?.isTexture) oublier(v); } });
    if (E) { E.geometries.forEach(oublier); Object.values(E.textures).forEach(oublier); oublier(E.planche.value); }
    oublier(this.sun.shadow.map); oublier(this.sun.shadow.map?.texture);
    const { pitchMat } = this.stadium;       // tele.js montre une pelouse peinte à la place : il la repeint lui-même, sur « footgame:image »
    oublier(pitchMat); for (const u of Object.values(pitchMat.userData.uniformes ?? {})) if (u?.value?.isTexture) oublier(u.value);
    this.crowd.gens?.repeindre(this.renderer);
    this.warmUpNeeded = true;
    this.resize();
  }

  // Juste après un dessin : vrai si cinq points de l'image sont tout à fait noirs, ou si l'image n'est plus là.
  noire() {
    const gl = this.renderer.getContext(), p = this.pixel ??= new Uint8Array(4), l = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (gl.isContextLost()) return true;
    for (const [x, y] of [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.3, 0.7], [0.7, 0.75]]) {
      gl.readPixels(Math.floor(l * x), Math.floor(h * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
      if (p[0] || p[1] || p[2]) return false;
    }
    return true;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const ratio = this.quality === 'low' ? 1 : this.quality === 'medium' ? 1.35 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratio));
    this.renderer.setSize(w, h, false);
    this.director.camera.aspect = w / h;
    this.director.camera.updateProjectionMatrix();
    this.width = w; this.height = h;
  }

  // Position écran d'un point du monde ; renvoie false s'il est derrière la caméra.
  project(x, y, z, out) {
    this.projected.set(x, y, z).project(this.director.camera);
    out.x = (this.projected.x * 0.5 + 0.5) * this.width;
    out.y = (-this.projected.y * 0.5 + 0.5) * this.height;
    return this.projected.z < 1;
  }

  // La zone d'ombre se déplace par pas entiers de la carte : son bord ne tremble pas.
  placerOmbre(x, z) {
    const pas = 64 / 2048 * 16;
    const t = this.sun.target.position.set(Math.round(x / pas) * pas, 0, Math.round(z / pas) * pas);
    this.sun.position.copy(this.soleil).normalize().multiplyScalar(75).add(t);
    this.sun.target.updateMatrixWorld();
  }

  // Fondu enchaîné : la dernière image reste par-dessus et s'efface en un quart de seconde.
  // À appeler avant de dessiner le nouveau plan (remise en jeu, ralenti).
  fondu() {
    const maintenant = performance.now();
    if (maintenant - (this.dernierFondu ?? -1e9) < 150) return;       // deux plans changent à la suite : un seul fondu
    this.dernierFondu = maintenant;
    const src = this.renderer.domElement;
    if (!this.voile) {
      this.voile = document.createElement('canvas');
      this.voile.id = 'fondu';
      src.after(this.voile);
      this.pinceau = this.voile.getContext('2d', { alpha: false });
    }
    const v = this.voile, w = Math.round(this.width), h = Math.round(this.height);
    if (v.width !== w || v.height !== h) { v.width = w; v.height = h; }
    this.renderer.render(this.scene, this.director.camera);
    this.pinceau.drawImage(src, 0, 0, w, h);
    v.getAnimations().forEach((a) => a.cancel());
    v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-in-out' });
  }

  render(dt, frame, view) {
    this.players.camera = this.director.camera;
    this.players.pixels = this.renderer.domElement.height;
    if (this.players.arrives) { this.players.arrives = false; this.warmUpNeeded = true; }
    this.players.update(frame, view.animDt ?? dt);
    this.ball.update(frame, view.animDt ?? dt, this.players.ballonVu);
    this.markers.update(dt);
    this.reperes.update(dt, view.atelier, frame);
    this.director.update(dt, view);
    this.players.entrer(frame);
    const cam = this.director.camera;
    this.placerOmbre(this.director.look.x, this.director.look.z);
    this.stadium.update(dt, cam);
    this.crowd.update(dt, view.mood, cam);
    this.rain.update(dt, this.director.look.x, this.director.look.z);
    if (this.warmUpNeeded) { this.warmUpNeeded = false; this.warmUp(); if (this.players.humains) this.players.jeterPartis(); }
    this.renderer.render(this.scene, cam);
  }
}
