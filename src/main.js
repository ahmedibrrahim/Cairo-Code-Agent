/**
 * Cairo Code Agent - the desktop app (Electron)
 * Make Some Stuff (makesomestuff.org)
 *
 * - Starts the local agent server (src/server.js).
 * - On first run, installs the board tools and shows the progress.
 * - Opens the offline Cairo Coding Playground in its own window, only when
 *   the learner chooses "Open Offline Cairo Coding Playground" from a menu.
 * - Lives in the system tray / menu bar, so the online playground can use it too.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, dialog, Notification, net, session } = require('electron');
const settingsStore = require('./settings');
const processes = require('./processes');
const appProtocol = require('./app-protocol');
const config = require('./config');
const { Toolchain } = require('./toolchain');
const { createServer } = require('./server');
const { createLog } = require('./log');
const paths = require('./paths');

const ASSETS = path.join(__dirname, '..', 'assets');
const isMac = process.platform === 'darwin';
const REPO = 'https://github.com/ahmedibrrahim/Cairo-Code-Agent';

// Security: the installed app refuses debugging switches that would let another
// program take control of it.
if (app.isPackaged && process.argv.some(a => /^--(remote-debugging|inspect|js-flags|remote-allow-origins)/.test(a))) {
    app.exit(1);
}

// Every page runs in a sandbox, and the app's pages use a private address.
app.enableSandbox();
appProtocol.registerScheme();

if (!app.requestSingleInstanceLock()) {
    app.quit();                       // already running: the other copy opens its window
} else {
    start();
}

function start() {
    let dirs, log, toolchain, server, tray = null;
    let playgroundWin = null, setupWin = null, aboutWin = null, networkWin = null;
    let settings = null;
    let quitting = false;
    let updateInfo = null;

    app.setAppUserModelId('org.makesomestuff.cairocodeagent');     // Windows notifications and taskbar

    // Starting the app again (or clicking its Dock icon) shows the Help & About
    // window, which has the buttons to open the offline or online playground.
    // The offline playground itself opens only from a menu or that button.
    app.on('second-instance', () => showSomething());
    app.on('activate', () => showSomething());                 // macOS: clicking the Dock icon
    app.on('window-all-closed', () => { /* keep running in the tray */ });
    app.on('before-quit', () => { quitting = true; });
    app.on('will-quit', async e => {
        if (server) {
            e.preventDefault();
            const s = server; server = null;
            try { await s.close(); } catch (err) { /* quitting anyway */ }
            processes.stopAll();              // nothing keeps running after the app
            app.quit();
        }
    });

    // Every page the app opens is locked down: no Node.js, no new windows, no navigation away.
    app.on('web-contents-created', (event, contents) => {
        contents.setWindowOpenHandler(({ url }) => {
            if (/^https?:\/\//.test(url)) shell.openExternal(url);
            return { action: 'deny' };
        });
        contents.on('will-navigate', (e, url) => {
            if (!isOwnPage(url)) {
                e.preventDefault();
                if (/^https?:\/\//.test(url)) shell.openExternal(url);
            }
        });
        contents.on('will-attach-webview', e => e.preventDefault());
    });

    function isOwnPage(url) {
        return url.startsWith(config.APP_SCHEME + '://');
    }
    app.whenReady().then(async () => {
        dirs = paths.dataDirs();          // tools live in a simple path (see paths.js); Electron keeps its own files in userData
        log = createLog(dirs.logs);
        log.info('Starting', config.APP_NAME, config.VERSION, process.platform, process.arch);
        // Stops anything left running if the app was force-quit last time (for example a serial monitor holding the port).
        processes.init(path.join(dirs.root, 'running.json'), log);
        buildMenu();

        if (isMac && app.dock) app.dock.setIcon(path.join(ASSETS, 'icon.png'));

        // Allow only copy/paste for our pages; refuse camera, microphone, location, etc.
        // Our own pages may copy to the clipboard and reach the agent on this computer
        // ("local network access"). Everything else (camera, microphone, location,
        // notifications from pages...) is refused, and other sites get nothing.
        const allowed = new Set(['clipboard-sanitized-write', 'local-network-access', 'loopback-network', 'local-network']);
        const ours = u => typeof u === 'string' && u.startsWith(config.APP_SCHEME + '://');
        session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) =>
            cb(allowed.has(permission) && ours((details && details.requestingUrl) || wc.getURL())));
        session.defaultSession.setPermissionCheckHandler((wc, permission, origin) =>
            allowed.has(permission) && ours(origin || (wc && wc.getURL())));
        appProtocol.handleScheme();

        toolchain = new Toolchain({ dataRoot: dirs.root, log });
        settings = settingsStore.load(dirs.root);
        await applyProxy();
        toolchain.on('status', s => { sendSetup('status', s); updateTray(); });
        toolchain.on('line', l => sendSetup('line', l));

        server = createServer({ toolchain, log });
        try {
            await server.listen();
        } catch (e) {
            log.error(e);
            dialog.showErrorBox(config.APP_NAME, 'Cairo Code Agent could not start.\n\n' + e.message);
            app.exit(1);
            return;
        }

        createTray();

        const hidden = process.argv.includes('--hidden') || (isMac && app.getLoginItemSettings().wasOpenedAtLogin);
        const ready = await toolchain.check();
        if (!ready) {
            openSetup();
            const ok = await toolchain.install();
            if (ok) finishSetup();
        } else if (!hidden) {
            notifyRunning();               // no window: the playground opens only from the menu
        }

        checkForUpdate();
    });

    /* ---------------- First-run setup window ---------------- */

    function openSetup() {
        if (setupWin) return setupWin.show();
        setupWin = new BrowserWindow({
            width: 560, height: 520, resizable: false, maximizable: false, fullscreenable: false,
            title: config.APP_NAME + ' - Setup', icon: path.join(ASSETS, 'icon.png'), show: false,
            webPreferences: { preload: path.join(__dirname, 'ui', 'preload-setup.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
        });
        if (!isMac) setupWin.removeMenu();
        setupWin.loadURL(appProtocol.uiUrl('setup.html'));
        setupWin.once('ready-to-show', () => setupWin.show());
        setupWin.on('closed', () => { setupWin = null; });
    }

    function sendSetup(channel, data) {
        if (setupWin && !setupWin.isDestroyed()) setupWin.webContents.send('setup:' + channel, data);
    }

    // The setup window stays open and shows "All set" with buttons to open the
    // offline or online playground, so the learner chooses what happens next.
    function finishSetup() {
        if (setupWin) { setupWin.show(); setupWin.focus(); }
        else notifyRunning();
    }

    ipcMain.handle('setup:get', () => ({ status: toolchain.status, version: config.VERSION, cores: config.TOOLCHAIN.cores }));
    ipcMain.handle('setup:retry', async () => { if (await toolchain.install()) finishSetup(); });
    ipcMain.handle('setup:logs', () => shell.openPath(dirs.logs));
    ipcMain.handle('setup:network', () => openNetwork());
    ipcMain.handle('setup:open', (e, what) => {
        if (what === 'playground') { openPlayground(); if (setupWin) setupWin.close(); }
        else if (what === 'online') shell.openExternal(config.ONLINE_PLAYGROUND_URL);
        else if (setupWin) setupWin.close();
    });

    /* ---------------- Proxy (schools and offices) ---------------- */
    // "auto" asks the computer which proxy to use (its settings or a PAC file),
    // "manual" uses the address typed in Network Settings, "none" connects directly.
    // The answer goes to arduino-cli (downloads) and to the app's own requests.

    async function applyProxy() {
        const p = settings.proxy;
        let url = null;
        try {
            if (p.mode === 'manual') {
                url = settingsStore.cleanProxyUrl(p.url);
                await session.defaultSession.setProxy(url ? { proxyRules: url.replace(/^(https?|socks5):\/\/([^@]*@)?/, '$1://'), proxyBypassRules: '<local>' } : { mode: 'direct' });
            } else if (p.mode === 'none') {
                await session.defaultSession.setProxy({ mode: 'direct' });
            } else {
                await session.defaultSession.setProxy({ mode: 'system' });
                url = settingsStore.fromPacResult(await session.defaultSession.resolveProxy('https://downloads.arduino.cc/'));
            }
        } catch (e) {
            log.warn('Could not read the proxy settings:', e.message);
        }
        toolchain.setProxy(url);
        log.info('Network: ' + (url ? 'using a proxy (' + url.replace(/\/\/[^@]*@/, '//***@') + ')' : 'direct connection') + ', mode ' + p.mode);
        return url;
    }

    function openNetwork() {
        if (networkWin) { networkWin.show(); networkWin.focus(); return; }
        networkWin = new BrowserWindow({
            width: 520, height: 590, resizable: false, maximizable: false, fullscreenable: false,
            title: 'Network Settings', icon: path.join(ASSETS, 'icon.png'), show: false, backgroundColor: '#F3F8F8',
            webPreferences: { preload: path.join(__dirname, 'ui', 'preload-network.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
        });
        if (!isMac) networkWin.removeMenu();
        networkWin.loadURL(appProtocol.uiUrl('network.html'));
        networkWin.once('ready-to-show', () => networkWin.show());
        networkWin.on('closed', () => { networkWin = null; });
    }

    ipcMain.handle('network:get', async () => {
        let detected = null;
        try { detected = settingsStore.fromPacResult(await session.defaultSession.resolveProxy('https://downloads.arduino.cc/')); } catch (e) { /* ignore */ }
        return { proxy: settings.proxy, inUse: toolchain.proxy ? toolchain.proxy.replace(/\/\/[^@]*@/, '//***@') : null, detected: settings.proxy.mode === 'auto' ? detected : undefined };
    });
    ipcMain.handle('network:save', async (e, proxy) => {
        const mode = ['auto', 'manual', 'none'].includes(proxy && proxy.mode) ? proxy.mode : 'auto';
        const url = mode === 'manual' ? settingsStore.cleanProxyUrl(proxy.url) : '';
        if (mode === 'manual' && !url) return { ok: false, error: 'That proxy address doesn\u2019t look right. Example: http://proxy.school.edu:8080' };
        settings.proxy = { mode, url: url || '' };
        settingsStore.save(dirs.root, settings);
        await applyProxy();
        return { ok: true };
    });
    ipcMain.handle('network:test', async () => {
        // Tries the two places the board tools come from.
        const sites = ['https://downloads.arduino.cc/packages/package_index.json', 'https://espressif.github.io/arduino-esp32/package_esp32_index.json'];
        const results = [];
        for (const site of sites) {
            try {
                const r = await net.fetch(site, { method: 'HEAD', cache: 'no-store' });
                results.push({ site: new URL(site).hostname, ok: r.ok, status: r.status });
            } catch (err) {
                results.push({ site: new URL(site).hostname, ok: false, error: err.message });
            }
        }
        return results;
    });

    /* ---------------- The offline playground window ---------------- */

    function openPlayground() {
        if (!server || !server.port) return;
        if (!toolchain.ready && toolchain.status.state !== 'checking') return openSetup();
        if (playgroundWin) {
            if (playgroundWin.isMinimized()) playgroundWin.restore();
            playgroundWin.show();
            playgroundWin.focus();
            return;
        }
        playgroundWin = new BrowserWindow({
            width: 1366, height: 860, minWidth: 900, minHeight: 600,
            title: 'Cairo Coding Playground', icon: path.join(ASSETS, 'icon.png'), show: false,
            backgroundColor: '#ffffff',
            webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
        });
        playgroundWin.loadURL(appProtocol.PLAYGROUND_URL);
        playgroundWin.once('ready-to-show', () => { playgroundWin.maximize(); playgroundWin.show(); });
        playgroundWin.on('close', e => {
            // Closing the window keeps the agent running for the online playground.
            if (!quitting) { e.preventDefault(); playgroundWin.hide(); notifyStillRunning(); }
        });
        playgroundWin.on('closed', () => { playgroundWin = null; });
    }

    /** Something visible when the app is started again: setup if it isn't finished, otherwise Help & About. */
    function showSomething() {
        if (!toolchain || !server) return;
        if (setupWin) { setupWin.show(); setupWin.focus(); return; }
        if (!toolchain.ready && toolchain.status.state !== 'checking') return openSetup();
        if (playgroundWin && playgroundWin.isVisible()) { playgroundWin.focus(); return; }
        openAbout();
    }

    /** Tells the learner the agent started (it has no window of its own). */
    function notifyRunning() {
        if (!Notification.isSupported()) return;
        new Notification({
            title: config.APP_NAME + ' is running',
            body: 'Use its icon in the ' + (isMac ? 'menu bar' : 'system tray') + ' to open the offline playground, or go to code.makesomestuff.org.',
            icon: path.join(ASSETS, 'icon.png')
        }).show();
    }

    let toldRunning = false;
    function notifyStillRunning() {
        if (toldRunning || !Notification.isSupported()) return;
        toldRunning = true;
        new Notification({
            title: config.APP_NAME + ' is still running',
            body: 'It keeps working for the online playground. Use its icon in the ' + (isMac ? 'menu bar' : 'system tray') + ' to open the playground or quit.',
            icon: path.join(ASSETS, 'icon.png')
        }).show();
    }

    /* ---------------- Tray / menu bar ---------------- */

    function createTray() {
        let image;
        if (isMac) {
            image = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
            image.setTemplateImage(true);
        } else {
            image = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
        }
        tray = new Tray(image);
        tray.setToolTip(config.APP_NAME);
        if (!isMac) tray.on('click', () => tray.popUpContextMenu());     // shows the menu; nothing opens by itself
        updateTray();
    }

    function statusText() {
        const s = toolchain ? toolchain.status : { state: 'checking' };
        if (s.state === 'ready') return 'Ready on port ' + server.port;
        if (s.state === 'installing') return 'Installing tools (' + s.step + ' of ' + s.total + ')…';
        if (s.state === 'error') return 'Setup problem - choose Repair Tools to retry';
        return 'Checking tools…';
    }

    function updateTray() {
        if (!tray) return;
        const login = app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
        const items = [
            { label: config.APP_NAME + ' ' + config.VERSION + ' (Beta)', enabled: false },
            { label: statusText(), enabled: false },
            { type: 'separator' },
            { label: 'Open Offline Cairo Coding Playground', click: () => openPlayground() },
            { label: 'Open Online Playground in Browser', click: () => shell.openExternal(config.ONLINE_PLAYGROUND_URL) },
            { label: 'Help & About…', click: () => openAbout() },
            { type: 'separator' },
            { label: 'Start at Login', type: 'checkbox', checked: login, click: item => setStartAtLogin(item.checked) },
            { label: 'Repair Tools…', click: () => repairTools() },
            { label: 'Network Settings…', click: () => openNetwork() },
            { label: 'Open Logs Folder', click: () => shell.openPath(dirs.logs) }
        ];
        if (updateInfo) items.splice(3, 0, { label: 'Download version ' + updateInfo.version + '…', click: () => shell.openExternal(updateInfo.url) }, { type: 'separator' });
        items.push({ type: 'separator' }, { label: 'Quit ' + config.APP_NAME, click: () => { quitting = true; app.quit(); } });
        tray.setContextMenu(Menu.buildFromTemplate(items));
        tray.setToolTip(config.APP_NAME + ' - ' + statusText());
    }

    function setStartAtLogin(on) {
        app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true, args: ['--hidden'] });
        updateTray();
        buildMenu();
    }

    function startsAtLogin() {
        return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
    }

    /* ---------------- The app menu ---------------- */

    function buildMenu() {
        const login = { label: 'Start at Login', type: 'checkbox', checked: startsAtLogin(), click: item => setStartAtLogin(item.checked) };
        const updates = { label: 'Check for Updates…', click: () => checkForUpdate(true) };
        const about = { label: 'About ' + config.APP_NAME, click: () => openAbout() };
        const template = [];
        if (isMac) {
            template.push({
                label: config.APP_NAME,
                submenu: [about, updates, { type: 'separator' }, login, { type: 'separator' },
                    { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
                    { type: 'separator' }, { label: 'Quit ' + config.APP_NAME, accelerator: 'Cmd+Q', click: () => { quitting = true; app.quit(); } }]
            });
        }
        template.push({
            label: 'File',
            submenu: [
                { label: 'Open Offline Cairo Coding Playground', accelerator: 'CmdOrCtrl+Shift+P', click: () => openPlayground() },
                { label: 'Open Online Playground in Browser', click: () => shell.openExternal(config.ONLINE_PLAYGROUND_URL) },
                { type: 'separator' },
                { role: 'close', label: 'Close Window' },
                ...(isMac ? [] : [{ type: 'separator' }, { label: 'Quit', accelerator: 'Ctrl+Q', click: () => { quitting = true; app.quit(); } }])
            ]
        });
        template.push({ role: 'editMenu' });           // copy, paste, undo: needed for keyboard shortcuts on macOS
        template.push({
            label: 'View',
            submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
                { type: 'separator' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }]
        });
        template.push({
            label: 'Tools',
            submenu: [
                { label: 'Repair Tools…', click: () => repairTools() },
                { label: 'Network Settings…', click: () => openNetwork() },
                { label: 'Open Logs Folder', click: () => shell.openPath(dirs.logs) },
                { label: 'Open Tools Folder', click: () => shell.openPath(dirs.root) },
                ...(isMac ? [] : [{ type: 'separator' }, login])
            ]
        });
        template.push({ role: 'windowMenu' });
        template.push({
            role: 'help',
            submenu: [
                { label: config.APP_NAME + ' Help', accelerator: isMac ? 'Cmd+?' : 'F1', click: () => openAbout() },
                { label: 'User Guide', click: () => shell.openExternal(REPO + '#everyday-use') },
                { label: 'Troubleshooting', click: () => shell.openExternal(REPO + '#troubleshooting') },
                { type: 'separator' },
                { label: 'Visit makesomestuff.org', click: () => shell.openExternal('https://makesomestuff.org') },
                { label: 'Report a Problem…', click: () => shell.openExternal(REPO + '/issues') },
                { label: 'Source Code', click: () => shell.openExternal(REPO) },
                ...(isMac ? [] : [{ type: 'separator' }, updates, about])
            ]
        });
        Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    }

    /* ---------------- Help & About window ---------------- */

    function openAbout() {
        if (aboutWin) { aboutWin.show(); aboutWin.focus(); return; }
        aboutWin = new BrowserWindow({
            width: 680, height: 760, minWidth: 520, minHeight: 480, maximizable: false, fullscreenable: false,
            title: 'About ' + config.APP_NAME, icon: path.join(ASSETS, 'icon.png'), show: false, backgroundColor: '#F3F8F8',
            webPreferences: { preload: path.join(__dirname, 'ui', 'preload-about.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
        });
        if (!isMac) aboutWin.removeMenu();
        aboutWin.loadURL(appProtocol.uiUrl('about.html'));
        aboutWin.once('ready-to-show', () => aboutWin.show());
        aboutWin.on('closed', () => { aboutWin = null; });
    }

    function libraryVersions() {
        const dir = paths.librariesDir();
        try {
            return fs.readdirSync(dir).map(name => {
                let version = '';
                try { version = (fs.readFileSync(path.join(dir, name, 'library.properties'), 'utf8').match(/^version=(.*)$/m) || [])[1] || ''; } catch (e) { /* no file */ }
                return { name, version: version.trim() };
            }).filter(l => !l.name.startsWith('.'));
        } catch (e) { return []; }
    }

    ipcMain.handle('about:get', () => ({
        name: config.APP_NAME,
        version: config.VERSION,
        port: server ? server.port : null,
        status: toolchain ? toolchain.status : null,
        arduinoCli: config.TOOLCHAIN.arduinoCliVersion,
        cores: config.TOOLCHAIN.cores,
        libraries: libraryVersions(),
        dataFolder: dirs ? dirs.root : '',
        update: updateInfo,
        platform: process.platform + ' ' + process.arch
    }));
    ipcMain.handle('about:open', (e, what) => {
        if (what === 'playground') return openPlayground();
        if (what === 'online') return shell.openExternal(config.ONLINE_PLAYGROUND_URL);
        if (what === 'logs') return shell.openPath(dirs.logs);
        if (what === 'tools') return shell.openPath(dirs.root);
        if (what === 'updates') return checkForUpdate(true);
    });

    async function repairTools() {
        const r = await dialog.showMessageBox({
            type: 'question', buttons: ['Repair', 'Cancel'], defaultId: 0, cancelId: 1,
            message: 'Repair the Cairo tools?',
            detail: 'Cairo Code Agent will check and download the board tools again. This needs the internet and can take several minutes.'
        });
        if (r.response !== 0) return;
        if (playgroundWin) playgroundWin.hide();
        openSetup();
        if (await toolchain.repair()) finishSetup();
    }

    /* ---------------- New version notice ---------------- */
    // Unsigned apps can't update themselves on macOS, so the app just tells
    // the learner when a new version is out and opens the download page.

    async function checkForUpdate(manual) {
        try {
            // net.fetch uses the computer's (or the app's) proxy settings.
            // The newest published release, pre-releases included (GitHub's "latest" skips them,
            // and every beta version is a pre-release). Drafts are never listed.
            const res = await net.fetch('https://api.github.com/repos/ahmedibrrahim/Cairo-Code-Agent/releases?per_page=10', {
                headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'cairo-code-agent' }
            });
            if (!res.ok) {
                if (manual) dialog.showMessageBox({ type: 'warning', message: 'Could not check for updates', detail: 'Please try again later.' });
                return;
            }
            const list = (await res.json()).filter(r => r && !r.draft && r.tag_name);
            const rel = list.sort((a, b) => (newer(String(a.tag_name).replace(/^v/, ''), String(b.tag_name).replace(/^v/, '')) ? -1 : 1))[0] || {};
            const latest = String(rel.tag_name || '').replace(/^v/, '');
            if (latest && newer(latest, config.VERSION)) {
                updateInfo = { version: latest, url: rel.html_url || config.DOWNLOAD_URL };
                log.info('New version available:', latest);
                updateTray();
                if (manual) {
                    const r = await dialog.showMessageBox({ type: 'info', buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1, message: 'Cairo Code Agent ' + latest + ' is available', detail: 'You have version ' + config.VERSION + '. Download the new version and install it over this one. Your tools stay installed.' });
                    if (r.response === 0) shell.openExternal(updateInfo.url);
                } else if (Notification.isSupported()) {
                    const n = new Notification({ title: 'Cairo Code Agent ' + latest + ' is available', body: 'Click to download the new version.', icon: path.join(ASSETS, 'icon.png') });
                    n.on('click', () => shell.openExternal(updateInfo.url));
                    n.show();
                }
            }
            else if (manual) dialog.showMessageBox({ type: 'info', message: 'You have the latest version', detail: config.APP_NAME + ' ' + config.VERSION + ' is up to date.' });
        } catch (e) {
            // Offline: try next time.
            if (manual) dialog.showMessageBox({ type: 'warning', message: 'Could not check for updates', detail: 'Check your internet connection and try again.' });
        }
    }

    function newer(a, b) {
        const pa = a.split('.').map(n => parseInt(n, 10) || 0), pb = b.split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
        return false;
    }
}
