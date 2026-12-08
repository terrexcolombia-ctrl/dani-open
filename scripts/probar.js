#!/usr/bin/env node
// Conversa con el asistente desde la terminal, sin WhatsApp. Sirve para probar reglas y conocimiento.
// Uso: node scripts/probar.js            (interactivo)
//      node scripts/probar.js "pregunta" (una sola respuesta, con tiempos)
import readline from 'node:readline';
import { config } from '../src/config.js';
import { cargarConocimiento } from '../src/conocimiento.js';
import { abrirAlmacen } from '../src/almacen.js';
import { crearHerramientas } from '../src/herramientas.js';
import { crearAgente } from '../src/agente.js';

const base = cargarConocimiento(config.conocimiento);
const almacen = abrirAlmacen(':memory:');
const herramientas = crearHerramientas({ almacen, config, avisarEquipo: async (t) => console.log('\n   [aviso al equipo]\n   ' + t.replace(/\n/g, '\n   ')) });
const agente = crearAgente({ config, base, almacen, herramientas });
const persona = 'prueba@terminal';

async function turno(texto) {
  const { mensajes, medida } = await agente.responder(persona, texto);
  for (const m of mensajes) console.log('\n' + config.nombre + ': ' + m);
  console.log(`\n   (${(medida.ms / 1000).toFixed(1)} s · ${medida.tokensIn} tokens de entrada, ${medida.cache} en caché · conocimiento ${medida.tokensConocimiento} · pueblos: ${(medida.pueblos || []).join(', ') || '—'})`);
}

if (process.argv[2]) { await turno(process.argv.slice(2).join(' ')); process.exit(0); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log(`Hablando con ${config.nombre} (${config.llm.modelo}). Escribe y pulsa Enter; "salir" para terminar.`);
const preguntar = () => rl.question('\nTú: ', async (t) => {
  if (t.trim().toLowerCase() === 'salir') return rl.close();
  try { await turno(t); } catch (e) { console.error('Error:', e.message); }
  preguntar();
});
preguntar();
