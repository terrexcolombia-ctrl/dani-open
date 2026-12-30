// Herramientas que el modelo puede llamar. Cada una tiene un esquema y una función.

export function crearHerramientas({ almacen, config, avisarEquipo }) {
  const base = {
    guardarContacto: {
      descripcion: 'Guarda el nombre de la persona y notas útiles (con quién viaja, fechas, gustos). Llámala en cuanto sepas su nombre o un dato nuevo.',
      parametros: {
        type: 'object',
        properties: { nombre: { type: 'string' }, notas: { type: 'string', description: 'Datos breves para recordarla la próxima vez.' } },
      },
      async ejecutar({ nombre, notas }, ctx) {
        const p = almacen.persona(ctx.persona);
        const juntas = [p.notas, notas].filter(Boolean).join(' · ').slice(-600);
        almacen.actualizarPersona(ctx.persona, { nombre: nombre || p.nombre || undefined, notas: juntas || undefined });
        return 'guardado';
      },
    },
    avisarEquipo: {
      descripcion: 'Avisa al equipo humano para que le escriba a la persona por este mismo chat. Úsala para reservas, afiliaciones de negocios y datos que no tienes. Siempre manda 2 o 3 respuestas sugeridas que el equipo pueda enviar tal cual.',
      parametros: {
        type: 'object',
        properties: {
          tipo: { type: 'string', enum: ['reserva', 'consulta', 'afiliacion', 'venta', 'otro'] },
          detalle: { type: 'string', description: 'Todo lo que ya sabes: qué busca, fechas, cuántas personas, nombre del negocio.' },
          propuestas: {
            type: 'array', minItems: 2, maxItems: 3, items: { type: 'string' },
            description: '2 o 3 respuestas finales, completas, que el equipo le manda a la persona tal cual cuando ya sabe la respuesta; el equipo elige la que resulte cierta. Escríbelas como le hablarías tú, en su idioma. Cada una es un camino distinto y concreto (por ejemplo: sí hay cupo y cómo reservar; no hay y esta alternativa de tu guía con su enlace; un plan para esa hora). Sin corchetes ni espacios por llenar, sin «el equipo te escribe», sin «lo averiguamos».',
          },
        },
        required: ['tipo', 'detalle', 'propuestas'],
      },
      async ejecutar({ tipo, detalle, propuestas }, ctx) {
        const limpias = (Array.isArray(propuestas) ? propuestas : []).map((t) => (ctx.limpiar ? ctx.limpiar(String(t || '')) : String(t || '')).trim()).filter(Boolean);
        const n = almacen.aviso(ctx.persona, tipo || 'otro', detalle || '', limpias);
        const p = almacen.persona(ctx.persona);
        const lista = almacen.avisoConPropuestas(n)?.propuestas || [];
        const texto = textoAviso({ config, n, tipo, persona: ctx.persona, nombre: p.nombre, detalle, propuestas: lista });
        const mientras = 'Mientras el equipo confirma, no dejes a la persona esperando con las manos vacías: propónle ya 2 o 3 opciones concretas de tu guía, con su enlace, y dile en una frase que el equipo le confirma por este chat. No menciones avisos, sistemas ni fallas técnicas.';
        try { await avisarEquipo(texto); }
        catch (e) { console.error('[aviso] no se pudo enviar al equipo:', e?.message || e); return `aviso guardado para el equipo. ${mientras}`; }
        return `equipo avisado. ${mientras}`;
      },
    },
  };
  // Alias: el mismo comportamiento con otro nombre (por ejemplo avisarDueno=avisarEquipo).
  const todas = { ...base };
  for (const [alias, real] of Object.entries(config.alias || {})) if (base[real]) todas[alias] = base[real];
  // Si hay alias, se ofrecen solo los alias para no duplicar herramientas ante el modelo.
  const conAlias = new Set(Object.values(config.alias || {}));
  const visibles = Object.entries(todas).filter(([n]) => !(conAlias.has(n) && base[n]));
  return {
    esquema: visibles.map(([name, h]) => ({ type: 'function', function: { name, description: h.descripcion, parameters: h.parametros } })),
    async ejecutar(nombre, args, ctx) {
      const h = todas[nombre];
      if (!h) return `herramienta desconocida: ${nombre}`;
      try { return await h.ejecutar(args || {}, ctx); } catch (e) { return 'error: ' + e.message; }
    },
  };
}

// Texto del aviso que recibe el equipo por WhatsApp: quién, qué pide y respuestas listas para mandar.
// El equipo contesta «1», «2» o «3» y el asistente le envía esa respuesta a la persona.
export function textoAviso({ config, n, tipo, persona, nombre, detalle, propuestas = [] }) {
  const numero = String(persona || '').endsWith('@s.whatsapp.net') ? persona.replace(/\D/g, '') : '';
  const chat = config.panel?.url ? `${config.panel.url.replace(/\/$/, '')}/c?id=${encodeURIComponent(persona)}` : '';
  const lineas = [
    `🔔 Aviso #${n} de ${config.nombre} · ${tipo || 'otro'}`,
    `${nombre || 'Sin nombre'}${numero ? ` · wa.me/${numero}` : ''}`,
    String(detalle || '').trim(),
  ];
  if (propuestas.length) {
    lineas.push('', 'Respuestas sugeridas:');
    propuestas.forEach((t, i) => lineas.push(`${i + 1}. ${t}`));
    lineas.push('', `Responde ${propuestas.map((_, i) => i + 1).join(', ').replace(/, (\d)$/, ' o $1')} y ${config.nombre} se la envía (o «#${n} 2» para este aviso si llegaron otros después).`);
  }
  if (chat) lineas.push(`Chat completo: ${chat}`);
  return lineas.filter((l, i) => l || i > 2).join('\n');
}
