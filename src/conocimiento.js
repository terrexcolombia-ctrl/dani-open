// Conocimiento del asistente: archivos Markdown en una carpeta.
//   nucleo/**.md      → reglas; van SIEMPRE en el prompt.
//   pueblos/<p>/**.md → datos de cada pueblo; solo se envía lo que la pregunta necesita.
//   cualquier otra carpeta → igual que pueblos, sin pueblo asociado (se llama "tema").
// Así el modelo lee unos pocos miles de tokens por mensaje en vez de todo el conocimiento.
import fs from 'node:fs';
import path from 'node:path';
import { normalizar, palabras, tokensAprox } from './texto.js';

const MAX_TROZO = 1400; // caracteres por trozo antes de partirlo

// Palabras que la gente usa → palabras que suelen estar en los títulos de las secciones.
const SINONIMOS = {
  comer: ['restaurante', 'almuerzo', 'cena', 'desayuno', 'comida', 'cafe', 'pizza', 'hambre', 'almorzar', 'cenar', 'desayunar', 'eat', 'food', 'restaurant', 'lunch', 'dinner', 'breakfast', 'manger', 'mangiare', 'pranzo', 'cena', 'ristorante', 'essen', 'mittagessen', 'abendessen', 'fruhstuck', 'almoco', 'jantar', 'comida', 'restaurante'],
  dormir: ['hotel', 'hostal', 'hospedaje', 'alojamiento', 'glamping', 'posada', 'quedarme', 'quedarnos', 'habitacion', 'sleep', 'stay', 'hostel', 'dormir', 'noche', 'albergo', 'dormire', 'alloggio', 'ubernachten', 'unterkunft', 'schlafen', 'pousada', 'hospedagem', 'quarto', 'hebergement'],
  hacer: ['plan', 'aventura', 'parapente', 'rafting', 'caminata', 'tour', 'actividad', 'visitar', 'conocer', 'ver', 'things', 'activities', 'hike', 'escursione', 'attivita', 'wandern', 'ausflug', 'aktivitaten', 'passeio', 'trilha', 'atividade', 'randonnee'],
  artesania: ['artesano', 'taller', 'tienda', 'comprar', 'regalo', 'souvenir', 'tejido', 'fique', 'papel', 'piedra', 'shop', 'craft', 'artigianato', 'negozio', 'handwerk', 'laden', 'geschenk', 'artesanato', 'loja', 'presente', 'artisanat'],
  transporte: ['bus', 'llegar', 'taxi', 'tuc', 'carro', 'ir', 'terminal', 'pasaje', 'como llego', 'transport', 'autobus', 'arrivare', 'anreise', 'onibus', 'chegar', 'navette', 'bahn', 'horario', 'salida', 'buseta', 'get to', 'how do i get', 'schedule', 'komme', 'fahren', 'fahrplan', 'come arrivo', 'orario', 'como chego', 'horario do onibus', 'comment aller', 'horaire'],
  evento: ['feria', 'fiesta', 'festival', 'concierto', 'evento', 'fecha', 'festa', 'fest', 'veranstaltung', 'evento', 'fete'],
  // «elado» también: mucha gente lo escribe sin h.
  helado: ['heladeria', 'helados', 'elado', 'gelato', 'ice cream', 'glace', 'speiseeis', 'sorvete', 'paleta'],
  noche: ['bar', 'rumba', 'cerveza', 'coctel', 'licor', 'trago', 'fiesta', 'birra', 'bier', 'kneipe', 'cerveja', 'biere'],
};

function listarMd(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listarMd(p));
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out.sort();
}

// Parte un Markdown en trozos por encabezado; los bloques largos se parten por párrafos o líneas.
export function trocear(md, origen) {
  const trozos = [];
  let ruta = [];
  let buf = [];
  const cerrar = () => {
    const cuerpo = buf.join('\n').trim();
    buf = [];
    if (!cuerpo) return;
    const titulo = ruta.filter(Boolean).join(' › ');
    for (const parte of partirLargo(cuerpo)) trozos.push({ origen, titulo, texto: parte });
  };
  for (const linea of md.split('\n')) {
    const m = linea.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      cerrar();
      const nivel = m[1].length;
      ruta = ruta.slice(0, nivel - 1);
      ruta[nivel - 1] = m[2].trim();
    } else buf.push(linea);
  }
  cerrar();
  return trozos;
}

function partirLargo(texto) {
  if (texto.length <= MAX_TROZO) return [texto];
  // Primero por párrafos; si un párrafo sigue siendo enorme (un directorio en líneas), por líneas.
  const unidades = [];
  for (const par of texto.split(/\n\s*\n/)) {
    if (par.length <= MAX_TROZO) unidades.push(par);
    else unidades.push(...par.split('\n'));
  }
  const out = [];
  let cur = '';
  for (const u of unidades) {
    if (cur && cur.length + u.length + 2 > MAX_TROZO) { out.push(cur); cur = ''; }
    cur = cur ? cur + '\n' + u : u;
  }
  if (cur) out.push(cur);
  return out;
}

export function cargarConocimiento(dir) {
  const nucleo = [];
  const trozos = [];
  const pueblos = new Map(); // slug → { nombre, alias[] }
  for (const archivo of listarMd(dir)) {
    const rel = path.relative(dir, archivo).split(path.sep);
    const md = fs.readFileSync(archivo, 'utf8');
    if (rel[0] === 'nucleo') { nucleo.push(md.trim()); continue; }
    const pueblo = rel[0] === 'pueblos' && rel.length > 2 ? rel[1] : null;
    // Primera línea opcional: <!-- activar: expresión regular -->. Si el mensaje coincide,
    // el archivo entero tiene prioridad (p. ej. reglas de venta cuando escribe el dueño de un hotel).
    const act = md.match(/^\s*<!--\s*activar:\s*(.+?)\s*-->/);
    const activar = act ? new RegExp(act[1], 'i') : null;
    if (pueblo && !pueblos.has(pueblo)) pueblos.set(pueblo, { nombre: pueblo.replace(/-/g, ' '), alias: [normalizar(pueblo.replace(/-/g, ' '))] });
    for (const t of trocear(md.replace(/^\s*<!--\s*activar:.*?-->\s*/, ''), rel.join('/'))) trozos.push({ ...t, pueblo, activar });
  }
  // Alias extra por pueblo: archivo opcional pueblos/<p>/_alias.txt (uno por línea), p. ej. "guane".
  for (const [slug, info] of pueblos) {
    const f = path.join(dir, 'pueblos', slug, '_alias.txt');
    if (fs.existsSync(f)) for (const a of fs.readFileSync(f, 'utf8').split('\n')) if (a.trim()) info.alias.push(normalizar(a.trim()));
  }
  // Índice: frecuencia de cada palabra por trozo e IDF global.
  const df = new Map();
  for (const t of trozos) {
    t.tf = new Map();
    for (const p of palabras(t.texto)) t.tf.set(p, (t.tf.get(p) || 0) + 1);
    t.tfTitulo = new Set(palabras(t.titulo));
    t.tokens = tokensAprox(t.titulo + t.texto) + 4;
    for (const p of new Set([...t.tf.keys(), ...t.tfTitulo])) df.set(p, (df.get(p) || 0) + 1);
  }
  const N = Math.max(trozos.length, 1);
  const idf = (p) => Math.log(1 + N / (1 + (df.get(p) || 0)));
  const textoNucleo = nucleo.join('\n\n');
  return { dir, nucleo: textoNucleo, tokensNucleo: tokensAprox(textoNucleo), trozos, pueblos, idf };
}

export function detectarPueblos(base, texto) {
  const n = ' ' + normalizar(texto).replace(/[^a-z0-9ñ]+/g, ' ') + ' ';
  const out = [];
  for (const [slug, info] of base.pueblos) if (info.alias.some((a) => n.includes(' ' + a + ' '))) out.push(slug);
  return out;
}

// Devuelve los trozos más útiles para la consulta, sin pasar del presupuesto de tokens.
//   consulta: el mensaje actual más algo del contexto reciente.
//   opciones.pueblos: pueblos activos en la conversación (dan prioridad).
export function buscar(base, consulta, { pueblos = [], presupuesto = 5000, pueblosPorDefecto = [], umbral = 0.3, minimo = 1500 } = {}) {
  const q = palabras(consulta);
  const extra = [];
  const nq = normalizar(consulta);
  for (const [clave, lista] of Object.entries(SINONIMOS)) {
    if (nq.includes(clave) || lista.some((s) => nq.includes(s))) extra.push(clave, ...lista.slice(0, 4));
  }
  const terminos = new Map();
  for (const p of q) terminos.set(p, 1);
  for (const p of extra.flatMap(palabras)) if (!terminos.has(p)) terminos.set(p, 0.5);

  const activos = new Set(pueblos.length ? pueblos : pueblosPorDefecto);
  const puntuados = [];
  for (const t of base.trozos) {
    let s = 0;
    for (const [p, peso] of terminos) {
      const tf = t.tf.get(p) || 0;
      if (tf) s += peso * base.idf(p) * (1 + Math.log(tf));
      if (t.tfTitulo.has(p)) s += peso * base.idf(p) * 1.5;
    }
    if (t.pueblo) {
      if (activos.has(t.pueblo)) s = s * 1.6 + 0.4; // el pueblo de la conversación manda
      else if (activos.size) s *= 0.35;
    }
    if (t.activar && t.activar.test(nq)) s = s * 2 + 50;
    if (s > 0) puntuados.push([s, t]);
  }
  puntuados.sort((a, b) => b[0] - a[0]);
  const elegidos = [];
  let usados = 0;
  const tope = puntuados.length ? puntuados[0][0] : 0;
  for (const [s, t] of puntuados) {
    // Lo que puntúa muy por debajo de lo mejor no ayuda: se deja fuera para que el modelo lea menos.
    if (s < 50 && s < tope * umbral && usados >= minimo) break;
    if (usados + t.tokens > presupuesto) continue;
    elegidos.push({ ...t, puntos: s });
    usados += t.tokens;
    if (usados > presupuesto * 0.95) break;
  }
  return { trozos: elegidos, tokens: usados };
}

// Texto listo para el prompt, agrupado por sección y en el orden del archivo original.
export function formatear(resultado, base) {
  const orden = new Map(base.trozos.map((t, i) => [t.texto, i]));
  const lista = [...resultado.trozos].sort((a, b) => orden.get(a.texto) - orden.get(b.texto));
  const out = [];
  let ultimo = null;
  for (const t of lista) {
    const cab = (t.pueblo ? `[${t.pueblo}] ` : '') + t.titulo;
    if (cab !== ultimo) { out.push(`\n### ${cab}`); ultimo = cab; }
    out.push(t.texto);
  }
  return out.join('\n').trim();
}
