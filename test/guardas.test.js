import test from 'node:test';
import assert from 'node:assert/strict';
import { revisarSalida, partirMensajes, humanizar } from '../src/guardas.js';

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
