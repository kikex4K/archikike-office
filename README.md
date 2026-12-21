# Archikike Office

**Tu equipo de agentes de IA trabajando en una oficina que puedes ver.**
Corre en tu computador, usa tu propia cuenta de [Claude Code](https://claude.com/claude-code) y se abre en el navegador.

> 🇬🇧 English version below.

![Oficina en pixel art: una sala por área con el jefe y los agentes](docs/capturas/oficina-pixel.png)

<details><summary>Ver la oficina en 3D</summary>

![Oficina en 3D](docs/capturas/oficina-3d.png)

</details>

- 🏢 **Oficina visual**: pixel art (por defecto) o 3D. Cada área tiene su sala; ves quién trabaja, quién descansa y cuándo el jefe le lleva una tarea a alguien.
- 👑 **Un jefe que reparte el trabajo**: le hablas como a una persona ("pídele a Valeria 3 copies para el lanzamiento") y él crea las tareas.
- 📋 **Pipeline con aprobación**: Pendiente → En progreso → Preguntas → **Espera aprobación** → Completada. Nada se publica ni se envía sin tu "sí".
- 🔐 **Permisos bajo control**: cada agente trabaja en su carpeta, con las herramientas que tú le das. Si necesita más, el jefe te lo pide y no cambia nada hasta que apruebas.
- 📱 **Telegram (opcional)**: habla con el jefe desde el celular, recibe avisos y aprueba respondiendo "sí".
- 💸 **Gastos**: cuánto lleva gastado cada agente hoy, en la semana o en el mes.

## Requisitos

- [Node.js](https://nodejs.org) 20 o superior.
- [Claude Code](https://claude.com/claude-code) instalado y con sesión iniciada (`claude` y luego `/login`).
- macOS o Linux (en Windows, con WSL).

## Arrancar

```bash
git clone https://github.com/kikex4K/archikike-office.git
```

```bash
cd archikike-office && npm install && npm start
```

Abre http://localhost:4321. La primera vez se crea `config.json` a partir de `config.example.json`, con un jefe y 3 agentes de ejemplo (Valeria, Mateo y Lucas).

## Cómo se usa

1. **Clic en el jefe → Chat**: pídele lo que necesitas. Él decide a quién se lo da y lo deja en el Pipeline.
2. **📋 Pipeline**: los agentes trabajan en segundo plano (máximo 2 a la vez). Si a uno le falta un dato, la tarea pasa a **Preguntas** y le respondes ahí.
3. **Espera aprobación**: revisas la entrega y eliges **✓ Aprobar** o **✎ Pedir correcciones**.
4. **Clic en un agente**: chateas directo con él.
5. **Jefe → Equipo**: contratar agentes con un rol del catálogo, renombrar, mover de área, despedir, crear áreas y conectar Telegram.

## Configurar (`config.json`)

- `jefe`: nombre y rol. `areas`: `id`, `nombre`, `color`, `icono`.
- `agentes`: `id`, `nombre`, `rol`, `area`, `rolId` (ver `roles/catalogo.json`) y, si quieres:
  - `instrucciones`: su forma de trabajar.
  - `carpeta`: dónde trabaja (sin ella usa `agentes/<id>`). `carpetasExtra`: otras carpetas que puede leer.
  - `permisos` (ej. `acceptEdits`), `herramientas` (ej. `["Bash(python3:*)"]`), `bloqueadas` (prohibidas, tienen prioridad).
  - `herramientasConAprobacion`: herramientas que solo recibe en la ejecución que tú apruebas.
  - `chrome: true`: usa tu Chrome con la extensión Claude in Chrome.
  - `revisarCada` (minutos) + `tareaPeriodica`: rondas automáticas, con `horario` y `diasLibres`.
- Los cambios en `config.json` se ven al instante; los cambios en el código necesitan reiniciar.

**Roles incluidos:** coordinador, copies para redes, LinkedIn y X, estrategia, lanzamientos, textos y SEO, diseño web, automatizaciones, investigación, postulaciones, correo y personalizado.

## Telegram (opcional)

Jefe → Equipo → Telegram: crea un bot con **@BotFather**, pega el token, escríbele al bot y pulsa **Vincular**. Solo atiende a tu cuenta. El token queda en `datos/telegram.json`, solo en tu computador.

## Seguridad

- Todo corre en tu computador: no hay servidor en la nube ni cuentas extra.
- El jefe no puede editar `config.json`, los permisos ni el código del servidor: solo pedirte cambios.
- Se rechazan solas `bypassPermissions`, `Bash` sin límite, `sudo` y carpetas demasiado amplias.
- `config.json`, `datos/` y `agentes/` están en `.gitignore`: tus conversaciones y tareas no se suben a GitHub.

## Créditos

- Escena 3D, flujo del Pipeline, catálogo de roles y bot de Telegram adaptados de [Agentes IA 3D](https://github.com/ederland/Agentes_IA_3D) (MIT, © 2026 Ederland Studio).
- Arte pixel (salas y personajes): [BeeKeeper](https://github.com/ranucho/beekeeper) (MIT, © 2026 Ran Aviv).
- 3D con [Three.js](https://threejs.org) (MIT).

Hecho por **Archikike Technology** 🇨🇴. Licencia [MIT](LICENSE).

---

## 🇬🇧 English

**Archikike Office** is a local, visual office for your team of AI agents powered by [Claude Code](https://claude.com/claude-code). The UI is in Spanish.

- **Visual office** (pixel art or 3D): one room per area; see who is working and watch the boss hand out tasks.
- **A boss agent** that turns your requests into tasks and assigns them to the right agent.
- **Task pipeline with approval**: nothing is published or sent without your "yes".
- **Permission control**: each agent works in its own folder with the tools you allow; permission changes need your approval.
- **Optional Telegram bot** to talk to the boss and approve from your phone.
- **Cost tracking** per agent.

**Quick start:** install Node.js 20+ and Claude Code (logged in), then `npm install && npm start` and open http://localhost:4321. On first run `config.json` is created from `config.example.json` (a boss plus 3 sample agents). See the Spanish sections above for configuration details.

MIT licensed. Credits: [Agentes IA 3D](https://github.com/ederland/Agentes_IA_3D) (MIT), [BeeKeeper](https://github.com/ranucho/beekeeper) (MIT), [Three.js](https://threejs.org) (MIT).
