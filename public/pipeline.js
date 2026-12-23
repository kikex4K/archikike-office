// Pipeline de tareas (tablero Kanban con aprobación). Usa utilidades de app.js:
// $, api, CONFIG, todos, agentePor, colorDe, formatear, escaparHTML, hace, abrirChat, dinero.
let TAREAS = [];
let EN_MARCHA = [];
const COLUMNAS = [
  { id: 'pendiente', titulo: 'Pendiente', estados: ['pendiente', 'correcciones'] },
  { id: 'en_progreso', titulo: 'En progreso', estados: ['en_progreso', 'enviando'] },
  { id: 'pregunta', titulo: 'Preguntas', estados: ['pregunta'] },
  { id: 'espera_aprobacion', titulo: 'Espera aprobación', estados: ['espera_aprobacion'] },
  { id: 'completada', titulo: 'Completada', estados: ['completada'] },
];
const ETIQUETA_PRIORIDAD = { urgente: '🔴 Urgente', alta: '🟠 Alta', media: '🟡 Media', baja: '⚪ Baja' };

// ---------- vistas ----------
function mostrarVistaPrincipal(v) {
  $('vista-oficina').hidden = v !== 'oficina';
  $('vista-pipeline').hidden = v !== 'pipeline';
  document.querySelectorAll('#vistas button').forEach(b => b.classList.toggle('activo', b.dataset.vista === v));
  if (v === 'pipeline') cargarTareas();
}
document.querySelectorAll('#vistas button').forEach(b => b.addEventListener('click', () => mostrarVistaPrincipal(b.dataset.vista)));

async function cargarTareas() {
  try {
    const r = await api('/api/tareas');
    TAREAS = r.tareas; EN_MARCHA = r.enMarcha || [];
  } catch { return; }
  const porAprobar = TAREAS.filter(t => t.estado === 'espera_aprobacion' || t.estado === 'pregunta').length;
  $('pendientes-aprobar').hidden = !porAprobar;
  $('pendientes-aprobar').textContent = porAprobar;
  if (!$('vista-pipeline').hidden) pintarTablero();
  oficina?.setTareas?.(TAREAS, EN_MARCHA);
}
setInterval(cargarTareas, 4000);
window.oficinaLista.then(() => setTimeout(cargarTareas, 800));

function llenarFiltro() {
  const sel = $('filtro-agente');
  const actual = sel.value;
  sel.innerHTML = '<option value="">Todo el equipo</option>';
  for (const a of todos()) {
    const o = document.createElement('option');
    o.value = a.id; o.textContent = (a.esJefe ? '👑 ' : '') + a.nombre;
    sel.appendChild(o);
  }
  sel.value = actual;
}
$('filtro-agente').addEventListener('change', pintarTablero);
$('ver-auto').addEventListener('change', pintarTablero);

function pintarTablero() {
  if (!CONFIG) return;
  llenarFiltro();
  const filtro = $('filtro-agente').value;
  const verAuto = $('ver-auto').checked;
  const visibles = TAREAS.filter(t => (!filtro || t.asignado === filtro) && (verAuto || !t.automatica));
  const tablero = $('tablero');
  tablero.innerHTML = '';
  for (const col of COLUMNAS) {
    let lista = visibles.filter(t => col.estados.includes(t.estado));
    if (col.id === 'completada') lista = lista.slice().sort((a, b) => (b.completada || b.creada).localeCompare(a.completada || a.creada)).slice(0, 25);
    const div = document.createElement('div');
    div.className = 'columna col-' + col.id;
    div.innerHTML = `<h3>${col.titulo} <span>${lista.length}</span></h3><div class="tarjetas"></div>`;
    const cont = div.querySelector('.tarjetas');
    if (!lista.length) cont.innerHTML = '<p class="vacia">—</p>';
    for (const t of lista) cont.appendChild(tarjeta(t));
    tablero.appendChild(div);
  }
  const costo = TAREAS.reduce((s, t) => s + (t.costo || 0), 0);
  $('pipe-resumen').textContent = `${TAREAS.filter(t => t.estado !== 'completada').length} abiertas · ${dinero(costo)} en tareas`;
}

function tarjeta(t) {
  const a = agentePor(t.asignado) || { nombre: '¿?', rol: '' };
  const el = document.createElement('button');
  el.className = 'tarjeta';
  el.style.borderLeftColor = a.id ? colorDe(a) : '#6b7080';
  const futura = t.programadaPara && new Date(t.programadaPara) > new Date();
  const chips = [
    t.automatica ? '⏰ automática' : '',
    t.estado === 'correcciones' ? '🔁 correcciones' : '',
    t.estado === 'enviando' ? '✉️ enviando' : '',
    futura ? `📅 ${new Date(t.programadaPara).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '',
    t.prioridad !== 'media' ? ETIQUETA_PRIORIDAD[t.prioridad] : '',
    t.error && t.estado === 'pendiente' ? '⚠️ reintentando' : '',
  ].filter(Boolean);
  el.innerHTML = `<strong></strong><span class="quien"></span><span class="chips"></span><span class="pie"></span>`;
  el.querySelector('strong').textContent = t.tarea;
  el.querySelector('.quien').textContent = (a.esJefe ? '👑 ' : '') + a.nombre + (t.creadoPor && t.creadoPor !== 'tú' ? ` · de ${t.creadoPor}` : '');
  el.querySelector('.chips').textContent = chips.join(' · ');
  el.querySelector('.pie').textContent = `${hace(t.entregada || t.creada)}${t.costo ? ' · ' + dinero(t.costo) : ''}`;
  if (EN_MARCHA.includes(t.id)) el.classList.add('trabajando');
  el.addEventListener('click', () => abrirTarea(t.id));
  return el;
}

// ---------- detalle de una tarea ----------
function abrirTarea(id) {
  const t = TAREAS.find(x => x.id === id);
  if (!t) return;
  const a = agentePor(t.asignado) || { nombre: '¿?' };
  const conEnvio = Array.isArray(a.herramientasConAprobacion) && a.herramientasConAprobacion.length > 0;
  const c = $('dlg-cuerpo');
  c.innerHTML = `
    <h2></h2>
    <p class="meta"></p>
    <details class="brief" open><summary>Brief</summary><div class="texto desc"></div></details>
    <div class="bloque-pregunta" hidden><h4>❓ ${escaparHTML(a.nombre)} necesita información</h4><div class="texto preg"></div>
      <textarea id="t-respuesta" rows="3" placeholder="Tu respuesta…"></textarea><button id="t-responder" class="primario">Responder y que siga</button></div>
    <div class="bloque-entrega" hidden><h4>📦 Entrega</h4><div class="texto entrega"></div></div>
    <div class="bloque-envio" hidden><h4>✉️ Confirmación de envío</h4><div class="texto envio"></div></div>
    <div class="acciones-aprobar" hidden>
      <button id="t-aprobar" class="primario">✓ Aprobar</button>
      ${conEnvio ? `<button id="t-enviar" class="dorado">${a.rolId === 'correo' ? '✉️ Aprobar y enviar' : '🚀 Aprobar y ejecutar'}</button>` : ''}
      <details><summary>✎ Pedir correcciones</summary><textarea id="t-correccion" rows="3" placeholder="Qué hay que cambiar…"></textarea><button id="t-corregir">Enviar correcciones</button></details>
    </div>
    <details class="historial"><summary>Historial</summary><ul></ul></details>
    <div class="acciones-pie"><button id="t-chat">💬 Abrir chat de ${escaparHTML(a.nombre)}</button><button id="t-borrar" class="peligro">🗑 Borrar tarea</button></div>
    <p id="t-aviso"></p>`;
  c.querySelector('h2').textContent = t.tarea;
  const futura = t.programadaPara && new Date(t.programadaPara) > new Date();
  c.querySelector('.meta').textContent = [
    `${a.esJefe ? '👑 ' : ''}${a.nombre}`, ETIQUETA_PRIORIDAD[t.prioridad], `Estado: ${t.estado.replace('_', ' ')}`,
    futura ? `Programada para ${new Date(t.programadaPara).toLocaleString('es-CO')}` : '',
    t.fechaVencimiento ? `Entrega: ${t.fechaVencimiento}` : '', `Creada por ${t.creadoPor}`, t.costo ? `Costo ${dinero(t.costo)}` : '',
  ].filter(Boolean).join(' · ');
  c.querySelector('.desc').innerHTML = formatear(t.descripcion || '(sin descripción)');
  if (t.estado === 'pregunta') { c.querySelector('.bloque-pregunta').hidden = false; c.querySelector('.preg').innerHTML = formatear(t.pregunta); }
  if (t.entrega) { c.querySelector('.bloque-entrega').hidden = false; c.querySelector('.entrega').innerHTML = formatear(t.entrega); c.querySelector('.brief').open = false; }
  if (t.confirmacionEnvio) { c.querySelector('.bloque-envio').hidden = false; c.querySelector('.envio').innerHTML = formatear(t.confirmacionEnvio); }
  if (t.estado === 'espera_aprobacion') c.querySelector('.acciones-aprobar').hidden = false;
  if (t.comentarios) {
    const d = document.createElement('details'); d.innerHTML = '<summary>Comentarios enviados</summary><div class="texto"></div>';
    d.querySelector('.texto').innerHTML = formatear(t.comentarios);
    c.querySelector('.historial').before(d);
  }
  const ul = c.querySelector('.historial ul');
  for (const h of t.historial || []) { const li = document.createElement('li'); li.textContent = `${new Date(h.fecha).toLocaleString('es-CO')} — ${h.texto}`; ul.appendChild(li); }

  const aviso = (txt, error) => { const p = $('t-aviso'); p.textContent = txt; p.className = error ? 'error' : 'ok'; };
  const accion = async (ruta, cuerpo, ok) => {
    try { await api(`/api/tareas/${t.id}${ruta}`, 'POST', cuerpo); await cargarTareas(); $('dlg-tarea').close(); avisoEquipoGlobal(ok); }
    catch (e) { aviso(e.message, true); }
  };
  c.querySelector('#t-aprobar')?.addEventListener('click', () => accion('/aprobar', {}, '✓ Tarea aprobada'));
  c.querySelector('#t-enviar')?.addEventListener('click', () => {
    if (confirm(`${a.nombre} ejecutará exactamente lo que está en la entrega (enviar o publicar). ¿Aprobar?`)) accion('/aprobar', { enviar: true }, `🚀 ${a.nombre} va a ejecutarlo`);
  });
  c.querySelector('#t-corregir')?.addEventListener('click', () => accion('/corregir', { comentarios: $('t-correccion').value }, '🔁 Correcciones enviadas'));
  c.querySelector('#t-responder')?.addEventListener('click', () => accion('/responder', { respuesta: $('t-respuesta').value }, '↩ Respuesta enviada'));
  c.querySelector('#t-chat').addEventListener('click', () => { $('dlg-tarea').close(); mostrarVistaPrincipal('oficina'); abrirChat(t.asignado); });
  c.querySelector('#t-borrar').addEventListener('click', async () => {
    if (!confirm('¿Borrar esta tarea del Pipeline?')) return;
    try { await api('/api/tareas/' + t.id, 'DELETE'); await cargarTareas(); $('dlg-tarea').close(); } catch (e) { aviso(e.message, true); }
  });
  $('dlg-tarea').showModal();
}

// ---------- nueva tarea ----------
$('nueva-tarea').addEventListener('click', () => {
  const c = $('dlg-cuerpo');
  c.innerHTML = `
    <h2>Nueva tarea</h2>
    <form id="f-tarea" class="f-tarea">
      <label>Título<input name="tarea" required maxlength="200" placeholder="Ej. 5 captions para el lanzamiento"></label>
      <label>Agente<select name="asignado" required></select></label>
      <label class="ancho">Brief<textarea name="descripcion" rows="6" placeholder="Qué necesitas, contexto, tono, formato de entrega…"></textarea></label>
      <label>Prioridad<select name="prioridad"><option value="media">🟡 Media</option><option value="alta">🟠 Alta</option><option value="urgente">🔴 Urgente</option><option value="baja">⚪ Baja</option></select></label>
      <label>Empezar desde (opcional)<input name="programadaPara" type="datetime-local"></label>
      <label>Fecha de entrega (opcional)<input name="fechaVencimiento" type="date"></label>
      <button class="primario ancho">Crear tarea</button>
      <p id="t-aviso" class="ancho"></p>
    </form>`;
  const sel = c.querySelector('select[name=asignado]');
  for (const a of CONFIG.agentes) {
    const o = document.createElement('option');
    o.value = a.id; o.textContent = `${a.nombre} — ${a.rol}`;
    sel.appendChild(o);
  }
  if ($('filtro-agente').value) sel.value = $('filtro-agente').value;
  c.querySelector('#f-tarea').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/api/tareas', 'POST', {
        tarea: f.tarea.value, asignado: f.asignado.value, descripcion: f.descripcion.value, prioridad: f.prioridad.value,
        programadaPara: f.programadaPara.value ? new Date(f.programadaPara.value).toISOString() : '', fechaVencimiento: f.fechaVencimiento.value,
      });
      $('dlg-tarea').close();
      await cargarTareas();
      avisoEquipoGlobal('📋 Tarea creada: el jefe se la lleva al agente');
    } catch (err) { $('t-aviso').textContent = err.message; $('t-aviso').className = 'error'; }
  });
  $('dlg-tarea').showModal();
});

// Aviso corto en la esquina (reutiliza el contenedor de avisos)
function avisoEquipoGlobal(texto) {
  const caja = document.createElement('div');
  caja.className = 'aviso visible corto';
  caja.textContent = texto;
  $('avisos').prepend(caja);
  setTimeout(() => caja.remove(), 4000);
}
