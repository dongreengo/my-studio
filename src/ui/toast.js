/* Petit message en bas de l'écran, avec un bouton d'action facultatif (ex. « Annuler »). */
import { h } from '../noyau/utils.js';

let minuteur;

export function toast(message, action) {
  let zone = document.getElementById('toast');
  if (!zone) {
    zone = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(zone);
  }
  zone.replaceChildren(h('span', {}, message));
  if (action) {
    zone.append(h('button', {
      type: 'button',
      onclick: () => { cacher(); action.fn(); },
    }, action.libelle));
  }
  zone.classList.add('visible');
  clearTimeout(minuteur);
  minuteur = setTimeout(cacher, action ? 6000 : 3000);
}

function cacher() { document.getElementById('toast')?.classList.remove('visible'); }
