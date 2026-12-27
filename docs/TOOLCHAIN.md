# Toolchain, boards and libraries

Versions are pinned in `TOOLCHAIN` in `src/config.js`, so every learner compiles with the same tools:

| Tool | Version |
| --- | --- |
| arduino-cli | 1.4.1, inside the app |
| `arduino:avr` | 1.8.7, downloaded on first run |
| `esp32:esp32` | 2.0.16, downloaded on first run |

First-run setup: download the lists, install each core, get the USB port tools, then compile a warm-up sketch so the first Verify is quick. A failed warm-up does not fail the setup. **Repair Tools** runs it again, skipping cores that are already right.

On Linux the ESP32 core also needs `python3` with `pyserial`, which the app does not provide (`KNOWN_ISSUES.md` number 1).

Setup needs `downloads.arduino.cc`, `espressif.github.io` and the GitHub download hosts. Schools often block or proxy these: see Network Settings and `settings.js`.

## Changing a version or adding a core

1. Edit `TOOLCHAIN.cores`, and raise `revision` so installed agents check their tools again after updating.
2. Compile every block for every board (see `docs/BLOCKS.md` in the platform repo).
3. Try setup in an empty `CAIRO_DATA_DIR`.

**ESP32 core 3.x is a breaking change**: the LEDC (PWM) functions changed names, and the bundled TFT_eSPI and ESP32Servo versions must be checked with it.

For a new arduino-cli, `scripts/fetch-arduino-cli.js` checks the download's SHA-256.

## Adding a board

Add its board ID to `BOARDS`. It must equal the playground's `upload_arg`. Then follow `docs/BOARDS.md` in the platform repo. Release the agent before the website offers the board.

## Libraries

Everything in `libraries/` ships read-only with the app. Learners cannot install others.

| Library | Version | Used by |
| --- | --- | --- |
| CairoRobot | 1.0.0 | Cairo kit blocks |
| TFT_eSPI | 2.5.43 | Display blocks. **Its set-up files are changed for the kit's screen** (ILI9486, `USE_HSPI_PORT`): keep that when updating |
| ESP32Servo | 3.1.3 | Servo on ESP32, and CairoRobot |
| Servo | 1.1.8 | Servo on Uno and Nano |

To add one: copy its folder here with its license, check it compiles for each board, and release the agent before the block that needs it goes live.

## The CairoRobot library

`Cairo.begin()` starts Serial at 115200, sets the motor and LED pins, and reserves four PWM timers.

| Function | Notes |
| --- | --- |
| `driveMotor(motor, direction, percent)` | motor 1 left, otherwise right; direction 1 forward, otherwise back |
| `stopMotor(motor)` | 1, 2, anything else stops both |
| `rotateServo(port, angle)` | Attaches the servo on first use |
| `getDistance(port, inch)` | 0 when there is no echo within 30 ms |
| `getLDR(port, percent)` | Percent, or the raw 0 to 4095 |
| `controlLEDsModule(port, "RED"/"GREEN", "LED_ON"/"LED_OFF", percent)` | |
| `setOnboardLED(on)` | |

The wiring table is in the platform's `docs/BOARDS.md`; the source of truth is `libraries/CairoRobot/CairoRobot.cpp`.
