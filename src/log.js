/**
 * Cairo Code Agent - a small log file (logs/agent.log), plus the console.
 * The file is restarted when it grows past 2 MB.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function createLog(logsDir) {
    const file = path.join(logsDir, 'agent.log');
    try {
        if (fs.existsSync(file) && fs.statSync(file).size > 2 * 1024 * 1024) {
            fs.renameSync(file, path.join(logsDir, 'agent.previous.log'));
        }
    } catch (e) { /* logging must never stop the agent */ }

    function write(level, args) {
        const text = args.map(a => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
        const line = new Date().toISOString() + ' [' + level + '] ' + text;
        (level === 'error' ? console.error : console.log)(line);
        try { fs.appendFileSync(file, line + '\n'); } catch (e) { /* ignore */ }
    }

    return {
        file,
        info: (...a) => write('info', a),
        warn: (...a) => write('warn', a),
        error: (...a) => write('error', a)
    };
}

module.exports = { createLog };
