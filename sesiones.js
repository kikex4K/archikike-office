// Lee las sesiones de Claude Code guardadas en ~/.claude/projects y resume su estado.
// Solo lectura: nunca modifica esos archivos.
const fs = require('fs');
const path = require('path');
const os = require('os');

const CARPETA = path.join(os.homedir(), '.claude', 'projects');
const COLA_BYTES = 1024 * 1024;          // solo leemos el final de cada archivo
const VENTANA_HORAS = 24;                // sesiones tocadas en las últimas 24 h
const TRABAJANDO_MAX_MIN = 10;           // sin actividad en 10 min => colgada/inactiva
const ESPERANDO_MAX_MIN = 60;            // esperando más de 1 h => inactiva

const cache = new Map(); // archivo -> { clave, datos }

const GMAIL = { search_threads: 'Buscando en el correo', get_thread: 'Leyendo un correo', get_message: 'Leyendo un correo',
  create_draft: 'Escribiendo un borrador', update_draft: 'Editando un borrador', list_drafts: 'Revisando borradores', get_draft: 'Revisando un borrador',
  delete_draft: 'Descartando un borrador', send_message: 'Enviando un correo', reply: 'Respondiendo un correo', forward: 'Reenviando un correo',
  label_message: 'Etiquetando correos', label_thread: 'Etiquetando correos', update_message_labels: 'Etiquetando correos',
  create_label: 'Creando una etiqueta', list_labels: 'Revisando etiquetas', unlabel_message: 'Quitando etiquetas', unlabel_thread: 'Quitando etiquetas' };
const CHROME = { navigate: 'Navegando', computer: 'Usando la página', find: 'Buscando en la página', form_input: 'Llenando un formulario',
  get_page_text: 'Leyendo una página', read_page: 'Leyendo una página', file_upload: 'Subiendo un archivo', tabs_create_mcp: 'Abriendo una pestaña',
  tabs_close_mcp: 'Cerrando una pestaña', tabs_context_mcp: 'Revisando pestañas', browser_batch: 'Usando la página', javascript_tool: 'Revisando la página' };
function nombreHerramienta(nombre) {
  const n = String(nombre || 'herramienta');
  const ch = n.match(/claude-in-chrome__(\w+)$/);
  if (ch) return '🌐 ' + (CHROME[ch[1]] || 'Usando Chrome');
  const g = n.match(/Gmail__(\w+)$/);
  if (g && GMAIL[g[1]]) return '✉️ ' + GMAIL[g[1]];
  return 'Usando ' + n.replace(/^mcp__.*__/, '').replace(/_/g, ' ');
}
function leerCola(archivo, tam) {
  const inicio = Math.max(0, tam - COLA_BYTES);
  const fd = fs.openSync(archivo, 'r');
  try {
    const buf = Buffer.alloc(tam - inicio);
    fs.readSync(fd, buf, 0, buf.length, inicio);
    let texto = buf.toString('utf8');
    if (inicio > 0) texto = texto.slice(texto.indexOf('\n') + 1); // primera línea incompleta
    return texto;
  } finally { fs.closeSync(fd); }
}

function limpiar(texto, max = 140) {
  if (!texto) return '';
  const t = String(texto)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// Convierte el último uso de herramienta en una frase corta.
function describirHerramienta(uso) {
  const i = uso.input || {};
  const base = (p) => (p ? path.basename(String(p)) : '');
  switch (uso.name) {
    case 'Bash': return i.description ? i.description : 'Ejecutando un comando';
    case 'Read': return `Leyendo ${base(i.file_path)}`;
    case 'Write': return `Escribiendo ${base(i.file_path)}`;
    case 'Edit': case 'MultiEdit': return `Editando ${base(i.file_path)}`;
    case 'Grep': return `Buscando "${limpiar(i.pattern, 30)}"`;
    case 'Glob': return `Buscando archivos ${limpiar(i.pattern, 30)}`;
    case 'WebSearch': return `Buscando en la web: ${limpiar(i.query, 40)}`;
    case 'WebFetch': return 'Leyendo una página web';
    case 'Agent': case 'Task': return `Delegando: ${limpiar(i.description, 40)}`;
    default: return nombreHerramienta(uso.name);
  }
}

// Las tareas del Pipeline empiezan con "## Tarea asignada… Tarea: <título> Prioridad: …": mostramos solo el título
function tituloTarea(p) {
  const m = p.match(/^## (?:Tarea asignada|CORRECCIONES)[^)]*\) Tarea: (.+?) Prioridad:/);
  return m ? '📋 ' + m[1] : p;
}

function analizar(archivo, stat) {
  const lineas = leerCola(archivo, stat.size).split('\n');
  let titulo = '', pedido = '', cwd = '', ultimo = null, actividad = '', modelo = '';
  for (const l of lineas) {
    if (!l) continue;
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (d.isSidechain) continue;
    if (d.type === 'custom-title' && d.customTitle) titulo = d.customTitle;
    else if (d.type === 'agent-name' && d.agentName && !titulo) titulo = d.agentName;
    else if (d.type === 'last-prompt' && d.lastPrompt) pedido = d.lastPrompt;
    if (d.cwd) cwd = d.cwd;
    if (d.type === 'relocated' && d.relocatedCwd) cwd = d.relocatedCwd;
    if (d.type === 'assistant' || d.type === 'user') {
      ultimo = d;
      const c = d.message && d.message.content;
      if (d.type === 'assistant') {
        if (d.message.model) modelo = d.message.model;
        for (const b of Array.isArray(c) ? c : []) {
          if (b.type === 'tool_use') actividad = describirHerramienta(b);
          else if (b.type === 'text' && b.text) actividad = limpiar(b.text, 90);
        }
      } else if (typeof c === 'string' && !d.isMeta) {
        pedido = c;
      }
    }
  }

  const minutos = (Date.now() - stat.mtimeMs) / 60000;
  let estado = 'inactiva';
  if (ultimo) {
    const m = ultimo.message || {};
    const c = m.content;
    const textoUsuario = ultimo.type === 'user' && typeof c === 'string' ? c : '';
    const turnoTerminado =
      (ultimo.type === 'assistant' && m.stop_reason !== 'tool_use') ||
      textoUsuario.startsWith('[Request interrupted');
    if (turnoTerminado) estado = minutos < ESPERANDO_MAX_MIN ? 'esperando' : 'inactiva';
    else estado = minutos < TRABAJANDO_MAX_MIN ? 'trabajando' : 'inactiva';
  }

  return {
    id: path.basename(archivo, '.jsonl'),
    titulo: limpiar(titulo, 60),
    carpeta: cwd,
    pedido: tituloTarea(limpiar(pedido)),
    actividad: estado === 'trabajando' ? actividad : (estado === 'esperando' ? 'Terminó, esperando tu respuesta' : ''),
    estado,
    modelo,
    actualizada: new Date(stat.mtimeMs).toISOString(),
  };
}

function listarSesiones() {
  const limite = Date.now() - VENTANA_HORAS * 3600 * 1000;
  const out = [];
  let proyectos = [];
  try { proyectos = fs.readdirSync(CARPETA); } catch { return out; }
  for (const p of proyectos) {
    const dir = path.join(CARPETA, p);
    let archivos = [];
    try { archivos = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of archivos) {
      const archivo = path.join(dir, f);
      let stat; try { stat = fs.statSync(archivo); } catch { continue; }
      if (stat.mtimeMs < limite) continue;
      const clave = `${stat.mtimeMs}:${stat.size}`;
      const c = cache.get(archivo);
      let datos;
      if (c && c.clave === clave) datos = c.datos;
      else { try { datos = analizar(archivo, stat); } catch { continue; } cache.set(archivo, { clave, datos }); }
      // el estado depende del reloj: lo recalculamos aunque el archivo no cambie
      if (c && c.clave === clave) datos = { ...datos, ...recalcularEstado(datos, stat) };
      out.push(datos);
    }
  }
  return out.sort((a, b) => b.actualizada.localeCompare(a.actualizada));
}

function recalcularEstado(datos, stat) {
  const minutos = (Date.now() - stat.mtimeMs) / 60000;
  if (datos.estado === 'trabajando' && minutos >= TRABAJANDO_MAX_MIN) return { estado: 'inactiva', actividad: '' };
  if (datos.estado === 'esperando' && minutos >= ESPERANDO_MAX_MIN) return { estado: 'inactiva', actividad: '' };
  return {};
}

// Asigna cada sesión al agente cuya carpeta la contiene (la ruta más específica gana).
function asignarAgentes(sesiones, agentes) {
  const norm = (p) => path.resolve(String(p).replace(/^~(?=$|\/)/, os.homedir()));
  const conCarpeta = (agentes || []).filter(a => a.carpeta).map(a => ({ id: a.id, carpeta: norm(a.carpeta) }))
    .sort((a, b) => b.carpeta.length - a.carpeta.length);
  return sesiones.map(s => {
    const cwd = s.carpeta ? norm(s.carpeta) : '';
    const a = conCarpeta.find(a => cwd === a.carpeta || cwd.startsWith(a.carpeta + path.sep));
    return { ...s, agente: a ? a.id : null };
  });
}

module.exports = { listarSesiones, asignarAgentes };
