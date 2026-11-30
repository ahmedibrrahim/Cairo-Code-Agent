#include <CairoRobot.h>



void setup() {
  Cairo.begin();
}

void loop() {
  Cairo.driveMotor(1, 1, 100);
  Cairo.driveMotor(2, 1, 100);
  delay(1000);
  Cairo.stopMotor(3);
  delay(500);
  Cairo.driveMotor(1, 2, 100);
  Cairo.driveMotor(2, 2, 100);
  delay(1000);
  Cairo.stopMotor(3);
  delay(500);

}