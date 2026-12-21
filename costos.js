// Calcula cuánto gasta cada agente a partir del uso de tokens que Claude Code
// registra en ~/.claude/projects. Es un ESTIMADO a precio de la API de Anthropic:
// si usas un plan Pro/Max no pagas por token, pero sirve para comparar agentes.
const fs = require('fs');
const path = require('path');
const os = require('os');

const CARPETA = path.join(os.homedir(), '.claude', 'projects');

// USD por millón de tokens (precios de la API, nov-2026).
// lectura = precio de leer caché. Escribir caché cuesta 1.25x (5 min) o 2x (1 h) la entrada.
const PRECIOS = [
  { prefijo: 'claude-fable-5-2',  entrada: 8,  salida: 40, lectura: 0.20 },
  { prefijo: 'claude-mythos-5-2', entrada: 8,  salida: 40, lectura: 0.20 },
  { prefijo: 'claude-fable-5-1',  entrada: 10, salida: 50, lectura: 0.25 },
  { prefijo: 'claude-mythos-5-1', entrada: 10, salida: 50, lectura: 0.25 },
  { prefijo: 'claude-fable-5',    entrada: 10, salida: 50, lectura: 1.00 },
  { prefijo: 'claude-mythos-5',   entrada: 10, salida: 50, lectura: 1.00 },
  { prefijo: 'claude-opus-5-5',   entrada: 4,  salida: 20, lectura: 0.20 },
  { prefijo: 'claude-opus-5',     entrada: 5,  salida: 25, lectura: 0.50 },
  { prefijo: 'claude-opus-4',     entrada: 5,  salida: 25, lectura: 0.50 },
  { prefijo: 'claude-sonnet-5-5', entrada: 2,  salida: 10, lectura: 0.10 },
  { prefijo: 'claude-sonnet-5',   entrada: 2,  salida: 10, lectura: 0.20 },
  { prefijo: 'claude-sonnet-4',   entrada: 3,  salida: 15, lectura: 0.30 },
  { prefijo: 'claude-haiku-5-5',  entrada: 0.10, salida: 0.50, lectura: 0.01 },
  { prefijo: 'claude-haiku-4',    entrada: 1,  salida: 5,  lectura: 0.10 },
];
const PRECIO_DESCONOCIDO = { entrada: 4, salida: 20, lectura: 0.20 }; // como Opus 5.5

function precioDe(modelo) {
  const m = String(modelo || '');
  return PRECIOS.find(p => m.startsWith(p.prefijo)) || PRECIO_DESCONOCIDO;
}

function costoDeUso(modelo, u) {
  const p = precioDe(modelo);
  const cc = u.cache_creation || {};
  const escritura5m = cc.ephemeral_5m_input_tokens ?? (u.cache_creation_input_tokens || 0);
  const escritura1h = cc.ephemeral_1h_input_tokens || 0;
  let usd = (
    (u.input_tokens || 0) * p.entrada +
    (u.output_tokens || 0) * p.salida +
    (u.cache_read_input_tokens || 0) * p.lectura +
    escritura5m * p.entrada * 1.25 +
    escritura1h * p.entrada * 2
  ) / 1e6;
  if (u.speed === 'fast') usd *= 2; // modo rápido: precio doble
  return usd;
}

function diaLocal(iso) {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Estado incremental por archivo: solo se leen las líneas nuevas.
const estado = new Map(); // archivo -> { offset, resto, vistos:Set, agg:Map(clave -> {usd, tokens}) }

function procesarLinea(est, linea) {
  if (!linea || linea.indexOf('"usage"') < 0) return;
  let d; try { d = JSON.parse(linea); } catch { return; }
  if (d.type !== 'assistant' || !d.message || !d.message.usage) return;
  const m = d.message;
  if (m.model === '<synthetic>') return;
  // Claude Code guarda un registro por bloque del mismo mensaje: contar cada mensaje una vez
  const id = m.id || d.requestId || d.uuid;
  if (est.vistos.has(id)) return;
  est.vistos.add(id);
  const u = m.usage;
  const clave = `${d.cwd || ''}\t${diaLocal(d.timestamp)}`;
  const a = est.agg.get(clave) || { usd: 0, tokens: 0, mensajes: 0 };
  a.usd += costoDeUso(m.model, u);
  a.tokens += (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  a.mensajes += 1;
  est.agg.set(clave, a);
}

function actualizarArchivo(archivo) {
  let stat; try { stat = fs.statSync(archivo); } catch { return; }
  let est = estado.get(archivo);
  if (!est || stat.size < est.offset) { est = { offset: 0, resto: '', vistos: new Set(), agg: new Map() }; estado.set(archivo, est); }
  if (stat.size === est.offset) return;
  const fd = fs.openSync(archivo, 'r');
  try {
    const TROZO = 4 * 1024 * 1024;
    const buf = Buffer.alloc(TROZO);
    while (est.offset < stat.size) {
      const n = fs.readSync(fd, buf, 0, Math.min(TROZO, stat.size - est.offset), est.offset);
      if (n <= 0) break;
      est.offset += n;
      const texto = est.resto + buf.toString('utf8', 0, n);
      const lineas = texto.split('\n');
      est.resto = lineas.pop(); // la última puede estar incompleta
      for (const l of lineas) procesarLinea(est, l);
    }
  } finally { fs.closeSync(fd); }
}

function listarArchivos(dir, out = []) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) listarArchivos(p, out);           // incluye subagentes
    else if (it.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

const PERIODOS = { hoy: 1, '7d': 7, '30d': 30, todo: Infinity };

// agentes: [{id, carpeta (ruta absoluta)}]
function gastos(agentes, periodo = 'hoy') {
  for (const f of listarArchivos(CARPETA)) actualizarArchivo(f);
  const dias = PERIODOS[periodo] || 1;
  const desde = dias === Infinity ? '' : diaLocal(new Date(Date.now() - (dias - 1) * 86400000).toISOString());
  const ordenados = agentes.slice().sort((a, b) => b.carpeta.length - a.carpeta.length);
  const porAgente = Object.fromEntries(agentes.map(a => [a.id, { usd: 0, tokens: 0, mensajes: 0 }]));
  const sinAgente = { usd: 0, tokens: 0, mensajes: 0 };
  for (const est of estado.values()) {
    for (const [clave, v] of est.agg) {
      const [cwd, dia] = clave.split('\t');
      if (dia < desde) continue;
      const ag = ordenados.find(a => cwd === a.carpeta || cwd.startsWith(a.carpeta + path.sep));
      const destino = ag ? porAgente[ag.id] : sinAgente;
      destino.usd += v.usd; destino.tokens += v.tokens; destino.mensajes += v.mensajes;
    }
  }
  const total = Object.values(porAgente).reduce((s, v) => s + v.usd, 0) + sinAgente.usd;
  return { periodo, total, porAgente, sinAgente };
}

module.exports = { gastos, costoDeUso };
