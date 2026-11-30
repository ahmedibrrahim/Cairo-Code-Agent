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
const { spawn } = require('child_process');
const config = require('./config');
const paths = require('./paths');
const { stopProcess } = require('./toolchain');

/* ------------------------------------------------------------------ */
/* Checks                                                               */
/* ------------------------------------------------------------------ */
const PORT_NAME = /^(\/dev\/[A-Za-z0-9._\-]{1,64}|COM[0-9]{1,3})$/;
const SKETCH = 'cairo_sketch';

function hostAllowed(host, port) {
    if (!host) return false;
    const h = String(host).toLowerCase();
    return h === '127.0.0.1:' + port || h === 'localhost:' + port || h === '[::1]:' + port;
}

function selfOrigin(origin, port) {
    return origin === 'http://127.0.0.1:' + port || origin === 'http://localhost:' + port;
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

    start(port, baud, socket) {
        this.stop('restart');
        this.port = port;
        this.baud = baud;
        this.socket = socket;
        const args = ['--config-file', this.tc.dirs.config, 'monitor', '-p', port, '--config', 'baudrate=' + baud, '--quiet'];
        const proc = spawn(this.tc.cli, args, { windowsHide: true });
        proc.on('error', err => this.tell('serial-data', '[monitor] Could not start: ' + err.message + '\n'));
        this.proc = proc;
        this.log.info('Serial monitor started on', port, 'at', baud);
        proc.stdout.on('data', d => this.tell('serial-data', d.toString()));
        proc.stderr.on('data', d => this.tell('serial-data', '[monitor] ' + d.toString()));
        proc.on('close', code => {
            if (this.proc !== proc) return;            // an older monitor that we replaced
            this.proc = null;
            this.tell('monitor-state', { running: false, port, reason: code === 0 ? 'closed' : 'error' });
        });
        this.tell('monitor-state', { running: true, port, baud });
    }

    /** Stop and wait until the port is really free. */
    stop(reason) {
        const proc = this.proc;
        if (!proc) return Promise.resolve();
        this.proc = null;
        this.log.info('Serial monitor stopped (' + (reason || 'stop') + ')');
        return new Promise(resolve => {
            if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
            const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) { } resolve(); }, 3000);
            proc.once('close', () => {
                clearTimeout(t);
                setTimeout(resolve, process.platform === 'win32' ? 500 : 200);   // let the system release the port
            });
            stopProcess(proc, true);
        });
    }
}

/* ------------------------------------------------------------------ */
/* The server                                                           */
/* ------------------------------------------------------------------ */
function createServer({ toolchain, log }) {
    const app = express();
    const httpServer = http.createServer(app);
    const monitor = new Monitor(toolchain, log);
    let port = null;
    let busy = false;

    app.disable('x-powered-by');

    // 1-3. Host and origin checks, and CORS for the allowed websites.
    app.use((req, res, next) => {
        if (!hostAllowed(req.headers.host, port)) return res.status(403).send('Forbidden');
        const origin = req.headers.origin;
        if (!originAllowed(origin, port)) {
            log.warn('Blocked a request from', origin);
            return res.status(403).json({ error: 'This website is not allowed to use Cairo Code Agent.' });
        }
        if (origin && !selfOrigin(origin, port)) {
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
        res.json({ app: config.APP_ID, name: config.APP_NAME, version: config.VERSION, port, toolchain: toolchain.status });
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
            .map(item => ({
                address: item.port.address,
                label: item.port.label || item.port.address,
                boards: (item.matching_boards || []).map(b => b.name)
            }));
    }

    async function portsHandler(req, res, simple) {
        if (!toolchain.ready) return res.status(503).json({ error: 'The Cairo tools are still being installed.' });
        try {
            const ports = await listPorts();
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
    async function uploadHandler(req, res) {
        const body = req.body || {};
        const code = body.code, board = body.board, mode = body.mode === 'upload' ? 'upload' : 'verify';
        const target = body.port;

        if (typeof code !== 'string' || !code.trim()) return res.status(400).send('There is no program to send.');
        if (Buffer.byteLength(code) > config.LIMITS.maxSketchBytes) return res.status(400).send('The program is too big.');
        if (!config.BOARDS.includes(board)) return res.status(400).send('Unknown board: ' + String(board).slice(0, 60));
        if (mode === 'upload' && !PORT_NAME.test(String(target || ''))) {
            return res.status(400).send("No valid port selected. Choose your board's port with 'List COM Port'.");
        }
        if (!toolchain.ready) return res.status(503).send('The Cairo tools are still being installed. Please wait until Cairo Code Agent says it is ready.');
        if (busy) return res.status(409).send('Cairo Code Agent is busy with another Verify or Upload. Try again in a moment.');

        busy = true;
        let resumeMonitor = null;
        try {
            const sketchDir = path.join(toolchain.dirs.work, SKETCH);
            fs.mkdirSync(sketchDir, { recursive: true });
            fs.writeFileSync(path.join(sketchDir, SKETCH + '.ino'), code);

            log.info((mode === 'upload' ? 'Upload' : 'Verify') + ' for', board, mode === 'upload' ? 'on ' + target : '');
            const compiled = await toolchain.run(['compile', '--fqbn', board, '--build-path', toolchain.dirs.build, sketchDir], { timeoutMs: config.LIMITS.compileTimeoutMs });
            const compileText = (compiled.stdout + '\n' + compiled.stderr).trim();
            if (compiled.code !== 0) {
                res.setHeader('X-Cairo-Step', 'compile');
                res.setHeader('X-Cairo-Hint', compiled.timedOut ? 'Compiling took too long.' : hintFor('compile', compileText));
                return res.status(500).send(compileText || 'Compiling failed.');
            }
            if (mode === 'verify') return res.send(compileText);

            // The serial monitor holds the port: pause it for the upload.
            if (monitor.running) {
                resumeMonitor = { port: monitor.port, baud: monitor.baud, socket: monitor.socket };
                monitor.tell('serial-data', '\n--- Monitor paused for upload ---\n');
                await monitor.stop('upload');
            }

            const uploaded = await toolchain.run(['upload', '-p', target, '--fqbn', board, '--input-dir', toolchain.dirs.build, sketchDir], { timeoutMs: config.LIMITS.uploadTimeoutMs });
            const uploadText = (uploaded.stdout + '\n' + uploaded.stderr).trim();
            if (uploaded.code !== 0) {
                res.setHeader('X-Cairo-Step', 'upload');
                res.setHeader('X-Cairo-Hint', uploaded.timedOut ? 'The upload took too long.' : hintFor('upload', uploadText, target));
                return res.status(500).send(uploadText || 'Upload failed.');
            }
            return res.send(compileText + '\n\n' + uploadText);
        } catch (e) {
            log.error('Verify/upload error:', e);
            return res.status(500).send('Cairo Code Agent had a problem: ' + e.message);
        } finally {
            busy = false;
            if (resumeMonitor && resumeMonitor.socket && resumeMonitor.socket.connected) {
                // Give the board a moment to restart, then reopen the monitor.
                setTimeout(() => {
                    if (!monitor.running) {
                        monitor.start(resumeMonitor.port, resumeMonitor.baud, resumeMonitor.socket);
                        monitor.tell('serial-data', '--- Monitor resumed ---\n');
                    }
                }, 1500);
            }
        }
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
            monitor.start(target, baud, socket);
        });
        socket.on('stop-monitor', () => { if (monitor.socket === socket) monitor.stop('stop'); });
        socket.on('disconnect', () => { if (monitor.socket === socket) monitor.stop('page closed'); });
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
        await monitor.stop('quit');
        io.close();
        await new Promise(r => httpServer.close(() => r()));
    }

    return { listen, close, get port() { return port; }, monitor };
}

module.exports = { createServer, hostAllowed, originAllowed, PORT_NAME };
