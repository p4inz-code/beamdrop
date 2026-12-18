# BeamDrop Auto-Updater & Relaunch Fix Plan (v4.2.1)

## 1. Root Cause Analysis
When clicking **Install Now** (`updater:install-now` in `src/main.js`):
1. `shell.openPath(updater.downloadedPath)` launches the new installer **before** `app.quit()` closes `BeamDrop.exe`, causing Windows file-lock contention on `resources\app.asar`.
2. Calling `shell.openPath(...)` without detached handoff or post-exit wait can also abort during Electron shutdown (`updater:install-on-quit` in `before-quit`), and the custom Option B installer (`src/installer/`) does not auto-proceed (`--auto-update`) or relaunch `BeamDrop.exe` after upgrading.
3. For Portable `.exe` builds, replacing the running `.exe` requires spawning a detached post-exit helper after `BeamDrop.exe` exits, then launching the updated `.exe`.

## 2. Architecture & Security Fix (Rule 11 Audit)
1. **Verified Path & Detached Launch (`src/main.js`, `src/updater.js`)**:
   - Validate `updater.downloadedPath` exists, is inside `updater.downloadDir` (`security.resolveSafePath`), and ends with `.exe`/`.dmg`/`.AppImage`/`.deb`.
   - Use `execFile`/`spawn` with `detached: true, stdio: 'ignore'` and `shell: false` (zero shell command-injection risk).
   - Pass explicit `['--auto-update', '--relaunch', '--wait-pid', String(process.pid)]` arguments when launching the downloaded Windows Setup installer, then immediately set `isQuitting = true` and `app.quit()`.
2. **Installer Unattended Upgrade & Relaunch (`src/installer/main.js`, `src/installer/engine.js`)**:
   - When `--wait-pid <pid>` is passed, poll cleanly until `<pid>` exits (up to `10s`) before running `installBeamDrop()`, avoiding `app.asar` lock errors.
   - When `--auto-update` is passed, run `installBeamDrop()` automatically with the user's preserved `installDir` / `suite.json` choices.
   - When `--relaunch` is passed and installation succeeds, launch the newly installed `BeamDrop.exe` via `spawn(installedExe, [], { detached: true, stdio: 'ignore' }).unref()`.
3. **Portable Self-Replace Helper (`src/main.js`)**:
   - If running in portable mode (`process.env.PORTABLE_EXECUTABLE_FILE`), spawn a safe `powershell.exe` / `cmd` wait-on-PID + move + relaunch only if paths are validated, or launch the downloaded portable directly if updating Setup -> Setup.
4. **Error & Logging**:
   - Log exact update handoff failure codes to `DiagnosticsLogger` (with `redactSecrets`) and surface a clear status error in the UI if launch fails instead of quitting silently.

## 3. Verification Plan (Before Release)
- **Unit & Integration Tests (`tests/server.test.js` / `tests/v320_security_perf.test.js`)**:
  - Verify `updater.downloadedPath` path-confinement and extension checks.
  - Verify `--wait-pid`, `--auto-update`, and `--relaunch` flag parsing in `src/installer/engine.js` in an isolated temp directory.
  - Run `npm run audit:static` and `npm run audit:deep` (3-round soak + E2E).
- **Local Install Verification**:
  - Build Windows Setup installer (`npm run dist:win`), run it against the locally installed BeamDrop, verify `BeamDrop.exe` updates cleanly and relaunches automatically.
