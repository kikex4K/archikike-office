// Lee y modifica el equipo guardado en config.json (jefe, áreas y agentes).
const fs = require('fs');
const path = require('path');

const ARCHIVO = path.join(__dirname, 'config.json');
const roles = require('./roles');

const JEFE_POR_DEFECTO = { id: 'jefe', nombre: 'Jefe', rol: 'Jefe del equipo', sprite: 0 };

function leerConfig() {
  // Primera vez: si no hay config.json, se crea a partir de config.example.json
  if (!fs.existsSync(ARCHIVO)) fs.copyFileSync(path.join(__dirname, 'config.example.json'), ARCHIVO);
  const c = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
  c.jefe = { ...JEFE_POR_DEFECTO, ...(c.jefe || {}), esJefe: true };
  c.areas = c.areas || [];
  c.agentes = c.agentes || [];
  c.version = fs.statSync(ARCHIVO).mtimeMs;
  return c;
}

function guardarConfig(c) {
  const limpio = { ...c };
  delete limpio.version;
  if (limpio.jefe) { limpio.jefe = { ...limpio.jefe }; delete limpio.jefe.esJefe; }
  const tmp = ARCHIVO + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(limpio, null, 2) + '\n');
  fs.renameSync(tmp, ARCHIVO);
}

// El jefe y todos los agentes, para buscar por id, asignar sesiones y gastos.
function todos(c) { return [c.jefe, ...c.agentes]; }

function buscar(c, id) {
  const clave = String(id || '').trim().toLowerCase();
  return todos(c).find(a => a.id === clave)
    || todos(c).find(a => a.nombre.toLowerCase() === clave)
    || null;
}

function slug(texto) {
  return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'agente';
}

function buscarArea(c, area) {
  const clave = slug(area);
  return c.areas.find(a => a.id === clave || slug(a.nombre) === clave) || null;
}

function contratar(datos) {
  const c = leerConfig();
  const nombre = String(datos.nombre || '').trim();
  const cat = roles.catalogo().roles;
  const rolId = datos.rolId && cat[datos.rolId] ? datos.rolId : null;
  if (datos.rolId && !rolId) throw new Error(`No existe el rol "${datos.rolId}". Roles: ${Object.keys(cat).join(', ')}.`);
  const rol = String(datos.rol || (rolId ? cat[rolId].nombre : '')).trim();
  if (!nombre) throw new Error('Falta el nombre del agente.');
  if (!rol) throw new Error('Falta el rol del agente.');
  const area = buscarArea(c, datos.area);
  if (!area) throw new Error(`No existe el área "${datos.area}". Áreas: ${c.areas.map(a => a.nombre).join(', ')}.`);
  let id = slug(nombre), n = 2;
  while (buscar(c, id)) id = `${slug(nombre)}-${n++}`;
  const agente = { id, nombre, rol, area: area.id, ...(rolId ? { rolId } : {}) };
  if (datos.carpeta) agente.carpeta = String(datos.carpeta);
  if (datos.instrucciones) agente.instrucciones = String(datos.instrucciones);
  c.agentes.push(agente);
  guardarConfig(c);
  return agente;
}

function actualizar(id, cambios) {
  const c = leerConfig();
  const a = buscar(c, id);
  if (!a) throw new Error(`No encontré al agente "${id}".`);
  const destino = a.esJefe ? c.jefe : c.agentes.find(x => x.id === a.id);
  if (cambios.nombre !== undefined) {
    const nombre = String(cambios.nombre).trim();
    if (!nombre) throw new Error('El nombre no puede quedar vacío.');
    destino.nombre = nombre;
  }
  if (cambios.rol !== undefined && String(cambios.rol).trim()) destino.rol = String(cambios.rol).trim();
  if (cambios.rolId !== undefined && !a.esJefe) {
    const cat = roles.catalogo().roles;
    if (cambios.rolId && !cat[cambios.rolId]) throw new Error(`No existe el rol "${cambios.rolId}".`);
    if (cambios.rolId) destino.rolId = cambios.rolId; else delete destino.rolId;
  }
  if (cambios.area !== undefined && !a.esJefe) {
    const area = buscarArea(c, cambios.area);
    if (!area) throw new Error(`No existe el área "${cambios.area}".`);
    destino.area = area.id;
  }
  guardarConfig(c);
  return { ...destino };
}

const COLORES = ['#4f9dff', '#ff7a59', '#b46cff', '#2ec4a6', '#f2c14e', '#e85d9e', '#5cc8ff', '#8bc34a', '#ff9f43', '#a78bfa'];

function crearArea(datos) {
  const c = leerConfig();
  const nombre = String(datos.nombre || '').trim();
  if (!nombre) throw new Error('Falta el nombre del área.');
  if (buscarArea(c, nombre)) throw new Error(`Ya existe un área llamada "${nombre}".`);
  let id = slug(nombre), n = 2;
  while (c.areas.some(a => a.id === id)) id = `${slug(nombre)}-${n++}`;
  const usados = new Set(c.areas.map(a => a.color));
  const color = /^#[0-9a-f]{6}$/i.test(datos.color || '') ? datos.color : (COLORES.find(x => !usados.has(x)) || COLORES[c.areas.length % COLORES.length]);
  const area = { id, nombre, color, icono: String(datos.icono || '📁').trim().slice(0, 4) };
  c.areas.push(area);
  guardarConfig(c);
  return area;
}

function actualizarArea(id, cambios) {
  const c = leerConfig();
  const area = buscarArea(c, id);
  if (!area) throw new Error(`No existe el área "${id}".`);
  if (cambios.nombre !== undefined && String(cambios.nombre).trim()) area.nombre = String(cambios.nombre).trim();
  if (cambios.icono !== undefined && String(cambios.icono).trim()) area.icono = String(cambios.icono).trim().slice(0, 4);
  if (cambios.color && /^#[0-9a-f]{6}$/i.test(cambios.color)) area.color = cambios.color;
  guardarConfig(c);
  return area;
}

function borrarArea(id) {
  const c = leerConfig();
  const area = buscarArea(c, id);
  if (!area) throw new Error(`No existe el área "${id}".`);
  const dentro = c.agentes.filter(a => a.area === area.id);
  if (dentro.length) throw new Error(`El área ${area.nombre} todavía tiene agentes (${dentro.map(a => a.nombre).join(', ')}). Muévelos o despídelos primero.`);
  c.areas = c.areas.filter(a => a.id !== area.id);
  guardarConfig(c);
  return area;
}

function despedir(id) {
  const c = leerConfig();
  const a = buscar(c, id);
  if (!a) throw new Error(`No encontré al agente "${id}".`);
  if (a.esJefe) throw new Error('El jefe no se puede despedir a sí mismo.');
  c.agentes = c.agentes.filter(x => x.id !== a.id);
  guardarConfig(c);
  return a;
}

// Aplica una solicitud de permisos YA APROBADA por la persona (permisos.js → resolver)
function aplicarPermisos(id, cambios) {
  const c = leerConfig();
  const a = buscar(c, id);
  if (!a) throw new Error(`No encontré al agente "${id}".`);
  const destino = a.esJefe ? c.jefe : c.agentes.find(x => x.id === a.id);
  if (cambios.permisos === 'default') delete destino.permisos;
  else if (cambios.permisos) destino.permisos = cambios.permisos;
  if (cambios.chrome === true) destino.chrome = true;
  if (cambios.chrome === false) delete destino.chrome;
  for (const [k, campo] of [['herramientas', 'herramientas'], ['carpetas', 'carpetasExtra'], ['bloqueadas', 'bloqueadas']]) {
    let v = Array.isArray(destino[campo]) ? destino[campo].slice() : [];
    for (const x of cambios[`agregar_${k}`] || []) if (!v.includes(x)) v.push(x);
    const quitar = new Set(cambios[`quitar_${k}`] || []);
    v = v.filter(x => !quitar.has(x));
    if (v.length) destino[campo] = v; else delete destino[campo];
  }
  guardarConfig(c);
  return { ...destino };
}

module.exports = { leerConfig, todos, buscar, contratar, actualizar, crearArea, actualizarArea, borrarArea, despedir, aplicarPermisos };
