// Catálogo de roles (roles/catalogo.json), adaptado de Agentes IA 3D (MIT, Ederland Studio).
// Cada rol define la misión base y los grupos de herramientas del agente.
const fs = require('fs');
const path = require('path');

const ARCHIVO = path.join(__dirname, 'roles', 'catalogo.json');

function catalogo() {
  try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); }
  catch { return { herramientas: {}, roles: {} }; }
}

function rolDe(agente) {
  const c = catalogo();
  return c.roles[agente.rolId] || null;
}

// Herramientas que da el rol (los grupos se expanden con el catálogo)
function herramientasDeRol(agente) {
  const c = catalogo();
  const rol = c.roles[agente.rolId];
  if (!rol) return [];
  const lista = new Set();
  for (const g of rol.herramientas || []) for (const t of c.herramientas[g] || [g]) lista.add(t);
  return [...lista];
}

module.exports = { catalogo, rolDe, herramientasDeRol };
