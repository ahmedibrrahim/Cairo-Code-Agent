/**
 * Cairo Code Agent - where things live
 *
 * Read-only files that ship with the app (arduino-cli, libraries, the offline
 * playground) come from the app's resources folder. Everything the agent
 * writes (installed cores, downloads, sketches, logs) goes to a private data
 * folder, so the agent never touches the learner's own Arduino IDE setup.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');           // the repo while developing
const exe = process.platform === 'win32' ? '.exe' : '';

/** Folder with the app's bundled read-only resources. */
function resourcesDir() {
    // In the packaged app, electron-builder puts "extraResources" here.
    if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'libraries'))) {
        return process.resourcesPath;
    }
    return ROOT;
}

/** Key used for the arduino-cli download folder: mac-arm64, win-x64, linux-x64, ... */
function platformKey() {
    const osName = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform] || process.platform;
    return osName + '-' + process.arch;
}

/** The arduino-cli program to use. */
/** True when running from the source code (npm start / npm run server), not the installed app. */
function isDevelopment() {
    return resourcesDir() === ROOT;
}

function arduinoCli() {
    // Developer override; the installed app always uses its own copy.
    if (process.env.CAIRO_ARDUINO_CLI && isDevelopment()) return process.env.CAIRO_ARDUINO_CLI;
    const res = resourcesDir();
    const candidates = [
        path.join(res, 'bin', 'arduino-cli' + exe),                  // packaged app
        path.join(ROOT, 'bin', platformKey(), 'arduino-cli' + exe)    // developing (npm run fetch-cli)
    ];
    for (const c of candidates) if (fs.existsSync(c)) return c;
    return null;
}

function librariesDir() {
    return path.join(resourcesDir(), 'libraries');
}

/** The offline copy of the Cairo Coding Playground. */
function platformDir() {
    if (process.env.CAIRO_PLATFORM_DIR && isDevelopment()) return process.env.CAIRO_PLATFORM_DIR;
    const p = path.join(resourcesDir(), 'platform');
    return fs.existsSync(path.join(p, 'index.html')) ? p : null;
}

/**
 * Where the agent keeps its tools and work files.
 * The ESP32 compiler can fail on folder names with non-English letters (for
 * example an Arabic Windows user name), so we keep the path short and simple:
 *   macOS / Linux: ~/.cairo-code-agent
 *   Windows:       %LOCALAPPDATA%\CairoCodeAgent  (like the Arduino IDE's Arduino15 folder)
 *                  or C:\ProgramData\CairoCodeAgent when the user name isn't plain English letters.
 */
function defaultDataRoot() {
    if (process.platform !== 'win32') return path.join(os.homedir(), '.cairo-code-agent');
    const local = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'CairoCodeAgent');
    if (/^[\x20-\x7E]+$/.test(local)) return local;
    return path.join(process.env.ProgramData || 'C:\\ProgramData', 'CairoCodeAgent');
}

/** Private, writable folders (CAIRO_DATA_DIR can point somewhere else, for testing). */
function dataDirs(dataRoot) {
    const root = dataRoot || process.env.CAIRO_DATA_DIR || defaultDataRoot();
    const d = {
        root,
        arduino: path.join(root, 'arduino'),               // cores and tools (arduino-cli "data")
        downloads: path.join(root, 'arduino', 'staging'),
        sketchbook: path.join(root, 'sketchbook'),         // arduino-cli "user" folder
        buildCache: path.join(root, 'build-cache'),
        work: path.join(root, 'work'),                     // the sketch being compiled
        build: path.join(root, 'work', 'build'),           // compiler output (kept out of the temp folder)
        logs: path.join(root, 'logs'),
        config: path.join(root, 'arduino-cli.yaml'),
        state: path.join(root, 'toolchain.json')
    };
    for (const key of ['root', 'arduino', 'downloads', 'sketchbook', 'buildCache', 'work', 'logs']) {
        fs.mkdirSync(d[key], { recursive: true });
    }
    return d;
}

module.exports = { defaultDataRoot, resourcesDir, platformKey, arduinoCli, librariesDir, platformDir, dataDirs };
