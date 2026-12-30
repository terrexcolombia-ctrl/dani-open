// Panel del equipo, protegido con usuario y clave:
//   /                 cifras, avisos abiertos y lista de conversaciones
//   /c?id=…           una conversación: mensajes, avisos, «lo atiendo yo» y responder como equipo
//   /api/…            lo mismo en JSON (resumen, conversaciones, mensajes)
//   /salud            sin clave, para el monitor del servidor
//   POST /api/avisar  sin clave del panel, con su propio token (AVISOS_TOKEN): reenvía un texto al equipo
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';

// Dibuja el código QR como imagen SVG (usa el generador que ya trae qrcode-terminal).
function qrSvg(texto) {
  const QRCode = createRequire(import.meta.url)('qrcode-terminal/vendor/QRCode');
  const nivel = createRequire(import.meta.url)('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
  const q = new QRCode(-1, nivel.M);
  q.addData(texto); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x},${y}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${n + 4} ${n + 4}" width="360" height="360" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fecha = (ts) => (ts ? new Date(ts).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }) : '—');
// Montos pequeños con más decimales, para que no aparezcan como $0.00.
const dolares = (v) => '$' + (v >= 1 ? v.toFixed(2) : v.toFixed(4)) + ' USD';
const numero = (id) => String(id).replace(/@.*/, '');
const ESTILO = `<style>
body{font:17px/1.5 system-ui;max-width:860px;margin:24px auto;padding:0 16px;color:#222}
a{color:#0a5}td{padding:6px 12px 6px 0;border-bottom:1px solid #eee;vertical-align:top}h2{margin-top:30px}
.chip{display:inline-block;padding:1px 9px;border-radius:12px;font-size:14px;background:#eee}
.equipo{background:#ffe7b3}.burbuja{max-width:78%;padding:8px 12px;border-radius:12px;margin:6px 0;white-space:pre-wrap}
.user{background:#f1f1f1}.assistant{background:#dff6e6;margin-left:auto}.assistant.equipo{background:#ffe7b3}
.hora{font-size:12px;color:#888}textarea{width:100%;font:inherit;padding:8px}button{font:inherit;padding:8px 16px;cursor:pointer}
form.linea{display:inline}</style>`;

export function iniciarPanel({ config, almacen, estadoWhatsApp, base, enviar = null, registrarEquipo = null, avisarEquipo = null }) {
  const pagina = (titulo, cuerpo) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title>${ESTILO}${cuerpo}`;
  const json = (res, datos, codigo = 200) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify(datos)); };
  const html = (res, texto) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(texto); };
  const volver = (res, a) => { res.writeHead(303, { location: a }); res.end(); };

  function leerFormulario(req) {
    return new Promise((ok, mal) => {
      let datos = '';
      req.on('data', (t) => { datos += t; if (datos.length > 20000) { mal(new Error('demasiado largo')); req.destroy(); } });
      req.on('end', () => ok(Object.fromEntries(new URLSearchParams(datos))));
      req.on('error', mal);
    });
  }

  // Un formulario enviado desde otra página no debe poder actuar con la clave guardada del navegador.
  function mismoOrigen(req) {
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return false;
    const origen = req.headers.origin || req.headers.referer;
    if (!origen) return true;
    try { return new URL(origen).host === req.headers.host; } catch { return false; }
  }

  function inicio(dias) {
    const r = almacen.resumen(dias);
    const x = r.respuestas;
    const fila = (a, b) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`;
    const convs = almacen.conversaciones(200);
    return pagina(`${config.nombre} · panel`, `<h1>${esc(config.nombre)}</h1>
<p>WhatsApp: <b>${estadoWhatsApp()?.conectado ? 'conectado' : 'sin conexión'}</b> · Conocimiento: ${base.trozos.length} trozos, ${base.pueblos.size} pueblos · últimos ${dias} días</p>
<table>${fila('Personas', r.personas)}${fila('Mensajes recibidos', r.mensajes)}${fila('Respuestas del asistente', x.c)}${fila('Tiempo medio de respuesta', x.ms ? (x.ms / 1000).toFixed(1) + ' s' : '—')}${fila('Respuestas con enlace', x.conEnlace || 0)}${fila('Notas de voz', r.audios ? `${r.audios.c} (${r.audios.ok || 0} entendidas)` : 0)}${fila('Mensajes del equipo', r.mensajesEquipo || 0)}${fila('Respuestas bloqueadas por las guardas', x.bloqueadas || 0)}${fila('Costo de IA', dolares((x.costo || 0) + (r.audios?.costo || 0)) + (x.c ? ` · ${dolares(((x.costo || 0) + (r.audios?.costo || 0)) / x.c)} por respuesta` : ''))}</table>
<h2>Avisos sin cerrar (${r.avisosAbiertos.length})</h2><table>${r.avisosAbiertos.map((a) => `<tr><td>${fecha(a.ts)}</td><td><a href="/c?id=${encodeURIComponent(a.persona)}">${esc(numero(a.persona))}</a></td><td>${esc(a.tipo)}</td><td>${esc(a.detalle)}</td></tr>`).join('') || '<tr><td>Ninguno</td></tr>'}</table>
<h2>Conversaciones (${convs.length})</h2><table>${convs.map((c) => `<tr><td>${fecha(c.visto)}</td><td><a href="/c?id=${encodeURIComponent(c.id)}">${esc(c.nombre || numero(c.id))}</a>${c.modo === 'equipo' ? ' <span class="chip equipo">la atiende el equipo</span>' : ''}${c.avisos ? ` <span class="chip">${c.avisos} aviso(s)</span>` : ''}</td><td>${c.recibidos}</td><td>${esc(String(c.ultimo || '').slice(0, 90))}</td></tr>`).join('') || '<tr><td>Todavía no hay conversaciones</td></tr>'}</table>`);
  }

  function conversacion(id, nota) {
    const p = almacen.ficha(id);
    const msgs = almacen.mensajesDe(id);
    const avisos = almacen.avisosDe(id).filter((a) => !a.cerrado);
    const equipo = almacen.atiendeEquipo(id);
    const campoId = `<input type="hidden" name="id" value="${esc(id)}">`;
    return pagina(`${numero(id)} · ${config.nombre}`, `<p><a href="/">← Volver</a></p>
<h1>${esc(p?.nombre || numero(id))}</h1>
<p><a href="https://wa.me/${esc(numero(id))}">${esc(numero(id))}</a> · desde ${fecha(p?.creado)}</p>
${nota ? `<p><b>${esc(nota)}</b></p>` : ''}
<p>${equipo
    ? `<span class="chip equipo">La atiende el equipo${p?.modo_hasta ? ' hasta ' + fecha(p.modo_hasta) : ''}</span> <form class="linea" method="post" action="/c/modo">${campoId}<input type="hidden" name="modo" value="asistente"><button>Devolverla a ${esc(config.nombre)}</button></form>`
    : `<span class="chip">Responde ${esc(config.nombre)}</span> <form class="linea" method="post" action="/c/modo">${campoId}<input type="hidden" name="modo" value="equipo"><button>Lo atiendo yo</button></form>`}</p>
${avisos.length ? `<h2>Avisos</h2><table>${avisos.map((a) => `<tr><td>${fecha(a.ts)}</td><td>${esc(a.tipo)}</td><td>${esc(a.detalle)}${(a.propuestas || []).length && enviar ? `<div style="margin-top:8px">${a.propuestas.map((t, i) => `<form method="post" action="/c/sugerida" style="margin:6px 0">${campoId}<input type="hidden" name="n" value="${a.n}"><input type="hidden" name="i" value="${i}"><button title="Enviar por WhatsApp y cerrar el aviso">Enviar ${i + 1}</button> ${esc(t)}</form>`).join('')}</div>` : ''}</td><td><form method="post" action="/aviso/cerrar">${campoId}<input type="hidden" name="n" value="${a.n}"><button>Cerrar</button></form></td></tr>`).join('')}</table>` : ''}
<h2>Mensajes</h2>
<div style="display:flex;flex-direction:column">${msgs.map((m) => `<div class="burbuja ${m.rol === 'user' ? 'user' : 'assistant'}${m.tipo === 'equipo' ? ' equipo' : ''}">${esc(m.texto)}<div class="hora">${fecha(m.ts)}${m.tipo === 'equipo' ? ' · equipo' : m.tipo === 'audio' ? ' · nota de voz' : ''}</div></div>`).join('') || '<p>Sin mensajes</p>'}</div>
${enviar ? `<h2>Responder como equipo</h2><form method="post" action="/c/responder">${campoId}<textarea name="texto" rows="4" required></textarea>
<p>Al enviar, ${esc(config.nombre)} deja de responder en este chat durante ${config.humano?.horas ?? 12} horas.</p><button>Enviar por WhatsApp</button></form>` : ''}`);
  }

  // Aviso que llega de otro sistema: se guarda como aviso y se reenvía por WhatsApp al equipo.
  function tokenValido(cabecera) {
    const t = config.avisos?.token || '';
    const dado = String(cabecera || '').replace(/^Bearer\s+/i, '');
    if (t.length < 16 || dado.length !== t.length) return false;
    return timingSafeEqual(Buffer.from(dado), Buffer.from(t));
  }
  async function avisoExterno(req, res) {
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    if (!tokenValido(req.headers.authorization)) return json(res, { ok: false, error: 'token' }, 401);
    let datos = '';
    for await (const t of req) { datos += t; if (datos.length > 4000) return json(res, { ok: false, error: 'largo' }, 413); }
    let texto = '', tipo = 'externo';
    try { const j = JSON.parse(datos || '{}'); texto = String(j.texto || '').trim(); tipo = String(j.tipo || tipo).slice(0, 30); } catch { return json(res, { ok: false, error: 'json' }, 400); }
    if (!texto) return json(res, { ok: false, error: 'vacío' }, 400);
    almacen.aviso('externo', tipo, texto.slice(0, 1500));
    if (!avisarEquipo) return json(res, { ok: true, enviado: false });
    try { await avisarEquipo(texto.slice(0, 1500)); return json(res, { ok: true, enviado: true }); }
    catch (e) { return json(res, { ok: true, enviado: false, error: e.message }); }
  }

  async function atender(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/salud') return json(res, { ok: true, whatsapp: !!estadoWhatsApp()?.conectado });
    if (url.pathname === '/api/avisar') return avisoExterno(req, res);
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    const esperado = 'Basic ' + Buffer.from(`${config.panel.usuario}:${config.panel.clave}`).toString('base64');
    if (!(local && (config.panel.localSinClave || (url.pathname === '/qr' && req.method === 'GET'))) && (!config.panel.clave || req.headers.authorization !== esperado)) {
      res.writeHead(401, { 'www-authenticate': 'Basic realm="panel"' });
      return res.end('Necesita usuario y clave (PANEL_USUARIO y PANEL_CLAVE).');
    }
    const dias = Number(url.searchParams.get('dias')) || 90;
    const id = url.searchParams.get('id') || '';

    if (req.method === 'POST') {
      if (!mismoOrigen(req)) { res.writeHead(403); return res.end('Origen no permitido'); }
      const f = await leerFormulario(req);
      const persona = String(f.id || '');
      if (!persona) { res.writeHead(400); return res.end('Falta id'); }
      const ir = `/c?id=${encodeURIComponent(persona)}`;
      if (url.pathname === '/c/modo') { almacen.ponerModo(persona, f.modo, f.modo === 'equipo' ? config.humano?.horas ?? 12 : 0); return volver(res, ir); }
      if (url.pathname === '/aviso/cerrar') { almacen.cerrarAviso(Number(f.n)); return volver(res, ir); }
      if (url.pathname === '/c/sugerida') {
        // Respuesta sugerida de un aviso: se envía, queda en el historial y el aviso se cierra; el asistente sigue atendiendo.
        const a = almacen.avisoConPropuestas(Number(f.n));
        const texto = a && a.persona === persona ? a.propuestas[Number(f.i)] : null;
        if (!texto || !enviar) return volver(res, ir);
        try { await enviar(persona, texto); almacen.guardarMensaje(persona, 'assistant', texto, 'equipo'); almacen.cerrarAviso(a.n); return volver(res, ir); }
        catch (e) { return html(res, conversacion(persona, 'No se pudo enviar: ' + e.message)); }
      }
      if (url.pathname === '/c/responder') {
        const texto = String(f.texto || '').trim();
        if (!texto || !enviar) return volver(res, ir);
        try { await enviar(persona, texto); registrarEquipo?.(persona, texto); return volver(res, ir); }
        catch (e) { return html(res, conversacion(persona, 'No se pudo enviar: ' + e.message)); }
      }
      res.writeHead(404); return res.end();
    }

    if (url.pathname === '/qr') {
      // Código para vincular WhatsApp desde el panel, sin terminal. Se refresca solo.
      const qr = estadoWhatsApp()?.qr;
      const conectado = estadoWhatsApp()?.conectado;
      const dibujo = qr ? qrSvg(qr) : '';
      return html(res, pagina('Vincular WhatsApp', `<meta http-equiv="refresh" content="${conectado ? 30 : 8}"><p><a href="/">← Volver</a></p>
<h1>Vincular WhatsApp</h1>${conectado ? '<p style="font-size:24px">✅ WhatsApp está conectado.</p>'
  : qr ? `<p>En el teléfono: WhatsApp Business › ⋮ o Configuración › <b>Dispositivos vinculados</b> › <b>Vincular un dispositivo</b>, y apunte la cámara aquí. El código cambia cada poco; la página se actualiza sola.</p>
<div style="background:#fff;display:inline-block;padding:24px">${dibujo}</div>`
  : '<p>Esperando el código… la página se actualiza sola.</p>'}`));
    }
    if (url.pathname === '/api/resumen') return json(res, almacen.resumen(dias));
    if (url.pathname === '/api/conversaciones') return json(res, almacen.conversaciones(Number(url.searchParams.get('limite')) || 200));
    if (url.pathname === '/api/mensajes') return json(res, { mensajes: almacen.mensajesDe(id), avisos: almacen.avisosDe(id), equipo: almacen.atiendeEquipo(id) });
    if (url.pathname === '/c' && id) return html(res, conversacion(id));
    if (url.pathname === '/') return html(res, inicio(dias));
    res.writeHead(404); res.end('No existe');
  }

  const srv = http.createServer((req, res) => {
    atender(req, res).catch((e) => { if (!res.headersSent) res.writeHead(500); res.end('Error: ' + e.message); });
  });
  srv.listen(config.panel.puerto);
  return srv;
}
