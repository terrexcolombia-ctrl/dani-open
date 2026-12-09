// Conexión con WhatsApp mediante Baileys (WhatsApp Web, código QR). Junta ráfagas de mensajes
// con una espera corta y adaptable en lugar de un tiempo fijo largo.
//   - Notas de voz: se descargan, se pasan a texto y entran como un mensaje más.
//   - «Lo atiendo yo»: si alguien escribe a mano desde el teléfono vinculado, el asistente calla en ese chat.
//   - Reenvío: guarda lo que envió para reenviarlo si el teléfono de la persona no pudo descifrarlo
//     (sin esto WhatsApp muestra «Esperando el mensaje»).
import path from 'node:path';
import { NOTA_DE_VOZ, FOTO } from './agente.js';

export async function iniciarWhatsApp({ config, alRecibir, alEscribirEquipo = () => {}, transcribir = null, alTranscribir = () => {}, verFoto = null, registro = console }) {
  const baileys = await import('@whiskeysockets/baileys');
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage } = baileys;
  const qrcode = (await import('qrcode-terminal')).default;
  const dirSesion = config.whatsapp.sesion || path.join(config.datos, 'sesion-whatsapp');
  const estado = { socket: null, conectado: false, qr: null };
  const colas = new Map(); // persona → { textos, temporizador, primero }
  const enviados = new Map(); // id → mensaje enviado por el asistente (para reenvíos y para distinguirlo del equipo)
  const silencio = { info() {}, debug() {}, trace() {}, warn() {}, error() {}, child() { return silencio; }, level: 'silent' };

  function recordar(r) {
    if (!r?.key?.id) return;
    enviados.set(r.key.id, r.message);
    if (enviados.size > 3000) enviados.delete(enviados.keys().next().value);
  }
  async function mandar(jid, texto) { recordar(await estado.socket.sendMessage(jid, { text: texto })); }

  async function conectar() {
    const { state, saveCreds } = await useMultiFileAuthState(dirSesion);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    const sock = makeWASocket({
      auth: state, version, logger: silencio, markOnlineOnConnect: false, syncFullHistory: false,
      getMessage: async (key) => enviados.get(key.id),
    });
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
      for (const m of messages) {
        const jid = m.key.remoteJid || '';
        if (jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
        const c = m.message || {};
        const texto = c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || '';
        if (m.key.fromMe) {
          // Lo envió este mismo número. Si no salió del asistente, lo escribió una persona del equipo.
          // Solo mensajes recién escritos: al reconectar llegan mensajes viejos del propio asistente.
          const reciente = Date.now() / 1000 - Number(m.messageTimestamp || 0) < 120;
          if (enviados.has(m.key.id) || !texto.trim() || !reciente) continue;
          try { alEscribirEquipo(jid, texto); } catch (e) { registro.error('[equipo]', e.message); }
          continue;
        }
        if (type !== 'notify') continue;
        if (c.audioMessage) { atenderAudio(jid, m).catch((e) => registro.error('[audio]', e.message)); continue; }
        if (c.imageMessage && verFoto) { atenderFoto(jid, m, texto).catch((e) => registro.error('[foto]', e.message)); continue; }
        if (!texto.trim()) continue; // stickers, ubicaciones o videos sin texto: no se procesan
        encolar(jid, texto);
      }
    });
  }

  async function atenderAudio(jid, m) {
    const segundos = m.message.audioMessage.seconds || 0;
    if (!transcribir) return; // AUDIO=off
    if (segundos > config.audio.maxSegundos) { await mandar(jid, config.audio.largo); alTranscribir(jid, { segundos, ok: false }); return; }
    const t0 = Date.now();
    try {
      await estado.socket.sendPresenceUpdate('composing', jid).catch(() => {});
      const audio = await downloadMediaMessage(m, 'buffer', {}, { logger: silencio, reuploadRequest: estado.socket.updateMediaMessage });
      const r = await transcribir(audio);
      alTranscribir(jid, { segundos, ms: Date.now() - t0, costo: r.costo, ok: !!r.texto });
      if (!r.texto) { await mandar(jid, config.audio.fallido); return; }
      encolar(jid, `${NOTA_DE_VOZ} ${r.texto}`);
    } catch (e) {
      alTranscribir(jid, { segundos, ms: Date.now() - t0, ok: false });
      registro.error('[audio] no se pudo transcribir:', e.message);
      await mandar(jid, config.audio.fallido).catch(() => {});
    }
  }

  async function atenderFoto(jid, m, leyenda) {
    try {
      await estado.socket.sendPresenceUpdate('composing', jid).catch(() => {});
      const imagen = await downloadMediaMessage(m, 'buffer', {}, { logger: silencio, reuploadRequest: estado.socket.updateMediaMessage });
      const r = await verFoto(imagen, m.message.imageMessage.mimetype || 'image/jpeg');
      if (!r.texto) throw new Error('sin descripción');
      encolar(jid, `${FOTO} ${leyenda.trim() ? `La persona escribió: «${leyenda.trim()}». ` : ''}Lo que se ve: ${r.texto}`);
    } catch (e) {
      registro.error('[foto] no se pudo ver:', e.message);
      if (leyenda.trim()) encolar(jid, leyenda); else await mandar(jid, config.foto.fallido).catch(() => {});
    }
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
      const mensajes = await alRecibir(jid, cola.textos.join('\n'));
      if (!mensajes.length) return; // atiende el equipo, o la persona escribió demasiado rápido
      await sock.sendPresenceUpdate('composing', jid).catch(() => {});
      for (const [i, texto] of mensajes.entries()) {
        if (i) { await sock.sendPresenceUpdate('composing', jid).catch(() => {}); await new Promise((ok) => setTimeout(ok, Math.min(1800, 400 + texto.length * 4))); }
        await mandar(jid, texto);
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
      await mandar(jid, texto);
    },
  };
}
