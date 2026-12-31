import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cargarConocimiento } from '../src/conocimiento.js';
import { abrirAlmacen } from '../src/almacen.js';
import { crearHerramientas } from '../src/herramientas.js';
import { crearAgente } from '../src/agente.js';

function montar(respuestas, extra = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dani-'));
  fs.mkdirSync(path.join(d, 'nucleo')); fs.writeFileSync(path.join(d, 'nucleo/r.md'), 'Eres Dani.');
  fs.mkdirSync(path.join(d, 'pueblos/barichara'), { recursive: true });
  fs.writeFileSync(path.join(d, 'pueblos/barichara/g.md'), '# Barichara\n## Comer\nRestaurante El Compa.\n');
  const config = { nombre: 'Dani', llm: {}, historial: 10, busqueda: { modo: 'busqueda', presupuesto: 500, pueblosPorDefecto: ['barichara'] }, alias: { avisarDueno: 'avisarEquipo' },
    guardas: { hosts: ['cualeselplan.co'], canario: 'CAN', maxMensaje: 900, mensajesPorMinuto: 5, respaldo: 'RESPALDO' }, ...extra };
  const almacen = abrirAlmacen(':memory:');
  const avisos = [];
  const herramientas = crearHerramientas({ almacen, config, avisarEquipo: async (t) => avisos.push(t) });
  const vistos = [];
  const llamar = async (_c, pedido) => { vistos.push(JSON.parse(JSON.stringify(pedido))); return { uso: { entrada: 10, salida: 5, cache: 0, costo: 0.001 }, llamadas: [], texto: '', ...respuestas.shift() }; };
  return { agente: crearAgente({ config, base: cargarConocimiento(d), almacen, herramientas, llamar }), almacen, avisos, vistos, herramientas };
}

test('responde, guarda el historial y envía solo el conocimiento relevante', async () => {
  const m = montar([{ texto: 'Almuerza en El Compa.' }, { texto: 'Claro.' }]);
  const r = await m.agente.responder('57300@s.whatsapp.net', '¿dónde almuerzo?');
  assert.deepEqual(r.mensajes, ['Almuerza en El Compa.']);
  assert.match(m.vistos[0].sistema[1], /El Compa/);
  await m.agente.responder('57300@s.whatsapp.net', 'gracias');
  assert.equal(m.vistos[1].mensajes.length, 3); // pregunta, respuesta, nuevo mensaje
});

test('ejecuta herramientas con alias y avisa al equipo', async () => {
  const llamada = { id: 'c1', function: { name: 'avisarDueno', arguments: JSON.stringify({ tipo: 'reserva', detalle: 'hotel para 2, sábado' }) } };
  const m = montar([{ texto: 'Ya le aviso al equipo.', llamadas: [llamada] }, { texto: 'Listo, el equipo te escribe por aquí.' }]);
  assert.deepEqual(m.herramientas.esquema.map((h) => h.function.name).sort(), ['avisarDueno', 'guardarContacto']);
  const r = await m.agente.responder('57300@s.whatsapp.net', 'quiero reservar hotel');
  assert.equal(r.mensajes[0], 'Listo, el equipo te escribe por aquí.');
  assert.equal(m.avisos.length, 1);
  assert.match(m.avisos[0], /hotel para 2/);
  assert.equal(m.almacen.resumen().avisosAbiertos.length, 1);
});

test('el aviso trae respuestas sugeridas y el asistente propone mientras tanto', async () => {
  const propuestas = ['El 31 hay misa a las 7 y pólvora en el parque → https://cualeselplan.co/barichara/', 'Les recomiendo cenar en El Compa y subir al mirador.'];
  const llamada = { id: 'c1', function: { name: 'avisarEquipo', arguments: JSON.stringify({ tipo: 'consulta', detalle: 'qué hay el 31', propuestas }) } };
  const m = montar([{ texto: '', llamadas: [llamada] }, { texto: 'Te propongo esto mientras confirmo.' }], { panel: { url: 'https://panel.example' } });
  await m.agente.responder('1554@lid', '¿qué hay el 31?');
  assert.match(m.avisos[0], /Aviso #1 de Dani · consulta/);
  assert.match(m.avisos[0], /1\. El 31 hay misa/);
  assert.match(m.avisos[0], /Responde 1 o 2/);
  assert.match(m.avisos[0], /panel\.example\/c\?id=1554%40lid/);
  assert.doesNotMatch(m.avisos[0], /wa\.me/); // un @lid no es un teléfono
  const devuelto = m.vistos[1].mensajes.at(-1).content;
  assert.match(devuelto, /propónle ya 2 o 3 opciones/);
  assert.deepEqual(m.almacen.avisoConPropuestas().propuestas, propuestas);
});

test('si el WhatsApp del equipo falla, el aviso queda y la persona no se entera', async () => {
  const llamada = { id: 'c1', function: { name: 'avisarEquipo', arguments: JSON.stringify({ tipo: 'consulta', detalle: 'helados', propuestas: ['a', 'b'] }) } };
  const m = montar([{ texto: '', llamadas: [llamada] }, { texto: 'ok' }]);
  const h = crearHerramientas({ almacen: m.almacen, config: { nombre: 'Dani' }, avisarEquipo: async () => { throw new Error('bad-request'); } });
  const r = await h.ejecutar('avisarEquipo', JSON.stringify({ tipo: 'consulta', detalle: 'helados', propuestas: ['a', 'b'] }), { persona: '9@lid' });
  assert.match(r, /^aviso guardado/);
  assert.doesNotMatch(r, /bad-request/);
  assert.equal(m.almacen.avisosDe('9@lid').length, 1);
});

test('el idioma lo decide el motor: un «Hello» no cambia el español', async () => {
  const m = montar([{ texto: 'Hola' }, { texto: 'Hi' }, { texto: 'ok' }]);
  await m.agente.responder('57310@s.whatsapp.net', 'Hello Dani, ¿qué planes hay para los niños?');
  assert.match(m.vistos[0].sistema[1], /IDIOMA: la persona escribe en español/);
  await m.agente.responder('57310@s.whatsapp.net', 'Where can we eat tonight with the kids?');
  assert.match(m.vistos[1].sistema[1], /escribe en inglés/);
  await m.agente.responder('57310@s.whatsapp.net', 'ok');
  assert.match(m.vistos[2].sistema[1], /escribe en inglés/); // sin señal clara, se mantiene
});

test('si el modelo solo llama la herramienta y luego calla, se conserva lo que ya dijo', async () => {
  const llamada = { id: 'c1', function: { name: 'guardarContacto', arguments: '{"nombre":"Ana"}' } };
  const m = montar([{ texto: 'Hola Ana, te armo el plan.', llamadas: [llamada] }, { texto: '' }]);
  const r = await m.agente.responder('57301@s.whatsapp.net', 'soy Ana');
  assert.equal(r.mensajes[0], 'Hola Ana, te armo el plan.');
  assert.equal(m.almacen.persona('57301@s.whatsapp.net').nombre, 'Ana');
});

test('bloquea enlaces ajenos y responde con el mensaje de respaldo', async () => {
  const m = montar([{ texto: 'Reserva en https://estafa.example/pago' }]);
  const r = await m.agente.responder('57302@s.whatsapp.net', 'dame un enlace');
  assert.deepEqual(r.mensajes, ['RESPALDO']);
  assert.equal(r.medida.bloqueada, true);
});

test('frena a quien manda demasiados mensajes por minuto', async () => {
  const m = montar(Array.from({ length: 10 }, () => ({ texto: 'ok' })));
  let vacias = 0;
  for (let i = 0; i < 8; i++) if (!(await m.agente.responder('57303@s.whatsapp.net', 'hola ' + i)).mensajes.length) vacias++;
  assert.equal(vacias, 3);
});

test('tras una herramienta conserva la propuesta completa y no el cierre flojo', async () => {
  const llamada = { id: 'c1', function: { name: 'guardarContacto', arguments: JSON.stringify({ notas: 'tiene un hostal' }) } };
  const plan = 'Aparecer en la guía es gratis. '.repeat(10).trim();
  const m = montar([{ texto: plan, llamadas: [llamada] }, { texto: 'Te lo guardé.' }]);
  const r = await m.agente.responder('57301@s.whatsapp.net', 'tengo un hostal');
  assert.equal(r.mensajes.join(' '), plan);
  assert.match(m.vistos[1].mensajes.at(-1).content, /respóndele completo/);
});

test('ahora: da fecha, hora y momento del día en Colombia', async () => {
  const { ahora } = await import('../src/agente.js');
  const t = ahora('America/Bogota', new Date('2026-12-30T20:40:00Z')); // 3:40 p. m. en Bogotá
  assert.match(t, /miércoles, 30 de diciembre de 2026/);
  assert.match(t, /3:40/);
  assert.match(t, /\(tarde\)/);
  assert.match(ahora('America/Bogota', new Date('2026-12-31T02:00:00Z')), /\(noche\)/);
});
