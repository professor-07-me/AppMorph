'use strict';
/** Small sample projects, keyed by the exact catalog combination they represent. */
const fs = require('fs');
const path = require('path');

const page = (body, head = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Sample</title>${head}</head><body>${body}</body></html>`;
const vite = (deps, files) => ({ 'package.json': JSON.stringify({ name: 'sample', version: '1.0.0', private: true, type: 'module', scripts: { build: 'vite build --base=./' }, dependencies: deps, devDependencies: { vite: '^6.0.0' } }), 'index.html': page('<div id="root"></div><script type="module" src="/src/main.js"></script>'), ...files });

const fixtures = {
  1: { 'index.html': page('<h1>Hello</h1>') },
  4: { 'index.html': page('<h1 id="t">x</h1><script src="app.js"></script>', '<link rel="stylesheet" href="style.css">'), 'style.css': 'h1{color:teal}', 'app.js': "document.getElementById('t').textContent='ok'" },
  8: { 'index.html': page('<canvas id="c"></canvas><script src="app.js"></script>', '<link rel="stylesheet" href="style.css">'), 'style.css': 'canvas{width:100%}', 'app.js': "document.getElementById('c').getContext('2d').fillRect(0,0,20,20)" },
  5: { 'index.html': page('<h1 id="t"></h1><script type="module" src="app.js"></script>', '<link rel="stylesheet" href="style.css">'), 'style.css': 'h1{color:teal}', 'app.ts': "const t: string = 'typed'; document.getElementById('t')!.textContent = t; export {};" },
  72: vite({ react: '^18.3.0', 'react-dom': '^18.3.0' }, { 'src/main.js': "import React from 'react';import {createRoot} from 'react-dom/client';createRoot(document.getElementById('root')).render(React.createElement('h1',null,'React'));" }),
  81: vite({ vue: '^3.5.0' }, { 'src/main.js': "import {createApp,h} from 'vue';createApp({render:()=>h('h1','Vue')}).mount('#root');" }),
  144: { 'package.json': JSON.stringify({ name: 'sample', version: '1.0.0', main: 'server.js', dependencies: { express: '^4.21.0' } }), 'server.js': "const express=require('express');express().get('/',(q,r)=>r.send('<h1>ok</h1>')).listen(process.env.PORT||3000,'127.0.0.1');" },
  202: { 'package.json': JSON.stringify({ name: 'sample', version: '1.0.0', main: 'main.js', devDependencies: { electron: '^38.0.0' } }), 'main.js': "const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>new BrowserWindow().loadFile('index.html'));", 'index.html': page('<h1>Electron</h1>', '<link rel="stylesheet" href="s.css">'), 's.css': 'h1{}' },
  312: { 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.16)\nproject(sample CXX)\nadd_executable(sample main.cpp)\nif(WIN32)\ntarget_link_libraries(sample opengl32)\nelse()\ntarget_link_libraries(sample GL)\nendif()\n', 'main.cpp': '#ifdef _WIN32\n#include <windows.h>\n#endif\n#include <GL/gl.h>\n#include <cstdio>\nint main(){auto p=&glClear;std::puts(p?"SAMPLE-OK":"no");return 0;}\n' },
  314: { 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.16)\nproject(sample CXX)\nadd_executable(sample main.cpp)\ntarget_link_libraries(sample d3d11)\n', 'main.cpp': '#include <d3d11.h>\n#include <cstdio>\nint main(){auto p=&D3D11CreateDevice;std::puts(p?"SAMPLE-OK":"no");return 0;}\n' },
};

/** IDs that are exercised by a fixture but need no separate project. */
const covers = { 4: [2, 3], 144: [] };

function write(id, dir) {
  for (const [name, content] of Object.entries(fixtures[id])) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

module.exports = { fixtures, covers, write };
