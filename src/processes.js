/**
 * Cairo Code Agent - starting and stopping helper programs
 *
 * arduino-cli starts more programs of its own (the compiler, esptool, avrdude,
 * the serial monitor). To stop a job cleanly we stop the whole group, and we
 * remember what is running in a small file so that, if the app is ever
 * force-quit, the next start can stop anything left behind (a leftover serial
 * monitor would keep the USB port busy).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const isWin = process.platform === 'win32';
let registryFile = null;
const running = new Map();          // pid -> kind

function save() {
    if (!registryFile) return;
    try { fs.writeFileSync(registryFile, JSON.stringify([...running].map(([pid, kind]) => ({ pid, kind })))); } catch (e) { /* ignore */ }
}

/**
 * Starts a program. On macOS and Linux it gets its own process group, so the
 * whole group can be stopped together.
 * options.lowPriority: run below normal priority, so the computer stays responsive.
 */
function start(file, args, { kind = 'job', lowPriority = false, env } = {}) {
    const child = spawn(file, args, {
        windowsHide: true,
        detached: !isWin,               // own process group (macOS / Linux)
        env: env || process.env
    });
    if (child.pid) {
        if (lowPriority) {
            // Programs started by this one (the compiler) inherit the lower priority.
            try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not allowed: fine */ }
        }
        running.set(child.pid, kind);
        save();
        child.once('close', () => { running.delete(child.pid); save(); });
    }
    return child;
}

/** Stops a program and the programs it started. graceful = ask first (Ctrl+C). */
function stop(child, graceful) {
    if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
    killTree(child.pid, graceful ? 'SIGINT' : 'SIGKILL');
}

function killTree(pid, signal) {
    try {
        if (isWin) {
            spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
        } else {
            try { process.kill(-pid, signal); }          // the whole group
            catch (e) { process.kill(pid, signal); }     // no group: just the program
        }
    } catch (e) { /* already gone */ }
}

/** Is this process still an arduino-cli program (and not something that reused its number)? */
function isOurs(pid) {
    try {
        if (isWin) {
            const out = execFileSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
            return /arduino-cli/i.test(out);
        }
        const out = execFileSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
        return /arduino-cli/i.test(out);
    } catch (e) {
        return false;                                    // not running
    }
}

/** Call once at start: remembers running programs in `file`, and stops leftovers from a crashed run. */
function init(file, log) {
    registryFile = file;
    let leftovers = [];
    try { leftovers = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* none */ }
    for (const item of leftovers) {
        if (item && Number.isInteger(item.pid) && isOurs(item.pid)) {
            log.warn('Stopping a leftover ' + item.kind + ' from the last run (pid ' + item.pid + ')');
            killTree(item.pid, 'SIGKILL');
        }
    }
    running.clear();
    save();
}

/** Stops everything this run started (used when quitting). */
function stopAll() {
    for (const pid of running.keys()) killTree(pid, 'SIGKILL');
    running.clear();
    save();
}

module.exports = { start, stop, init, stopAll };
