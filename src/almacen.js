// Almacén local en SQLite (incluido en Node, sin dependencias): personas, mensajes, contactos y avisos.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function abrirAlmacen(dir) {
  if (dir !== ':memory:') fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ':memory:' ? ':memory:' : path.join(dir, 'dani.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS personas (id TEXT PRIMARY KEY, nombre TEXT, notas TEXT, pueblos TEXT, idioma TEXT, creado INTEGER, visto INTEGER);
    CREATE TABLE IF NOT EXISTS mensajes (n INTEGER PRIMARY KEY AUTOINCREMENT, persona TEXT, rol TEXT, texto TEXT, ts INTEGER);
    CREATE INDEX IF NOT EXISTS mensajes_persona ON mensajes (persona, n);
    CREATE TABLE IF NOT EXISTS avisos (n INTEGER PRIMARY KEY AUTOINCREMENT, persona TEXT, tipo TEXT, detalle TEXT, ts INTEGER, cerrado INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS respuestas (n INTEGER PRIMARY KEY AUTOINCREMENT, persona TEXT, ts INTEGER, ms INTEGER, tokens_in INTEGER, tokens_out INTEGER, cache INTEGER, costo REAL, enlaces INTEGER, bloqueada INTEGER);
  `);
  const q = (sql) => db.prepare(sql);
  const ahora = () => Date.now();
  return {
    db,
    persona(id) {
      q('INSERT OR IGNORE INTO personas (id, creado, visto, pueblos) VALUES (?, ?, ?, ?)').run(id, ahora(), ahora(), '');
      q('UPDATE personas SET visto = ? WHERE id = ?').run(ahora(), id);
      return q('SELECT * FROM personas WHERE id = ?').get(id);
    },
    actualizarPersona(id, campos) {
      for (const [k, v] of Object.entries(campos)) {
        if (!['nombre', 'notas', 'pueblos', 'idioma'].includes(k) || v === undefined) continue;
        q(`UPDATE personas SET ${k} = ? WHERE id = ?`).run(String(v), id);
      }
    },
    guardarMensaje(persona, rol, texto) { q('INSERT INTO mensajes (persona, rol, texto, ts) VALUES (?, ?, ?, ?)').run(persona, rol, texto, ahora()); },
    historial(persona, n) { return q('SELECT rol, texto FROM (SELECT * FROM mensajes WHERE persona = ? ORDER BY n DESC LIMIT ?) ORDER BY n').all(persona, n); },
    recientes(persona, desdeMs) { return q('SELECT COUNT(*) AS c FROM mensajes WHERE persona = ? AND rol = ? AND ts > ?').get(persona, 'user', desdeMs).c; },
    aviso(persona, tipo, detalle) { q('INSERT INTO avisos (persona, tipo, detalle, ts) VALUES (?, ?, ?, ?)').run(persona, tipo, detalle, ahora()); },
    cerrarAviso(n) { q('UPDATE avisos SET cerrado = 1 WHERE n = ?').run(n); },
    medir(persona, m) { q('INSERT INTO respuestas (persona, ts, ms, tokens_in, tokens_out, cache, costo, enlaces, bloqueada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(persona, ahora(), m.ms || 0, m.tokensIn || 0, m.tokensOut || 0, m.cache || 0, m.costo || 0, m.enlaces || 0, m.bloqueada ? 1 : 0); },
    resumen(dias = 90) {
      const d = ahora() - dias * 864e5;
      return {
        personas: q('SELECT COUNT(DISTINCT persona) AS c FROM mensajes WHERE ts > ?').get(d).c,
        mensajes: q("SELECT COUNT(*) AS c FROM mensajes WHERE rol = 'user' AND ts > ?").get(d).c,
        respuestas: q('SELECT COUNT(*) AS c, AVG(ms) AS ms, SUM(costo) AS costo, SUM(tokens_in) AS tin, SUM(cache) AS cache, SUM(CASE WHEN enlaces > 0 THEN 1 ELSE 0 END) AS conEnlace, SUM(bloqueada) AS bloqueadas FROM respuestas WHERE ts > ?').get(d),
        avisosAbiertos: q('SELECT n, persona, tipo, detalle, ts FROM avisos WHERE cerrado = 0 ORDER BY n DESC LIMIT 50').all(),
      };
    },
  };
}
