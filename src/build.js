/**
 * Cairo Code Agent - compiling and uploading, with live progress
 *
 * arduino-cli runs in "verbose" mode so we can follow its steps (finding
 * libraries, compiling the sketch, the libraries, the board's core files,
 * linking, writing to the board). Those steps become friendly progress
 * messages and a percentage for the playground's progress bar. The long
 * compiler command lines are hidden unless the learner ticks
 * "Detailed compilation".
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');

const SKETCH = 'cairo_sketch';

/** Compiler jobs: all CPU cores but one, so the computer stays usable. */
function jobs() {
    const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
    return Math.max(1, cores - 1);
}

/** Each board keeps its own build folder, so switching boards doesn't throw away finished work. */
function buildDir(toolchain, fqbn) {
    return path.join(toolchain.dirs.build, fqbn.replace(/[^A-Za-z0-9]+/g, '_'));
}

/** The program always lives in the same place, so compiled libraries can be reused. */
function writeSketch(toolchain, code) {
    const dir = path.join(toolchain.dirs.work, SKETCH);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, SKETCH + '.ino'), code);
    return dir;
}

/* ------------------------------------------------------------------ */
/* Reading arduino-cli's output                                         */
/* ------------------------------------------------------------------ */

/**
 * A compiler or tool command line (long, technical): a program path followed by
 * its options. Compiler messages also start with a file path, but the path is
 * followed by ":" (for example "sketch.ino:3:5: error: ..."), so they stay visible.
 */
function isCommandLine(line) {
    const l = line.trim();
    if (!/^"?(\/|[A-Za-z]:\\)/.test(l) || /:\d+(:\d+)?: /.test(l)) return false;
    if (l[0] === '"') return /^"[^"]+"\s/.test(l);
    const rest = l.replace(/^[A-Za-z]:/, '');
    const space = rest.search(/\s/), colon = rest.indexOf(':');
    return space !== -1 && (colon === -1 || space < colon);
}

/** Technical lines that only make sense with "Detailed compilation" on. */
const NOISE = [
    /^Alternatives for /, /^ResolveLibrary\(/, /^\s+-> candidates:/, /^Using cached library dependencies/,
    /^Using previously compiled file/, /^Skipping dependencies detection/, /^Using precompiled core/,
    /^Downloading index: library_index/, /^Error initializing instance: /, /^FQBN: /,
    /^Using board '/, /^Using core '/, /^Warning: Board .* doesn't define a 'build\.board'/
];

/**
 * Follows the steps of one compile (and upload) and turns them into progress.
 * span: the part of the bar this step fills, e.g. [0, 60] for the compile before an upload.
 */
class Progress {
    constructor(emit, verbose) {
        this.emit = emit;
        this.verbose = verbose;
        this.percent = 0;
        this.span = [0, 100];
        this.cap = 100;
        this.phase = '';
        this.coreCompiling = false;
    }

    /** Moves the bar (never backwards). p is 0-100 within the current span. */
    set(p, label, cap) {
        const [a, b] = this.span;
        const value = Math.round(a + (b - a) * Math.min(p, 100) / 100);
        if (value > this.percent) this.percent = value;
        if (label) this.phase = label;
        if (cap !== undefined) this.cap = cap;
        this.emit({ t: 'progress', percent: this.percent, label: this.phase });
    }

    /** A small step toward the next milestone (one more file compiled). */
    nudge() {
        const [a, b] = this.span;
        const cur = (this.percent - a) / ((b - a) / 100);
        if (cur < this.cap - 0.5) this.set(cur + (this.cap - cur) * 0.06);
    }

    compileLine(line) {
        let show = this.verbose || !(isCommandLine(line) || NOISE.some(r => r.test(line)));
        let m;
        if (/^Detecting libraries used/.test(line)) this.set(8, 'Finding the libraries your program uses…', 14);
        else if (/^Generating function prototypes/.test(line)) this.set(15, 'Checking your program…', 21);
        else if (/^Compiling sketch/.test(line)) this.set(22, 'Compiling your program…', 29);
        else if (/^Compiling libraries/.test(line)) this.set(30, 'Compiling libraries…', 62);
        else if ((m = line.match(/^Compiling library "([^"]+)"/))) this.set(0, 'Compiling the ' + m[1] + ' library…');
        else if (/^Compiling core/.test(line)) { this.coreCompiling = false; this.set(64, 'Preparing the board’s core files…', 86); }
        else if (/^Using precompiled core/.test(line)) this.set(80, 'Using the saved core files…', 86);
        else if (/^Linking everything together/.test(line)) this.set(88, 'Putting it all together…', 96);
        else if (/^Sketch uses /.test(line)) this.set(97, 'Checking the program size…', 99);
        else if (isCommandLine(line)) {
            if (this.phase.startsWith('Preparing the board') && !this.coreCompiling) {
                // The core is being compiled (not taken from the cache): this is the slow part.
                this.coreCompiling = true;
                this.set(0, 'Compiling the board’s core files (only the first time, can take a few minutes)…');
            }
            this.nudge();
        }
        if (show && line.trim() === '' && !this.verbose) show = false;
        return show;
    }

    uploadLine(line) {
        let m;
        const show = this.verbose || !isCommandLine(line);
        if (/^Connecting/.test(line) || /^avrdude: AVR device initialized/.test(line)) this.set(8, 'Connecting to the board…', 15);
        else if (/^Chip is /.test(line)) this.set(15, 'Connected to ' + line.replace(/^Chip is /, '').split(' (')[0], 20);
        else if (/^(Uploading stub|Running stub|Changing baud rate|Configuring flash)/.test(line)) this.set(20, 'Getting the board ready…', 25);
        else if ((m = line.match(/^Writing at 0x([0-9a-f]+)\.*\s*\((\d+)\s*%\)/i))) {
            // ESP32: the program itself goes to 0x10000 and up; smaller parts come first.
            const address = parseInt(m[1], 16), pct = parseInt(m[2], 10);
            if (address >= 0x10000) this.set(25 + pct * 0.7, 'Writing your program to the board… ' + pct + '%');
            else this.set(22, 'Writing the start-up files…');
        }
        else if (/^avrdude: writing flash/.test(line)) this.set(40, 'Writing your program to the board…', 80);
        else if (/^avrdude: (reading on-chip flash|verifying)/.test(line)) this.set(82, 'Checking what was written…', 95);
        else if (/^(Hash of data verified|avrdude: \d+ bytes of flash verified)/.test(line)) this.set(96, 'Checking what was written…');
        else if (/^(Leaving|Hard resetting|avrdude done|avrdude: done)/.test(line)) this.set(98, 'Restarting the board…');
        return show;
    }
}

/* ------------------------------------------------------------------ */
/* One Verify or Upload                                                 */
/* ------------------------------------------------------------------ */

/**
 * Runs a Verify (mode "verify") or an Upload (mode "upload").
 * emit(event) receives { t: 'progress' | 'log', ... } while it runs.
 * Resolves with { ok, step, hint, output, timedOut }.
 *   pauseMonitor(): called just before uploading; resolves when the port is free
 */
async function runJob(toolchain, { code, board, mode, port, verbose }, { emit, onSpawn, pauseMonitor, hintFor }) {
    const progress = new Progress(emit, !!verbose);
    const output = [];
    const sketchDir = writeSketch(toolchain, code);
    // Show "cairo_sketch.ino:3:5: error ..." instead of the long folder path.
    const shorten = text => text.split(sketchDir + path.sep).join('');
    const log = text => { text = shorten(text); output.push(text); emit({ t: 'log', text }); };

    const out = buildDir(toolchain, board);
    progress.span = mode === 'upload' ? [0, 60] : [0, 100];
    progress.set(3, 'Starting…', 8);

    const compiled = await toolchain.run(
        ['compile', '-v', '--fqbn', board, '--jobs', String(jobs()), '--build-path', out, sketchDir],
        {
            timeoutMs: config.LIMITS.compileTimeoutMs, lowPriority: true, onSpawn,
            onLine: line => { if (progress.compileLine(line)) log(line); }
        });

    if (compiled.code !== 0) {
        const text = (compiled.stdout + '\n' + compiled.stderr);
        return { ok: false, step: 'compile', timedOut: compiled.timedOut, output: output.join('\n'), hint: compiled.timedOut ? 'Compiling took too long.' : hintFor('compile', text) };
    }
    if (mode === 'verify') {
        progress.set(100, 'Your program has no errors.');
        return { ok: true, step: 'compile', output: output.join('\n') };
    }

    if (pauseMonitor) await pauseMonitor(log);

    progress.span = [60, 100];
    progress.set(2, 'Connecting to the board…', 8);
    log('');
    const uploaded = await toolchain.run(
        ['upload', '-p', port, '--fqbn', board, '--input-dir', out, sketchDir],
        {
            timeoutMs: config.LIMITS.uploadTimeoutMs, onSpawn,
            onLine: line => { if (progress.uploadLine(line)) log(line); }
        });

    if (uploaded.code !== 0) {
        const text = (uploaded.stdout + '\n' + uploaded.stderr);
        return { ok: false, step: 'upload', timedOut: uploaded.timedOut, output: output.join('\n'), hint: uploaded.timedOut ? 'The upload took too long.' : hintFor('upload', text, port) };
    }
    progress.set(100, 'Your program is running on the board.');
    return { ok: true, step: 'upload', output: output.join('\n') };
}

/** Setup's warm-up compile (see TOOLCHAIN.warmUp in config.js). */
async function warmUp(toolchain, { fqbn, sketch }, onLine) {
    try {
        const r = await toolchain.run(
            ['compile', '--fqbn', fqbn, '--jobs', String(jobs()), '--build-path', buildDir(toolchain, fqbn), writeSketch(toolchain, sketch)],
            { timeoutMs: config.LIMITS.compileTimeoutMs * 2, lowPriority: true, onLine });
        return r.code === 0;
    } catch (e) {
        return false;
    }
}

module.exports = { runJob, warmUp, jobs, buildDir, isCommandLine, Progress };
