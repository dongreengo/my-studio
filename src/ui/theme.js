/* Thème clair / sombre / automatique (suit le réglage du téléphone ou du PC). */
import * as depot from '../noyau/depot.js';
import { emettre } from '../noyau/bus.js';

export const THEMES = ['auto', 'clair', 'sombre'];
let actuel = 'auto';

export function themeActuel() { return actuel; }

export function appliquer(theme) {
  actuel = THEMES.includes(theme) ? theme : 'auto';
  const racine = document.documentElement;
  if (actuel === 'auto') racine.removeAttribute('data-theme');
  else racine.setAttribute('data-theme', actuel === 'sombre' ? 'dark' : 'light');
  // Couleur de la barre du téléphone : on la lit dans le CSS pour rester cohérent.
  requestAnimationFrame(() => {
    const fond = getComputedStyle(racine).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', fond || '#141213');
    window.MyStudioAndroid?.setDark?.(fond.toLowerCase() === '#141213');   // barres du téléphone (appli Android)
  });
  emettre('theme:change', actuel);
}

export async function demarrer() {
  appliquer(await depot.lirePref('theme', 'auto'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => actuel === 'auto' && appliquer('auto'));
}

export async function choisir(theme) {
  appliquer(theme);
  await depot.ecrirePref('theme', actuel);
}

/* Passe au thème suivant : auto → clair → sombre → auto. */
export function suivant() { return choisir(THEMES[(THEMES.indexOf(actuel) + 1) % THEMES.length]); }
