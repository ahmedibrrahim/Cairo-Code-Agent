# Known issues

Found while studying the code on 27 December 2026 (v1.0.2). Remove an entry when it is fixed. The playground's own list is in `docs/KNOWN_ISSUES.md` in the platform repo.

What was run: `npm test` (27 of 27 passed); `npm run server`, where health, the website check and the 503 answers worked; and generated sketches in the pinned ESP32 and in AVR compilers, against the bundled libraries. **Not run:** the full first-run setup, a compile through the agent, the Electron app, and any real board.

## Before a public release

1. **The apps are not signed.** First start shows a warning that will stop many parents and schools.
2. **No tests on pull requests.** `npm test` runs only inside "Build installers".
3. **PWM sharing needs a test on the robot.** Motors and LEDs use `analogWrite`, servos use ESP32Servo and the buzzer uses `tone`, and all of them share the ESP32-S3's few PWM channels and timers. Try motors, servo, LED module and buzzer in one program.

## Smaller problems

4. **No way to send serial text to the board**, although the playground has blocks that read it.
5. `getDistance` and `getLDR` do not check the port number. The blocks only offer 1 to 4, but typed code could read outside the table.
6. `_getPinForPort` is declared in `CairoRobot.h` and never written. Calling it would fail to link.
7. The comment in `app-protocol.js` says saved work stays put. The playground saves blocks only in `sessionStorage`, which is lost when the window closes.
8. The README's health table lists only `build-stream` in `features`; the agent also sends `port-watch`.
