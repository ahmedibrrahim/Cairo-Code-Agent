# Known issues

Found while studying the code on 27 December 2026 (v1.0.2). Remove an entry when it is fixed. The playground's own list is in `docs/KNOWN_ISSUES.md` in the platform repo.

What was run, on Linux: `npm test` (27 of 27 passed); `npm run server` with a full first-run setup; Verify through the agent for the Cairo kit, ESP32, Uno and Nano; and the code of every toolbox block in the ESP32 and AVR compilers. **Not run:** the Electron app, macOS, Windows, and any real board.

## Before a public release

1. **ESP32 boards and the Cairo kit do not compile on Linux without `pyserial` (seen).** ESP32 core 2.0.16 runs `esptool.py` with the computer's own `python3`, which needs the `serial` module. Without it, every Verify fails with `No module named 'serial'`. Uno and Nano are not affected. With pyserial, everything compiled. The `.deb` could depend on `python3-serial`; the AppImage needs another answer, such as a check during setup with clear instructions, or shipping the tool.
2. **macOS may need Python too (read, not tested).** The core's `platform.txt` makes the partition file with `python3` on every system but Windows. A Mac without Python or Apple's command line tools may fail or show an install window. Test on a clean Mac.
3. **Setup hides this problem (seen).** The warm-up compile fails, setup still says "Ready", and the learner is told "Your program has an error". A failed warm-up should be shown, and `hintFor` should recognise missing Python modules.
4. **The apps are not signed.** First start shows a warning that will stop many parents and schools.
5. **No tests on pull requests.** `npm test` runs only inside "Build installers".
6. **PWM sharing needs a test on the robot.** Motors and LEDs use `analogWrite`, servos use ESP32Servo and the buzzer uses `tone`, and all of them share the ESP32-S3's few PWM channels and timers. Try motors, servo, LED module and buzzer in one program.

## Smaller problems

7. **No way to send serial text to the board**, although the playground has blocks that read it.
8. `getDistance` and `getLDR` do not check the port number. The blocks only offer 1 to 4, but typed code could read outside the table.
9. `_getPinForPort` is declared in `CairoRobot.h` and never written. Calling it would fail to link.
10. The comment in `app-protocol.js` says saved work stays put. The playground saves blocks only in `sessionStorage`, which is lost when the window closes.
11. The README's health table lists only `build-stream` in `features`; the agent also sends `port-watch`.
