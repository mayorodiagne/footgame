// Mode télé de LIONS & COQS : télécommande, manette, son et qualité d'image sur une TV Hisense (VIDAA, webview Chrome 111).
// Chargé avant le jeu, il n'en change aucun fichier. Actif avec ?tv=1, ou si le navigateur s'annonce VIDAA ou Hisense (?tv=0 l'interdit).
// ?fps=1 affiche les images par seconde, le palier d'image, la manette et l'état du son.
(function () {
  'use strict';
  // Hébergé en ligne, un fichier peut manquer un instant (erreur 5xx) : on le redemande, jusqu'à quatre fois, au lieu de jouer sans lui.
  var demander = window.fetch.bind(window);
  window.fetch = function (u, o) {
    if (o && o.method && o.method !== 'GET') return demander(u, o);
    var essai = function (n) {
      var encore = function (f) { return n < 4 && !(o && o.signal && o.signal.aborted) ? new Promise(function (ok) { setTimeout(ok, 300 * n * n); }).then(function () { return essai(n + 1); }) : f(); };
      return demander(u, o).then(function (r) { return r.status >= 500 || r.status === 429 ? encore(function () { return r; }) : r; }, function (e) { return encore(function () { throw e; }); });
    };
    return essai(1);
  };
  var img = HTMLImageElement.prototype, src = Object.getOwnPropertyDescriptor(img, 'src'), decoder = img.decode;
  Object.defineProperty(img, 'src', { configurable: true, enumerable: true, get: src.get, set: function (v) {
    var im = this, u = String(v);
    if (!/\/assets\/.+\.(jpg|png)$/.test(u)) { src.set.call(im, v); return; }
    im.enAttente = window.fetch(u).then(function (r) { if (!r.ok) throw r.status; return r.blob(); }).then(function (b) { src.set.call(im, URL.createObjectURL(b)); }, function () { src.set.call(im, u); });
  } });
  img.decode = function () { var im = this; return im.enAttente ? im.enAttente.then(function () { return decoder.call(im); }) : decoder.call(im); };
  var q = new URLSearchParams(location.search);
  if (q.get('tv') === '0' || (q.get('tv') !== '1' && !/vidaa|hisense/i.test(navigator.userAgent))) return;
  var CLE = 'lions-et-coqs.tele', REGLAGES = 'lions-et-coqs.v1', VERSION = 'télé 1.0.0';
  var T = window.__tele = { version: VERSION, niveau: 2, fps: 0, images: 0, manuel: false, essai: true, trace: [] };
  document.documentElement.classList.add('tele');
  function app() { return window.__game && window.__game.app; }
  function lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }
  function fixer(o, k, f) { try { Object.defineProperty(o, k, { configurable: true, get: f }); } catch (e) { /* propriété verrouillée */ } }

  // ---------- Image : du plus léger au plus beau. Le jeu commence au milieu, puis cherche ce que la télé tient.
  var PALIERS = [
    { q: 'low', d: false, r: 0.5 }, { q: 'low', d: false, r: 0.7 }, { q: 'low', d: false, r: 1 },
    { q: 'low', d: true, r: 0.7 }, { q: 'low', d: true, r: 1 }, { q: 'medium', d: true, r: 1 }, { q: 'high', d: true, r: 1 },
  ];
  var memo = lire(CLE) || {};
  if (memo.niveau >= 0 && memo.niveau < PALIERS.length) { T.niveau = memo.niveau; T.essai = false; }
  var reg = lire(REGLAGES) || {}; reg.quality = PALIERS[T.niveau].q; ecrire(REGLAGES, reg);      // le jeu démarre déjà léger
  fixer(window, 'devicePixelRatio', function () { return PALIERS[T.niveau].r; });
  function palier(n) {
    var a = app(), p; if (!a || n < 0 || n >= PALIERS.length) return;
    T.niveau = n; p = PALIERS[n];
    a.renderer.setQuality(p.q); a.renderer.players.detail = p.d; a.settings.quality = p.q; a.renderer.resize();
    T.trace.push([Math.round(performance.now() / 1000), n]); depuis = performance.now(); compte = 0; debut = 0;
  }
  var depuis = 0, debut = 0, compte = 0, plafond = 60, montee = true, lents = 0, premier = 0;
  function mesurer(t) {
    var a = app(); if (!a) return;
    if (!T.pret) { T.pret = true; palier(T.niveau); return; }
    if (a.renderer.quality !== PALIERS[T.niveau].q && !T.manuel) { T.manuel = true; memo.niveau = undefined; }      // choisi à la main dans les options
    if (t - depuis < 1500) return;                                                                              // laisser passer la préparation des images
    if (!debut) { debut = t; compte = 0; return; }
    compte++;
    var duree = t - debut; if (duree < 2000) return;
    T.fps = compte * 1000 / duree; debut = t; compte = 0;
    if (T.manuel) return;
    var jeu = a.state === 'play', n = T.niveau;
    if (T.essai && !jeu) {
      if (montee) {
        if (T.fps >= plafond * 0.82) { T.bon = n; if (n < PALIERS.length - 1) palier(n + 1); else fini(); return; }
        if (T.bon !== undefined) { palier(T.bon); return fini(); }
        montee = false; premier = T.fps; if (n > 0) palier(n - 1); else fini();
        return;
      }
      if (T.fps >= 45) return fini();                                                      // plus léger, mais deux fois plus fluide
      if (n > 0) { palier(n - 1); return; }
      if (premier > 26 && T.fps < 33) { plafond = 30; montee = true; T.bon = 2; palier(3); return; }      // la télé est limitée à 30 images/s : autant remonter
      return fini();
    }
    // En match : un palier de moins si l'image reste lente deux mesures de suite ; jamais de changement vers le haut.
    lents = jeu && T.fps < plafond * 0.62 ? lents + 1 : 0;
    if (lents >= 2 && n > 0) { lents = 0; palier(Math.max(0, n - (T.fps < plafond * 0.4 ? 2 : 1))); fini(); }
  }
  function fini() { T.essai = false; memo.niveau = T.niveau; memo.v = VERSION; ecrire(CLE, memo); }

  // ---------- Page « cachée » : des TV le disent à tort, et le jeu se mettait en pause sans son.
  fixer(document, 'hidden', function () { return false; }); fixer(document, 'visibilityState', function () { return 'visible'; });
  function verifier() { var n = T.images; setTimeout(function () { var a = app(); if (a && T.images - n < 3) { T.absent = true; a.input.lostFocus(); } }, 1000); }
  document.addEventListener('visibilitychange', function (e) { e.stopImmediatePropagation(); verifier(); }, true);
  window.addEventListener('blur', function (e) { if (e.target !== window) return; e.stopImmediatePropagation(); var a = app(); if (a) a.input.clear(); verifier(); }, true);

  // ---------- Écran tactile annoncé à tort par la télé : pas de boutons à l'écran.
  fixer(navigator, 'maxTouchPoints', function () { return 0; });
  var mm = window.matchMedia.bind(window); window.matchMedia = function (x) { return mm(/pointer:\s*coarse/.test(x) ? 'not all' : x); };

  // ---------- Télécommande : la TV n'envoie que des numéros. OK valide et passe le ballon.
  var TOUCHES = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'KeyK', 8: 'Escape', 27: 'Escape', 461: 'Escape', 10009: 'Escape', 166: 'Escape', 19: 'Escape', 179: 'Escape', 415: 'Escape', 10252: 'Escape', 427: 'KeyL', 33: 'KeyL', 428: 'Semicolon', 34: 'Semicolon' };
  var RETOUR = { 8: 1, 27: 1, 461: 1, 10009: 1, 166: 1 }, bas = {}, relais = false, bord = -1e9;
  function manettes() { try { return Array.prototype.filter.call(navigator.getGamepads(), function (g) { return g && g.connected !== false; }); } catch (e) { return []; } }
  function touchee() { return manettes().some(function (g) { return g.buttons.some(function (b) { return b.pressed; }) || g.axes.slice(0, 2).some(function (x) { return Math.abs(x) > 0.5; }); }); }
  function envoyer(type, code, repete) { relais = true; try { window.dispatchEvent(new KeyboardEvent(type, { code: code, key: code, repeat: repete, bubbles: true, cancelable: true })); } finally { relais = false; } }
  function touche(e) {
    if (relais) return;
    var code = TOUCHES[e.keyCode]; if (!code) return;
    e.preventDefault(); e.stopImmediatePropagation(); son();
    var b = bas[e.keyCode], t = performance.now();
    if (e.type === 'keyup') { if (b) b.fin = setTimeout(function () { delete bas[e.keyCode]; envoyer('keyup', code, false); }, 45); return; }
    if (b) { clearTimeout(b.fin); envoyer('keydown', code, true); return; }                                   // rafale de la télécommande : la touche est restée tenue
    if (t - bord < 200 || touchee()) return;                                                                  // copie d'un bouton de la manette
    var a = app(); if (RETOUR[e.keyCode] && a && a.state === 'menu' && a.menus.spec && !a.menus.spec.onBack) { quitter(a); return; }
    bas[e.keyCode] = {}; envoyer('keydown', code, false);
  }
  window.addEventListener('keydown', touche, true); window.addEventListener('keyup', touche, true);
  function quitter(a) { window.close(); setTimeout(function () { a.avis('Pour quitter le jeu, appuyez sur la touche Accueil de la télécommande.', 5); }, 500); }

  // ---------- Son : sortie moins sensible aux ralentissements, et un lecteur presque muet, car des TV n'ouvrent le son que pour un élément <audio>.
  ['AudioContext', 'webkitAudioContext'].forEach(function (n) {
    var AC = window[n]; if (!AC) return;
    window[n] = function (o) { var c = new AC(Object.assign({ latencyHint: 'playback' }, o)); T.ctx = c; return c; }; window[n].prototype = AC.prototype;
  });
  var lecteur = null;
  function wav() {
    var n = 24000, b = new DataView(new ArrayBuffer(44 + n * 2)), s = function (o, t) { for (var i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 24000, true); b.setUint32(28, 48000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round((Math.random() - 0.5) * 6), true);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function son() {
    if (!lecteur) { lecteur = new Audio(wav()); lecteur.loop = true; }
    if (lecteur.paused) { var p = lecteur.play(); if (p) p.catch(function () {}); }
  }

  // ---------- Chaque image
  var info = null, dernier = 0;
  function image(t) {
    requestAnimationFrame(image); T.images++;
    if (touchee()) { bord = t; son(); }
    if (T.absent) { T.absent = false; var a = app(); if (a) a.audio.unlock(); }
    mesurer(t);
    if (t - dernier > 1000) { dernier = t; if (q.get('fps') === '1') afficher(); }
  }
  function afficher() {
    if (!info) { info = document.createElement('div'); info.id = 'tele-info'; document.body.appendChild(info); }
    var a = app(), p = PALIERS[T.niveau], g = manettes()[0];
    info.textContent = Math.round(T.fps) + ' images/s · image ' + T.niveau + ' (' + p.q + (p.d ? ', joueurs détaillés' : '') + ', ' + Math.round(p.r * 100) + ' %)' + (T.essai ? ' · réglage' : T.manuel ? ' · à la main' : '')
      + ' · son ' + (T.ctx ? T.ctx.state : 'pas démarré') + ' · manette ' + (g ? (g.id || '?').slice(0, 40) + ' [' + (g.mapping || 'inconnue') + ', ' + g.buttons.length + ' boutons]' : 'aucune') + ' · ' + innerWidth + '×' + innerHeight + ' · ' + VERSION + (a ? '' : ' · chargement');
  }
  requestAnimationFrame(image);
})();
