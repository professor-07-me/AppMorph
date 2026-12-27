'use strict';

const UI = ['React', 'Vue', 'Angular', 'Svelte', 'SolidJS', 'Preact', 'Qwik', 'Astro', 'Ember.js', 'Lit', 'Next.js', 'Nuxt', 'SvelteKit', 'HTML', 'PySide6', 'PyQt6', 'PyQt5', 'Tkinter', 'CustomTkinter', 'Kivy', 'Flet', 'wxPython', 'WinForms', 'WPF', 'WinUI 3', 'Avalonia', 'MAUI', 'JavaFX', 'Swing', 'AWT', 'Qt', 'egui', 'Iced', 'Slint', 'Fyne', 'Flutter', 'Pygame'];
const SERVER = ['Express', 'Fastify', 'Koa', 'Hono', 'NestJS', 'AdonisJS', 'Elysia', 'Flask', 'Django', 'FastAPI', 'ASP.NET Core', 'Spring Boot', 'Quarkus', 'Javalin', 'Bottle', 'Tornado'];
const DATA = ['SQLite', 'PostgreSQL', 'MySQL', 'MariaDB', 'MongoDB', 'Redis', 'PouchDB', 'LowDB', 'NeDB'];
const EXTERNAL = new Set(['PostgreSQL', 'MySQL', 'MariaDB', 'MongoDB', 'Redis']);

/** Layered view of what was detected: source → UI/server/data → build → shell. */
function architecture(project) {
  const has = (list) => list.filter((t) => project.technologies.includes(t));
  const layers = [
    { title: 'Source', nodes: [`${project.name} (${project.fileCount} files)`, ...project.entryPoints.map((e) => `entry: ${e}`)] },
    { title: 'Interface', nodes: has(UI) },
    { title: 'Server', nodes: has(SERVER) },
    { title: 'Data', nodes: has(DATA).map((d) => (EXTERNAL.has(d) ? `${d} (external server)` : `${d} (local)`)) },
    { title: 'Build & package', nodes: project.adapter ? [project.adapter.name] : ['No adapter'] },
  ];
  return layers.filter((l) => l.nodes.length);
}

module.exports = { architecture };
