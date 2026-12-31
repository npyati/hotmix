/**
 * Active sensing (MIDI's 0xFE): a device that sends it sends it every 300 ms
 * or less, so silence after it means the device is gone, even when its port
 * is still there, as a wireless connection's is. Whatever it held is let go.
 *
 * A busy page can read messages late, so a device is only given up on after
 * two looks in a row with nothing heard.
 */
const LOOK_MS = 600;

export class ActiveSensing {
  /** onLost(portName): that device went quiet */
  constructor({ onLost, every = LOOK_MS }) {
    this.onLost = onLost;
    this.every = every;
    this.ports = new Map(); // port name -> looks since it was last heard
    this.timer = null;
  }

  /** The device sent its sensing byte */
  sensed(port) {
    this.ports.set(port, 0);
    this.timer ??= setInterval(() => this.look(), this.every);
  }

  /** The device sent anything else: it's there (one that never senses isn't watched) */
  heard(port) {
    if (this.ports.has(port)) this.ports.set(port, 0);
  }

  /** Whether that device is one that senses */
  watches(port) {
    return this.ports.has(port);
  }

  look() {
    for (const [port, looks] of [...this.ports]) {
      if (looks < 2) {
        this.ports.set(port, looks + 1);
        continue;
      }
      this.ports.delete(port);
      this.onLost(port);
    }
    if (!this.ports.size) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
