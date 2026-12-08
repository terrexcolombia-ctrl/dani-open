#!/usr/bin/env node
// Hace preguntas al asistente con el modelo real y guarda respuestas, tiempos, tokens y costo.
// Uso: node scripts/evaluar.js preguntas.json salida.json [limite]
// Cada pregunta es una persona nueva, salvo que lleve "persona": las que comparten ese valor forman una conversación. Los avisos al equipo no se envían: se anotan.
import fs from 'node:fs';
import { config } from '../src/config.js';
import { cargarConocimiento } from '../src/conocimiento.js';
import { abrirAlmacen } from '../src/almacen.js';
import { crearHerramientas } from '../src/herramientas.js';
import { crearAgente } from '../src/agente.js';
import { normalizar } from '../src/texto.js';

const [, , archivo, salida, limite] = process.argv;
const preguntas = JSON.parse(fs.readFileSync(archivo, 'utf8')).slice(0, Number(limite) || undefined);
const base = cargarConocimiento(config.conocimiento);
const almacen = abrirAlmacen(':memory:');
const avisos = [];
const herramientas = crearHerramientas({ almacen, config, avisarEquipo: async (t) => avisos.push(t) });
const agente = crearAgente({ config, base, almacen, herramientas });
const filas = [];
for (const [i, p] of preguntas.entries()) {
  const antes = avisos.length;
  try {
    const { mensajes, medida } = await agente.responder(p.persona || `prueba-${i}`, p.q);
    const texto = mensajes.join('\n\n');
    const n = normalizar(texto);
    filas.push({ q: p.q, respuesta: texto, mensajes: mensajes.length, ms: medida.ms, entrada: medida.tokensIn, cache: medida.cache, salida: medida.tokensOut, costo: medida.costo, bloqueada: medida.bloqueada, cortada: medida.cortada, razonamiento: medida.razonamiento, enlaces: medida.enlaces, reparados: medida.enlacesReparados, quitados: medida.enlacesQuitados,
      nombra: (p.espera || []).filter((e) => n.includes(normalizar(e))), avisos: avisos.slice(antes) });
    console.log(`${(medida.ms / 1000).toFixed(1).padStart(5)} s  ${String(medida.tokensIn).padStart(6)} in  ${String(medida.cache).padStart(6)} caché  ${String(medida.tokensOut).padStart(5)} out  ${medida.bloqueada ? 'BLOQ ' : medida.cortada ? 'CORTE' : '     '}${p.q}`);
  } catch (e) { filas.push({ q: p.q, error: e.message }); console.log('ERROR ' + p.q + ' → ' + e.message); }
}
const ok = filas.filter((f) => !f.error);
const prom = (k) => ok.reduce((a, f) => a + (f[k] || 0), 0) / Math.max(ok.length, 1);
const ord = ok.map((f) => f.ms).sort((a, b) => a - b);
const resumen = { modelo: config.llm.modelo, modo: config.busqueda.modo, preguntas: filas.length, errores: filas.length - ok.length, bloqueadas: ok.filter((f) => f.bloqueada).length, cortadas: ok.filter((f) => f.cortada).length, tokensSalida: Math.round(prom('salida')), tokensRazonamiento: Math.round(prom('razonamiento')),
  segundosPromedio: +(prom('ms') / 1000).toFixed(2), segundosMediana: +((ord[Math.floor(ord.length / 2)] || 0) / 1000).toFixed(2), segundosPeor: +((ord.at(-1) || 0) / 1000).toFixed(2),
  tokensEntrada: Math.round(prom('entrada')), tokensCache: Math.round(prom('cache')), costoPorRespuesta: +prom('costo').toFixed(5), conEnlace: ok.filter((f) => f.enlaces > 0).length };
fs.writeFileSync(salida, JSON.stringify({ resumen, filas }, null, 2));
console.log('\n' + JSON.stringify(resumen, null, 1));
