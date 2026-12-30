// Configuración por variables de entorno. Ver .env.example.
import fs from 'node:fs';

// Carga .env si existe (sin dependencias).
if (fs.existsSync('.env')) {
  for (const l of fs.readFileSync('.env', 'utf8').split('\n')) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const e = process.env;
const lista = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
const num = (s, d) => (s !== undefined && s !== '' && !Number.isNaN(Number(s)) ? Number(s) : d);

export const config = {
  nombre: e.ASISTENTE_NOMBRE || 'Dani',
  // Zona horaria de la fecha y la hora que recibe el asistente en cada mensaje.
  zonaHoraria: e.ZONA_HORARIA || 'America/Bogota',
  marca: e.MARCA || '', // nombre de marca que nunca se traduce, p. ej. «¿Cuál es el plan?»
  conocimiento: e.CONOCIMIENTO_DIR || './conocimiento-ejemplo',
  datos: e.DATOS_DIR || './datos',
  llm: {
    url: (e.LLM_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
    clave: e.LLM_API_KEY || '',
    modelo: e.LLM_MODEL || 'anthropic/claude-haiku-4.5',
    maxTokens: num(e.LLM_MAX_TOKENS, 1400),
    // Razonamiento interno del modelo: "off" responde antes; "low", "medium" o "high" piensan más. Vacío = no enviar el parámetro.
    razonamiento: e.LLM_RAZONAMIENTO === undefined ? 'off' : e.LLM_RAZONAMIENTO,
    temperatura: num(e.LLM_TEMPERATURE, 0.6),
  },
  busqueda: {
    modo: e.CONOCIMIENTO_MODO || 'busqueda', // "busqueda" o "completo" (todo en cada mensaje)
    presupuesto: num(e.CONOCIMIENTO_TOKENS, 8000),
    pueblosPorDefecto: lista(e.PUEBLOS_POR_DEFECTO),
  },
  espera: { minima: num(e.ESPERA_MIN_MS, 1500), maxima: num(e.ESPERA_MAX_MS, 6000) },
  historial: num(e.HISTORIAL_MENSAJES, 16),
  equipo: lista(e.EQUIPO_WHATSAPP), // números que reciben los avisos, con indicativo: 573001234567
  guardas: {
    hosts: lista(e.ENLACES_PERMITIDOS),
    canario: e.CANARIO || '',
    maxMensaje: num(e.MENSAJE_MAX_CARACTERES, 900),
    mensajesPorMinuto: num(e.MENSAJES_POR_MINUTO, 12),
    respaldo: e.MENSAJE_RESPALDO || 'Perdona, eso no te lo puedo confirmar por aquí. Le paso tu pregunta al equipo y te escriben por este chat.',
  },
  // Nombres extra para las herramientas, por si tus reglas ya las llaman de otra forma.
  alias: Object.fromEntries(lista(e.ALIAS_HERRAMIENTAS).map((p) => p.split('='))),
  panel: { url: e.PANEL_URL || '', puerto: num(e.PORT || e.PANEL_PUERTO, 3000), usuario: e.PANEL_USUARIO || 'admin', clave: e.PANEL_CLAVE || '' , localSinClave: e.PANEL_LOCAL_SIN_CLAVE === '1' },
  whatsapp: { activo: e.WHATSAPP !== 'off', sesion: e.WHATSAPP_SESION_DIR || '' },
  // Notas de voz: se pasan a texto con un modelo que entiende audio, por la misma API del chat.
  foto: { activo: e.FOTOS !== 'off', modelo: e.FOTO_MODELO || e.AUDIO_MODELO || 'google/gemini-3.1-flash-lite',
    fallido: e.MENSAJE_FOTO_FALLIDA || 'No alcancé a ver bien tu foto. ¿Me cuentas qué necesitas?' },
  audio: {
    activo: e.AUDIO !== 'off',
    modelo: e.AUDIO_MODELO || 'google/gemini-3.1-flash-lite',
    maxSegundos: num(e.AUDIO_MAX_SEGUNDOS, 180),
    fallido: e.MENSAJE_AUDIO_FALLIDO || 'No alcancé a escuchar bien tu audio. ¿Me lo escribes, por favor?',
    largo: e.MENSAJE_AUDIO_LARGO || 'Tu audio es muy largo para mí. ¿Me cuentas en un mensaje corto qué buscas?',
  },
  // «Lo atiendo yo»: cuando alguien del equipo escribe desde el teléfono vinculado, el asistente
  // se calla en esa conversación durante estas horas (0 = hasta que lo devuelvan desde el panel).
  humano: { horas: num(e.HUMANO_HORAS, 12) },
  // Avisos externos: otro sistema (una web, un formulario) avisa al equipo con POST /api/avisar
  // y la cabecera «Authorization: Bearer <AVISOS_TOKEN>». Sin token, la entrada queda cerrada.
  avisos: { token: e.AVISOS_TOKEN || '' },
};
