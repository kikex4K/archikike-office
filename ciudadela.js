// La Ciudadela: estilo de cada departamento y tope diario de gasto (solo visual). Se guarda en datos/ciudadela.json
const fs = require('fs');
const path = require('path');
const ARCHIVO = path.join(__dirname, 'datos', 'ciudadela.json');
const HEX = /^#[0-9a-f]{6}$/i;
const DECOR = ['trono', 'contenido', 'youtube', 'ventas', 'operaciones', 'anuncios', 'seguridad', 'sala-ig', 'empleo', 'cristales', 'observatorio', 'forja', 'vacio'];
const VALIDO = {
  nombre: v => typeof v === 'string' && v.trim().length > 0 && v.length <= 30,
  color: v => HEX.test(v), piedra: v => HEX.test(v), capa: v => v === '' || HEX.test(v),
  luz: v => [0.5, 1, 1.7].includes(v), decor: v => DECOR.includes(v),
  gorro: v => ['', 'lobo', 'cuernos', 'alas', 'corona'].includes(v),
};

function leer(archivo = ARCHIVO) {
  if (!fs.existsSync(archivo)) return { estilos: {}, tope: 0 };
  const d = JSON.parse(fs.readFileSync(archivo, 'utf8'));   // si está dañado, que falle: no se pisa con vacío
  return { estilos: d.estilos || {}, tope: d.tope || 0 };
}

function guardar(d, archivo = ARCHIVO) {
  const actual = leer(archivo);
  if (d.tope !== undefined) {
    const t = Number(d.tope);
    if (!Number.isFinite(t) || t < 0 || t > 100000) throw new Error('El tope debe ser un número entre 0 y 100000.');
    actual.tope = t;
  }
  if (d.estilos !== undefined) {
    if (!d.estilos || typeof d.estilos !== 'object' || Array.isArray(d.estilos)) throw new Error('Estilos no válidos.');
    const limpio = {};
    for (const [id, e] of Object.entries(d.estilos)) {
      if (!/^[a-z0-9-]{1,40}$/.test(id) || !e || typeof e !== 'object') continue;
      const s = {};
      for (const k of Object.keys(VALIDO)) if (e[k] !== undefined) {
        if (!VALIDO[k](e[k])) throw new Error(`Valor no válido para ${k}.`);
        s[k] = e[k];
      }
      if (Object.keys(s).length) limpio[id] = s;
    }
    actual.estilos = limpio;
  }
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo + '.tmp', JSON.stringify(actual, null, 2) + '\n');
  fs.renameSync(archivo + '.tmp', archivo);
  return actual;
}

module.exports = { leer, guardar };
