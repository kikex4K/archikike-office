// Chat con cada agente: lanza Claude Code en modo no interactivo (-p) dentro de la
// carpeta del agente y continúa siempre la misma sesión (--resume).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = __dirname;
const roles = require('./roles');
const DIR_CHATS = path.join(ROOT, 'datos', 'chats');
const enCurso = new Map(); // agenteId -> proceso
const origen = new Map();  // agenteId -> de quién viene el mensaje que está respondiendo ('tu', 'telegram', 'tarea'…)
const HERRAMIENTAS_JEFE = ['ver_equipo', 'delegar_tarea', 'ver_tareas', 'cerrar_tarea_aprobada', 'contratar_agente', 'renombrar_agente', 'despedir_agente', 'crear_area', 'editar_area', 'ver_roles', 'ver_permisos', 'solicitar_permisos'];

// Lo que el jefe NUNCA puede tocar directamente, aunque tenga acceso a la carpeta: así los permisos
// solo cambian con la aprobación de la persona (solicitar_permisos) y no puede ver el token de Telegram.
function protegidasJefe() {
  const r = '/' + ROOT;   // regla con ruta absoluta (//Users/...)
  const archivos = ['config.json', 'config.json.tmp', 'datos/permisos.json', 'datos/permisos.json.tmp', 'datos/telegram.json',
    '*.js', 'roles/**', 'package.json', 'package-lock.json'];
  const reglas = [];
  for (const f of archivos) reglas.push(`Edit(${r}/${f})`, `Write(${r}/${f})`);
  reglas.push(`Read(${r}/datos/telegram.json)`);
  // cp, mv, sed y tee podrían reescribir esos archivos sin pasar por Edit
  reglas.push('Bash(cp:*)', 'Bash(mv:*)', 'Bash(sed:*)', 'Bash(tee:*)', 'Bash(sudo:*)', 'Bash(rm -rf:*)');
  return reglas;
}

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
function expandir(p) { return path.resolve(String(p).replace(/^~(?=$|\/)/, os.homedir())); }

// Carpeta de trabajo del agente: la de config.json o una propia en ./agentes/<id>
function carpetaDe(agente) {
  return agente.carpeta ? expandir(agente.carpeta) : path.join(ROOT, 'agentes', agente.id);
}

function esEjecutable(p) {
  try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; }
}

// Busca el programa `claude`: config.json → PATH → instalaciones típicas → el de la app de escritorio.
function encontrarClaude(config) {
  if (config.claude) return expandir(config.claude);
  const candidatos = [];
  for (const d of (process.env.PATH || '').split(':')) if (d) candidatos.push(path.join(d, 'claude'));
  candidatos.push(
    path.join(os.homedir(), '.local', 'bin', 'claude'),
    path.join(os.homedir(), '.claude', 'local', 'claude'),
    '/usr/local/bin/claude', '/opt/homebrew/bin/claude',
  );
  const encontrado = candidatos.find(esEjecutable);
  if (encontrado) return encontrado;
  // Claude Code incluido en la app de escritorio (la versión más reciente)
  const base = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
  try {
    const bins = [];
    for (const v of fs.readdirSync(base))
      for (const h of fs.readdirSync(path.join(base, v))) {
        const b = path.join(base, v, h, 'claude.app', 'Contents', 'MacOS', 'claude');
        if (esEjecutable(b)) bins.push({ b, t: fs.statSync(b).mtimeMs });
      }
    bins.sort((a, b) => b.t - a.t);
    if (bins[0]) return bins[0].b;
  } catch {}
  return null;
}

function archivoChat(id) { return path.join(DIR_CHATS, id.replace(/[^\w-]/g, '_') + '.json'); }

function leerChat(id) {
  try { return JSON.parse(fs.readFileSync(archivoChat(id), 'utf8')); }
  catch { return { sessionId: null, mensajes: [], costo: 0 }; }
}

function guardarChat(id, chat) {
  fs.mkdirSync(DIR_CHATS, { recursive: true });
  fs.writeFileSync(archivoChat(id), JSON.stringify(chat, null, 2));
}

function borrarChat(id) { try { fs.unlinkSync(archivoChat(id)); } catch {} }

function personalidadJefe(config, agente) {
  return [
    `Eres ${agente.nombre}, el jefe del equipo de agentes de IA "${config.nombre || 'la oficina'}".`,
    'Hablas con la persona dueña del negocio. Tu trabajo es entender lo que pide, repartirlo entre tus agentes y entregarle un resumen claro.',
    'Tienes herramientas de la oficina:',
    '- ver_equipo: consulta quién está en el equipo (id, nombre, rol, área) y qué áreas existen. Úsala antes de delegar si no conoces al equipo.',
    '- delegar_tarea: crea una tarea en el Pipeline para un agente (caminas hasta su escritorio y se la entregas). El agente la hace en segundo plano y su entrega queda en "Espera aprobación" para que la persona la revise. Puedes delegar varias tareas seguidas. Escribe un brief completo y autocontenido, porque el agente no ve esta conversación. Puedes programarla para una fecha.',
    '- ver_tareas: muestra el Pipeline (pendientes, en progreso, preguntas de los agentes, esperando aprobación y completadas recientes) con sus entregas. Úsala para informar avances.',
    '- ver_roles: lista los roles del catálogo (copies, estrategia, SEO, diseño web, investigación…) para contratar agentes con el rol adecuado.',
    '- contratar_agente: agrega un agente nuevo a un área, idealmente con un rol del catálogo (aparece con su propio puesto). Úsala cuando te lo pidan, o propónla si falta un rol, pero confirma antes de contratar por tu cuenta.',
    '- renombrar_agente: cambia el nombre (y opcionalmente el rol o el área) de un agente, o el tuyo.',
    '- despedir_agente: saca a un agente del equipo (se va de la oficina). Hazlo solo si la persona lo pide explícitamente o te confirma.',
    '- crear_area: crea una sala nueva para un área del negocio. editar_area: cambia su nombre o icono.',
    '- ver_permisos: muestra los permisos actuales de un agente. solicitar_permisos: pide a la persona que apruebe darle o quitarle permisos a un agente (crear/editar archivos con acceptEdits, carpetas extra, herramientas como Bash(python3:*), prohibiciones, Chrome). NO se aplica hasta que la persona responde "sí" en la oficina o en Telegram. Pide lo mínimo necesario, explica el motivo y dile a la persona que está pendiente de su aprobación. Nunca intentes cambiar permisos de otra forma.',
    'Para organizar el equipo puedes combinar estas herramientas (crear un área y mover o contratar agentes en ella).',
    'No hagas tú el trabajo especializado: delega al agente con el rol adecuado. Nada se publica ni se envía sin que la persona lo apruebe en el Pipeline.',
    ...(Array.isArray(agente.carpetasExtra) && agente.carpetasExtra.length ? [
      `Además tienes acceso completo a los archivos de la carpeta de la oficina (${agente.carpetasExtra.map(expandir).join(', ')}): puedes leer, crear, modificar y borrar archivos ahí. Trabaja solo dentro de esa carpeta. Excepción: config.json, datos/permisos.json, roles/ y el código .js de la raíz están protegidos (los permisos solo cambian con solicitar_permisos y la aprobación de la persona); si hay que cambiar código del servidor, propónlo y que lo haga la persona.`,
      'Antes de modificar o borrar algo importante (config.json, server.js, archivos de datos/), explica qué vas a cambiar y haz una copia (por ejemplo config.json.bak). Para borrar, confirma antes con la persona salvo que te lo haya pedido explícitamente. Nunca toques datos/telegram.json.',
      'Si cambias código del servidor (*.js de la raíz), avisa que hace falta reiniciar la oficina para que se aplique. Los cambios en config.json se ven al instante.',
    ] : []),
    'Responde siempre en español, cercano y breve.',
    agente.instrucciones || '',
  ].filter(Boolean).join('\n');
}

// Respuestas que van a Telegram: cortas y en texto plano.
const ESTILO_TELEGRAM = [
  '',
  'ESTE MENSAJE LLEGA POR TELEGRAM: la persona lo lee en el celular, como texto plano.',
  '- Responde corto: lo esencial primero, idealmente menos de 10 líneas (unos 900 caracteres). Si hay mucho detalle, resume y di que lo completo está en la oficina.',
  '- No repitas lo que la persona acaba de decir, ni lo que ya le contaste antes en esta conversación, ni cierres con un resumen de lo mismo.',
  '- Sin tablas, sin títulos con # y sin **negritas**: Telegram los muestra como símbolos. Usa frases cortas y, si hace falta, viñetas con •.',
  '- Si necesitas una respuesta de la persona, haz una sola pregunta, clara, al final.',
].join('\n');

function personalidad(config, agente) {
  if (agente.esJefe) return personalidadJefe(config, agente);
  const area = (config.areas || []).find(a => a.id === agente.area);
  const rol = roles.rolDe(agente);
  return [
    `Eres ${agente.nombre}, un agente de IA del equipo "${config.nombre || 'la oficina'}".`,
    `Trabajas en el área de ${area ? area.nombre : agente.area}. Tu rol: ${agente.rol}.`,
    rol && rol.mision ? `Tu misión: ${rol.mision}` : '',
    'Hablas con la persona dueña del negocio desde la oficina visual. Responde en español, claro y breve.',
    'Si te piden algo fuera de tu rol, dilo y sugiere qué área debería encargarse.',
    agente.instrucciones || '',
  ].filter(Boolean).join('\n');
}

function resumenHerramienta(b) {
  const i = b.input || {};
  const base = (p) => (p ? path.basename(String(p)) : '');
  if (b.name === 'Bash') return i.description || 'Ejecutando un comando';
  if (b.name === 'Read') return `Leyendo ${base(i.file_path)}`;
  if (b.name === 'Write') return `Escribiendo ${base(i.file_path)}`;
  if (b.name === 'Edit') return `Editando ${base(i.file_path)}`;
  if (b.name === 'Grep' || b.name === 'Glob') return `Buscando ${i.pattern || ''}`;
  if (b.name === 'WebSearch') return `Buscando en la web: ${i.query || ''}`;
  return nombreHerramienta(b.name);
}

function explicarError(texto) {
  if (/not logged in|\/login|invalid api key|authentication/i.test(texto))
    return 'Claude Code no tiene una sesión iniciada fuera de la app. Abre una terminal, ejecuta `claude` y escribe `/login` (una sola vez). Mira el README.';
  return texto;
}

// Envía un mensaje y va emitiendo eventos: {tipo:'texto'|'herramienta'|'fin'|'error', ...}
// opciones.de: 'tu' (la persona) o 'jefe' (una tarea delegada por el jefe)
function enviar(config, agente, mensaje, emitir, opciones = {}) {
  const de = opciones.de || 'tu';
  if (enCurso.has(agente.id)) return emitir({ tipo: 'error', mensaje: `${agente.nombre} todavía está respondiendo el mensaje anterior.` });
  const bin = encontrarClaude(config);
  if (!bin) return emitir({ tipo: 'error', mensaje: 'No encontré Claude Code en este computador. Instálalo o indica su ruta en config.json → "claude".' });

  const cwd = carpetaDe(agente);
  if (!agente.carpeta) fs.mkdirSync(cwd, { recursive: true });
  if (!fs.existsSync(cwd)) return emitir({ tipo: 'error', mensaje: `La carpeta de ${agente.nombre} no existe: ${cwd}` });

  // historial:false → tarea del Pipeline: no se mezcla con el chat; usa su propia sesión (opciones.sessionId)
  const conHistorial = opciones.historial !== false;
  const chat = conHistorial ? leerChat(agente.id) : { sessionId: opciones.sessionId || null, mensajes: [] };
  if (conHistorial) {
    chat.mensajes.push({ rol: de, texto: mensaje, fecha: new Date().toISOString() });
    guardarChat(agente.id, chat);
  }
  // La autorización de envío solo vale si viene de la persona (chat con casilla o aprobación en el Pipeline)
  const autorizado = !!opciones.aprobado && (de === 'tu' || de === 'aprobacion');

  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--append-system-prompt', personalidad(config, agente) + (de === 'telegram' ? ESTILO_TELEGRAM : '')];
  // Permisos: los del agente (config.json → agentes[].permisos) o los generales (chat.permisos).
  // 'acceptEdits' le deja crear y editar archivos dentro de su carpeta sin preguntar.
  const rolActual = roles.rolDe(agente);
  const permisos = agente.permisos || (rolActual && rolActual.permisos) || (config.chat && config.chat.permisos) || 'default';
  args.push('--permission-mode', permisos);
  const modelo = agente.modelo || (config.chat && config.chat.modelo);
  if (modelo) args.push('--model', modelo);
  if (chat.sessionId) args.push('--resume', chat.sessionId);
  const env = { ...process.env };
  // Herramientas extra solo para este agente (config.json → agentes[].herramientas),
  // por ejemplo ["Bash(python3:*)"] para que pueda ejecutar scripts de Python.
  // herramientasConAprobacion (p. ej. enviar correos) solo se agregan en el mensaje en que la
  // persona marcó "Autorizar envío" en la oficina (opciones.aprobado). Sin eso, no existen.
  const permitidas = [...new Set([
    ...roles.herramientasDeRol(agente),          // las de su rol en roles/catalogo.json
    ...(Array.isArray(agente.herramientas) ? agente.herramientas : []),
    ...(autorizado && Array.isArray(agente.herramientasConAprobacion) ? agente.herramientasConAprobacion : []),
    ...(agente.skill ? ['Skill'] : []),                  // su skill de diseño web (oficina/skills, enlazada en su .claude/skills)
    ...(agente.playwright ? ['mcp__playwright'] : []),   // navegador Playwright para revisar páginas
  ])];
  if (!agente.esJefe && permitidas.length) args.push('--allowedTools', permitidas.join(','));
  // Chrome real de la persona (extensión Claude in Chrome), solo para agentes con "chrome": true
  if (!agente.esJefe && agente.chrome) args.push('--chrome');
  // Carpetas extra que puede leer (p. ej. la de búsqueda de empleo)
  for (const d of Array.isArray(agente.carpetasExtra) ? agente.carpetasExtra : []) args.push('--add-dir', expandir(d));
  // Skill asignada: la biblioteca oficina/skills debe poder leerse (el enlace de .claude/skills apunta ahí)
  if (agente.skill) args.push('--add-dir', path.join(ROOT, 'skills', agente.skill));
  // Playwright MCP (instalado en oficina/herramientas/playwright-mcp): Chrome sin ventana y sin tus sesiones
  if (!agente.esJefe && agente.playwright) {
    const cli = path.join(ROOT, 'herramientas', 'playwright-mcp', 'node_modules', '@playwright', 'mcp', 'cli.js');
    args.push('--mcp-config', JSON.stringify({ mcpServers: { playwright: { command: process.execPath,
      args: [cli, '--browser', 'chrome', '--headless', '--isolated', '--output-dir', path.join(cwd, 'capturas-playwright')] } } }));
  }
  // Comandos prohibidos para este agente (tienen prioridad), p. ej. ["Bash(rm:*)"]
  // Google Drive: solo el agente con "drive": true lo usa; a todos los demás se les quita el conector completo
  const sinDrive = agente.drive ? [] : ['mcp__claude_ai_Google_Drive'];
  const prohibidas = [...(Array.isArray(agente.bloqueadas) ? agente.bloqueadas : []), ...(agente.esJefe || agente.protegerOficina ? protegidasJefe() : []), ...sinDrive];
  if (prohibidas.length) args.push('--disallowedTools', prohibidas.join(','));
  if (agente.esJefe) {
    // Herramientas del jefe: un servidor MCP local que habla con esta oficina
    const mcp = { mcpServers: { oficina: {
      command: process.execPath,
      args: [path.join(ROOT, 'mcp-oficina.js')],
      env: { OFICINA_URL: `http://127.0.0.1:${opciones.puerto || config.puerto || 4321}` },
    } } };
    args.push('--mcp-config', JSON.stringify(mcp), '--strict-mcp-config',
      '--allowedTools', [...HERRAMIENTAS_JEFE.map(h => 'mcp__oficina__' + h), ...permitidas].join(','));
    env.MCP_TOOL_TIMEOUT = String(30 * 60 * 1000); // las tareas delegadas pueden tardar
  }

  const proc = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  enCurso.set(agente.id, proc);
  origen.set(agente.id, de);
  let entrada = mensaje;
  if (Array.isArray(agente.herramientasConAprobacion) && agente.herramientasConAprobacion.length) {
    const correo = agente.rolId === 'correo';
    entrada += autorizado
      ? (correo ? '\n\n[Oficina: en ESTE mensaje la persona autorizó enviar correos. Envía solo lo que aprobó.]'
                : '\n\n[Oficina: en ESTE mensaje la persona aprobó ejecutar lo que te pidió (por ejemplo publicar con --confirmado). Haz solo lo aprobado.]')
      : (correo ? '\n\n[Oficina: en este mensaje NO hay autorización para enviar correos. Si hace falta enviar, deja un borrador y explica así: "Marca la casilla ✉️ Autorizar envío de correos (justo encima del cuadro de texto) y, en ese mismo mensaje, escríbeme envíalo". No hables de un botón.]'
                : '\n\n[Oficina: en este mensaje NO hay aprobación de la persona para ejecutar acciones reales (publicar, prueba, verificar). Prepara y valida; la persona lo aprueba con "sí" en Telegram o "Aprobar y ejecutar" en el Pipeline.]');
  }
  proc.stdin.end(entrada);

  let respuesta = '', resto = '', errores = '', terminado = false;
  const herramientas = [];

  function terminar(evento) {
    if (terminado) return;
    terminado = true;
    enCurso.delete(agente.id);
    origen.delete(agente.id);
    if (!conHistorial) { emitir({ ...evento, herramientas }); return; }
    const c = leerChat(agente.id);
    if (evento.tipo === 'fin' && evento.sessionId) c.sessionId = evento.sessionId;
    if (evento.costo) c.costo = (c.costo || 0) + evento.costo;
    c.mensajes.push(evento.tipo === 'fin'
      ? { rol: 'agente', texto: respuesta || evento.texto || '', herramientas, fecha: new Date().toISOString() }
      : { rol: 'error', texto: evento.mensaje, fecha: new Date().toISOString() });
    guardarChat(agente.id, c);
    emitir(evento);
  }

  proc.stdout.on('data', (trozo) => {
    resto += trozo.toString('utf8');
    let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linea = resto.slice(0, i); resto = resto.slice(i + 1);
      if (!linea.trim()) continue;
      let d; try { d = JSON.parse(linea); } catch { continue; }
      if (d.type === 'stream_event') {
        const e = d.event || {};
        if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') {
          respuesta += e.delta.text;
          emitir({ tipo: 'texto', delta: e.delta.text });
        } else if (e.type === 'message_start' && respuesta && !respuesta.endsWith('\n\n')) {
          respuesta += '\n\n'; emitir({ tipo: 'texto', delta: '\n\n' });
        }
      } else if (d.type === 'assistant') {
        for (const b of (d.message && d.message.content) || [])
          if (b.type === 'tool_use') { const t = resumenHerramienta(b); herramientas.push(t); emitir({ tipo: 'herramienta', texto: t }); }
      } else if (d.type === 'result') {
        if (d.is_error) terminar({ tipo: 'error', mensaje: explicarError(d.result || (d.errors || []).join(' ') || 'Error desconocido'), sessionId: d.session_id });
        else terminar({ tipo: 'fin', texto: d.result, sessionId: d.session_id, costo: d.total_cost_usd || 0 });
      }
    }
  });
  proc.stderr.on('data', (t) => { errores += t.toString('utf8'); });
  proc.on('error', (e) => terminar({ tipo: 'error', mensaje: 'No pude iniciar Claude Code: ' + e.message }));
  proc.on('close', (codigo) => {
    if (!terminado) terminar({ tipo: 'error', mensaje: explicarError(errores.trim() || `Claude Code terminó sin respuesta (código ${codigo}).`) });
  });
}

// Versión que espera la respuesta completa (para tareas delegadas por el jefe).
function enviarYEsperar(config, agente, mensaje, opciones) {
  return new Promise((resolver) => {
    let texto = '';
    const herramientas = [];
    enviar(config, agente, mensaje, (ev) => {
      if (ev.tipo === 'texto') texto += ev.delta;
      else if (ev.tipo === 'herramienta') herramientas.push(ev.texto);
      else if (ev.tipo === 'fin') resolver({ ok: true, respuesta: texto || ev.texto || '', final: ev.texto || texto || '', herramientas, sessionId: ev.sessionId, costo: ev.costo || 0 });
      else if (ev.tipo === 'error') resolver({ ok: false, error: ev.mensaje });
    }, opciones);
  });
}

module.exports = { enviarYEsperar, enviar, leerChat, borrarChat, carpetaDe, encontrarClaude, ocupado: (id) => enCurso.has(id), origenActual: (id) => origen.get(id) || null };
