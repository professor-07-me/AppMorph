# Security

Uploaded ZIPs are untrusted input.

**Protections:** path traversal, absolute/drive/device names and symlinks are rejected; limits on archive size, entry count, expanded size, per-file size and compression ratio; encrypted archives refused; the original ZIP is only read; builds use a private copy; commands run with argument arrays (no shell interpolation); environment variables that look like secrets are removed; time limits kill the whole process tree; logs and repair prompts are redacted; `.env` and key files are left out of web packages.

**What is NOT protected:** there is no sandbox around the build itself. Once you confirm a build that runs project code (npm scripts, CMake, cargo, go, PyInstaller, Gradle…), that code runs with your user permissions. Build untrusted projects only in a disposable virtual machine. Secret redaction is pattern based and can miss values: read a repair prompt before sharing it.

**Reporting:** open a private security advisory on the repository.
