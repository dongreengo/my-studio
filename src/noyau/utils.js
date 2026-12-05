/* Petits outils partagés. */

/* Identifiant unique court, triable par date de création. */
export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* Création d'éléments DOM sans framework.
   h('button', {class: 'btn', onclick: fn}, 'Texte', autreElement) */
export function h(tag, attrs = {}, ...enfants) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // réservé à nos propres icônes SVG, jamais à du texte saisi
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const e of enfants.flat()) {
    if (e == null || e === false) continue;
    el.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return el;
}

/* Raccourci de sélection. */
export const $ = (sel, racine = document) => racine.querySelector(sel);

/* Retarde l'appel d'une fonction tant qu'on la rappelle (saisie, redimensionnement…). */
export function differer(fn, ms = 400) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* Dates et montants au format français. */
export function fmtDate(ts) {
  try { return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return ''; }
}
export function fmtPrix(n) {
  if (n == null || n === '' || isNaN(n)) return '—';
  return Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
}

/* Copie profonde de données simples (objets, tableaux, dates en nombre). */
export const cloner = (o) => (o == null ? o : structuredClone(o));
