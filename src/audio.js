// Notas de voz → texto. Usa un modelo que entiende audio a través de la misma API compatible
// con OpenAI que el chat (por ejemplo OpenRouter), así que no hace falta otra cuenta ni otra clave.
// WhatsApp manda las notas de voz en OGG con Opus.

const INSTRUCCION = 'Transcribe palabra por palabra lo que dice esta nota de voz, en el idioma en que se habla. ' +
  'Devuelve solo el texto, sin comillas, sin traducir y sin comentarios. Si no se entiende nada, devuelve exactamente: (inaudible)';

// pistas: nombres propios que probablemente se mencionen (pueblos, lugares) para que no los confunda.
export async function transcribir({ url, clave }, { modelo, audio, formato = 'ogg', pistas = [] }) {
  const t0 = Date.now();
  const ayuda = pistas.length ? ` Quien habla es un viajero en Colombia; puede nombrar lugares como: ${pistas.slice(0, 80).join(', ')}. Escríbelos así si los dice.` : '';
  const r = await fetch(url + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(clave ? { authorization: 'Bearer ' + clave } : {}) },
    body: JSON.stringify({
      model: modelo,
      temperature: 0,
      max_tokens: 1500,
      messages: [{ role: 'user', content: [
        { type: 'text', text: INSTRUCCION + ayuda },
        { type: 'input_audio', input_audio: { data: Buffer.from(audio).toString('base64'), format: formato } },
      ] }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`transcripción ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const c = j.choices?.[0]?.message?.content;
  const texto = (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('')).trim().replace(/^["«]|["»]$/g, '').trim();
  return { texto: /^\(?inaudible\)?$/i.test(texto) ? '' : texto, costo: j.usage?.cost || 0, ms: Date.now() - t0 };
}

// Fotos → descripción corta, con el mismo tipo de modelo y la misma API.
const INSTRUCCION_FOTO = 'Un viajero le mandó esta foto a una guía turística por WhatsApp. Describe en español, en una o dos frases, lo que se ve ' +
  '(lugar, comida, letrero, mapa, menú, persona, objeto). Si hay texto escrito, cópialo tal cual. No inventes nombres de lugares que no se lean o no sean evidentes.';

export async function verFoto({ url, clave }, { modelo, imagen, mime = 'image/jpeg', pistas = [] }) {
  const t0 = Date.now();
  const ayuda = pistas.length ? ` La foto puede ser de algún lugar de Santander, Colombia, como: ${pistas.slice(0, 80).join(', ')}.` : '';
  const r = await fetch(url + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(clave ? { authorization: 'Bearer ' + clave } : {}) },
    body: JSON.stringify({
      model: modelo, temperature: 0, max_tokens: 400,
      messages: [{ role: 'user', content: [
        { type: 'text', text: INSTRUCCION_FOTO + ayuda },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${Buffer.from(imagen).toString('base64')}` } },
      ] }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`foto ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const c = j.choices?.[0]?.message?.content;
  const texto = (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('')).trim();
  return { texto, costo: j.usage?.cost || 0, ms: Date.now() - t0 };
}
