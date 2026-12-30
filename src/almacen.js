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
    CREATE TABLE IF NOT EXISTS audios (n INTEGER PRIMARY KEY AUTOINCREMENT, persona TEXT, ts INTEGER, segundos INTEGER, ms INTEGER, costo REAL, ok INTEGER);
  `);
  // Columnas añadidas en la versión 0.3; en una base creada antes se agregan sin perder datos.
  const columnas = (tabla) => db.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name);
  if (!columnas('personas').includes('modo')) db.exec("ALTER TABLE personas ADD COLUMN modo TEXT DEFAULT 'asistente'; ALTER TABLE personas ADD COLUMN modo_hasta INTEGER DEFAULT 0;");
  if (!columnas('mensajes').includes('tipo')) db.exec("ALTER TABLE mensajes ADD COLUMN tipo TEXT DEFAULT 'texto';");
  // v0.3.4: respuestas sugeridas de cada aviso (JSON con 2 o 3 textos listos para mandar).
  if (!columnas('avisos').includes('propuestas')) db.exec("ALTER TABLE avisos ADD COLUMN propuestas TEXT DEFAULT '[]';");
  const leerPropuestas = (a) => a && { ...a, propuestas: (() => { try { return JSON.parse(a.propuestas || '[]'); } catch { return []; } })() };
  const q = (sql) => db.prepare(sql);
  const ahora = () => Date.now();
  return {
    db,
    persona(id) {
      q('INSERT OR IGNORE INTO personas (id, creado, visto, pueblos) VALUES (?, ?, ?, ?)').run(id, ahora(), ahora(), '');
      q('UPDATE personas SET visto = ? WHERE id = ?').run(ahora(), id);
      return q('SELECT * FROM personas WHERE id = ?').get(id);
    },
    // Solo lectura (para el panel): no marca a la persona como vista.
    ficha(id) { return q('SELECT * FROM personas WHERE id = ?').get(id); },
    actualizarPersona(id, campos) {
      for (const [k, v] of Object.entries(campos)) {
        if (!['nombre', 'notas', 'pueblos', 'idioma'].includes(k) || v === undefined) continue;
        q(`UPDATE personas SET ${k} = ? WHERE id = ?`).run(String(v), id);
      }
    },
    // tipo: texto, audio (nota de voz transcrita) o equipo (lo escribió una persona del equipo).
    guardarMensaje(persona, rol, texto, tipo = 'texto') { q('INSERT INTO mensajes (persona, rol, texto, ts, tipo) VALUES (?, ?, ?, ?, ?)').run(persona, rol, texto, ahora(), tipo); },
    // ¿Atiende una persona del equipo? Vence sola tras las horas configuradas (hasta = 0: sin vencimiento).
    atiendeEquipo(persona) {
      const p = q('SELECT modo, modo_hasta FROM personas WHERE id = ?').get(persona);
      if (!p || p.modo !== 'equipo') return false;
      if (p.modo_hasta && p.modo_hasta < ahora()) { q("UPDATE personas SET modo = 'asistente', modo_hasta = 0 WHERE id = ?").run(persona); return false; }
      return true;
    },
    ponerModo(persona, modo, horas = 0) {
      q('INSERT OR IGNORE INTO personas (id, creado, visto, pueblos) VALUES (?, ?, ?, ?)').run(persona, ahora(), ahora(), '');
      const hasta = modo === 'equipo' && horas > 0 ? ahora() + horas * 3600e3 : 0;
      q('UPDATE personas SET modo = ?, modo_hasta = ? WHERE id = ?').run(modo === 'equipo' ? 'equipo' : 'asistente', hasta, persona);
    },
    registrarAudio(persona, a) { q('INSERT INTO audios (persona, ts, segundos, ms, costo, ok) VALUES (?, ?, ?, ?, ?, ?)').run(persona, ahora(), a.segundos || 0, a.ms || 0, a.costo || 0, a.ok ? 1 : 0); },
    conversaciones(limite = 200) {
      return q(`SELECT p.id, p.nombre, p.modo, p.modo_hasta, p.creado, p.visto,
          (SELECT COUNT(*) FROM mensajes m WHERE m.persona = p.id AND m.rol = 'user') AS recibidos,
          (SELECT texto FROM mensajes m WHERE m.persona = p.id ORDER BY n DESC LIMIT 1) AS ultimo,
          (SELECT COUNT(*) FROM avisos a WHERE a.persona = p.id AND a.cerrado = 0) AS avisos
        FROM personas p WHERE EXISTS (SELECT 1 FROM mensajes m WHERE m.persona = p.id) ORDER BY p.visto DESC LIMIT ?`).all(limite);
    },
    mensajesDe(persona, limite = 400) { return q('SELECT rol, texto, ts, tipo FROM (SELECT * FROM mensajes WHERE persona = ? ORDER BY n DESC LIMIT ?) ORDER BY n').all(persona, limite); },
    avisosDe(persona) { return q('SELECT n, tipo, detalle, ts, cerrado, propuestas FROM avisos WHERE persona = ? ORDER BY n DESC').all(persona).map(leerPropuestas); },
    // Aviso abierto con respuestas sugeridas: el indicado (n) o el más reciente.
    avisoConPropuestas(n = 0) {
      const a = n ? q('SELECT * FROM avisos WHERE n = ?').get(n)
        : q("SELECT * FROM avisos WHERE cerrado = 0 AND propuestas NOT IN ('', '[]') ORDER BY n DESC LIMIT 1").get();
      return leerPropuestas(a);
    },
    historial(persona, n) { return q('SELECT rol, texto FROM (SELECT * FROM mensajes WHERE persona = ? ORDER BY n DESC LIMIT ?) ORDER BY n').all(persona, n); },
    recientes(persona, desdeMs) { return q('SELECT COUNT(*) AS c FROM mensajes WHERE persona = ? AND rol = ? AND ts > ?').get(persona, 'user', desdeMs).c; },
    aviso(persona, tipo, detalle, propuestas = []) {
      const lista = (Array.isArray(propuestas) ? propuestas : []).map((t) => String(t || '').trim()).filter(Boolean).slice(0, 3);
      return Number(q('INSERT INTO avisos (persona, tipo, detalle, ts, propuestas) VALUES (?, ?, ?, ?, ?)').run(persona, tipo, detalle, ahora(), JSON.stringify(lista)).lastInsertRowid);
    },
    cerrarAviso(n) { q('UPDATE avisos SET cerrado = 1 WHERE n = ?').run(n); },
    medir(persona, m) { q('INSERT INTO respuestas (persona, ts, ms, tokens_in, tokens_out, cache, costo, enlaces, bloqueada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(persona, ahora(), m.ms || 0, m.tokensIn || 0, m.tokensOut || 0, m.cache || 0, m.costo || 0, m.enlaces || 0, m.bloqueada ? 1 : 0); },
    resumen(dias = 90) {
      const d = ahora() - dias * 864e5;
      return {
        personas: q('SELECT COUNT(DISTINCT persona) AS c FROM mensajes WHERE ts > ?').get(d).c,
        mensajes: q("SELECT COUNT(*) AS c FROM mensajes WHERE rol = 'user' AND ts > ?").get(d).c,
        respuestas: q('SELECT COUNT(*) AS c, AVG(ms) AS ms, SUM(costo) AS costo, SUM(tokens_in) AS tin, SUM(cache) AS cache, SUM(CASE WHEN enlaces > 0 THEN 1 ELSE 0 END) AS conEnlace, SUM(bloqueada) AS bloqueadas FROM respuestas WHERE ts > ?').get(d),
        avisosAbiertos: q('SELECT n, persona, tipo, detalle, ts FROM avisos WHERE cerrado = 0 ORDER BY n DESC LIMIT 50').all(),
        // Conversaciones en las que el asistente mandó al menos un enlace (a un negocio o lugar).
        conversacionesConEnlace: q('SELECT COUNT(DISTINCT persona) AS c FROM respuestas WHERE enlaces > 0 AND ts > ?').get(d).c,
        audios: q('SELECT COUNT(*) AS c, SUM(ok) AS ok, SUM(costo) AS costo, AVG(ms) AS ms FROM audios WHERE ts > ?').get(d),
        mensajesEquipo: q("SELECT COUNT(*) AS c FROM mensajes WHERE tipo = 'equipo' AND ts > ?").get(d).c,
        porMes: q("SELECT strftime('%Y-%m', ts / 1000, 'unixepoch') AS mes, COUNT(DISTINCT persona) AS personas, SUM(CASE WHEN rol = 'user' THEN 1 ELSE 0 END) AS mensajes FROM mensajes WHERE ts > ? GROUP BY mes ORDER BY mes").all(d),
      };
    },
  };
}
