#!/usr/bin/env node
// Mide, sin llamar a ningún modelo, cuánto conocimiento se envía por pregunta y si trae lo esperado.
// Uso: node scripts/medir.js <carpeta-conocimiento> [preguntas.json]
// preguntas.json: [{ "q": "pregunta", "pueblos": ["barichara"], "espera": ["texto que debe aparecer"] }]
import fs from 'node:fs';
import { cargarConocimiento, buscar, formatear, detectarPueblos } from '../src/conocimiento.js';
import { normalizar } from '../src/texto.js';

const [, , dir, archivo] = process.argv;
if (!dir) { console.error('Uso: node scripts/medir.js <carpeta-conocimiento> [preguntas.json]'); process.exit(1); }
const base = cargarConocimiento(dir);
const total = base.tokensNucleo + base.trozos.reduce((a, t) => a + t.tokens, 0);
const presupuesto = Number(process.env.CONOCIMIENTO_TOKENS) || 5000;
const defecto = (process.env.PUEBLOS_POR_DEFECTO || '').split(',').filter(Boolean);
const preguntas = archivo ? JSON.parse(fs.readFileSync(archivo, 'utf8')) : [{ q: 'hola' }];
let ok = 0, n = 0, suma = 0, t0 = performance.now();
for (const p of preguntas) {
  const pueblos = p.pueblos || detectarPueblos(base, p.q);
  const r = buscar(base, p.q, { pueblos, presupuesto, pueblosPorDefecto: defecto });
  const texto = normalizar(formatear(r, base));
  const faltan = (p.espera || []).filter((e) => !texto.includes(normalizar(e)));
  const enviado = base.tokensNucleo + r.tokens;
  suma += enviado; n++;
  if (!faltan.length) ok++;
  console.log(`${faltan.length ? 'FALTA' : 'ok   '} ${String(enviado).padStart(6)} tokens  [${pueblos.join(',') || defecto.join(',') || '—'}]  ${p.q}${faltan.length ? '  → falta: ' + faltan.join(' | ') : ''}`);
}
const ms = (performance.now() - t0) / n;
console.log(`\nTodo el conocimiento: ${total} tokens. Reglas fijas: ${base.tokensNucleo}. Promedio enviado con búsqueda: ${Math.round(suma / n)} (${(total / (suma / n)).toFixed(1)} veces menos).`);
console.log(`Preguntas con todo lo esperado: ${ok} de ${n}. Búsqueda: ${ms.toFixed(1)} ms por pregunta.`);
process.exit(ok === n ? 0 : 2);
