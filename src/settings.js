/**
 * Cairo Code Agent - small saved settings (settings.json in the tools folder)
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
    proxy: { mode: 'auto', url: '' }      // auto = use the computer's settings; manual = url; none = direct
};

function load(dir) {
    try {
        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
        return Object.assign({}, DEFAULTS, saved, { proxy: Object.assign({}, DEFAULTS.proxy, saved.proxy) });
    } catch (e) {
        return JSON.parse(JSON.stringify(DEFAULTS));
    }
}

function save(dir, settings) {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 2));
}

/** Checks a proxy address typed by the user. Returns a clean URL or null. */
function cleanProxyUrl(text) {
    let t = String(text || '').trim();
    if (!t) return null;
    if (!/^[a-z0-9]+:\/\//i.test(t)) t = 'http://' + t;          // "proxy:8080" means http://proxy:8080
    try {
        const u = new URL(t);
        if (!['http:', 'https:', 'socks5:'].includes(u.protocol) || !u.hostname) return null;
        return u.toString().replace(/\/$/, '');
    } catch (e) {
        return null;
    }
}

/**
 * Turns the browser's proxy answer ("PROXY host:port; DIRECT") into a URL
 * arduino-cli understands, or null for a direct connection.
 */
function fromPacResult(result) {
    for (const part of String(result || '').split(';')) {
        const [kind, hostPort] = part.trim().split(/\s+/);
        if (!kind || kind.toUpperCase() === 'DIRECT' || !hostPort) continue;
        const scheme = { PROXY: 'http', HTTP: 'http', HTTPS: 'https', SOCKS: 'socks5', SOCKS5: 'socks5' }[kind.toUpperCase()];
        if (scheme) return scheme + '://' + hostPort;
    }
    return null;
}

module.exports = { load, save, cleanProxyUrl, fromPacResult };
