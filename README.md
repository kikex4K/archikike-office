# Archikike Office

**Tu equipo de agentes de IA trabajando en una oficina que puedes ver.**
Corre en tu computador, usa tu propia cuenta de [Claude Code](https://claude.com/claude-code) y se abre en el navegador.

> 🇬🇧 English version below.

![La Ciudadela: un castillo 3D con un salón por departamento y la lista de lo que espera tu aprobación](docs/capturas/ciudadela.png)

<details><summary>Ver más de La Ciudadela</summary>

**Revisar una entrega y aprobarla sin salir de la oficina**

![Una entrega abierta, con los botones Aprobar y Pedir corrección](docs/capturas/ciudadela-aprobar.png)

**Personalizar un departamento completo**

![El taller de personalización con el salón de Operaciones](docs/capturas/ciudadela-personalizar.png)

</details>

<details><summary>Ver los otros dos estilos: pixel art y oficina 3D</summary>

![Oficina en pixel art](docs/capturas/oficina-pixel.png)

![Oficina en 3D](docs/capturas/oficina-3d.png)

</details>

*Capturas con un equipo y datos de ejemplo.*

- 🏰 **La Ciudadela** (vista por defecto): un castillo 3D con un salón por área. La luz blanca señala a quien espera tu aprobación y la roja a quien te hizo una pregunta.
- ✅ **Lo que te espera, primero**: apruebas, corriges o respondes ahí mismo, con 6 segundos para deshacer.
- 🎨 **Personalizable por departamento**: nombre, color, decorado, piedra, ambiente y la ropa de todo el equipo.
- 🏢 **Otros dos estilos**: pixel art y oficina 3D. Se cambian en la barra de arriba.
- 👑 **Un jefe que reparte el trabajo**: le hablas como a una persona ("pídele a Valeria 3 copies para el lanzamiento") y él crea las tareas.
- 📋 **Pipeline con aprobación**: Pendiente → En progreso → Preguntas → **Espera aprobación** → Completada. Nada se publica ni se envía sin tu "sí".
- 🔐 **Permisos bajo control**: cada agente trabaja en su carpeta, con las herramientas que tú le das. Si necesita más, el jefe te lo pide y no cambia nada hasta que apruebas.
- 📱 **Telegram (opcional)**: habla con el jefe desde el celular, recibe avisos y aprueba respondiendo "sí".
- 💸 **Gastos**: cuánto lleva gastado cada agente hoy, en la semana o en el mes. En La Ciudadela, la luna se va tapando a medida que te acercas a tu tope diario (es un aviso visual: no detiene a los agentes).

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

## La Ciudadela

- **Clic en un salón o en un agente** para acercarte. **Ver toda la Ciudadela** vuelve al castillo completo.
- **Personalizar**: elige un departamento y cambia su estilo; puedes copiarlo a todos o volver al original.
- **Clic en la luna**: pon tu tope diario de gasto.
- Hay 8 salones además del trono. Cada área nueva ocupa el siguiente libre; si se llenan, las demás van en torres flotantes. Los `id` `contenido`, `youtube`, `ventas`, `operaciones`, `anuncios`, `seguridad`, `sala-ig` y `empleo` tienen salón y decorado propios.
- Tus estilos quedan en `datos/ciudadela.json`, solo en tu computador.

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

Hecho por [**Archikike Technology**](https://www.archikike.com) 🇨🇴. Licencia [MIT](LICENSE).

---

## 🇬🇧 English

**Archikike Office** is a local, visual office for your team of AI agents powered by [Claude Code](https://claude.com/claude-code). The UI is in Spanish.

- **The Citadel** (default view): a 3D castle with one hall per department. A white light marks who is waiting for your approval, a red one who has a question.
- **Approve, correct or answer on the spot**, with 6 seconds to undo.
- **Customize each department**: name, color, decor, stone, mood and the whole team's outfit.
- **Two more styles**: pixel art and 3D office.
- **A boss agent** that turns your requests into tasks and assigns them to the right agent.
- **Task pipeline with approval**: nothing is published or sent without your "yes".
- **Permission control**: each agent works in its own folder with the tools you allow; permission changes need your approval.
- **Optional Telegram bot** to talk to the boss and approve from your phone.
- **Cost tracking** per agent, with a moon that eclipses as you approach your daily limit (visual only).

**Quick start:** install Node.js 20+ and Claude Code (logged in), then `npm install && npm start` and open http://localhost:4321. On first run `config.json` is created from `config.example.json` (a boss plus 3 sample agents). See the Spanish sections above for configuration details.

MIT licensed. Credits: [Agentes IA 3D](https://github.com/ederland/Agentes_IA_3D) (MIT), [BeeKeeper](https://github.com/ranucho/beekeeper) (MIT), [Three.js](https://threejs.org) (MIT).
