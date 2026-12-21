// Oficina 3D: conecta la escena de Agentes IA 3D (public/office3d/) con el equipo de config.json.
// - El jefe se sienta en el escritorio del coordinador.
// - Cada área tiene su mesa (4 puestos) con un cartel; si tiene más agentes, ocupa otra mesa.
// - Quien no tiene trabajo va al jardín o a la cocina. Al delegar, el jefe camina con la carpeta.
import { OfficeScene } from './office3d/scene.js'

const ORDEN_MESAS = [4, 5, 6, 7, 0, 1, 2, 3]   // primero las del laboratorio, luego el área abierta
const COLOR = { trabajando: '#22c55e', esperando: '#f59e0b', inactiva: '#9ca3af' }
// Modo foto (?foto en la URL): todos en su puesto tecleando, para capturas. Solo cambia la vista.
const MODO_FOTO = new URLSearchParams(location.search).has('foto')
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

// Apariencia de cada figura: estable por agente, con el color de su área
const PELO = ['#2b2118', '#4b2e1a', '#7a5230', '#b4231c', '#d9b26f', '#111111']
const ESTILO = ['pelo', 'pelo-largo', 'gorra', 'pelo', 'pelo-largo']
function aspecto(agente, color) {
  if (agente.look) return agente.look
  const h = hash(agente.id)
  if (agente.esJefe) return { torso: '#1f2937', legs: '#111827', arms: '#1f2937', hair: '#2b2118', style: 'pelo', accent: '#c79a2e', emblem: '#f2c14e' }
  return { torso: color || '#4700E0', legs: '#1f2937', hair: PELO[h % PELO.length], style: ESTILO[(h >> 3) % ESTILO.length] }
}

export class Oficina {
  constructor(contenedor, eventos = {}) {
    this.cont = contenedor
    this.eventos = eventos
    this.estados = {}
    this.llamados = {}      // id -> hasta cuándo debe estar en su puesto (tras recibir una tarea)
    this.recados = []       // cola de entregas: { who, to, label }
    this.recado = null
  }

  async cargar() {
    this.scene = new OfficeScene(this.cont, {
      onHover: (id, x, y) => this.eventos.hover?.(id, { clientX: x, clientY: y }),
      onSelect: (id) => this.eventos.click?.(id),
    })
    setInterval(() => this._refrescar(), 5000)
    setInterval(() => this._avanzarRecado(), 300)
  }

  construir(config) { this.config = config; this._refrescar() }
  setEstados(estados) { this.estados = estados || {}; this._refrescar() }
  resaltar(id) { this.scene?.select(id || null, false) }

  // Animación de entrega (antes un robot): '📋' el jefe lleva una tarea; '✅'/'⚠️' el agente vuelve con el resultado
  enviarRobot(de, a, texto, icono = '📋') {
    if (icono === '📋') this.llamados[a] = Date.now() + 90000
    if (this.recados.length > 12) return
    this.recados.push({ who: de, to: a, label: icono === '📋' ? '📋 llevando tarea' : `${icono} entregando` })
    if (!this.recado) this._avanzarRecado()
  }

  _avanzarRecado() {
    const sc = this.scene
    if (!sc) return
    if (!this.recado) {
      this.recado = this.recados.shift() || null
      if (this.recado) { this.recado.inicio = Date.now(); this._refrescar() }
      return
    }
    const r = this.recado
    if (!r.llego && sc.arrived(r.who) && Date.now() - r.inicio > 800) r.llego = Date.now()
    if ((r.llego && Date.now() - r.llego > 3500) || Date.now() - r.inicio > 45000) {
      this.recado = null
      this._refrescar()
    }
  }

  _refrescar() {
    const c = this.config, sc = this.scene
    if (!c || !sc) return
    const agentes = c.agentes || []
    const lista = [], carteles = []
    let mesa = 0, jardin = 0, cocina = 0
    const franja = Math.floor(Date.now() / 240000)   // cada 4 min algunos cambian de lugar

    // Mesas por área
    const casa = {}
    for (const area of c.areas || []) {
      const del = agentes.filter(a => a.area === area.id)
      for (let i = 0; i < del.length; i += 4) {
        const pod = ORDEN_MESAS[mesa++]
        if (pod === undefined) break
        carteles.push({ pod, text: `${area.icono || ''} ${area.nombre}`.trim(), color: area.color })
        del.slice(i, i + 4).forEach((a, k) => { casa[a.id] = { type: 'pod', pod, index: k } })
      }
    }
    sc.setSigns(carteles)

    const personaje = (a, lugar, actividad, estado, extra = '') => {
      const area = (c.areas || []).find(x => x.id === a.area)
      const e = this.estados[a.id] || {}
      const enRecado = this.recado && this.recado.who === a.id
      const nombre = (a.esJefe ? '👑 ' : '') + a.nombre
      const act = enRecado ? this.recado.label : (estado === 'trabajando' || estado === 'esperando') && e.actividad ? e.actividad : extra
      lista.push({
        id: a.id, name: a.nombre, look: aspecto(a, area?.color),
        place: enRecado ? { type: 'visit', targetId: this.recado.to } : lugar,
        activity: enRecado ? 'carry' : actividad,
        statusColor: COLOR[estado] || COLOR.inactiva,
        labelHtml: `<span class="office-dot" style="background:${COLOR[estado] || COLOR.inactiva}"></span>${esc(nombre)}`
          + (act ? `<span class="office-act">${esc(act.length > 34 ? act.slice(0, 33) + '…' : act)}</span>` : ''),
      })
    }

    // Jefe: siempre en el escritorio del coordinador
    const j = c.jefe
    const ej = MODO_FOTO ? 'trabajando' : (this.estados[j.id] || {}).estado || 'inactiva'
    personaje(j, { type: 'coordinator', index: 0 }, ej === 'trabajando' ? 'typing' : 'idle', ej)

    for (const a of agentes) {
      const estado = MODO_FOTO ? 'trabajando' : (this.estados[a.id] || {}).estado || 'inactiva'
      const llamado = (this.llamados[a.id] || 0) > Date.now()
      const enPuesto = estado === 'trabajando' || llamado
      if (enPuesto && casa[a.id]) personaje(a, casa[a.id], estado === 'trabajando' ? 'typing' : 'idle', llamado && estado !== 'trabajando' ? 'trabajando' : estado)
      else if ((hash(a.id) + franja) % 3 === 2) personaje(a, { type: 'kitchen', index: cocina++ }, 'drink', estado, '☕ en la cocina')
      else personaje(a, { type: 'garden', index: jardin++ }, 'relax', estado, '🌿 en el jardín')
    }
    sc.setCharacters(lista)
  }
}

window.Oficina = Oficina
window.__resolverOficina?.()
