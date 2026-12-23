// La Ciudadela: vista de la oficina con datos reales. Misma interfaz que oficina-pixel.js y oficina3d.js.
// Usa de app.js y pipeline.js: api, abrirChat, abrirTarea, cargarTareas, formatear, dinero, hace.
import { crearMundo } from './mundo.js';

const HTML = `<main>
  <section id="mundo" aria-label="Ciudadela en 3D">
    <canvas id="lienzo" tabindex="0" aria-label="Vista 3D. Usa los botones de salones para moverte con el teclado."></canvas>
    <div id="rotulos"></div>
    <button id="luna" type="button" title="Cambiar el tope del día" aria-expanded="false"><b>…</b><span></span></button>
    <form id="topeF" hidden><p>La luna se eclipsa al acercarte. Es un aviso visual: no detiene a los agentes.</p><label for="tope">Tope del día en US$, precio API</label><div><input id="tope" type="number" min="0" step="any" inputmode="decimal"><button class="si">Guardar</button></div></form>
    <p id="carga" role="status">Encendiendo las antorchas…</p>
    <div id="arriba"><button id="volver" type="button" hidden>Ver toda la Ciudadela</button><button id="personalizar" type="button" aria-pressed="false">Personalizar</button></div>
    <div id="aviso" role="status" hidden></div>
    <nav id="salones" aria-label="Salones"></nav>
  </section>
  <aside>
    <div id="lista"></div>
    <section id="ficha" hidden>
      <button id="atras" type="button">Volver a la lista</button>
      <div id="detalle"></div>
      <label id="notaL" for="nota"></label><textarea id="nota" rows="3"></textarea>
      <div id="acciones"></div><button id="todo" type="button">Ver brief e historial</button>
    </section>
    <section id="taller" hidden>
      <h2>Personalizar</h2><p id="donde">Cada cambio viste el salón y a todo su equipo.</p>
      <label for="cual">Departamento</label><select id="cual"></select>
      <label for="nombre">Nombre en el letrero</label><input id="nombre" maxlength="22" autocomplete="off">
      ${[['color', 'Color del departamento'], ['decor', 'Decorado'], ['piedra', 'Piedra'], ['luz', 'Luz'], ['capa', 'Capas del equipo'], ['gorro', 'Distintivo del equipo']].map(([k, t]) => `<fieldset id="f-${k}"><legend>${t}</legend><div id="o-${k}"></div></fieldset>${k === 'color' ? '<label class="fila" for="libre">Otro color <input id="libre" type="color"></label>' : ''}`).join('')}
      <div class="pie"><button id="listo" class="si" type="button">Listo</button><button id="atodos" type="button">Copiar piedra, luz y equipo a todos</button><button id="restablecer" type="button">Restablecer salón</button></div>
    </section>
    <form id="mando"><label for="orden">Dale una orden a <span id="jefeN"></span></label>
      <div><input id="orden" autocomplete="off" placeholder="Ej.: un carrusel sobre dormir mejor"><button>Enviar</button></div></form>
  </aside>
</main>`;
const OPC = {
  color: [['Violeta', '#a86bff'], ['Índigo', '#5f7bff'], ['Azul', '#4f9dff'], ['Turquesa', '#2ec4a6'], ['Verde', '#56c98a'], ['Oro', '#e6b656'], ['Naranja', '#ff7a59'], ['Carmesí', '#ff3f5e'], ['Rosa', '#ff7ad1'], ['Plata', '#dfe2f2']],
  piedra: [['Noche', '#7a6cad'], ['Amatista', '#9a5fd0'], ['Hielo', '#7fa3cf'], ['Sangre', '#9c4a66'], ['Mármol', '#d3cfe6'], ['Obsidiana', '#40365f']],
  capa: [['Noche', ''], ['Amatista', '#5b2fa8'], ['Carmesí', '#7d1f38'], ['Plata', '#8d90a6'], ['Bosque', '#23563f'], ['Marino', '#22427d']],
  luz: [['Tenue', .5], ['Normal', 1], ['Intensa', 1.7]],
  decor: [['Atelier', 'contenido'], ['Pantalla', 'youtube'], ['Mesa redonda', 'ventas'], ['Engranajes', 'operaciones'], ['Tableros', 'anuncios'], ['Calabozo', 'seguridad'], ['Invernadero', 'sala-ig'], ['Biblioteca', 'empleo'], ['Cristales', 'cristales'], ['Observatorio', 'observatorio'], ['Forja', 'forja'], ['Vacío', 'vacio']],
  gorro: [['Capucha', ''], ['Orejas de lobo', 'lobo'], ['Cuernos', 'cuernos'], ['Alas', 'alas'], ['Corona', 'corona']],
};
// Colores del diseño aprobado; un área nueva usa el color que tenga en la oficina
const COLOR = { trono: '#a86bff', contenido: '#b46cff', youtube: '#5f7bff', ventas: '#4f9dff', operaciones: '#2ec4a6', anuncios: '#ff7a59', seguridad: '#ff3f5e', 'sala-ig': '#56c98a', empleo: '#e6b656' };
// Orden en que las áreas nuevas ocupan los salones libres del castillo
const LIBRES = ['operaciones', 'empleo', 'anuncios', 'ventas', 'contenido', 'youtube', 'seguridad', 'sala-ig'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ESPERA = 6000, LOCAL = 'ciudadela-estilos';

class Ciudadela {
  constructor(contenedor, eventos) {
    this.ev = eventos; this.raiz = contenedor.attachShadow({ mode: 'open' });
    this.raiz.innerHTML = `<link rel="stylesheet" href="/ciudadela/ciudadela.css">${HTML}`;
    this.$ = id => this.raiz.getElementById(id);
    this.tareas = []; this.cola = []; this.enMarcha = []; this.estados = {}; this.ocultas = new Set();
    this.gasto = null; this.tope = 0; this.diff = {}; this.base = {}; this.foco = null; this.abierta = null; this.firma = '';
    // C es lo que ve el mundo 3D
    const yo = this;
    this.C = { AREAS: [], est: {}, nom: {}, estilos: {}, jefe: '', eclipse: 0, resaltado: null, get foco() { return yo.foco }, get abierta() { return yo.abierta?.asignado },
      elegirSalon: id => { if (yo.abierta) yo.cerrar(); yo.elegirSalon(id) }, abrirAgente: id => yo.abrirAgente(id), sobre: (id, e) => yo.ev.hover?.(id, e) };
    document.body.classList.add('ciudadela'); this.escuchar();
  }

  async cargar() {
    const l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@600;800&family=Orbitron:wght@500&family=Rajdhani:wght@500;600;700&display=swap'; document.head.append(l);
    const hoja = this.raiz.querySelector('link'); if (!hoja.sheet) await new Promise(r => { hoja.onload = hoja.onerror = r });
    await Promise.race([document.fonts.load('600 15px Cinzel').catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
    let local = {}; try { local = JSON.parse(localStorage.getItem(LOCAL)) || {} } catch {}
    try { const d = await api('/api/ciudadela'); this.servidor = true; this.diff = d.estilos; this.tope = d.tope;
      if (!Object.keys(d.estilos).length && !d.tope && (local.estilos || local.tope)) { this.diff = local.estilos || {}; this.tope = local.tope || 0; this.guardar(true) }
    } catch { this.servidor = false; this.diff = local.estilos || {}; this.tope = local.tope || 0 }
    this.$('donde').textContent = 'Cada cambio viste el salón y a todo su equipo. Se guarda ' + (this.servidor ? 'en tu oficina.' : 'solo en este navegador hasta que reinicies la oficina.');
  }

  construir(config) {
    document.getElementById('titulo').textContent = 'La Ciudadela';
    const firma = JSON.stringify([config.jefe.id, config.jefe.nombre, config.areas.map(a => [a.id, a.nombre, a.color]), config.agentes.map(a => [a.id, a.nombre, a.area])]);
    this.config = config; if (firma === this.firmaC) return; this.firmaC = firma;
    const { C } = this; C.jefe = config.jefe.id; C.nom = Object.fromEntries([config.jefe, ...config.agentes].map(a => [a.id, a.nombre]));
    C.sala = { trono: 'trono' }; const libres = LIBRES.filter(s => !config.areas.some(a => a.id === s));
    for (const a of config.areas) if (COLOR[a.id]) C.sala[a.id] = a.id;
    for (const a of config.areas) if (!COLOR[a.id] && libres.length) C.sala[a.id] = libres.shift();
    const area = (id, n, color, g) => { this.base[id] = { nombre: n, color: COLOR[id] || color || '#a86bff', piedra: '#7a6cad', capa: '', luz: 1, decor: C.sala[id] || 'cristales', gorro: '' }; return { id, n, g, c: this.base[id].color } };
    this.base = {}; C.AREAS = [area('trono', 'Salón del trono', '', [config.jefe.id]), ...config.areas.map(a => area(a.id, a.nombre, a.color, config.agentes.filter(x => x.area === a.id).map(x => x.id)))];
    C.estilos = Object.fromEntries(C.AREAS.map(a => [a.id, { ...this.base[a.id], ...this.diff[a.id] }]));
    if (this.foco && !C.estilos[this.foco]) this.foco = null;
    this.$('jefeN').textContent = config.jefe.nombre; this.recalcular(true);
    if (this.mundo) { this.mundo.destruir(); const v = this.$('lienzo'); v.replaceWith(v.cloneNode()) }
    try { this.mundo = crearMundo(C, this.$) } catch (e) { console.error(e); this.mundo = null; this.$('carga').hidden = false; this.$('carga').textContent = 'No se pudo dibujar la Ciudadela. La lista sigue funcionando.' }
  }

  // ---------- datos en vivo ----------
  setEstados(e) { this.estados = e; this.recalcular() }
  setTareas(tareas, enMarcha) { this.tareas = tareas; this.enMarcha = enMarcha; this.listas = true; this.recalcular() }
  setGastos(usd) { this.gasto = usd; this.gastoEn = Date.now(); this.pintarLuna() }
  resaltar(id) { this.C.resaltado = id }
  enviarRobot(de, a, texto, icono) { if (de === this.C.jefe) this.C.vuelo?.(a, 'orden'); else this.C.vuelo?.(de, 'entrega') }

  recalcular(todo) {
    const { C } = this; if (!C.AREAS.length) return;
    this.cola = this.tareas.filter(t => (t.estado === 'espera_aprobacion' || t.estado === 'pregunta') && !this.ocultas.has(t.id));
    const curro = new Set(this.tareas.filter(t => this.enMarcha.includes(t.id) || t.estado === 'en_progreso' || t.estado === 'enviando').map(t => t.asignado));
    for (const id in C.nom) { const t = this.cola.filter(x => x.asignado === id); C.est[id] = t.some(x => x.estado === 'pregunta') ? 'duda' : t.length ? 'pide' : this.estados[id]?.estado === 'trabajando' || curro.has(id) ? 'trabaja' : 'descansa' }
    if (this.abierta) { const t = this.cola.find(x => x.id === this.abierta.id); if (!t || t.estado !== this.abierta.estado) { this.cerrar(); this.avisar('Esa tarea ya cambió de estado.') } }
    const f = JSON.stringify([this.listas, this.cola.map(t => [t.id, t.estado, t.tarea]), C.est, Object.keys(C.nom).map(i => C.est[i] === 'trabaja' && this.estados[i]?.actividad)]);
    if (todo || f !== this.firma) { this.firma = f; this.pintar() }
  }

  // ---------- lista, luna y salones ----------
  pintar() {
    const { C } = this, n = this.cola.length, ids = Object.keys(C.nom), que = v => ids.filter(i => C.est[i] === v), tr = que('trabaja');
    this.$('lista').innerHTML = `<h2>${!this.listas ? 'Leyendo tus tareas…' : n === 1 ? 'Una cosa te espera' : n ? n + ' cosas te esperan' : 'Nada te espera'}</h2>
      <p>${!this.listas ? '' : n ? 'El resto del equipo sigue sin ti.' : 'La Ciudadela está en calma.'}</p>
      <ul>${this.cola.map(t => `<li class="${t.estado === 'pregunta' ? 'duda' : 'pide'}"><button type="button" data-t="${esc(t.id)}"><strong>${esc(t.tarea)}</strong><span>${esc(C.nom[t.asignado] || 'Agente retirado')} · ${t.estado === 'pregunta' ? 'te pregunta' : 'espera tu sí'}</span></button></li>`).join('')}</ul>
      <h3>El equipo ahora</h3>
      ${tr.map(i => `<button type="button" class="t" data-g="${esc(i)}"><strong>${esc(C.nom[i])}</strong><span>${esc(this.estados[i]?.estado === 'trabajando' && this.estados[i].actividad || 'Trabajando')}</span></button>`).join('')}
      ${[['Trabajando', tr.length], ['Esperan tu sí', que('pide').length], ['Con preguntas', que('duda').length], ['Descansando', que('descansa').length]].map(([t, v]) => `<div class="est"><span>${t}</span><b>${v}</b></div>`).join('')}`;
    this.pintarSalones(); if (!this.$('taller').hidden) this.pintarTaller();
  }
  pintarSalones() {
    this.$('salones').innerHTML = this.C.AREAS.map(a => { const e = this.C.estilos[a.id]; return `<button type="button" data-s="${esc(a.id)}" aria-pressed="${this.foco === a.id}" style="--c:${esc(e.color)}"><i></i>${esc(e.nombre)}</button>` }).join('');
  }
  pintarLuna() {
    const [b, s] = this.$('luna').children; b.textContent = this.gasto == null ? '…' : 'US$ ' + this.gasto.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    s.textContent = this.tope ? `hoy, de un tope de US$ ${this.tope.toLocaleString('es-CO')}` : 'hoy. Toca para poner un tope';
    const e = this.tope ? Math.min(1, (this.gasto || 0) / this.tope) : 0; if (Math.abs(e - this.C.eclipse) > .002 || e === 0 || e === 1) if (e !== this.C.eclipse) { this.C.eclipse = e; this.C.pintarLuna?.() }
  }
  elegirSalon(id) { clearTimeout(this.vuelta); this.foco = id; this.$('volver').hidden = !id; this.pintarSalones(); if (!this.$('taller').hidden) this.pintarTaller(); this.C.mover?.(); this.raiz.querySelector('#salones [aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }
  areaDe(id) { return this.C.AREAS.find(a => a.g.includes(id)) }

  // ---------- ficha: aprobar, corregir, responder ----------
  abrirAgente(id) { const t = this.cola.find(x => x.asignado === id); if (t) this.abrir(t); else this.ev.click(id) }
  abrir(t) {
    const { $, C } = this, duda = t.estado === 'pregunta', ag = this.config.agentes.find(a => a.id === t.asignado), ejecuta = !!ag?.herramientasConAprobacion?.length;
    if (!$('taller').hidden) this.cerrarTaller();
    this.abierta = t; this.elegirSalon(this.areaDe(t.asignado)?.id || null);
    $('lista').hidden = true; $('ficha').hidden = false; $('ficha').scrollTop = 0; $('nota').value = '';
    $('detalle').innerHTML = `<h2>${esc(t.tarea)}</h2><p class="q">${esc(C.nom[t.asignado] || 'Agente retirado')} · ${esc(hace(t.entregada || t.creada))}${t.costo ? ' · ' + dinero(t.costo) + ' a precio API' : ''}</p><blockquote>${formatear((duda ? t.pregunta : t.entrega) || '(sin texto)')}</blockquote>`;
    $('notaL').textContent = duda ? 'Tu respuesta' : 'Corrección, si hace falta';
    $('acciones').innerHTML = duda ? '<button class="si" data-a="responder" type="button">Responder</button>'
      : `<button class="${ejecuta ? '' : 'si'}" data-a="aprobar" type="button">${ejecuta ? 'Aprobar sin ejecutar' : 'Aprobar'}</button>${ejecuta ? `<button class="si" data-a="ejecutar" type="button">${ag.rolId === 'correo' ? 'Aprobar y enviar' : 'Aprobar y ejecutar'}</button>` : ''}<button data-a="corregir" type="button">Pedir corrección</button>`;
    $('atras').focus({ preventScroll: true });
  }
  cerrar() { this.abierta = null; this.$('ficha').hidden = true; this.$('lista').hidden = false }
  async decidir(a) {
    const t = this.abierta, nota = this.$('nota').value.trim(), quien = this.C.nom[t.asignado] || 'el agente'; if (!t) return;
    if ((a === 'corregir' || a === 'responder') && !nota) { this.$('nota').focus(); return this.avisar(a === 'responder' ? 'Escribe tu respuesta primero.' : 'Escribe qué debe cambiar.') }
    if (a[0] === 'a' && nota) { this.$('nota').focus(); return this.avisar('Escribiste una corrección. Envíala o bórrala para aprobar.') }
    if (a === 'aprobar' || a === 'corregir' || a === 'responder') {
      this.soltar();   // si había otra decisión en espera, se envía ya
      this.espera = { t, ruta: a, cuerpo: a === 'corregir' ? { comentarios: nota } : a === 'responder' ? { respuesta: nota } : {}, reloj: setTimeout(() => this.soltar(), ESPERA) };
      this.irse(t, a === 'aprobar' ? 'cielo' : 'orden');
      return this.avisar(a === 'aprobar' ? 'Aprobado.' : a === 'corregir' ? `Corrección para ${quien}.` : `Respuesta para ${quien}.`, () => {
        const e = this.espera; if (!e || e.t !== t) return; clearTimeout(e.reloj); this.espera = null; this.ocultas.delete(t.id); this.recalcular(); const v = this.cola.find(x => x.id === t.id); if (v) { this.abrir(v); this.$('nota').value = nota }
      });
    }
    // Enviar o publicar no se puede deshacer: se confirma antes y va de inmediato
    if (!confirm(`${quien} ejecutará exactamente lo que está en la entrega (enviar o publicar). ¿Aprobar?`)) return;
    this.irse(t, 'cielo'); await this.mandar(t, 'aprobar', { enviar: true }, `${quien} va a ejecutarlo.`);
  }
  irse(t, tipo) { this.ocultas.add(t.id); this.C.vuelo?.(t.asignado, tipo); this.cerrar(); this.recalcular(); this.vuelta = setTimeout(() => { if (!this.abierta) this.elegirSalon(null) }, 1500) }
  soltar(saliendo) { const e = this.espera; if (!e) return; clearTimeout(e.reloj); this.espera = null; return this.mandar(e.t, e.ruta, e.cuerpo, '', saliendo) }
  async mandar(t, ruta, cuerpo, ok, saliendo) {
    try {
      const r = await fetch(`/api/tareas/${t.id}/${ruta}`, { method: 'POST', keepalive: !!saliendo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const d = await r.json(); if (!r.ok || d.error) throw new Error(d.error || 'Error ' + r.status);
      if (ok) this.avisar(ok);
    } catch (e) { this.avisar(`No se guardó «${t.tarea.slice(0, 60)}»: ${e.message}`) }
    await cargarTareas(); this.ocultas.delete(t.id); this.recalcular();
  }
  avisar(texto, deshacer) {
    const a = this.$('aviso'); clearTimeout(this.reloj); a.hidden = false; a.innerHTML = `<span>${esc(texto)}</span>`;
    if (deshacer) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Deshacer'; b.onclick = () => { a.hidden = true; deshacer() }; a.append(b) }
    this.reloj = setTimeout(() => { a.hidden = true }, ESPERA);
  }

  // ---------- personalizar por departamento ----------
  pintarTaller() {
    const { $, C } = this, id = this.foco || 'trono', e = C.estilos[id], act = this.raiz.activeElement;
    $('cual').innerHTML = C.AREAS.map(a => `<option value="${esc(a.id)}"${a.id === id ? ' selected' : ''}>${esc(C.estilos[a.id].nombre)}</option>`).join('');
    if (act !== $('nombre')) $('nombre').value = e.nombre; $('libre').value = e.color;
    for (const k in OPC) $('o-' + k).innerHTML = OPC[k].map(([n, v]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${v === e[k]}">${/color|piedra|capa/.test(k) ? `<i style="background:${v || '#41356a'}"></i>` : ''}${n}</button>`).join('');
    $('f-decor').hidden = id === 'trono';
  }
  abrirTaller() { const { $ } = this; if (this.abierta) this.cerrar(); $('taller').hidden = false; $('lista').hidden = $('mando').hidden = true; $('personalizar').setAttribute('aria-pressed', true); this.elegirSalon(this.foco || this.C.AREAS[1]?.id || 'trono'); $('taller').scrollTop = 0 }
  cerrarTaller() { const { $ } = this; $('taller').hidden = true; $('mando').hidden = false; if (!this.abierta) $('lista').hidden = false; $('personalizar').setAttribute('aria-pressed', false) }
  // Solo se guarda lo que difiere del diseño base
  cambiar(f) {
    const { C } = this; f(C.estilos); this.diff = { ...this.diff };
    for (const id in C.estilos) { const d = {}; for (const k in this.base[id]) if (C.estilos[id][k] !== this.base[id][k]) d[k] = C.estilos[id][k]; if (Object.keys(d).length) this.diff[id] = d; else delete this.diff[id] }
    C.vestir?.(); this.pintarSalones(); if (!this.$('taller').hidden) this.pintarTaller(); this.guardar();
  }
  guardar(ya) {
    const d = { estilos: this.diff, tope: this.tope }; try { localStorage.setItem(LOCAL, JSON.stringify(d)) } catch {}
    if (!this.servidor) return; clearTimeout(this.grabar); this.pendiente = d;
    this.grabar = setTimeout(() => this.grabarYa(), ya ? 0 : 500);
  }
  grabarYa(saliendo) {
    const d = this.pendiente; if (!d) return; clearTimeout(this.grabar); this.pendiente = null;
    fetch('/api/ciudadela', { method: 'PUT', keepalive: !!saliendo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
      .then(async r => { if (!r.ok) throw new Error((await r.json()).error) }).catch(e => this.avisar('No se guardó el cambio en la oficina: ' + e.message));
  }
  conDeshacer(texto, f) { const antes = JSON.stringify(this.C.estilos); this.cambiar(f); this.avisar(texto, () => this.cambiar(E => Object.assign(E, JSON.parse(antes)))) }

  // ---------- eventos ----------
  escuchar() {
    const { $ } = this, en = (id, ev, f) => $(id).addEventListener(ev, f), todo = () => { this.cerrarTaller(); this.cerrar(); this.elegirSalon(null) };
    en('lista', 'click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.g) return this.ev.click(b.dataset.g); const t = this.cola.find(x => x.id === b.dataset.t); if (t) this.abrir(t) });
    en('salones', 'click', e => { const b = e.target.closest('[data-s]'); if (!b) return; if (this.abierta) this.cerrar(); this.elegirSalon(this.foco === b.dataset.s && $('taller').hidden ? null : b.dataset.s) });
    en('volver', 'click', todo); en('atras', 'click', todo); en('listo', 'click', todo);
    en('acciones', 'click', e => { const a = e.target.dataset.a; if (a && this.abierta) this.decidir(a) });
    en('todo', 'click', () => { if (this.abierta) abrirTarea(this.abierta.id) });
    en('personalizar', 'click', () => $('taller').hidden ? this.abrirTaller() : todo());
    en('taller', 'click', e => { const b = e.target.closest('[data-k]'); if (!b) return; const { k, v } = b.dataset; this.cambiar(E => E[this.foco][k] = k === 'luz' ? +v : v); this.raiz.querySelector(`[data-k="${k}"][data-v="${v}"]`)?.focus({ preventScroll: true }) });
    en('cual', 'change', e => this.elegirSalon(e.target.value));
    en('nombre', 'input', e => { const v = e.target.value.trim(); if (v) this.cambiar(E => E[this.foco].nombre = v) }); en('nombre', 'blur', () => { if (!$('taller').hidden) $('nombre').value = this.C.estilos[this.foco || 'trono'].nombre });
    en('libre', 'input', e => this.cambiar(E => E[this.foco].color = e.target.value));
    en('restablecer', 'click', () => this.conDeshacer('Salón restablecido.', E => E[this.foco] = { ...this.base[this.foco] }));
    en('atodos', 'click', () => this.conDeshacer('Piedra, luz y equipo copiados a todos los salones.', E => { const { piedra, luz, capa, gorro } = E[this.foco]; for (const k in E) Object.assign(E[k], { piedra, luz, capa, gorro }) }));
    const verTope = si => { $('topeF').hidden = !si; $('luna').setAttribute('aria-expanded', si); if (si) { $('tope').value = this.tope || ''; $('tope').focus() } };
    en('luna', 'click', () => verTope($('topeF').hidden));
    en('topeF', 'submit', e => { e.preventDefault(); this.tope = Math.max(0, Math.min(100000, Number($('tope').value) || 0)); this.guardar(true); this.pintarLuna(); verTope(false); $('luna').focus(); this.avisar(this.tope ? 'Tope guardado.' : 'Sin tope: la luna queda llena.') });
    en('mando', 'submit', async e => {
      e.preventDefault(); const t = $('orden').value.trim(), caja = document.getElementById('chat-texto'); if (!t) return $('orden').focus();
      if (caja.value.trim()) return this.avisar('Tienes un mensaje sin enviar en el chat. Envíalo o bórralo primero.');
      try { await this.ev.click(this.C.jefe) } catch (x) { return this.avisar('No pude abrir el chat: ' + x.message) }
      caja.value = t; $('orden').value = '';
      if (document.getElementById('chat-enviar').disabled) return this.avisar(this.C.nom[this.C.jefe] + ' está respondiendo. Tu orden quedó escrita en el chat.');
      document.getElementById('chat-form').requestSubmit();
    });
    // En captura: si el chat o una ventana están abiertos, Escape es de ellos
    document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !document.getElementById('chat').hidden || document.querySelector('dialog[open]')) return; if (!$('topeF').hidden) return verTope(false); if (this.foco || this.abierta || !$('taller').hidden) todo() }, true);
    addEventListener('pagehide', () => { this.soltar(true); this.grabarYa(true) });
    setInterval(async () => { if (this.gastoEn && Date.now() - this.gastoEn > 45000 && !document.hidden) try { this.setGastos((await api('/api/gastos?periodo=hoy')).total) } catch {} }, 30000);
  }
}
window.Oficina = Ciudadela;
window.__resolverOficina?.();
