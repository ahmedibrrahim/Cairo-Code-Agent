/**
 * Cairo Code Agent - the Arduino toolchain
 *
 * Runs the bundled arduino-cli with the agent's own private settings, and
 * installs the board cores on first run. Bundled libraries (CairoRobot,
 * TFT_eSPI, ESP32Servo, Servo) are used straight from the app through
 * "directories.builtin.libraries", so nothing needs to be copied.
 *
 * Commands are always started with an argument list, never through a shell,
 * so text coming from a web page can't turn into extra commands.
 */
'use strict';

const fs = require('fs');
const { EventEmitter } = require('events');
const config = require('./config');
const paths = require('./paths');
const processes = require('./processes');

class Toolchain extends EventEmitter {
    constructor({ dataRoot, log }) {
        super();
        this.log = log;
        this.dirs = paths.dataDirs(dataRoot);
        this.cli = paths.arduinoCli();
        this.libraries = paths.librariesDir();
        this.status = { state: 'checking', step: 0, total: 0, label: 'Checking the tools…', error: null };
        this.installing = null;
        this.proxy = null;            // e.g. http://proxy.school.edu:8080 (see setProxy)
        this.writeConfig();
    }

    /** The agent's private arduino-cli settings (YAML). */
    writeConfig() {
        const q = s => JSON.stringify(s);   // JSON strings are valid YAML double-quoted strings
        const yaml = [
            '# Written by Cairo Code Agent. Changes are overwritten on every start.',
            'board_manager:',
            '  additional_urls:',
            ...config.TOOLCHAIN.indexUrls.map(u => '    - ' + q(u)),
            'directories:',
            '  data: ' + q(this.dirs.arduino),
            '  downloads: ' + q(this.dirs.downloads),
            '  user: ' + q(this.dirs.sketchbook),
            '  builtin:',
            '    libraries: ' + q(this.libraries),
            'build_cache:',
            '  path: ' + q(this.dirs.buildCache),
            'library:',
            '  enable_unsafe_install: false',
            'metrics:',
            '  enabled: false',
            'network:',
            '  connection_timeout: "60s"',
            ...(this.proxy ? ['  proxy: ' + q(this.proxy)] : []),
            '  cloud_api:',
            '    skip_board_detection_calls: true',
            'output:',
            '  no_color: true',
            'updater:',
            '  enable_notification: false',
            ''
        ].join('\n');
        fs.writeFileSync(this.dirs.config, yaml);
    }

    /** Downloads go through this proxy (null = connect directly). */
    setProxy(url) {
        this.proxy = url || null;
        this.writeConfig();
    }

    /**
     * Run arduino-cli. Resolves with { code, stdout, stderr, timedOut }.
     * Never rejects for a failing command; it rejects only if the program is missing.
     *   lowPriority: run below normal priority (compiling), so the computer stays responsive
     *   onSpawn(child): gets the running program, so a job can be cancelled
     */
    run(args, { timeoutMs = 60000, onLine, lowPriority = false, onSpawn, kind = 'job' } = {}) {
        return new Promise((resolve, reject) => {
            if (!this.cli) return reject(new Error('arduino-cli was not found in the app.'));
            const child = processes.start(this.cli, ['--config-file', this.dirs.config, ...args], {
                kind, lowPriority,
                env: Object.assign({}, process.env, { ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false' })
            });
            if (onSpawn) onSpawn(child);
            let stdout = '', stderr = '', timedOut = false, buffer = '';
            const lines = chunk => {
                if (!onLine) return;
                buffer += chunk;
                const parts = buffer.split(/\r?\n|\r/);
                buffer = parts.pop();
                parts.filter(Boolean).forEach(l => onLine(l));
            };
            child.stdout.on('data', d => { stdout += d; lines(d.toString()); });
            child.stderr.on('data', d => { stderr += d; lines(d.toString()); });
            const timer = setTimeout(() => { timedOut = true; processes.stop(child, true); setTimeout(() => processes.stop(child), 3000); }, timeoutMs);
            child.on('error', err => { clearTimeout(timer); reject(err); });
            child.on('close', code => {
                clearTimeout(timer);
                if (buffer && onLine) onLine(buffer);
                resolve({ code, stdout, stderr, timedOut });
            });
        });
    }

    /** Installed cores as { "esp32:esp32": "2.0.16", ... } */
    async installedCores() {
        const r = await this.run(['core', 'list', '--json'], { timeoutMs: 60000 });
        if (r.code !== 0) return {};
        try {
            const data = JSON.parse(r.stdout || '{}');
            const list = Array.isArray(data) ? data : (data.platforms || []);
            const out = {};
            for (const p of list) {
                const id = p.id || (p.metadata && p.metadata.id);
                const v = p.installed_version || p.installed || (p.release && p.release.version);
                if (id && v) out[id] = v;
            }
            return out;
        } catch (e) {
            this.log.warn('Could not read the core list:', e.message);
            return {};
        }
    }

    readState() {
        try { return JSON.parse(fs.readFileSync(this.dirs.state, 'utf8')); } catch (e) { return {}; }
    }

    writeState(s) {
        fs.writeFileSync(this.dirs.state, JSON.stringify(s, null, 2));
    }

    setStatus(patch) {
        this.status = Object.assign({}, this.status, patch);
        this.emit('status', this.status);
    }

    get ready() { return this.status.state === 'ready'; }

    /** Are all the tools installed, in the right versions? */
    async check() {
        if (!this.cli) {
            this.setStatus({ state: 'error', error: 'arduino-cli is missing from this copy of the app. Please reinstall Cairo Code Agent.' });
            return false;
        }
        const state = this.readState();
        if (state.revision !== config.TOOLCHAIN.revision || !state.completed) {
            this.setStatus({ state: 'missing', label: 'The tools need to be installed.' });
            return false;
        }
        const cores = await this.installedCores();
        const ok = config.TOOLCHAIN.cores.every(c => cores[c.id] === c.version);
        this.setStatus(ok ? { state: 'ready', label: 'Ready', error: null } : { state: 'missing', label: 'Some tools are missing.' });
        return ok;
    }

    /** First-run setup. Safe to call again: finished steps are skipped. */
    install() {
        if (this.installing) return this.installing;
        this.installing = this._install().finally(() => { this.installing = null; });
        return this.installing;
    }

    async _install() {
        const cores = config.TOOLCHAIN.cores;
        const warmups = config.TOOLCHAIN.warmUp || [];
        const total = 2 + cores.length + warmups.length;
        let step = 0;
        const say = (label) => { step++; this.setStatus({ state: 'installing', step, total, label, error: null }); this.log.info('Setup:', label); };
        const onLine = line => this.emit('line', line);
        const fail = (label, r) => {
            const detail = r.timedOut ? 'It took too long.' : (r.stderr || r.stdout || '').trim().split('\n').slice(-6).join('\n');
            const error = label + ' failed. Check your internet connection and try again. If your school or work uses a proxy, set it in Network Settings.';
            this.setStatus({ state: 'error', error });
            this.log.error(error + (detail ? '\n' + detail : ''));
            return false;
        };

        try {
            this.writeConfig();

            say('Downloading the lists of boards and libraries');
            let r = await this.run(['core', 'update-index'], { timeoutMs: 10 * 60000, onLine });
            if (r.code !== 0) return fail('Downloading the list of boards', r);
            // arduino-cli also wants its list of libraries; without it every command tries to download it again.
            r = await this.run(['lib', 'update-index'], { timeoutMs: 10 * 60000, onLine });
            if (r.code !== 0) return fail('Downloading the list of libraries', r);

            const installed = await this.installedCores();
            for (const c of cores) {
                say('Installing ' + c.label + ' (' + c.id + ' ' + c.version + ')');
                if (installed[c.id] === c.version) { onLine('Already installed: ' + c.id + ' ' + c.version); continue; }
                r = await this.run(['core', 'install', c.id + '@' + c.version], { timeoutMs: 90 * 60000, onLine, lowPriority: true });
                if (r.code !== 0) return fail('Installing ' + c.id, r);
            }

            say('Getting the USB port tools');
            // Listing boards downloads arduino-cli's port finder; it's fine if nothing is plugged in.
            await this.run(['board', 'list', '--json'], { timeoutMs: 5 * 60000, onLine });

            // Compile a typical program once, so the learner's first Verify is quick.
            // It also lets the computer's security scan check the new compiler now.
            // A problem here doesn't stop the setup: the first Verify is just slower.
            const build = require('./build');
            for (const w of warmups) {
                say('Preparing the ' + w.label + ' compiler (makes your first Verify fast)');
                const ok = await build.warmUp(this, w, onLine);
                if (!ok) this.log.warn('Warm-up compile for ' + w.fqbn + ' did not finish; the first Verify will be slower.');
            }

            this.writeState({ revision: config.TOOLCHAIN.revision, completed: true, at: new Date().toISOString(), cores });
            this.setStatus({ state: 'ready', step: total, total, label: 'Ready', error: null });
            this.log.info('Setup finished.');
            return true;
        } catch (e) {
            this.setStatus({ state: 'error', error: e.message });
            this.log.error('Setup error:', e);
            return false;
        }
    }

    /** "Repair tools": forget the finished state, then install again. */
    repair() {
        this.writeState({});
        return this.install();
    }
}

module.exports = { Toolchain };
