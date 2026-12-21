// Solicitudes de permisos: el jefe las pide, la persona las aprueba (en la oficina o por Telegram).
// Nada cambia en config.json hasta que la persona aprueba. Las solicitudes viven en datos/permisos.json.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const equipo = require('./equipo');

const ARCHIVO = path.join(__dirname, 'datos', 'permisos.json');
const MODOS = ['default', 'acceptEdits'];   // nunca bypassPermissions
const LISTAS = { herramientas: 'herramientas', carpetas: 'carpetasExtra', bloqueadas: 'bloqueadas' };

function leer() { try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); } catch { return []; } }
function guardar(l) {
  fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
  const tmp = ARCHIVO + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(l.slice(-200), null, 2));
  fs.renameSync(tmp, ARCHIVO);
}

const expandir = (p) => path.resolve(String(p).replace(/^~(?=$|\/)/, os.homedir()));
const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x).trim()).filter(Boolean);

// Revisa y normaliza lo que se pide. Lanza un error si algo es peligroso o no tiene sentido.
function validar(c) {
  const out = {};
  if (c.permisos !== undefined && c.permisos !== null && c.permisos !== '') {
    if (!MODOS.includes(c.permisos)) throw new Error(`Modo de permisos no permitido: "${c.permisos}". Solo: ${MODOS.join(', ')}.`);
    out.permisos = c.permisos;
  }
  if (typeof c.chrome === 'boolean') out.chrome = c.chrome;
  for (const k of Object.keys(LISTAS)) {
    for (const op of ['agregar', 'quitar']) {
      const v = lista(c[`${op}_${k}`]);
      if (!v.length) continue;
      for (const x of v) {
        if (x.length > 300) throw new Error('Valor demasiado largo: ' + x.slice(0, 40) + '…');
        if (k === 'herramientas' && op === 'agregar') {
          if (/^Bash(\(\s*\*?\s*(:\*)?\s*\))?$/.test(x)) throw new Error('No se puede dar Bash sin límite. Pide comandos concretos, por ejemplo Bash(python3:*).');
          if (/\b(sudo|su)\b/.test(x)) throw new Error('No se puede dar sudo.');
        }
        if (k === 'carpetas' && op === 'agregar') {
          const p = expandir(x), home = os.homedir();
          if (!p.startsWith(home + path.sep)) throw new Error(`Solo carpetas dentro de tu usuario: ${x}`);
          if ([home, path.join(home, 'Downloads'), path.join(home, 'Documents'), path.join(home, 'Desktop')].includes(p))
            throw new Error(`Esa carpeta es demasiado amplia: ${x}. Pide una subcarpeta concreta.`);
          if (/\/(\.ssh|\.aws|\.gnupg|Library)(\/|$)/.test(p)) throw new Error(`Carpeta protegida: ${x}`);
          if (!fs.existsSync(path.dirname(p))) throw new Error(`No existe la carpeta: ${x}`);
        }
      }
      out[`${op}_${k}`] = [...new Set(v)];
    }
  }
  if (!Object.keys(out).length) throw new Error('La solicitud no pide ningún cambio.');
  return out;
}

// Texto claro de qué se pide (para la oficina y Telegram)
function describir(s) {
  const c = s.cambios, l = [];
  const nombres = { herramientas: 'herramientas', carpetas: 'carpetas', bloqueadas: 'prohibiciones' };
  if (c.permisos) l.push(c.permisos === 'acceptEdits' ? '• Crear y editar archivos en sus carpetas sin preguntar (acceptEdits)' : '• Volver a permisos normales (sin editar sin preguntar)');
  if (c.chrome !== undefined) l.push(c.chrome ? '• Usar tu Chrome real' : '• Quitarle Chrome');
  for (const k of Object.keys(LISTAS)) {
    if (c[`agregar_${k}`]) l.push(`• Agregar ${nombres[k]}: ${c[`agregar_${k}`].join(', ')}`);
    if (c[`quitar_${k}`]) l.push(`• Quitar ${nombres[k]}: ${c[`quitar_${k}`].join(', ')}`);
  }
  return l.join('\n');
}

function crear(agenteId, cambios, motivo, pidio) {
  const config = equipo.leerConfig();
  const a = equipo.buscar(config, agenteId);
  if (!a) throw new Error(`No encontré al agente "${agenteId}".`);
  const s = {
    id: crypto.randomBytes(3).toString('hex'),
    agente: a.id, nombre: a.nombre,
    cambios: validar(cambios || {}),
    motivo: String(motivo || '').slice(0, 1000),
    pidio: pidio || 'jefe',
    estado: 'pendiente',
    creada: new Date().toISOString(),
  };
  const l = leer(); l.push(s); guardar(l);
  return s;
}

function resolver(id, aprobar, por) {
  const l = leer();
  const s = l.find(x => x.id === String(id).trim().toLowerCase());
  if (!s) throw new Error(`No existe la solicitud ${id}.`);
  if (s.estado !== 'pendiente') throw new Error(`La solicitud ${s.id} ya está ${s.estado}.`);
  if (aprobar) equipo.aplicarPermisos(s.agente, s.cambios);
  Object.assign(s, { estado: aprobar ? 'aprobada' : 'rechazada', resuelta: new Date().toISOString(), por: por || 'oficina' });
  guardar(l);
  return s;
}

// Permisos actuales de un agente (para que el jefe sepa qué tiene)
function actuales(agenteId) {
  const config = equipo.leerConfig();
  const a = equipo.buscar(config, agenteId);
  if (!a) throw new Error(`No encontré al agente "${agenteId}".`);
  const carpeta = a.carpeta || (a.esJefe ? 'agentes/jefe' : `agentes/${a.id}`);
  return { id: a.id, nombre: a.nombre, carpeta, permisos: a.permisos || 'default', rolId: a.rolId || null,
    herramientas: a.herramientas || [], carpetasExtra: a.carpetasExtra || [], bloqueadas: a.bloqueadas || [], chrome: !!a.chrome,
    pendientes: leer().filter(s => s.agente === a.id && s.estado === 'pendiente') };
}

module.exports = { leer, crear, resolver, describir, actuales, validar };
