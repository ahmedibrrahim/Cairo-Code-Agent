/**
 * Cairo Code Agent - the app's private web address
 *
 * The app's own pages are served from "cairo-app://", an address only this app
 * can use:
 *   cairo-app://playground/  the offline Cairo Coding Playground
 *   cairo-app://ui/          the setup and Help & About windows
 *
 * Why not http://127.0.0.1:<port>? The playground saves your blocks in the
 * browser storage of its address. With a fixed address, saved work stays put
 * even when the agent has to use a different port.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { protocol, net } = require('electron');
const config = require('./config');
const paths = require('./paths');

// Content Security Policy: what the pages may load and where they may connect.
// They may talk only to the app's own pages and the agent on this computer.
const CSP_PLAYGROUND = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' http://127.0.0.1:*",   // the playground's own scripts; the monitor script from the agent
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data:",
    "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-src 'none'"
].join('; ');

const CSP_UI = "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/** Call before the app is ready. */
function registerScheme() {
    protocol.registerSchemesAsPrivileged([{
        scheme: config.APP_SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
    }]);
}

/** Call once the app is ready. */
function handleScheme() {
    const roots = {
        playground: () => paths.platformDir(),
        ui: () => path.join(__dirname, 'ui')
    };
    protocol.handle(config.APP_SCHEME, async request => {
        const url = new URL(request.url);
        const rootFn = roots[url.hostname];
        const root = rootFn && rootFn();
        if (!root) return new Response('Not found', { status: 404 });

        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
        // Never serve anything outside the page's own folder.
        if (file !== root && !file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('Not found', { status: 404 });

        const res = await net.fetch(pathToFileURL(file).toString());
        const headers = new Headers(res.headers);
        headers.set('Content-Security-Policy', url.hostname === 'playground' ? CSP_PLAYGROUND : CSP_UI);
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Cache-Control', 'no-cache');
        return new Response(res.body, { status: res.status, headers });
    });
}

const PLAYGROUND_URL = config.APP_ORIGIN + '/';
const uiUrl = page => config.APP_SCHEME + '://ui/' + page;

module.exports = { registerScheme, handleScheme, PLAYGROUND_URL, uiUrl };
