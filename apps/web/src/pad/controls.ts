import { MotionReader, type Gesture, type V3 } from "./motion.ts";

export type Mode = "off" | "motion" | "touch";

const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
type Askable = typeof DeviceMotionEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

/**
 * The player's hands. Uses the motion sensors, and falls back to dragging only when a phone has
 * none or blocks them. Keyboard works too, for trying the game on a computer.
 */
export class Controls {
  mode: Mode = "off";
  /** True when the player said no to motion, so the page can explain how to undo it. */
  refused = false;
  onGesture: (g: Gesture) => void = () => {};
  private reader = new MotionReader(iPhone);
  private drag = { x: 0, y: 0 };
  private keys = new Set<string>();
  private touches = new Map<number, { x: number; y: number; t: number; far: number }>();

  /** Must run inside a tap: iPhones only show their permission question then. */
  async enable(): Promise<Mode> {
    if (this.mode !== "off") return this.mode;
    this.listenTouch();
    if (new URLSearchParams(location.search).has("touch")) return (this.mode = "touch");
    const Motion = (globalThis as { DeviceMotionEvent?: Askable }).DeviceMotionEvent;
    if (!Motion || !isSecureContext) return (this.mode = "touch");
    try {
      if (Motion.requestPermission && (await Motion.requestPermission()) !== "granted") {
        this.refused = true;
        return (this.mode = "touch");
      }
    } catch {
      this.refused = true;
      return (this.mode = "touch");
    }
    addEventListener("devicemotion", this.motion);
    // Computers and some browsers offer the event but never send a reading.
    const alive = await new Promise<boolean>((done) => {
      const stop = setTimeout(() => done(false), 900);
      this.first = () => {
        clearTimeout(stop);
        done(true);
      };
    });
    return (this.mode = alive ? "motion" : "touch");
  }

  private first: (() => void) | null = null;

  private motion = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x === null || g.y === null || g.z === null) return;
    this.first?.();
    this.first = null;
    // Sensors that wake up late still win over dragging.
    if (this.mode === "touch" && !this.refused) this.mode = "motion";
    const a = e.acceleration;
    const r = e.rotationRate;
    const got = this.reader.feed({
      t: performance.now(),
      g: [g.x, g.y, g.z],
      a: a && a.x !== null && a.y !== null && a.z !== null ? [a.x, a.y, a.z] : null,
      r: r && r.alpha !== null && r.beta !== null && r.gamma !== null ? ([r.alpha, r.beta, r.gamma] as V3) : null,
    });
    if (got) this.onGesture(got);
  };

  centre() {
    this.reader.centre(screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0);
  }

  set ripping(v: boolean) {
    this.reader.ripping = v;
    this.rip = v;
  }
  private rip = false;

  /** Where the blade should go, -1..1 each way. */
  get steer() {
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const x = k("ArrowRight", "d") - k("ArrowLeft", "a");
    const y = k("ArrowUp", "w") - k("ArrowDown", "s");
    if (x || y) return { x, y };
    return this.mode === "motion" ? { x: this.reader.x, y: this.reader.y } : this.drag;
  }

  private listenTouch() {
    const at = (e: PointerEvent) => this.touches.get(e.pointerId);
    addEventListener("pointerdown", (e) => {
      if (this.mode !== "touch" || (e.target as Element).closest?.("button, input, a")) return;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), far: 0 });
      if (this.touches.size === 2) this.onGesture({ k: "twist" });
    });
    addEventListener("pointermove", (e) => {
      const p = at(e);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      const l = Math.hypot(dx, dy);
      p.far = Math.max(p.far, l);
      if (this.rip) {
        if (l > 70) {
          this.touches.delete(e.pointerId);
          this.onGesture({ k: "yank", force: Math.min(1, l / (performance.now() - p.t) / 1.8) });
        }
        return;
      }
      if (this.touches.size === 1) this.drag = { x: dx / Math.max(75, l), y: -dy / Math.max(75, l) };
    });
    const up = (e: PointerEvent) => {
      const p = at(e);
      this.touches.delete(e.pointerId);
      if (!this.touches.size) {
        const { x, y } = this.drag;
        this.drag = { x: 0, y: 0 };
        if (p && p.far < 14 && performance.now() - p.t < 260 && !this.rip) this.onGesture({ k: "jab", x, y });
      }
    };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    addEventListener("keydown", (e) => {
      if (e.repeat || (e.target as Element).closest?.("input")) return;
      this.keys.add(e.key);
      const { x, y } = this.steer;
      if (e.key === " ") this.onGesture(this.rip ? { k: "yank", force: 0.8 } : { k: "jab", x, y });
      if (e.key === "e") this.onGesture({ k: "twist" });
    });
    addEventListener("keyup", (e) => this.keys.delete(e.key));
    addEventListener("blur", () => this.keys.clear());
  }
}
