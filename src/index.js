#!/usr/bin/env node
// Arranque: carga el conocimiento, abre el almacén, conecta WhatsApp y sirve el panel.
import { config } from './config.js';
import { cargarConocimiento } from './conocimiento.js';
import { abrirAlmacen } from './almacen.js';
import { crearHerramientas } from './herramientas.js';
import { crearAgente } from './agente.js';
import { iniciarPanel } from './panel.js';

const base = cargarConocimiento(config.conocimiento);
if (!base.nucleo) { console.error(`No hay reglas en ${config.conocimiento}/nucleo. Revisa CONOCIMIENTO_DIR.`); process.exit(1); }
if (!config.llm.clave && /openrouter/.test(config.llm.url)) { console.error('Falta LLM_API_KEY.'); process.exit(1); }
const almacen = abrirAlmacen(config.datos);
let wa = null;
const herramientas = crearHerramientas({
  almacen, config,
  avisarEquipo: async (texto) => { for (const n of config.equipo) await wa.enviar(n, texto); },
});
const agente = crearAgente({ config, base, almacen, herramientas });
console.log(`${config.nombre}: ${base.trozos.length} trozos de ${base.pueblos.size} pueblos; reglas de ~${base.tokensNucleo} tokens; modelo ${config.llm.modelo}.`);

if (config.whatsapp.activo) {
  const { iniciarWhatsApp } = await import('./whatsapp.js');
  wa = await iniciarWhatsApp({
    config,
    alRecibir: async (persona, texto) => {
      const { mensajes, medida } = await agente.responder(persona, texto);
      console.log(`[${new Date().toISOString()}] ${medida.ms} ms · ${medida.tokensIn} tokens (${medida.cache} en caché) · pueblos: ${(medida.pueblos || []).join(',') || '—'}`);
      return mensajes;
    },
  });
}
iniciarPanel({ config, almacen, estadoWhatsApp: () => wa?.estado, base });
process.on('unhandledRejection', (e) => console.error('[error]', e?.message || e));
