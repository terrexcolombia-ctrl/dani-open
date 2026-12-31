// El agente: junta reglas, conocimiento relevante, memoria e historial; llama al modelo; aplica guardas.
import { buscar, formatear, detectarPueblos } from './conocimiento.js';
import { conversar } from './llm.js';
import { revisarSalida, humanizar, fijarMarca, partirMensajes, enlaces, limpiarEntrada, cerrarCorte, indiceEnlaces, repararEnlaces } from './guardas.js';
import { detectarIdioma, nombreIdioma } from './texto.js';

export const NOTA_DE_VOZ = '[nota de voz]';
export const FOTO = '[foto]';

// Fecha y hora locales, para que el asistente proponga según el momento del día
// (no mandar a caminar dos horas a las 4 de la tarde, ni preguntar «¿qué hora es allá?»).
export function ahora(zona = 'America/Bogota', fecha = new Date()) {
  const dia = fecha.toLocaleDateString('es-CO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: zona });
  const hora = fecha.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zona });
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: zona }).format(fecha));
  const momento = h < 5 ? 'madrugada' : h < 11 ? 'mañana' : h < 14 ? 'mediodía' : h < 17 ? 'tarde' : h < 19 ? 'atardecer' : 'noche';
  return `Fecha de hoy: ${dia}. Hora local ahora: ${hora} (${momento}). Úsala para proponer lo que cabe desde ya; no le preguntes a la persona qué hora es.`;
}

export function crearAgente({ config, base, almacen, herramientas, llamar = conversar }) {
  const todoElConocimiento = config.busqueda.modo === 'completo'
    ? base.trozos.map((t) => `### ${t.pueblo ? `[${t.pueblo}] ` : ''}${t.titulo}\n${t.texto}`).join('\n\n')
    : null;

  const indice = indiceEnlaces([base.nucleo, ...base.trozos.map((t) => t.texto)]);
  // Las respuestas sugeridas de un aviso salen al cliente desde el teléfono del equipo: pasan por las mismas guardas.
  const limpiarPropuesta = (t) => {
    if (!revisarSalida(t, config.guardas).ok) return '';
    return fijarMarca(humanizar(repararEnlaces(t, indice).texto), config.marca);
  };

  function contexto(persona, texto, historial) {
    const p = almacen.persona(persona);
    // Pueblos activos: los que nombra este mensaje; si no nombra ninguno, los últimos de la conversación.
    let pueblos = detectarPueblos(base, texto);
    if (pueblos.length) almacen.actualizarPersona(persona, { pueblos: pueblos.join(',') });
    else pueblos = (p.pueblos || '').split(',').filter(Boolean);
    let conocimiento, tokens;
    if (todoElConocimiento) { conocimiento = todoElConocimiento; tokens = Math.ceil(conocimiento.length / 3.6); }
    else {
      // La consulta incluye los dos últimos mensajes de la persona, para entender "¿y dónde almorzamos?".
      const previos = historial.filter((m) => m.rol === 'user').slice(-2).map((m) => m.texto).join(' ');
      const r = buscar(base, texto + ' ' + previos, { pueblos, presupuesto: config.busqueda.presupuesto, pueblosPorDefecto: config.busqueda.pueblosPorDefecto });
      conocimiento = formatear(r, base); tokens = r.tokens;
    }
    // Idioma decidido por el motor: el del mensaje si es claro; si no («ok», «5», un emoji), el que ya traía.
    // Las fotos llegan descritas en español: ahí solo cuenta lo que escribió la persona.
    const propio = texto.includes(FOTO) ? (texto.match(/La persona escribió: «([^»]*)»/)?.[1] || '') : texto.replace(NOTA_DE_VOZ, '');
    const detectado = detectarIdioma(propio);
    if (detectado && detectado !== p.idioma) almacen.actualizarPersona(persona, { idioma: detectado });
    const idioma = nombreIdioma(detectado || p.idioma);
    const memoria = [p.nombre ? `Nombre: ${p.nombre}` : '', p.notas ? `Notas: ${p.notas}` : ''].filter(Boolean).join('\n');
    const variable = [
      'CONOCIMIENTO PARA ESTA PREGUNTA (es una selección: si algo no aparece aquí, no lo inventes; di que lo confirmas con el equipo):',
      conocimiento || '(sin datos específicos)',
      '\nIMPORTANTE: esta selección cambia con cada mensaje. Los lugares que nombraste en mensajes anteriores salieron de tu guía y son válidos aunque ahora no los veas aquí. Nunca escribas que te equivocaste, que debes corregirte o que nombraste lugares que no están en tu lista.',
      idioma ? `\nIDIOMA: la persona escribe en ${idioma}. Escribe todo tu mensaje en ${idioma}, aunque haya saludado con una palabra de otro idioma (un «Hello» o un «Bonjour» no cambian el idioma). No comentes el idioma ni anuncies que cambias de idioma.` : '\nResponde en el idioma del último mensaje de la persona.',
      memoria ? `\nLO QUE YA SABES DE ESTA PERSONA:\n${memoria}` : '',
      texto.includes(NOTA_DE_VOZ) ? `\nLo que empieza con ${NOTA_DE_VOZ} es un audio transcrito automáticamente: puede traer palabras mal escritas. Entiende la intención, responde con normalidad y no menciones la transcripción.` : '',
      texto.includes(FOTO) ? `\nLo que empieza con ${FOTO} es una foto que mandó la persona, descrita automáticamente (no la ves tú). Responde a lo que muestra o pregunta como si la hubieras visto, sin mencionar la descripción; si no está claro qué quiere, pregúntale en una frase.` : '',
      `\n${ahora(config.zonaHoraria)}`,
    ].join('\n');
    return { sistema: [base.nucleo, variable], pueblos, tokensConocimiento: tokens, idioma };
  }

  // Responde a un mensaje. Devuelve { mensajes: [...], medida }.
  async function responder(persona, textoCrudo) {
    const t0 = Date.now();
    const texto = limpiarEntrada(textoCrudo);
    if (!texto) return { mensajes: [], medida: {} };
    const tipo = texto.includes(NOTA_DE_VOZ) ? 'audio' : texto.includes(FOTO) ? 'foto' : 'texto';
    // Si una persona del equipo está atendiendo esta conversación, se guarda el mensaje y el asistente calla.
    if (almacen.atiendeEquipo(persona)) { almacen.persona(persona); almacen.guardarMensaje(persona, 'user', texto, tipo); return { mensajes: [], medida: { equipo: true } }; }
    if (almacen.recientes(persona, Date.now() - 60000) >= config.guardas.mensajesPorMinuto) return { mensajes: [], medida: { frenado: true } };
    const historial = almacen.historial(persona, config.historial);
    almacen.guardarMensaje(persona, 'user', texto, tipo);
    const ctx = contexto(persona, texto, historial);
    // El idioma va también pegado al último mensaje (solo para el modelo, no se guarda): pesa más que el saludo.
    const paraModelo = ctx.idioma ? `${texto}\n\n(Nota del sistema: responde todo en ${ctx.idioma}.)` : texto;
    const mensajes = [...historial.map((m) => ({ role: m.rol, content: m.texto })), { role: 'user', content: paraModelo }];
    const uso = { entrada: 0, salida: 0, cache: 0, costo: 0, razonamiento: 0 };
    let salida = '';
    let cortadas = 0;
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const r = await llamar(config.llm, { sistema: ctx.sistema, mensajes, herramientas: herramientas.esquema });
      for (const k of Object.keys(uso)) uso[k] += r.uso[k] || 0;
      if (r.texto) {
        // Entre vueltas se conserva el texto más completo: tras una herramienta el modelo a veces solo dice "listo".
        const t = r.cortada ? cerrarCorte(r.texto) : r.texto;
        if (t.length >= salida.length || !r.llamadas.length && salida.length < 200) salida = t;
      }
      if (r.cortada) cortadas++;
      if (!r.llamadas.length) break;
      mensajes.push({ role: 'assistant', content: r.texto || '', tool_calls: r.llamadas });
      for (const c of r.llamadas) {
        let args = {};
        try { args = JSON.parse(c.function.arguments || '{}'); } catch { /* argumentos mal formados: se llama sin ellos */ }
        const res = await herramientas.ejecutar(c.function.name, args, { persona, limpiar: limpiarPropuesta });
        mensajes.push({ role: 'tool', tool_call_id: c.id, content: `${res}. Esto es interno: no le digas a la persona que guardaste o anotaste algo. Ahora respóndele completo a su último mensaje, en su idioma, con una propuesta concreta según tus reglas.` });
      }
    }
    let bloqueada = false;
    const rev = revisarSalida(salida, config.guardas);
    if (!rev.ok) { bloqueada = true; console.error(`[guarda] respuesta bloqueada (${rev.motivo})`); salida = config.guardas.respaldo; }
    const rep = repararEnlaces(salida, indice);
    if (rep.reparados || rep.quitados) console.error(`[guarda] enlaces reparados: ${rep.reparados}, quitados: ${rep.quitados}`);
    const limpio = fijarMarca(humanizar(rep.texto), config.marca);
    almacen.guardarMensaje(persona, 'assistant', limpio);
    const medida = { ms: Date.now() - t0, tokensIn: uso.entrada, tokensOut: uso.salida, razonamiento: uso.razonamiento, cache: uso.cache, costo: uso.costo, enlaces: enlaces(limpio).length, enlacesReparados: rep.reparados, enlacesQuitados: rep.quitados, bloqueada, cortada: cortadas > 0, tokensConocimiento: ctx.tokensConocimiento, pueblos: ctx.pueblos };
    almacen.medir(persona, medida);
    return { mensajes: partirMensajes(limpio, config.guardas.maxMensaje), medida };
  }

  // Lo que una persona del equipo escribe a mano: queda en el historial (el asistente lo verá
  // cuando retome) y pone la conversación en modo equipo para que el asistente no se cruce.
  function registrarEquipo(persona, texto, horas = config.humano?.horas ?? 12) {
    const limpio = String(texto || '').trim();
    if (!limpio) return;
    almacen.persona(persona);
    almacen.guardarMensaje(persona, 'assistant', limpio, 'equipo');
    almacen.ponerModo(persona, 'equipo', horas);
  }

  return { responder, contexto, registrarEquipo };
}
