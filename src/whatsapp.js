// Conexión con WhatsApp mediante Baileys (WhatsApp Web, código QR). Junta ráfagas de mensajes
// con una espera corta y adaptable en lugar de un tiempo fijo largo.
import path from 'node:path';

export async function iniciarWhatsApp({ config, alRecibir, registro = console }) {
  const baileys = await import('@whiskeysockets/baileys');
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;
  const qrcode = (await import('qrcode-terminal')).default;
  const dirSesion = config.whatsapp.sesion || path.join(config.datos, 'sesion-whatsapp');
  const estado = { socket: null, conectado: false, qr: null };
  const colas = new Map(); // persona → { textos, temporizador, primero }

  async function conectar() {
    const { state, saveCreds } = await useMultiFileAuthState(dirSesion);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    const sock = makeWASocket({ auth: state, version, markOnlineOnConnect: false, syncFullHistory: false });
    estado.socket = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (u) => {
      if (u.qr) { estado.qr = u.qr; registro.log('Escanea este código con WhatsApp > Dispositivos vinculados:'); qrcode.generate(u.qr, { small: true }); }
      if (u.connection === 'open') { estado.conectado = true; estado.qr = null; registro.log('WhatsApp conectado.'); }
      if (u.connection === 'close') {
        estado.conectado = false;
        const codigo = u.lastDisconnect?.error?.output?.statusCode;
        if (codigo === DisconnectReason.loggedOut) registro.error('La sesión se cerró desde el teléfono. Borra la carpeta de sesión y vuelve a escanear.');
        else setTimeout(() => conectar().catch((e) => registro.error('reconexión', e.message)), 3000);
      }
    });
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const m of messages) {
        const jid = m.key.remoteJid || '';
        if (m.key.fromMe || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
        const c = m.message || {};
        const texto = c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || '';
        if (!texto.trim()) continue; // audio e imágenes sin texto: aún no se procesan
        encolar(jid, texto);
      }
    });
  }

  function encolar(jid, texto) {
    const ahora = Date.now();
    const cola = colas.get(jid) || { textos: [], primero: ahora, temporizador: null };
    cola.textos.push(texto);
    clearTimeout(cola.temporizador);
    // Espera corta tras cada mensaje; nunca más de "maxima" desde el primero de la ráfaga.
    const restante = Math.max(0, config.espera.maxima - (ahora - cola.primero));
    cola.temporizador = setTimeout(() => despachar(jid), Math.min(config.espera.minima, restante));
    colas.set(jid, cola);
  }

  async function despachar(jid) {
    const cola = colas.get(jid);
    colas.delete(jid);
    if (!cola) return;
    const sock = estado.socket;
    try {
      await sock.sendPresenceUpdate('composing', jid).catch(() => {});
      const mensajes = await alRecibir(jid, cola.textos.join('\n'));
      for (const [i, texto] of mensajes.entries()) {
        if (i) { await sock.sendPresenceUpdate('composing', jid).catch(() => {}); await new Promise((ok) => setTimeout(ok, Math.min(1800, 400 + texto.length * 4))); }
        await sock.sendMessage(jid, { text: texto });
      }
      await sock.sendPresenceUpdate('paused', jid).catch(() => {});
    } catch (e) { registro.error('[whatsapp] no se pudo responder:', e.message); }
  }

  await conectar();
  return {
    estado,
    async enviar(numero, texto) {
      const jid = numero.includes('@') ? numero : numero.replace(/\D/g, '') + '@s.whatsapp.net';
      if (!estado.conectado) throw new Error('WhatsApp sin conexión');
      await estado.socket.sendMessage(jid, { text: texto });
    },
  };
}
