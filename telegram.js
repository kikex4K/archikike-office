// Canal de Telegram del jefe (adaptado de Agentes IA 3D, MIT, Ederland Studio).
// Long polling desde tu computador: no necesita servidor público. Solo atiende al dueño vinculado.
// La configuración (token y tu ID) vive en datos/telegram.json, solo en este computador.
const fs = require('fs');
const path = require('path');
const { limpiar, partir } = require('./texto-telegram');

const ARCHIVO = path.join(__dirname, 'datos', 'telegram.json');
const API = (token, metodo) => `https://api.telegram.org/bot${token}/${metodo}`;

function leerConfig() { try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); } catch { return {}; } }
function guardarConfig(c) {
  fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
  fs.writeFileSync(ARCHIVO, JSON.stringify(c, null, 2), { mode: 0o600 });
}

function crearBot({ alMensaje, alResponder, log = console.log }) {
  let detener = false, offset = 0;
  const estado = { conectado: false, usuario: null, error: null, pendienteId: null, pendienteNombre: null };
  const preguntas = {};   // message_id del aviso → id de la tarea (para responder con "Responder")

  const cfg = () => leerConfig();
  async function llamar(metodo, cuerpo) {
    const r = await fetch(API(cfg().token, metodo), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo || {}),
      signal: AbortSignal.timeout(70000),
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.description || metodo);
    return j.result;
  }
  async function enviar(chatId, texto) {
    const ids = [];
    // Texto plano legible y partido sin cortar frases (texto-telegram.js)
    for (const s of partir(limpiar(texto) || '(sin respuesta)')) {
      for (let i = 1; i <= 3; i++) {
        try { ids.push((await llamar('sendMessage', { chat_id: chatId, text: s })).message_id); break; }
        catch (e) { if (i === 3) log('Telegram no envió: ' + e.message); else await new Promise(r => setTimeout(r, 2500 * i)); }
      }
    }
    return ids;
  }

  async function bucle() {
    while (!detener) {
      if (!cfg().token) { estado.conectado = false; await new Promise(r => setTimeout(r, 5000)); continue; }
      try {
        if (!estado.conectado) {
          const yo = await llamar('getMe');
          Object.assign(estado, { conectado: true, usuario: yo.username, error: null });
          log(`Telegram conectado como @${yo.username}`);
        }
        const updates = await llamar('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
        for (const u of updates) {
          offset = u.update_id + 1;
          const m = u.message;
          if (!m) continue;
          const deId = String(m.from && m.from.id);
          const dueno = cfg().ownerId;
          if (!dueno) {
            Object.assign(estado, { pendienteId: deId, pendienteNombre: [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') });
            await enviar(m.chat.id, 'Hola. Para vincularme contigo, abre la oficina → el jefe → Equipo → Telegram y pulsa "Vincular".');
            continue;
          }
          if (deId !== String(dueno)) { await enviar(m.chat.id, 'Lo siento, solo atiendo a mi dueño.'); continue; }
          if (!m.text) { await enviar(m.chat.id, 'Por ahora solo leo mensajes de texto. ¿Me lo escribes?'); continue; }
          const escribiendo = setInterval(() => llamar('sendChatAction', { chat_id: m.chat.id, action: 'typing' }).catch(() => {}), 4500);
          llamar('sendChatAction', { chat_id: m.chat.id, action: 'typing' }).catch(() => {});
          try {
            const respondeA = m.reply_to_message && preguntas[m.reply_to_message.message_id];
            const respuesta = respondeA ? await alResponder(respondeA, m.text) : await alMensaje(m.text);
            await enviar(m.chat.id, respuesta);
          } catch (e) {
            await enviar(m.chat.id, 'Tuve un problema: ' + e.message);
          } finally { clearInterval(escribiendo); }
        }
      } catch (e) {
        if (/unauthorized|not found/i.test(e.message)) {
          Object.assign(estado, { conectado: false, error: 'El token no es válido.' });
          await new Promise(r => setTimeout(r, 30000));
        } else {
          estado.error = 'Sin conexión con Telegram, reintentando…';
          await new Promise(r => setTimeout(r, 10000));
        }
      }
    }
  }
  bucle();

  return {
    estado: () => ({ ...estado, configurado: !!cfg().token, vinculado: !!cfg().ownerId }),
    // Aviso al dueño; si es la pregunta de una tarea, recuerda el mensaje para recibir la respuesta
    async notificar(texto, tareaId, pie) {
      const dueno = cfg().ownerId;
      if (!dueno || !cfg().token) return;
      const nota = pie || (tareaId ? '(Si es una pregunta, respóndela con "Responder" sobre este mensaje.)' : '');
      const ids = await enviar(dueno, texto + (nota ? '\n\n' + nota : ''));
      if (tareaId) for (const id of ids) preguntas[id] = tareaId;
    },
    reiniciar() { Object.assign(estado, { conectado: false, error: null }); offset = 0; },
  };
}

module.exports = { crearBot, leerConfig, guardarConfig };
