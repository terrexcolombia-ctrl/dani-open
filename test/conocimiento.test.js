import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { trocear, cargarConocimiento, buscar, detectarPueblos, formatear } from '../src/conocimiento.js';

function carpeta() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dani-'));
  const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), t); };
  w('nucleo/reglas.md', '# Reglas\nEres Dani. Propón siempre un plan.');
  w('pueblos/barichara/guia.md', '# Barichara\n## Comer\nRestaurante El Compa: almuerzo típico santandereano.\n## Dormir\nHotel Casa Azul: hotel boutique colonial.\n## Lugares\nSalto del Mico: mirador sin barandas.');
  w('pueblos/barichara/_alias.txt', 'guane\n');
  w('pueblos/san-gil/guia.md', '# San Gil\n## Comer\nRestaurante La Roca: carnes y almuerzo.\n## Aventura\nRafting en el río Fonce y parapente.');
  return d;
}

test('trocear conserva la ruta de encabezados y no pierde texto', () => {
  const t = trocear('# A\nuno\n## B\ndos\n### C\ntres\n## D\ncuatro', 'x.md');
  assert.deepEqual(t.map((x) => x.titulo), ['A', 'A › B', 'A › B › C', 'A › D']);
  assert.equal(t.map((x) => x.texto).join(' '), 'uno dos tres cuatro');
});

test('un bloque largo se parte sin perder líneas', () => {
  const lineas = Array.from({ length: 200 }, (_, i) => `Negocio ${i} · restaurante · calle ${i}`);
  const t = trocear('# Dir\n' + lineas.join('\n'), 'x.md');
  assert.ok(t.length > 1);
  assert.equal(t.map((x) => x.texto).join('\n').split('\n').length, 200);
});

test('las reglas van al núcleo y los pueblos se detectan con alias', () => {
  const b = cargarConocimiento(carpeta());
  assert.match(b.nucleo, /Propón siempre un plan/);
  assert.deepEqual(detectarPueblos(b, '¿Qué hay en San Gil?'), ['san-gil']);
  assert.deepEqual(detectarPueblos(b, 'voy para Guane mañana'), ['barichara']);
  assert.deepEqual(detectarPueblos(b, 'hola'), []);
});

test('la búsqueda trae el pueblo de la conversación y el tema preguntado', () => {
  const b = cargarConocimiento(carpeta());
  const r = buscar(b, '¿dónde puedo almorzar?', { pueblos: ['san-gil'], presupuesto: 60 });
  assert.equal(r.trozos[0].pueblo, 'san-gil');
  assert.match(r.trozos[0].texto, /La Roca/);
  const r2 = buscar(b, 'where can I sleep?', { pueblos: ['barichara'], presupuesto: 60 });
  assert.match(formatear(r2, b), /Casa Azul/);
});

test('la búsqueda respeta el presupuesto de tokens', () => {
  const b = cargarConocimiento(carpeta());
  const r = buscar(b, 'restaurante hotel mirador rafting', { presupuesto: 30 });
  assert.ok(r.tokens <= 30);
});
