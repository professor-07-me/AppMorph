'use strict';
const fs = require('fs');
const { redact, readText } = require('./util');

const CAUSES = [
  [/ERESOLVE|peer dep/i, 'npm dependency version conflict'],
  [/E403|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i, 'A dependency registry or download could not be reached'],
  [/Cannot find module|Module not found|ModuleNotFoundError|no required module|could not find crate/i, 'A dependency or source file is missing'],
  [/SyntaxError|error TS\d+|error C\d{4}|error: expected|cannot find symbol|error\[E\d+\]/i, 'The source code does not compile'],
  [/command not found|Required tool not found|ENOENT.*spawn|Could not start/i, 'A build tool is not installed'],
  [/timed out/i, 'The build exceeded its time limit'],
  [/heap out of memory|No space left/i, 'The machine ran out of memory or disk space'],
  [/no static index\.html/i, 'The framework is configured for server rendering, not static export'],
  [/permission denied|EACCES|EPERM/i, 'File permission problem'],
];

const ASSISTANTS = { generic: 'You are a senior software engineer.', chatgpt: 'You are ChatGPT acting as a senior software engineer.', claude: 'You are Claude acting as a senior software engineer.', gemini: 'You are Gemini acting as a senior software engineer.' };

function likelyCause(log) {
  return CAUSES.find(([re]) => re.test(log))?.[1] || 'Not recognised automatically; inspect the log below';
}

/** Builds a copy-ready prompt. Nothing is sent anywhere. */
function repairPrompt({ project, build, assistant = 'generic', notes = '' }) {
  const log = build?.logFile && fs.existsSync(build.logFile) ? readText(build.logFile, 4 * 1024 * 1024).slice(-8000) : '';
  const tree = project.files.filter((f) => !project.secretFiles.includes(f)).slice(0, 80);
  const issues = project.issues.map((i) => `- [${i.level}] ${i.message}`).join('\n') || '- none';
  const cause = likelyCause(`${build?.error || ''}\n${log}`);
  const text = `${ASSISTANTS[assistant] || ASSISTANTS.generic}
Please propose a minimal, safe, targeted fix. Do not rewrite the project or change unrelated code. Explain the cause, then show the exact file changes.

## Project
Name: ${project.name}
Technologies: ${project.technologies.join(', ')}
Packaging adapter: ${project.adapter?.name || 'none'}
Target: ${build ? `${build.os} / ${build.format}` : 'not selected'}

## Analyzer findings
${issues}

## Likely cause (heuristic)
${build ? cause : 'No build has failed; this is about the analyzer findings.'}

## File structure (${project.files.length} files, first ${tree.length})
${tree.join('\n')}

## Error
${build?.error || 'No build error recorded.'}

## Build log (end)
\`\`\`
${log || '(no log)'}
\`\`\`
${notes ? `\n## Notes from me\n${notes}\n` : ''}`;
  return { prompt: redact(text), cause: build ? cause : null };
}

module.exports = { repairPrompt, likelyCause };
