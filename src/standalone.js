/**
 * Cairo Code Agent without the desktop app (for developers):
 *   npm run server
 * Uses the same private data folder as the app (see defaultDataRoot in paths.js),
 * or the folder in the CAIRO_DATA_DIR environment variable.
 */
'use strict';

const { Toolchain } = require('./toolchain');
const { createServer } = require('./server');
const { createLog } = require('./log');
const paths = require('./paths');
const processes = require('./processes');

async function main() {
    const dirs = paths.dataDirs();
    const log = createLog(dirs.logs);
    processes.init(require('path').join(dirs.root, 'running.json'), log);
    const toolchain = new Toolchain({ dataRoot: dirs.root, log });
    toolchain.on('line', line => console.log('  ' + line));
    // Behind a proxy? Set HTTPS_PROXY=http://proxy:port before "npm run server".
    toolchain.setProxy(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || null);

    const server = createServer({ toolchain, log });
    const port = await server.listen();
    console.log('\nCairo Code Agent: http://127.0.0.1:' + port + '/\n');

    if (!(await toolchain.check())) {
        if (toolchain.status.state === 'error') return log.error(toolchain.status.error);
        log.info('Installing the tools (first run only)…');
        await toolchain.install();
    }
    log.info('Tools:', toolchain.status.label, toolchain.status.error || '');

    const quit = async () => { await server.close(); processes.stopAll(); process.exit(0); };
    process.on('SIGINT', quit);
    process.on('SIGTERM', quit);
}

main().catch(e => { console.error(e); process.exit(1); });
