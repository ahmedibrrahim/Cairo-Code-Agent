/**
 * macOS: give the unsigned app an "ad-hoc" signature (runs after packaging).
 * Without any signature, Apple Silicon Macs say the app "is damaged". With an
 * ad-hoc signature they show the normal "unidentified developer" message, which
 * the learner can approve in System Settings > Privacy & Security > Open Anyway.
 */
'use strict';

const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
    if (context.electronPlatformName !== 'darwin') return;
    const appPath = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app');
    console.log('  • ad-hoc signing ' + appPath);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
};
