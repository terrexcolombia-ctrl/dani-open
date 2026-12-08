// Guardas: límites de entrada, enlaces permitidos, fuga de instrucciones y partido de mensajes.

export function limpiarEntrada(texto, max = 2000) {
  return String(texto || '').replace(/\u0000/g, '').trim().slice(0, max);
}

const RE_URL = /https?:\/\/[^\s<>()\]]+/gi;

export function enlaces(texto) { return String(texto).match(RE_URL) || []; }

// Revisa la respuesta antes de enviarla. No bloquea por largo: un plan completo se parte en varios mensajes.
export function revisarSalida(texto, { hosts = [], canario = '' } = {}) {
  if (!texto || !texto.trim()) return { ok: false, motivo: 'vacía' };
  if (canario && texto.includes(canario)) return { ok: false, motivo: 'fuga de instrucciones' };
  if (hosts.length) {
    for (const u of enlaces(texto)) {
      let host = '';
      try { host = new URL(u).hostname.toLowerCase(); } catch { return { ok: false, motivo: 'enlace mal formado' }; }
      const permitido = hosts.some((h) => host === h || host.endsWith('.' + h));
      if (!permitido) return { ok: false, motivo: `enlace no permitido: ${host}` };
    }
  }
  return { ok: true };
}

// Quita marcas de formato que WhatsApp no muestra bien.
export function humanizar(texto) {
  return String(texto)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\s*—\s*/g, ', ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Parte una respuesta larga en mensajes de WhatsApp sin cortar frases ni enlaces.
export function partirMensajes(texto, max = 900) {
  const partes = [];
  for (const bloque of String(texto).split(/\s*\|\|\|\s*/)) {
    let cur = '';
    for (const par of bloque.split(/\n\s*\n/)) {
      const piezas = par.length > max ? par.split(/(?<=[.!?…])\s+(?=[¡¿A-ZÁÉÍÓÚÑ0-9])/) : [par];
      for (const p of piezas) {
        const sep = piezas.length > 1 ? ' ' : '\n\n';
        if (cur && cur.length + p.length + sep.length > max) { partes.push(cur.trim()); cur = ''; }
        cur = cur ? cur + sep + p : p;
      }
      if (piezas.length > 1 && cur) { partes.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) partes.push(cur.trim());
  }
  return partes.filter(Boolean);
}
