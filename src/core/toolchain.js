'use strict';
const fs = require('fs');
const path = require('path');
const { which, run } = require('./exec');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const WEB_PACKAGES = ['electron-builder@26', 'electron@38', 'typescript@5'];

const HINTS = {
  node: 'Install Node.js 22 LTS (nodejs.org).', npm: 'Ships with Node.js.',
  'web-toolchain': 'Settings → Install web packaging toolchain (downloads electron-builder, Electron and TypeScript).',
  tsc: 'Settings → Install web packaging toolchain (includes TypeScript).',
  wine: 'Install Wine to create Windows installers from Linux.', makensis: 'Install NSIS.',
  python: 'Install Python 3.10+ on the target operating system.', pyinstaller: 'pip install pyinstaller',
  go: 'Install Go (go.dev).', cargo: 'Install Rust (rustup.rs).', cmake: 'Install CMake.',
  'c-compiler': 'Install MinGW-w64 or Visual Studio Build Tools (gcc/clang on Linux).',
  dotnet: 'Install the .NET 8 SDK.', jdk: 'Install JDK 17+ (includes jpackage).', mvn: 'Install Apache Maven.', gradle: 'Install Gradle or include the Gradle wrapper.',
  flutter: 'Install the Flutter SDK with desktop support.', godot: 'Install Godot 4 and its export templates.',
  bun: 'Install Bun (bun.sh).', deno: 'Install Deno (deno.com).', neu: 'npm install -g @neutralinojs/neu', wails: 'Install the Wails CLI.',
  'cargo-tauri': 'cargo install tauri-cli', nwjs: 'Set NWJS_HOME to an unpacked Windows NW.js runtime.',
  love: 'Set LOVE_WIN_HOME to an unpacked Windows LÖVE runtime.', lazbuild: 'Install Lazarus.', haxelib: 'Install Haxe and Lime.',
  ahk2exe: 'Install AutoHotkey with Ahk2Exe.', ps2exe: 'Install PowerShell module ps2exe.', rpmbuild: 'Install rpm-build.', dpkg: 'Install dpkg.', fakeroot: 'Install fakeroot.',
};

class Toolchain {
  constructor({ dataDir, platform = process.platform, lookup = which } = {}) {
    this.dataDir = dataDir || path.join(require('os').homedir(), '.appmorph');
    this.platform = platform;
    this.lookup = lookup;
  }

  /** Folder holding node_modules with electron-builder and electron. */
  webToolchainDir() {
    for (const dir of [process.env.APPMORPH_TOOLCHAIN, path.join(this.dataDir, 'toolchain'), APP_ROOT]) {
      if (dir && fs.existsSync(path.join(dir, 'node_modules', 'electron-builder', 'cli.js')) && fs.existsSync(path.join(dir, 'node_modules', 'electron', 'package.json'))) return dir;
    }
    return null;
  }

  find(tool) {
    const first = (...names) => names.map((n) => this.lookup(n)).find(Boolean) || null;
    switch (tool) {
      case 'web-toolchain': return this.webToolchainDir();
      case 'python': return this.platform === 'win32' ? first('python', 'py') : first('python3', 'python');
      case 'c-compiler': return first('gcc', 'clang', 'cl');
      case 'jdk': return this.lookup('javac') && this.lookup('jpackage') ? this.lookup('jpackage') : null;
      case 'nwjs': return envDir('NWJS_HOME', 'nw.exe');
      case 'love': return envDir('LOVE_WIN_HOME', 'love.exe');
      case 'ahk2exe': return first('Ahk2Exe');
      case 'ps2exe': return this.platform === 'win32' ? first('pwsh', 'powershell') : null;
      case 'mingw': return first('x86_64-w64-mingw32-gcc');
      case 'pyinstaller': return first('pyinstaller');
      case 'tsc': {
        const local = path.join(this.dataDir, 'toolchain', 'node_modules', '.bin', this.platform === 'win32' ? 'tsc.cmd' : 'tsc');
        return fs.existsSync(local) ? local : this.lookup('tsc');
      }
      default: return this.lookup(tool);
    }
  }

  check(tools) {
    return tools.map((tool) => ({ tool, found: Boolean(this.find(tool)), hint: HINTS[tool] || `Install ${tool}.` }));
  }

  async installWebToolchain(onLog) {
    const npm = this.lookup('npm');
    if (!npm) throw new Error('npm was not found. Install Node.js first.');
    const dir = path.join(this.dataDir, 'toolchain');
    fs.mkdirSync(dir, { recursive: true });
    const manifest = path.join(dir, 'package.json');
    if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, '{"name":"appmorph-toolchain","private":true}\n');
    await run(npm, ['install', '--no-fund', '--no-audit', ...WEB_PACKAGES], { cwd: dir, onLog });
    return dir;
  }
}

function envDir(variable, mustContain) {
  const dir = process.env[variable];
  return dir && fs.existsSync(path.join(dir, mustContain)) ? dir : null;
}

module.exports = { Toolchain, HINTS };
