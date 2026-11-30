#ifndef CairoRobot_h
#define CairoRobot_h

#include "Arduino.h"

class CairoRobot {
  public:
    CairoRobot();
    void begin();
    
    // Motor Control
    void driveMotor(int motorNum, int direction, int speedPercent);
    void stopMotor(int motorNum);
    
    // Onboard LED
    void setOnboardLED(bool state);
    
    // Sensors & Actuators (Ports 1-4)
    float getDistance(int port, bool isInch);
    int getLDR(int port, bool isPercentage);
    void controlLEDsModule(int port, String color, String LED_state, int intensity);
    void rotateServo(int port, int angle);

  private:
    int _getPinForPort(int port, int pinType); // Internal helper
};

extern CairoRobot Cairo; // Pre-instantiate for the user
#endif