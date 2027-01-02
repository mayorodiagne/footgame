// Mode télé de Footgame : télécommande, manette, son et qualité d'image sur une TV Hisense (VIDAA, webview Chrome 111).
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
  // Sur la télé, les images des joueurs et du public sont prises en plus petit (dossier assets-tv) : 260 Mo de mémoire graphique
  // au lieu de 100, c'est plus que ce que certaines télés acceptent, et l'écran reste noir sans un mot.
  var leger = false, depart = window.__depart || { leger: 0, reussi: function () {}, echoue: function () {}, montrer: function () {} };
  function chercher(u) { return leger ? window.fetch(u.replace('/assets/', '/assets-tv/')).then(function (r) { return r.ok ? r : window.fetch(u); }) : window.fetch(u); }
  var img = HTMLImageElement.prototype, src = Object.getOwnPropertyDescriptor(img, 'src'), decoder = img.decode;
  Object.defineProperty(img, 'src', { configurable: true, enumerable: true, get: src.get, set: function (v) {
    var im = this, u = String(v);
    if (!/\/assets\/.+\.(jpg|png)$/.test(u)) { src.set.call(im, v); return; }
    im.enAttente = chercher(u).then(function (r) { if (!r.ok) throw r.status; return r.blob(); }).then(function (b) {
      // La copie est rendue dès que l'image est lue : sinon chaque changement d'équipes en garde 2 Mo.
      var l = URL.createObjectURL(b), rendre = function () { URL.revokeObjectURL(l); };
      im.addEventListener('load', rendre, { once: true }); im.addEventListener('error', rendre, { once: true }); src.set.call(im, l);
    }, function () { src.set.call(im, u); });
  } });
  img.decode = function () { var im = this; return im.enAttente ? im.enAttente.then(function () { return decoder.call(im); }) : decoder.call(im); };
  var q = new URLSearchParams(location.search);
  if (q.get('tv') === '0' || (q.get('tv') !== '1' && !/vidaa|hisense/i.test(navigator.userAgent))) return;
  var CLE = 'lions-et-coqs.tele4', REGLAGES = 'lions-et-coqs.v1', VERSION = 'télé 1.11.0';
  leger = true;
  var T = window.__tele = { version: VERSION, niveau: 3, fps: 0, images: 0, manuel: false, essai: true, trace: [] };
  document.documentElement.classList.add('tele');
  function app() { return window.__game && window.__game.app; }
  function lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }
  function fixer(o, k, f) { try { Object.defineProperty(o, k, { configurable: true, get: f }); } catch (e) { /* propriété verrouillée */ } }

  // ---------- Image : du plus léger au plus beau. Le jeu commence au troisième cran, puis cherche ce que la télé tient.
  // Les vrais joueurs partout : les figurines du premier cran n'ont pas de mains, le gardien y attrape le ballon avec des boules.
  // On préfère donc une image plus petite, ou trente images régulières, et les figurines ne servent qu'en dernier recours.
  var PALIERS = [
    { q: 'low', d: false, r: 0.5 }, { q: 'low', d: true, r: 0.36 }, { q: 'low', d: true, r: 0.5 }, { q: 'low', d: true, r: 0.7 }, { q: 'low', d: true, r: 1 },
    { q: 'medium', d: true, r: 1 }, { q: 'high', d: true, r: 1 },
  ];
  var memo = lire(CLE) || {};
  if (memo.niveau >= 0 && memo.niveau < PALIERS.length) { T.niveau = memo.niveau; T.essai = false; }
  // Un démarrage précédent s'est arrêté net : image plus petite ; la fois d'après, sans public en images ; la troisième seulement, sans vrais joueurs.
  if (depart.leger) { T.niveau = depart.leger > 1 ? 1 : 2; T.essai = false; }
  if (depart.leger > 1) { var sans = window.fetch; window.fetch = function (u, o) { return (depart.leger > 2 ? /\/assets\/(perso|public)\// : /\/assets\/public\//).test(String(u)) ? Promise.reject(new Error('démarrage léger')) : sans(u, o); }; }
  // Réussi : les personnages sont affichés depuis trois secondes, ou le jeu tourne depuis quarante.
  function reussir(ms) { setTimeout(function () { if (T.images > 60) depart.reussi(); }, ms); }
  window.addEventListener('footgame:affiche', function () { reussir(3000); }, { once: true }); reussir(40000);
  var reg = lire(REGLAGES) || {}; reg.quality = PALIERS[T.niveau].q;
  if (!memo.v && reg.manettes) reg.manettes.profils = {};      // réglage fait avant que la manette soit remise au bon format
  ecrire(REGLAGES, reg);      // le jeu démarre déjà léger
  fixer(window, 'devicePixelRatio', function () { return PALIERS[T.niveau].r; });
  // Personnages détaillés non affichés : inutile de recalculer leurs squelettes à chaque image.
  function squelettes(a, oui) { (a.renderer.players.humains || []).forEach(function (h) { if (oui) { if (h.root.dort) { delete h.root.updateMatrixWorld; h.root.dort = false; h.root.updateMatrixWorld(true); } } else { h.root.dort = true; h.root.updateMatrixWorld = function () {}; } }); }
  function palier(n) {
    var a = app(), p; if (!a || n < 0 || n >= PALIERS.length) return;
    T.niveau = n; p = PALIERS[n];
    a.renderer.setQuality(p.q); a.renderer.players.detail = p.d;
    squelettes(a, p.d); a.settings.quality = p.q; a.renderer.resize();
    T.trace.push([Math.round(performance.now() / 1000), n]); depuis = performance.now(); compte = 0; debut = 0;
  }
  var MESURES = 'footgame.mesures', mesures = lire(MESURES) || {}; if (mesures.v !== VERSION) mesures = { v: VERSION, n: 0 };
  function resume() { return Object.keys(mesures).filter(function (k) { return /^\dd?$/.test(k); }).sort().map(function (k) { var m = mesures[k]; return k.replace('d', '½') + '=' + Math.round(m[1] / m[0]) + '/' + (m[2] / m[0]).toFixed(0); }).join(' '); }
  var lentes = 0, depuis = 0, debut = 0, compte = 0, travail = 0, plafond = 60, montee = true, premier = 0;
  // Une affiche est prête, la première comprise : ses personnages prennent le palier en cours.
  window.addEventListener('footgame:affiche', function () { if (!T.pret) return; if (T.manuel) squelettes(app(), true); else palier(T.niveau); });
  // Temps de calcul du jeu à chaque image : il dit s'il reste de la marge, ce que les images par seconde ne disent pas.
  function chronometrer(a) { var f = a.frame; a.frame = function (n) { var d = performance.now(); f.call(a, n); travail += performance.now() - d; surveiller(d); }; }
  function mesurer(t) {
    var a = app(); if (!a) return;
    if (!T.pret) { T.pret = true; if (!confie()) { deuxFois(a, 'quit', 'Quitter'); deuxFois(a, 'restart', 'Recommencer'); } chronometrer(a); pelouse(a); palier(T.niveau); return; }
    if (a.renderer.quality !== PALIERS[T.niveau].q && !T.manuel) { T.manuel = true; memo.niveau = undefined; squelettes(a, true); }
    if (T.manuel) a.renderer.players.detail = true;      // choisi à la main dans les options
    if (t - depuis < 1500) return;                                                                              // laisser passer la préparation des images
    if (!debut) { debut = t; compte = 0; travail = 0; return; }
    compte++;
    var duree = t - debut; if (duree < 2000) return;
    T.fps = compte * 1000 / duree; T.calcul = travail / compte; if (a.state === 'play') { var mz = mesures[T.niveau + (T.demi ? 'd' : '')] = mesures[T.niveau + (T.demi ? 'd' : '')] || [0, 0, 0]; mz[0]++; mz[1] += T.fps; mz[2] += T.calcul; if (++mesures.n % 5 === 0) ecrire(MESURES, mesures); } debut = t; compte = 0; travail = 0;
    if (T.manuel) return;
    var jeu = a.state === 'play', n = T.niveau;
    if (T.essai && !jeu) {
      if (montee) {
        if (T.fps >= plafond * 0.9) {
          T.bon = n;
          // Une image plus grande ne coûte qu'à la puce graphique ; les reflets et le public en volume, du calcul : il faut alors de la marge.
          if (n < PALIERS.length - 1 && T.calcul < (n < 4 ? 13 : n < 5 ? (confie() ? 9 : 6) : confie() ? 6 : 4)) palier(n + 1); else fini();
          return;
        }
        if (T.bon !== undefined) { palier(T.bon); return fini(); }
        montee = false; premier = T.fps; if (n > 1) palier(n - 1); else fini();
        return;
      }
      if (T.fps >= 45) return fini();                                                      // plus léger, mais deux fois plus fluide
      if (n > 1) { palier(n - 1); return; }
      if (premier > 26 && T.fps < 33) { plafond = 30; montee = true; T.bon = 3; palier(3); return; }      // la télé est limitée à 30 images/s : autant remonter
      return fini();      // au menu, on n'abandonne jamais les vrais joueurs : le chargement fausse la mesure
    }
    // En match : dès que l'image ralentit, un cran de moins, puis une image sur deux pour rester régulier ; jamais de changement vers le haut.
    if (jeu && T.fps >= 15) lentes = 0;
    if (jeu && T.fps < (T.demi ? 22 : plafond * 0.75)) {
      if (n > 1) palier(T.fps < plafond * 0.45 ? 1 : n - 1);
      else if (!T.demi && plafond === 60) T.demi = true;
      else if (n === 1 && T.fps < 15 && ++lentes >= 5) { lentes = 0; T.demi = false; palier(0); }      // dix secondes sous 15 images : dernier recours
      else return;
      fini();
    }
  }
  function fini() { T.essai = false; memo.niveau = T.niveau; memo.v = VERSION; ecrire(CLE, memo); }

  // ---------- Pelouse : le jeu la calcule brin par brin à chaque image, plus de la moitié du dessin. Ici elle est peinte une fois dans une image.
  var TROIS = null; import('./vendor/three.module.js').then(function (m) { TROIS = m; }, function () {});
  function pelouse(a) {
    var P = a.renderer.stadium.pitch, vrai = a.renderer.stadium.pitchMat, R = a.renderer.renderer;
    if (!TROIS) { setTimeout(function () { pelouse(a); }, 200); return; }
    try {
      var g = P.geometry; g.computeBoundingBox(); var L = g.boundingBox.max.x, H = g.boundingBox.max.y, l = Math.min(T.niveau > 5 ? 3072 : 2048, R.capabilities.maxTextureSize), h = Math.round(l * H / L);
      var cam = new TROIS.OrthographicCamera(-L, L, H, -H, 1, 100); cam.position.set(0, 0, 40); cam.updateMatrixWorld(); // plan non tourné : x et y du terrain
      var peindre = new TROIS.MeshBasicMaterial();
      peindre.onBeforeCompile = function (s) {
        vrai.onBeforeCompile(s);
        s.vertexShader = s.vertexShader.replace('vSol = (modelMatrix * vec4(position, 1.0)).xyz;', 'vSol = vec3(position.x, 0.0, -position.y);');
        s.fragmentShader = s.fragmentShader.replace('distance(cameraPosition, vSol)', '34.0').replace('normalize(cameraPosition.xz - p)', 'vec2(0.0, 1.0)').replace('diffuseColor.rgb = pelouse();', 'diffuseColor.rgb = sqrt(max(pelouse(), 0.0));');
      };
      var u = vrai.userData.uniformes, mouille = u.mouille.value; u.mouille.value = 0;
      var cible = new TROIS.WebGLRenderTarget(l, h, { depthBuffer: false, generateMipmaps: true, minFilter: TROIS.LinearMipmapLinearFilter, magFilter: TROIS.LinearFilter, anisotropy: 4 });
      var scene = new TROIS.Scene(); scene.add(new TROIS.Mesh(g, peindre));
      var peinte = function () { var m = u.mouille.value; u.mouille.value = 0; R.setRenderTarget(cible); R.render(scene, cam); R.setRenderTarget(null); u.mouille.value = m; peindre.dispose(); };
      peinte(); u.mouille.value = mouille; window.addEventListener('footgame:image', function () { try { peinte(); T.repeinte = (T.repeinte || 0) + 1; } catch (e) { P.material = vrai; } });      // image rendue par la télé : tout ce qui était peint est perdu
      var m = new TROIS.MeshLambertMaterial({ map: cible.texture });
      m.onBeforeCompile = function (s) {
        s.uniforms.mouille = u.mouille;
        s.fragmentShader = 'uniform float mouille;\n' + s.fragmentShader.replace('#include <map_fragment>', 'vec3 peinte = texture2D(map, vMapUv).rgb; diffuseColor.rgb = peinte * peinte * mix(1.0, 0.72, mouille);');
      };
      P.material = m; T.pelouse = l + 'x' + h;
    } catch (e) { T.pelouse = 'non : ' + e.message; R.setRenderTarget(null); }
  }
  // Pas de lissage des bords : il coûte cher sur une puce de télé. À la demande, une image sur deux pour rester régulier.
  // La planche du public réserve 130 Mo rien que pour lisser ses bords : la télé s'en passe.
  if (window.WebGL2RenderingContext) { var tampon = WebGL2RenderingContext.prototype.renderbufferStorageMultisample; WebGL2RenderingContext.prototype.renderbufferStorageMultisample = function (c, n, f, l, h) { return tampon.call(this, c, 0, f, l, h); }; }
  var contexte = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) {
    if (!/webgl/.test(type)) return contexte.call(this, type, o);
    var g = contexte.call(this, type, Object.assign({}, o, { antialias: false }));
    if (this.id === 'game' && toile !== this) { toile = this; if (g) this.addEventListener('webglcontextlost', function () { if (!libere && !confie()) { T.perdu = true; T.enVue = performance.now() - vueA < 1000; rouvrir(true); } }); else setTimeout(refusee, 0); }
    return g;
  };
  var raf = window.requestAnimationFrame.bind(window), derniere = 0;
  window.requestAnimationFrame = function (f) { return raf(function suite(t) { if (libere) return; if (T.demi && t - derniere < 25 && t !== derniere) { raf(suite); return; } derniere = t; f(t); }); };

  // ---------- Mémoire de la télé. Une page quittée doit rendre son image et son son ; une image reprise par la télé ne revient
  // jamais bien (pelouse et public perdus) : on rouvre alors le jeu, avec l'écran de chargement, au lieu de rester sur du noir.
  var toile = null, libere = false, IMAGE = 'footgame.image', cachee = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  // À partir de footgame-v8, le jeu sait rendre et reprendre son image sans perdre le match : la couche télé lui laisse la main, et ne fait que repeindre la pelouse.
  function confie() { var a = app(); return !!(a && a.veille); }
  function vraimentCachee() { try { return cachee.get.call(document); } catch (e) { return false; } }
  function liberer() {
    if (libere) return; libere = true; T.libere = true;
    try { if (T.ctx && T.ctx.state !== 'closed') T.ctx.close(); } catch (e) { /* déjà fermé */ }
    try { if (lecteur) { lecteur.pause(); lecteur.removeAttribute('src'); lecteur.load(); } } catch (e) { /* rien */ }
    try { var x = app().renderer.renderer.getContext().getExtension('WEBGL_lose_context'); if (x) x.loseContext(); toile.width = toile.height = 1; } catch (e) { /* image déjà perdue */ }
  }
  // Rouvre le jeu dès que la page est à l'écran. Trois fois de suite en trois minutes : on s'arrête et on le dit.
  function rouvrir(perte) {
    if (T.rouvre) return; T.rouvre = true;
    raf(function () {
      var s = {}, t = Date.now(); try { s = JSON.parse(sessionStorage.getItem(IMAGE)) || {}; } catch (e) { /* rien */ }
      if (!s.t || t - s.t > 180000) s = { n: 0 }; s.n++; s.t = t; try { sessionStorage.setItem(IMAGE, JSON.stringify(s)); } catch (e) { /* rien */ }
      if (perte && T.enVue) depart.echoue();      // perdue en plein jeu : le suivant démarre plus léger. Perdue en arrière-plan : rien à alléger
      libere = true; try { if (T.ctx) T.ctx.close(); } catch (e) { /* rien */ }
      if (s.n > 3) { depart.montrer('La télé n’a plus de mémoire pour l’image. Débranchez-la une minute, puis rouvrez Footgame.', true); return; }
      depart.montrer(perte ? 'La télé a coupé l’image. Le jeu redémarre…' : 'Le jeu redémarre…', false); setTimeout(function () { location.reload(); }, 400);
    });
  }
  // La télé refuse de donner une image : l'ancienne page n'a peut-être pas fini de rendre la sienne, on redemande un peu plus tard.
  function refusee() { T.refus = true; depart.montrer('La télé prépare l’image…', false); setTimeout(function () { rouvrir(false); }, 2500); }
  window.addEventListener('pagehide', function () { if (!confie()) liberer(); });
  window.addEventListener('footgame:secours', function () { depart.echoue(); });      // le jeu va recharger la page, faute d'image : le suivant démarre plus léger
  window.addEventListener('pageshow', function (e) { if (e.persisted && libere) location.reload(); });
  // Longtemps en arrière-plan : on rend la mémoire, et le jeu se rouvre au retour.
  // Plus aucune image depuis trente secondes : la page n'est plus à l'écran. Si la télé la dit cachée mais l'affiche encore (cela arrive),
  // on attend cinq minutes sans aucune touche, pour ne jamais couper une partie en pause.
  var absence = 0; T.attente = [30000, 300000];
  function partie() { if (confie()) return; if (!absence) absence = performance.now(); clearTimeout(partie.t); partie.t = setTimeout(function () {
    if (!absence || libere) return; var n = performance.now();
    if (n - vueA > 5000) { liberer(); raf(function () { location.reload(); }); return; }                      // la prochaine image sera celle du retour
    if (!vraimentCachee()) { absence = 0; return; }
    if (n - Math.max(absence, dernierPad, derniereTouche) > T.attente[1]) { liberer(); retour(); } else partie();
  }, T.attente[0]); }
  function retour() { ['visibilitychange', 'focus', 'keydown', 'gamepadconnected'].forEach(function (n) { window.addEventListener(n, function () { if (n !== 'visibilitychange' || !vraimentCachee()) location.reload(); }, true); });
    setInterval(function () { lueA = -1; manettes(); if (performance.now() - dernierPad < 1000) location.reload(); }, 400); }
  // Image noire sans que la télé le dise : on relit quelques points juste après le dessin, au retour d'une absence et de temps en temps au menu.
  var vueA = 0, derniereTouche = 0, noires = 0, controle = 0;
  function noire() {
    var g = toile && app().renderer.renderer.getContext(); if (!g || g.isContextLost()) return false;
    var p = new Uint8Array(4), k, w = g.drawingBufferWidth, h = g.drawingBufferHeight;
    var avant = g.getParameter(g.READ_FRAMEBUFFER_BINDING), claire = false; g.bindFramebuffer(g.READ_FRAMEBUFFER, null);
    for (k = 1; k < 12 && !claire; k++) { g.readPixels(Math.floor(w * k / 12), Math.floor(h * (k * 5 % 12) / 12), 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); claire = p[0] + p[1] + p[2] > 12; }
    g.bindFramebuffer(g.READ_FRAMEBUFFER, avant); return !claire;
  }
  function surveiller(n) {
    var trou = n - vueA; if (!vueA) controle = n + 8000; if (vueA && trou > 5000) { absence = 0; clearTimeout(partie.t); controle = n + 1200; noires = 0; }
    vueA = n; if (n < controle || libere || confie()) return;
    controle = n + (app().state === 'play' ? 60000 : 20000);
    if (noire()) { controle = n + 900; if (++noires >= 4) { T.noire = T.enVue = true; rouvrir(true); } } else noires = 0;
  }

  // ---------- Page « cachée » : des TV le disent à tort, et le jeu se mettait en pause sans son.
  fixer(document, 'hidden', function () { return false; }); fixer(document, 'visibilityState', function () { return 'visible'; });
  function verifier() { var n = T.images; setTimeout(function () { var a = app(); if (a && T.images - n < 3) { T.absent = true; a.input.lostFocus(); if (!absence) partie(); } }, 1000); if (vraimentCachee()) partie(); else { absence = 0; clearTimeout(partie.t); } }
  document.addEventListener('visibilitychange', function (e) { e.stopImmediatePropagation(); verifier(); }, true);
  window.addEventListener('blur', function (e) { if (e.target !== window) return; e.stopImmediatePropagation(); var a = app(); if (a) { if (performance.now() - dernierPad < 800 && a.state === 'play') a.pause(); else a.input.clear(); } verifier(); }, true);

  // ---------- Écran tactile annoncé à tort par la télé : pas de boutons à l'écran.
  fixer(navigator, 'maxTouchPoints', function () { return 0; });
  var mm = window.matchMedia.bind(window); window.matchMedia = function (x) { return mm(/pointer:\s*coarse/.test(x) ? 'not all' : x); };

  // ---------- Boîte noire : ce qui se passe juste avant une sortie. Au démarrage suivant, le menu Pause l'écrit en petit.
  var TRACE = 'footgame.trace', avantSortie = lire(TRACE) || [], trace = [];
  function noter(quoi) { trace.push([Date.now(), quoi]); if (trace.length > 8) trace.shift(); ecrire(TRACE, trace); }
  function derniereSortie() { var n = avantSortie.length; if (!n) return ''; var fin = avantSortie[n - 1][0]; return avantSortie.filter(function (e) { return fin - e[0] < 4000; }).map(function (e) { return e[1]; }).slice(-5).join(' > '); }
  window.addEventListener('keydown', function (e) { if (!relais && !/^Arrow/.test(e.key || '') && e.keyCode !== 13 && !e.repeat) noter('touche ' + e.keyCode); }, true);
  window.addEventListener('pagehide', function () { noter('page quittée'); }); document.addEventListener('freeze', function () { noter('page gelée'); });
  // Certaines touches « Retour » de la télé ne passent pas par la page : le navigateur recule, et le jeu disparaît. On lui donne une page de réserve.
  function reserve() { try { history.pushState({ footgame: 1 }, ''); } catch (e) { /* refusé */ } }
  reserve(); window.addEventListener('popstate', function () { noter('retour navigateur'); reserve(); var a = app(); if (a && a.state === 'play') a.pause(); });

  // ---------- Télécommande : la TV n'envoie que des numéros. OK valide et passe le ballon.
  var TOUCHES = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'KeyK', 8: 'Escape', 27: 'Escape', 461: 'Escape', 10009: 'Escape', 166: 'Escape', 19: 'Escape', 179: 'Escape', 415: 'Escape', 10252: 'Escape', 427: 'KeyL', 33: 'KeyL', 428: 'Semicolon', 34: 'Semicolon' };
  var RETOUR = { 8: 1, 27: 1, 461: 1, 10009: 1, 166: 1 }, bas = {}, relais = false;
  // Sur la Hisense, le bouton X ouvre le menu de la télé avant même que le jeu le voie, et une page ne peut pas l'empêcher.
  // Le jeu ne s'en sert donc plus : centre, lob et tacle glissé passent sur L2 ; protéger et défendre de face, sur un clic du stick gauche.
  // Y fait sortir du jeu de la même façon : sa passe en profondeur et la sortie du gardien passent sur un clic du stick droit, et la pause sur Start ou Select.
  // Les aides à l'écran lisent la même table et changent avec elle. Un réglage guidé qui utilisait X ou Y suit la même règle.
  import('./js/input/manettes.js').then(function (m) { m.ORIGINE.lob.b = 6; m.ORIGINE.l2.b = 10; m.ORIGINE.skill.b = 11; T.sansX = T.sansY = true; });
  (function () { var r = lire(REGLAGES), P = r && r.manettes && r.manettes.profils, change = false; for (var id in P || {}) { var p = P[id]; if (p && p.lob && p.lob.b === 2) { p.lob = { b: 6 }; p.l2 = { b: 10 }; change = true; } if (p && p.skill && p.skill.b === 3) { p.skill = { b: 11 }; change = true; } } if (change) ecrire(REGLAGES, r); })();
  // Manette remise au format standard, comme dans Hudson Heat : la télé numérote ses boutons autrement (Android ou vieux modèles USB).
  var brutes = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : function () { return []; }, ANDROID = [0, 1, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14], PC = [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11];
  var faites = [], lueA = -1, liste = [], dernierPad = -1e9;
  function normale(g) {
    if (g.mapping === 'standard') return g;
    var f = faites[g.index], k, b;
    if (!f || f.id !== g.id) { f = faites[g.index] = { id: g.id, index: g.index, mapping: 'standard', connected: true, timestamp: 0, axes: [0, 0, 0, 0], buttons: [], repos: Array.prototype.slice.call(g.axes) }; for (k = 0; k < 17; k++) f.buttons.push({ pressed: false, touched: false, value: 0 }); }
    var plan = g.buttons.length >= 15 ? ANDROID : PC, x = g.axes, met = function (n, v) { b = f.buttons[n]; b.value = v; b.pressed = b.touched = v > 0.3; };
    for (k = 0; k < 12; k++) { b = g.buttons[plan[k]]; met(k, b ? b.value || (b.pressed ? 1 : 0) : 0); }
    var cx = 0, cy = 0;
    if (x.length === 10) { var n = Math.round((x[9] + 1) * 3.5), a = n * Math.PI / 4; if (n >= 0 && n <= 7) { cx = Math.round(Math.sin(a)); cy = Math.round(-Math.cos(a)); } } else if (x.length >= 8) { cx = x[6]; cy = x[7]; }
    if (g.buttons.length >= 19) { cx = cx || (g.buttons[18] && g.buttons[18].pressed ? 1 : 0) - (g.buttons[17] && g.buttons[17].pressed ? 1 : 0); }
    met(12, cy < -0.5 ? 1 : 0); met(13, cy > 0.5 ? 1 : 0); met(14, cx < -0.5 ? 1 : 0); met(15, cx > 0.5 ? 1 : 0);
    var gach = f.repos[2] < -0.8 && f.repos[5] < -0.8;                                     // axes 2 et 5 au repos à -1 : ce sont les gâchettes
    f.axes[0] = x[0] || 0; f.axes[1] = x[1] || 0; f.axes[2] = (gach ? x[3] : x[2]) || 0; f.axes[3] = (gach ? x[4] : x.length === 6 || x.length === 8 || x.length === 10 ? x[5] : x[3]) || 0;
    if (gach) { met(6, Math.max(f.buttons[6].value, (x[2] + 1) / 2)); met(7, Math.max(f.buttons[7].value, (x[5] + 1) / 2)); }
    f.timestamp = g.timestamp; f.vibrationActuator = g.vibrationActuator; f.origine = (g.mapping || 'inconnue') + ' ' + g.buttons.length + 'b' + x.length + 'a';
    return f;
  }
  function manettes() {
    var t = performance.now(); if (t - lueA < 4) return liste;
    lueA = t; liste = [];
    try { Array.prototype.forEach.call(brutes(), function (g) { if (g && g.connected !== false) liste.push(normale(g)); }); } catch (e) { /* accès refusé */ }
    liste.forEach(function (g) { for (var k = 0; k < g.buttons.length; k++) if (g.buttons[k].pressed) T.bouton = k; });
    if (liste.some(function (g) { return g.buttons.some(function (b) { return b.pressed; }) || Math.abs(g.axes[0]) > 0.4 || Math.abs(g.axes[1]) > 0.4; })) dernierPad = t;
    return liste;
  }
  // La pause s'ouvre alors que l'enfant court : le stick poussé descendait jusqu'à « Quitter », et la passe suivante arrêtait le match.
  // La manette est donc ignorée à l'ouverture de la pause, jusqu'à ce qu'elle soit lâchée ; et « Quitter » ou « Recommencer » demandent un second appui.
  var etatVu = '', garde = 0, lache = 0;
  function relachee(g) { return Math.abs(g.axes[0] || 0) < 0.35 && Math.abs(g.axes[1] || 0) < 0.35 && !g.buttons.some(function (b) { return b.pressed; }); }
  function gardee(L) {
    var a = app(), t = performance.now(), e = a ? a.state : '';
    if (e === 'pause' && etatVu !== 'pause') { garde = t; lache = 0; } etatVu = e;
    if (e !== 'pause' || confie()) garde = 0;      // footgame-v8 a sa propre protection, avec une vraie question « Quitter le match ? »
    if (!garde) return false;
    if (L.every(relachee)) { lache = lache || t; if (t - lache > 120 && t - garde > 350) garde = 0; } else lache = 0;
    return garde > 0;
  }
  function neutre(g) { return { id: g.id, index: g.index, mapping: g.mapping, connected: true, timestamp: g.timestamp, axes: [0, 0, 0, 0], buttons: g.buttons.map(function (b, k) { return k === 9 ? b : { pressed: false, touched: false, value: 0 }; })      // Start reste actif : il rouvre le match aussitôt
     , vibrationActuator: g.vibrationActuator }; }
  function deuxFois(a, nom, mot) { var vrai = a[nom], fois = -1e9; a[nom] = function () { var t = performance.now(); if (a.state === 'pause' && t - fois > 5000) { fois = t; a.avis('Appuyez encore une fois sur « ' + mot + ' » pour arrêter ce match.', 4); return; } fois = -1e9; if (a.avisEl) a.avisEl.hidden = true; return vrai.apply(a, arguments); }; }
  try { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: function () { var L = [null, null, null, null], M = manettes(), g = gardee(M); M.forEach(function (x) { L[x.index] = g ? neutre(x) : x; }); return L; } }); } catch (e) { /* lecture directe */ }
  // La télé envoie aussi une touche de télécommande pour chaque bouton de la manette : cette copie est ignorée.
  function touchee() { manettes(); return performance.now() - dernierPad < 1200; }
  function envoyer(type, code, repete) { relais = true; try { window.dispatchEvent(new KeyboardEvent(type, { code: code, key: code, repeat: repete, bubbles: true, cancelable: true })); } finally { relais = false; } }
  function touche(e) {
    if (relais) return;
    derniereTouche = performance.now();
    if (e.type === 'keydown') T.touche = e.keyCode + (e.key && e.key !== 'Unidentified' ? ' ' + e.key : '');
    var code = TOUCHES[e.keyCode]; if (!code) { if (!/^(Key|Digit|Shift|Space|Tab|Numpad|F\d|Semicolon)/.test(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    e.preventDefault(); e.stopImmediatePropagation(); son();
    var n = e.keyCode, b = bas[n];
    if (e.type === 'keyup') { if (b) b.fin = setTimeout(function () { clearTimeout(b.attente); delete bas[n]; if (b.partie) envoyer('keyup', code, false); else if (!touchee()) { partir(n, code, b); setTimeout(function () { envoyer('keyup', code, false); }, 60); } }, 45); return; }
    if (b) { clearTimeout(b.fin); if (b.partie) envoyer('keydown', code, true); return; }                    // rafale de la télécommande : la touche est restée tenue
    if (touchee()) return;
    b = bas[n] = { partie: false };
    if (manettes().length) b.attente = setTimeout(function () { if (touchee()) delete bas[n]; else partir(n, code, b); }, 90); else partir(n, code, b);
  }
  function partir(n, code, b) {
    var a = app(); if (RETOUR[n] && a && a.state === 'menu' && a.menus.spec && !a.menus.spec.onBack) { quitter(a); return; }
    b.partie = true; envoyer('keydown', code, false);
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
    requestAnimationFrame(image); T.images++; manettes();
    if (liste.length && t - dernierPad < 100) son();
    var tenu = function (k) { return liste.some(function (g) { return g.buttons[k] && g.buttons[k].pressed; }); }, sel = tenu(8), y3 = tenu(3), x3 = tenu(2), ax = app();
    // Select met en pause pendant un match ; à l'entraînement, il garde son rôle : recommencer l'atelier.
    if (sel && !T.sel && ax && (ax.state === 'play' || ax.state === 'pause') && !(ax.match && ax.match.atelier)) { envoyer('keydown', 'Escape', false); envoyer('keyup', 'Escape', false); } T.sel = sel;
    if (y3 && !T.y3) { noter('Y'); if (ax && ax.sauverMatch) try { ax.sauverMatch(); } catch (e) { /* sauvegarde impossible */ } } T.y3 = y3;
    if (x3 && !T.x3) noter('X'); T.x3 = x3;
    if (T.absent) { T.absent = false; var a = app(); if (a) a.audio.unlock(); }
    mesurer(t);
    var x = app(); if (x && x.state === 'play' && !T.dit) { T.dit = true; x.avis('Pause : Start ou Select, ou Retour sur la télécommande', 8); }
    if (t - dernier > 1000) { dernier = t; if (q.get('fps') === '1') afficher(); if (x) signer(x.state === 'pause'); }
  }
  // En pause, une petite ligne en bas dit la version et l'image choisie : de quoi répondre à « quelle image avez-vous ? » sans adresse spéciale.
  var signe = null;
  function signer(oui) { if (!signe) { if (!oui) return; signe = document.createElement('div'); signe.id = 'tele-signe'; document.body.appendChild(signe); } signe.hidden = !oui; var av = app().avisEl; if (oui && av && /^Pause : /.test(av.textContent)) av.hidden = true;      // le conseil a servi, et il couvrirait la ligne
    if (oui) signe.innerHTML = '<b>' + VERSION + ' · image ' + T.niveau + ' sur 6' + (T.manuel ? ', à la main' : '') + '</b><br>' + (resume() ? 'images/s et calcul : ' + resume() + '<br>' : '') + (depart.leger ? 'démarrage léger ' + depart.leger + '<br>' : '') + puce(app()).replace(/ANGLE \(|\)|,? ?(OpenGL ES|Unspecified).*/g, '').replace(/</g, '') + (derniereSortie() ? '<br>avant la dernière sortie : ' + derniereSortie().replace(/</g, '') : ''); }
  function puce(a) { if (!T.gpu && a) { var gl = a.renderer.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); T.gpu = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60); } return T.gpu || ''; }
  function afficher() {
    if (!info) { info = document.createElement('div'); info.id = 'tele-info'; document.body.appendChild(info); }
    var a = app(), p = PALIERS[T.niveau], g = manettes()[0];
    info.textContent = Math.round(T.fps) + ' images/s · image ' + T.niveau + ' (' + p.q + (p.d ? ', joueurs détaillés' : '') + ', ' + Math.round(p.r * 100) + ' %)' + (T.essai ? ' · réglage' : T.manuel ? ' · à la main' : '')
      + ' · son ' + (T.ctx ? T.ctx.state : 'pas démarré') + ' · calcul ' + (T.calcul || 0).toFixed(0) + ' ms' + (T.demi ? ' · une image sur deux' : '') + ' · pelouse ' + (T.pelouse || '-') + (depart.leger ? ' · démarrage léger ' + depart.leger : '') + ' · manette ' + (g ? (g.id || '?').slice(0, 30) + ' [' + (g.origine || g.mapping) + ']' : 'aucune') + ' · dernier bouton ' + (T.bouton === undefined ? '-' : (['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'Select', 'Start', 'stick gauche', 'stick droit', 'haut', 'bas', 'gauche', 'droite', 'Home'][T.bouton] || T.bouton)) + ' · dernière touche ' + (T.touche || '-') + ' · ' + puce(a) + ' · ' + innerWidth + '×' + innerHeight + ' · ' + VERSION + (a ? '' : ' · chargement');
  }
  requestAnimationFrame(image);
})();
