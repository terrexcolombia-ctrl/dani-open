// Lo necesario para reemplazar al Dani actual: «lo atiendo yo», notas de voz, panel e idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cargarConocimiento, buscar } from '../src/conocimiento.js';
import { abrirAlmacen } from '../src/almacen.js';
import { crearHerramientas } from '../src/herramientas.js';
import { crearAgente, NOTA_DE_VOZ } from '../src/agente.js';
import { transcribir } from '../src/audio.js';
import { iniciarPanel } from '../src/panel.js';

function base() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dani-'));
  fs.mkdirSync(path.join(d, 'nucleo')); fs.writeFileSync(path.join(d, 'nucleo/r.md'), 'Eres Dani.');
  fs.mkdirSync(path.join(d, 'pueblos/barichara'), { recursive: true });
  fs.writeFileSync(path.join(d, 'pueblos/barichara/g.md'), '# Barichara\n## Comer\nRestaurante El Compa: almuerzo típico.\n## Dormir\nHotel Casa Azul: hotel colonial.\n## Lugares\nCamino Real: caminata de dos horas.');
  return cargarConocimiento(d);
}

function montar(respuestas = []) {
  const config = { nombre: 'Dani', llm: {}, historial: 10, humano: { horas: 12 }, busqueda: { modo: 'busqueda', presupuesto: 500, pueblosPorDefecto: ['barichara'] }, alias: {},
    guardas: { hosts: ['cualeselplan.co'], canario: 'CAN', maxMensaje: 900, mensajesPorMinuto: 5, respaldo: 'RESPALDO' }, panel: { usuario: 'admin', clave: 'secreta', puerto: 0 } };
  const almacen = abrirAlmacen(':memory:');
  const herramientas = crearHerramientas({ almacen, config, avisarEquipo: async () => {} });
  const vistos = [];
  const llamar = async (_c, pedido) => { vistos.push(pedido); return { uso: { entrada: 1, salida: 1, cache: 0, costo: 0 }, llamadas: [], texto: '', ...respuestas.shift() }; };
  const b = base();
  return { config, almacen, base: b, vistos, agente: crearAgente({ config, base: b, almacen, herramientas, llamar }) };
}

const P = '57300@s.whatsapp.net';

test('cuando el equipo escribe, el asistente calla en ese chat pero guarda lo que llega', async () => {
  const m = montar([{ texto: 'Hola, soy Dani.' }]);
  await m.agente.responder(P, 'hola');
  m.agente.registrarEquipo(P, 'Hola, le escribo yo para confirmar la reserva.');
  const r = await m.agente.responder(P, 'perfecto, gracias');
  assert.deepEqual(r.mensajes, []);
  assert.equal(r.medida.equipo, true);
  assert.equal(m.vistos.length, 1); // no se llamó al modelo
  const tipos = m.almacen.mensajesDe(P).map((x) => `${x.rol}:${x.tipo}`);
  assert.deepEqual(tipos, ['user:texto', 'assistant:texto', 'assistant:equipo', 'user:texto']);
  assert.equal(m.almacen.resumen(1).mensajesEquipo, 1);
});

test('el modo equipo vence solo y el asistente retoma con todo el historial', async () => {
  const m = montar([{ texto: 'Con gusto.' }]);
  m.agente.registrarEquipo(P, 'Le escribo yo.', 12);
  assert.equal(m.almacen.atiendeEquipo(P), true);
  m.almacen.db.prepare('UPDATE personas SET modo_hasta = ? WHERE id = ?').run(Date.now() - 1, P);
  const r = await m.agente.responder(P, '¿y para comer?');
  assert.deepEqual(r.mensajes, ['Con gusto.']);
  assert.ok(m.vistos[0].mensajes.some((x) => x.content === 'Le escribo yo.'));
});

test('devolver la conversación al asistente desde el panel', () => {
  const m = montar();
  m.almacen.ponerModo(P, 'equipo', 12);
  assert.equal(m.almacen.atiendeEquipo(P), true);
  m.almacen.ponerModo(P, 'asistente');
  assert.equal(m.almacen.atiendeEquipo(P), false);
});

test('una nota de voz transcrita se guarda como audio y el modelo sabe que fue audio', async () => {
  const m = montar([{ texto: 'Te recomiendo El Compa.' }]);
  await m.agente.responder(P, `${NOTA_DE_VOZ} dónde puedo almorzar`);
  assert.equal(m.almacen.mensajesDe(P)[0].tipo, 'audio');
  assert.match(m.vistos[0].sistema.join('\n'), /nota de voz|audio/i);
});

test('transcribir envía el audio en base64 y entiende la respuesta', async () => {
  const original = globalThis.fetch;
  let pedido;
  globalThis.fetch = async (url, op) => { pedido = { url, cuerpo: JSON.parse(op.body), auth: op.headers.authorization };
    return new Response(JSON.stringify({ choices: [{ message: { content: '"Hola, ¿dónde queda el Camino Real?"' } }], usage: { cost: 0.0004 } })); };
  try {
    const r = await transcribir({ url: 'https://x/api/v1', clave: 'k' }, { modelo: 'm', audio: Buffer.from('OggS') });
    assert.equal(pedido.url, 'https://x/api/v1/chat/completions');
    assert.equal(pedido.auth, 'Bearer k');
    assert.equal(pedido.cuerpo.messages[0].content[1].input_audio.data, Buffer.from('OggS').toString('base64'));
    assert.equal(r.texto, 'Hola, ¿dónde queda el Camino Real?');
    assert.equal(r.costo, 0.0004);
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '(inaudible)' } }] }));
    assert.equal((await transcribir({ url: 'u' }, { modelo: 'm', audio: Buffer.from('x') })).texto, '');
    globalThis.fetch = async () => new Response('caído', { status: 503 });
    await assert.rejects(transcribir({ url: 'u' }, { modelo: 'm', audio: Buffer.from('x') }), /503/);
  } finally { globalThis.fetch = original; }
});

test('la búsqueda entiende preguntas en italiano, alemán y portugués', () => {
  const b = base();
  const primero = (q) => buscar(b, q, { presupuesto: 60, minimo: 0, pueblosPorDefecto: ['barichara'] }).trozos[0]?.titulo || '';
  assert.match(primero('dove posso mangiare a pranzo?'), /Comer/);
  assert.match(primero('wo kann ich zu Mittagessen essen?'), /Comer/);
  assert.match(primero('onde posso almoçar?'), /Comer/);
  assert.match(primero('cerco un albergo per dormire'), /Dormir/);
  assert.match(primero('suche eine Unterkunft'), /Dormir/);
  assert.match(primero('procuro uma pousada'), /Dormir/);
});

test('panel: avisos externos con token propio', async () => {
  const m = montar([{ texto: 'ok' }]);
  m.config.avisos = { token: 'token-de-prueba-123456' };
  const avisos = [];
  const srv = iniciarPanel({ config: m.config, almacen: m.almacen, base: m.base, estadoWhatsApp: () => ({ conectado: true }), avisarEquipo: async (t) => avisos.push(t) });
  await new Promise((ok) => srv.once('listening', ok));
  const raiz = `http://127.0.0.1:${srv.address().port}`;
  const enviar = (token, cuerpo) => fetch(raiz + '/api/avisar', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  try {
    assert.equal((await enviar('otro-token-cualquiera-xx', { texto: 'hola' })).status, 401);
    assert.equal((await enviar('token-de-prueba-123456', { texto: '' })).status, 400);
    assert.equal(avisos.length, 0);
    const r = await (await enviar('token-de-prueba-123456', { tipo: 'calificacion', texto: 'Nueva calificación: 5 estrellas' })).json();
    assert.deepEqual(r, { ok: true, enviado: true });
    assert.deepEqual(avisos, ['Nueva calificación: 5 estrellas']);
    assert.equal(m.almacen.avisosDe('externo')[0].tipo, 'calificacion');
    m.config.avisos = { token: '' };
    assert.equal((await enviar('', { texto: 'hola' })).status, 401);
  } finally { srv.close(); }
});

test('panel: lista, conversación, «lo atiendo yo», responder y protección contra otros sitios', async () => {
  const m = montar([{ texto: 'Hola, soy Dani.' }]);
  await m.agente.responder(P, 'hola');
  m.almacen.aviso(P, 'reserva', 'hotel para 2');
  const enviados = [];
  const srv = iniciarPanel({ config: m.config, almacen: m.almacen, base: m.base, estadoWhatsApp: () => ({ conectado: true }),
    enviar: async (p, t) => enviados.push([p, t]), registrarEquipo: m.agente.registrarEquipo });
  await new Promise((ok) => srv.once('listening', ok));
  const raiz = `http://127.0.0.1:${srv.address().port}`;
  const auth = { authorization: 'Basic ' + Buffer.from('admin:secreta').toString('base64') };
  const post = (ruta, datos, extra = {}) => fetch(raiz + ruta, { method: 'POST', redirect: 'manual', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded', ...extra }, body: new URLSearchParams(datos) });
  try {
    assert.equal((await fetch(raiz + '/')).status, 401);
    assert.equal((await fetch(raiz + '/salud')).status, 200);
    const inicio = await (await fetch(raiz + '/', { headers: auth })).text();
    assert.match(inicio, /57300/);
    assert.match(inicio, /hotel para 2/);
    const conv = await (await fetch(raiz + '/c?id=' + encodeURIComponent(P), { headers: auth })).text();
    assert.match(conv, /Hola, soy Dani\./);
    assert.match(conv, /Lo atiendo yo/);

    assert.equal((await post('/c/responder', { id: P, texto: 'Le escribo yo' }, { origin: 'https://malo.example' })).status, 403);
    assert.equal(enviados.length, 0);

    assert.equal((await post('/c/responder', { id: P, texto: 'Le escribo yo' })).status, 303);
    assert.deepEqual(enviados, [[P, 'Le escribo yo']]);
    assert.equal(m.almacen.atiendeEquipo(P), true);

    await post('/c/modo', { id: P, modo: 'asistente' });
    assert.equal(m.almacen.atiendeEquipo(P), false);

    const n = m.almacen.avisosDe(P)[0].n;
    await post('/aviso/cerrar', { id: P, n });
    assert.equal(m.almacen.avisosDe(P)[0].cerrado, 1);

    const api = await (await fetch(raiz + '/api/mensajes?id=' + encodeURIComponent(P), { headers: auth })).json();
    assert.equal(api.mensajes.at(-1).tipo, 'equipo');

    // Respuesta sugerida: un clic la envía, queda en el historial, cierra el aviso y el asistente sigue.
    const n2 = m.almacen.aviso(P, 'consulta', 'qué hay el 31', ['Opción uno', 'Opción dos']);
    assert.match(await (await fetch(raiz + '/c?id=' + encodeURIComponent(P), { headers: auth })).text(), /Enviar 2/);
    assert.equal((await post('/c/sugerida', { id: P, n: n2, i: 1 })).status, 303);
    assert.deepEqual(enviados.at(-1), [P, 'Opción dos']);
    assert.equal(m.almacen.avisoConPropuestas(n2).cerrado, 1);
    assert.equal(m.almacen.atiendeEquipo(P), false);
    await post('/c/sugerida', { id: 'otra@lid', n: n2, i: 0 });
    assert.deepEqual(enviados.at(-1), [P, 'Opción dos']); // no se manda a quien no es del aviso
  } finally { srv.close(); }
});

test('verFoto manda la imagen como data URI y devuelve la descripción', async () => {
  const { verFoto } = await import('../src/audio.js');
  const original = globalThis.fetch;
  let cuerpo;
  globalThis.fetch = async (_u, op) => { cuerpo = JSON.parse(op.body); return new Response(JSON.stringify({ choices: [{ message: { content: 'Un cartel con horarios de buses.' } }], usage: { cost: 0.0003 } })); };
  try {
    const r = await verFoto({ url: 'u', clave: 'k' }, { modelo: 'm', imagen: Buffer.from('jpg'), mime: 'image/jpeg' });
    assert.match(cuerpo.messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/);
    assert.equal(r.texto, 'Un cartel con horarios de buses.');
  } finally { globalThis.fetch = original; }
});

test('una foto descrita se guarda como foto y el modelo sabe que fue una foto', async () => {
  const { FOTO } = await import('../src/agente.js');
  const m = montar([{ texto: 'Ese es el horario de Cotrasangil.' }]);
  await m.agente.responder(P, `${FOTO} Lo que se ve: un cartel de horarios de buses.`);
  assert.equal(m.almacen.mensajesDe(P)[0].tipo, 'foto');
  assert.match(m.vistos[0].sistema.join('\n'), /foto/);
});
