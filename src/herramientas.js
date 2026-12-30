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
      descripcion: 'Avisa al equipo humano para que le escriba a la persona por este mismo chat. Úsala para reservas, afiliaciones de negocios y datos que no tienes.',
      parametros: {
        type: 'object',
        properties: {
          tipo: { type: 'string', enum: ['reserva', 'consulta', 'afiliacion', 'venta', 'otro'] },
          detalle: { type: 'string', description: 'Todo lo que ya sabes: qué busca, fechas, cuántas personas, nombre del negocio.' },
        },
        required: ['tipo', 'detalle'],
      },
      async ejecutar({ tipo, detalle }, ctx) {
        almacen.aviso(ctx.persona, tipo || 'otro', detalle || '');
        const p = almacen.persona(ctx.persona);
        const texto = `Aviso de ${config.nombre} (${tipo})\n${p.nombre || 'Sin nombre'} · wa.me/${ctx.persona.replace(/\D/g, '')}\n${detalle}`;
        // Si el WhatsApp del equipo falla, el aviso igual queda en el panel: a la persona no se le cuentan fallas técnicas.
        try { await avisarEquipo(texto); } catch (e) { console.error('[aviso] no se pudo enviar al equipo:', e?.message || e); return 'aviso guardado en el panel para el equipo. Dile a la persona, sin mencionar fallas técnicas, que el equipo le escribe por este chat'; }
        return 'equipo avisado';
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
