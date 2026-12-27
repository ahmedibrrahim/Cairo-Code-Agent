# Architecture

```
Website (code.makesomestuff.org) --+
                                   +-- HTTP + Socket.IO --> server.js (127.0.0.1:47320-47329)
Offline window (cairo-app://) -----+                            |
                                                       toolchain.js -> arduino-cli -> compiler, USB
```

## Files in `src/`

| File | Job |
| --- | --- |
| `config.js` | Every setting |
| `main.js` | The Electron app: tray, menus, windows, single instance, start at login, update check |
| `standalone.js` | The same server without Electron (`npm run server`) |
| `server.js` | Routes, request checks, the serial `Monitor`, the `PortWatcher`, error hints |
| `build.js` | One Verify or Upload, turned into progress and readable output |
| `toolchain.js` | Installs, checks and runs arduino-cli |
| `safety.js` | Refuses programs that read files from the computer |
| `processes.js` | Starts and stops programs with their children, and cleans up after a crash |
| `paths.js` | Where things live |
| `app-protocol.js` | Serves `cairo-app://playground/` and `cairo-app://ui/` with their CSPs |
| `settings.js`, `log.js` | Proxy settings; log files (2 MB, rotated at start) |
| `ui/` | Setup, About and Network windows, each with a small preload |

`libraries/` holds the Arduino libraries that ship with the app. `scripts/` holds the build helpers.

## Start-up

1. `main.js` allows one instance and registers the `cairo-app` scheme.
2. `Toolchain` writes its private `arduino-cli.yaml`. The server listens on the first free port.
3. `toolchain.check()` compares `toolchain.json` and the installed cores with `config.js`. If something is missing, the setup window opens and `install()` runs.
4. The app stays in the tray. Closing windows does not quit it.

The server answers from the start. Routes that need the tools answer 503 until the state is `ready`.

## One Verify or Upload

1. `checkJob` checks the request (see `API.md`) and reserves the agent: one job at a time.
2. `build.runJob` writes the sketch to the private `work` folder and runs `arduino-cli compile -v --build-path <folder for this board>`. The folder is kept, so the next compile is quicker.
3. For an upload, the serial monitor is paused, then `arduino-cli upload --input-dir` sends the same build.
4. `Progress` reads each output line for a percentage. In an upload, compiling is 0 to 60 and sending is 60 to 100. Command lines are hidden unless "Detailed compilation" is on.
5. The monitor opens again after 1.5 seconds, with retries while the port comes back, and a fresh port list is sent after 2.5 seconds.

If the page closes during a live build, the job is stopped.

## Data on the computer

| System | Folder |
| --- | --- |
| macOS, Linux | `~/.cairo-code-agent` |
| Windows | `%LOCALAPPDATA%\CairoCodeAgent` |
| Windows, path with non-English letters | `C:\ProgramData\CairoCodeAgent` (the ESP32 compiler fails on such paths) |

It holds `arduino/` (cores and tools), `sketchbook/`, `build-cache/`, `work/`, `logs/`, `arduino-cli.yaml` (rewritten at every start), `toolchain.json` (setup state), `settings.json` and `running.json` (programs to clean up). The learner's own Arduino IDE is never touched.

Developer overrides: `CAIRO_DATA_DIR`, and, only when running from source, `CAIRO_ARDUINO_CLI` and `CAIRO_PLATFORM_DIR`.
