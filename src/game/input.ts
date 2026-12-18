const PREVENT_DEFAULT_KEYS = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

/** 键盘、鼠标与 Pointer Lock。 */
export class Input {
  readonly canvas: HTMLCanvasElement;
  readonly keys = new Set<string>();
  readonly justPressed = new Set<string>();
  mouseLeft = false;
  mouseRight = false;
  pointerLocked = false;
  onPointerLockChange?: (locked: boolean) => void;

  private rightDrag = false;
  private lookX = 0;
  private lookY = 0;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    const isFormTarget =
      !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON');
    if (PREVENT_DEFAULT_KEYS.has(event.code) && !isFormTarget) event.preventDefault();
    if (event.repeat) return;
    this.keys.add(event.code);
    this.justPressed.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onMouseDown = (event: MouseEvent): void => {
    if (event.button === 0) this.mouseLeft = true;
    if (event.button === 2) {
      this.mouseRight = true;
      this.rightDrag = true;
    }
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) this.mouseLeft = false;
    if (event.button === 2) {
      this.mouseRight = false;
      this.rightDrag = false;
    }
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (this.pointerLocked || this.rightDrag) {
      this.lookX += event.movementX;
      this.lookY += event.movementY;
    }
  };

  private readonly handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    this.onPointerLockChange?.(this.pointerLocked);
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onWindowBlur = (): void => {
    this.keys.clear();
    this.mouseLeft = false;
    this.mouseRight = false;
    this.rightDrag = false;
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
  }

  isDown(...codes: string[]): boolean {
    return codes.some((code) => this.keys.has(code));
  }

  wasPressed(...codes: string[]): boolean {
    return codes.some((code) => this.justPressed.has(code));
  }

  consumeLook(): { x: number; y: number } {
    const result = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return result;
  }

  endFrame(): void {
    this.justPressed.clear();
  }

  requestPointerLock(): void {
    if (this.pointerLocked || document.pointerLockElement === this.canvas) return;
    try {
      const maybePromise = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => undefined);
      }
    } catch {
      // 浏览器拒绝时保留无锁模式：按住右键拖动视角。
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
  }
}
