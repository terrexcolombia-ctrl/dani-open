#!/usr/bin/env node
// Parte un Markdown grande (un "prompt" de todo en uno) en la carpeta de conocimiento.
// Uso: node scripts/partir.js <archivo.md> <reglas.json> <carpeta-destino>
// reglas.json: [{ "titulo": "expresión regular sobre el encabezado", "a": "pueblos/san-gil/guia.md" }, ...]
// Cada bloque (encabezado de nivel 1 a 3 con su contenido) va al destino de la primera regla que
// coincida. Lo que no coincide con ninguna va a "nucleo/reglas.md" (siempre en el prompt).
import fs from 'node:fs';
import path from 'node:path';

const [, , entrada, reglasPath, destino] = process.argv;
if (!entrada || !reglasPath || !destino) { console.error('Uso: node scripts/partir.js <archivo.md> <reglas.json> <carpeta-destino>'); process.exit(1); }
const reglas = JSON.parse(fs.readFileSync(reglasPath, 'utf8')).map((r) => ({ re: new RegExp(r.titulo, 'i'), a: r.a }));
let md = fs.readFileSync(entrada, 'utf8');
md = md.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?-->/g, '');

const bloques = [];
let actual = { titulo: '', lineas: [] };
for (const linea of md.split('\n')) {
  if (/^#{1,3}\s+/.test(linea)) { bloques.push(actual); actual = { titulo: linea.replace(/^#+\s+/, ''), lineas: [linea] }; }
  else actual.lineas.push(linea);
}
bloques.push(actual);

const salida = new Map();
for (const b of bloques) {
  const cuerpo = b.lineas.join('\n').trim();
  if (!cuerpo) continue;
  const regla = reglas.find((r) => r.re.test(b.titulo));
  const a = regla ? regla.a : 'nucleo/reglas.md';
  if (a === '-') continue; // "-" descarta el bloque
  salida.set(a, (salida.get(a) || '') + cuerpo + '\n\n');
}
for (const [rel, texto] of salida) {
  const f = path.join(destino, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, texto.trim() + '\n');
  console.log(String(texto.length).padStart(8), rel);
}
