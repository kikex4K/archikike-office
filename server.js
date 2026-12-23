// Servidor local de la oficina. Sin dependencias: solo Node.
// Uso: node server.js  →  abre http://localhost:4321
const http = require('http');
const fs = require('fs');
const path = require('path');
const { listarSesiones, asignarAgentes } = require('./sesiones');
const chat = require('./chat');
const { gastos } = require('./costos');
const equipo = require('./equipo');
const tareas = require('./tareas');
const roles = require('./roles');
const tg = require('./telegram');
const { limpiar, recortar } = require('./texto-telegram');
const permisos = require('./permisos');
const ciudadela = require('./ciudadela');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const leerConfig = equipo.leerConfig;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function enviarJSON(res, datos, codigo = 200) {
  res.writeHead(codigo, { 'Content-Type': TIPOS['.json'] });
  res.end(JSON.stringify(datos));
}

function leerCuerpo(req) {
  return new Promise((resolver) => {
    let cuerpo = '';
    req.on('data', t => { cuerpo += t; if (cuerpo.length > 200000) req.destroy(); });
    req.on('end', () => { try { resolver(JSON.parse(cuerpo || '{}')); } catch { resolver({}); } });
  });
}

// Agentes (jefe incluido) con su carpeta efectiva, para asignar sesiones y gastos.
function conCarpetas(config) {
  return equipo.todos(config).map(a => ({ ...a, carpeta: chat.carpetaDe(a) }));
}

function sesionesActuales(config) {
  return asignarAgentes(listarSesiones(), conCarpetas(config));
}

let puerto = 4321;

// Eventos para la animación (p. ej. el robot que lleva una tarea delegada)
const eventos = [];
let ultimoEvento = 0;
function emitirEvento(ev) {
  eventos.push({ id: ++ultimoEvento, fecha: Date.now(), ...ev });
  if (eventos.length > 100) eventos.shift();
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    // ---- Configuración y equipo ----
    if (url.pathname === '/api/config') return enviarJSON(res, leerConfig());

    if (url.pathname === '/api/sesiones') {
      const config = leerConfig();
      return enviarJSON(res, { ahora: new Date().toISOString(), version: config.version, sesiones: sesionesActuales(config) });
    }

    if (url.pathname === '/api/gastos') {
      const config = leerConfig();
      return enviarJSON(res, gastos(conCarpetas(config).map(a => ({ id: a.id, carpeta: a.carpeta })), url.searchParams.get('periodo') || 'hoy'));
    }

    // La Ciudadela: estilo por departamento y tope diario (solo visual)
    if (url.pathname === '/api/ciudadela') {
      try {
        if (req.method === 'GET') return enviarJSON(res, ciudadela.leer());
        if (req.method === 'PUT') return enviarJSON(res, ciudadela.guardar(await leerCuerpo(req)));
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
      return enviarJSON(res, { error: 'Método no permitido' }, 405);
    }

    // Resumen del equipo para el jefe (incluye estado en vivo)
    if (url.pathname === '/api/equipo') {
      const config = leerConfig();
      const ses = sesionesActuales(config);
      const estado = (id) => {
        if (chat.ocupado(id)) return 'trabajando';
        const s = ses.filter(x => x.agente === id).sort((a, b) => (b.estado === 'trabajando') - (a.estado === 'trabajando'))[0];
        return s ? s.estado : 'libre';
      };
      return enviarJSON(res, {
        jefe: config.jefe,
        areas: config.areas.map(a => ({ id: a.id, nombre: a.nombre })),
        agentes: config.agentes.map(a => ({ ...a, estado: estado(a.id) })),
      });
    }

    // Contratar: POST /api/agentes {nombre, rol, area}
    if (url.pathname === '/api/agentes' && req.method === 'POST') {
      try { return enviarJSON(res, equipo.contratar(await leerCuerpo(req))); }
      catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // Renombrar / cambiar rol: PATCH /api/agentes/:id {nombre?, rol?, area?} · Despedir: DELETE
    const ma = url.pathname.match(/^\/api\/agentes\/([^/]+)$/);
    if (ma && req.method === 'PATCH') {
      try { return enviarJSON(res, equipo.actualizar(decodeURIComponent(ma[1]), await leerCuerpo(req))); }
      catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }
    if (ma && req.method === 'DELETE') {
      const id = decodeURIComponent(ma[1]);
      const a = equipo.buscar(leerConfig(), id);
      if (a && chat.ocupado(a.id)) return enviarJSON(res, { error: `${a.nombre} está trabajando en una tarea; espera a que termine.` }, 409);
      try { return enviarJSON(res, equipo.despedir(id)); }
      catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // Áreas: POST /api/areas {nombre, icono?, color?} · PATCH/DELETE /api/areas/:id
    if (url.pathname === '/api/areas' && req.method === 'POST') {
      try { return enviarJSON(res, equipo.crearArea(await leerCuerpo(req))); }
      catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }
    const mr = url.pathname.match(/^\/api\/areas\/([^/]+)$/);
    if (mr && (req.method === 'PATCH' || req.method === 'DELETE')) {
      try {
        const id = decodeURIComponent(mr[1]);
        return enviarJSON(res, req.method === 'PATCH' ? equipo.actualizarArea(id, await leerCuerpo(req)) : equipo.borrarArea(id));
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // Eventos nuevos desde un id: GET /api/eventos?desde=N
    if (url.pathname === '/api/eventos') {
      const desde = Number(url.searchParams.get('desde') || 0);
      return enviarJSON(res, { ultimo: ultimoEvento, eventos: eventos.filter(e => e.id > desde) });
    }

    // El jefe delega: crea una tarea en el Pipeline (el jefe camina hasta el agente con la carpeta)
    if (url.pathname === '/api/delegar' && req.method === 'POST') {
      const d = await leerCuerpo(req);
      const config = leerConfig();
      const agente = equipo.buscar(config, d.agente);
      if (!agente || agente.esJefe) return enviarJSON(res, { error: `No hay ningún agente "${d.agente}". Usa ver_equipo.` }, 404);
      try {
        // "Ya aprobado": solo vale si el jefe está respondiendo ahora mismo un mensaje de la persona (Telegram o chat),
        // y nunca para agentes que envían o publican (esos siempre piden aprobar su entrega).
        let preaprobada = false, nota = '';
        if (d.yaAprobado) {
          const origen = chat.origenActual(config.jefe.id);
          const ejecuta = Array.isArray(agente.herramientasConAprobacion) && agente.herramientasConAprobacion.length;
          if (ejecuta) nota = `(${agente.nombre} envía o publica: su entrega igual pide tu "sí" antes de ejecutar.)`;
          else if (origen === 'telegram' || origen === 'tu') preaprobada = true;
          else nota = '(No marqué "ya aprobado": no estás respondiendo un mensaje de la persona.)';
        }
        const t = tareas.crear({ tarea: d.tarea, descripcion: d.descripcion, prioridad: d.prioridad, programadaPara: d.programadaPara, ejecutarDesde: d.ejecutarDesde,
          fechaVencimiento: d.fechaVencimiento, asignado: agente.id, creadoPor: config.jefe.nombre,
          preaprobada, aprobacion: preaprobada ? String(d.aprobacion || '').slice(0, 500) : '' });
        emitirEvento({ tipo: 'delegacion', de: config.jefe.id, a: agente.id, tarea: t.tarea });
        return enviarJSON(res, { id: t.id, agente: agente.nombre, tarea: t.tarea, estado: t.estado, programadaPara: t.programadaPara, preaprobada, nota });
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // ---- Pipeline de tareas ----
    if (url.pathname === '/api/tareas' && req.method === 'GET') return enviarJSON(res, { tareas: tareas.leer(), enMarcha: motor ? motor.ocupadas() : [] });
    if (url.pathname === '/api/tareas' && req.method === 'POST') {
      const d = await leerCuerpo(req);
      const config = leerConfig();
      const agente = equipo.buscar(config, d.asignado);
      if (!agente) return enviarJSON(res, { error: 'Elige a qué agente se asigna.' }, 400);
      try {
        const t = tareas.crear({ ...d, asignado: agente.id, creadoPor: 'tú', estado: 'pendiente' });
        if (!agente.esJefe) emitirEvento({ tipo: 'delegacion', de: config.jefe.id, a: agente.id, tarea: t.tarea });
        return enviarJSON(res, t);
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }
    // El jefe cierra una entrega que la persona ya aprobó en su mensaje (Telegram o chat): así no se aprueba dos veces
    const mk = url.pathname.match(/^\/api\/tareas\/([\w-]+)\/aprobada-por-persona$/);
    if (mk && req.method === 'POST') {
      try {
        const config = leerConfig();
        const origen = chat.origenActual(config.jefe.id);
        if (origen !== 'telegram' && origen !== 'tu') throw new Error('Solo puedes cerrar una tarea mientras respondes un mensaje de la persona que la aprueba.');
        const t = tareas.leer().find(x => x.id === mk[1]);
        if (!t) throw new Error('No encontré la tarea ' + mk[1] + '.');
        const a = equipo.buscar(config, t.asignado);
        if (a && Array.isArray(a.herramientasConAprobacion) && a.herramientasConAprobacion.length)
          throw new Error(`${a.nombre} envía o publica: La persona la aprueba respondiendo "sí" al aviso de Telegram o con el botón del Pipeline.`);
        const cita = String((await leerCuerpo(req)).aprobacion || '').slice(0, 300);
        const ap = tareas.aprobar(t.id);
        const r = tareas.actualizar(t.id, { aprobacion: ap.estado === 'correcciones' ? ap.aprobacion : cita }, `Aprobada por la persona (${origen === 'telegram' ? 'Telegram' : 'chat'}): ${cita}`);
        emitirEvento({ tipo: 'aviso', agente: config.jefe.id, nombre: config.jefe.nombre, texto: ap.estado === 'correcciones' ? `Aprobada "${t.tarea}": ${a ? a.nombre : 'el agente'} sigue con lo que quedó pendiente.` : `Cerré "${t.tarea}": ya la aprobaste.`, tarea: t.id });
        return enviarJSON(res, r);
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }
    const mt = url.pathname.match(/^\/api\/tareas\/([\w-]+)(?:\/(aprobar|corregir|responder))?$/);
    if (mt) {
      try {
        const [, id, accion] = mt;
        if (req.method === 'POST' && accion === 'aprobar') return enviarJSON(res, tareas.aprobar(id, await leerCuerpo(req)));
        if (req.method === 'POST' && accion === 'corregir') return enviarJSON(res, tareas.corregir(id, (await leerCuerpo(req)).comentarios));
        if (req.method === 'POST' && accion === 'responder') return enviarJSON(res, tareas.responder(id, (await leerCuerpo(req)).respuesta));
        if (req.method === 'DELETE' && !accion) return enviarJSON(res, tareas.borrar(id));
        if (req.method === 'PATCH' && !accion) {
          const d = await leerCuerpo(req);
          const permitidos = {};
          for (const k of ['tarea', 'descripcion', 'prioridad', 'programadaPara', 'ejecutarDesde', 'fechaVencimiento', 'asignado']) if (d[k] !== undefined) permitidos[k] = d[k];
          if (d.estado && ['pendiente', 'completada'].includes(d.estado)) permitidos.estado = d.estado;   // mover a mano
          return enviarJSON(res, tareas.actualizar(id, permitidos, 'Editada'));
        }
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // Telegram del jefe: estado, conectar (token que pega la persona), vincular dueño, desconectar
    if (url.pathname === '/api/telegram' && req.method === 'GET') return enviarJSON(res, telegram ? telegram.estado() : {});
    if (url.pathname === '/api/telegram' && req.method === 'POST') {
      const token = String((await leerCuerpo(req)).token || '').trim();
      if (!/^\d+:[\w-]{30,}$/.test(token)) return enviarJSON(res, { error: 'Ese no parece un token de @BotFather (formato 123456:ABC…).' }, 400);
      tg.guardarConfig({ ...tg.leerConfig(), token });
      telegram.reiniciar();
      return enviarJSON(res, { ok: true });
    }
    if (url.pathname === '/api/telegram/vincular' && req.method === 'POST') {
      const e = telegram.estado();
      if (!e.pendienteId) return enviarJSON(res, { error: 'Primero escríbele cualquier cosa a tu bot en Telegram.' }, 400);
      tg.guardarConfig({ ...tg.leerConfig(), ownerId: e.pendienteId });
      telegram.notificar('¡Listo! Ya estoy vinculado contigo. Escríbeme cuando necesites algo del equipo.');
      return enviarJSON(res, { ok: true, nombre: e.pendienteNombre });
    }
    if (url.pathname === '/api/telegram' && req.method === 'DELETE') {
      tg.guardarConfig({});
      telegram.reiniciar();
      return enviarJSON(res, { ok: true });
    }

    // ---- Permisos: el jefe pide, la persona aprueba (aquí o por Telegram) ----
    if (url.pathname === '/api/permisos' && req.method === 'GET') return enviarJSON(res, { solicitudes: permisos.leer().slice(-50).reverse() });
    if (url.pathname === '/api/permisos' && req.method === 'POST') {
      const d = await leerCuerpo(req);
      try {
        const s = permisos.crear(d.agente, d.cambios, d.motivo, d.pidio);
        avisarPermiso(s);
        return enviarJSON(res, { ...s, texto: permisos.describir(s) });
      } catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }
    const mpa = url.pathname.match(/^\/api\/permisos\/agente\/([^/]+)$/);
    if (mpa && req.method === 'GET') {
      try { return enviarJSON(res, permisos.actuales(decodeURIComponent(mpa[1]))); }
      catch (e) { return enviarJSON(res, { error: e.message }, 404); }
    }
    const mp = url.pathname.match(/^\/api\/permisos\/([0-9a-f]+)\/(aprobar|rechazar)$/);
    if (mp && req.method === 'POST') {
      try { return enviarJSON(res, resolverPermiso(mp[1], mp[2] === 'aprobar', 'oficina')); }
      catch (e) { return enviarJSON(res, { error: e.message }, 400); }
    }

    // Catálogo de roles
    if (url.pathname === '/api/roles') return enviarJSON(res, roles.catalogo());

    // ---- Chat: GET historial · POST mensaje (streaming) · DELETE nueva conversación ----
    const m = url.pathname.match(/^\/api\/chat\/([\w-]+)$/);
    if (m) {
      const config = leerConfig();
      const agente = equipo.todos(config).find(a => a.id === m[1]);
      if (!agente) return enviarJSON(res, { error: 'Agente no encontrado' }, 404);
      if (req.method === 'GET') {
        const c = chat.leerChat(agente.id);
        return enviarJSON(res, { ...c, ocupado: chat.ocupado(agente.id), carpeta: chat.carpetaDe(agente) });
      }
      if (req.method === 'DELETE') {
        if (chat.ocupado(agente.id)) return enviarJSON(res, { error: 'Está respondiendo, espera a que termine.' }, 409);
        chat.borrarChat(agente.id);
        return enviarJSON(res, { ok: true });
      }
      if (req.method === 'POST') {
        const cuerpo = await leerCuerpo(req);
        const mensaje = String(cuerpo.mensaje || '').trim();
        const aprobado = cuerpo.aprobarEnvio === true;   // casilla "Autorizar envío" de la oficina
        if (!mensaje) return enviarJSON(res, { error: 'Mensaje vacío' }, 400);
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
        chat.enviar(config, agente, mensaje, (evento) => {
          if (evento.tipo === 'fin') revisarAviso(agente, evento.texto);
          if (res.writableEnded) return;
          res.write(JSON.stringify(evento) + '\n');
          if (evento.tipo === 'fin' || evento.tipo === 'error') res.end();
        }, { puerto, aprobado });
        return;
      }
      res.writeHead(405); return res.end();
    }
  } catch (e) {
    if (!res.headersSent) return enviarJSON(res, { error: e.message }, 500);
    return res.end();
  }

  // ---- Three.js (librería 3D) desde node_modules ----
  if (url.pathname.startsWith('/vendor/three/')) {
    const base = path.join(ROOT, 'node_modules', 'three');
    const archivo = path.normalize(path.join(base, decodeURIComponent(url.pathname.slice('/vendor/three/'.length))));
    if (!archivo.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
    return fs.readFile(archivo, (err, datos) => {
      if (err) { res.writeHead(404); return res.end('No encontrado'); }
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
      res.end(datos);
    });
  }

  // ---- Archivos estáticos ----
  const ruta = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const archivo = path.normalize(path.join(PUBLIC, ruta));
  if (!archivo.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(archivo, (err, datos) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream' });
    res.end(datos);
  });
});

// ---- Avisos: notificación en la oficina (y en Telegram si está configurado) ----
function avisar(agente, texto, tareaId) {
  emitirEvento({ tipo: 'aviso', agente: agente.id, nombre: agente.nombre, texto: String(texto).slice(0, 300), tarea: tareaId || null });
  if (!telegram) return;
  const t = tareaId && tareas.leer().find(x => x.id === tareaId);
  let pie;
  if (t && t.estado === 'espera_aprobacion' && /^Terminó/.test(texto)) {
    const ejecuta = Array.isArray(agente.herramientasConAprobacion) && agente.herramientasConAprobacion.length;
    pie = ejecuta
      ? `Responde a este mensaje con "sí" para aprobar y que ${agente.nombre} lo EJECUTE (enviar o publicar). Cualquier otra respuesta se la paso como corrección.`
      : 'Responde a este mensaje con "sí" para aprobarla, o escribe qué corregir.';
    // Resumen sin cortar frases; lo completo queda en la oficina (Pipeline)
    const entrega = limpiar(t.entrega || '');
    const resumen = recortar(entrega, 1500, '');
    pie = `${resumen}${resumen.length < entrega.length ? '\n\n(Sigue en la oficina → Pipeline.)' : ''}\n\n—\n${pie}`;
  }
  telegram.notificar(`🔔 ${agente.nombre}: ${texto}`, tareaId, pie);
}
let telegram = null;

// ---- Solicitudes de permisos: aviso en la oficina y en Telegram; se aprueban solo por la persona ----
function avisarPermiso(s) {
  const config = leerConfig();
  const texto = `${config.jefe.nombre} pide permisos para ${s.nombre}${s.motivo ? ' (' + s.motivo + ')' : ''}:\n${permisos.describir(s)}`;
  emitirEvento({ tipo: 'aviso', agente: config.jefe.id, nombre: '🔐 Permisos', texto: texto.slice(0, 300), permiso: s.id });
  if (telegram) telegram.notificar(`🔐 Solicitud de permisos ${s.id}\n${texto}`, 'permiso:' + s.id,
    `Responde a este mensaje con "sí" para aprobar o "no" para rechazar (o escribe /aprobar ${s.id} · /rechazar ${s.id}).`);
}
function resolverPermiso(id, aprobar, por) {
  const s = permisos.resolver(id, aprobar, por);
  const txt = `Solicitud ${s.id} ${aprobar ? 'aprobada ✅' : 'rechazada ❌'} (${s.nombre}).`;
  if (por !== 'telegram' && telegram) telegram.notificar(txt);
  return { ...s, texto: txt };
}
const SI = /^\s*(s[ií]|si+|ok|okay|dale|aprobad[oa]?|apruebo|aprobar|de acuerdo|listo|va)\b/i;
// Para aprobar entregas (que pueden enviar o publicar) solo vale un sí limpio: "sí, pero…" es una corrección
const SI_SOLO = /^\s*(s[ií]|ok|dale|aprobad[oa]|apruebo|aprobar|de acuerdo)\s*[.!👍✅]*\s*$/iu;
const NO = /^\s*(no|rechaz\w*|negad[oa]|cancel\w*)\b/i;
let motor = null;

// ---- Avisos: si un agente empieza una línea con [AVISO], la oficina te notifica ----
function revisarAviso(agente, texto) {
  const lineas = String(texto || '').split('\n').filter(l => /^\s*\[AVISO\]/i.test(l));
  for (const l of lineas.slice(0, 5))
    avisar(agente, l.replace(/^\s*\[AVISO\]\s*/i, ''));
}

// ---- Revisiones automáticas: agentes con "revisarCada" (minutos) y "tareaPeriodica" ----
const ARCHIVO_REVISIONES = path.join(ROOT, 'datos', 'revisiones.json');
function leerRevisiones() { try { return JSON.parse(fs.readFileSync(ARCHIVO_REVISIONES, 'utf8')); } catch { return {}; } }
function guardarRevision(id) {
  const r = leerRevisiones(); r[id] = new Date().toISOString();
  fs.mkdirSync(path.dirname(ARCHIVO_REVISIONES), { recursive: true });
  fs.writeFileSync(ARCHIVO_REVISIONES, JSON.stringify(r, null, 2));
}
const avisosVistos = new Set();
function revisionPrevia(a) {
  const { execFile } = require('child_process');
  const os = require('os');
  const cwd = String(a.revisarSiHay.cwd || '').replace(/^~(?=$|\/)/, os.homedir());
  const [cmd, ...args] = a.revisarSiHay.cmd || [];
  return new Promise((resolver) => {
    execFile(cmd, args, { cwd, timeout: 120000, env: process.env }, (err, stdout) => {
      try { return resolver(JSON.parse(String(stdout).trim().split('\n').pop())); }
      catch { console.log(`Revisión previa de ${a.nombre} falló: ${err ? err.message : String(stdout).slice(0, 200)}`); resolver(null); }
    });
  });
}
async function revisionesAutomaticas() {
  let config;
  try { config = leerConfig(); } catch { return; }
  const hora = new Date().getHours();
  const hechas = leerRevisiones();
  for (const a of config.agentes) {
    if (!a.revisarCada || !a.tareaPeriodica) continue;
    const [desde, hasta] = Array.isArray(a.horario) ? a.horario : [0, 24];
    if (hora < desde || hora >= hasta) continue;
    if (Array.isArray(a.diasLibres) && a.diasLibres.includes(new Date().getDay())) continue;   // 0 = domingo
    const ultima = hechas[a.id] ? new Date(hechas[a.id]).getTime() : 0;
    if (Date.now() - ultima < a.revisarCada * 60000 || chat.ocupado(a.id)) continue;
    guardarRevision(a.id);
    // Revisión previa sin IA (p. ej. comunidad.py revisar): avisa crisis al instante y solo llama al agente si hay algo
    if (a.revisarSiHay) {
      const r = await revisionPrevia(a);
      if (!r) continue;
      for (const c of r.crisis || [])
        avisar(a, `🚨 POSIBLE CRISIS en Instagram (${c.tipo}) de @${c.usuario || 'alguien'}: "${String(c.texto).slice(0, 400)}" ${c.enlace || ''}\n${a.nombre} NO responde esto: atiéndelo tú (Línea 106 Bogotá / 123 Colombia).`);
      for (const x of r.avisos || []) if (!avisosVistos.has(x)) { avisosVistos.add(x); console.log(`${a.nombre}: ${x}`); }
      const ultimaIA = hechas[a.id + ':ia'] ? new Date(hechas[a.id + ':ia']).getTime() : 0;
      if (!(r.nuevos > 0 || (r.pendientes > 0 && Date.now() - ultimaIA > 60 * 60000))) continue;
      guardarRevision(a.id + ':ia');
    }
    console.log(`Revisión automática de ${a.nombre}…`);
    // Queda registrada en el Pipeline como tarea automática (ya autorizada: no pasa por aprobación)
    const titulo = a.rolId === 'postulaciones' ? 'Ronda automática de postulaciones' : a.rolId === 'correo' ? 'Revisión automática del correo' : a.revisarSiHay ? 'Ronda de comunidad (Instagram)' : 'Revisión automática';
    const t = tareas.crear({ tarea: titulo, descripcion: a.tareaPeriodica, asignado: a.id, creadoPor: 'programación', estado: 'en_progreso', automatica: true, prioridad: 'baja' });
    chat.enviarYEsperar(config, a, a.tareaPeriodica, { de: 'auto', puerto }).then((r) => {
      if (r.ok) revisarAviso(a, r.respuesta);
      else console.log(`Revisión de ${a.nombre} falló: ${r.error}`);
      tareas.actualizar(t.id, { estado: 'completada', completada: new Date().toISOString(), entrega: r.ok ? (r.final || r.respuesta) : `Error: ${r.error}`, costo: r.costo || 0, herramientas: (r.herramientas || []).slice(-30) },
        r.ok ? 'Ronda terminada' : 'Ronda con error');
    });
  }
}
setInterval(revisionesAutomaticas, 60 * 1000);

puerto = Number(process.env.PORT) || leerConfig().puerto || 4321;
servidor.requestTimeout = 0; // las tareas delegadas pueden tardar varios minutos
// Solo escucha en tu computador (127.0.0.1), no en la red.
servidor.listen(puerto, '127.0.0.1', () => {
  console.log(`Oficina lista en http://localhost:${puerto}`);
  motor = tareas.iniciarMotor({ chat, leerConfig, buscar: equipo.buscar, emitir: emitirEvento, avisar, puerto });
  // Telegram: lo que le escribes al bot se lo dices al jefe; respondiendo a una pregunta, se la pasas al agente
  telegram = tg.crearBot({
    log: (t) => console.log(t),
    alMensaje: async (texto) => {
      const cmd = String(texto).match(/^\/?(aprobar|rechazar)\s+([0-9a-f]{6})\b/i);
      if (cmd) {
        try { return resolverPermiso(cmd[2], cmd[1].toLowerCase() === 'aprobar', 'telegram').texto; }
        catch (e) { return e.message; }
      }
      const config = leerConfig();
      const r = await chat.enviarYEsperar(config, config.jefe, texto, { de: 'telegram', puerto });
      return r.ok ? r.respuesta : 'No pude responder: ' + r.error;
    },
    alResponder: async (tareaId, texto) => {
      if (String(tareaId).startsWith('permiso:')) {
        const id = tareaId.slice(8);
        if (!SI.test(texto) && !NO.test(texto)) return `No entendí. Responde "sí" para aprobar o "no" para rechazar la solicitud ${id}.`;
        try { return resolverPermiso(id, SI.test(texto), 'telegram').texto; }
        catch (e) { return e.message; }
      }
      const t = tareas.leer().find(x => x.id === tareaId);
      if (t && t.estado === 'espera_aprobacion') {
        const a = equipo.buscar(leerConfig(), t.asignado);
        const ejecuta = !!(a && Array.isArray(a.herramientasConAprobacion) && a.herramientasConAprobacion.length);
        if (SI_SOLO.test(texto)) {
          const ap = tareas.aprobar(tareaId, { enviar: ejecuta });
          if (ap.estado === 'correcciones') return `✅ Aprobado. ${a ? a.nombre : 'El agente'} sigue YA con lo que quedó pendiente de "${t.tarea}"; te aviso cuando termine.`;
          const cuando = t.ejecutarDesde && new Date(t.ejecutarDesde) > new Date()
            ? `el ${new Date(t.ejecutarDesde).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' })}` : 'ahora';
          return ejecuta ? `✅ Aprobado. ${a.nombre} lo ejecuta ${cuando} ("${t.tarea}"); te aviso cuando termine.` : `✅ Aprobada "${t.tarea}".`;
        }
        tareas.corregir(tareaId, texto);
        return `🔁 Le pasé tu corrección a ${a ? a.nombre : 'el agente'}; rehace "${t.tarea}" y te la vuelvo a mandar.`;
      }
      if (t && t.estado === 'pregunta') {
        tareas.responder(tareaId, texto);
        const a = equipo.buscar(leerConfig(), t.asignado);
        return `Listo, le pasé tu respuesta a ${a ? a.nombre : 'el agente'}. Retoma "${t.tarea}" en un momento.`;
      }
      const config = leerConfig();
      const r = await chat.enviarYEsperar(config, config.jefe, `Sobre la tarea "${t ? t.tarea : tareaId}" (id ${tareaId}): ${texto}`, { de: 'telegram', puerto });
      return r.ok ? r.respuesta : 'No pude responder: ' + r.error;
    },
  });
});
