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

// Si el modelo se quedó sin espacio a mitad de frase, se recorta hasta la última frase completa.
export function cerrarCorte(texto) {
  const t = String(texto).trimEnd();
  const m = t.match(/^[\s\S]*[.!?…](?=\s|$)/);
  let limpio = (m ? m[0] : '').trimEnd();
  // Un enlace que quedó al final sin cerrar puede estar incompleto: fuera.
  limpio = limpio.replace(/\s*https?:\/\/\S*$/, '').trimEnd();
  return limpio;
}

// Quita marcas de formato que WhatsApp no muestra bien.
export function humanizar(texto) {
  return String(texto)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[(https?:\/\/[^\]\s]+)\]/g, '$1') // enlaces entre corchetes: [https://…] → https://…
    .replace(/[ \t]*\[[a-z0-9]+(?:-[a-z0-9]+)+\]/g, '') // códigos internos de ficha, como [la-penita-bachue]
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\s*—\s*/g, ', ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Devuelve el nombre de la marca a su forma original si el modelo lo tradujo
// (p. ej. «¿Cuál es der Plan?» o «¿Cuál es o plano?» → «¿Cuál es el plan?»).
// Solo acepta un artículo extranjero en lugar del original y la última palabra con la misma raíz,
// para no tocar preguntas normales como «¿Cuál es tu nombre?».
const ARTICULOS = new Set(['el', 'la', 'the', 'der', 'die', 'das', 'le', 'il', 'lo', 'o', 'a', 'os', 'de', 'het']);
export function fijarMarca(texto, marca) {
  if (!marca) return texto;
  const n = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pal = marca.replace(/[¿?¡!]/g, '').trim().split(/\s+/);
  if (pal.length < 3) return texto;
  const abre = /^[¿¡]/.test(marca) ? marca[0] : '';
  const cierra = /[?!]$/.test(marca) ? marca.at(-1) : '';
  const grupos = pal.map(() => '(\\p{L}+)').join('\\s+');
  const re = new RegExp(`${abre ? abre + '?' : ''}${grupos}${cierra ? '\\' + cierra : ''}`, 'gu');
  return texto.replace(re, (todo, ...g) => {
    const dadas = g.slice(0, pal.length);
    const bien = dadas.every((w, i) => {
      const a = n(w), b = n(pal[i]);
      if (a === b) return true;
      if (i === pal.length - 1) return a.slice(0, 4) === b.slice(0, 4);
      return i >= 2 && ARTICULOS.has(a) && ARTICULOS.has(b);
    });
    return bien ? marca : todo;
  });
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

// Índice de enlaces y códigos de ficha que existen en el conocimiento. Sirve para no enviar enlaces inventados o recortados.
export function indiceEnlaces(textos) {
  const urls = new Set(); const codigos = new Set(); const hosts = new Set();
  for (const t of textos) {
    for (const u of String(t).match(/https?:\/\/[^\s<>()"'`]+/g) || []) {
      const c = clave(u); if (!c) continue;
      urls.add(c); hosts.add(c.split('/')[0]);
    }
    for (const m of String(t).matchAll(/\[([a-z0-9]+(?:-[a-z0-9]+)+)\]/g)) codigos.add(m[1]);
  }
  return { urls, codigos, hosts };
}

// Forma comparable de un enlace: sin protocolo, sin www, sin idioma (/en/, /fr/, /de/), sin parámetros ni barra final.
function clave(u) {
  const limpio = String(u).replace(/[.,;:!?)\]»]+$/, '');
  let x; try { x = new URL(limpio); } catch { return ''; }
  const ruta = x.pathname.replace(/^\/(en|fr|de)(?=\/|$)/, '').replace(/\/+$/, '');
  return x.hostname.replace(/^www\./, '').toLowerCase() + ruta.toLowerCase();
}

// Revisa cada enlace de la respuesta. Si no existe en el conocimiento, lo repara cuando hay una sola coincidencia
// (por ejemplo, el modelo recortó el final) y, si no, lo quita. Devuelve { texto, reparados, quitados }.
export function repararEnlaces(texto, indice) {
  let reparados = 0, quitados = 0;
  const salida = String(texto).replace(/https?:\/\/[^\s<>()"'`]+/g, (crudo) => {
    const cola = (crudo.match(/[.,;:!?)\]»]+$/) || [''])[0];
    const u = cola ? crudo.slice(0, -cola.length) : crudo;
    const c = clave(u);
    if (!c) return crudo;
    const [host, ...resto] = c.split('/');
    if (!indice.hosts.has(host) || !resto.length || indice.urls.has(c)) return crudo; // otro sitio, portada o enlace conocido
    const ir = c.match(/\/ir\/([a-z0-9-]+)(?:\/|$)/);
    if (ir && [...indice.codigos].some((k) => ir[1] === k || ir[1].endsWith('-' + k))) return crudo; // enlace armado con un código de ficha
    const candidatos = [...indice.urls].filter((k) => k.startsWith(c) && k.split('/').length === c.split('/').length);
    if (candidatos.length === 1) { reparados++; return 'https://' + candidatos[0] + '/' + cola; }
    quitados++; return cola.replace(/^[:,]\s*/, '');
  }).replace(/\(\s*\)/g, '').replace(/[ \t]*(?:→|->)[ \t]*(?=\n|$)/g, '').replace(/:\s*(?=\n|$)/g, '.').replace(/[ \t]{2,}/g, ' ');
  return { texto: salida, reparados, quitados };
}
