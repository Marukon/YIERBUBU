import type { tauri as TauriBridge } from './desktopApi';

type TauriApi = NonNullable<typeof TauriBridge>;

/**
 * Manages the Linux X11 offscreen software buffer (`willReadFrequently: true`)
 * and reuses a single IPC packet buffer across 30fps updates to avoid ~50 MB/s
 * of transient Uint8Array allocations.
 */
export class NativeFramePresenter {
  readonly buffer: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private enabled = true;
  private visible = false;
  private timer: number | undefined;
  private pending = false;
  private dirty = false;
  private packet: Uint8Array<ArrayBuffer> | null = null;
  private header: DataView | null = null;

  private constructor(
    private readonly tauri: TauriApi,
    buffer: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
  ) {
    this.buffer = buffer;
    this.ctx = ctx;
  }

  static create(tauri: TauriApi): NativeFramePresenter | undefined {
    const buffer = document.createElement('canvas');
    const drawingContext = buffer.getContext('2d', { willReadFrequently: true });
    if (!drawingContext) return undefined;
    return new NativeFramePresenter(tauri, buffer, drawingContext);
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  resize(width: number, height: number): void {
    if (this.buffer.width !== width) this.buffer.width = width;
    if (this.buffer.height !== height) this.buffer.height = height;
  }

  cancelTimer(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.dirty = false;
  }

  queue(isHidden: () => boolean, getOpacity: () => number): void {
    if (!this.enabled || isHidden()) return;
    this.dirty = true;
    if (this.timer !== undefined || this.pending) return;

    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      void this.send(isHidden, getOpacity);
    }, 1000 / 30);
  }

  private async send(isHidden: () => boolean, getOpacity: () => number): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    this.pending = true;
    try {
      const { width, height } = this.buffer;
      if (width <= 0 || height <= 0) return;
      const rgba = this.ctx.getImageData(0, 0, width, height).data;
      const needed = 9 + rgba.length;
      if (!this.packet || this.packet.byteLength !== needed) {
        this.packet = new Uint8Array(needed);
        this.header = new DataView(this.packet.buffer);
      }
      this.header!.setUint32(0, width, true);
      this.header!.setUint32(4, height, true);
      this.header!.setUint8(8, getOpacity());
      this.packet.set(rgba, 9);
      await this.tauri.core.invoke('present_pet_frame', this.packet.buffer);
      this.visible = true;
    } catch (error) {
      this.enabled = false;
      this.packet = null;
      this.header = null;
      console.error('呈现桌宠帧失败', error);
      if (this.visible) {
        void this.tauri.core.invoke('present_pet_frame', new ArrayBuffer(0)).catch(console.error);
      }
    } finally {
      this.pending = false;
      if (this.dirty) this.queue(isHidden, getOpacity);
    }
  }
}
