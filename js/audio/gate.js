// Un seul ordre à la fois à un AudioContext : enchaîner suspend() et resume() sans attendre
// peut laisser Chromium en « running » avec une horloge figée, donc muet jusqu'à la fin.
export function audioGate(ctx) {
  let wanted = 'running', pending = false;
  const apply = () => {
    if (pending || ctx.state === wanted || ctx.state === 'closed') return;
    pending = true;
    (wanted === 'running' ? ctx.resume() : ctx.suspend()).catch(() => {}).finally(() => { pending = false; apply(); });
  };
  return {
    get paused() { return wanted === 'suspended'; },
    suspend(on) { wanted = on ? 'suspended' : 'running'; apply(); },
    // Depuis un geste de l'utilisateur : l'ordre part tout de suite (les mobiles l'exigent).
    // En pause, un geste (naviguer dans le menu) ne relance rien.
    unlock() { if (wanted === 'running' && ctx.state !== 'running') ctx.resume().then(apply, () => {}); },
  };
}
