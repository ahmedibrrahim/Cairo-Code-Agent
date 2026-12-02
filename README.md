<div align="center">

<img src="docs/images/banner.svg" alt="Cairo Code Agent, by Make Some Stuff" width="100%">

<br>

### Install one app. Verify, upload and watch your board from the Cairo Coding Playground.

<br>

![Platforms](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-00A99D?style=for-the-badge&logo=electron&logoColor=white)
![Arduino CLI](https://img.shields.io/badge/Arduino%20CLI-bundled-00979D?style=for-the-badge&logo=arduino&logoColor=white)
![Boards](https://img.shields.io/badge/boards-Cairo%20Kits%20%C2%B7%20ESP32%20%C2%B7%20Arduino-3D7BE0?style=for-the-badge&logo=espressif&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0-FF6A3D?style=for-the-badge)
![Status](https://img.shields.io/badge/status-beta-9FE3DC?style=for-the-badge)

[What's inside](#whats-inside) &nbsp;·&nbsp; [The ecosystem](#the-cairo-code-ecosystem) &nbsp;·&nbsp; [Two ways to code](#two-ways-to-code) &nbsp;·&nbsp; [Install](#install) &nbsp;·&nbsp; [First run](#first-run) &nbsp;·&nbsp; [Everyday use](#everyday-use) &nbsp;·&nbsp; [Safety](#safety-and-privacy) &nbsp;·&nbsp; [Troubleshooting](#troubleshooting) &nbsp;·&nbsp; [Developers](#for-developers) &nbsp;·&nbsp; [Credits](#credits)

</div>

<br>

<p align="center">
  <img src="docs/images/app-window.png" alt="The Cairo Coding Playground running inside the Cairo Code Agent window" width="100%">
</p>

<br>

## What is this?

> **Beta.** Cairo Code Agent works and is tested on the Cairo Robot Kit, and we are still improving it. If something goes wrong, please [report it](https://github.com/ahmedibrrahim/Cairo-Code-Agent/issues).

**Cairo Code Agent** is the free desktop companion of the **[Cairo Coding Playground](https://github.com/ahmedibrrahim/Cairo-Code-Platform)**, the block-based programming platform by [**Make Some Stuff**](https://makesomestuff.org).

A web page can't compile a program or talk to a USB device by itself. Cairo Code Agent does that part. It runs quietly on the learner's computer and, when they press **Verify** or **Upload** in the playground, it compiles the generated Arduino code and sends it to the **Cairo Robot Kit**, an **ESP32** or an **Arduino** board over USB.

Everything it needs ships with it or installs itself: the **Arduino CLI**, the board tools, and the libraries the blocks use. Learners and teachers install one app and never open a terminal or the Arduino IDE.

<br>

## What's inside

<table>
<tr>
<td width="33%" valign="top">

### 📦 Everything bundled
The **Arduino CLI**, the **CairoRobot** library, **TFT_eSPI** already configured for the kit's screen, **ESP32Servo** and **Servo**. The ESP32 and Arduino board tools install themselves on first run.

</td>
<td width="33%" valign="top">

### 🖥️ Online and offline
Use the playground on the website, or open the **built-in offline copy** in the agent's own window. Same blocks, same buttons, no internet needed after setup.

</td>
<td width="33%" valign="top">

### 🔒 Safe by design
Listens only on your own computer, works only with the Cairo Coding Playground, checks everything it receives, and keeps its files separate from any Arduino IDE you already have.

</td>
</tr>
</table>

### Before and after

| | Before (developer setup) | With Cairo Code Agent |
|---|---|---|
| **Getting started** | Install Node.js and the Arduino CLI, run `node server.js` in a terminal | Install one app |
| **Board tools** | `arduino-cli core install …` by hand | Installed automatically on first run, at tested versions |
| **Libraries** | Copy `CairoRobot`, configure `TFT_eSPI`, install servo libraries | Bundled and ready |
| **Where it works** | Only a playground served next to the backend | The online playground **and** an offline copy in its own window |
| **Serial monitor during upload** | "Port busy" errors | The monitor pauses for the upload and comes back by itself |
| **Errors** | Raw compiler output | A clear hint first (cable, port, BOOT button, permissions), the full output below |
| **Safety** | Open to every website and the local network | Locked to this computer and to the playground's own addresses |

<br>

## The Cairo Code ecosystem

Cairo Code is three pieces that work together, from the blocks a learner drags to the motors that move:

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#D5F1EE','primaryTextColor':'#08282B','primaryBorderColor':'#00A99D','lineColor':'#0C3A3E'}}}%%
flowchart LR
    subgraph P["🧩 Cairo Coding Playground"]
        A["Blocks"] --> B["Arduino code<br/>generator"]
    end
    subgraph G["🖥️ Cairo Code Agent (this app)"]
        C["Local server<br/>127.0.0.1"] --> D["Arduino CLI<br/>+ board tools<br/>+ libraries"]
    end
    subgraph K["🤖 Hardware"]
        E["Cairo Robot Kit<br/>ESP32 · Arduino"]
    end
    B -->|"Verify / Upload<br/>Serial Monitor"| C
    D -->|"USB"| E
```

| Piece | What it does | Where it lives |
|---|---|---|
| **Cairo Coding Playground** | The block editor. Turns blocks into readable Arduino code, with a toolbox for each board | [Cairo-Code-Platform](https://github.com/ahmedibrrahim/Cairo-Code-Platform), online at [makesomestuff.org/CairoCodingPlayground](https://makesomestuff.org/CairoCodingPlayground/), and inside this app |
| **Cairo Code Agent** | Compiles and uploads the code, lists the USB ports, runs the serial monitor | This repository, installed on the learner's computer |
| **CairoRobot library** | The real hardware code for the kit: motors, onboard LED, ultrasonic, LDR, LED module, servos | [`libraries/CairoRobot`](libraries/CairoRobot), bundled in the app |
| **Cairo kits and boards** | Cairo Robot Kit (ESP32-S3), plus ESP32, ESP32-S3, Arduino Uno and Nano | On the desk, connected with a USB cable |

Blocks on the Cairo Robot Kit generate short calls such as `Cairo.driveMotor(1, 1, 80)`. The agent compiles them together with the bundled `CairoRobot` library, so the library can improve with each agent release without changing a single block.

<br>

## Two ways to code

One app supports both. Pick whichever suits the classroom.

| | 🌐 **Online** | 💻 **Offline** |
|---|---|---|
| **Open it** | Visit [makesomestuff.org/CairoCodingPlayground](https://makesomestuff.org/CairoCodingPlayground/) in Chrome or Edge | Click **Open Cairo Coding Playground** in the agent's menu, or start the app |
| **Needs internet** | Yes, for the website | Only for the first-run setup |
| **Playground version** | Always the newest | The version that came with your agent |
| **The agent** | Must be running (it lives in the system tray / menu bar) | Already there: the playground runs inside it |

The playground finds the agent by itself. In the agent's window they are the same app. On the website, the playground looks for the agent on this computer, and if it isn't running it says so and offers the download link.

> **First visit to the online playground in Chrome or Edge:** the browser may ask whether the site may connect to devices or apps on your computer or local network. Choose **Allow**. That is how the website reaches the agent. Safari doesn't allow this, so on a Mac use Chrome, Edge, or the offline window.

<br>

## Install

Download the installer for your computer from the **[Releases page](https://github.com/ahmedibrrahim/Cairo-Code-Agent/releases/latest)**:

| Computer | File | Notes |
|---|---|---|
| **Windows 10 / 11** (64-bit) | `Cairo-Code-Agent-x.y.z-win-x64.exe` | Installs for your user only, no administrator needed |
| **Mac with Apple chip** (M1 and newer) | `Cairo-Code-Agent-x.y.z-mac-arm64.dmg` | Not sure? Apple menu → About This Mac → *Chip* |
| **Mac with Intel chip** | `Cairo-Code-Agent-x.y.z-mac-x64.dmg` | *Processor* says Intel |
| **Linux** (64-bit) | `.AppImage` (any distribution) or `.deb` (Ubuntu, Debian, Mint) | See the serial port note below |

The app isn't signed with a paid Apple or Microsoft certificate yet, so your computer will warn you the first time. This is expected.

<details>
<summary><b>Windows: "Windows protected your PC"</b></summary>

<br>

1. Run the installer.
2. If a blue **Windows protected your PC** box appears, click **More info**, then **Run anyway**.
3. The app installs and starts. It adds a desktop shortcut and a Start menu entry.

</details>

<details>
<summary><b>macOS: "Apple could not verify…"</b></summary>

<br>

1. Open the `.dmg` and drag **Cairo Code Agent** into **Applications**.
2. Open it from Applications. macOS says it can't verify the developer. Click **Done** (or **OK**).
3. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to *Cairo Code Agent*. Confirm with your password.
4. From now on it opens normally.

</details>

<details>
<summary><b>Linux: AppImage, .deb and serial port permission</b></summary>

<br>

- **AppImage:** right-click the file → Properties → allow executing (or `chmod +x Cairo-Code-Agent-*.AppImage`), then double-click it.
- **.deb:** `sudo apt install ./Cairo-Code-Agent-*.deb`
- **USB permission (once per computer):** Linux only lets members of the `dialout` group use serial ports. Run this, then log out and back in:
  ```bash
  sudo usermod -aG dialout $USER
  ```
- On GNOME, the tray icon needs the *AppIndicator* extension. Without it, simply start the app again to bring its window back.

</details>

<br>

## First run

The first time it starts, the agent installs the board tools. It downloads several hundred megabytes, so it takes a few minutes on a good connection. It happens only once.

<p align="center">
  <img src="docs/images/setup.png" alt="The first-run setup window installing the ESP32 board tools" width="56%">
</p>

| Step | What gets installed |
|---|---|
| 1 | The lists of boards and libraries |
| 2 | **Arduino AVR boards** `arduino:avr 1.8.7`, for Arduino Uno and Nano |
| 3 | **ESP32 boards** `esp32:esp32 2.0.16`, for the Cairo Robot Kit, ESP32 and ESP32-S3 |
| 4 | The USB port finder |
| 5 | A practice compile for the **Cairo Robot Kit**, so your first Verify only compiles your own program |

If the internet drops, the window says what failed and offers **Try again**. Finished steps are skipped.

The first Verify for any *other* board compiles that board's core files once, so it takes a few minutes; after that it's quick.

The versions are pinned on purpose. Every learner gets the same, tested toolchain, and the configured **TFT_eSPI** screen library works with ESP32 core 2.0.x.

<br>

## Everyday use

1. **Plug in** the board with a USB cable.
2. **Open the playground**, offline from the agent or online on the website.
3. **Plug in your board and it's selected for you.** The agent tells the playground when a board is plugged in or out: the port is selected, and for the Cairo Robot Kit, ESP32-S3 boards and original Arduinos the board is selected too. A small notice in the corner says what happened. You can always choose by hand with **List Boards** and **List COM Port**.
4. **Verify Code** checks the program. **Upload** sends it to the board. A progress bar under the code panel shows each step (finding libraries, compiling, writing to the board) and the output panel fills in live. Tick **Detailed compilation** to see every compiler command.
5. **Serial Monitor** shows what the board prints. Choose the speed, clear or save the output, and switch to the **Plotter** to see numbers as live **Line**, **Bars**, **Gauges** or **X-Y** graphs. Leave it on while you upload: the agent pauses it and reopens it afterwards (waiting a few seconds for the board to come back if needed).

Closing the playground window doesn't stop the agent; it keeps running for the online playground. Its icon in the **system tray** (Windows, Linux) or **menu bar** (macOS) has everything else:

| Menu item | What it does |
|---|---|
| **Open Cairo Coding Playground** | Opens the offline playground window |
| **Open Online Playground in Browser** | Opens the website |
| **Start at Login** | Starts the agent quietly when you log in, so the website always finds it |
| **Repair Tools…** | Checks and reinstalls the board tools |
| **Network Settings…** | Use the computer's proxy (the default), type a proxy address, or connect directly; with a **Test connection** button |
| **Open Logs Folder** | Opens the agent's log, useful when asking for help |
| **Quit Cairo Code Agent** | Stops the agent |

When a new version is out, the menu shows **Download version x.y.z…** and a notification links to it.

The app's own menu has the same items plus **Help → Cairo Code Agent Help**, a Help & About window with the agent's live status (port, tools and library versions), how the Cairo Code ecosystem fits together, tips and links. **Check for Updates…** is in the app menu on Mac and in Help on Windows and Linux.

**Kind to your computer:** compiling runs at a lower priority and leaves one processor core free, so the rest of the computer stays responsive. The first compiles after installing are the heaviest, because your computer's security scan checks the new compiler programs once.

<br>

## Safety and privacy

The agent can run programs on your computer and reach your USB devices, so it is careful about who it listens to.

- **Only this computer.** It listens on `127.0.0.1`, so other computers on the Wi-Fi or school network can't reach it.
- **Only the playground.** Requests are accepted from the agent's own offline playground and from the playground's website (see `ALLOWED_ORIGINS` in [`src/config.js`](src/config.js)). Other websites are refused, including through the serial monitor connection and background requests that hide where they come from.
- **Your files stay private.** Programs that try to make the compiler read files on your computer (`#include "/some/file"`, `..` paths, `.incbin`) are refused. Programs made with blocks never need this.
- **Only real ports.** Uploads and the serial monitor only use serial ports the agent has found.
- **No DNS tricks.** The `Host` header must be the agent's own address, which blocks "DNS rebinding" attacks from malicious pages.
- **Nothing is trusted blindly.** The board must be one of the [supported boards](#supported-boards-and-bundled-libraries), the port must look like a real serial port (`COM3`, `/dev/ttyUSB0`, …), programs are size-limited, and commands are started directly, never through a shell, so text can't turn into extra commands.
- **One job at a time.** A second Verify or Upload waits its turn instead of fighting over the board.
- **Its own folder.** Tools, sketches and logs live in a private folder, separate from any Arduino IDE setup you already have:

  | System | Folder |
  |---|---|
  | Windows | `%LOCALAPPDATA%\CairoCodeAgent` (or `C:\ProgramData\CairoCodeAgent` if your user name has non-English letters, which the ESP32 compiler can't handle) |
  | macOS, Linux | `~/.cairo-code-agent` |

- **A locked-down app.** The offline playground runs from a private address (`cairo-app://`) inside a sandbox, with a strict Content Security Policy and no Node.js access. Electron's risky switches (running as Node.js, `NODE_OPTIONS`, debugging flags) are turned off in the installed app.
- **No tracking.** The agent sends no analytics. It connects to the internet only to download the board tools and to check GitHub for a new version.

Found a security problem? Please read [`SECURITY.md`](SECURITY.md).

<br>

## Supported boards and bundled libraries

| Family | Board | Arduino CLI board ID |
|---|---|---|
| **Cairo Kits** | Cairo Robot Kit (ESP32-S3) | `esp32:esp32:esp32s3:CDCOnBoot=cdc` |
| **ESP32** | ESP32-S3 | `esp32:esp32:esp32s3:CDCOnBoot=cdc` or `esp32:esp32:esp32s3` |
| **ESP32** | ESP32 | `esp32:esp32:esp32` |
| **Arduino** | Arduino Uno | `arduino:avr:uno` |
| **Arduino** | Arduino Nano (old and new bootloader) | `arduino:avr:nano:cpu=atmega328old` · `arduino:avr:nano` |

| Library | Version | Used by |
|---|---|---|
| [**CairoRobot**](libraries/CairoRobot) | 1.0.0 | All Cairo Robot Kit blocks |
| [**TFT_eSPI**](libraries/TFT_eSPI) | 2.5.43 | The kit's screen. Pre-configured for its ILI9486 display (`User_Setup_Select.h` → `Setup11_RPi_touch_ILI9486.h`, with the kit's pins) |
| [**ESP32Servo**](libraries/ESP32Servo) | 3.1.3 | Servo blocks on ESP32 boards and the Cairo kit |
| [**Servo**](libraries/Servo) | 1.1.8 | Servo blocks on Arduino boards |

<br>

## Troubleshooting

| What you see | What to do |
|---|---|
| *"Cairo Code Agent isn't running"* on the website | Start the app. Turn on **Start at Login** so it's always there. In Chrome or Edge, make sure you clicked **Allow** for local access (click the icon left of the address → Site settings, and allow local network access). |
| **List COM Port** shows *No devices found* | Try another USB cable (some only charge) and another USB port. Cheap Arduino clones may need the CH340 driver. |
| *The port is busy* | Close the Arduino IDE serial monitor or any other app using the board. |
| ESP32 upload: *"Failed to connect"* | Hold the **BOOT** button on the board, press **Upload**, and let go when the upload starts. |
| Arduino Nano upload fails | Choose the other Nano type (old or new bootloader). |
| Linux: *Permission denied* | `sudo usermod -aG dialout $USER`, then log out and back in. |
| Setup failed or tools seem broken | Tray menu → **Repair Tools…** |
| Setup can't download at school or work | **Tools → Network Settings…**: keep "Use this computer's settings", or type the proxy address from your IT team, then **Test connection**. |
| The app won't open after a force quit | Open Activity Monitor (Mac) or Task Manager (Windows), quit any **Cairo Code Agent** left running, and open it again. Leftover helper programs are stopped automatically on the next start. |
| Something else | Tray menu → **Open Logs Folder**, and attach `agent.log` to a [GitHub issue](https://github.com/ahmedibrrahim/Cairo-Code-Agent/issues). |

<br>

## For developers

<details>
<summary><b>Run it from source</b></summary>

<br>

You need **Node.js 22.12 or newer** and **git**. Clone this repository and the playground side by side:

```bash
git clone https://github.com/ahmedibrrahim/Cairo-Code-Agent.git
git clone https://github.com/ahmedibrrahim/Cairo-Code-Platform.git
cd Cairo-Code-Agent
npm install
npm run fetch-cli          # downloads and checks the official arduino-cli for your computer
npm run prepare-platform   # copies ../Cairo-Code-Platform into platform/ for offline mode
npm start                  # starts the desktop app
```

Other commands:

| Command | What it does |
|---|---|
| `npm run server` | Runs only the agent server in the terminal, without the desktop app |
| `npm test` | Checks the safety rules (origins, Host header, background requests, file-reading programs, known ports, one job at a time, port picking) |
| `npm run dist` | Builds installers for your own computer into `dist/` |

When developing the playground with **VS Code Live Server** (`http://127.0.0.1:5500`), the agent accepts it too.

</details>

<details>
<summary><b>Build the installers with GitHub Actions</b></summary>

<br>

The workflow in [`.github/workflows/build.yml`](.github/workflows/build.yml) builds on GitHub's macOS, Windows and Linux computers:

- **Test build:** *Actions* tab → **Build installers** → **Run workflow**. The installers appear under **Artifacts** at the bottom of the run.
- **Release:**
  1. In the **Cairo-Code-Platform** repo, create a tag for the playground version you tested (for example `v1.0.0-beta.1`) and push it.
  2. In this repo, write that tag in [`PLATFORM_VERSION`](PLATFORM_VERSION), update `version` in `package.json`, commit, and push a tag such as `v1.0.0`.
  3. The installers and their `SHA256SUMS-*.txt` checksums are attached to a **draft release**. Open the Releases page, check it, tick **Set as a pre-release** while in beta, and click **Publish release**.

Each build downloads the official arduino-cli and checks its SHA-256 checksum, copies the playground from the Cairo-Code-Platform repository, runs `npm test`, and packages everything with electron-builder.

</details>

<details>
<summary><b>The agent API (used by the playground)</b></summary>

<br>

The agent listens on the **first free port of 47320–47329**, on `127.0.0.1` only. The playground's [`js/cairo_agent.js`](https://github.com/ahmedibrrahim/Cairo-Code-Platform/blob/main/js/cairo_agent.js) checks the same list.

| Call | Purpose |
|---|---|
| `GET /api/health` | `{ app: "cairo-code-agent", name, version, port, toolchain: { state, … }, features: ["build-stream"] }`. `state` is `ready`, `installing`, `missing`, `checking` or `error` |
| `GET /api/list-ports` | Serial ports as a list of names, e.g. `["COM3"]` (Bluetooth ports are left out) |
| `GET /api/ports` | The same, with labels and detected board names |
| `POST /api/build` | Same body as `/api/upload` plus `verbose`. Streams one JSON object per line while it works: `{ t: "progress", percent, label }`, `{ t: "log", text }`, and finally `{ t: "done", ok, step, hint }`. Invalid input gets the same `400` / `403` / `409` / `503` answers as below |
| `POST /api/upload` | Body `{ code, board, mode, port }`. `mode` is `"verify"` or `"upload"`. Answers `200` with the output, `400` for invalid input, `403` for a refused website, `409` when busy, `503` while tools install, `500` with headers `X-Cairo-Step` (`compile` / `upload`) and `X-Cairo-Hint` (a plain-language tip) |
| Socket.IO `start-monitor` `{ port, baud }` / `stop-monitor` | Start or stop the serial monitor |
| Socket.IO `serial-data` | Serial output, as text |
| Socket.IO `watch-ports` / `unwatch-ports` → `ports` | Board detection: while a playground is watching, the agent runs `arduino-cli board list --watch` and sends `{ ports }` (same format as `/api/ports`) whenever a board is plugged in or out |
| Socket.IO `monitor-state` | `{ running, port, reason }` when the monitor starts, resumes after an upload, or closes |
| `GET /socket.io/socket.io.min.js` | The Socket.IO client, served by the agent so the playground doesn't need a CDN |

`/list-ports` and `/upload` still work as aliases for older playground versions.

</details>

<details>
<summary><b>Where things live in this repository</b></summary>

<br>

| Path | What it is |
|---|---|
| `src/main.js` | The desktop app: tray menu, setup window, playground window |
| `src/server.js` | The local server: safety checks, verify and upload, port list, serial monitor |
| `src/build.js` | Compiling and uploading, turning arduino-cli's steps into live progress |
| `src/processes.js` | Starts and stops arduino-cli and its helpers, and cleans up after a force-quit |
| `src/safety.js` | Refuses programs that try to read files on the computer |
| `src/app-protocol.js` | The private `cairo-app://` address for the app's own pages, with their security policy |
| `src/settings.js` | Saved settings (the proxy) |
| `src/toolchain.js` | Runs the bundled arduino-cli and installs the board tools |
| `src/config.js` | **Settings you might change:** ports, allowed websites, tool versions, boards |
| `src/paths.js` · `src/log.js` | Where files live, and the log file |
| `src/ui/` | The setup, Help & About and Network Settings windows |
| `PLATFORM_VERSION` | Which playground version (tag) goes into the installers |
| `SECURITY.md` | How to report a security problem |
| `libraries/` | The bundled Arduino libraries |
| `scripts/fetch-arduino-cli.js` | Downloads and verifies arduino-cli into `bin/` |
| `scripts/prepare-platform.js` | Copies the playground into `platform/` |
| `scripts/after-pack.js` | Gives the macOS app an ad-hoc signature |
| `test/security-test.js` | The safety test suite |
| `build/` · `assets/` | App and tray icons |
| `.github/workflows/build.yml` | Builds the installers |

`bin/`, `platform/`, `dist/` and `node_modules/` are created by the scripts and are not stored in git.

</details>

<details>
<summary><b>Changing tool versions or adding a board</b></summary>

<br>

Everything is in [`src/config.js`](src/config.js):

- **A new board:** add its Arduino CLI board ID to `BOARDS`, and its `upload_arg` in the playground's `boards_data.js`.
- **A new core version:** change it in `TOOLCHAIN.cores` and increase `TOOLCHAIN.revision` by one. Every installed agent then updates its tools on the next start.
- **Another website:** add its origin to `ALLOWED_ORIGINS`.

</details>

<br>

## Roadmap

- [x] **Desktop app** that bundles the Arduino CLI, the board tools and the libraries
- [x] **Offline playground** inside the app, and support for the online playground
- [ ] **Signed installers** for macOS and Windows, so there are no warnings at install
- [ ] **Automatic updates** (needs signed installers on macOS)
- [ ] **Library updates** without reinstalling the app
- [ ] **More Cairo Kits** as they join the family

<br>

## Credits

| Project | Author(s) | What it gives us |
|---|---|---|
| [**Arduino CLI**](https://github.com/arduino/arduino-cli) | Arduino | Compiling and uploading (GPL-3.0) |
| [**Arduino AVR core**](https://github.com/arduino/ArduinoCore-avr) | Arduino | Arduino Uno and Nano support |
| [**Arduino core for ESP32**](https://github.com/espressif/arduino-esp32) | Espressif | Cairo Robot Kit, ESP32 and ESP32-S3 support |
| [**TFT_eSPI**](https://github.com/Bodmer/TFT_eSPI) | Bodmer | The screen library (see its `license.txt`) |
| [**ESP32Servo**](https://github.com/madhephaestus/ESP32Servo) | Kevin Harrington, John K. Bennett and contributors | Servos on ESP32 (LGPL-2.1) |
| [**Servo**](https://github.com/arduino-libraries/Servo) | Arduino | Servos on Arduino (LGPL-2.1) |
| [**Electron**](https://www.electronjs.org/) · [**electron-builder**](https://www.electron.build/) | OpenJS Foundation and contributors | The desktop app and installers (MIT) |
| [**Express**](https://expressjs.com/) · [**Socket.IO**](https://socket.io/) | Their contributors | The local server and serial monitor connection (MIT) |
| [**Cairo Coding Playground**](https://github.com/ahmedibrrahim/Cairo-Code-Platform) | Make Some Stuff, built on BlocklyDuino v2 | The block editor in the offline window (GPL-3.0) |

<br>

## Use at your own risk

Cairo Code Agent and the Cairo Coding Playground are free beta software, provided "as is", without any warranty. Make Some Stuff is not responsible for any damage or loss that may come from using them, including damage to computers, boards, robots or other hardware, lost work or data, or injury. Children should build and power electronics with an adult, and everyone should follow the safety instructions of every part they use (batteries, motors, chargers). The full terms are in the GNU General Public License v3, sections 15 and 16.

<br>

## License

Released under the **GNU General Public License v3.0**, the same licence as the Cairo Coding Playground and the Arduino CLI. See [`LICENSE`](LICENSE).

The bundled libraries keep their own licences, found in each library's folder under [`libraries/`](libraries/).

<br>

<div align="center">

**Developed with ❤️ by [Make Some Stuff](https://makesomestuff.org)**

</div>
