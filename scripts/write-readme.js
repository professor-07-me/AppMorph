'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const { summary: s, entries } = require('../data/catalog.json');
const passed = entries.filter((e) => e.buildTest === 'passed').map((e) => `#${e.id} ${e.combination}`);
fs.writeFileSync(path.join(root, 'README.md'), `# AppMorph

<img src="assets/logo.png" alt="AppMorph" width="420">

AppMorph is a desktop app that analyzes a project ZIP, tells you whether it can really be packaged, and builds **exactly one** output format you choose.

## Workflow
Upload ZIP → Analyze → Target OS → Compatibility → Output format → Confirm → Build → Validate → Deliver

## Supported technologies
Of ${s.total} catalog entries: **${s.supported} supported**, **${s.conditional} conditional** (need a toolchain or project configuration), **${s.manual} need manual adaptation**, **${s.incompatible} not convertible**. Full list with reasons: [docs/SUPPORT_REPORT.md](docs/SUPPORT_REPORT.md).

**Actually build-tested for Windows (${passed.length}):** ${passed.join('; ')}. Everything else has a route but is **not verified**.

Skipped groups: mobile-only projects, Dockerized apps, editor-only game engines (Unity, Unreal, GameMaker…), licensed toolchains (Delphi, MATLAB, LabVIEW) and runtimes AppMorph does not bundle (PHP, Ruby, R).

## Target platforms
| Target | Formats | Notes |
|---|---|---|
| Windows | EXE installer, portable EXE, single EXE, MSI | MSI and several native toolchains need a Windows host |
| Linux | AppImage, DEB, RPM, ELF | Linux host |
| macOS | DMG (web/Electron projects) | macOS host; unsigned; not tested |
| ChromeOS | PWA ZIP | Static web and web builds; must be hosted over HTTPS to install |
| Android / iOS | none | No adapter |

## Installation
Run the installer for your OS. Installers are unsigned, so Windows SmartScreen will warn. For web projects install Node.js 22, then use **Settings → Install web packaging toolchain**.

## Development
\`\`\`bash
npm ci
npm start                      # desktop app
npm run lint && npm test
npm run test:ui                # xvfb-run -a npm run test:ui on headless Linux
npm run catalog                # rebuild catalog and support report
npm run verify:adapters        # real Windows sample builds (scripts/clean-env.sh if Wine aborts)
node src/cli.js analyze project.zip
node src/cli.js build project.zip --os windows --format exe-portable --yes
\`\`\`

## Building AppMorph
\`npm run dist:linux\`, \`npm run dist:win\` (from Linux needs Wine), \`npm run dist:mac\` (macOS only). CI: \`.github/workflows/build.yml\` builds on native runners and bundles \`installers.zip\`.

## Required SDKs and toolchains
Depends on the project: Node.js, Wine (Windows installers from Linux), Go, Rust, CMake with MinGW-w64/MSVC, .NET 8, JDK 17 (+ WiX), Python 3.10+, Flutter, Godot, Bun, Deno and others. **Settings** shows what is found.

## Known limitations
- Server projects must listen on \`process.env.PORT\`.
- External databases are never bundled.
- Frameworks using server-side rendering need a static export.
- Validation checks file structure, not application behaviour.
- Generated apps use the default Electron icon.
- One build at a time. No code signing.

## Security
See [SECURITY.md](SECURITY.md). Building a project runs its code; there is no sandbox.

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md). License: MIT.
`);
