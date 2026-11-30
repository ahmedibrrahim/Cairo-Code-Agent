#include "CairoRobot.h"
#include <ESP32Servo.h> // Include the ESP32-specific servo library

// Internal array to manage 4 potential servos (one for each port)
Servo cairoServos[4];
bool servoInitialized[4] = {false, false, false, false};

// Updated Port-to-GPIO Mapping for Cairo Robot Kit V1
// Signal pins are typically the first pin of each port
const int PORT_PINS[4][2] = {
  {4, 5},   // Port 1: {Signal/PWM, Secondary}
  {15, 17}, // Port 2
  {6, 7}, // Port 3
  {38, 42}  // Port 4
};

// Motor Pins (L298N bridge)
const int MOTOR_A_IN1 = 8;
const int MOTOR_A_IN2 = 16;
const int MOTOR_A_ENABLE = 18;
const int MOTOR_B_IN1 = 39;
const int MOTOR_B_IN2 = 41;
const int MOTOR_B_ENABLE = 40;
// Onboard LED pin
const int ONBOARD_LED_PIN = 2;

CairoRobot::CairoRobot() {}

void CairoRobot::begin() {
  // Initialize the Serial Monitor
  Serial.begin(115200);
  // Initialize Motor A
  pinMode(MOTOR_A_IN1, OUTPUT);
  pinMode(MOTOR_A_IN2, OUTPUT);
  pinMode(MOTOR_A_ENABLE, OUTPUT);
// Initialize Motor B
  pinMode(MOTOR_B_IN1, OUTPUT);
  pinMode(MOTOR_B_IN2, OUTPUT);
  pinMode(MOTOR_B_ENABLE, OUTPUT);
// Make the motors stop at beginning of the program
  digitalWrite(MOTOR_A_IN1, LOW);
  digitalWrite(MOTOR_A_IN2, LOW);
  digitalWrite(MOTOR_B_IN1, LOW);
  digitalWrite(MOTOR_B_IN2, LOW);
  // Initialize Onboard LED
  pinMode(ONBOARD_LED_PIN, OUTPUT);

  // Allow allocation of all timers for PWM
  ESP32PWM::allocateTimer(0);
  ESP32PWM::allocateTimer(1);
  ESP32PWM::allocateTimer(2);
  ESP32PWM::allocateTimer(3);
}

// --- SERVO CONTROL (Updated with ESP32Servo) ---
void CairoRobot::rotateServo(int port, int angle) {
  if (port < 1 || port > 4) return;
  
  int index = port - 1;
  int sPin = PORT_PINS[index][0];

  // Initialize the servo object on this pin only once or if moved
  if (!servoInitialized[index]) {
    cairoServos[index].setPeriodHertz(50);    // Standard 50Hz servo
    cairoServos[index].attach(sPin, 500, 2400); // Attach with min/max pulse widths
    servoInitialized[index] = true;
  }

  cairoServos[index].write(angle);
}

// --- MOTOR CONTROL (L293DD / L298N Style) ---
void CairoRobot::driveMotor(int motorNum, int direction, int speedPercent) {
  // Constrain and map speed to 8-bit PWM (0-255)
  int speed = map(constrain(speedPercent, 0, 100), 0, 100, 0, 255);
  
  if (motorNum == 1) { // Left Motor (Motor A)
    if (direction == 1) { // Forward
      digitalWrite(MOTOR_A_IN1, HIGH);
      digitalWrite(MOTOR_A_IN2, LOW);
    } else { // Backward
      digitalWrite(MOTOR_A_IN1, LOW);
      digitalWrite(MOTOR_A_IN2, HIGH);
    }
    analogWrite(MOTOR_A_ENABLE, speed);
    
  } else { // Right Motor (Motor B)
    if (direction == 1) { // Forward
      digitalWrite(MOTOR_B_IN1, HIGH);
      digitalWrite(MOTOR_B_IN2, LOW);
    } else { // Backward
      digitalWrite(MOTOR_B_IN1, LOW);
      digitalWrite(MOTOR_B_IN2, HIGH);
    }
    analogWrite(MOTOR_B_ENABLE, speed);
  }
}

void CairoRobot::stopMotor(int motorNum) {
  if (motorNum == 1) {
    digitalWrite(MOTOR_A_IN1, LOW);
    digitalWrite(MOTOR_A_IN2, LOW);
  } else if (motorNum == 2) {
    digitalWrite(MOTOR_B_IN1, LOW);
    digitalWrite(MOTOR_B_IN2, LOW);
  } else {
    digitalWrite(MOTOR_A_IN1, LOW);
    digitalWrite(MOTOR_A_IN2, LOW);
    digitalWrite(MOTOR_B_IN1, LOW);
    digitalWrite(MOTOR_B_IN2, LOW);
  }
}

// --- SENSORS ---
float CairoRobot::getDistance(int port, bool isInch) {
  int trigPin = PORT_PINS[port-1][0];
  int echoPin = PORT_PINS[port-1][1];
  
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  
  long duration = pulseIn(echoPin, HIGH, 30000);
  float distanceCm = duration * 0.034 / 2;
  
  return isInch ? (distanceCm * 0.393701) : distanceCm;
}

int CairoRobot::getLDR(int port, bool isPercentage) {
  int ldrPin = PORT_PINS[port-1][0];
  int rawValue = analogRead(ldrPin);
  return isPercentage ? map(rawValue, 0, 4095, 0, 100) : rawValue;
}

void CairoRobot::setOnboardLED(bool state) {
  digitalWrite(ONBOARD_LED_PIN, state ? HIGH : LOW);
}

// --- LED MODULE CONTROL ---
void CairoRobot::controlLEDsModule(int port, String color, String LED_state, int intensity) {
  if (port < 1 || port > 4) return;

  // Identify the correct pins based on the port mapping
  int redPin = PORT_PINS[port-1][0];
  int greenPin = PORT_PINS[port-1][1];
  
  // Determine final PWM value based on State and Intensity
  int finalValue = 0;
  if (LED_state == "LED_ON") {
    // Map 0-100% to 0-255 PWM
    finalValue = map(constrain(intensity, 0, 100), 0, 100, 0, 255);
  } else {
    // If state is LED_OFF, keep it at 0
    finalValue = 0;
  }

  // Apply to the selected LED
  if (color == "RED") {
    pinMode(redPin, OUTPUT);
    analogWrite(redPin, finalValue);
  } 
  else if (color == "GREEN") {
    pinMode(greenPin, OUTPUT);
    analogWrite(greenPin, finalValue);
  }
}

// Instantiate the object
CairoRobot Cairo;