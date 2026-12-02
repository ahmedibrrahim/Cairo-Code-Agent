/**
 * Runs after electron-builder has put the app together, before the installer is made.
 *
 * 1. Electron "fuses": switches built into the app that turn off features an
 *    attacker could misuse (running the app as plain Node.js, NODE_OPTIONS,
 *    debugging flags, loading code from outside app.asar).
 * 2. macOS: an "ad-hoc" signature. Without any signature, Apple Silicon Macs
 *    say the app "is damaged". With it they show the normal "unidentified
 *    developer" message, which the learner can approve in
 *    System Settings > Privacy & Security > Open Anyway.
 *    This must come after the fuses, because changing them changes the app.
 */
'use strict';

const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
    const isMac = context.electronPlatformName === 'darwin';

    const fuses = await context.packager.generateFuseConfig({
        runAsNode: false,                                   // ELECTRON_RUN_AS_NODE is ignored
        enableNodeOptionsEnvironmentVariable: false,        // NODE_OPTIONS is ignored
        enableNodeCliInspectArguments: false,               // --inspect and friends are ignored
        onlyLoadAppFromAsar: true,                          // only the app's own packed code runs
        enableEmbeddedAsarIntegrityValidation: isMac,       // macOS checks app.asar wasn't changed
        enableCookieEncryption: true,
        grantFileProtocolExtraPrivileges: false             // the app doesn't use file:// pages
    });
    await context.packager.addElectronFuses(context, fuses);
    console.log('  • Electron fuses set');

    if (isMac) {
        const appPath = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app');
        console.log('  • ad-hoc signing ' + appPath);
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
        execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
    }
};
