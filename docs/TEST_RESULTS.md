# Test results (27 December 2026, Ubuntu 24.04 container, Node 22)

| Check | Result |
|---|---|
| ESLint | clean |
| Unit / integration / security tests (`npm test`) | 30 passed, 0 failed |
| UI end-to-end, source tree and packaged Linux app | passed |
| Sample Windows builds (`npm run verify:adapters`) | 12 catalog entries passed (IDs 1-5, 8, 72, 81, 144, 202, 312, 314) |
| Sample EXEs launched under Wine | 312 and 314 only; web/Electron samples were validated structurally, not launched |
| `npm audit --omit=dev` | 0 vulnerabilities |

## AppMorph installers
| File | Format check | Run test |
|---|---|---|
| Windows Setup EXE | passed | Silent install under Wine exited with code 2: **installation not verified** |
| Windows Portable EXE | passed | not launched |
| Windows unpacked app (installer payload, earlier identical build step) | - | CLI analyzer ran under Wine; GUI not tested |
| Linux AppImage | passed | UI test passed on the extracted contents |
| Linux DEB | passed | `dpkg -i` needs dependencies (use `apt install ./file.deb`) |
| Linux RPM | passed | digests verified; not installed |

## Not done
- No test on real Windows or macOS hardware.
- macOS DMG and Windows MSI were not built (need native runners).
- GitHub Actions workflow has not been run.
- Adapters other than web-static, web-typescript, web-build, node-server, electron and cmake have no end-to-end build test.
