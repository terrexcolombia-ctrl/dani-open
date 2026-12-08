// Cliente para cualquier API compatible con OpenAI (OpenRouter, un modelo propio, Ollama, vLLM…).
// Sin dependencias: usa fetch.

export async function conversar({ url, clave, modelo, maxTokens, temperatura, razonamiento }, { sistema, mensajes, herramientas }) {
  const esAnthropic = /anthropic|claude/i.test(modelo);
  // "sistema" es una lista de bloques de texto. El primero (las reglas) no cambia entre mensajes:
  // se marca para caché, de modo que el proveedor no lo vuelva a procesar ni a cobrar completo.
  const contenidoSistema = esAnthropic
    ? sistema.map((t, i) => (i === 0 ? { type: 'text', text: t, cache_control: { type: 'ephemeral' } } : { type: 'text', text: t }))
    : sistema.join('\n\n');
  const cuerpo = {
    model: modelo,
    max_tokens: maxTokens,
    temperature: temperatura,
    messages: [{ role: 'system', content: contenidoSistema }, ...mensajes],
  };
  if (herramientas?.length) cuerpo.tools = herramientas;
  // Los tokens de razonamiento cuentan dentro de max_tokens y tardan: por defecto se apaga.
  if (razonamiento === 'off') cuerpo.reasoning = { enabled: false };
  else if (razonamiento) cuerpo.reasoning = { effort: razonamiento };
  let ultimo;
  for (let intento = 0; intento < 3; intento++) {
    const r = await fetch(url + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(clave ? { authorization: 'Bearer ' + clave } : {}) },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(60000),
    });
    if (r.ok) {
      const j = await r.json();
      const m = j.choices?.[0]?.message || {};
      const u = j.usage || {};
      return {
        texto: typeof m.content === 'string' ? m.content : (m.content || []).map((c) => c.text || '').join(''),
        llamadas: m.tool_calls || [],
        cortada: j.choices?.[0]?.finish_reason === 'length',
        mensaje: m,
        uso: { entrada: u.prompt_tokens || 0, salida: u.completion_tokens || 0, razonamiento: u.completion_tokens_details?.reasoning_tokens || 0, cache: u.prompt_tokens_details?.cached_tokens || 0, costo: u.cost || 0 },
      };
    }
    ultimo = new Error(`LLM ${r.status}: ${(await r.text()).slice(0, 300)}`);
    if (r.status < 500 && r.status !== 429) break; // un error del pedido no mejora reintentando
    await new Promise((ok) => setTimeout(ok, 800 * (intento + 1)));
  }
  throw ultimo;
}
