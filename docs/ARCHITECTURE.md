# Architecture and decisions

`ZIP → zip.js → detect.js → feasibility.js → adapters/ → pipeline.js → validate.js → history.js`

| Module | Role |
|---|---|
| `src/core/zip.js` | Safe extraction |
| `src/core/detect.js` | Technologies, entry points, adapter selection |
| `src/core/feasibility.js` | Valid OS and output formats, prerequisites |
| `src/core/adapters/` | One adapter per build route: formats, tools, check, build |
| `src/core/toolchain.js` | Finds tools; installs the web toolchain on request |
| `src/core/pipeline.js` | Consent, private work copy, one build at a time, validation, history |
| `src/main`, `src/renderer` | Electron UI (sandboxed renderer, fixed IPC list) |

## Decisions
- **No framework in the UI.** Plain DOM code keeps the dependency surface small. Text is never parsed as HTML.
- **Build tools are not bundled.** electron-builder and Electron are installed on request into the data folder, so the installer stays smaller and versions are visible. Node.js is a prerequisite for web builds.
- **Adapters are command recipes around each ecosystem's own tool.** There is no generic wrapper for unrelated languages.
- **Cross-building only where the tool really supports it** (Electron via Wine, Go, CMake/GCC via MinGW, Bun, Deno). PyInstaller and jpackage are host-only.
- **Consent** is required for any adapter that runs project code. npm install scripts are off by default.
- **Status and testing are separate.** "Supported" means a route exists; `data/verification.json` records real builds.

## Adding an adapter
Add an object with `id, name, approach, runsProjectCode, formats(os, host), tools(os), build(ctx)` (optional `check`), select it in `detect.js`, map catalog IDs in `scripts/classify.js`, then add a fixture in `scripts/fixtures.js`.
