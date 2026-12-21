#!/usr/bin/env node
// Servidor MCP (stdio) con las herramientas del jefe. Claude Code lo lanza solo
// cuando chateas con el jefe; cada herramienta llama a la API local de la oficina.
const URL_OFICINA = process.env.OFICINA_URL || 'http://127.0.0.1:4321';

const HERRAMIENTAS = [
  {
    name: 'ver_equipo',
    description: 'Muestra el equipo de la oficina: el jefe, las áreas y cada agente con su id, nombre, rol, área y estado actual.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'delegar_tarea',
    description: 'Crea una tarea en el Pipeline para un agente. El agente la hace en segundo plano y su entrega queda en "Espera aprobación" para que la persona la revise (nada se publica ni se envía sin aprobación), salvo que marques ya_aprobado porque la persona ya lo aprobó en este mismo mensaje: así no le pides aprobar dos veces. El agente no ve tu conversación: el brief debe ser completo.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'id o nombre del agente (ver_equipo)' },
        tarea: { type: 'string', description: 'Título corto' },
        descripcion: { type: 'string', description: 'Brief completo y autocontenido: objetivo, contexto, formato de entrega' },
        prioridad: { type: 'string', enum: ['urgente', 'alta', 'media', 'baja'] },
        programada_para: { type: 'string', description: 'Opcional: fecha y hora ISO (ej. 2026-11-21T09:00:00-05:00) antes de la cual no empieza' },
        fecha_vencimiento: { type: 'string', description: 'Opcional: AAAA-MM-DD' },
        ejecutar_desde: { type: 'string', description: 'Opcional: fecha y hora ISO a partir de la cual se ejecuta lo aprobado (p. ej. la hora de publicar en Instagram). El agente prepara y pide aprobación antes; con el "sí" de la persona, publica a esa hora.' },
        ya_aprobado: { type: 'boolean', description: 'true SOLO si la persona, en el mensaje que estás respondiendo ahora mismo (Telegram o chat), ya aprobó o pidió exactamente esto. La entrega no vuelve a "Espera aprobación": se cierra sola y a la persona le llega solo el resultado. No sirve para enviar correos ni publicar (agentes con herramientas que requieren aprobación): eso siempre pide su aprobación de la entrega.' },
        aprobacion: { type: 'string', description: 'Con ya_aprobado: cita breve de lo que dijo la persona (p. ej. "sí, dale a los subdominios").' },
      },
      required: ['agente', 'tarea', 'descripcion'],
      additionalProperties: false,
    },
  },
  {
    name: 'ver_tareas',
    description: 'Muestra el Pipeline: tareas pendientes, en progreso, con preguntas de los agentes, esperando aprobación y completadas recientes, con un resumen de cada entrega.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'cerrar_tarea_aprobada',
    description: 'Cuando la persona, en el mensaje que respondes ahora (Telegram o chat), aprueba una entrega que está en "Espera aprobación" en el Pipeline, ciérrala con esta herramienta para que desaparezca de la columna y no tenga que aprobarla otra vez. Busca el id con ver_tareas. No vale para entregas de agentes que envían o publican: esas las aprueba la persona respondiendo al aviso de Telegram o en el Pipeline. No crees otra tarea para lo mismo.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'id de la tarea (ver_tareas)' },
        aprobacion: { type: 'string', description: 'Cita breve de lo que dijo la persona' },
      },
      required: ['id', 'aprobacion'],
      additionalProperties: false,
    },
  },
  {
    name: 'ver_roles',
    description: 'Lista los roles del catálogo (id, nombre y qué hacen) para contratar agentes con el rol adecuado.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'contratar_agente',
    description: 'Agrega un agente nuevo al equipo. Aparece de inmediato en la oficina con su propio escritorio en el área indicada.',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre del agente' },
        rol: { type: 'string', description: 'Su rol, en pocas palabras' },
        area: { type: 'string', description: 'id o nombre de un área existente' },
        rol_id: { type: 'string', description: 'Opcional: id de un rol del catálogo (ver_roles), da misión y herramientas' },
        instrucciones: { type: 'string', description: 'Opcional: instrucciones extra para su personalidad' },
      },
      required: ['nombre', 'rol', 'area'],
      additionalProperties: false,
    },
  },
  {
    name: 'renombrar_agente',
    description: 'Cambia el nombre de un agente (o del jefe) y, si quieres, también su rol.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'id o nombre actual del agente' },
        nuevo_nombre: { type: 'string' },
        nuevo_rol: { type: 'string', description: 'Opcional' },
        nueva_area: { type: 'string', description: 'Opcional: id o nombre del área a la que se cambia (se muda de escritorio)' },
      },
      required: ['agente', 'nuevo_nombre'],
      additionalProperties: false,
    },
  },
  {
    name: 'despedir_agente',
    description: 'Saca a un agente del equipo: se levanta y se va de la oficina, y su escritorio desaparece. Úsalo solo si la persona lo pidió o lo confirmó.',
    inputSchema: {
      type: 'object',
      properties: { agente: { type: 'string', description: 'id o nombre del agente' } },
      required: ['agente'],
      additionalProperties: false,
    },
  },
  {
    name: 'crear_area',
    description: 'Crea un área nueva del negocio: aparece una sala nueva en la oficina, lista para contratar o mover agentes.',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre del área (ej. Soporte)' },
        icono: { type: 'string', description: 'Opcional: un emoji para el cartel' },
      },
      required: ['nombre'],
      additionalProperties: false,
    },
  },
  {
    name: 'editar_area',
    description: 'Cambia el nombre o el icono de un área existente.',
    inputSchema: {
      type: 'object',
      properties: {
        area: { type: 'string', description: 'id o nombre actual del área' },
        nuevo_nombre: { type: 'string' },
        nuevo_icono: { type: 'string' },
      },
      required: ['area'],
      additionalProperties: false,
    },
  },
  {
    name: 'ver_permisos',
    description: 'Muestra los permisos actuales de un agente (modo, herramientas, carpetas extra, prohibiciones, Chrome) y sus solicitudes pendientes.',
    inputSchema: { type: 'object', properties: { agente: { type: 'string', description: 'id o nombre del agente' } }, required: ['agente'], additionalProperties: false },
  },
  {
    name: 'solicitar_permisos',
    description: 'Pide a la persona que apruebe un cambio de permisos para un agente. NO cambia nada por sí sola: la persona recibe la solicitud en la oficina y en Telegram, y solo si responde "sí" se aplica. Pide lo mínimo necesario y explica el motivo.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'id o nombre del agente' },
        motivo: { type: 'string', description: 'Para qué lo necesita, en una frase clara' },
        permisos: { type: 'string', enum: ['default', 'acceptEdits'], description: 'acceptEdits: crear, editar y borrar archivos en sus carpetas sin preguntar. default: quitarle eso.' },
        agregar_carpetas: { type: 'array', items: { type: 'string' }, description: 'Carpetas extra donde puede trabajar (rutas completas o con ~)' },
        quitar_carpetas: { type: 'array', items: { type: 'string' } },
        agregar_herramientas: { type: 'array', items: { type: 'string' }, description: 'Herramientas concretas, p. ej. Bash(python3:*), WebSearch, WebFetch' },
        quitar_herramientas: { type: 'array', items: { type: 'string' } },
        agregar_bloqueadas: { type: 'array', items: { type: 'string' }, description: 'Prohibiciones, p. ej. Bash(rm:*)' },
        quitar_bloqueadas: { type: 'array', items: { type: 'string' } },
        chrome: { type: 'boolean', description: 'Usar el Chrome real de la persona' },
      },
      required: ['agente', 'motivo'],
      additionalProperties: false,
    },
  },
];

// Usamos http (no fetch) para no tener límite de tiempo: una tarea delegada puede tardar minutos.
const http = require('http');
function api(ruta, metodo = 'GET', cuerpo) {
  return new Promise((resolver, rechazar) => {
    const datos = cuerpo ? JSON.stringify(cuerpo) : null;
    const req = http.request(URL_OFICINA + ruta, {
      method: metodo,
      headers: datos ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } : {},
    }, (res) => {
      let texto = '';
      res.on('data', t => { texto += t; });
      res.on('end', () => {
        let r; try { r = JSON.parse(texto); } catch { return rechazar(new Error('Respuesta inválida de la oficina')); }
        if (res.statusCode >= 400 || r.error) return rechazar(new Error(r.error || `Error ${res.statusCode}`));
        resolver(r);
      });
    });
    req.on('error', (e) => rechazar(new Error('No pude hablar con la oficina: ' + e.message)));
    if (datos) req.write(datos);
    req.end();
  });
}

async function ejecutar(nombre, args) {
  switch (nombre) {
    case 'ver_equipo': {
      const e = await api('/api/equipo');
      const lineas = [`Jefe: ${e.jefe.nombre} (id: ${e.jefe.id})`, '', 'Áreas: ' + e.areas.map(a => `${a.nombre} (id: ${a.id})`).join(', '), '', 'Agentes:'];
      for (const a of e.agentes) lineas.push(`- ${a.nombre} (id: ${a.id}) · ${a.rol} · área: ${a.area} · ${a.estado}`);
      return lineas.join('\n');
    }
    case 'delegar_tarea': {
      const r = await api('/api/delegar', 'POST', { agente: args.agente, tarea: args.tarea, descripcion: args.descripcion,
        prioridad: args.prioridad, programadaPara: args.programada_para, ejecutarDesde: args.ejecutar_desde, fechaVencimiento: args.fecha_vencimiento,
        yaAprobado: !!args.ya_aprobado, aprobacion: args.aprobacion });
      return `Tarea creada en el Pipeline para ${r.agente}: "${r.tarea}" (id ${r.id})${r.programadaPara ? ', programada para ' + r.programadaPara : ''}. ${r.preaprobada ? 'Ya está aprobada por la persona: al terminar se cierra sola y a él le llega solo el resultado.' : 'Cuando la termine quedará en Espera aprobación.'}${r.nota ? ' ' + r.nota : ''}`;
    }
    case 'ver_tareas': {
      const { tareas } = await api('/api/tareas');
      const e = await api('/api/equipo');
      const nombre = (id) => (e.agentes.find(a => a.id === id) || e.jefe).nombre;
      const grupos = { pendiente: 'Pendientes', correcciones: 'Con correcciones', en_progreso: 'En progreso', pregunta: 'Preguntas de los agentes', espera_aprobacion: 'Esperando aprobación', enviando: 'Enviando', completada: 'Completadas (últimas 8)' };
      const out = [];
      for (const [estado, titulo] of Object.entries(grupos)) {
        let lista = tareas.filter(t => t.estado === estado);
        if (estado === 'completada') lista = lista.slice(-8);
        if (!lista.length) continue;
        out.push(`## ${titulo}`);
        for (const t of lista) {
          const extra = t.pregunta && estado === 'pregunta' ? ` — pregunta: ${t.pregunta.slice(0, 200)}` : t.entrega ? ` — entrega: ${t.entrega.replace(/\s+/g, ' ').slice(0, 200)}` : '';
          out.push(`- [${t.id}] ${t.tarea} → ${nombre(t.asignado)}${t.programadaPara ? ' (programada ' + t.programadaPara + ')' : ''}${extra}`);
        }
      }
      return out.join('\n') || 'El Pipeline está vacío.';
    }
    case 'cerrar_tarea_aprobada': {
      const r = await api('/api/tareas/' + encodeURIComponent(args.id) + '/aprobada-por-persona', 'POST', { aprobacion: args.aprobacion });
      return `Cerrada: "${r.tarea}" (id ${r.id}) quedó aprobada y completada. Ya no aparece en Espera aprobación.`;
    }
    case 'ver_roles': {
      const c = await api('/api/roles');
      return Object.entries(c.roles).map(([id, r]) => `- ${id}: ${r.nombre} — ${r.descripcion}`).join('\n');
    }
    case 'contratar_agente': {
      const a = await api('/api/agentes', 'POST', { ...args, rolId: args.rol_id });
      return `Contratado: ${a.nombre} (id: ${a.id}), ${a.rol}, en el área ${a.area}. Ya tiene escritorio en la oficina.`;
    }
    case 'renombrar_agente': {
      const a = await api('/api/agentes/' + encodeURIComponent(args.agente), 'PATCH', { nombre: args.nuevo_nombre, rol: args.nuevo_rol, area: args.nueva_area });
      return `Listo: ahora se llama ${a.nombre} (id: ${a.id}), rol: ${a.rol}${a.area ? ', área: ' + a.area : ''}.`;
    }
    case 'despedir_agente': {
      const a = await api('/api/agentes/' + encodeURIComponent(args.agente), 'DELETE');
      return `${a.nombre} ya no forma parte del equipo. Su historial de chat se conserva por si lo vuelves a contratar con el mismo nombre.`;
    }
    case 'crear_area': {
      const a = await api('/api/areas', 'POST', { nombre: args.nombre, icono: args.icono });
      return `Área creada: ${a.icono} ${a.nombre} (id: ${a.id}). Ya tiene su sala en la oficina.`;
    }
    case 'editar_area': {
      const a = await api('/api/areas/' + encodeURIComponent(args.area), 'PATCH', { nombre: args.nuevo_nombre, icono: args.nuevo_icono });
      return `Área actualizada: ${a.icono} ${a.nombre} (id: ${a.id}).`;
    }
    case 'ver_permisos': {
      const p = await api('/api/permisos/agente/' + encodeURIComponent(args.agente));
      return [`${p.nombre} (id ${p.id}) · carpeta ${p.carpeta} · modo ${p.permisos}${p.rolId ? ' · rol ' + p.rolId : ''}${p.chrome ? ' · Chrome' : ''}`,
        `Herramientas extra: ${p.herramientas.join(', ') || 'ninguna'}`,
        `Carpetas extra: ${p.carpetasExtra.join(', ') || 'ninguna'}`,
        `Prohibidas: ${p.bloqueadas.join(', ') || 'ninguna'}`,
        p.pendientes.length ? 'Solicitudes pendientes: ' + p.pendientes.map(s => s.id).join(', ') : 'Sin solicitudes pendientes.'].join('\n');
    }
    case 'solicitar_permisos': {
      const { agente, motivo, ...cambios } = args;
      const s = await api('/api/permisos', 'POST', { agente, motivo, cambios, pidio: 'jefe' });
      return `Solicitud ${s.id} enviada a la persona (oficina y Telegram). Pide:\n${s.texto}\nTodavía NO está aplicada: se aplica solo si la persona la aprueba. Díselo así y no prometas que ya tiene el permiso.`;
    }
    default: throw new Error('Herramienta desconocida: ' + nombre);
  }
}

// ---- Protocolo MCP mínimo: JSON-RPC 2.0, un mensaje por línea ----
function responder(id, result, error) {
  process.stdout.write(JSON.stringify(error ? { jsonrpc: '2.0', id, error } : { jsonrpc: '2.0', id, result }) + '\n');
}

async function atender(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notificaciones (p. ej. notifications/initialized)
  try {
    if (method === 'initialize') {
      return responder(id, {
        protocolVersion: (params && params.protocolVersion) || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'oficina', version: '1.0.0' },
      });
    }
    if (method === 'ping') return responder(id, {});
    if (method === 'tools/list') return responder(id, { tools: HERRAMIENTAS });
    if (method === 'tools/call') {
      try {
        const texto = await ejecutar(params.name, params.arguments || {});
        return responder(id, { content: [{ type: 'text', text: texto }] });
      } catch (e) {
        return responder(id, { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true });
      }
    }
    return responder(id, undefined, { code: -32601, message: 'Método no soportado: ' + method });
  } catch (e) {
    responder(id, undefined, { code: -32603, message: e.message });
  }
}

let resto = '';
process.stdin.on('data', (t) => {
  resto += t.toString('utf8');
  let i;
  while ((i = resto.indexOf('\n')) >= 0) {
    const linea = resto.slice(0, i).trim(); resto = resto.slice(i + 1);
    if (!linea) continue;
    let msg; try { msg = JSON.parse(linea); } catch { continue; }
    atender(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
