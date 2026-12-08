// Panel mínimo: salud del servicio y cifras, protegido con usuario y clave.
import http from 'node:http';

export function iniciarPanel({ config, almacen, estadoWhatsApp, base }) {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/salud') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, whatsapp: !!estadoWhatsApp()?.conectado }));
    }
    const esperado = 'Basic ' + Buffer.from(`${config.panel.usuario}:${config.panel.clave}`).toString('base64');
    if (!config.panel.clave || req.headers.authorization !== esperado) {
      res.writeHead(401, { 'www-authenticate': 'Basic realm="panel"' });
      return res.end('Necesita usuario y clave (PANEL_USUARIO y PANEL_CLAVE).');
    }
    const dias = Number(url.searchParams.get('dias')) || 90;
    const r = almacen.resumen(dias);
    if (url.pathname === '/api/resumen') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r)); }
    const x = r.respuestas;
    const fila = (a, b) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`;
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(config.nombre)} · panel</title>
<style>body{font:17px/1.5 system-ui;max-width:760px;margin:30px auto;padding:0 16px}td{padding:6px 14px 6px 0;border-bottom:1px solid #eee}h2{margin-top:32px}</style>
<h1>${esc(config.nombre)}</h1><p>WhatsApp: <b>${estadoWhatsApp()?.conectado ? 'conectado' : 'sin conexión'}</b> · Conocimiento: ${base.trozos.length} trozos, ${base.pueblos.size} pueblos · últimos ${dias} días</p>
<table>${fila('Personas', r.personas)}${fila('Mensajes recibidos', r.mensajes)}${fila('Respuestas', x.c)}${fila('Tiempo medio de respuesta', x.ms ? (x.ms / 1000).toFixed(1) + ' s' : '—')}${fila('Respuestas con enlace', x.conEnlace || 0)}${fila('Respuestas bloqueadas por las guardas', x.bloqueadas || 0)}${fila('Costo de IA', '$' + (x.costo || 0).toFixed(2) + ' USD')}</table>
<h2>Avisos sin cerrar (${r.avisosAbiertos.length})</h2><table>${r.avisosAbiertos.map((a) => `<tr><td>${new Date(a.ts).toLocaleString('es-CO')}</td><td>${esc(a.tipo)}</td><td>${esc(a.detalle)}</td></tr>`).join('') || '<tr><td>Ninguno</td></tr>'}</table>`);
  });
  srv.listen(config.panel.puerto);
  return srv;
}
