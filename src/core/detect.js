'use strict';
const fs = require('fs');
const path = require('path');
const { readJson, readText, slug } = require('./util');

const IGNORE = new Set(['node_modules', '.git', 'target', '__pycache__', '.venv', 'venv', 'bin', 'obj', '.gradle', '.dart_tool', '.idea']);
const LANG = { '.html': 'HTML', '.htm': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.sass': 'SCSS', '.less': 'Less', '.styl': 'Stylus', '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript', '.ts': 'TypeScript', '.tsx': 'TypeScript', '.py': 'Python', '.java': 'Java', '.kt': 'Kotlin', '.cs': 'C#', '.cpp': 'C++', '.cc': 'C++', '.cxx': 'C++', '.c': 'C', '.rs': 'Rust', '.go': 'Go', '.dart': 'Dart', '.swift': 'Swift', '.rb': 'Ruby', '.php': 'PHP', '.gd': 'GDScript', '.lua': 'Lua', '.pas': 'Pascal', '.hs': 'Haskell', '.ml': 'OCaml', '.ex': 'Elixir', '.scala': 'Scala', '.hx': 'Haxe', '.r': 'R', '.ahk': 'AutoHotkey', '.ps1': 'PowerShell', '.bat': 'Batch', '.cmd': 'Batch', '.wasm': 'WebAssembly', '.svg': 'SVG', '.json': 'JSON', '.vue': 'Vue', '.svelte': 'Svelte', '.ipynb': 'Jupyter', '.erl': 'Erlang', '.m': 'MATLAB' };

// package.json dependency -> catalog technology name
const NPM = { react: 'React', vue: 'Vue', '@angular/core': 'Angular', svelte: 'Svelte', 'solid-js': 'SolidJS', preact: 'Preact', '@builder.io/qwik': 'Qwik', astro: 'Astro', 'ember-source': 'Ember.js', lit: 'Lit', marko: 'Marko', mithril: 'Mithril', backbone: 'Backbone.js', 'htmx.org': 'HTMX', vite: 'Vite', webpack: 'Webpack', parcel: 'Parcel', rollup: 'Rollup', esbuild: 'esbuild', tailwindcss: 'Tailwind CSS', bootstrap: 'Bootstrap', sass: 'Sass/SCSS', less: 'Less', stylus: 'Stylus', postcss: 'PostCSS', bulma: 'Bulma', 'foundation-sites': 'Foundation', 'materialize-css': 'Materialize', '@picocss/pico': 'Pico.css', uikit: 'UIkit', 'semantic-ui': 'Semantic UI', 'purecss': 'Pure.css', milligram: 'Milligram', 'spectre.css': 'Spectre.css', '@primer/css': 'Primer CSS', 'material-design-lite': 'Material Design Lite', '@chakra-ui/react': 'Chakra UI', '@mui/material': 'Material UI', antd: 'Ant Design', '@mantine/core': 'Mantine', daisyui: 'DaisyUI', flowbite: 'Flowbite', jquery: 'jQuery', alpinejs: 'Alpine.js', '@hotwired/stimulus': 'Stimulus', '@stencil/core': 'Stencil', knockout: 'Knockout.js', requirejs: 'RequireJS', dojo: 'Dojo Toolkit', next: 'Next.js', '@remix-run/react': 'Remix', gatsby: 'Gatsby', '@redwoodjs/core': 'RedwoodJS', nuxt: 'Nuxt', quasar: 'Quasar', vuepress: 'VuePress', gridsome: 'Gridsome', '@sveltejs/kit': 'SvelteKit', '@analogjs/platform': 'Analog', express: 'Express', fastify: 'Fastify', koa: 'Koa', hono: 'Hono', '@nestjs/core': 'NestJS', '@adonisjs/core': 'AdonisJS', elysia: 'Elysia', sqlite3: 'SQLite', 'better-sqlite3': 'SQLite', pg: 'PostgreSQL', mysql: 'MySQL', mysql2: 'MySQL', mariadb: 'MariaDB', mongodb: 'MongoDB', mongoose: 'MongoDB', redis: 'Redis', ioredis: 'Redis', pouchdb: 'PouchDB', lowdb: 'LowDB', nedb: 'NeDB', '@seald-io/nedb': 'NeDB', electron: 'Electron', '@tauri-apps/cli': 'Tauri', '@tauri-apps/api': 'Tauri', nw: 'NW.js', '@neutralinojs/lib': 'Neutralinojs', redux: 'Redux', '@reduxjs/toolkit': 'Redux', zustand: 'Zustand', pinia: 'Pinia', rxjs: 'RxJS', three: 'Three.js', '@react-three/fiber': 'React Three Fiber', '@babylonjs/core': 'Babylon.js', babylonjs: 'Babylon.js', phaser: 'Phaser', 'pixi.js': 'PixiJS', 'react-native': 'React Native', expo: 'Expo', '@ionic/core': 'Ionic', '@ionic/react': 'Ionic', '@ionic/angular': 'Ionic', '@ionic/vue': 'Ionic', '@capacitor/core': 'Capacitor', cordova: 'Cordova' };
const NATIVE_NPM = ['sqlite3', 'better-sqlite3', 'node-pty', 'serialport', 'sharp', 'canvas', 'bcrypt', 'robotjs'];

const PY = { flask: 'Flask', django: 'Django', fastapi: 'FastAPI', streamlit: 'Streamlit', dash: 'Dash', panel: 'Panel', nicegui: 'NiceGUI', reflex: 'Reflex', gradio: 'Gradio', shiny: 'Shiny for Python', bottle: 'Bottle', cherrypy: 'CherryPy', tornado: 'Tornado', sanic: 'Sanic', quart: 'Quart', tkinter: 'Tkinter', pyside6: 'PySide6', pyqt6: 'PyQt6', pyqt5: 'PyQt5', kivy: 'Kivy', flet: 'Flet', customtkinter: 'CustomTkinter', wx: 'wxPython', pysimplegui: 'PySimpleGUI', dearpygui: 'Dear PyGui', toga: 'BeeWare', gi: 'PyGObject', webview: 'PyWebView', pygame: 'Pygame', arcade: 'Arcade', panda3d: 'Panda3D', direct: 'Panda3D', ursina: 'Ursina', pyglet: 'Pyglet', pandas: 'Pandas', numpy: 'NumPy', matplotlib: 'Matplotlib', cv2: 'OpenCV', torch: 'PyTorch', tensorflow: 'TensorFlow', sklearn: 'Scikit-learn' };

function walk(root, limit = 30000) {
  const out = [];
  const visit = (rel) => {
    if (out.length >= limit) return;
    let items;
    try { items = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const item of items) {
      const child = rel ? `${rel}/${item.name}` : item.name;
      if (item.isDirectory()) { if (!IGNORE.has(item.name)) visit(child); } else if (item.isFile()) out.push(child);
    }
  };
  visit('');
  return out;
}

const MANIFEST = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml|Pipfile|pom\.xml|build\.gradle(\.kts)?|Cargo\.toml|go\.mod|CMakeLists\.txt|[^/]+\.csproj|[^/]+\.sln|pubspec\.yaml|project\.godot|neutralino\.config\.json|tauri\.conf\.json|deno\.jsonc?|bun\.lockb?|composer\.json|Gemfile|Dockerfile|[^/]+\.lpi|project\.xml|conf\.lua|main\.lua|angular\.json|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|tsconfig\.json)$/;

/** Unwraps a single top-level folder, as produced by most "Download ZIP" tools. */
function findProjectRoot(dir) {
  let current = dir;
  for (let i = 0; i < 4; i++) {
    const items = fs.readdirSync(current, { withFileTypes: true }).filter((e) => e.name !== '__MACOSX' && e.name !== '.DS_Store');
    if (items.length === 1 && items[0].isDirectory()) current = path.join(current, items[0].name);
    else break;
  }
  return current;
}

function detectProject(dir, nameHint) {
  const root = findProjectRoot(dir);
  const files = walk(root);
  const has = (f) => files.includes(f);
  const find = (re) => files.filter((f) => re.test(f));
  const read = (f) => readText(path.join(root, f));
  const tech = new Set();
  const issues = [];
  const entryPoints = [];
  const evidence = [];
  const add = (name, why) => { if (!tech.has(name)) { tech.add(name); evidence.push({ technology: name, evidence: why }); } };

  const counts = {};
  for (const f of files) {
    const lang = LANG[path.extname(f).toLowerCase()];
    if (lang) counts[lang] = (counts[lang] || 0) + 1;
  }
  for (const [lang, n] of Object.entries(counts)) add(lang, `${n} source file(s)`);

  const pkg = has('package.json') ? readJson(path.join(root, 'package.json'), null) : null;
  if (has('package.json') && !pkg) issues.push({ level: 'blocker', message: 'package.json is not valid JSON' });
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  for (const dep of Object.keys(deps)) if (Object.hasOwn(NPM, dep)) add(NPM[dep], `package.json dependency "${dep}"`);

  let htmlEntry = ['index.html', 'public/index.html', 'src/index.html', 'www/index.html', 'dist/index.html'].find(has) || null;
  if (!htmlEntry) {
    const top = files.filter((f) => !f.includes('/') && f.endsWith('.html'));
    if (top.length === 1) htmlEntry = top[0];
  }

  // Python
  const pyFiles = find(/\.py$/).slice(0, 300);
  if (pyFiles.length) {
    const manifestText = ['requirements.txt', 'pyproject.toml', 'Pipfile'].filter(has).map(read).join('\n').toLowerCase();
    const imports = new Map();
    for (const f of pyFiles) {
      for (const m of read(f).matchAll(/^\s*(?:from|import)\s+([A-Za-z_]\w*)/gm)) imports.set(m[1].toLowerCase(), f);
    }
    for (const [key, name] of Object.entries(PY)) {
      if (imports.has(key)) add(name, `imported in ${imports.get(key)}`);
      else if (new RegExp(`^\\s*["']?${key}\\b`, 'm').test(manifestText)) add(name, 'Python dependency manifest');
    }
  }

  // Manifests of compiled ecosystems
  const gradle = ['build.gradle', 'build.gradle.kts'].find(has);
  if (has('pom.xml')) add('Maven', 'pom.xml');
  if (gradle) add('Gradle', gradle);
  const jvmText = [has('pom.xml') ? read('pom.xml') : '', gradle ? read(gradle) : '', ...find(/\.(java|kt)$/).slice(0, 200).map(read)].join('\n');
  for (const [re, name] of [[/javafx/, 'JavaFX'], [/javax\.swing/, 'Swing'], [/java\.awt/, 'AWT'], [/org\.eclipse\.swt/, 'SWT'], [/org\.jetbrains\.compose|androidx\.compose/, 'Compose'], [/springframework\.boot|spring-boot/, 'Spring Boot'], [/quarkus/, 'Quarkus'], [/micronaut/, 'Micronaut'], [/jakarta\.(ws|servlet|ejb)/, 'Jakarta EE'], [/io\.vertx/, 'Vert.x'], [/vaadin/, 'Vaadin'], [/javalin/, 'Javalin'], [/sparkjava/, 'Spark Java'], [/tornadofx/, 'TornadoFX'], [/badlogic|libgdx/i, 'LibGDX']]) {
    if (re.test(jvmText)) add(name, 'JVM build file or imports');
  }
  if (has('Cargo.toml')) {
    const cargo = read('Cargo.toml');
    add('Cargo', 'Cargo.toml');
    for (const [dep, name] of [['eframe', 'egui'], ['egui', 'egui'], ['slint', 'Slint'], ['iced', 'Iced'], ['tauri', 'Tauri'], ['dioxus', 'Dioxus'], ['gtk', 'gtk-rs'], ['gtk4', 'gtk-rs'], ['bevy', 'Bevy'], ['macroquad', 'Macroquad']]) {
      if (new RegExp(`^\\s*${dep}\\s*[=.]`, 'm').test(cargo)) add(name, `Cargo.toml dependency "${dep}"`);
    }
  }
  if (has('go.mod')) {
    const mod = read('go.mod');
    for (const [dep, name] of [['fyne.io/fyne', 'Fyne'], ['wailsapp/wails', 'Wails'], ['gioui.org', 'Gio'], ['lxn/walk', 'Walk'], ['webview/webview', 'WebView']]) if (mod.includes(dep)) add(name, `go.mod requires ${dep}`);
  }
  const cmake = has('CMakeLists.txt') ? read('CMakeLists.txt') : '';
  if (cmake) add('CMake', 'CMakeLists.txt');
  const cText = [cmake, ...find(/\.(c|cc|cpp|cxx|h|hpp)$/).slice(0, 200).map(read)].join('\n');
  for (const [re, name] of [[/\bQt[56]?::|#include\s*<Q\w+>|find_package\s*\(\s*Qt/, 'Qt'], [/wx\/wx\.h|wxWidgets/, 'wxWidgets'], [/gtk\/gtk\.h/, 'GTK'], [/imgui\.h/, 'Dear ImGui'], [/FL\/Fl\.H/, 'FLTK'], [/JuceHeader|juce_add/, 'JUCE'], [/nana\/gui/, 'nana'], [/SDL3\//, 'SDL3'], [/SDL2?\/SDL\.h|SDL2::/, 'SDL2'], [/SFML\//, 'SFML'], [/raylib\.h/, 'Raylib'], [/allegro5\//, 'Allegro'], [/GL\/gl\.h|GLFW\/|OpenGL::GL/, 'OpenGL'], [/vulkan\/vulkan/, 'Vulkan'], [/d3d(9|11|12)\.h/, 'DirectX'], [/cef_app\.h/, 'CEF'], [/Ultralight\/Ultralight\.h/, 'Ultralight']]) {
    if (re.test(cText)) add(name, 'C/C++ include or CMake reference');
  }
  const csprojs = find(/\.csproj$/);
  if (csprojs.length) {
    const cs = csprojs.map(read).join('\n');
    add('.NET', csprojs[0]);
    for (const [re, name] of [[/<UseWindowsForms>\s*true/i, 'WinForms'], [/<UseWPF>\s*true/i, 'WPF'], [/Microsoft\.WindowsAppSDK/, 'WinUI 3'], [/<UseMaui>\s*true/i, 'MAUI'], [/Avalonia/, 'Avalonia'], [/Uno\./, 'Uno Platform'], [/Eto\.Forms/, 'Eto.Forms'], [/GtkSharp/, 'GtkSharp'], [/MonoGame/, 'MonoGame'], [/Microsoft\.NET\.Sdk\.Web/, 'ASP.NET Core'], [/AspNetCore\.Components|BlazorWebAssembly/i, 'Blazor'], [/Orleans/, 'Orleans'], [/ServiceStack/, 'ServiceStack'], [/Stride\./, 'Stride'], [/Microsoft\.Web\.WebView2/, 'WebView2'], [/Photino/, 'Photino']]) {
      if (re.test(cs)) add(name, 'project file reference');
    }
  }
  if (has('pubspec.yaml')) { const p = read('pubspec.yaml'); if (/sdk:\s*flutter/.test(p)) add('Flutter', 'pubspec.yaml'); if (/^\s+flame:/m.test(p)) add('Flame', 'pubspec.yaml'); }
  if (has('project.godot')) add('Godot', 'project.godot');
  if (has('neutralino.config.json')) add('Neutralinojs', 'neutralino.config.json');
  if (has('src-tauri/tauri.conf.json')) add('Tauri', 'src-tauri/tauri.conf.json');
  if (has('deno.json') || has('deno.jsonc')) add('Deno', 'deno.json');
  if (has('bun.lockb') || has('bun.lock') || deps['@types/bun'] || deps['bun-types']) add('Bun', 'Bun lockfile or types');
  if (has('project.xml') && /openfl|lime|haxelib/i.test(read('project.xml'))) add(/flixel/i.test(read('project.xml')) ? 'HaxeFlixel' : 'OpenFL', 'project.xml');
  if (find(/\.lpi$/).length) add('Lazarus', 'Lazarus project file');
  if (has('main.lua') && /\blove\./.test(read('main.lua') + (has('conf.lua') ? read('conf.lua') : ''))) add('LÖVE', 'main.lua uses love.*');
  if (find(/(^|\/)ProjectSettings\/ProjectVersion\.txt$/).length) add('Unity', 'ProjectSettings');
  if (find(/\.uproject$/).length) add('Unreal Engine', '.uproject');
  if (has('Dockerfile')) add('Docker', 'Dockerfile');
  if (has('composer.json')) add('PHP', 'composer.json');
  if (htmlEntry) {
    const html = read(htmlEntry);
    if (/<canvas/i.test(html)) add('Canvas', `${htmlEntry} uses <canvas>`);
    for (const [re, name] of [[/bootstrap(\.min)?\.(css|js)/i, 'Bootstrap'], [/tailwind/i, 'Tailwind CSS'], [/jquery/i, 'jQuery'], [/alpinejs/i, 'Alpine.js'], [/htmx/i, 'HTMX']]) if (re.test(html)) add(name, `referenced by ${htmlEntry}`);
    const remote = [...html.matchAll(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+\.(js|css)/gi)].length;
    if (remote) issues.push({ level: 'warning', message: `${remote} script/style file(s) are loaded from the internet; the packaged app needs a connection for them.` });
    for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)\s*=\s*["']([^"'#?]+)/gi)) {
      const ref = m[1];
      if (/^([a-z]+:|\/\/|\{)/i.test(ref) || pkg?.scripts?.build) continue;
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(htmlEntry), ref.replace(/^\//, '')));
      if (!has(rel)) issues.push({ level: 'warning', message: `Missing file referenced by ${htmlEntry}: ${ref}` });
    }
  }

  const secrets = find(/(^|\/)(\.env(\.(?!example|sample|template)[\w.]+)?|[^/]+\.(pem|pfx|p12|keystore))$/);
  if (secrets.length) issues.push({ level: 'warning', message: `Possible secret files (${secrets.slice(0, 5).join(', ')}) are excluded from packaged output.` });

  const adapterId = selectAdapter({ tech, pkg, deps, has, find, htmlEntry, counts, read, entryPoints, issues });
  const nativeModules = NATIVE_NPM.filter((d) => deps[d]);
  if (nativeModules.length) issues.push({ level: 'warning', message: `Native Node modules need compiling for the target OS: ${nativeModules.join(', ')}` });
  if (!adapterId) issues.push({ level: 'blocker', message: explainNoAdapter(tech, files, find) });

  const name = slug(pkg?.name?.replace(/^@[^/]+\//, '') || nameHint || path.basename(root));
  const manifests = files.filter((f) => MANIFEST.test(f)).slice(0, 60);
  return {
    name, root, files, fileCount: files.length,
    languages: Object.keys(counts), technologies: [...tech], evidence, manifests,
    htmlEntry, entryPoints, issues, adapterId, nativeModules, secretFiles: secrets,
    package: pkg ? { name: pkg.name, version: pkg.version, scripts: pkg.scripts || {}, main: pkg.main } : null,
  };
}

function selectAdapter(c) {
  const { tech, pkg, deps, has, find, htmlEntry, counts, read, entryPoints, issues } = c;
  const entry = (e) => { if (e) entryPoints.push(e); return e; };
  if (tech.has('Docker') && !pkg && !htmlEntry && !has('go.mod') && !has('Cargo.toml')) return null;
  if (tech.has('Unity') || tech.has('Unreal Engine')) return null;
  if (tech.has('React Native') || tech.has('Expo')) return null;
  if (tech.has('Godot')) return entry('project.godot') && 'godot';
  if (tech.has('Flutter')) {
    if (has('windows/CMakeLists.txt') || has('linux/CMakeLists.txt')) return entry('lib/main.dart') && 'flutter';
    issues.push({ level: 'manual', message: 'Flutter project has no desktop target. Run "flutter create --platforms=windows ." and review plugin support.' });
    return null;
  }
  if (tech.has('Tauri')) {
    if (has('src-tauri/tauri.conf.json') || has('tauri.conf.json')) return entry('src-tauri/tauri.conf.json') && 'tauri';
    issues.push({ level: 'blocker', message: 'Tauri is referenced but tauri.conf.json is missing.' });
    return null;
  }
  if (tech.has('Neutralinojs') && has('neutralino.config.json')) return entry('neutralino.config.json') && 'neutralino';
  if (pkg) {
    if (deps.electron) {
      if (!pkg.main || !has(path.posix.normalize(pkg.main))) {
        if (!pkg.scripts?.build) { issues.push({ level: 'blocker', message: 'Electron project has no valid "main" entry in package.json.' }); return null; }
      }
      entry(pkg.main);
      return 'electron';
    }
    if (deps.nw) return entry(pkg.main || htmlEntry) && 'nwjs';
    if (tech.has('Bun')) return entry(findEntry(pkg, has)) ? 'bun' : null;
    const isServer = ['Express', 'Fastify', 'Koa', 'Hono', 'NestJS', 'AdonisJS', 'Elysia'].some((t) => tech.has(t));
    const meta = ['Next.js', 'Nuxt', 'SvelteKit', 'Remix', 'Gatsby', 'Astro', 'RedwoodJS', 'Analog'].some((t) => tech.has(t));
    if (isServer) return entry(findEntry(pkg, has)) ? 'node-server' : null;
    if (pkg.scripts?.build) return entry('package.json#scripts.build') && 'web-build';
    if (meta) { issues.push({ level: 'blocker', message: 'Meta-framework project has no "build" script.' }); return null; }
    const e = findEntry(pkg, has);
    if (e && /createServer\s*\(|\.listen\s*\(/.test(read(e))) return entry(e) && 'node-server';
    if (htmlEntry) return entry(htmlEntry) && (counts.TypeScript ? 'web-typescript' : 'web-static');
    if (e) issues.push({ level: 'manual', message: 'Node.js command-line project: there is no user interface or HTTP server to wrap.' });
    return null;
  }
  if (tech.has('Deno')) { const e = ['main.ts', 'main.js', 'server.ts', 'src/main.ts', 'mod.ts'].find(has); return e ? entry(e) && 'deno' : null; }
  if (has('Cargo.toml')) {
    if (has('src/main.rs') || /\[\[bin\]\]/.test(read('Cargo.toml'))) return entry('src/main.rs') && 'rust-cargo';
    issues.push({ level: 'blocker', message: 'Rust project is a library: no src/main.rs or [[bin]] target.' });
    return null;
  }
  if (has('go.mod') || (counts.Go && !htmlEntry)) {
    const main = find(/\.go$/).find((f) => /^\s*package\s+main\b/m.test(read(f)));
    if (main) return entry(main) && (tech.has('Wails') ? 'wails' : 'go');
    issues.push({ level: 'blocker', message: 'Go project has no "package main" entry point.' });
    return null;
  }
  if (has('CMakeLists.txt')) return entry('CMakeLists.txt') && 'cmake';
  if (find(/\.csproj$/).length) return entry(find(/\.csproj$/)[0]) && 'dotnet';
  if (has('pom.xml')) return entry('pom.xml') && 'java-maven';
  if (has('build.gradle') || has('build.gradle.kts')) return entry(has('build.gradle') ? 'build.gradle' : 'build.gradle.kts') && 'java-gradle';
  if (find(/\.lpi$/).length) return entry(find(/\.lpi$/)[0]) && 'lazarus';
  if (tech.has('OpenFL') || tech.has('HaxeFlixel')) return entry('project.xml') && 'haxe-lime';
  if (tech.has('LÖVE')) return entry('main.lua') && 'love';
  if (counts.Python) {
    const blocked = ['Django', 'Streamlit', 'Gradio', 'Reflex', 'Shiny for Python', 'Panda3D'].find((t) => tech.has(t));
    if (blocked) { issues.push({ level: 'manual', message: `${blocked} needs a custom launcher or its own packaging tool; AppMorph will not rewrite your project.` }); return null; }
    const mains = find(/\.py$/).filter((f) => /__name__\s*==\s*["']__main__["']/.test(read(f)));
    const e = ['main.py', 'app.py', 'run.py', '__main__.py', 'src/main.py'].find(has) || (mains.length === 1 ? mains[0] : null) || (find(/\.py$/).length === 1 ? find(/\.py$/)[0] : null);
    if (e) return entry(e) && 'python';
    issues.push({ level: 'blocker', message: 'No Python entry point found (expected main.py, app.py or a single __main__ script).' });
    return null;
  }
  if (counts.Java) return entry(find(/\.java$/).find((f) => /static\s+void\s+main\s*\(/.test(read(f)))) ? 'java-plain' : null;
  if (counts.C || counts['C++']) {
    const main = find(/\.(c|cc|cpp|cxx)$/).find((f) => /\b(int|void)\s+(main|WinMain|wWinMain)\s*\(/.test(read(f)));
    return main ? entry(main) && 'c-sources' : null;
  }
  if (counts.AutoHotkey) return entry(find(/\.ahk$/)[0]) && 'autohotkey';
  if (counts.PowerShell && !htmlEntry) return entry(find(/\.ps1$/)[0]) && 'powershell';
  if (htmlEntry) return entry(htmlEntry) && (counts.TypeScript ? 'web-typescript' : 'web-static');
  return null;
}

function findEntry(pkg, has) {
  const fromStart = /(?:node|bun(?:\s+run)?)\s+([\w./-]+\.[cm]?[jt]s)/.exec(pkg.scripts?.start || '')?.[1];
  return [fromStart, pkg.main, 'server.js', 'app.js', 'index.js', 'src/server.js', 'src/index.js', 'src/main.ts', 'src/index.ts', 'server.ts', 'index.ts']
    .filter(Boolean).map((e) => path.posix.normalize(e)).find(has) || (pkg.scripts?.build && fromStart ? fromStart : null);
}

function explainNoAdapter(tech, files, find) {
  if (tech.has('React Native') || tech.has('Expo')) return 'React Native / Expo targets mobile. A Windows target (react-native-windows or a web export) must be added by you.';
  if (tech.has('Unity')) return 'Unity projects must be built by the licensed Unity Editor with your own build settings.';
  if (tech.has('Unreal Engine')) return 'Unreal projects must be packaged by the Unreal Editor / RunUAT on your machine.';
  if (tech.has('Docker')) return 'A Docker-based app needs a container engine and cannot be turned into a standalone EXE.';
  if (find(/\.(apk|ipa)$/).length) return 'APK/IPA files are mobile binaries and cannot be converted into a Windows EXE.';
  if (find(/\.(exe|dll|so|dylib)$/).length) return 'Only binaries were found. AppMorph packages source projects, not compiled files.';
  if (tech.has('PHP') || tech.has('Ruby')) return 'PHP and Ruby need a bundled interpreter and server setup that AppMorph does not implement.';
  return 'No supported entry point or build manifest was found.';
}

module.exports = { detectProject, findProjectRoot, walk };
