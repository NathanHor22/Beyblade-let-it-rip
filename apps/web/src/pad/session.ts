import { MISSED_RIP, NAMES, STARTERS, cleanName, parseBuild, randomBuild, seatAngle, type Build, type HostMsg } from "@ripcore/game";
import { PadLink, type PadState } from "../shared/net.ts";
import { Sound } from "../shared/sound.ts";
import { Controls, type Mode } from "./controls.ts";
import { ripPower, type Gesture } from "./motion.ts";

type State = Extract<HostMsg, { t: "state" }>;
export type Move = "tilt" | "jab" | "twist" | "yank";

export interface PadView {
  conn: PadState;
  host: boolean;
  seat: number;
  st: State | null;
  name: string;
  build: Build;
  ready: boolean;
  mode: Mode;
  refused: boolean;
  /** Whole seconds to GO, 0 at GO, null outside the countdown. */
  count: number | null;
  /** 0..1 once ripped this round. */
  rip: number | null;
  /** The result stays up for a moment after the rip. Steering already works underneath. */
  ripShown: boolean;
  early: boolean;
  spin: number;
  meter: number;
  active: boolean;
  /** Lights up the whole phone. Only for big moments, and never quickly in a row. */
  flash: { k: string; p: number; id: number } | null;
  /** Knocks the gauge about: hits, walls and dashes. */
  jolt: { p: number; id: number } | null;
  tried: Set<Move>;
}

/** Closest together two whole-phone flashes may be. More than three a second can cause seizures. */
const FLASH_GAP = 400;
const RIP_SHOWN = 1300;

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("blade") ?? "null") as { name?: string; build?: unknown } | null;
  } catch {
    return null;
  }
})();

/** Everything the phone does that is not drawing. */
export class PadSession {
  controls = new Controls();
  view: PadView = {
    conn: "connecting", host: true, seat: -1, st: null,
    name: cleanName(saved?.name) || NAMES[Math.floor(Math.random() * NAMES.length)],
    build: saved?.build ? parseBuild(saved.build) : STARTERS[Math.floor(Math.random() * STARTERS.length)].build,
    ready: false, mode: "off", refused: false, count: null, rip: null, ripShown: false, early: false, spin: 0, meter: 0, active: false, flash: null, jolt: null, tried: new Set(),
  };
  /** Milliseconds for a steering message to reach the screen and come back. */
  ping = 0;
  link: PadLink;
  private sound = new Sound();
  private listeners = new Set<() => void>();
  private goAt = 0;
  private centred = false;
  private n = 0;
  private sentAt = new Map<number, number>();
  private last = { x: 9, y: 9, t: 0 };
  private loop: number;
  private flashes = 0;
  private flashedAt = -FLASH_GAP;

  constructor(code: string) {
    this.link = new PadLink(code);
    this.link.onState = (conn) => {
      this.set({ conn });
      if (conn === "open") this.hello();
    };
    this.link.onSeat = (seat) => this.set({ seat });
    this.link.onHost = (host) => {
      this.set({ host });
      if (host) this.hello();
    };
    this.link.onMsg = (m) => this.hear(m);
    this.controls.onGesture = (g) => this.gesture(g);
    this.loop = window.setInterval(() => this.tick(), 16);
    document.addEventListener("visibilitychange", this.awake);
  }

  stop() {
    clearInterval(this.loop);
    document.removeEventListener("visibilitychange", this.awake);
    this.link.stop();
  }

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  snapshot = () => this.view;

  private set(v: Partial<PadView>) {
    this.view = { ...this.view, ...v };
    for (const f of this.listeners) f();
  }

  private hello() {
    const { name, build, ready } = this.view;
    this.link.send({ t: "hello", name, build, ready, taught: !!localStorage.getItem("taught") });
  }

  private save() {
    localStorage.setItem("blade", JSON.stringify({ name: this.view.name, build: this.view.build }));
  }

  /** Scanned in while a match was running: a bot still has this seat until the next round. */
  get late() {
    const { st, seat } = this.view;
    return !!st && st.phase !== "lobby" && (!st.seats[seat] || st.seats[seat].bot);
  }

  /** An empty name picks a random one. */
  rename(raw: string) {
    const name = cleanName(raw) || NAMES[Math.floor(Math.random() * NAMES.length)];
    this.set({ name });
    this.save();
    this.hello();
  }

  setBuild(build: Build) {
    this.set({ build });
    this.save();
    this.link.send({ t: "build", build });
  }

  shuffle() {
    this.setBuild(randomBuild(Math.random));
  }

  /** The one tap that matters: it unlocks motion, sound and the screen staying on. */
  async ready() {
    this.sound.unlock();
    void this.awake();
    const mode = await this.controls.enable();
    this.controls.centre();
    this.set({ mode, refused: this.controls.refused, ready: true });
    this.hello();
  }

  unready() {
    this.set({ ready: false });
    this.link.send({ t: "ready", v: false });
  }

  start() {
    this.link.send({ t: "start" });
  }

  skip() {
    this.link.send({ t: "skip" });
  }

  private lock: WakeLockSentinel | null = null;
  private awake = async () => {
    if (document.visibilityState !== "visible" || (this.lock && !this.lock.released)) return;
    try {
      this.lock = (await navigator.wakeLock?.request("screen")) ?? null;
    } catch {
      // Low battery mode refuses. The game still works, the screen may just dim.
    }
  };

  private buzz(pattern: number | number[]) {
    navigator.vibrate?.(pattern);
  }

  private flash(k: string, p = 1) {
    const now = performance.now();
    if (now - this.flashedAt < FLASH_GAP) return;
    this.flashedAt = now;
    this.set({ flash: { k, p: p * (this.view.st?.calm ? 0.35 : 1), id: ++this.flashes } });
  }

  private hear(m: HostMsg) {
    if (m.t === "state") {
      const before = this.view.st?.phase;
      if (m.phase === "countdown" && before !== "countdown") {
        this.goAt = 0;
        this.centred = false;
        this.set({ rip: null, ripShown: false, early: false, count: m.lesson ? null : 3, spin: 0, meter: 0, active: false });
      }
      if (m.phase !== "countdown" && m.phase !== "fight") {
        this.controls.ripping = false;
        this.set({ count: null });
      }
      // Got as far as the scoring, so this phone never needs the lesson again.
      if (m.lesson?.step === "points") localStorage.setItem("taught", "1");
      this.set({ st: m });
    } else if (m.t === "go") {
      const at = performance.now() + m.ms;
      // Messages are only ever late, never early, so the soonest estimate is the best one.
      this.goAt = this.goAt ? Math.min(this.goAt, at) : at;
    } else if (m.t === "fb") {
      const i = this.view.seat;
      const sent = this.sentAt.get(m.n[i]);
      if (sent) {
        this.ping += (performance.now() - sent - this.ping) * 0.2;
        for (const k of this.sentAt.keys()) if (k <= m.n[i]) this.sentAt.delete(k);
      }
      this.set({ spin: m.s[i], meter: m.m[i], active: m.a[i] > 0 });
      // Spinning without a rip: they missed it, or came back mid-round, and the screen launched the blade itself.
      if (this.view.st?.phase === "fight" && this.view.rip === null && m.s[i] > 0) this.launched(MISSED_RIP, this.view.count !== null);
    } else if (m.t === "ev") {
      const p = m.p ?? 1;
      if (m.k === "hit" || m.k === "wall" || m.k === "dash") this.set({ jolt: { p: m.k === "hit" ? 0.25 + p * 0.75 : m.k === "wall" ? p * 0.6 : 0.45, id: ++this.flashes } });
      else this.flash(m.k);
      if (m.k === "hit") {
        this.buzz(15 + p * 55);
        if (p > 0.3) this.sound.play("thud", p * 0.7);
      } else if (m.k === "wall") this.buzz(p * 25);
      else if (m.k === "ready") {
        this.buzz([25, 50, 25]);
        this.sound.play("tick", 0.8);
      } else if (m.k === "special") {
        this.buzz(160);
        this.sound.play(this.view.build.element, 0.7);
      } else if (m.k === "out") {
        this.buzz([90, 50, 170]);
        this.sound.play("boom", 0.6);
      } else if (m.k === "good") {
        this.buzz([20, 40, 40]);
        this.sound.play("tick", 0.8);
      } else if (m.k === "win") this.buzz([50, 40, 50, 40, 200]);
    }
  }

  private gesture(g: Gesture) {
    const { st, seat, rip } = this.view;
    const phase = this.late ? "lobby" : st?.phase;
    if (phase === "countdown" || (phase === "fight" && rip === null)) {
      if (g.k !== "yank" || !this.goAt) return;
      // A yank is reported about a tenth of a second after the pull began.
      const late = (performance.now() - 110 - this.goAt) / 1000;
      if (late < -0.25) {
        this.set({ early: true });
        this.flash("early");
        this.buzz(40);
        return;
      }
      const p = Math.max(MISSED_RIP + 0.01, ripPower(g.force, late));
      this.link.send({ t: "rip", p });
      this.launched(p, true);
      this.flash("rip", p);
      this.buzz(120);
      this.sound.play("whoosh", 0.9);
      return;
    }
    if (phase === "fight") {
      if (g.k === "jab") this.link.send({ t: "dash", x: g.x, y: g.y });
      if (g.k === "twist") this.link.send({ t: "sp" });
      return;
    }
    if (seat >= 0 && this.view.ready) this.practise(g.k);
  }

  private launched(rip: number, show: boolean) {
    this.controls.ripping = false;
    this.set({ rip, ripShown: show, early: false });
    if (show) setTimeout(() => this.set({ ripShown: false }), RIP_SHOWN);
  }

  private practise(k: Move) {
    if (this.view.tried.has(k)) return;
    this.set({ tried: new Set(this.view.tried).add(k) });
    this.flash("good");
    this.buzz(30);
    this.sound.play("tick", 0.6);
  }

  private tick() {
    const now = performance.now();
    const { st, seat, rip, count, ready } = this.view;
    const { x, y } = this.controls.steer;
    if (!st || seat < 0) return;
    const phase = this.late ? "lobby" : st.phase;
    if (phase === "countdown" || (phase === "fight" && rip === null)) {
      if (!this.goAt) return;
      const left = (this.goAt - now) / 1000;
      if (!this.centred && left < 3.2) {
        // They have settled into holding it by now, so this pose becomes "level".
        this.centred = true;
        this.controls.centre();
      }
      // The lesson's first countdown is longer, and its launch waits for everybody to pull.
      const n = left <= 0 ? 0 : left > 3 && st.lesson ? null : Math.min(3, Math.ceil(left));
      if (n !== count) this.set({ count: n });
      if (rip === null) this.controls.ripping = left < 0.9 && (!!st.lesson || left > -1.7);
      if (left < 3 && now - this.last.t > 66) {
        this.last.t = now;
        // Tilt right points the arrow right on the screen, whichever way the seat faces.
        const facing = Math.sin(Math.atan2(-Math.sin(seatAngle(seat)), -Math.cos(seatAngle(seat))));
        this.link.steer({ t: "aim", a: x * 0.7 * -Math.sign(facing) });
      }
      return;
    }
    if (phase === "fight") {
      const gap = now - this.last.t;
      const moved = Math.abs(x - this.last.x) + Math.abs(y - this.last.y);
      if (gap < (this.link.isDirect ? 15 : 32) || (moved < 0.01 && gap < 180)) return;
      this.last = { x, y, t: now };
      this.sentAt.set(++this.n, now);
      const r = (v: number) => Math.round(v * 1000) / 1000;
      this.link.steer({ t: "i", x: r(x), y: r(y), n: this.n });
      return;
    }
    // In the lobby a yank should be tried as a rip, everything else as itself.
    if (ready && phase === "lobby") {
      this.controls.ripping = this.view.tried.has("tilt") && this.view.tried.has("jab") && this.view.tried.has("twist") && !this.view.tried.has("yank");
      if (Math.hypot(x, y) > 0.6) this.practise("tilt");
    }
  }
}
