// Oficina en pixel art, al estilo de BeeKeeper: una sala isométrica por área (en panal),
// cada agente es un trabajador pixel que teclea cuando trabaja, se duerme cuando no tiene nada
// y saluda cuando recibe o entrega una tarea. Misma interfaz que oficina3d.js
// (cargar, construir, setEstados, resaltar, enviarRobot), así app.js no cambia.
//
// Arte (salas y personajes en /pixel): BeeKeeper, https://github.com/ranucho/beekeeper
// Licencia MIT © 2026 Ran Aviv (ver /pixel/LICENSE-BeeKeeper.txt).

const BASE = '/pixel'
const ROOM_W = 392, ROOM_H = 344, GAP = 40
const POR_SALA = 5                                   // como mucho 5 trabajadores por sala; si hay más, se abre otra
// Puntos de los pies dentro de una sala (en píxeles de la sala), escalonados para que no se tapen los globos
const PUESTOS = [[118, 262], [236, 256], [176, 226], [96, 214], [256, 208], [176, 286]]
  .map(([x, y]) => ({ x: x / 352 * ROOM_W, y: y / 319 * ROOM_H }))
// Sala de cada área (se puede cambiar con "sala" en el área de config.json)
const SALA_AREA = {
  ventas: 'office', anuncios: 'arcade', contenido: 'art-studio', operaciones: 'lab',
  empleo: 'library', seguridad: 'cyberpunk',
}
const SALA_JEFE = 'studio-office'
const SALAS_LIBRES = ['workspace', 'coffee-shop', 'music-room', 'spaceship', 'wizard-tower', 'ski-cabin', 'island',
  'jungle', 'desert', 'underwater', 'pirate-cabin', 'candy-land']
// Personajes (se puede fijar con "pixel" en el agente de config.json)
const PERSONAJES = ['claude', 'Explore', 'brand-agent', 'claude-code-guide', 'code-builder', 'codex', 'doc-updater',
  'general-purpose', 'i18n-agent', 'linter', 'qa-auditor', 'statusline-setup', 'test-writer', 'ui-agent',
  'ui-ux-designer', 'ux-agent', 'visual-agent']
const PERSONAJE_JEFE = 'Plan'
const ANIMS = ['idle', 'type', 'sleep', 'wave']
const COLOR = { trabajando: '#22c55e', esperando: '#f59e0b', inactiva: '#94a3b8', durmiendo: '#64748b', recado: '#a855f7' }
const FONDO = '#1b1530'
// Modo foto (?foto en la URL): todos en su puesto tecleando, para capturas. Solo cambia la vista.
const MODO_FOTO = new URLSearchParams(location.search).has('foto')
const FUENTE = '"Silkscreen", "Press Start 2P", monospace'

// Estilos elegidos con 🎨 Personalizar: se guardan en este navegador
const CLAVE = 'oficina-pixel-estilos'
const leerEstilos = () => { try { const e = JSON.parse(localStorage.getItem(CLAVE) || '{}'); return { agentes: e.agentes || {}, salas: e.salas || {} } } catch { return { agentes: {}, salas: {} } } }
const guardarEstilos = (e) => { try { localStorage.setItem(CLAVE, JSON.stringify(e)) } catch {} }
const TODAS_SALAS = [SALA_JEFE, ...new Set([...Object.values(SALA_AREA), ...SALAS_LIBRES])]

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const cargarImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src })
const cargarJSON = async (src) => { try { return await (await fetch(src)).json() } catch { return null } }

export class Oficina {
  constructor(contenedor, eventos = {}) {
    this.cont = contenedor
    this.eventos = eventos
    this.estados = {}
    this.llamados = {}        // id -> hasta cuándo saluda por una tarea recién recibida
    this.vuelos = []          // carpetas volando entre salas: { de, a, icono, inicio }
    this.saludos = {}         // id -> hasta cuándo hace "wave"
    this.salas = []           // [{ titulo, color, img, x, y, agentes: [{ agente, puesto }] }]
    this.pos = {}             // id -> { x, y } (pies, en coordenadas del mundo)
    this.cajas = []           // zonas clicables de la última pintada
    this.sel = null
    this.hover = null
    this.cam = { x: 0, y: 0, z: 1 }
    this.ajustada = false
    this.sprites = {}         // personaje -> anim -> { meta, frames: [img] }
    this.imgSalas = {}
  }

  async cargar() {
    const c = document.createElement('canvas')
    c.className = 'oficina-pixel'
    c.style.cssText = 'width:100%;height:100%;display:block;image-rendering:pixelated;cursor:grab;touch-action:none;background:' + FONDO
    this.cont.innerHTML = ''
    this.cont.appendChild(c)
    this.canvas = c
    this.ctx = c.getContext('2d')
    try { await document.fonts?.load?.(`10px ${FUENTE}`) } catch {}
    this._eventos()
    this._textos()
    this._botonPersonalizar()
    new ResizeObserver(() => this._tamano()).observe(this.cont)
    this._tamano()
    const pintar = (t) => { this._pintar(t); requestAnimationFrame(pintar) }
    requestAnimationFrame(pintar)
  }

  construir(config) { this.config = config; this._armar() }
  setEstados(estados) { this.estados = estados || {} }
  resaltar(id) { this.sel = id || null }

  enviarRobot(de, a, texto, icono = '📋') {
    const ahora = performance.now()
    if (icono === '📋') this.llamados[a] = Date.now() + 90000
    if (this.vuelos.length > 12) return
    this.vuelos.push({ de, a, icono, inicio: ahora + this.vuelos.length * 350 })
  }

  // ---------- montaje ----------
  async _personaje(nombre) {
    if (this.sprites[nombre]) return this.sprites[nombre]
    const p = this.sprites[nombre] = {}
    await Promise.all(ANIMS.map(async (anim) => {
      const meta = await cargarJSON(`${BASE}/sprites/${nombre}/${anim}/meta.json`)
      if (!meta) return
      const frames = (await Promise.all(Array.from({ length: meta.frames || 1 },
        (_, i) => cargarImg(`${BASE}/sprites/${nombre}/${anim}/c${i}.png`)))).filter(Boolean)
      if (frames.length) p[anim] = { meta, frames }
    }))
    return p
  }

  async _sala(nombre) {
    if (!(nombre in this.imgSalas)) this.imgSalas[nombre] = cargarImg(`${BASE}/rooms/${nombre}.cut.png`)
    return this.imgSalas[nombre]
  }

  async _armar() {
    const c = this.config
    if (!c) return
    const agentes = c.agentes || []
    const usadas = new Set([SALA_JEFE, ...Object.values(SALA_AREA)])
    const libres = SALAS_LIBRES.filter(s => !usadas.has(s))
    const est = leerEstilos()
    const salas = [{ clave: 'jefe', titulo: `👑 ${c.jefe?.nombre || 'Jefe'}`, color: '#c79a2e', sala: est.salas.jefe || SALA_JEFE, agentes: [c.jefe] }]
    for (const area of c.areas || []) {
      const del = agentes.filter(a => a.area === area.id)
      if (!del.length) continue
      const sala = est.salas[area.id] || area.sala || SALA_AREA[area.id] || libres.shift() || 'office'
      const n = Math.ceil(del.length / POR_SALA), cada = Math.ceil(del.length / n)
      for (let i = 0; i < n; i++) {
        salas.push({ clave: area.id, titulo: `${area.icono || ''} ${area.nombre}${n > 1 ? ` ${i + 1}` : ''}`.trim(), color: area.color || '#4f9dff',
          sala, agentes: del.slice(i * cada, (i + 1) * cada) })
      }
    }
    const sinArea = agentes.filter(a => !(c.areas || []).some(x => x.id === a.area))
    if (sinArea.length) salas.push({ titulo: 'Sin área', color: '#94a3b8', sala: libres.shift() || 'workspace', agentes: sinArea.slice(0, POR_SALA) })

    // Personajes: el del config si lo tiene; si no, uno distinto por sala hasta agotar la lista
    let k = 0
    for (const s of salas) for (const a of s.agentes) {
      a.__pixel = est.agentes[a.id] || a.pixel || (a.esJefe || a === c.jefe ? PERSONAJE_JEFE : PERSONAJES[(k++ + hash(c.nombre || '')) % PERSONAJES.length])
    }
    await Promise.all([...new Set(salas.map(s => s.sala))].map(n => this._sala(n)))
    await Promise.all([...new Set(salas.flatMap(s => s.agentes.map(a => a.__pixel)))].map(n => this._personaje(n)))

    // Panal: filas desplazadas media sala, como en BeeKeeper
    const cols = Math.max(2, Math.round(Math.sqrt(salas.length * 1.4)))
    const paso = this._pasoPanal(await this._sala(salas[0].sala))
    salas.forEach((s, i) => {
      const fila = Math.floor(i / cols), col = i % cols
      s.x = col * (ROOM_W + GAP) + (fila % 2 ? (ROOM_W + GAP) / 2 : 0)
      s.y = fila * paso
      s.img = this.imgSalas[s.sala] instanceof Promise ? null : this.imgSalas[s.sala]
      s.agentes = s.agentes.map((agente, j) => ({ agente, puesto: PUESTOS[j % PUESTOS.length] }))
      for (const { agente, puesto } of s.agentes) this.pos[agente.id] = { x: s.x + puesto.x, y: s.y + puesto.y }
    })
    for (const s of salas) s.img = await this._sala(s.sala)
    this.salas = salas
    this.mundo = {
      w: cols * (ROOM_W + GAP) + (salas.length > cols ? (ROOM_W + GAP) / 2 : 0),
      h: (Math.ceil(salas.length / cols) - 1) * paso + ROOM_H + 60,
    }
    if (!this.ajustada) this._ajustar()
  }

  // Paso vertical del panal medido en la silueta de la sala (para que los hexágonos casi se toquen)
  _pasoPanal(img) {
    if (!img) return Math.round(ROOM_H * 0.62)
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data
    const L = [], R = []
    for (let y = 0; y < img.height; y++) {
      let l = -1, r = -1
      for (let x = 0; x < img.width; x++) if (d[(y * img.width + x) * 4 + 3] > 0) { if (l < 0) l = x; r = x }
      L.push(l); R.push(r)
    }
    const despl = (ROOM_W + GAP) / 2
    for (let dy = Math.round(img.height * 0.3); dy < img.height; dy++) {
      let libre = true
      for (let y = dy; y < img.height && libre; y++) { const yy = y - dy; if (L[y] < 0 || L[yy] < 0) continue; if (L[yy] + despl <= R[y] + 10) libre = false }
      if (libre) return dy + 30
    }
    return img.height
  }

  // Ayuda y créditos de la página adaptados a esta vista (sin tocar el HTML)
  _textos() {
    const ayuda = document.querySelector('.ayuda-3d')
    if (ayuda) ayuda.textContent = 'Arrastra para moverte · rueda para acercar · doble clic para ver todo · clic en alguien para hablarle'
    const cred = document.querySelector('p.creditos')
    if (cred && !document.querySelector('.creditos-pixel')) {
      cred.insertAdjacentHTML('afterend', '<p class="creditos creditos-pixel">Oficina pixel: arte de <a href="https://github.com/ranucho/beekeeper" target="_blank" rel="noopener">BeeKeeper</a> de Ran Aviv (MIT)</p>')
    }
  }

  // ---------- 🎨 Personalizar ----------
  _salaEn(p) {
    const { x: cx, y: cy, z } = this.cam
    const wx = (p.x - cx) / z, wy = (p.y - cy) / z
    for (let i = this.salas.length - 1; i >= 0; i--) {
      const s = this.salas[i]
      if (!s.clave || wx < s.x || wx > s.x + ROOM_W || wy < s.y - 12 || wy > s.y + ROOM_H) continue
      // dentro del hexágono de la sala (no en las esquinas transparentes)
      const nx = Math.abs(wx - s.x - ROOM_W / 2) / (ROOM_W / 2), ny = Math.abs(wy - s.y - ROOM_H / 2) / (ROOM_H / 2)
      if (nx + ny * 0.5 <= 1.02) return s
    }
    return null
  }

  _botonPersonalizar() {
    if (getComputedStyle(this.cont).position === 'static') this.cont.style.position = 'relative'
    const css = document.createElement('style')
    css.textContent = `
      .px-btn{position:absolute;top:10px;left:10px;z-index:5;font:700 12px "Silkscreen",monospace;color:#2a2050;background:#fff;
        border:3px solid #2a2050;padding:6px 10px;cursor:pointer;box-shadow:inset -3px -3px 0 #e6e3f2}
      .px-btn.on{background:#facc15}
      .px-aviso{position:absolute;top:52px;left:10px;z-index:5;font:400 11px "Silkscreen",monospace;color:#fff;background:#2a2050cc;padding:6px 8px;max-width:330px}
      .px-panel{position:absolute;top:10px;right:10px;bottom:10px;width:min(360px,80%);z-index:6;background:#fff;border:3px solid #2a2050;
        box-shadow:inset -3px -3px 0 #e6e3f2;display:flex;flex-direction:column;font:400 11px "Silkscreen",monospace;color:#2a2050}
      .px-panel h3{margin:0;padding:10px 12px;font:700 14px "Silkscreen",monospace;border-bottom:3px solid #2a2050;display:flex;justify-content:space-between;gap:8px}
      .px-panel h3 button{font:700 12px monospace;border:2px solid #2a2050;background:#fff;cursor:pointer}
      .px-grid{flex:1;overflow:auto;padding:10px;display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(var(--min),1fr))}
      .px-op{border:2px solid #d6d1ea;background:#f7f5ff;cursor:pointer;padding:4px;display:flex;flex-direction:column;align-items:center;gap:3px;font:400 9px "Silkscreen",monospace;color:#2a2050}
      .px-op:hover{border-color:#7c3aed}.px-op.sel{border-color:#2a2050;background:#fef9c3}
      .px-op img{image-rendering:pixelated;max-width:100%}
      .px-pie{padding:8px 10px;border-top:3px solid #2a2050;display:flex;gap:8px;justify-content:space-between}
      .px-pie button{font:700 11px "Silkscreen",monospace;border:2px solid #2a2050;background:#fff;padding:5px 8px;cursor:pointer}`
    document.head.appendChild(css)
    const b = document.createElement('button')
    b.className = 'px-btn'; b.type = 'button'; b.textContent = '🎨 Personalizar'
    const aviso = document.createElement('div')
    aviso.className = 'px-aviso'; aviso.hidden = true
    aviso.textContent = 'Toca a un agente para cambiar su personaje, o una sala para cambiar su decorado.'
    b.onclick = () => {
      this.editando = !this.editando
      b.classList.toggle('on', this.editando); b.textContent = this.editando ? '✓ Listo' : '🎨 Personalizar'
      aviso.hidden = !this.editando
      if (!this.editando) this.panel?.remove()
    }
    this.cont.append(b, aviso)
  }

  _selector(tipo, clave) {
    this.panel?.remove()
    const est = leerEstilos()
    const p = this.panel = document.createElement('div')
    p.className = 'px-panel'
    let titulo, opciones, actual, min
    if (tipo === 'agente') {
      const a = this.salas.flatMap(s => s.agentes.map(o => o.agente)).find(x => x.id === clave)
      if (!a) return
      titulo = `Personaje de ${a.nombre}`; actual = a.__pixel; min = '72px'
      opciones = [PERSONAJE_JEFE, ...PERSONAJES].map(n => ({ id: n, img: `${BASE}/sprites/${n}/idle/c0.png`, txt: n.replace(/-/g, ' ') }))
      this.sel = clave
    } else {
      const s = this.salas.find(x => x.clave === clave)
      if (!s) return
      titulo = `Decorado de ${s.titulo.replace(/ \d+$/, '')}`; actual = s.sala; min = '140px'
      opciones = TODAS_SALAS.map(n => ({ id: n, img: `${BASE}/rooms/${n}.cut.png`, txt: n.replace(/-/g, ' ') }))
    }
    p.style.setProperty('--min', min)
    p.innerHTML = `<h3><span></span><button type="button" title="Cerrar">✕</button></h3><div class="px-grid"></div>
      <div class="px-pie"><button type="button" data-r>↺ Restablecer</button><span style="align-self:center">Se guarda en este navegador</span></div>`
    p.querySelector('h3 span').textContent = titulo
    const grid = p.querySelector('.px-grid')
    for (const o of opciones) {
      const el = document.createElement('button')
      el.type = 'button'; el.className = 'px-op' + (o.id === actual ? ' sel' : '')
      el.innerHTML = `<img alt="" src="${o.img}"><span></span>`
      el.querySelector('span').textContent = o.txt
      el.onclick = () => this._elegir(tipo, clave, o.id)
      grid.appendChild(el)
    }
    p.querySelector('h3 button').onclick = () => { p.remove(); this.panel = null }
    p.querySelector('[data-r]').onclick = () => this._elegir(tipo, clave, null)
    this.cont.appendChild(p)
  }

  async _elegir(tipo, clave, valor) {
    const est = leerEstilos()
    const grupo = tipo === 'agente' ? est.agentes : est.salas
    if (valor) grupo[clave] = valor; else delete grupo[clave]
    guardarEstilos(est)
    await this._armar()
    this._selector(tipo, clave)                   // vuelve a abrir con la nueva elección marcada
  }

  // ---------- cámara y ratón ----------
  _tamano() {
    const r = this.cont.getBoundingClientRect(), dpr = window.devicePixelRatio || 1
    this.canvas.width = Math.max(1, Math.round(r.width * dpr))
    this.canvas.height = Math.max(1, Math.round(r.height * dpr))
    this.dpr = dpr
    if (!this.ajustada && this.mundo) this._ajustar()
  }

  _ajustar() {
    if (!this.mundo || !this.canvas.width) return
    const W = this.canvas.width, H = this.canvas.height
    const z = Math.min(W / (this.mundo.w + 40), H / (this.mundo.h + 40))
    this.cam = { z, x: (W - this.mundo.w * z) / 2, y: (H - this.mundo.h * z) / 2 + 30 * z }
    this.ajustada = W > 50
  }

  _eventos() {
    const c = this.canvas
    let arrastre = null
    const punto = (e) => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * this.dpr, y: (e.clientY - r.top) * this.dpr } }
    const quien = (p) => { for (let i = this.cajas.length - 1; i >= 0; i--) { const b = this.cajas[i]; if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.id } return null }
    c.addEventListener('pointerdown', (e) => { arrastre = { ...punto(e), cx: this.cam.x, cy: this.cam.y, movio: false }; c.setPointerCapture(e.pointerId) })
    c.addEventListener('pointermove', (e) => {
      const p = punto(e)
      if (arrastre) {
        const dx = p.x - arrastre.x, dy = p.y - arrastre.y
        if (Math.abs(dx) + Math.abs(dy) > 6) arrastre.movio = true
        if (arrastre.movio) { this.cam.x = arrastre.cx + dx; this.cam.y = arrastre.cy + dy; c.style.cursor = 'grabbing' }
        return
      }
      const id = quien(p)
      const tip = this.editando ? null : id                       // en Personalizar no sale la tarjeta de "clic para chatear"
      if (id !== this.hover) { this.hover = id; c.style.cursor = id || this.editando ? 'pointer' : 'grab'; this.eventos.hover?.(tip, e) }
      else if (tip) this.eventos.hover?.(tip, e)
    })
    c.addEventListener('pointerup', (e) => {
      const fue = arrastre; arrastre = null; c.style.cursor = this.hover ? 'pointer' : 'grab'
      if (fue && !fue.movio) {
        const p = punto(e), id = quien(p)
        if (this.editando) { if (id) this._selector('agente', id); else { const s = this._salaEn(p); if (s) this._selector('sala', s.clave) } }
        else if (id) this.eventos.click?.(id)
      }
    })
    c.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.eventos.hover?.(null, {}) } })
    c.addEventListener('wheel', (e) => {
      e.preventDefault()
      const p = punto(e), f = Math.exp(-e.deltaY * 0.0015)
      const z = Math.min(4, Math.max(0.15, this.cam.z * f)), k = z / this.cam.z
      this.cam.x = p.x - (p.x - this.cam.x) * k; this.cam.y = p.y - (p.y - this.cam.y) * k; this.cam.z = z
    }, { passive: false })
    c.addEventListener('dblclick', () => { this.ajustada = false; this._ajustar() })
  }

  // ---------- estado de cada trabajador ----------
  _estadoDe(a, ahora) {
    const e = this.estados[a.id] || {}
    let estado = e.estado || 'inactiva'
    if (MODO_FOTO) return { anim: 'type', color: COLOR.trabajando, texto: e.actividad || 'trabajando' }
    if ((this.saludos[a.id] || 0) > ahora) return { anim: 'wave', color: COLOR.recado, texto: this.saludos[a.id + ':t'] || '' }
    if ((this.llamados[a.id] || 0) > Date.now() && estado !== 'trabajando') return { anim: 'idle', color: COLOR.recado, texto: '📋 tarea nueva' }
    if (estado === 'trabajando') return { anim: 'type', color: COLOR.trabajando, texto: e.actividad || 'trabajando' }
    if (estado === 'esperando') return { anim: 'idle', color: COLOR.esperando, texto: e.actividad || 'esperando tu respuesta' }
    const franja = Math.floor(Date.now() / 240000)                       // cada 4 min algunos se despiertan
    if (!a.esJefe && a.id !== this.config?.jefe?.id && (hash(a.id) + franja) % 3 !== 0) return { anim: 'sleep', color: COLOR.durmiendo, texto: '' }
    return { anim: 'idle', color: COLOR.inactiva, texto: '' }
  }

  // ---------- pintar ----------
  _pintar(t) {
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height
    if (!g) return
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.imageSmoothingEnabled = false
    g.fillStyle = FONDO; g.fillRect(0, 0, W, H)
    // estrellitas de fondo
    g.fillStyle = 'rgba(167,139,250,0.18)'
    for (let i = 0; i < 70; i++) { const h = hash('e' + i); g.fillRect((h % 997) / 997 * W, ((h >> 10) % 991) / 991 * H, 2 * this.dpr, 2 * this.dpr) }
    if (!this.salas.length) return
    const { x: cx, y: cy, z } = this.cam
    g.setTransform(z, 0, 0, z, cx, cy)
    this.cajas = []
    const ahora = performance.now()

    // salas
    for (const s of this.salas) if (s.img) g.drawImage(s.img, s.x, s.y, ROOM_W, ROOM_H)

    // trabajadores (de atrás hacia adelante)
    const todos = this.salas.flatMap(s => s.agentes.map(o => ({ ...o, sala: s }))).sort((a, b) => a.puesto.y - b.puesto.y)
    const globos = []
    for (const { agente, sala, puesto } of todos) {
      const spr = this.sprites[agente.__pixel] || {}
      const est = this._estadoDe(agente, ahora)
      const anim = spr[est.anim] || spr.idle
      if (!anim) continue
      const { meta, frames } = anim
      const vel = est.anim === 'type' ? 180 : est.anim === 'wave' ? 220 : est.anim === 'sleep' ? 1200 : 700
      let f = frames[Math.floor((t + hash(agente.id) % 997) / vel) % frames.length]
      if (est.anim === 'idle' && frames[1]) f = (t + hash(agente.id)) % 3500 < 150 ? frames[1] : frames[0]   // parpadeo
      const fx = sala.x + puesto.x, fy = sala.y + puesto.y
      const dx = Math.round(fx - meta.cw / 2), dy = Math.round(fy - meta.foot)
      if (this.sel === agente.id || this.hover === agente.id) {
        g.fillStyle = 'rgba(250,204,21,0.55)'; g.beginPath(); g.ellipse(fx, fy, 22, 8, 0, 0, Math.PI * 2); g.fill()
      }
      g.drawImage(f, dx, dy)
      if (est.anim === 'sleep') this._zzz(g, fx + 14, dy + 14, t)
      // zona clicable en pantalla
      this.cajas.push({ id: agente.id, x: cx + (fx - 22) * z, y: cy + (dy + 8) * z, w: 44 * z, h: (meta.foot - 6) * z })
      globos.push({ agente, est, x: fx, y: dy + 10 })
    }

    // carteles de las salas
    for (const s of this.salas) this._cartel(g, s)

    // globos con nombre y actividad
    for (const gl of globos) this._globo(g, gl, z)

    // carpetas volando
    this._vuelos(g, ahora)
  }

  _zzz(g, x, y, t) {
    const k = Math.floor(t / 600) % 3
    g.fillStyle = '#c4b5fd'; g.font = `700 9px ${FUENTE}`
    g.fillText('z', x, y - k * 3); if (k > 0) g.fillText('Z', x + 6, y - 8 - k * 2)
  }

  _cartel(g, s) {
    g.font = `700 15px ${FUENTE}`
    const txt = s.titulo, w = g.measureText(txt).width + 22, h = 26
    const x = Math.round(s.x + ROOM_W / 2 - w / 2), y = Math.round(s.y - 8)
    g.fillStyle = '#2a2050'; g.fillRect(x - 3, y - 3, w + 6, h + 6)
    g.fillStyle = s.color; g.fillRect(x, y, w, h)
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, y + h - 4, w, 4)
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(txt, x + 11, y + h / 2)
    g.textBaseline = 'alphabetic'
  }

  _globo(g, { agente, est, x, y }, z) {
    const resaltado = this.sel === agente.id || this.hover === agente.id
    const mostrarAct = est.texto && (est.anim !== 'sleep')
    if (z < 0.35 && !resaltado && !mostrarAct) return          // muy lejos: solo los que hacen algo
    const nombre = (agente.esJefe || agente.id === this.config?.jefe?.id ? '👑 ' : '') + agente.nombre
    g.font = `700 11px ${FUENTE}`
    let act = mostrarAct ? est.texto : ''
    const max = 170
    g.font = `400 10px ${FUENTE}`
    while (act && g.measureText(act).width > max) act = act.slice(0, -2)
    if (act && act !== est.texto) act = act.trimEnd() + '…'
    g.font = `700 11px ${FUENTE}`
    const w = Math.max(g.measureText(nombre).width + 18, act ? (g.font = `400 10px ${FUENTE}`, g.measureText(act).width + 12) : 0)
    const h = act ? 30 : 17
    const bx = Math.round(x - w / 2), by = Math.round(y - h - 8)
    // caja con borde pixel y esquinas cortadas
    g.fillStyle = '#2a2050'
    g.fillRect(bx - 2, by, w + 4, h); g.fillRect(bx, by - 2, w, h + 4)
    g.fillStyle = resaltado ? '#fef9c3' : '#ffffff'; g.fillRect(bx, by, w, h)
    g.fillStyle = '#2a2050'; g.fillRect(Math.round(x) - 3, by + h + 2, 6, 3); g.fillRect(Math.round(x) - 1, by + h + 5, 2, 2)
    g.fillStyle = est.color; g.fillRect(bx + 5, by + 5, 6, 6)
    g.fillStyle = '#2a2050'; g.font = `700 11px ${FUENTE}`; g.fillText(nombre, bx + 14, by + 12)
    if (act) { g.font = `400 10px ${FUENTE}`; g.fillStyle = '#4c4470'; g.fillText(act, bx + 6, by + 25) }
  }

  _vuelos(g, ahora) {
    const DUR = 1600
    this.vuelos = this.vuelos.filter(v => {
      const p0 = this.pos[v.de], p1 = this.pos[v.a]
      if (!p0 || !p1) return false
      const k = (ahora - v.inicio) / DUR
      if (k < 0) return true
      if (k >= 1) {
        const quien = v.icono === '📋' ? v.a : v.de
        this.saludos[quien] = ahora + 2600
        this.saludos[quien + ':t'] = v.icono === '📋' ? '📋 ¡recibido!' : `${v.icono} entregado`
        return false
      }
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      const x = p0.x + (p1.x - p0.x) * e, y = p0.y - 60 + (p1.y - p0.y) * e - Math.sin(Math.PI * e) * 160
      g.font = '28px serif'; g.textAlign = 'center'; g.fillText(v.icono, x, y); g.textAlign = 'start'
      return true
    })
  }
}

window.Oficina = Oficina
window.__resolverOficina?.()
