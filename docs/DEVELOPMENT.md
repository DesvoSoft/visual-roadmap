# Desarrollo del visor

## Estructura

| Ruta | Función |
| --- | --- |
| `bin/visual-roadmap.js` | CLI: `init`, `live`, `serve`, `open`, comandos del agente y hooks. |
| `lib/agent.js` | Ediciones deterministas de `ROADMAP.md` para los comandos del agente (`start`, `done`, `eta`…). Funciones puras texto → texto; es el `main` del paquete. |
| `lib/git.js` | Lectura de git sin escribir: commits recientes con IDs de tarea y líneas cambiadas desde una hora dada. |
| `lib/server.js` | Servidor local, eventos SSE al cambiar el roadmap, `/git` para commits y `/shots` para capturas. |
| `lib/shots.js` · `lib/shot-hook.js` | Almacén de capturas por tarea (deduplicación, retención, compresión) y hook de Claude Code que las conserva. |
| `viewer/` | Fuentes del visor: parser, previsiones, vistas, idiomas y estilos. |
| `dist/roadmap.html` | HTML generado que se copia con `init` y sirve en modo live. |
| `templates/ROADMAP.seed.md` | Plantilla inicial sin tareas ficticias. |
| `SKILL.md` | Protocolo del agente que `init` instala en cada proyecto. `npm run build` lo copia a `skills/visual-roadmap/` para el plugin. |
| `.claude-plugin/` · `hooks/` · `skills/` · `types/` | Plugin de Claude Code; el repositorio es su propio marketplace. `hooks/register.tsx` dibuja el panel, la línea de estado y `/roadmap` a partir de `status --json`; `hooks/hooks.json` registra los mismos hooks de comando que `init`, con `--plugin`; `types/index.d.ts` declara el estado que guarda. |
| `bin/visual-roadmap` · `bin/visual-roadmap.cmd` | Lanzadores para el PATH que Claude Code da a los comandos del agente cuando el plugin está instalado. |
| `scripts/` | `build.js` genera el HTML portátil; `screenshots.js` regenera las capturas del README; `simulate.js` (`npm run demo`) reproduce una sesión de agente en un proyecto temporal para ver el visor en vivo. |
| `docs/design/` · `docs/proposals/` | Especificaciones y planes de funciones entregadas; propuestas aún no implementadas. |
| `AGENTS.md` | Guía para agentes que modifican este repositorio: dónde va cada cambio y reglas. |
| `examples/` | Datos de demostración, separados de la plantilla. |
| `test/` | Pruebas del parser, las previsiones, los comandos del agente, el servidor y los hooks. |
| `.github/workflows/ci.yml` | Pruebas en Linux y Windows con Node 18, 20 y 22, y comprobación de que el bundle está al día. |

## Flujo local

```bash
npm test
npm run build
npm start
npm run demo
npm run screenshots
claude plugin validate .      # manifiesto, hooks y módulo del plugin
claude plugin test .          # hooks/register.test.tsx contra el motor de Claude Code
claude --plugin-dir .         # sesión con el plugin cargado desde esta carpeta
```

`npm run demo` crea un proyecto temporal y ejecuta paso a paso una sesión de agente con la CLI real mientras el visor se actualiza; úsalo para revisar cambios visuales (`--step 1.5` acelera, `--no-open` no abre el navegador). `npm start` usa la demo ficticia en `examples/VOIDFRONT.md` y abre el servidor local en el puerto 3579. Para seguir un proyecto real, usa `node bin/visual-roadmap.js serve --file ruta/ROADMAP.md --port 3580` o instala el comando en ese proyecto.

Edita las fuentes de `viewer/` y vuelve a ejecutar `npm run build` antes de distribuir la herramienta o probar el HTML portátil. `dist/roadmap.html` está versionado porque `init` lo copia sin requerir un paso de compilación en el proyecto del usuario. La CI falla si `dist/roadmap.html` no coincide con las fuentes. Registra los cambios relevantes en `CHANGELOG.md`.

El plugin no tiene Node ni DOM: `hooks/register.tsx` corre en el entorno de Claude Code y todo lo que sabe del roadmap lo pide a la CLI con `$.process.run`. Un dato nuevo en el panel empieza por `status --json` (`lib/agent.js`) y sus tipos en `types/index.d.ts`. Las pruebas del panel (`claude plugin test .`) no corren en la CI porque necesitan Claude Code; `npm test` sí comprueba el manifiesto, los hooks de comando, la copia del skill y los lanzadores (`test/plugin.test.js`).

La sincronización usa un servidor en `127.0.0.1` y eventos SSE. El visor portátil también permite seleccionar un archivo manualmente. No requiere cuenta ni servicio remoto.

## Publicar una versión

1. Pasa `## [Unreleased]` de `CHANGELOG.md` a la nueva versión y actualiza `"version"` en `package.json` y en `.claude-plugin/plugin.json` (los tests exigen que coincidan; quien tiene el plugin de Claude Code recibe la versión nueva con `claude plugin update visual-roadmap`).
2. `npm publish` desde `main` limpio (compila y corre los tests antes; npm pide 2FA en el navegador).
3. Commit `chore(release): vX.Y.Z`, tag `vX.Y.Z`, push de ambos y release en GitHub con la sección del changelog.

El workflow `Release` corre con el tag: comprueba que coincida con `package.json`, corre los tests y publica solo si esa versión no está en npm. Cuando trusted publishing quede configurado para `release.yml` en npmjs.com, el paso 2 sobra y el tag publica solo.
