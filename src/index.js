#!/usr/bin/env node
// Arranque: carga el conocimiento, abre el almacén, conecta WhatsApp y sirve el panel.
import { config } from './config.js';
import { cargarConocimiento } from './conocimiento.js';
import { abrirAlmacen } from './almacen.js';
import { crearHerramientas } from './herramientas.js';
import { crearAgente } from './agente.js';
import { iniciarPanel } from './panel.js';
import { transcribir, verFoto } from './audio.js';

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

// Nombres de los pueblos con mayúscula inicial, como pista para entender las notas de voz.
const nombresPueblos = [...base.pueblos.values()].map((p) => p.nombre.replace(/(^|\s)\S/g, (l) => l.toUpperCase()));

if (config.whatsapp.activo) {
  const { iniciarWhatsApp } = await import('./whatsapp.js');
  wa = await iniciarWhatsApp({
    config,
    alRecibir: async (persona, texto) => {
      const { mensajes, medida } = await agente.responder(persona, texto);
      if (medida.equipo || medida.frenado) { console.log(`[${new Date().toISOString()}] ${medida.equipo ? 'lo atiende el equipo: no responde' : 'frenado por exceso de mensajes'}`); return mensajes; }
      console.log(`[${new Date().toISOString()}] ${medida.ms} ms · ${medida.tokensIn} tokens (${medida.cache} en caché) · pueblos: ${(medida.pueblos || []).join(',') || '—'}`);
      return mensajes;
    },
    // Alguien del equipo escribió a mano desde el teléfono vinculado: el asistente calla en ese chat.
    alEscribirEquipo: (persona, texto) => { agente.registrarEquipo(persona, texto); console.log(`[equipo] atiende ${persona.replace(/@.*/, '').slice(-4)}`); },
    transcribir: config.audio.activo ? (audio) => transcribir(config.llm, { modelo: config.audio.modelo, audio, pistas: nombresPueblos }) : null,
    alTranscribir: (persona, a) => almacen.registrarAudio(persona, a),
    verFoto: config.foto.activo ? (imagen, mime) => verFoto(config.llm, { modelo: config.foto.modelo, imagen, mime, pistas: nombresPueblos }) : null,
  });
}
iniciarPanel({
  config, almacen, base, estadoWhatsApp: () => wa?.estado,
  enviar: wa ? (persona, texto) => wa.enviar(persona, texto) : null,
  registrarEquipo: (persona, texto) => agente.registrarEquipo(persona, texto),
  avisarEquipo: wa ? async (texto) => { for (const n of config.equipo) await wa.enviar(n, texto); } : null,
});
process.on('unhandledRejection', (e) => console.error('[error]', e?.message || e));
