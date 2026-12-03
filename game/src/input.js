// input.js — keyboard (arrows / WASD) plus mouse clicks and taps.
// The game reads a plain state object each tick; nothing here knows about
// racing, only about which controls are held and which buttons were hit.
export class Input {
  constructor(canvas, onFirstGesture) {
    this.up = false;
    this.down = false;
    this.left = false;
    this.right = false;
    this.pressed = new Set();
    this.clicked = null;
    this.gestureSeen = false;
    this.onFirstGesture = onFirstGesture || (() => {});
    this.keyMap = {
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
    };

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.markGesture();
      const name = this.keyMap[e.code];
      if (name) this[name] = true;
      if (!e.repeat) this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      const name = this.keyMap[e.code];
      if (name) this[name] = false;
    });
    window.addEventListener('blur', () => {
      this.up = this.down = this.left = this.right = false;
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.markGesture();
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      this.clicked = { x, y };
    });
  }

  markGesture() {
    if (!this.gestureSeen) {
      this.gestureSeen = true;
      this.onFirstGesture();
    }
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  // Called once per frame after the game has read the input.
  endFrame() {
    this.pressed.clear();
    this.clicked = null;
  }

  get steer() {
    return (this.left ? -1 : 0) + (this.right ? 1 : 0);
  }

  get throttle() {
    return this.up ? 1 : 0;
  }

  get brake() {
    return this.down ? 1 : 0;
  }
}
