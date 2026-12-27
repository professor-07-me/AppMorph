'use strict';
/**
 * Feasibility assessment of every catalog entry. Later rules override earlier ones;
 * build-test results come only from data/verification.json (written by real builds).
 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const source = require('../data/catalog.source.json');
let verification = {};
try { verification = require('../data/verification.json'); } catch { /* no builds run yet */ }

const rules = new Map();
const ids = (spec) => String(spec).split(',').flatMap((p) => { const [a, b = a] = p.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
const set = (spec, value) => ids(spec).forEach((i) => rules.set(i, value));

const A = (adapter, deps, note = null) => ({ status: 'supported', adapter, deps, reason: note });
const B = (adapter, deps, reason) => ({ status: 'conditional', adapter, deps, reason });
const D = (reason, change, future = true) => ({ status: 'manual', adapter: null, deps: [], reason, requiredChange: change, futurePossible: future });
const C = (reason, change, future = false) => ({ status: 'incompatible', adapter: null, deps: [], reason, requiredChange: change, futurePossible: future });

const WEB = ['Node.js', 'electron-builder', 'Electron', 'Wine (only when building on Linux)'];
const NPMWEB = ['Node.js + npm', 'electron-builder', 'Electron', 'Project build script'];

// Web
set('1-4,6-9', A('web-static', WEB));
set('10', A('web-static', WEB, 'WASM is served through the app:// protocol.'));
set('5', A('web-typescript', ['TypeScript (tsc)', ...WEB]));
set('11-24', A('web-static', WEB, 'Local or CDN CSS/JS works directly; a package build is used when package.json has a build script.'));
set('25-30', B('web-build', NPMWEB, 'Component libraries need an npm project with a build script.'));
set('31-34,37-41', A('web-static', WEB, 'CDN/local script use works directly; npm-based setups use the web-build adapter.'));
set('35,36,42-44', B('web-build', NPMWEB, 'Needs a working production build script (Ext JS also needs a Sencha licence).'));
set('45-48', B('web-build', NPMWEB, 'Style preprocessing must be part of the npm build script.'));
set('49-70', A('web-build', NPMWEB, 'The build must emit a static index.html.'));
set('71', A('web-static', WEB, 'Client-only htmx pages work; server endpoints need a server adapter.'));
set('72-125', A('web-build', NPMWEB, 'The build must emit a static index.html.'));
set('90,92,93', B('web-build', NPMWEB, 'Not a standard Angular CLI toolchain; needs a custom working build script.'));

// Meta-frameworks
set('126-141', B('web-build', NPMWEB, 'Only static export/SPA mode. SSR, API routes and server adapters require manual adaptation.'));
set('127,129', D('This framework is server-first and has no general static export.', 'Switch to SPA/static mode or provide a plain Node server entry that listens on PORT.'));

// Server runtimes
const NODE = ['Node.js + npm', 'electron-builder', 'Electron'];
set('142,143', B('node-server', NODE, 'Works when the program is an HTTP server listening on process.env.PORT. Command-line-only programs need manual adaptation.'));
set('144-147', A('node-server', NODE, 'Server must listen on process.env.PORT.'));
set('148,149', B('node-server', NODE, 'The TypeScript build must output a JavaScript entry named in "main".'));
set('150,168', B('bun', ['Bun'], 'Elysia is built for Bun and is compiled with bun build --compile.'));
set('159', D('Elysia is Bun-first; running it on Deno needs a runtime adapter change.', 'Run it on Bun instead.'));
set('151-156', B('deno', ['Deno'], 'Server or CLI compiled with deno compile; the user opens the local URL in a browser (no window shell).'));
set('157', D('NestJS relies on decorator metadata and Node tooling that deno compile does not reliably handle.', 'Build for Node.js.'));
set('158,167', D('AdonisJS targets Node.js only.', 'Run AdonisJS on Node.js.'));
set('160-165', B('bun', ['Bun'], 'Compiled with bun build --compile; the user opens the local URL in a browser (no window shell).'));
set('166', B('bun', ['Bun'], 'NestJS optional dynamic imports may need bundler externals configuration.'));

// Data layers and full stack
set('169,175-177', B('node-server', NODE, 'Local data must be written to the working directory (app user-data), not beside the code. Native drivers need a build on Windows.'));
set('170-174', B('node-server', NODE, 'The app is packaged; the database server itself is NOT bundled and must be reachable.'));
set('178,182,186', B('node-server', NODE, 'Needs a root package.json that builds the frontend and serves it from the Node server. Native SQLite drivers require building on Windows.'));
set('179-181,183-185,187-189', B('node-server', NODE, 'Same single-root layout; the database server is external and not bundled.'));
set('190-201', B('node-server', NODE, 'Needs the framework\'s Node server output as a runnable JavaScript "main" that honours PORT. Databases other than SQLite stay external.'));

// Desktop shells
set('202-206', A('electron', NODE, 'Uses the project\'s own main process.'));
set('207-211', B('tauri', ['Rust', 'tauri-cli', 'WebView2', 'MSVC Build Tools'], 'Built with Tauri\'s bundler on Windows.'));
set('212-216', B('nwjs', ['NW.js Windows runtime (NWJS_HOME)', 'NSIS'], 'Framework projects must be production-built first and have a root package.json with "main".'));
set('217-221', B('neutralino', ['neu CLI'], 'Framework output must already be in the Neutralino resources folder.'));
set('222-231', B('dotnet', ['.NET 8 SDK', 'WebView2 runtime'], 'Needs the existing .NET host project; web assets must be included by that project.'));
set('232-241', B('cmake', ['CMake', 'C++ compiler', 'CEF or Ultralight SDK (vendor terms apply)'], 'Needs the existing native host project and SDK; AppMorph does not generate a host.'));

// Python
const PY = ['Python 3.10+ on Windows', 'PyInstaller (installed into a venv)'];
set('242-245,248-251,253,254', B('python', PY, 'PyInstaller cannot cross-compile: build on Windows.'));
set('246', B('python', PY, 'Build on Windows; Kivy may need its PyInstaller hooks in a .spec file.'));
set('247', D('Flet ships its own "flet build/pack" pipeline that AppMorph does not implement.', 'Run "flet pack" yourself.'));
set('252', D('BeeWare/Toga packaging is done by Briefcase, which AppMorph does not implement.', 'Run "briefcase package windows".'));
set('255,257,265-269', B('python', PY, 'The entry script must start the server itself and open the browser.'));
set('256', D('Django needs a custom launcher, static collection and settings changes.', 'Add a launcher script that serves the WSGI app, and configure data paths.'));
set('258,262-264', D('This framework must be launched by its own CLI runner, so a frozen entry script does not work unchanged.', 'Add a launcher that invokes the framework runner and include its data files.'));
set('259-261', B('python', PY, 'Entry script must start the server; package data may need PyInstaller hooks.'));
set('270,271,273,274', B('python', PY, 'Build on Windows; asset folders named assets/data/resources are included.'));
set('272,424', D('Panda3D uses its own build_apps distribution system.', 'Add a setup.py with build_apps options.'));
set('275,383', D('Ren\'Py games are distributed by the Ren\'Py launcher, not PyInstaller.', 'Build the distribution in the Ren\'Py launcher.'));
set('276', D('Godot Python bindings need engine-specific export templates.', 'Export through Godot with the plugin configured.'));
set('277-279,282', B('python', PY, 'Build on Windows; large native wheels increase size and may need hooks.'));
set('280,281', B('python', PY, 'Very large output (often over 1 GB); GPU runtimes and hidden imports may need a .spec file.'));
set('283,406', D('A notebook is not an application entry point.', 'Convert the notebook into a script or web app with an explicit entry point.'));
set('416,417,423', B('python', PY, 'Build on Windows; .ui files must be in an included data folder.'));
set('418', B('python', PY, 'Server entry must start itself; templates/ and static/ are included.'));
set('419,421,422', B('python', PY, 'The frontend must already be built into static/; the Python entry serves it.'));
set('420', D('Django + React needs a launcher and settings changes.', 'Add a WSGI launcher and point static files at the built frontend.'));

// JVM
const JVM = ['JDK 17+ on Windows', 'jpackage', 'WiX 3 (jpackage installers)'];
set('284,287', B('java-plain', JVM, 'jpackage builds only on the target OS. Projects with dependencies need Maven/Gradle.'));
set('285,286,288', B('java-maven or java-gradle', [...JVM, 'Maven or Gradle'], 'Build must produce a runnable fat JAR including platform natives.'));
set('289-291,293,295-298', B('java-maven or java-gradle', [...JVM, 'Maven or Gradle'], 'Build must produce a runnable fat JAR; server apps open no window of their own.'));
set('292', D('Jakarta EE applications deploy into an application server.', 'Embed a server so the build yields a runnable JAR.'));
set('294', B('java-maven or java-gradle', [...JVM, 'Maven or Gradle'], 'Vaadin needs its production profile configured to create a runnable JAR.'));
set('347', B('java-gradle', [...JVM, 'Gradle'], 'Needs a runnable fat JAR with Windows natives.'));
set('348,349,370,371', B('java-maven or java-gradle', [...JVM, 'Maven or Gradle'], 'Needs a Maven/Gradle build yielding a runnable fat JAR (sbt is not supported).'));
set('390', B('java-gradle', [...JVM, 'Gradle'], 'Desktop module must produce a runnable JAR under build/libs; multi-module layouts may need adjusting.'));

// Native
const CC = ['CMake', 'MinGW-w64 or MSVC', 'Library development files'];
set('299', B('cmake', [...CC, 'Qt 6 (licence terms apply)', 'windeployqt'], 'Needs CMakeLists.txt. Qt DLLs must be deployed next to the EXE unless Qt is static.'));
set('300-311,313', B('cmake', CC, 'Needs CMakeLists.txt and the library installed for Windows; DLLs may need to ship beside the EXE.'));
set('312,314', B('cmake', ['CMake', 'MinGW-w64 or MSVC'], 'Uses Windows system libraries.'));
set('315-317', B('cmake', CC, 'Needs CMakeLists.txt and the Windows library.'));

// .NET
const NET = ['.NET 8 SDK', 'NuGet access'];
set('318-320', B('dotnet', [...NET, 'Windows'], 'Windows-only UI framework: build on Windows.'));
set('321', B('dotnet', [...NET, 'MAUI workload', 'Windows'], 'Project must include the Windows target framework.'));
set('322-326', B('dotnet', NET, 'Self-contained single-file publish for win-x64.'));
set('327,329,331', B('dotnet', NET, 'Self-contained publish; web apps open in the browser unless the project hosts its own window.'));
set('328', B('dotnet', NET, 'Blazor Server publishes directly; standalone WebAssembly needs a host project.'));
set('330', B('dotnet', NET, 'Single-node local silo only; clustering needs external infrastructure.'));
set('334,386,387', B('dotnet', NET, 'Desktop game projects publish with dotnet; content pipeline tools must restore.'));
set('434-437', B('dotnet', [...NET, 'WebView2 runtime', 'Windows'], 'Build on Windows.'));

set('332', D('Unity builds need a licensed editor and a project-specific build method.', 'Build a Windows player from the Unity Editor.'));
set('333', B('dotnet', [...NET, 'Stride build tools', 'Windows'], 'Stride assets are compiled during dotnet publish on Windows.'));

// Go / Rust / Dart
set('335,337', B('go', ['Go', 'C compiler (cgo)'], 'Uses cgo: build on Windows with MinGW.'));
set('336', B('wails', ['Go', 'Wails CLI', 'WebView2'], 'Build on Windows.'));
set('338', A('go', ['Go'], 'Pure Go; cross-compiles. Walk needs an embedded manifest (.syso) in the project.'));
set('339', B('go', ['Go', 'C compiler (cgo)', 'WebView2'], 'Uses cgo: build on Windows.'));
set('340-342,344,346,388,389', B('rust-cargo', ['Rust', 'MSVC or MinGW target'], 'cargo build on Windows; runtime asset folders must be embedded or shipped.'));
set('343', B('tauri', ['Rust', 'tauri-cli', 'WebView2'], 'Built with Tauri on Windows.'));
set('345', B('rust-cargo', ['Rust', 'GTK for Windows'], 'GTK runtime DLLs must ship with the EXE.'));
set('350,351', B('flutter', ['Flutter SDK', 'Visual Studio C++', 'NSIS', 'Windows'], 'Project needs the windows/ platform folder.'));

// Other languages
set('352,353', D('Swift on Windows has no SwiftUI and no packaging path implemented here.', 'Port the UI to a Windows-capable toolkit.'));
set('354', D('Shoes is largely unmaintained and needs its own packager.', 'Port to a maintained toolkit.'));
set('355,356', D('Ruby needs an interpreter bundler (e.g. Ocran) that AppMorph does not implement.', 'Package with Ocran on Windows.'));
set('357-361', D('PHP apps need a bundled PHP runtime, web server and often a database; AppMorph does not implement this.', 'Use a PHP desktop shell or convert to a supported stack.'));
set('362', B('lazarus', ['Lazarus', 'Windows'], 'Needs a .lpi project file.'));
set('363,364', D('Delphi requires a licensed Embarcadero compiler and project-specific settings.', 'Build in Delphi / MSBuild with your licence.'));
set('365-368', D('No adapter for this language toolchain; GUI DLL deployment is project specific.', 'Build with the language toolchain and package the output.'));
set('369', D('Phoenix releases need the BEAM runtime and usually a database.', 'Use Burrito or a similar release wrapper.'));

// Game engines
set('372', B('godot', ['Godot 4', 'Export templates'], 'Needs export_presets.cfg with a "Windows Desktop" preset.'));
set('373', B('godot', ['Godot 4 .NET', '.NET SDK', 'Export templates'], 'Needs the .NET editor build as "godot" and a Windows preset.'));
set('374', D('Unity builds need a licensed editor and a project-specific build method.', 'Build a Windows player from the Unity Editor.'));
set('375,376', D('Unreal packaging requires the Unreal Editor / RunUAT and project settings.', 'Package for Win64 from the Unreal Editor.'));
set('377-379,384,385', D('The export is performed inside the vendor editor; there is no headless path AppMorph can drive.', 'Export a Windows build from the editor (an HTML5 export can be packaged with web-static).'));
set('380', D('Defold bundling uses bob.jar, which is not implemented.', 'Bundle for Windows from the Defold editor.'));
set('381', B('love', ['LÖVE Windows runtime (LOVE_WIN_HOME)', 'NSIS'], 'main.lua at the project root.'));
set('382', D('Solar2D Windows builds are made in the Solar2D simulator.', 'Build from the simulator.'));
set('391', D('Heaps has no single standard desktop build command.', 'Provide an HTML5 export (web-static) or a HashLink build.'));
set('392,393,415', B('haxe-lime', ['Haxe', 'Lime', 'C++ toolchain', 'NSIS', 'Windows'], 'Needs project.xml.'));

// Special / cross-platform / automation
set('394', D('An Android Flutter project has no Windows runner.', 'Run "flutter create --platforms=windows ." and replace mobile-only plugins.'));
set('395', D('React Native needs the react-native-windows platform added.', 'Add react-native-windows and replace mobile-only native modules.'));
set('396', D('Expo targets mobile and web.', 'Run "expo export -p web" and package that output; native modules will not work.'));
set('397-401', D('A mobile wrapper project; its native plugins do not work on Windows.', 'Produce a web build without native plugins and package it as a web project.'));
set('402', C('Xamarin/MAUI mobile-only project: the Android/iOS APIs have no Windows equivalent in the same build.', 'Add a Windows target framework and replace platform code.', true));
set('403', C('The entry describes a Unity Android/iOS project; its mobile binaries cannot become a Windows EXE.', 'Switch the build target to Windows in Unity and replace mobile plugins.', true));
set('404', C('The entry describes an Unreal Android/iOS project; its mobile binaries cannot become a Windows EXE.', 'Package for Win64 from Unreal and replace mobile plugins.', true));
set('405', C('A Docker image needs a Linux/Windows container engine at run time; it cannot be packed inside an EXE.', 'Run the services without containers and use a supported stack.', true));
set('407', D('R + Shiny needs a bundled R runtime that AppMorph does not implement.', 'Use a portable R distribution with a launcher.'));
set('408', D('R + Tcl/Tk needs a bundled R runtime.', 'Use a portable R distribution with a launcher.'));
set('409', D('MATLAB apps need the licensed MATLAB Compiler and MATLAB Runtime.', 'Build with MATLAB Compiler.'));
set('410', D('LabVIEW needs the licensed Application Builder.', 'Build with LabVIEW Application Builder.'));
set('411', B('autohotkey', ['AutoHotkey Ahk2Exe', 'Windows'], 'Single script compiled with Ahk2Exe.'));
set('412', B('powershell', ['PowerShell', 'ps2exe module', 'Windows'], 'Script behaviour that depends on $PSScriptRoot may differ.'));
set('413', D('CMD has no compiler; wrapping a batch file would only hide the script.', 'Rewrite in PowerShell or another compilable language.'));
set('414', D('wxLua needs a bundled Lua runtime and native bindings.', 'Ship wxLua with the script using a custom installer.'));

// JS ecosystem
set('425-429', A('web-build', NPMWEB));
set('430,431', A('web-build', NPMWEB, 'Test GPU behaviour on target hardware.'));
set('432,433', A('web-build', NPMWEB));

const LABEL = { supported: 'Supported', conditional: 'Conditionally supported', manual: 'Requires manual adaptation', incompatible: 'Skipped: not convertible' };
const FEASIBILITY = { supported: 'Feasible', conditional: 'Feasible with prerequisites', manual: 'Possible only with changes or outside tools', incompatible: 'Not feasible as described' };

const catalog = source.map((e) => {
  const r = rules.get(e.id);
  if (!r) throw new Error(`Entry ${e.id} has no assessment`);
  const v = verification[e.id];
  return {
    ...e, status: r.status, statusLabel: LABEL[r.status], feasibility: FEASIBILITY[r.status],
    adapter: r.adapter, dependencies: r.deps, note: r.reason,
    skipReason: r.adapter ? null : r.reason, requiredChange: r.requiredChange || null,
    futurePossible: r.adapter ? null : r.futurePossible,
    buildTest: v ? v.result : (r.adapter ? 'not-verified' : 'not-applicable'), buildEvidence: v ? v.evidence : null,
  };
});

const count = (f) => catalog.filter(f).length;
const summary = {
  total: catalog.length,
  supported: count((e) => e.status === 'supported'),
  conditional: count((e) => e.status === 'conditional'),
  manual: count((e) => e.status === 'manual'),
  incompatible: count((e) => e.status === 'incompatible'),
  feasible: count((e) => e.adapter),
  implemented: count((e) => e.adapter),
  passed: count((e) => e.buildTest === 'passed'),
  failed: count((e) => e.buildTest === 'failed'),
  notVerified: count((e) => e.buildTest === 'not-verified'),
};

fs.writeFileSync(path.join(root, 'data/catalog.json'), JSON.stringify({ summary, entries: catalog }));

const cell = (s) => String(s ?? '—').replace(/\|/g, '\\|');
const skipped = catalog.filter((e) => !e.adapter);
const report = `# AppMorph technology support report

Generated by \`scripts/classify.js\` from the Excel catalog and recorded build results. Target of this assessment: **Windows EXE**.

| Measure | Count |
|---|---:|
| Catalog entries reviewed | ${summary.total} |
| Supported (adapter implemented) | ${summary.supported} |
| Conditionally supported (adapter implemented, needs toolchain/config) | ${summary.conditional} |
| Requires manual adaptation (skipped by AppMorph) | ${summary.manual} |
| Skipped as technically incompatible | ${summary.incompatible} |
| Entries with an adapter but not yet verified | ${summary.notVerified} |
| Successful Windows build tests (entries) | ${summary.passed} |
| Failed build tests (entries) | ${summary.failed} |

"Supported" describes the packaging route, **not** a test result. Only entries marked \`passed\` were actually built, using a small sample project of that combination.

## Skipped entries (${skipped.length})

| ID | Combination | Class | Reason | Future support possible | Change that could make it feasible |
|---:|---|---|---|---|---|
${skipped.map((e) => `| ${e.id} | ${cell(e.combination)} | ${e.status} | ${cell(e.skipReason)} | ${e.futurePossible ? 'Yes' : 'No'} | ${cell(e.requiredChange)} |`).join('\n')}

## Entries with an adapter (${summary.implemented})

| ID | Combination | Class | Adapter | Required toolchain | Packaging approach | Testing |
|---:|---|---|---|---|---|---|
${catalog.filter((e) => e.adapter).map((e) => `| ${e.id} | ${cell(e.combination)} | ${e.status} | ${e.adapter} | ${cell(e.dependencies.join(', '))} | ${cell(e.approach)} | ${e.buildTest}${e.buildEvidence ? ` (${cell(e.buildEvidence)})` : ''} |`).join('\n')}
`;
fs.writeFileSync(path.join(root, 'docs/SUPPORT_REPORT.md'), report);
console.log(summary);
