// Texto para Telegram : los mensajes llegaban cortados en mitad de una frase
// y con el formato de la oficina (tablas, **negritas**, ## títulos) que en Telegram se ve como símbolos.
// Telegram muestra texto plano (no usamos parse_mode) y acepta hasta 4096 caracteres por mensaje.

/** Pasa el markdown de las entregas a texto plano legible en el celular. */
function limpiar(texto) {
  return String(texto || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l))          // separadores de tabla |---|---|
    .map((l) => {
      if (/^\s*\|.*\|\s*$/.test(l)) {                                                     // fila de tabla → "a · b · c"
        return l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean).join(' · ');
      }
      return l
        .replace(/^\s{0,3}#{1,6}\s+(.*)$/, '$1')                                          // "## Título" → "Título"
        .replace(/^(\s*)[-*]\s+/, '$1• ')                                                  // viñetas
        .replace(/^\s*>\s?/, '');                                                          // citas
    })
    .join('\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')                                                       // **negrita**
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')                                                         // `código`
    .replace(/^\s*```.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Recorta sin partir frases: busca el último fin de párrafo, línea o frase antes del máximo. */
function recortar(texto, max, cola = '…') {
  const s = String(texto || '').trim();
  if (s.length <= max) return s;
  const trozo = s.slice(0, max);
  const minimo = Math.floor(max * 0.5);
  for (const corte of ['\n\n', '\n', '. ', '? ', '! ', '; ', ', ', ' ']) {
    const i = trozo.lastIndexOf(corte);
    if (i >= minimo) return trozo.slice(0, i + (corte.trim() ? 1 : 0)).trim() + (cola ? ' ' + cola : '');
  }
  return trozo.trim() + (cola ? ' ' + cola : '');
}

/** Parte un texto largo en mensajes de Telegram sin cortar frases ni palabras. */
function partir(texto, max = 3800) {
  const partes = [];
  let s = String(texto || '').trim();
  while (s.length > max) {
    const p = recortar(s, max, '');
    partes.push(p);
    s = s.slice(p.length).trim();
  }
  if (s) partes.push(s);
  return partes.length ? partes : ['(sin respuesta)'];
}

module.exports = { limpiar, recortar, partir };
