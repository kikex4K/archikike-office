// Interfaz de la oficina: oficina 3D (oficina3d.js), sesiones en vivo,
// chat con cada agente, panel de equipo del jefe y barra de gastos.
const $ = (id) => document.getElementById(id);
let CONFIG = null;
let oficina = null;
let porAgente = {};          // id -> sesiones de Claude Code de ese agente
const PRIORIDAD = { trabajando: 3, esperando: 2, inactiva: 1 };
const ETIQUETA = { trabajando: 'Trabajando', esperando: 'Esperando tu respuesta', inactiva: 'Inactiva' };
const COLOR_JEFE = '#c79a2e';

// ---------- utilidades ----------
function todos() { return CONFIG ? [CONFIG.jefe, ...CONFIG.agentes] : []; }
function agentePor(id) { return todos().find(a => a.id === id) || null; }
function areaDe(a) { return (CONFIG.areas || []).find(x => x.id === a.area) || null; }
function colorDe(a) { return a.esJefe ? COLOR_JEFE : (areaDe(a)?.color || '#6b7080'); }
function iniciales(nombre) { return nombre.split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase(); }
function hace(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  return `hace ${Math.round(s / 3600)} h`;
}
function sesionPrincipal(id) {
  return (porAgente[id] || []).slice().sort((a, b) => PRIORIDAD[b.estado] - PRIORIDAD[a.estado])[0] || null;
}
async function api(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch(ruta, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const d = await r.json();
  if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
  return d;
}

// ---------- arranque ----------
async function iniciar() {
  CONFIG = await api('/api/config');
  document.title = CONFIG.nombre || 'Oficina';
  $('titulo').textContent = CONFIG.nombre || 'Oficina';
  await window.oficinaLista;   // la escena 3D se carga como módulo
  oficina = new Oficina($('escena3d'), { click: abrirChat, hover: mostrarTip });
  await oficina.cargar();
  oficina.construir(CONFIG);
  actualizarSesiones();
  setInterval(actualizarSesiones, 3000);
  actualizarGastos();
  setInterval(actualizarGastos, 15000);
  await revisarEventos(true);
  setInterval(revisarEventos, 1500);
}

// ---------- eventos: el robot que lleva las tareas delegadas ----------
let ultimoEvento = 0;
async function revisarEventos(soloPosicion) {
  try {
    const r = await api('/api/eventos?desde=' + ultimoEvento);
    if (r.ultimo < ultimoEvento) ultimoEvento = 0;          // el servidor se reinició
    if (soloPosicion === true) { ultimoEvento = r.ultimo; return; }
    for (const ev of r.eventos) {
      ultimoEvento = Math.max(ultimoEvento, ev.id);
      if (ev.tipo === 'delegacion') oficina.enviarRobot(ev.de, ev.a, ev.tarea, '📋');
      if (ev.tipo === 'entrega') oficina.enviarRobot(ev.de, ev.a, ev.ok ? 'Tarea lista' : 'No pudo terminar', ev.ok ? '✅' : '⚠️');
      if (ev.tipo === 'aviso') mostrarAviso(ev);
    }
  } catch {}
}

// Cuando cambia config.json (contrataciones, nombres): rehacer la oficina.
async function recargarConfig() {
  CONFIG = await api('/api/config');
  $('titulo').textContent = CONFIG.nombre || 'Oficina';
  oficina.construir(CONFIG);
  actualizarGastos();
  if (chatAgente) refrescarCabeceraChat();
  if (!$('vista-equipo').hidden) pintarEquipo();
}

// ---------- tooltip sobre el plano ----------
function mostrarTip(id, e) {
  const tip = $('tip');
  if (!id || !e) { tip.hidden = true; return; }
  const a = agentePor(id);
  if (!a) { tip.hidden = true; return; }
  const s = sesionPrincipal(id);
  const lineas = [`<strong></strong>`, `<span class="tip-rol"></span>`];
  tip.innerHTML = lineas.join('');
  tip.querySelector('strong').textContent = (a.esJefe ? '👑 ' : '') + a.nombre;
  tip.querySelector('.tip-rol').textContent = a.rol + (areaDe(a) ? ' · ' + areaDe(a).nombre : '');
  const extra = [];
  if (s) {
    extra.push(`${ETIQUETA[s.estado]} · ${hace(s.actualizada)}`);
    if (s.actividad && s.estado !== 'inactiva') extra.push('Ahora: ' + s.actividad);
    if (s.pedido) extra.push('Pedido: ' + s.pedido);
  } else extra.push('Sin sesiones recientes');
  extra.push(a.esJefe ? 'Clic para hablar con el jefe y gestionar el equipo' : 'Clic para chatear');
  for (const t of extra) { const d = document.createElement('div'); d.textContent = t; tip.appendChild(d); }
  tip.hidden = false;
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  const y = Math.min(e.clientY + 14, window.innerHeight - tip.offsetHeight - 8);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}

// ---------- sesiones en vivo ----------
function pintarPanel(sesiones) {
  const lista = $('lista-sesiones');
  const activas = sesiones.filter(s => s.estado === 'trabajando').length;
  $('resumen-sesiones').textContent = `${activas} trabajando · ${sesiones.length} en las últimas 24 h`;
  lista.innerHTML = '';
  if (!sesiones.length) {
    lista.innerHTML = '<li class="vacio">No hay sesiones de Claude Code en las últimas 24 horas.</li>';
    return;
  }
  for (const s of sesiones) {
    const li = document.createElement('li');
    li.className = 'sesion estado-' + s.estado;
    const carpeta = s.carpeta ? s.carpeta.split('/').filter(Boolean).pop() : '¿?';
    li.innerHTML = `
      <div class="fila1"><span class="punto"></span><strong></strong><span class="cuando"></span></div>
      <div class="fila2"></div>
      <div class="fila3"><span class="quien"></span> · <span class="donde"></span></div>`;
    li.querySelector('strong').textContent = s.titulo || s.pedido || 'Sesión sin título';
    li.querySelector('.cuando').textContent = hace(s.actualizada);
    li.querySelector('.fila2').textContent = s.actividad || ETIQUETA[s.estado];
    li.querySelector('.quien').textContent = s.agente ? (agentePor(s.agente)?.nombre || s.agente) : 'Sin agente';
    li.querySelector('.donde').textContent = '📁 ' + carpeta;
    li.title = `${s.carpeta}\n${s.pedido ? 'Pedido: ' + s.pedido : ''}`;
    if (s.agente) {
      li.addEventListener('mouseenter', () => oficina.resaltar(s.agente));
      li.addEventListener('mouseleave', () => oficina.resaltar(null));
      li.addEventListener('click', () => abrirChat(s.agente));
      li.style.cursor = 'pointer';
    }
    lista.appendChild(li);
  }
}

async function actualizarSesiones() {
  try {
    const datos = await api('/api/sesiones');
    if (CONFIG && datos.version !== CONFIG.version) await recargarConfig();
    porAgente = {};
    for (const s of datos.sesiones) if (s.agente) (porAgente[s.agente] ||= []).push(s);
    const estados = {};
    for (const a of todos()) {
      const s = sesionPrincipal(a.id);
      if (s) estados[a.id] = { estado: s.estado, actividad: s.actividad };
    }
    oficina.setEstados(estados);
    pintarPanel(datos.sesiones);
    $('conexion').className = 'ok';
  } catch (e) {
    $('conexion').className = 'error';
    $('resumen-sesiones').textContent = 'Sin conexión con el servidor';
  }
}

// ---------- chat ----------
let chatAgente = null;

function escaparHTML(t) {
  return t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function formatear(t) {
  return escaparHTML(t)
    .replace(/```\w*\n?([\s\S]*?)```/g, '<pre>$1</pre>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function agregarMensaje(rol, texto, herramientas = []) {
  const div = document.createElement('div');
  div.className = 'msj msj-' + rol;
  if (rol === 'telegram') {
    const q = document.createElement('div'); q.className = 'msj-de';
    q.textContent = '📱 Desde Telegram';
    div.appendChild(q);
  }
  if (rol === 'auto') {
    const q = document.createElement('div'); q.className = 'msj-de';
    q.textContent = '⏰ Revisión automática';
    div.appendChild(q);
  }
  if (rol === 'jefe') {
    const q = document.createElement('div'); q.className = 'msj-de';
    q.textContent = `👑 Tarea de ${CONFIG.jefe.nombre}`;
    div.appendChild(q);
  }
  const h = document.createElement('div'); h.className = 'msj-herramientas';
  for (const t of herramientas || []) { const li = document.createElement('div'); li.textContent = '🔧 ' + t; h.appendChild(li); }
  const cuerpo = document.createElement('div'); cuerpo.className = 'msj-texto';
  cuerpo.innerHTML = formatear(texto || '');
  div.append(h, cuerpo);
  $('chat-mensajes').appendChild(div);
  $('chat-mensajes').scrollTop = $('chat-mensajes').scrollHeight;
  return div;
}

function refrescarCabeceraChat() {
  const a = agentePor(chatAgente);
  if (!a) return;
  $('chat-avatar').textContent = iniciales(a.nombre);
  $('chat-avatar').style.background = colorDe(a);
  $('chat-nombre').textContent = (a.esJefe ? '👑 ' : '') + a.nombre;
  $('chat-rol').textContent = a.rol + (areaDe(a) ? ' · ' + areaDe(a).nombre : '');
}

async function abrirChat(id) {
  const a = agentePor(id);
  if (!a) return;
  chatAgente = id;
  $('chat').hidden = false;
  $('chat').classList.toggle('es-jefe', !!a.esJefe);
  mostrarVista('chat');
  refrescarCabeceraChat();
  const conEnvio = Array.isArray(a.herramientasConAprobacion) && a.herramientasConAprobacion.length > 0;
  $('chat-aprobar').hidden = !conEnvio;
  $('chat-aprobar-check').checked = false;
  oficina.resaltar(id);
  $('chat-mensajes').innerHTML = '';
  $('chat-carpeta').textContent = '';
  const r = await api('/api/chat/' + id);
  if (chatAgente !== id) return;
  $('chat-carpeta').textContent = '📁 Trabaja en ' + r.carpeta;
  if (!r.mensajes.length) {
    agregarMensaje('sistema', a.esJefe
      ? `Hola, soy ${a.nombre}, el jefe. Dime qué necesitas y lo reparto entre el equipo. También puedo contratar agentes o cambiarles el nombre (o usa la pestaña Equipo).`
      : `Hola, soy ${a.nombre}. ¿En qué te ayudo con ${a.rol.toLowerCase()}?`);
  }
  for (const m of r.mensajes) agregarMensaje(m.rol, m.texto, m.herramientas);
  bloquear(r.ocupado);
  if (r.ocupado) agregarMensaje('sistema', 'Está respondiendo un mensaje anterior…');
  $('chat-texto').focus();
}

function cerrarChat() { $('chat').hidden = true; chatAgente = null; oficina.resaltar(null); }

function bloquear(si) {
  $('chat-enviar').disabled = si;
  $('chat-nuevo').disabled = si;
  $('chat-enviar').textContent = si ? 'Pensando…' : 'Enviar';
}

async function enviarMensaje(e) {
  e.preventDefault();
  const texto = $('chat-texto').value.trim();
  const id = chatAgente;
  if (!texto || !id || $('chat-enviar').disabled) return;
  $('chat-texto').value = '';
  const aprobar = !$('chat-aprobar').hidden && $('chat-aprobar-check').checked;
  $('chat-aprobar-check').checked = false;   // la autorización vale solo para este mensaje
  const mio = agregarMensaje('tu', texto);
  if (aprobar) mio.classList.add('con-permiso');
  const div = agregarMensaje('agente', '');
  div.classList.add('escribiendo');
  const cuerpo = div.querySelector('.msj-texto');
  const herr = div.querySelector('.msj-herramientas');
  let acumulado = '';
  bloquear(true);
  try {
    const res = await fetch('/api/chat/' + id, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mensaje: texto, aprobarEnvio: aprobar }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Error del servidor');
    const lector = res.body.getReader();
    const dec = new TextDecoder();
    let resto = '';
    while (true) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += dec.decode(value, { stream: true });
      let i;
      while ((i = resto.indexOf('\n')) >= 0) {
        const ev = JSON.parse(resto.slice(0, i)); resto = resto.slice(i + 1);
        if (chatAgente !== id) continue;
        if (ev.tipo === 'texto') { acumulado += ev.delta; cuerpo.innerHTML = formatear(acumulado); }
        else if (ev.tipo === 'herramienta') { const l = document.createElement('div'); l.textContent = '🔧 ' + ev.texto; herr.appendChild(l); }
        else if (ev.tipo === 'error') { div.className = 'msj msj-error'; cuerpo.innerHTML = formatear(ev.mensaje); }
        else if (ev.tipo === 'fin' && !acumulado) cuerpo.innerHTML = formatear(ev.texto || '');
        $('chat-mensajes').scrollTop = $('chat-mensajes').scrollHeight;
      }
    }
  } catch (err) {
    div.className = 'msj msj-error';
    cuerpo.textContent = err.message;
  } finally {
    div.classList.remove('escribiendo');
    if (chatAgente === id) bloquear(false);
    actualizarSesiones();
    actualizarGastos();
  }
}

$('chat-form').addEventListener('submit', enviarMensaje);
$('chat-texto').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chat-form').requestSubmit(); }
});
$('chat-cerrar').addEventListener('click', cerrarChat);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('chat').hidden) cerrarChat(); });
$('chat-nuevo').addEventListener('click', async () => {
  if (!chatAgente || !confirm('¿Empezar una conversación nueva? El agente olvidará esta charla.')) return;
  const id = chatAgente;
  await fetch('/api/chat/' + id, { method: 'DELETE' });
  abrirChat(id);
});

// ---------- panel de equipo (solo en el chat del jefe) ----------
function mostrarVista(v) {
  $('vista-chat').hidden = v !== 'chat';
  $('vista-equipo').hidden = v !== 'equipo';
  document.querySelectorAll('#chat-pestanas button').forEach(b => b.classList.toggle('activo', b.dataset.vista === v));
  if (v === 'equipo') pintarEquipo();
}
document.querySelectorAll('#chat-pestanas button').forEach(b => b.addEventListener('click', () => mostrarVista(b.dataset.vista)));

function opcionesAreas(sel, actual) {
  sel.innerHTML = '';
  for (const ar of CONFIG.areas) {
    const o = document.createElement('option');
    o.value = ar.id; o.textContent = `${ar.icono || ''} ${ar.nombre}`.trim();
    if (ar.id === actual) o.selected = true;
    sel.appendChild(o);
  }
}

function avisoEquipo(texto, error) {
  const p = $('equipo-aviso');
  p.textContent = texto; p.className = error ? 'error' : 'ok';
  clearTimeout(avisoEquipo.t);
  avisoEquipo.t = setTimeout(() => { p.textContent = ''; }, 5000);
}

function pintarEquipo() {
  const lista = $('equipo-lista');
  lista.innerHTML = '';
  for (const a of todos()) {
    const fila = document.createElement('form');
    fila.className = 'miembro';
    fila.innerHTML = `
      <span class="avatar mini"></span>
      <input name="nombre" aria-label="Nombre" required maxlength="40">
      <input name="rol" aria-label="Rol" maxlength="60">
      <select name="area" aria-label="Área"></select>
      <select name="rolId" aria-label="Rol del catálogo"></select>
      <button type="submit" disabled>Guardar</button>
      <button type="button" class="despedir" title="Despedir">✕</button>`;
    fila.querySelector('.avatar').textContent = iniciales(a.nombre);
    fila.querySelector('.avatar').style.background = colorDe(a);
    fila.nombre.value = a.nombre;
    fila.rol.value = a.rol;
    if (a.esJefe) {
      fila.area.replaceWith(Object.assign(document.createElement('span'), { className: 'etiqueta-jefe', textContent: '👑 Jefe' }));
      fila.querySelector('.despedir').style.visibility = 'hidden';
      fila.rolId.replaceWith(Object.assign(document.createElement('span'), { className: 'etiqueta-jefe', textContent: 'Coordinador' }));
    } else { opcionesAreas(fila.area, a.area); opcionesRoles(fila.rolId, a.rolId); }
    fila.querySelector('.despedir').addEventListener('click', async () => {
      if (!confirm(`¿Despedir a ${a.nombre}? Se irá de la oficina y su escritorio desaparecerá. Su historial de chat se conserva.`)) return;
      try {
        await api('/api/agentes/' + a.id, 'DELETE');
        avisoEquipo(`${a.nombre} recogió sus cosas y se fue. 👋`);
        await recargarConfig();
      } catch (err) { avisoEquipo(err.message, true); }
    });
    const boton = fila.querySelector('button');
    fila.addEventListener('input', () => { boton.disabled = false; });
    fila.addEventListener('change', () => { boton.disabled = false; });
    fila.addEventListener('submit', async (e) => {
      e.preventDefault();
      boton.disabled = true;
      try {
        const cambios = { nombre: fila.nombre.value, rol: fila.rol.value };
        if (!a.esJefe) { cambios.area = fila.area.value; cambios.rolId = fila.rolId.value; }
        const r = await api('/api/agentes/' + a.id, 'PATCH', cambios);
        avisoEquipo(`Guardado: ${r.nombre}.`);
        await recargarConfig();
      } catch (err) { avisoEquipo(err.message, true); boton.disabled = false; }
    });
    lista.appendChild(fila);
  }
  opcionesAreas($('contratar').area);
  opcionesRoles($('contratar').rolId, '');
  pintarAreas();
  pintarTelegram();
  pintarPermisos();
}

// Roles del catálogo (roles/catalogo.json)
let ROLES = null;
async function cargarRoles() { if (!ROLES) { try { ROLES = (await api('/api/roles')).roles; } catch { ROLES = {}; } } return ROLES; }
function opcionesRoles(sel, actual) {
  const pintar = () => {
    sel.innerHTML = '<option value="">Sin rol del catálogo</option>';
    for (const [id, r] of Object.entries(ROLES || {})) {
      if (r.coordinador) continue;
      const o = document.createElement('option');
      o.value = id; o.textContent = r.nombre; o.title = r.descripcion || '';
      if (id === actual) o.selected = true;
      sel.appendChild(o);
    }
  };
  if (ROLES) pintar(); else cargarRoles().then(pintar);
}

function pintarAreas() {
  const lista = $('areas-lista');
  lista.innerHTML = '';
  for (const ar of CONFIG.areas) {
    const n = CONFIG.agentes.filter(a => a.area === ar.id).length;
    const fila = document.createElement('form');
    fila.className = 'area-fila';
    fila.innerHTML = `
      <input name="icono" aria-label="Icono" maxlength="4">
      <input name="nombre" aria-label="Nombre del área" required maxlength="30">
      <span class="cuenta"></span>
      <button type="submit" disabled>Guardar</button>
      <button type="button" class="despedir" title="Borrar área">✕</button>`;
    fila.style.borderLeftColor = ar.color;
    fila.icono.value = ar.icono || '';
    fila.nombre.value = ar.nombre;
    fila.querySelector('.cuenta').textContent = n === 1 ? '1 agente' : `${n} agentes`;
    const boton = fila.querySelector('button[type=submit]');
    fila.addEventListener('input', () => { boton.disabled = false; });
    fila.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/areas/' + ar.id, 'PATCH', { nombre: fila.nombre.value, icono: fila.icono.value });
        avisoEquipo('Área actualizada.');
        await recargarConfig();
      } catch (err) { avisoEquipo(err.message, true); }
    });
    fila.querySelector('.despedir').addEventListener('click', async () => {
      if (!confirm(`¿Borrar el área ${ar.nombre}? Su mesa desaparece de la oficina.`)) return;
      try {
        await api('/api/areas/' + ar.id, 'DELETE');
        avisoEquipo(`Área ${ar.nombre} eliminada.`);
        await recargarConfig();
      } catch (err) { avisoEquipo(err.message, true); }
    });
    lista.appendChild(fila);
  }
}

// ---------- Telegram (pestaña Equipo del jefe) ----------
async function pintarTelegram() {
  let e = {};
  try { e = await api('/api/telegram'); } catch {}
  const p = $('tg-estado');
  if (!e.configurado) p.textContent = 'Sin conectar.';
  else if (e.error) p.textContent = '⚠️ ' + e.error;
  else if (!e.conectado) p.textContent = 'Conectando…';
  else if (!e.vinculado) p.textContent = `Bot @${e.usuario} conectado. ${e.pendienteId ? 'Te escribió ' + e.pendienteNombre + '. Pulsa Vincular si eres tú.' : 'Escríbele en Telegram para vincularlo.'}`;
  else p.textContent = `✅ Conectado: @${e.usuario} atiende solo a tu cuenta. Te llegan los avisos y puedes hablarle al jefe.`;
  $('tg-vincular').hidden = !(e.conectado && !e.vinculado && e.pendienteId);
  $('tg-quitar').hidden = !e.configurado;
  $('tg-form').hidden = !!e.vinculado;
  document.querySelectorAll('.tg-pasos').forEach(x => { x.hidden = !!e.vinculado; });
}
$('tg-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try { await api('/api/telegram', 'POST', { token: $('tg-token').value }); $('tg-token').value = ''; avisoEquipo('Token guardado. Conectando con Telegram…'); }
  catch (err) { avisoEquipo(err.message, true); }
  setTimeout(pintarTelegram, 2500);
});
$('tg-vincular').addEventListener('click', async () => {
  try { const r = await api('/api/telegram/vincular', 'POST', {}); avisoEquipo(`Vinculado con ${r.nombre}.`); } catch (err) { avisoEquipo(err.message, true); }
  pintarTelegram();
});
$('tg-quitar').addEventListener('click', async () => {
  if (!confirm('¿Desconectar Telegram? Se borra el token guardado.')) return;
  await api('/api/telegram', 'DELETE'); pintarTelegram();
});
setInterval(() => { if (!$('vista-equipo').hidden) { pintarTelegram(); pintarPermisos(); } }, 5000);

// ---------- Solicitudes de permisos (las pide el jefe, las apruebas tú) ----------
const NOMBRES_PERMISO = { herramientas: 'herramientas', carpetas: 'carpetas', bloqueadas: 'prohibiciones' };
function describirPermiso(c) {
  const l = [];
  if (c.permisos) l.push(c.permisos === 'acceptEdits' ? 'Crear y editar archivos sin preguntar' : 'Volver a permisos normales');
  if (c.chrome !== undefined) l.push(c.chrome ? 'Usar tu Chrome' : 'Quitarle Chrome');
  for (const k of Object.keys(NOMBRES_PERMISO)) {
    if (c['agregar_' + k]) l.push(`Agregar ${NOMBRES_PERMISO[k]}: ${c['agregar_' + k].join(', ')}`);
    if (c['quitar_' + k]) l.push(`Quitar ${NOMBRES_PERMISO[k]}: ${c['quitar_' + k].join(', ')}`);
  }
  return l;
}
async function pintarPermisos() {
  const caja = $('permisos-lista');
  let d; try { d = await api('/api/permisos'); } catch { return; }
  const pend = d.solicitudes.filter(s => s.estado === 'pendiente');
  const recientes = d.solicitudes.filter(s => s.estado !== 'pendiente').slice(0, 5);
  caja.innerHTML = '';
  if (!pend.length) caja.insertAdjacentHTML('beforeend', '<p class="ayuda">No hay solicitudes pendientes.</p>');
  for (const s of [...pend, ...recientes]) {
    const div = document.createElement('div');
    div.className = 'permiso permiso-' + s.estado;
    div.innerHTML = `<strong></strong><small></small><ul></ul><div class="permiso-acciones"></div>`;
    div.querySelector('strong').textContent = `${s.nombre} · ${s.id}`;
    div.querySelector('small').textContent = (s.motivo ? s.motivo + ' · ' : '') + (s.estado === 'pendiente' ? 'pendiente' : s.estado + (s.por ? ' (' + s.por + ')' : ''));
    for (const t of describirPermiso(s.cambios)) { const li = document.createElement('li'); li.textContent = t; div.querySelector('ul').append(li); }
    if (s.estado === 'pendiente') {
      for (const [txt, acc] of [['✓ Aprobar', 'aprobar'], ['✕ Rechazar', 'rechazar']]) {
        const b = document.createElement('button'); b.textContent = txt;
        if (acc === 'rechazar') b.className = 'despedir-txt';
        b.addEventListener('click', async () => {
          try { const r = await api(`/api/permisos/${s.id}/${acc}`, 'POST', {}); avisoEquipo(r.texto); await recargarConfig(); }
          catch (err) { avisoEquipo(err.message, true); }
          pintarPermisos();
        });
        div.querySelector('.permiso-acciones').append(b);
      }
    }
    caja.append(div);
  }
}

$('nueva-area').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const ar = await api('/api/areas', 'POST', { nombre: f.nombre.value, icono: f.icono.value });
    f.reset();
    avisoEquipo(`Área ${ar.icono} ${ar.nombre} creada: ya tiene su sala.`);
    await recargarConfig();
  } catch (err) { avisoEquipo(err.message, true); }
});

$('contratar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const boton = f.querySelector('button');
  boton.disabled = true;
  try {
    const a = await api('/api/agentes', 'POST', { nombre: f.nombre.value, rol: f.rol.value, area: f.area.value, rolId: f.rolId.value });
    f.reset();
    avisoEquipo(`¡${a.nombre} contratado! Mira cómo llega a su nuevo escritorio.`);
    await recargarConfig();
  } catch (err) { avisoEquipo(err.message, true); }
  boton.disabled = false;
});

// ---------- barra de gastos ----------
let periodo = 'hoy';
const dinero = (usd) => usd >= 100 ? '$' + usd.toFixed(0) : usd >= 1 ? '$' + usd.toFixed(2) : usd > 0 ? '$' + usd.toFixed(3) : '$0';
const miles = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n);

async function actualizarGastos() {
  if (!CONFIG) return;
  let g;
  try { g = await api('/api/gastos?periodo=' + periodo); } catch { return; }
  $('total').textContent = dinero(g.total);
  if (g.periodo === 'hoy') oficina.setGastos?.(g.total);
  const filas = todos().map(a => ({ a, v: g.porAgente[a.id] || { usd: 0, tokens: 0, mensajes: 0 } }));
  filas.sort((x, y) => y.v.usd - x.v.usd);
  if (g.sinAgente.usd > 0) filas.push({ a: { id: null, nombre: 'Sin agente', rol: 'Sesiones fuera de las carpetas de tus agentes' }, v: g.sinAgente });
  const max = Math.max(...filas.map(f => f.v.usd), 0.000001);
  const cont = $('gastos');
  cont.innerHTML = '';
  for (const { a, v } of filas) {
    const color = a.id ? colorDe(a) : '#6b7080';
    const chip = document.createElement('button');
    chip.className = 'gasto' + (v.usd > 0 ? '' : ' cero');
    chip.title = `${a.nombre} — ${a.rol}\n${dinero(v.usd)} · ${miles(v.tokens)} tokens · ${v.mensajes} respuestas`;
    chip.innerHTML = `<span class="punto"></span><span class="nombre"></span><span class="monto"></span><span class="barrita"><i></i></span>`;
    chip.querySelector('.punto').style.background = color;
    chip.querySelector('.nombre').textContent = (a.esJefe ? '👑 ' : '') + a.nombre;
    chip.querySelector('.monto').textContent = dinero(v.usd);
    const i = chip.querySelector('.barrita i');
    i.style.width = (v.usd / max * 100) + '%';
    i.style.background = color;
    if (a.id) {
      chip.addEventListener('click', () => abrirChat(a.id));
      chip.addEventListener('mouseenter', () => oficina.resaltar(a.id));
      chip.addEventListener('mouseleave', () => oficina.resaltar(chatAgente));
    } else chip.disabled = true;
    cont.appendChild(chip);
  }
}

document.querySelectorAll('#periodos button').forEach(b => b.addEventListener('click', () => {
  periodo = b.dataset.periodo;
  document.querySelectorAll('#periodos button').forEach(x => x.classList.toggle('activo', x === b));
  actualizarGastos();
}));

iniciar().catch(e => { $('plano').textContent = 'Error: ' + e.message; console.error(e); });


// ---------- avisos de los agentes (notificaciones) ----------
function mostrarAviso(ev) {
  const caja = document.createElement('button');
  caja.className = 'aviso';
  caja.innerHTML = `<strong></strong><span></span><small>${ev.permiso ? 'Clic para aprobar o rechazar' : ev.tarea ? 'Clic para ver la tarea' : 'Clic para abrir el chat'}</small>`;
  caja.querySelector('strong').textContent = `🔔 ${ev.nombre}`;
  caja.querySelector('span').textContent = ev.texto;
  caja.addEventListener('click', () => {
    if (ev.permiso) { abrirChat(CONFIG.jefe.id).then(() => { mostrarVista('equipo'); }); }
    else if (ev.tarea && typeof abrirTarea === 'function') { mostrarVistaPrincipal('pipeline'); cargarTareas().then(() => abrirTarea(ev.tarea)); }
    else abrirChat(ev.agente);
    caja.remove();
  });
  $('avisos').prepend(caja);
  setTimeout(() => caja.classList.add('visible'), 20);
  setTimeout(() => caja.remove(), 60000);
  // notificación del sistema (si diste permiso) y sonido corto
  if ('Notification' in window && Notification.permission === 'granted') {
    const n = new Notification(`🔔 ${ev.nombre}`, { body: ev.texto });
    n.onclick = () => { window.focus(); abrirChat(ev.agente); };
  }
  try {
    const ac = new AudioContext(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.value = 0.05; o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + 0.15);
  } catch {}
}
// Pedir permiso de notificaciones del sistema al primer clic en la página
document.addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}, { once: true });
