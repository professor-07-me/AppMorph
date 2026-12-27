# Contributing
1. `npm ci`
2. `npm run lint && npm test` (UI: `npm run test:ui`, under `xvfb-run` on headless Linux)
3. New adapters need detection tests, catalog mapping and a fixture. Never mark an entry as tested without a real build recorded in `data/verification.json`.
