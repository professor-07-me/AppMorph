'use strict';
const api = window.appmorph;
const $ = (s, el = document) => el.querySelector(s);

/** DOM builder. Text is always inserted as text nodes, never parsed as HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))));
  return el;
}

const ICONS = {
  dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z', convert: 'M4 7h13l-3-3M20 17H7l3 3', analyzer: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  architecture: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4', compat: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5',
  repair: 'M14 6a4 4 0 0 0 5 5l-9 9a2.800 2.800 0 0 1-4-4l9-9zM14 6l3-3', catalog: 'M4 5h16M4 10h16M4 15h16M4 20h10', history: 'M4 12a8 8 0 1 0 3-6M4 4v4h4M12 8v4l3 2',
  outputs: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4', about: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.500v.1',
};
const PAGES = [['dashboard', 'Dashboard'], ['convert', 'Convert ZIP'], ['analyzer', 'Project Analyzer'], ['architecture', 'Architecture Viewer'], ['compat', 'ZIP Compatibility Checker'], ['repair', 'AI Repair Bridge'], ['catalog', 'Technology Catalog'], ['history', 'Build History'], ['outputs', 'Output Manager'], ['settings', 'Settings'], ['about', 'About AppMorph']];
const OS = [['windows', 'Windows'], ['linux', 'Linux'], ['macos', 'macOS'], ['android', 'Android'], ['ios', 'iOS'], ['chromeos', 'ChromeOS']];

const state = { page: 'dashboard', project: null, os: null, compat: null, format: null, consent: false, scripts: false, confirmed: false, building: false, log: '', progress: null, result: null, analyzing: null, catalog: null, filter: { q: '', category: '', status: '' }, limit: 100, buildId: '', assistant: 'generic', notes: '', prompt: null };

function toast(message, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, message);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

async function call(name, arg) {
  const r = await api[name](arg);
  if (!r.ok) { toast(r.error, 'bad'); throw new Error(r.error); }
  return r.data;
}

function confirmBox(title, text) {
  const d = $('#confirm');
  $('h2', d).textContent = title;
  $('p', d).textContent = text;
  d.returnValue = 'no';
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
}

const badge = (text, kind) => h('span', { class: `badge ${kind || ''}` }, text);
const card = (title, ...body) => h('div', { class: 'card' }, title && h('h2', {}, title), body);
const empty = (text, label, page) => h('div', { class: 'card empty' }, h('div', {}, text), label && h('button', { class: 'btn primary', onclick: () => go(page) }, label));
const needProject = () => empty('No project is loaded. Upload a ZIP to start.', 'Upload a ZIP', 'convert');
const fmtDate = (d) => new Date(d).toLocaleString();
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows)));
const STATUS_KIND = { success: 'ok', failed: 'bad', running: 'info', supported: 'ok', conditional: 'info', manual: 'warn', incompatible: 'bad', ok: 'ok', prereq: 'info', no: 'bad' };

/* ---------- ZIP intake ---------- */
function setProgress(p) {
  const bar = $('#progress');
  if (bar && p) { bar.value = p.percent; $('#progress-label').textContent = p.step; }
}
const progressBlock = (p) => [h('div', { id: 'progress-label', class: 'dim' }, p.step), h('div', { class: 'bar' }, h('progress', { id: 'progress', max: 100, value: p.percent }))];

async function analyze(zipPath) {
  if (!zipPath || state.analyzing || state.building) return;
  Object.assign(state, { analyzing: { step: 'Starting', percent: 3 }, project: null, os: null, compat: null, format: null, result: null, log: '', confirmed: false, consent: false, scripts: false, prompt: null, buildId: '' });
  await render();
  try {
    state.project = await call('analyze', { zipPath });
    toast(`Analyzed ${state.project.name}`, 'ok');
  } catch { /* toast already shown */ }
  state.analyzing = null;
  render();
}

function dropZone() {
  if (state.analyzing) return card('Analyzing project', progressBlock(state.analyzing));
  const zone = h('div', { class: 'drop', id: 'drop' },
    h('div', {}, 'Drop a project ZIP here'), h('p', { class: 'dim' }, 'The archive is checked and extracted to a private folder. Your original file is not modified.'),
    h('button', { class: 'btn primary', id: 'choose-zip', onclick: async () => analyze(await call('pickZip')) }, 'Choose ZIP'));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) analyze(api.pathFor(f)); });
  return zone;
}

function projectSummary(p) {
  return card('Detected project',
    h('div', { class: 'row spread' }, h('b', {}, p.name), badge(p.adapter ? p.adapter.name : 'No adapter', p.adapter ? 'ok' : 'bad')),
    h('p', { class: 'dim' }, `${p.fileCount} files · ${fmtSize(p.totalBytes)}`),
    h('div', { class: 'row' }, p.technologies.map((t) => h('span', { class: 'chip' }, t))));
}

const issueList = (p) => (p.issues.length ? h('ul', { class: 'plain' }, p.issues.map((i) => h('li', {}, badge(i.level, i.level === 'warning' ? 'warn' : 'bad'), ' ', i.message))) : h('div', { class: 'dim' }, 'No problems found.'));

/* ---------- compatibility ---------- */
async function chooseOs(os) {
  state.os = os; state.format = null; state.confirmed = false; state.consent = false; state.result = null;
  state.compat = await call('check', { projectId: state.project.id, os });
  render();
}
const osPicker = () => h('div', { class: 'choice' }, OS.map(([id, label]) => h('button', { class: state.os === id ? 'sel' : '', 'data-os': id, disabled: state.building, onclick: () => chooseOs(id) }, label)));

function compatCard() {
  const c = state.compat;
  return card('Compatibility', h('div', { class: 'row' }, badge(c.status, STATUS_KIND[c.verdict])),
    c.reasons.length ? h('ul', { class: 'plain' }, c.reasons.map((r) => h('li', {}, r))) : h('p', { class: 'dim' }, 'At least one output format can be built on this computer.'));
}

/* ---------- build ---------- */
function planCard() {
  const f = state.compat.formats.find((x) => x.id === state.format);
  const p = state.project;
  const needsConsent = p.adapter.runsProjectCode;
  const usesNpm = ['web-build', 'electron', 'node-server', 'bun'].includes(p.adapter.id);
  return card('Build plan',
    h('p', {}, p.adapter.approach),
    f.requirements.length === 0 ? h('p', { class: 'dim' }, 'No extra tools needed for this format.') : table(['Prerequisite', 'Status'], [...f.requirements.map((r) => h('tr', {}, h('td', {}, r.tool), h('td', {}, r.found ? badge('Found', 'ok') : [badge('Missing', 'bad'), ' ', r.hint])))]),
    f.blockedBy && h('p', {}, badge('Blocked', 'bad'), ' ', f.blockedBy),
    needsConsent && h('label', { class: 'row' }, h('input', { type: 'checkbox', id: 'consent', checked: state.consent, onchange: (e) => { state.consent = e.target.checked; render(); } }), 'I trust this project. Building it runs its code and build scripts on this computer.'),
    usesNpm && h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: state.scripts, onchange: (e) => { state.scripts = e.target.checked; } }), 'Also allow dependency install scripts (needed by some native packages).'),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', id: 'build', disabled: !f.ready || state.building || (needsConsent && !state.consent), onclick: startBuild }, `Build ${f.label}`)));
}

async function startBuild() {
  const f = state.compat.formats.find((x) => x.id === state.format);
  if (!(await confirmBox('Start build?', `AppMorph will create one ${f.label} for ${state.project.name}.`))) return;
  Object.assign(state, { building: true, log: '', result: null, progress: { step: 'Starting', percent: 3 } });
  render();
  try {
    state.result = await call('build', { projectId: state.project.id, os: state.os, format: state.format, consent: state.consent || !state.project.adapter.runsProjectCode, allowInstallScripts: state.scripts });
    toast(state.result.status === 'success' ? 'Build succeeded and output validated' : 'Build failed', state.result.status === 'success' ? 'ok' : 'bad');
    state.buildId = state.result.id;
  } catch { /* shown */ }
  state.building = false;
  render();
}

function logCard() {
  const r = state.result;
  return card(state.building ? 'Building' : 'Build report',
    state.building && [progressBlock(state.progress), h('button', { class: 'btn danger', onclick: () => call('cancel') }, 'Cancel build')],
    r && h('div', {}, h('div', { class: 'row' }, badge(r.status === 'success' ? 'Success' : 'Failed', STATUS_KIND[r.status]), r.validation && h('span', { class: 'dim' }, r.validation.message)),
      r.error && h('p', {}, r.error.split('\n')[0]),
      r.status === 'success'
        ? [h('p', { class: 'dim' }, r.output), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => call('saveCopy', { id: r.id }).then((x) => x && toast(`Saved to ${x}`, 'ok')) }, 'Download copy'), h('button', { class: 'btn', onclick: () => call('reveal', { id: r.id }) }, 'Show in folder'))]
        : h('button', { class: 'btn', onclick: () => go('repair') }, 'Open AI Repair Bridge')),
    h('pre', { class: 'log', id: 'log' }, state.log));
}

/* ---------- pages ---------- */
const views = {
  async dashboard() {
    const [s, cat] = [await call('stats'), await loadCatalog()];
    const m = cat.summary;
    const stat = (n, label) => h('div', { class: 'card stat' }, h('b', {}, n), h('span', {}, label));
    return [
      h('div', { class: 'grid' }, stat(s.analyzed, 'Projects analyzed'), stat(s.succeeded, 'Successful builds'), stat(s.failed, 'Failed builds'), stat(m.feasible, 'Combinations with an adapter'), stat(m.manual + m.incompatible, 'Skipped combinations')),
      h('div', { class: 'two' },
        card('Recent projects', s.projects.length ? table(['Project', 'Adapter', 'Analyzed'], s.projects.map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.adapterId || 'none'), h('td', { class: 'dim' }, fmtDate(p.date))))) : h('div', { class: 'empty' }, 'No projects yet.', h('br'), h('button', { class: 'btn primary', onclick: () => go('convert') }, 'Convert your first ZIP'))),
        card('Recent activity', s.builds.length ? table(['Build', 'Status', 'When'], s.builds.map((b) => h('tr', {}, h('td', {}, `${b.project} → ${b.format}`), h('td', {}, badge(b.status, STATUS_KIND[b.status])), h('td', { class: 'dim' }, fmtDate(b.startedAt))))) : h('div', { class: 'empty' }, 'No builds yet.'))),
    ];
  },
  convert() {
    const p = state.project;
    const step = !p ? 0 : !state.os ? 2 : !state.format ? 4 : state.building ? 6 : state.result ? 8 : 5;
    const names = ['Upload', 'Analyze', 'Target OS', 'Compatibility', 'Output format', 'Confirm', 'Build', 'Validate', 'Deliver'];
    return [
      h('div', { class: 'steps' }, names.map((n, i) => h('span', { class: i === step ? 'now' : i < step ? 'done' : '' }, `${i + 1}. ${n}`))),
      dropZone(),
      p && projectSummary(p),
      p && p.issues.length > 0 && card('Findings', issueList(p)),
      p && card('Target operating system', osPicker()),
      p && state.compat && compatCard(),
      p && state.compat && state.compat.formats.length > 0 && card('Output format (one per build)', h('div', { class: 'choice' }, state.compat.formats.map((f) => h('button', { class: state.format === f.id ? 'sel' : '', 'data-format': f.id, disabled: state.building, onclick: () => { state.format = f.id; state.result = null; state.consent = false; render(); } }, f.label, h('small', {}, f.ready ? 'Ready' : f.blockedBy ? 'Needs another OS' : 'Missing tools'))))),
      p && state.format && planCard(),
      (state.building || state.result) && logCard(),
    ];
  },
  analyzer() {
    const p = state.project;
    if (!p) return [dropZone()];
    return [dropZone(), projectSummary(p), card('Findings', issueList(p)),
      h('div', { class: 'two' },
        card('Detection evidence', table(['Technology', 'Evidence'], p.evidence.map((e) => h('tr', {}, h('td', {}, e.technology), h('td', { class: 'dim' }, e.evidence))))),
        card('Manifests and entry points', h('p', {}, 'Entry: ', p.entryPoints.join(', ') || 'none found'), p.manifests.length ? h('ul', { class: 'plain' }, p.manifests.map((m) => h('li', {}, m))) : h('div', { class: 'dim' }, 'No dependency or build manifest.'))),
      card(`Files (${p.files.length})`, h('pre', { class: 'log' }, p.files.slice(0, 500).join('\n')))];
  },
  architecture() {
    const p = state.project;
    if (!p) return [needProject()];
    return [h('div', { class: 'arch' }, p.architecture.map((l, i) => [i > 0 && h('div', { class: 'link' }), h('div', { class: 'layer' }, h('h2', {}, l.title), h('div', { class: 'row' }, l.nodes.map((n) => h('span', { class: 'chip' }, n))))]))];
  },
  compat() {
    const p = state.project;
    if (!p) return [needProject()];
    const c = state.compat;
    return [card(`Check ${p.name} against a target`, osPicker()), c && compatCard(),
      c && c.formats.length > 0 && card('Formats and requirements', table(['Format', 'Requirement', 'State'], c.formats.flatMap((f) => [...(f.blockedBy ? [h('tr', {}, h('td', {}, f.label), h('td', {}, f.blockedBy), h('td', {}, badge('Blocked', 'bad')))] : []), ...f.requirements.map((r) => h('tr', {}, h('td', {}, f.label), h('td', {}, r.tool, r.found ? '' : ` — ${r.hint}`), h('td', {}, badge(r.found ? 'Found' : 'Missing', r.found ? 'ok' : 'bad'))))]))),
      card('Project findings', issueList(p))];
  },
  async repair() {
    const p = state.project;
    if (!p) return [needProject()];
    const builds = (await call('history')).builds.filter((b) => b.projectId === p.id);
    const out = state.prompt;
    return [card('Prepare a repair prompt',
      h('p', { class: 'dim' }, 'AppMorph writes a prompt for you to paste into an assistant. It does not send anything or change your project. Secrets are redacted; review before sharing.'),
      h('div', { class: 'row' },
        h('label', {}, 'Build ', h('select', { onchange: (e) => { state.buildId = e.target.value; state.prompt = null; } }, h('option', { value: '' }, 'Analyzer findings only'), builds.map((b) => h('option', { value: b.id, selected: b.id === state.buildId }, `${b.format} · ${b.status} · ${fmtDate(b.startedAt)}`)))),
        h('label', {}, 'Assistant ', h('select', { onchange: (e) => { state.assistant = e.target.value; state.prompt = null; } }, [['generic', 'Any assistant'], ['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['gemini', 'Gemini']].map(([v, l]) => h('option', { value: v, selected: v === state.assistant }, l))))),
      h('p', {}, h('textarea', { rows: 2, placeholder: 'Optional notes', value: state.notes, oninput: (e) => { state.notes = e.target.value; } })),
      h('button', { class: 'btn primary', id: 'make-prompt', onclick: async () => { state.prompt = await call('repair', { projectId: p.id, buildId: state.buildId, assistant: state.assistant, notes: state.notes }); render(); } }, 'Generate prompt')),
    out && card('Prompt', out.cause && h('p', {}, 'Likely cause: ', out.cause),
      h('pre', { class: 'log', id: 'prompt' }, out.prompt),
      h('p', {}, h('button', { class: 'btn', onclick: async () => { await call('copy', { text: out.prompt }); toast('Prompt copied', 'ok'); } }, 'Copy prompt')))];
  },
  async catalog() {
    const cat = await loadCatalog();
    const m = cat.summary;
    const stat = (n, label) => h('div', { class: 'card stat' }, h('b', {}, n), h('span', {}, label));
    const results = h('div', { id: 'catalog-results' });
    const fill = () => {
      const { q, category, status } = state.filter;
      const needle = q.trim().toLowerCase();
      const hits = cat.entries.filter((e) => (!needle || `${e.id} ${e.combination} ${e.category}`.toLowerCase().includes(needle)) && (!category || e.category === category) && (!status || e.status === status || e.buildTest === status));
      results.replaceChildren(card(`${hits.length} matching`, hits.length ? table(['ID', 'Combination', 'Status', 'Adapter / reason', 'Build test'], hits.slice(0, state.limit).map((e) => h('tr', {}, h('td', {}, e.id), h('td', {}, e.combination, h('div', { class: 'dim' }, `${e.category} · ${e.projectType}`)), h('td', {}, badge(e.statusLabel, STATUS_KIND[e.status])), h('td', {}, e.adapter || e.skipReason, e.note && e.adapter ? h('div', { class: 'dim' }, e.note) : null, e.requiredChange ? h('div', { class: 'dim' }, `To enable: ${e.requiredChange}`) : null), h('td', {}, badge(e.buildTest, e.buildTest === 'passed' ? 'ok' : e.buildTest === 'failed' ? 'bad' : ''))))) : h('div', { class: 'empty' }, 'Nothing matches these filters.'),
        hits.length > state.limit && h('button', { class: 'btn', onclick: () => { state.limit += 200; fill(); } }, 'Show more')));
    };
    fill();
    const select = (key, label, options) => h('select', { id: `filter-${key}`, 'aria-label': label, onchange: (e) => { state.filter[key] = e.target.value; state.limit = 100; fill(); } }, h('option', { value: '' }, label), options.map(([v, l]) => h('option', { value: v, selected: state.filter[key] === v }, l)));
    return [h('div', { class: 'grid' }, stat(m.total, 'Total'), stat(m.feasible, 'Feasible'), stat(m.implemented, 'Implemented'), stat(m.conditional, 'Conditional'), stat(m.manual, 'Manual adaptation'), stat(m.incompatible, 'Skipped: not convertible'), stat(m.failed, 'Failed build tests'), stat(m.notVerified, 'Not yet verified')),
      h('div', { class: 'row' }, h('input', { id: 'filter-q', placeholder: 'Search technology or ID', value: state.filter.q, oninput: (e) => { state.filter.q = e.target.value; state.limit = 100; fill(); } }),
        select('category', 'All categories', [...new Set(cat.entries.map((e) => e.category))].map((c) => [c, c])),
        select('status', 'All statuses', [['supported', 'Supported'], ['conditional', 'Conditional'], ['manual', 'Manual adaptation'], ['incompatible', 'Not convertible'], ['passed', 'Build test passed'], ['not-verified', 'Not yet verified']])),
      results];
  },
  async history() {
    const { builds } = await call('history');
    if (!builds.length) return [empty('No builds yet.', 'Convert a ZIP', 'convert')];
    const logBox = h('pre', { class: 'log', id: 'history-log' }, 'Select “Log” on a build to read it.');
    return [card('Builds', table(['Project', 'Technology', 'Target', 'Date', 'Status', ''], builds.map((b) => h('tr', {}, h('td', {}, b.project), h('td', { class: 'dim' }, b.technologies.slice(0, 5).join(', ')), h('td', {}, `${b.os} / ${b.format}`), h('td', { class: 'dim' }, fmtDate(b.startedAt)),
      h('td', {}, badge(b.status, STATUS_KIND[b.status]), b.error && h('div', { class: 'dim' }, b.error.split('\n')[0]), b.output && h('div', { class: 'dim' }, b.output)),
      h('td', {}, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { logBox.textContent = (await call('readLog', { id: b.id })) || 'Log is empty.'; logBox.scrollIntoView(); } }, 'Log'),
        h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Remove from history?', 'The record is removed. Output files are kept.')) { await call('removeBuild', { id: b.id }); render(); } } }, 'Remove'))))))), logBox];
  },
  async outputs() {
    const list = await call('outputs');
    if (!list.length) return [empty('No artifacts yet. Successful builds appear here.', 'Convert a ZIP', 'convert')];
    return [card('Artifacts', table(['File', 'Format', 'Size', ''], list.map((b) => h('tr', {}, h('td', {}, b.output.split(/[\\/]/).pop(), h('div', { class: 'dim' }, b.output)), h('td', {}, `${b.os} / ${b.format}`), h('td', {}, b.exists ? fmtSize(b.size) : badge('Missing', 'bad')),
      h('td', {}, h('div', { class: 'row' }, h('button', { class: 'btn', disabled: !b.exists, onclick: () => call('saveCopy', { id: b.id }).then((x) => x && toast(`Saved to ${x}`, 'ok')) }, 'Download copy'), h('button', { class: 'btn', disabled: !b.exists, onclick: () => call('reveal', { id: b.id }) }, 'Show in folder'),
        h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Delete artifact?', 'The output folder and its history record are permanently deleted.')) { await call('removeBuild', { id: b.id, deleteOutput: true }); render(); } } }, 'Delete')))))))];
  },
  async settings() {
    const s = await call('getSettings');
    const tools = await call('toolchain');
    return [card('Appearance', h('div', { class: 'row' }, ['dark', 'light'].map((t) => h('button', { class: `btn ${s.theme === t ? 'primary' : ''}`, 'data-theme-btn': t, onclick: () => setTheme(t) }, t === 'dark' ? 'Dark' : 'Light')))),
      card('Builds', h('p', {}, 'Output folder: ', s.outputDir || `${s.dataDir} (default)`), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { if (await call('pickOutputDir')) render(); } }, 'Change folder'), h('button', { class: 'btn', disabled: !s.outputDir, onclick: async () => { await call('setSettings', { outputDir: '' }); render(); } }, 'Use default')),
        h('p', {}, h('label', {}, 'Build step timeout (minutes) ', h('input', { type: 'number', min: 1, max: 240, value: s.timeoutMinutes, onchange: async (e) => { await call('setSettings', { timeoutMinutes: Number(e.target.value) }); toast('Saved', 'ok'); } })))),
      card('Toolchains on this computer', table(['Tool', 'State', 'How to get it'], tools.map((t) => h('tr', {}, h('td', {}, t.tool), h('td', {}, badge(t.found ? 'Found' : 'Missing', t.found ? 'ok' : 'warn')), h('td', { class: 'dim' }, t.found ? '' : t.hint)))),
        h('p', {}, h('button', { class: 'btn', onclick: async (e) => { if (!(await confirmBox('Install web toolchain?', 'Downloads electron-builder, Electron and TypeScript (a few hundred MB) into the AppMorph data folder using npm.'))) return; e.target.disabled = true; toast('Installing… this takes a few minutes'); try { await call('installToolchain'); toast('Toolchain installed', 'ok'); } finally { render(); } } }, 'Install web packaging toolchain')))];
  },
  async about() {
    const s = await call('getSettings');
    return [card('', h('div', { class: 'row' }, h('img', { src: '../../assets/logo.png', alt: 'AppMorph logo', width: 420 })), h('h2', {}, `AppMorph ${s.version}`),
      h('p', {}, 'Analyzes a project ZIP, tells you honestly whether it can be packaged, and builds exactly the one format you choose.'),
      h('p', { class: 'dim' }, 'A build is reported as successful only after the output file passes format validation. That does not prove the app behaves correctly: test it on the target system.'))];
  },
};

async function loadCatalog() { state.catalog ||= await call('catalog'); return state.catalog; }

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const view = $('#view');
  const scroll = view.scrollTop;
  $('#title').textContent = PAGES.find((p) => p[0] === state.page)[1];
  for (const b of $('#nav').children) b.classList.toggle('active', b.dataset.page === state.page);
  $('#header-actions').replaceChildren(state.project ? badge(state.project.name, 'info') : '');
  if (!view.firstChild) view.replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
  let content;
  try { content = await views[state.page](); } catch (e) { content = [empty(`This page could not load: ${e.message}`)]; }
  if (seq !== renderSeq) return;
  view.replaceChildren(h('div', { class: 'wrap' }, content));
  view.scrollTop = scroll;
}

function go(page) {
  state.page = page;
  $('#view').replaceChildren();
  $('#view').scrollTop = 0;
  return render();
}

async function setTheme(theme) {
  await call('setSettings', { theme });
  document.documentElement.dataset.theme = theme;
  render();
}

/* ---------- shell: sidebar and command palette ---------- */
const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
$('#nav').append(...PAGES.map(([id, label]) => h('button', { 'data-page': id, title: label, onclick: () => go(id) }, svg(ICONS[id]), h('span', {}, label))));

const commands = () => [...PAGES.map(([id, label]) => [`Go to ${label}`, () => go(id)]),
  ['Upload a project ZIP', async () => { await go('convert'); analyze(await call('pickZip')); }],
  ['Switch theme', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')]];
let matches = [];
let selected = 0;
function drawPalette() {
  const q = $('#palette-input').value.toLowerCase();
  matches = commands().filter(([l]) => l.toLowerCase().includes(q));
  selected = Math.min(selected, Math.max(matches.length - 1, 0));
  $('#palette-list').replaceChildren(...matches.map(([label, run], i) => h('li', { class: i === selected ? 'sel' : '', onclick: () => { $('#palette').close(); run(); } }, label)));
}
function openPalette() { if ($('#palette').open) return; $('#palette-input').value = ''; selected = 0; drawPalette(); $('#palette').showModal(); }
$('#cmd-open').addEventListener('click', openPalette);
$('#palette-input').addEventListener('input', () => { selected = 0; drawPalette(); });
$('#palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % (matches.length || 1); drawPalette(); }
  if (e.key === 'Enter' && matches[selected]) { e.preventDefault(); $('#palette').close(); matches[selected][1](); }
});
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

api.on('analyze-progress', (p) => { if (state.analyzing) state.analyzing = p; setProgress(p); });
api.on('build-progress', (p) => { state.progress = p; setProgress(p); });
api.on('build-log', (t) => { state.log = (state.log + t).slice(-100000); const el = $('#log'); if (el) { el.textContent = state.log; el.scrollTop = el.scrollHeight; } });

(async () => {
  const s = await call('getSettings');
  document.documentElement.dataset.theme = s.theme;
  $('#side-foot').textContent = `v${s.version} · ${s.platform}`;
  render();
})();
