/* Couche IA unique : chaque fournisseur expose la même fonction
     generer({ prompt, images, schema, modele, cle, signal }) → texte (ou objet) de réponse.
   Les appels partent directement du navigateur vers le fournisseur, avec la clé de l'utilisateur
   (stockée uniquement sur l'appareil). Plus tard : un fournisseur « serveur » (IA intégrée, crédits). */

async function erreurHttp(rep, nom) {
  let detail = '';
  try { const j = await rep.json(); detail = j.error?.message || j.message || ''; } catch { /* corps illisible */ }
  if (rep.status === 401 || rep.status === 403) return new Error(`${nom} refuse la clé (vérifie-la dans Réglages). ${detail}`.trim());
  if (rep.status === 429) return new Error(`${nom} : trop de demandes ou crédit épuisé. Réessaie dans un moment. ${detail}`.trim());
  if (rep.status === 404) return new Error(`${nom} : modèle introuvable (change le nom du modèle dans Réglages). ${detail}`.trim());
  return new Error(`${nom} : erreur ${rep.status}. ${detail}`.trim());
}

/* ---------- Anthropic (Claude) ---------- */
const anthropic = {
  id: 'anthropic',
  nom: 'Claude (Anthropic)',
  modeleDefaut: 'claude-opus-5-5',
  aideCle: 'https://console.anthropic.com/settings/keys',
  async generer({ prompt, images = [], schema, modele, cle, signal }) {
    const contenu = [
      ...images.map((b64) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } })),
      { type: 'text', text: prompt },
    ];
    const corps = {
      model: modele || this.modeleDefaut,
      max_tokens: 4096,
      messages: [{ role: 'user', content: contenu }],
      output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
      fallbacks: 'default', // si le modèle est surchargé, l'API bascule seule sur un modèle de secours
    };
    const rep = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': cle,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true', // appel direct depuis le navigateur, clé de l'utilisateur
      },
      body: JSON.stringify(corps),
    });
    if (!rep.ok) throw await erreurHttp(rep, 'Claude');
    const j = await rep.json();
    if (j.stop_reason === 'refusal') throw new Error('Claude a refusé de rédiger cette annonce.');
    if (j.stop_reason === 'max_tokens') throw new Error('Réponse coupée (trop longue). Réessaie.');
    return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  },
};

/* ---------- Google Gemini ---------- */
const gemini = {
  id: 'gemini',
  nom: 'Gemini (Google)',
  modeleDefaut: 'gemini-3.8-flash',
  aideCle: 'https://aistudio.google.com/apikey',
  async generer({ prompt, images = [], modele, cle, signal }) {
    const m = encodeURIComponent(modele || this.modeleDefaut);
    const rep = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cle },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [...images.map((b64) => ({ inline_data: { mime_type: 'image/jpeg', data: b64 } })), { text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!rep.ok) throw await erreurHttp(rep, 'Gemini');
    const j = await rep.json();
    const c = j.candidates?.[0];
    if (!c) throw new Error(`Gemini n’a pas répondu${j.promptFeedback?.blockReason ? ` (bloqué : ${j.promptFeedback.blockReason})` : ''}.`);
    return (c.content?.parts || []).map((p) => p.text || '').join('');
  },
};

/* ---------- OpenAI (API Responses) ---------- */
const openai = {
  id: 'openai',
  nom: 'ChatGPT (OpenAI)',
  modeleDefaut: 'gpt-6.2-astra',
  aideCle: 'https://platform.openai.com/api-keys',
  async generer({ prompt, images = [], schema, modele, cle, signal }) {
    const rep = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cle}` },
      body: JSON.stringify({
        model: modele || this.modeleDefaut,
        input: [{ role: 'user', content: [
          ...images.map((b64) => ({ type: 'input_image', image_url: `data:image/jpeg;base64,${b64}` })),
          { type: 'input_text', text: prompt },
        ] }],
        ...(schema ? { text: { format: { type: 'json_schema', name: 'annonces', schema, strict: true } } } : {}),
      }),
    });
    if (!rep.ok) throw await erreurHttp(rep, 'OpenAI');
    const j = await rep.json();
    if (j.output_text) return j.output_text;
    const morceaux = (j.output || []).flatMap((o) => o.content || []);
    const refus = morceaux.find((c) => c.type === 'refusal');
    if (refus) throw new Error(`OpenAI a refusé : ${refus.refusal}`);
    return morceaux.filter((c) => c.type === 'output_text').map((c) => c.text).join('');
  },
};

/* ---------- Futur : IA intégrée via le serveur My Studio (comptes + crédits) ---------- */
const serveur = {
  id: 'serveur',
  nom: 'IA intégrée My Studio',
  bientot: true,
  async generer() { throw new Error('L’IA intégrée arrive dans une prochaine version.'); },
};

export const FOURNISSEURS = { anthropic, gemini, openai, serveur };
