/**
 * Downloads the official arduino-cli for one computer type into bin/<os>-<arch>/
 * and checks it against Arduino's published SHA-256 checksums.
 *
 *   npm run fetch-cli                      -> this computer
 *   npm run fetch-cli -- mac arm64         -> another one (mac|win|linux, x64|arm64)
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { TOOLCHAIN } = require('../src/config');

const VERSION = TOOLCHAIN.arduinoCliVersion;
const BASE = 'https://github.com/arduino/arduino-cli/releases/download/v' + VERSION + '/';

const ASSETS = {
    'mac-arm64': 'macOS_ARM64.tar.gz',
    'mac-x64': 'macOS_64bit.tar.gz',
    'win-x64': 'Windows_64bit.zip',
    'linux-x64': 'Linux_64bit.tar.gz',
    'linux-arm64': 'Linux_ARM64.tar.gz'
};

const osArg = process.argv[2] || ({ darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform]);
const archArg = process.argv[3] || process.arch;
const key = osArg + '-' + archArg;
if (!ASSETS[key]) {
    console.error('Not supported: ' + key + '. Use one of: ' + Object.keys(ASSETS).join(', '));
    process.exit(1);
}

async function download(url) {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error('Download failed (' + res.status + '): ' + url);
    return Buffer.from(await res.arrayBuffer());
}

async function main() {
    const asset = 'arduino-cli_' + VERSION + '_' + ASSETS[key];
    const outDir = path.join(__dirname, '..', 'bin', key);
    const exe = osArg === 'win' ? 'arduino-cli.exe' : 'arduino-cli';
    const target = path.join(outDir, exe);
    const stamp = path.join(outDir, 'VERSION');

    if (fs.existsSync(target) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === VERSION) {
        console.log('arduino-cli ' + VERSION + ' for ' + key + ' is already in ' + outDir);
        return;
    }

    console.log('Downloading ' + asset + ' …');
    const sums = (await download(BASE + VERSION + '-checksums.txt')).toString();
    const line = sums.split('\n').find(l => l.trim().endsWith(asset));
    if (!line) throw new Error('No checksum published for ' + asset);
    const expected = line.trim().split(/\s+/)[0].toLowerCase();

    const archive = await download(BASE + asset);
    const actual = crypto.createHash('sha256').update(archive).digest('hex');
    if (actual !== expected) throw new Error('Checksum mismatch for ' + asset + '\n expected ' + expected + '\n got      ' + actual);
    console.log('Checksum OK (' + actual.slice(0, 16) + '…)');

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cairo-cli-'));
    const archivePath = path.join(tmp, asset);
    fs.writeFileSync(archivePath, archive);
    extract(archivePath, tmp);

    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    fs.copyFileSync(path.join(tmp, exe), target);
    if (fs.existsSync(path.join(tmp, 'LICENSE.txt'))) fs.copyFileSync(path.join(tmp, 'LICENSE.txt'), path.join(outDir, 'arduino-cli-LICENSE.txt'));
    if (osArg !== 'win') fs.chmodSync(target, 0o755);
    fs.writeFileSync(stamp, VERSION + '\n');
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('arduino-cli ' + VERSION + ' saved to ' + target);
}

main().catch(e => { console.error(e.message); process.exit(1); });

/**
 * Opens a .zip or .tar.gz into a folder.
 * On Windows we call Windows' own tar (C:\Windows\System32\tar.exe) by its full
 * path: when the build runs in Git Bash (as on GitHub Actions), plain "tar" is
 * Git's GNU tar, which reads "C:\..." as a network address and fails with
 * "Cannot connect to C: resolve failed". If Windows' tar is missing, PowerShell
 * opens the .zip instead.
 */
function extract(archivePath, dir) {
    if (process.platform === 'win32') {
        const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
        if (fs.existsSync(winTar)) return execFileSync(winTar, ['-xf', archivePath, '-C', dir], { stdio: 'inherit' });
        return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            'Expand-Archive -LiteralPath $env:CAIRO_ZIP -DestinationPath $env:CAIRO_DIR -Force'],
            { stdio: 'inherit', env: Object.assign({}, process.env, { CAIRO_ZIP: archivePath, CAIRO_DIR: dir }) });
    }
    if (archivePath.endsWith('.zip')) return execFileSync('unzip', ['-q', '-o', archivePath, '-d', dir], { stdio: 'inherit' });
    return execFileSync('tar', ['-xf', archivePath, '-C', dir], { stdio: 'inherit' });
}
