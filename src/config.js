/**
 * Cairo Code Agent - settings
 * Make Some Stuff (makesomestuff.org)
 *
 * Everything you might want to change lives here: versions, web addresses,
 * ports and supported boards.
 */
'use strict';

const pkg = require('../package.json');

module.exports = {
    APP_ID: 'cairo-code-agent',
    APP_NAME: 'Cairo Code Agent',
    VERSION: pkg.version,

    /**
     * The agent listens on the first free port in this list. The online
     * playground checks the same list to find the agent, so keep the two in
     * sync (see js/cairo_agent.js in the Cairo Coding Playground).
     * Uncommon numbers on purpose, so other apps are unlikely to use them.
     */
    PORTS: [47320, 47321, 47322, 47323, 47324, 47325, 47326, 47327, 47328, 47329],

    /** The offline playground inside the app (a private address only this app can use). */
    APP_SCHEME: 'cairo-app',
    APP_ORIGIN: 'cairo-app://playground',

    /** Web addresses (origins) that may use the agent, besides the agent's own offline playground. */
    ALLOWED_ORIGINS: [
        'https://makesomestuff.org',          // online playground: https://makesomestuff.org/CairoCodingPlayground/
        'https://www.makesomestuff.org',
        'http://127.0.0.1:5500',              // VS Code Live Server, for developing the playground
        'http://localhost:5500'
    ],

    ONLINE_PLAYGROUND_URL: 'https://makesomestuff.org/CairoCodingPlayground/',
    DOWNLOAD_URL: 'https://github.com/ahmedibrrahim/Cairo-Code-Agent/releases',

    /** The toolchain the agent installs on first run. Change a version here to upgrade. */
    TOOLCHAIN: {
        // Bumping this number makes every installed agent re-check its tools.
        // 2: added the warm-up compile.
        revision: 2,
        arduinoCliVersion: '1.4.1',
        indexUrls: ['https://espressif.github.io/arduino-esp32/package_esp32_index.json'],
        cores: [
            { id: 'arduino:avr', version: '1.8.7', label: 'Arduino boards (Uno, Nano)' },
            { id: 'esp32:esp32', version: '2.0.16', label: 'ESP32 boards (Cairo Robot Kit, ESP32, ESP32-S3)' }
        ],
        // Compiled once at the end of setup, so the first Verify only compiles
        // the learner's own program. The Cairo kit and the ESP32-S3 board share this board ID.
        warmUp: [
            {
                fqbn: 'esp32:esp32:esp32s3:CDCOnBoot=cdc',
                label: 'Cairo Robot Kit',
                sketch: '#include <CairoRobot.h>\n#include <TFT_eSPI.h>\nTFT_eSPI tft = TFT_eSPI();\nvoid setup() {\n  Cairo.begin();\n  tft.init();\n}\nvoid loop() {\n}\n'
            }
        ]
    },

    /** Boards the agent will compile for (Arduino CLI board IDs, "FQBN"). */
    BOARDS: [
        'esp32:esp32:esp32s3:CDCOnBoot=cdc',  // Cairo Robot Kit, ESP32-S3 (native USB)
        'esp32:esp32:esp32s3',                // ESP32-S3 (USB-to-UART port)
        'esp32:esp32:esp32',                  // ESP32
        'arduino:avr:uno',                    // Arduino Uno
        'arduino:avr:nano:cpu=atmega328old',  // Arduino Nano (old bootloader, most clones)
        'arduino:avr:nano'                    // Arduino Nano (new bootloader)
    ],

    SERIAL_BAUD_DEFAULT: 115200,
    SERIAL_BAUDS: [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 460800, 921600],

    LIMITS: {
        maxSketchBytes: 512 * 1024,       // generated sketches are a few KB
        compileTimeoutMs: 15 * 60 * 1000, // the first ESP32 compile on a slow computer can take several minutes
        uploadTimeoutMs: 3 * 60 * 1000,
        listPortsTimeoutMs: 20 * 1000
    }
};
