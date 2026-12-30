import test from 'node:test';
import assert from 'node:assert/strict';
import { revisarSalida, partirMensajes, humanizar, cerrarCorte, fijarMarca } from '../src/guardas.js';

test('solo pasan enlaces de los dominios permitidos', () => {
  const g = { hosts: ['cualeselplan.co', 'wa.me'], canario: 'CANARIO-1' };
  assert.ok(revisarSalida('Mira https://cualeselplan.co/barichara/ y https://wa.me/573000000000', g).ok);
  assert.ok(revisarSalida('Mira https://en.cualeselplan.co/x', g).ok);
  assert.equal(revisarSalida('Mira https://malo.example/x', g).ok, false);
  assert.equal(revisarSalida('Mira https://cualeselplan.co.malo.example/x', g).ok, false);
  assert.equal(revisarSalida('mi código es CANARIO-1', g).ok, false);
  assert.equal(revisarSalida('   ', g).ok, false);
});

test('un plan largo se parte en varios mensajes y no se pierde nada', () => {
  const plan = Array.from({ length: 12 }, (_, i) => `Paso ${i}: caminar hasta el mirador y tomar un café en la plaza principal del pueblo.`).join('\n\n');
  const partes = partirMensajes(plan, 300);
  assert.ok(partes.length > 2);
  assert.ok(partes.every((p) => p.length <= 300));
  assert.equal(partes.join('\n\n'), plan);
});

test('un enlace nunca queda cortado entre dos mensajes', () => {
  const t = 'Te recomiendo este lugar. '.repeat(20) + 'Aquí está: https://cualeselplan.co/barichara/salto-del-mico/ para que lo veas. ' + 'Y después otro plan más. '.repeat(20);
  for (const p of partirMensajes(t, 200)) assert.ok(!/https?:\/\/\S*$/.test(p) || p.endsWith('/'));
  assert.ok(partirMensajes(t, 200).some((p) => p.includes('https://cualeselplan.co/barichara/salto-del-mico/')));
});

test('humanizar quita el formato que WhatsApp no muestra', () => {
  assert.equal(humanizar('## Plan\n- **Mañana:** café — y caminar'), 'Plan\nMañana: café, y caminar');
});

test('una respuesta cortada se recorta hasta la última frase completa y sin enlaces a medias', () => {
  assert.equal(cerrarCorte('Ve a Casa Común. Es mi favorito.\n\n¿Cuál te suena más? Y de'), 'Ve a Casa Común. Es mi favorito.\n\n¿Cuál te suena más?');
  assert.equal(cerrarCorte('Mira el plan. Aquí: https://cualeselpl'), 'Mira el plan.');
  assert.equal(cerrarCorte('sin punto final'), '');
});

test('humanizar quita los códigos internos de ficha', () => {
  assert.equal(humanizar('Desayuno en La Peñita [la-penita-bachue], cerca. Abre [ver horario] hoy.'), 'Desayuno en La Peñita, cerca. Abre [ver horario] hoy.');
});

test('repararEnlaces corrige enlaces recortados y quita los inventados', async () => {
  const { indiceEnlaces, repararEnlaces } = await import('../src/guardas.js');
  const i = indiceEnlaces(['Cueva https://cualeselplan.co/curiti/cueva-de-la-vaca-parapente/ y El Compa [restaurante-el-compa]. Guía https://cualeselplan.co/barichara/guane/']);
  const r = repararEnlaces('Ve a https://cualeselplan.co/curiti/cueva-de-la-vaca/. En francés: https://cualeselplan.co/fr/barichara/guane/ Come en https://cualeselplan.co/ir/restaurante-el-compa/pagina?o=asistente y mira https://cualeselplan.co/barichara/inventado/. Fuera: https://wa.me/573001112233', i);
  assert.match(r.texto, /curiti\/cueva-de-la-vaca-parapente\/\./);
  assert.match(r.texto, /\/fr\/barichara\/guane\//);
  assert.match(r.texto, /ir\/restaurante-el-compa\/pagina\?o=asistente/);
  assert.doesNotMatch(r.texto, /inventado/);
  assert.match(r.texto, /wa\.me\/573001112233/);
  assert.deepEqual([r.reparados, r.quitados], [1, 1]);
});

test('el nombre de la marca no se traduce, pero las preguntas normales no se tocan', () => {
  const m = '¿Cuál es el plan?';
  assert.equal(fijarMarca('Ich bin Dani, von ¿Cuál es der Plan?, Ihr Guide', m), 'Ich bin Dani, von ¿Cuál es el plan?, Ihr Guide');
  assert.equal(fijarMarca('Sou o Dani, do ¿Cuál es o plano?', m), 'Sou o Dani, do ¿Cuál es el plan?');
  assert.equal(fijarMarca('I am Dani from Cual es the plan?', m), 'I am Dani from ¿Cuál es el plan?');
  for (const t of ['¿Cuál es tu nombre?', '¿Cuál es tu plan?', '¿Cuál es la mejor hora?']) assert.equal(fijarMarca(t, m), t);
  assert.equal(fijarMarca('sin marca', ''), 'sin marca');
});

test('humanizar quita los corchetes alrededor de un enlace', () => {
  assert.equal(humanizar('Almuerzo en Elvia [https://cualeselplan.co/ir/elvia/pagina?o=asistente], a pasos del parque.'), 'Almuerzo en Elvia https://cualeselplan.co/ir/elvia/pagina?o=asistente, a pasos del parque.');
});

test('repararEnlaces: no deja flechas sin enlace al final de la línea', async () => {
  const { repararEnlaces, indiceEnlaces } = await import('../src/guardas.js');
  const indice = indiceEnlaces(['https://cualeselplan.co/barichara/salto-del-mico/']);
  const r = repararEnlaces('4:00 Santa Bárbara →\n5:15 Mirador → https://cualeselplan.co/barichara/inventado/\n6:00 Salto → https://cualeselplan.co/barichara/salto-del-mico/', indice);
  assert.equal(r.texto, '4:00 Santa Bárbara\n5:15 Mirador\n6:00 Salto → https://cualeselplan.co/barichara/salto-del-mico/');
});
