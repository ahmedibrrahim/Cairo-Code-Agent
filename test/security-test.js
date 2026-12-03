/**
 * Checks the agent's safety rules without any board connected:
 *   npm test
 * Starts a private copy of the server in a temporary folder.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { io: ioClient } = require('socket.io-client');
const { Toolchain } = require('../src/toolchain');
const { createServer } = require('../src/server');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cairo-test-'));
const platform = path.join(tmp, 'platform');
fs.mkdirSync(platform);
fs.writeFileSync(path.join(platform, 'index.html'), '<h1>offline playground</h1>');
process.env.CAIRO_PLATFORM_DIR = platform;

const quiet = { info() { }, warn() { }, error() { } };
let port;

function request({ method = 'GET', url, headers = {}, body }) {
    return new Promise((resolve, reject) => {
        const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
        const h = Object.assign({ Host: '127.0.0.1:' + port }, headers);
        if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = data.length; }
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: h }, res => {
            let text = '';
            res.on('data', d => text += d);
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

const results = [];
async function check(name, fn) {
    try { await fn(); results.push(['PASS', name]); }
    catch (e) { results.push(['FAIL', name + ' -> ' + e.message]); }
}

function socketConnects(origin) {
    return new Promise(resolve => {
        const s = ioClient('http://127.0.0.1:' + port, { transports: ['polling'], extraHeaders: origin ? { Origin: origin } : {}, reconnection: false, timeout: 3000 });
        s.on('connect', () => { s.close(); resolve(true); });
        s.on('connect_error', () => { s.close(); resolve(false); });
    });
}

async function main() {
    const toolchain = new Toolchain({ dataRoot: path.join(tmp, 'data'), log: quiet });
    const server = createServer({ toolchain, log: quiet });
    port = await server.listen();
    const good = 'https://code.makesomestuff.org';
    const sketch = 'void setup(){}\nvoid loop(){}\n';

    await check('listens on 127.0.0.1 only', async () => {
        const addrs = Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal);
        for (const a of addrs) {
            const ok = await new Promise(r => { const s = require('net').connect(port, a.address, () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
            assert.strictEqual(ok, false, 'reachable on ' + a.address);
        }
    });
    await check('health works without an Origin', async () => {
        const r = await request({ url: '/api/health' });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(JSON.parse(r.text).app, 'cairo-code-agent');
    });
    await check('online playground gets CORS headers', async () => {
        const r = await request({ url: '/api/health', headers: { Origin: good } });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers['access-control-allow-origin'], good);
    });
    await check('other websites are blocked', async () => {
        for (const o of ['https://evil.example', 'https://code.makesomestuff.org.evil.example', 'null', 'http://code.makesomestuff.org', 'https://makesomestuff.org']) {
            const r = await request({ url: '/api/health', headers: { Origin: o } });
            assert.strictEqual(r.status, 403, o);
            assert.ok(!r.headers['access-control-allow-origin'], o);
        }
    });
    await check('wrong Host header is blocked (DNS rebinding)', async () => {
        const r = await request({ url: '/api/health', headers: { Host: 'evil.example:' + port } });
        assert.strictEqual(r.status, 403);
    });
    await check('preflight allows private network access', async () => {
        const r = await request({ method: 'OPTIONS', url: '/api/upload', headers: { Origin: good, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' } });
        assert.strictEqual(r.status, 204);
        assert.strictEqual(r.headers['access-control-allow-private-network'], 'true');
    });
    await check('offline playground is served', async () => {
        const r = await request({ url: '/' });
        assert.ok(r.text.includes('offline playground'));
    });
    await check('upload waits for the tools (503)', async () => {
        const r = await request({ method: 'POST', url: '/api/upload', body: { code: sketch, board: 'arduino:avr:uno', mode: 'verify' } });
        assert.strictEqual(r.status, 503);
    });

    toolchain.status = { state: 'ready', label: 'Ready (test)' };     // pretend the cores are installed

    await check('unknown boards are refused', async () => {
        for (const b of ['arduino:avr:uno --build-path /', 'esp32:esp32:esp32s3"; rm -rf ~', '', 42]) {
            const r = await request({ method: 'POST', url: '/api/upload', body: { code: sketch, board: b, mode: 'verify' } });
            assert.strictEqual(r.status, 400, String(b));
        }
    });
    await check('bad port names are refused', async () => {
        for (const p of ['COM3 & calc', '/dev/ttyUSB0; rm -rf ~', '$(reboot)', '../../etc/passwd', '', '/dev/../../x y']) {
            const r = await request({ method: 'POST', url: '/api/upload', body: { code: sketch, board: 'arduino:avr:uno', mode: 'upload', port: p } });
            assert.strictEqual(r.status, 400, p);
        }
    });
    await check('empty and huge programs are refused', async () => {
        let r = await request({ method: 'POST', url: '/api/upload', body: { code: '  ', board: 'arduino:avr:uno', mode: 'verify' } });
        assert.strictEqual(r.status, 400);
        r = await request({ method: 'POST', url: '/api/upload', body: { code: 'x'.repeat(600 * 1024), board: 'arduino:avr:uno', mode: 'verify' } });
        assert.ok(r.status === 400 || r.status === 413, String(r.status));
    });
    await check('only one job at a time (409)', async () => {
        const body = { code: sketch, board: 'esp32:esp32:esp32s3:CDCOnBoot=cdc', mode: 'verify' };
        const realRun = toolchain.run.bind(toolchain);
        toolchain.run = () => new Promise(r => setTimeout(() => r({ code: 1, stdout: '', stderr: 'slow test compile', timedOut: false }), 500));
        const [a, b] = await Promise.all([request({ method: 'POST', url: '/api/upload', body }), new Promise(r => setTimeout(r, 30)).then(() => request({ method: 'POST', url: '/api/upload', body }))]);
        toolchain.run = realRun;
        assert.deepStrictEqual([a.status, b.status].sort(), [409, 500]);
    });
    // From here on, arduino-cli is replaced by canned answers so the test is quick and works offline.
    const fakeRun = async args => {
        if (args[0] === 'board') return { code: 0, stderr: '', timedOut: false, stdout: JSON.stringify({ detected_ports: [
            { port: { address: '/dev/ttyACM0', protocol: 'serial' } },
            { port: { address: '/dev/cu.Bluetooth-Incoming-Port', protocol: 'serial' } },
            { port: { address: '192.168.1.5', protocol: 'network' } }] }) };
        if (args[0] === 'compile') return { code: 1, stdout: '', timedOut: false, stderr: "sketch.ino:2:1: error: 'foo' was not declared in this scope" };
        return { code: 0, stdout: '', stderr: '', timedOut: false };
    };
    toolchain.run = fakeRun;

    await check('compile errors report the step and a hint', async () => {
        const r = await request({ method: 'POST', url: '/upload', headers: { Origin: good }, body: { code: sketch, board: 'arduino:avr:uno', mode: 'verify' } });
        assert.strictEqual(r.status, 500);
        assert.strictEqual(r.headers['x-cairo-step'], 'compile');
        assert.ok(r.headers['x-cairo-hint']);
        assert.ok((r.headers['access-control-expose-headers'] || '').includes('X-Cairo-Hint'));
    });
    await check('live build streams progress and ends with "done"', async () => {
        const realRun = toolchain.run;
        toolchain.run = async (args, opts) => {
            if (args[0] === 'board') return realRun(args, opts);
            if (args[0] === 'compile') {
                ['Detecting libraries used...', 'Compiling sketch...', '/usr/bin/xtensa-esp32s3-elf-g++ -c -Os -I/x /x/cairo_sketch.ino.cpp -o /x/a.o',
                    'Compiling core...', '/usr/bin/xtensa-esp32s3-elf-gcc -c -Os core.c -o core.o', 'Linking everything together...',
                    'Sketch uses 271234 bytes (20%) of program storage space.'].forEach(l => opts.onLine(l));
                return { code: 0, stdout: '', stderr: '', timedOut: false };
            }
            ['Connecting....', 'Chip is ESP32-S3 (revision v0.2)', 'Writing at 0x00000000... (100 %)', 'Writing at 0x00010000... (50 %)',
                'Writing at 0x00020000... (100 %)', 'Hard resetting via RTS pin...'].forEach(l => opts.onLine(l));
            return { code: 0, stdout: '', stderr: '', timedOut: false };
        };
        const r = await request({ method: 'POST', url: '/api/build', headers: { Origin: good }, body: { code: sketch, board: 'esp32:esp32:esp32s3:CDCOnBoot=cdc', mode: 'upload', port: '/dev/ttyACM0' } });
        toolchain.run = realRun;
        assert.strictEqual(r.status, 200);
        const events = r.text.trim().split('\n').map(l => JSON.parse(l));
        const last = events[events.length - 1];
        assert.deepStrictEqual([last.t, last.ok], ['done', true]);
        const pcts = events.filter(e => e.t === 'progress').map(e => e.percent);
        assert.ok(pcts.every((p, i) => i === 0 || p >= pcts[i - 1]), 'progress went backwards: ' + pcts);
        assert.strictEqual(pcts[pcts.length - 1], 100);
        const logs = events.filter(e => e.t === 'log').map(e => e.text).join('\n');
        assert.ok(logs.includes('Sketch uses') && logs.includes('Writing at 0x00010000'), 'missing useful lines');
        assert.ok(!logs.includes('-o /x/a.o'), 'compiler command lines should be hidden');
        assert.ok(events.some(e => e.t === 'progress' && /Writing your program to the board/.test(e.label)));
    });
    await check('live build refuses bad input with a normal error', async () => {
        const r = await request({ method: 'POST', url: '/api/build', body: { code: sketch, board: 'evil', mode: 'verify' } });
        assert.strictEqual(r.status, 400);
    });
    await check('error lines with file paths stay visible', async () => {
        const { isCommandLine } = require('../src/build');
        assert.strictEqual(isCommandLine("/Users/a/cairo_sketch/cairo_sketch.ino:3:5: error: 'foo' was not declared in this scope"), false);
        assert.strictEqual(isCommandLine('C:\\Users\\a\\cairo_sketch.ino: In function \'void setup()\':'), false);
        assert.strictEqual(isCommandLine('"C:\\x\\xtensa-esp32s3-elf-g++" -c -Os a.cpp -o a.o'), true);
    });
    await check('programs that read files on the computer are refused', async () => {
        for (const code of ['#include "/etc/passwd"\nvoid setup(){}', '#include "../../secret.txt"', 'asm(".incbin \\"/etc/hosts\\"");', '%:include "C:\\\\Users\\\\x.txt"']) {
            const r = await request({ method: 'POST', url: '/api/build', headers: { Origin: good }, body: { code, board: 'arduino:avr:uno', mode: 'verify' } });
            assert.strictEqual(r.status, 400, code);
            assert.ok(/For your safety/.test(r.text), code);
        }
    });
    await check('uploads only go to ports the agent found', async () => {
        const r = await request({ method: 'POST', url: '/api/build', headers: { Origin: good }, body: { code: sketch, board: 'arduino:avr:uno', mode: 'upload', port: '/dev/sda' } });
        assert.strictEqual(r.status, 400);
        assert.ok(/No board found/.test(r.text));
    });
    await check('background requests from other sites are refused', async () => {
        const r = await request({ url: '/api/list-ports', headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors' } });
        assert.strictEqual(r.status, 403);
        const ok = await request({ url: '/socket.io/socket.io.min.js', headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors' } });
        assert.strictEqual(ok.status, 200, 'the monitor script must still load');
    });
    await check("the app's offline playground is allowed", async () => {
        const r = await request({ url: '/api/health', headers: { Origin: 'cairo-app://playground' } });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(await socketConnects('cairo-app://playground'), true);
    });
    await check('broken requests get a short answer, no details', async () => {
        const r = await request({ method: 'POST', url: '/api/upload', body: '{not json' });
        assert.strictEqual(r.status, 400);
        assert.ok(!/at .*\.js/.test(r.text), 'stack trace leaked');
    });
    await check('sketch is written to the private work folder', async () => {
        assert.ok(fs.existsSync(path.join(tmp, 'data', 'work', 'cairo_sketch', 'cairo_sketch.ino')));
    });
    await check('port list shows only USB serial ports', async () => {
        const r = await request({ url: '/list-ports' });
        assert.strictEqual(r.status, 200, r.text);
        assert.deepStrictEqual(JSON.parse(r.text), ['/dev/ttyACM0']);   // no Bluetooth, no network ports
    });
    await check('serial monitor: allowed site connects', async () => assert.strictEqual(await socketConnects(good), true));
    await check('serial monitor: other sites are refused', async () => assert.strictEqual(await socketConnects('https://evil.example'), false));
    await check('serial monitor client script is served', async () => {
        const r = await request({ url: '/socket.io/socket.io.min.js' });
        assert.strictEqual(r.status, 200);
    });
    await check('second agent picks the next port', async () => {
        const t2 = new Toolchain({ dataRoot: path.join(tmp, 'data2'), log: quiet });
        const s2 = createServer({ toolchain: t2, log: quiet });
        const p2 = await s2.listen();
        assert.strictEqual(p2, port + 1);
        await s2.close();
    });

    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const [s, n] of results) console.log(s + '  ' + n);
    const failed = results.filter(r => r[0] === 'FAIL').length;
    console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
