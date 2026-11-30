//const express = require('express');
//const { exec } = require('child_process');

const express = require('express');
const http = require('http'); // ADD THIS
const { Server } = require('socket.io'); // ADD THIS
const { exec, spawn } = require('child_process'); // ADD 'spawn' HERE
// ... keep your other requires (fs, path, cors)
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
const server = http.createServer(app); // Create a server wrapper
const io = new Server(server, { cors: { origin: "*" } }); // Start the socket

let monitorProcess = null; // To keep track of the running monitor

io.on('connection', (socket) => {
    socket.on('start-monitor', (data) => {
        const PORT = data.port;
        if (monitorProcess) monitorProcess.kill(); // Kill old monitor if running

        // Start the CLI monitor
        monitorProcess = spawn('arduino-cli', ['monitor', '-p', PORT, '--config', 'baudrate=115200']);

        monitorProcess.stdout.on('data', (d) => {
            socket.emit('serial-data', d.toString()); // Send data to browser
        });

        monitorProcess.stderr.on('data', (d) => {
            socket.emit('serial-data', `Error: ${d.toString()}`);
        });
    });

    socket.on('stop-monitor', () => {
        if (monitorProcess) {
            monitorProcess.kill();
            monitorProcess = null;
        }
    });
});


app.post('/upload', (req, res) => {
    const code = req.body.code;
    const BOARD_FQBN = req.body.board || "arduino:avr:nano:cpu=atmega328old";
    const mode = req.body.mode; // 'verify' or 'upload'
    const PORT = req.body.port; // Use the port sent from the browser!

    const folderPath = path.join(__dirname, 'temp_sketch');
    const sketchPath = path.join(folderPath, 'temp_sketch.ino');

    if (!fs.existsSync(folderPath)) {
        fs.mkdirSync(folderPath);
    }
    fs.writeFileSync(sketchPath, code);

    // Define the two separate commands
    const compileCmd = `arduino-cli compile --fqbn ${BOARD_FQBN} "${folderPath}"`;
    const uploadCmd = `arduino-cli upload -p ${PORT} --fqbn ${BOARD_FQBN} "${folderPath}"`;

    // DECISION LOGIC:
    let finalCommand = "";
    if (mode === 'upload') {
        console.log(`>>> ACTION: Compiling AND Uploading to ${BOARD_FQBN}...`);
        finalCommand = `${compileCmd} && ${uploadCmd}`;
    } else {
        console.log(`>>> ACTION: Verify (Compile Only) for ${BOARD_FQBN}...`);
        finalCommand = compileCmd;
    }

    exec(finalCommand, (error, stdout, stderr) => {
        if (error) {
            // If there's a compilation error, send the stderr (the actual error message)
            return res.status(500).send(stderr || "Command Failed");
        }
        // Send the success logs (stdout) back to BlocklyDuino
        res.send(stdout);
    });
});

// New route to list all connected serial ports
app.get('/list-ports', (req, res) => {
    // We use the --json flag for machine-readable output
    const command = `arduino-cli board list --json`;

    exec(command, (error, stdout, stderr) => {
        if (error) {
            console.error("CLI Error:", stderr);
            return res.status(500).json({ error: "Failed to scan ports" });
        }

        try {
            const data = JSON.parse(stdout);
            let ports = [];

            // Modern arduino-cli wraps results in 'detected_ports'
            if (data.detected_ports) {
                ports = data.detected_ports.map(item => item.port.address);
            }
            // Fallback for older versions which returned a direct array
            else if (Array.isArray(data)) {
                ports = data.map(item => item.port.address);
            }

            console.log("Found ports:", ports);
            res.json(ports);
        } catch (e) {
            console.error("JSON Parse Error:", e);
            res.status(500).json({ error: "Invalid data from CLI" });
        }
    });
});

const SRV_PORT = 3000;
server.listen(SRV_PORT, () => {
    console.log(`Server running at http://localhost:${SRV_PORT}`);
});