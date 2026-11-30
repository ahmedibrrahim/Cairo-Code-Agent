/**
 * Cairo Code Agent - the desktop app (Electron)
 * Make Some Stuff (makesomestuff.org)
 *
 * - Starts the local agent server (src/server.js).
 * - On first run, installs the board tools and shows the progress.
 * - Opens the offline Cairo Coding Playground in its own window.
 * - Lives in the system tray / menu bar, so the online playground can use it too.
 */
'use strict';

const path = require('path');
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, dialog, Notification } = require('electron');
const config = require('./config');
const { Toolchain } = require('./toolchain');
const { createServer } = require('./server');
const { createLog } = require('./log');
const paths = require('./paths');

const ASSETS = path.join(__dirname, '..', 'assets');
const isMac = process.platform === 'darwin';

if (!app.requestSingleInstanceLock()) {
    app.quit();                       // already running: the other copy opens its window
} else {
    start();
}

function start() {
    let dirs, log, toolchain, server, tray = null;
    let playgroundWin = null, setupWin = null;
    let quitting = false;
    let updateInfo = null;

    app.setAppUserModelId('org.makesomestuff.cairocodeagent');     // Windows notifications and taskbar

    app.on('second-instance', () => openPlayground());
    app.on('activate', () => openPlayground());                // macOS: clicking the Dock icon
    app.on('window-all-closed', () => { /* keep running in the tray */ });
    app.on('before-quit', () => { quitting = true; });
    app.on('will-quit', async e => {
        if (server) {
            e.preventDefault();
            const s = server; server = null;
            try { await s.close(); } catch (err) { /* quitting anyway */ }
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
        if (url.startsWith('file://')) return url.includes('/src/ui/');
        return server && server.port && (url.startsWith('http://127.0.0.1:' + server.port + '/'));
    }

    app.whenReady().then(async () => {
        dirs = paths.dataDirs();          // tools live in a simple path (see paths.js); Electron keeps its own files in userData
        log = createLog(dirs.logs);
        log.info('Starting', config.APP_NAME, config.VERSION, process.platform, process.arch);

        if (isMac && app.dock) app.dock.setIcon(path.join(ASSETS, 'icon.png'));

        // Allow only copy/paste for our pages; refuse camera, microphone, location, etc.
        const { session } = require('electron');
        session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'));

        toolchain = new Toolchain({ dataRoot: dirs.root, log });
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
            openPlayground();
        }

        checkForUpdate();
    });

    /* ---------------- First-run setup window ---------------- */

    function openSetup() {
        if (setupWin) return setupWin.show();
        setupWin = new BrowserWindow({
            width: 560, height: 520, resizable: false, maximizable: false, fullscreenable: false,
            title: config.APP_NAME + ' - Setup', icon: path.join(ASSETS, 'icon.png'), show: false,
            autoHideMenuBar: true,
            webPreferences: { preload: path.join(__dirname, 'ui', 'preload-setup.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
        });
        setupWin.loadFile(path.join(__dirname, 'ui', 'setup.html'));
        setupWin.once('ready-to-show', () => setupWin.show());
        setupWin.on('closed', () => { setupWin = null; });
    }

    function sendSetup(channel, data) {
        if (setupWin && !setupWin.isDestroyed()) setupWin.webContents.send('setup:' + channel, data);
    }

    function finishSetup() {
        openPlayground();
        if (setupWin) setTimeout(() => setupWin && setupWin.close(), 1200);
    }

    ipcMain.handle('setup:get', () => ({ status: toolchain.status, version: config.VERSION, cores: config.TOOLCHAIN.cores }));
    ipcMain.handle('setup:retry', async () => { if (await toolchain.install()) finishSetup(); });
    ipcMain.handle('setup:logs', () => shell.openPath(dirs.logs));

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
            autoHideMenuBar: true, backgroundColor: '#ffffff',
            webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
        });
        playgroundWin.loadURL('http://127.0.0.1:' + server.port + '/');
        playgroundWin.once('ready-to-show', () => { playgroundWin.maximize(); playgroundWin.show(); });
        playgroundWin.on('close', e => {
            // Closing the window keeps the agent running for the online playground.
            if (!quitting) { e.preventDefault(); playgroundWin.hide(); notifyStillRunning(); }
        });
        playgroundWin.on('closed', () => { playgroundWin = null; });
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
        if (!isMac) tray.on('click', () => openPlayground());
        updateTray();
    }

    function statusText() {
        const s = toolchain ? toolchain.status : { state: 'checking' };
        if (s.state === 'ready') return 'Ready on port ' + server.port;
        if (s.state === 'installing') return 'Installing tools (' + s.step + ' of ' + s.total + ')…';
        if (s.state === 'error') return 'Setup problem - open the playground to retry';
        return 'Checking tools…';
    }

    function updateTray() {
        if (!tray) return;
        const login = app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
        const items = [
            { label: config.APP_NAME + ' ' + config.VERSION, enabled: false },
            { label: statusText(), enabled: false },
            { type: 'separator' },
            { label: 'Open Cairo Coding Playground', click: () => openPlayground() },
            { label: 'Open Online Playground in Browser', click: () => shell.openExternal(config.ONLINE_PLAYGROUND_URL) },
            { type: 'separator' },
            { label: 'Start at Login', type: 'checkbox', checked: login, click: item => setStartAtLogin(item.checked) },
            { label: 'Repair Tools…', click: () => repairTools() },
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
    }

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

    async function checkForUpdate() {
        try {
            const res = await fetch('https://api.github.com/repos/ahmedibrrahim/Cairo-Code-Agent/releases/latest', {
                headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'cairo-code-agent' }
            });
            if (!res.ok) return;
            const rel = await res.json();
            const latest = String(rel.tag_name || '').replace(/^v/, '');
            if (latest && newer(latest, config.VERSION)) {
                updateInfo = { version: latest, url: rel.html_url || config.DOWNLOAD_URL };
                log.info('New version available:', latest);
                updateTray();
                if (Notification.isSupported()) {
                    const n = new Notification({ title: 'Cairo Code Agent ' + latest + ' is available', body: 'Click to download the new version.', icon: path.join(ASSETS, 'icon.png') });
                    n.on('click', () => shell.openExternal(updateInfo.url));
                    n.show();
                }
            }
        } catch (e) { /* offline: try next time */ }
    }

    function newer(a, b) {
        const pa = a.split('.').map(n => parseInt(n, 10) || 0), pb = b.split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
        return false;
    }
}
