# Cairo Code Agent: guide for Claude

A desktop app (Electron, tray icon) that lets the Cairo Coding Playground (repo `Cairo-Code-Platform`)
compile and upload programs to boards over USB. It runs a small web server on 127.0.0.1, drives its own
copy of `arduino-cli`, and contains an offline copy of the playground. Users are often children, teachers and parents.

## Read before you change something

| You are changing | Read |
| --- | --- |
| Anything, first time | `docs/ARCHITECTURE.md` |
| Routes, socket events, what the page sees | `docs/API.md`, and `docs/AGENT_INTEGRATION.md` in the platform repo |
| Cores, boards, Arduino libraries, first-run setup | `docs/TOOLCHAIN.md` |
| Origins, checks, file access, Electron windows | `docs/SECURITY_MODEL.md` |
| Installers, versions, releases | `docs/RELEASE.md` |
| A bug, or a result looks wrong | `docs/KNOWN_ISSUES.md` |

## Commands

```
npm ci                      # Node 22.12 or newer
npm test                    # 27 checks of the server and its safety rules, with a fake toolchain
npm run fetch-cli           # arduino-cli for this computer, into bin/
npm run prepare-platform    # offline playground, copied from ../Cairo-Code-Platform into platform/
npm start                   # the desktop app
npm run server              # only the server, no Electron
```

For a test that leaves your own tools alone, set `CAIRO_DATA_DIR` to an empty folder.
The first run downloads the board tools, so it needs the internet.

## Rules

- **Never loosen a check** in `server.js` or `safety.js` to make something work. Any website the learner opens can try to call this server. Add a test for each new rule.
- All settings live in `src/config.js`: versions, ports, origins, boards, limits.
- Start programs only through `Toolchain.run` or `processes.start`, with a list of arguments, never through a shell.
- Keep old routes and answers working: the website updates at once, installed agents do not. Announce new abilities in `features` in `/api/health`.
- Ports 47320 to 47329 must match `js/cairo_agent.js` in the platform repo.
- `bin/`, `platform/`, `dist/` are made by scripts: never edit or commit them.
- It must work on macOS, Windows and Linux, including Windows user names in Arabic (see `paths.js`).
- Messages are for a 10-year-old and their teacher: say what happened and what to do.

Keep these docs true: update the matching file in the same pull request as the code.
