/**
 * Copies the Cairo Coding Playground into platform/ so the app can run it offline.
 *
 *   npm run prepare-platform                       -> uses ../Cairo-Code-Platform
 *   npm run prepare-platform -- /path/to/platform  -> another folder
 *
 * Big folders the playground doesn't need at run time are left out.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const source = path.resolve(process.argv[2] || process.env.CAIRO_PLATFORM_SOURCE || path.join(__dirname, '..', '..', 'Cairo-Code-Platform'));
const target = path.join(__dirname, '..', 'platform');

// Top-level folders and files that are not part of the running playground.
const SKIP_TOP = new Set(['.git', '.github', 'tools', 'TclHTTPD', 'docs', 'node_modules', 'debug.log', 'sync.ffs_db', 'CLAUDE.md']);
// Skipped anywhere.
const SKIP_ANY = new Set(['.DS_Store', 'Thumbs.db', '.gitignore', '.gitattributes']);

if (!fs.existsSync(path.join(source, 'index.html'))) {
    console.error('Cairo Coding Playground not found in ' + source + '\nGive its folder: npm run prepare-platform -- /path/to/Cairo-Code-Platform');
    process.exit(1);
}

let files = 0, bytes = 0;
function copy(from, to, top) {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (SKIP_ANY.has(entry.name) || (top && SKIP_TOP.has(entry.name))) continue;
        const a = path.join(from, entry.name), b = path.join(to, entry.name);
        if (entry.isDirectory()) copy(a, b, false);
        else if (entry.isFile()) { fs.copyFileSync(a, b); files++; bytes += fs.statSync(a).size; }
    }
}

fs.rmSync(target, { recursive: true, force: true });
copy(source, target, true);
fs.writeFileSync(path.join(target, 'OFFLINE_COPY.txt'),
    'Offline copy of the Cairo Coding Playground, made by scripts/prepare-platform.js.\nDo not edit here: change the Cairo-Code-Platform repository instead.\n');
console.log('Copied ' + files + ' files (' + (bytes / 1048576).toFixed(1) + ' MB) from ' + source + ' to ' + target);
