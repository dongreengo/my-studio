/* Pont avec l'appli Android (WebView) : elle expose window.MyStudioAndroid.
   Dans un navigateur normal, android vaut null et tout passe par les fonctions du web. */
export const android = typeof window !== 'undefined' && window.MyStudioAndroid ? window.MyStudioAndroid : null;

export async function enBase64(blob) {
  const octets = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(bin);
}

/* Enregistre un fichier sur le téléphone (photos → Images/My Studio, le reste → Téléchargements/My Studio). */
export async function enregistrer(blob, nom) {
  return android.saveFile(nom, blob.type || 'application/octet-stream', await enBase64(blob));
}

/* Partage des fichiers + texte vers une autre appli. */
export async function partager(fichiers, texte = '', titre = '') {
  const liste = [];
  for (const f of fichiers) liste.push({ nom: f.name, type: f.type || 'image/jpeg', donnees: await enBase64(f) });
  if (!android.shareFiles(JSON.stringify(liste), texte, titre)) throw new Error('Le partage n’a pas marché.');
}

/* Photos reçues par « Partager › My Studio » depuis la galerie. */
export function prendrePhotosRecues() {
  const res = [];
  while (android && android.receivedCount() > 0) {
    const t = android.takeReceived();
    if (!t) break;
    const o = JSON.parse(t);
    const bin = atob(o.donnees);
    const octets = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
    res.push(new File([octets], o.nom || 'photo.jpg', { type: o.type || 'image/jpeg' }));
  }
  return res;
}
