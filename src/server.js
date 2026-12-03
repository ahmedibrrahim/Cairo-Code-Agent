/**
 * Cairo Code Agent - local server
 * Make Some Stuff (makesomestuff.org)
 *
 * Lets the Cairo Coding Playground (offline copy or the online website)
 * verify and upload programs and use the serial monitor.
 *
 * Security, in short:
 *  1. Listens only on this computer (127.0.0.1), never on the network.
 *  2. Checks the Host header, so other websites can't reach it through DNS tricks.
 *  3. Only the playground's own web addresses (config.ALLOWED_ORIGINS) and the
 *     agent's offline playground may use it.
 *  4. Every value from the browser is checked (board from an allow-list, port
 *     name format, code size), and commands never go through a shell.
 *  5. One Verify / Upload at a time.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const config = require('./config');
const paths = require('./paths');
const processes = require('./processes');
const build = require('./build');
const { checkSketch } = require('./safety');

/* ------------------------------------------------------------------ */
/* Checks                                                               */
/* ------------------------------------------------------------------ */
const PORT_NAME = /^(\/dev\/[A-Za-z0-9._\-]{1,64}|COM[0-9]{1,3})$/;

function hostAllowed(host, port) {
    if (!host) return false;
    const h = String(host).toLowerCase();
    return h === '127.0.0.1:' + port || h === 'localhost:' + port || h === '[::1]:' + port;
}

/** Pages served by this agent itself (http://127.0.0.1:<port>), when run without the desktop app. */
function sameOrigin(origin, port) {
    return origin === 'http://127.0.0.1:' + port || origin === 'http://localhost:' + port;
}

/** The agent's own pages: the http copy above, or the offline playground inside the app. */
function selfOrigin(origin, port) {
    return sameOrigin(origin, port) || origin === config.APP_ORIGIN;
}

function originAllowed(origin, port) {
    if (origin === undefined || origin === null || origin === '') return true;  // not a cross-site browser request
    return selfOrigin(origin, port) || config.ALLOWED_ORIGINS.includes(origin);
}

/* ------------------------------------------------------------------ */
/* Friendly explanations for common problems                            */
/* ------------------------------------------------------------------ */
function hintFor(step, text, port) {
    const t = (text || '').toLowerCase();
    if (step === 'compile') {
        if (/fatal error: .*\.h: no such file/.test(t)) return 'This program uses a library that is not installed.';
        if (/(platform not installed|platform .* is not found|unknown fqbn|invalid fqbn)/.test(t)) return 'The board tools are missing. Choose "Repair Tools" in the Cairo Code Agent menu.';
        return 'Your program has an error. Look at the red lines in the output panel.';
    }
    if (/permission denied/.test(t) && process.platform === 'linux')
        return 'No permission to use ' + port + '. Run: sudo usermod -aG dialout $USER, then log out and back in.';
    if (/(resource busy|access is denied|port is busy|could not open port|failed to open)/.test(t))
        return 'The port ' + port + ' is busy or missing. Close other apps that use it (like the Arduino IDE serial monitor) and check the cable.';
    if (/(no such file|not found|does not exist|no serial data received|device not configured)/.test(t))
        return 'Could not find the board on ' + port + '. Check the USB cable and choose the port again with "List COM Port".';
    if (/(timed out waiting for packet header|failed to connect to esp32|wrong boot mode)/.test(t))
        return 'The board did not answer. Hold its BOOT button while you press Upload, then let go.';
    if (/(not in sync|stk500)/.test(t))
        return 'The board did not answer. Check the port, and for Nano clones try the other Nano type.';
    return 'The upload did not work. Check the cable, the port and the board type.';
}

/* ------------------------------------------------------------------ */
/* Serial monitor (one at a time, paused automatically during uploads)  */
/* ------------------------------------------------------------------ */
class Monitor {
    constructor(toolchain, log) {
        this.tc = toolchain;
        this.log = log;
        this.proc = null;
        this.port = null;
        this.baud = config.SERIAL_BAUD_DEFAULT;
        this.socket = null;
    }

    get running() { return !!this.proc; }

    tell(event, data) { if (this.socket) this.socket.emit(event, data); }

    /**
     * Starts the monitor. retries: how many more times to try if the port isn't
     * ready yet (after an upload, Windows can take a few seconds to bring the
     * board's USB port back).
     */
    start(port, baud, socket, retries = 0) {
        this.stop('restart');
        clearTimeout(this.retryTimer);
        this.port = port;
        this.baud = baud;
        this.socket = socket;
        const startedAt = Date.now();
        const args = ['--config-file', this.tc.dirs.config, 'monitor', '-p', port, '--config', 'baudrate=' + baud, '--quiet'];
        const proc = processes.start(this.tc.cli, args, { kind: 'serial monitor' });
        proc.on('error', err => this.tell('serial-data', '[monitor] Could not start: ' + err.message + '\n'));
        this.proc = proc;
        this.log.info('Serial monitor started on', port, 'at', baud);
        proc.stdout.on('data', d => this.tell('serial-data', d.toString()));
        proc.stderr.on('data', d => { if (!retries) this.tell('serial-data', '[monitor] ' + d.toString()); });
        proc.on('close', code => {
            if (this.proc !== proc) return;            // an older monitor that we replaced
            this.proc = null;
            const quickFail = code !== 0 && Date.now() - startedAt < 4000;
            if (quickFail && retries > 0 && socket.connected) {
                // The port isn't back yet: try again in a moment.
                this.tell('monitor-state', { running: true, port, baud, waiting: true });
                this.retryTimer = setTimeout(() => {
                    if (!this.proc && this.socket === socket) this.start(port, baud, socket, retries - 1);
                }, 1000);
                return;
            }
            this.tell('monitor-state', { running: false, port, reason: code === 0 ? 'closed' : 'error' });
        });
        this.tell('monitor-state', { running: true, port, baud });
    }

    /** Stop and wait until the port is really free. */
    stop(reason) {
        if (reason !== 'restart') clearTimeout(this.retryTimer);
        const proc = this.proc;
        if (!proc) return Promise.resolve();
        this.proc = null;
        this.log.info('Serial monitor stopped (' + (reason || 'stop') + ')');
        return new Promise(resolve => {
            if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
            const t = setTimeout(() => { processes.stop(proc); resolve(); }, 3000);
            proc.once('close', () => {
                clearTimeout(t);
                setTimeout(resolve, process.platform === 'win32' ? 500 : 200);   // let the system release the port
            });
            processes.stop(proc, true);
        });
    }
}

/* ------------------------------------------------------------------ */
/* Port watcher: tells the playground when a board is plugged in or out */
/* ------------------------------------------------------------------ */
/**
 * Runs "arduino-cli board list --watch" (one light, long-running program) only
 * while a playground is listening. Each change triggers a fresh port list,
 * which is sent to the playgrounds. If watching isn't possible, it falls back
 * to checking every few seconds.
 */
class PortWatcher {
    constructor({ toolchain, log, scan, isBusy }) {
        this.tc = toolchain;
        this.log = log;
        this.scan = scan;
        this.isBusy = isBusy;
        this.sockets = new Set();
        this.proc = null;
        this.last = null;            // last list sent, as JSON text
        this.timers = {};
        this.refreshing = false;
        toolchain.on('status', s => { if (s.state === 'ready' && this.sockets.size) this.start(); });
    }

    subscribe(socket) {
        this.sockets.add(socket);
        clearTimeout(this.timers.idle);
        this.start();
        this.refresh(socket);        // send the current list to the newcomer
    }

    unsubscribe(socket) {
        this.sockets.delete(socket);
        if (!this.sockets.size) {
            // Nobody is listening: stop after a short while (a page reload comes right back).
            this.timers.idle = setTimeout(() => this.stop(), 20000);
        }
    }

    start() {
        if (this.proc || !this.tc.ready || !this.tc.cli) return;
        const proc = processes.start(this.tc.cli, ['--config-file', this.tc.dirs.config, 'board', 'list', '--watch', '--json'], { kind: 'port watcher', lowPriority: true });
        this.proc = proc;
        const startedAt = Date.now();
        proc.stdout.on('data', () => {
            clearTimeout(this.timers.debounce);
            this.timers.debounce = setTimeout(() => this.refresh(), 400);    // several events arrive together
        });
        proc.stderr.on('data', () => { });
        proc.on('error', () => { });
        proc.on('close', () => {
            if (this.proc !== proc) return;
            this.proc = null;
            if (!this.sockets.size) return;
            // Watching stopped (or isn't supported): check every 3 seconds instead,
            // and try watching again later.
            this.log.warn('Port watcher stopped after ' + Math.round((Date.now() - startedAt) / 1000) + ' s; checking ports every few seconds instead.');
            clearInterval(this.timers.poll);
            this.timers.poll = setInterval(() => this.refresh(), 3000);
            clearTimeout(this.timers.retry);
            this.timers.retry = setTimeout(() => { clearInterval(this.timers.poll); this.start(); }, 60000);
        });
        // A slow safety check, in case an event is ever missed.
        clearInterval(this.timers.safety);
        this.timers.safety = setInterval(() => this.refresh(), 15000);
    }

    stop() {
        Object.values(this.timers).forEach(t => { clearTimeout(t); clearInterval(t); });
        this.timers = {};
        const proc = this.proc;
        this.proc = null;
        if (proc) processes.stop(proc);
        this.last = null;
    }

    /** Scans the ports and tells the playgrounds if something changed (or tells `only` in any case). */
    async refresh(only) {
        if (!this.tc.ready || !this.sockets.size) return;
        if (this.isBusy() && !only) { this.missed = true; return; }   // the board restarts during uploads: check after
        if (this.refreshing) { this.again = true; return; }
        this.refreshing = true;
        try {
            const ports = await this.scan();
            const text = JSON.stringify(ports);
            if (only) only.emit('ports', { ports });
            if (text !== this.last) {
                this.last = text;
                for (const s of this.sockets) if (s !== only) s.emit('ports', { ports });
            }
        } catch (e) {
            /* try again next time */
        } finally {
            this.refreshing = false;
            if (this.again) { this.again = false; this.refresh(); }
        }
    }
}

/* ------------------------------------------------------------------ */
/* The server                                                           */
/* ------------------------------------------------------------------ */
function isApiPath(p) {
    return p.startsWith('/api/') || p === '/upload' || p === '/list-ports';
}

/** Speaks the board's USB chip in plain words, from its USB IDs. */
function usbChip(vid) {
    return ({
        '0x303A': 'ESP32-S3 USB', '0x10C4': 'USB serial (CP210x)', '0x1A86': 'USB serial (CH340)',
        '0x0403': 'USB serial (FTDI)', '0x2341': 'Arduino', '0x2A03': 'Arduino'
    })[String(vid || '').toUpperCase().replace(/^0X/, '0x')] || null;
}

function createServer({ toolchain, log }) {
    const app = express();
    const httpServer = http.createServer(app);
    const monitor = new Monitor(toolchain, log);
    let watcher = null;               // created below, once scanPorts exists
    let port = null;
    let busy = false;
    let knownPorts = new Set();        // serial ports found by the last scan

    app.disable('x-powered-by');

    // 1-3. Host and origin checks, and CORS for the allowed websites.
    app.use((req, res, next) => {
        if (!hostAllowed(req.headers.host, port)) return res.status(403).send('Forbidden');
        const origin = req.headers.origin;
        // A web page can send some requests in the background without saying which
        // site it is (no "Origin"). The browser still says the request came from
        // another site ("Sec-Fetch-Site"), so those are refused for the agent's API.
        // Requests from programs on this computer (no browser headers) are allowed.
        const fetchSite = req.headers['sec-fetch-site'];
        if (!origin && fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none' && isApiPath(req.path)) {
            return res.status(403).send('Forbidden');
        }
        if (!originAllowed(origin, port)) {
            log.warn('Blocked a request from', origin);
            return res.status(403).json({ error: 'This website is not allowed to use Cairo Code Agent.' });
        }
        if (origin && !sameOrigin(origin, port)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Vary', 'Origin');
            res.setHeader('Access-Control-Expose-Headers', 'X-Cairo-Step, X-Cairo-Hint');
        }
        if (req.method === 'OPTIONS') {
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            res.setHeader('Access-Control-Max-Age', '600');
            if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
            return res.status(204).end();
        }
        next();
    });

    app.use(express.json({ limit: config.LIMITS.maxSketchBytes + 4096 }));

    // Tells the playground that this is the agent, and whether its tools are ready.
    app.get('/api/health', (req, res) => {
        res.json({ app: config.APP_ID, name: config.APP_NAME, version: config.VERSION, port, toolchain: toolchain.status, features: ['build-stream', 'port-watch'] });
    });

    // Serial ports of the connected boards.
    async function listPorts() {
        const r = await toolchain.run(['board', 'list', '--json'], { timeoutMs: config.LIMITS.listPortsTimeoutMs });
        if (r.code !== 0) throw new Error((r.stderr || 'board list failed').trim());
        const data = JSON.parse(r.stdout || '{}');
        const list = Array.isArray(data) ? data : (data.detected_ports || []);
        return list
            .filter(item => item.port && item.port.protocol === 'serial')
            .filter(item => !/bluetooth/i.test(item.port.address))        // macOS lists Bluetooth as a serial port
            .map(item => {
                const props = item.port.properties || {};
                return {
                    address: item.port.address,
                    label: item.port.label || item.port.address,
                    vid: props.vid || null,
                    pid: props.pid || null,
                    chip: usbChip(props.vid),
                    boards: (item.matching_boards || []).map(b => ({ name: b.name, fqbn: b.fqbn || null }))
                };
            });
    }

    async function scanPorts() {
        const ports = await listPorts();
        knownPorts = new Set(ports.map(p => p.address));
        return ports;
    }
    let busyMode = null;               // 'verify' or 'upload' while a job runs
    watcher = new PortWatcher({ toolchain, log, scan: scanPorts, isBusy: () => busy && busyMode === 'upload' });

    /** Only serial ports the agent has really found may be used (scans again if needed). */
    async function portIsKnown(name) {
        if (knownPorts.has(name)) return true;
        try { await scanPorts(); } catch (e) { return false; }
        return knownPorts.has(name);
    }

    async function portsHandler(req, res, simple) {
        if (!toolchain.ready) return res.status(503).json({ error: 'The Cairo tools are still being installed.' });
        try {
            const ports = await scanPorts();
            res.json(simple ? ports.map(p => p.address) : ports);
        } catch (e) {
            log.error('Port scan failed:', e.message);
            res.status(500).json({ error: 'Could not scan the USB ports.' });
        }
    }
    app.get('/api/ports', (req, res) => portsHandler(req, res, false));
    app.get('/api/list-ports', (req, res) => portsHandler(req, res, true));
    app.get('/list-ports', (req, res) => portsHandler(req, res, true));     // older playground versions

    // Verify (compile) or Upload (compile + upload).
    let currentChild = null;           // the running arduino-cli, so a job can be cancelled

    /** Checks a request. Returns an error { status, text } or the clean job (and reserves the agent for it). */
    async function checkJob(body) {
        body = body || {};
        const job = { code: body.code, board: body.board, mode: body.mode === 'upload' ? 'upload' : 'verify', port: body.port, verbose: body.verbose === true };
        if (typeof job.code !== 'string' || !job.code.trim()) return { status: 400, text: 'There is no program to send.' };
        if (Buffer.byteLength(job.code) > config.LIMITS.maxSketchBytes) return { status: 400, text: 'The program is too big.' };
        if (!config.BOARDS.includes(job.board)) return { status: 400, text: 'Unknown board: ' + String(job.board).slice(0, 60) };
        const unsafe = checkSketch(job.code);
        if (unsafe) {
            log.warn('Refused a program that ' + unsafe);
            return { status: 400, text: 'For your safety, Cairo Code Agent will not compile this program: it ' + unsafe + '. Programs made with blocks never need this.' };
        }
        if (job.mode === 'upload' && !PORT_NAME.test(String(job.port || ''))) {
            return { status: 400, text: "No valid port selected. Choose your board's port with 'List COM Port'." };
        }
        if (!toolchain.ready) return { status: 503, text: 'The Cairo tools are still being installed. Please wait until Cairo Code Agent says it is ready.' };
        if (busy) return { status: 409, text: 'Cairo Code Agent is busy with another Verify or Upload. Try again in a moment.' };
        if (job.mode === 'upload' && !(await portIsKnown(job.port))) {
            return { status: 400, text: 'No board found on ' + job.port + ". Check the cable, then choose the port again with 'List COM Port'." };
        }
        if (busy) return { status: 409, text: 'Cairo Code Agent is busy with another Verify or Upload. Try again in a moment.' };
        busy = true;                       // reserved: the job starts right away
        return { job };
    }

    /** Runs one job (only one at a time), pausing the serial monitor around an upload. */
    async function run(job, emit) {
        busy = true;
        busyMode = job.mode;
        const started = Date.now();
        let resumeMonitor = null;
        log.info((job.mode === 'upload' ? 'Upload' : 'Verify') + ' started for', job.board, job.mode === 'upload' ? 'on ' + job.port : '');
        try {
            const result = await build.runJob(toolchain, job, {
                emit,
                hintFor,
                onSpawn: child => { currentChild = child; },
                pauseMonitor: async say => {
                    // The serial monitor holds the port: pause it for the upload.
                    if (!monitor.running) return;
                    resumeMonitor = { port: monitor.port, baud: monitor.baud, socket: monitor.socket };
                    monitor.tell('serial-data', '\n--- Monitor paused for upload ---\n');
                    say('Serial monitor paused for the upload.');
                    await monitor.stop('upload');
                }
            });
            const seconds = ((Date.now() - started) / 1000).toFixed(1);
            if (result.ok) log.info((job.mode === 'upload' ? 'Upload' : 'Verify') + ' finished in ' + seconds + ' s');
            else log.warn((job.mode === 'upload' ? 'Upload' : 'Verify') + ' failed at the ' + result.step + ' step after ' + seconds + ' s' + (result.timedOut ? ' (time limit)' : '') + ': ' + result.hint);
            return result;
        } catch (e) {
            log.error('Verify/upload error:', e);
            return { ok: false, step: 'agent', hint: 'Cairo Code Agent had a problem: ' + e.message, output: '' };
        } finally {
            busy = false;
            currentChild = null;
            // After an upload the board restarts: send a fresh port list once it's back.
            const wasUpload = busyMode === 'upload';
            busyMode = null;
            if (wasUpload || watcher.missed) { watcher.missed = false; setTimeout(() => watcher.refresh(), wasUpload ? 2500 : 0); }
            if (resumeMonitor && resumeMonitor.socket && resumeMonitor.socket.connected) {
                // Give the board a moment to restart, then reopen the monitor.
                setTimeout(() => {
                    if (!monitor.running && !busy) {
                        monitor.start(resumeMonitor.port, resumeMonitor.baud, resumeMonitor.socket, 8);   // retries while the port comes back
                        monitor.tell('serial-data', '--- Reopening the monitor ---\n');
                    }
                }, 1500);
            }
        }
    }

    /**
     * POST /api/build - live progress. Answers with one JSON object per line:
     *   { t: "progress", percent, label }   { t: "log", text }
     *   { t: "done", ok, step, hint }       (always the last line)
     */
    app.post('/api/build', async (req, res) => {
        const checked = await checkJob(req.body);
        if (!checked.job) return res.status(checked.status).send(checked.text);
        res.status(200);
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.flushHeaders();

        let finished = false;
        res.on('close', () => {
            // The page was closed or reloaded: stop the work, nobody is waiting for it.
            if (!finished && currentChild) { log.info('Page left during the job: stopping it.'); processes.stop(currentChild); }
        });
        const send = event => { if (!res.writableEnded) res.write(JSON.stringify(event) + '\n'); };
        const result = await run(checked.job, send);
        finished = true;
        send({ t: 'done', ok: result.ok, step: result.step, hint: result.hint || null });
        res.end();
    });

    /** POST /api/upload - the same job, one answer at the end (for older playground versions). */
    async function uploadHandler(req, res) {
        const checked = await checkJob(req.body);
        if (!checked.job) return res.status(checked.status).send(checked.text);
        const result = await run(checked.job, () => { });
        if (result.ok) return res.send(result.output);
        res.setHeader('X-Cairo-Step', result.step);
        res.setHeader('X-Cairo-Hint', result.hint || '');
        return res.status(500).send(result.output || result.hint || 'It did not work.');
    }
    app.post('/api/upload', uploadHandler);
    app.post('/upload', uploadHandler);                                     // older playground versions

    // The offline Cairo Coding Playground.
    const platformDir = paths.platformDir();
    if (platformDir) {
        app.use(express.static(platformDir, {
            index: 'index.html',
            setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); }
        }));
    } else {
        app.get('/', (req, res) => res.send('Cairo Code Agent is running. (The offline playground is not included in this build.)'));
    }

    // Short answers for broken requests (never show internal details).
    app.use((err, req, res, next) => {
        const status = err.status || err.statusCode || 500;
        if (status >= 500) log.error('Request error:', err);
        res.status(status).send(status === 413 ? 'The program is too big.' : status < 500 ? 'Bad request.' : 'Cairo Code Agent had a problem.');
    });

    // Serial monitor over socket.io (the client script is served at /socket.io/socket.io.js).
    const io = new Server(httpServer, {
        serveClient: true,
        allowRequest: (req, cb) => cb(null, hostAllowed(req.headers.host, port) && originAllowed(req.headers.origin, port)),
        cors: { origin: (origin, cb) => cb(null, originAllowed(origin, port)), methods: ['GET', 'POST'] }
    });

    io.on('connection', socket => {
        socket.on('start-monitor', async data => {
            const target = data && String(data.port || '');
            const baud = Number(data && data.baud) || config.SERIAL_BAUD_DEFAULT;
            if (!PORT_NAME.test(target)) return socket.emit('serial-data', '[monitor] No valid port selected.\n');
            if (!config.SERIAL_BAUDS.includes(baud)) return socket.emit('serial-data', '[monitor] Unsupported speed: ' + baud + '\n');
            if (!toolchain.ready) return socket.emit('serial-data', '[monitor] The Cairo tools are still being installed.\n');
            if (busy) return socket.emit('serial-data', '[monitor] Please wait: an upload is running.\n');
            if (!(await portIsKnown(target))) return socket.emit('serial-data', '[monitor] No board found on ' + target + '. Check the cable and choose the port again.\n');
            monitor.start(target, baud, socket);
        });
        socket.on('stop-monitor', () => { if (monitor.socket === socket) monitor.stop('stop'); });
        // Board detection: the playground asks to hear about boards being plugged in or out.
        socket.on('watch-ports', () => watcher.subscribe(socket));
        socket.on('unwatch-ports', () => watcher.unsubscribe(socket));
        socket.on('disconnect', () => {
            watcher.unsubscribe(socket);
            if (monitor.socket === socket) monitor.stop('page closed');
        });
    });

    /** Listen on the first free port from config.PORTS, on this computer only. */
    function listen() {
        return new Promise((resolve, reject) => {
            const tryPort = i => {
                if (i >= config.PORTS.length) return reject(new Error('All Cairo Code Agent ports are in use: ' + config.PORTS.join(', ')));
                const candidate = config.PORTS[i];
                const onError = err => {
                    httpServer.removeListener('listening', onListening);
                    if (err.code === 'EADDRINUSE' || err.code === 'EACCES') return tryPort(i + 1);
                    reject(err);
                };
                const onListening = () => {
                    httpServer.removeListener('error', onError);
                    port = candidate;
                    log.info(config.APP_NAME + ' ' + config.VERSION + ' listening on http://127.0.0.1:' + port);
                    resolve(port);
                };
                httpServer.once('error', onError);
                httpServer.once('listening', onListening);
                httpServer.listen(candidate, '127.0.0.1');
            };
            tryPort(0);
        });
    }

    async function close() {
        watcher.stop();
        if (currentChild) processes.stop(currentChild);
        await monitor.stop('quit');
        io.close();
        await new Promise(r => httpServer.close(() => r()));
    }

    return { listen, close, get port() { return port; }, get busy() { return busy; }, monitor };
}

module.exports = { createServer, hostAllowed, originAllowed, PORT_NAME };
