import { CORES, ELEMENTS, Match, OVERTIME_DRAIN, POINTS, RINGS, ROUNDS, randomBuild, LESSON, type Blade, type HostMsg, type LessonStep, type MatchEvent, type PadMsg, type Phase } from "@ripcore/game";
import { HostLink, forgetRoom, openRoom } from "../shared/net.ts";
import { Sound } from "../shared/sound.ts";
import type { Stage } from "./stage.ts";

export interface SeatPlate {
  id: number;
  name: string;
  bot: boolean;
  ready: boolean;
  here: boolean;
  score: number;
  /** Points from the round being played, or the one just finished. */
  gain: number;
  /** Points from every round so far. */
  rounds: number[];
  build: string;
  core: string;
  out: boolean;
  /** Whoever takes this seat over from the bot next round. */
  next: string;
}

interface Named {
  name: string;
  seat: number;
}

export interface Callout {
  id: number;
  by?: Named;
  text: string;
  on?: Named;
  points?: number;
  sub?: string;
}

export interface View {
  screen: "title" | "loading" | "pit" | "error";
  error: string;
  code: string;
  line: "open" | "lost";
  phase: Phase;
  round: number;
  count: number | null;
  seats: (SeatPlate | null)[];
  leader: number;
  canStart: boolean;
  callouts: Callout[];
  overtime: boolean;
  winner: number;
  champion: number;
  tied: boolean;
  /** The tutorial, while it runs. */
  lesson: { step: LessonStep; got: number[] } | null;
  canLearn: boolean;
  /** Somebody has never played, so the lesson comes before round one. */
  anyNew: boolean;
  /** Rip power, shown for a moment after each launch. */
  rips: (number | null)[];
}

export interface Settings {
  volume: number;
  calm: boolean;
}

/** What a rival did to you, and what you managed all by yourself. */
const BEAT = { burst: "burst", ringout: "threw out", spinout: "outspun" } as const;
const ALONE = { burst: "fell apart", ringout: "flew out", spinout: "ran out of spin" } as const;
const NO_RIPS = [null, null, null, null];
const AUTO_NEXT = 5.5;

/** Ties the room, the match, the 3D show and the sound together. */
export class Game {
  match = new Match();
  sound = new Sound();
  view: View = {
    screen: "title", error: "", code: "", line: "open", phase: "lobby", round: 0, count: null, seats: [null, null, null, null], leader: -1,
    canStart: false, callouts: [], overtime: false, winner: -1, champion: -1, tied: false, lesson: null, canLearn: false, anyNew: false, rips: NO_RIPS,
  };
  settings: Settings = { volume: 0.8, calm: false, ...JSON.parse(localStorage.getItem("settings") ?? "{}") };
  link: HostLink | null = null;
  /** Called after each drawn frame, for labels that follow the blades. */
  drawn = new Set<(stage: Stage) => void>();
  private stage: Stage | null = null;
  private demo = new Match();
  private listeners = new Set<() => void>();
  private seen: number[] = [0, 0, 0, 0];
  private lastFb = 0;
  private lastState = "";
  private lastStateAt = 0;
  private nextCallout = 1;
  private countTimer = 0;

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  snapshot = () => this.view;

  private set(v: Partial<View>) {
    this.view = { ...this.view, ...v };
    for (const f of this.listeners) f();
  }

  attach(stage: Stage) {
    this.stage = stage;
    stage.onEvent = (e) => this.heard(e);
    this.newDemo();
    this.apply(this.settings);
  }

  /** Computer-run fights behind the title screen. */
  private newDemo() {
    this.demo = new Match();
    for (let i = 0; i < 4; i++) this.demo.addBot();
    const taste = ["fire", "wind", "lightning", "frost"] as const;
    for (const s of this.demo.players) s.build = { ...randomBuild(Math.random), element: taste[s.id] };
    this.demo.start();
    if (this.stage && this.view.screen !== "pit") this.stage.match = this.demo;
  }

  apply(s: Settings) {
    this.settings = s;
    localStorage.setItem("settings", JSON.stringify(s));
    this.sound.volume = s.volume;
    if (this.stage) {
      this.stage.world.reducedShake = s.calm;
      this.stage.fx.calm = s.calm;
    }
    this.set({});
    // The phones flash too, so they are told.
    if (this.view.screen === "pit") this.refresh();
  }

  /** From a click, so sound is allowed. */
  async open() {
    this.sound.unlock(true);
    this.set({ screen: "loading", error: "" });
    try {
      const room = await openRoom();
      this.link = new HostLink(room);
      this.link.onLine = (s) => {
        if (s === "noroom") {
          // The old room expired. Start a new one.
          forgetRoom();
          this.link?.stop();
          void this.open();
          return;
        }
        this.set({ line: s });
        this.lastState = "";
      };
      this.link.onSeat = (seat, on) => {
        if (!on) this.match.drop(seat);
        this.refresh();
      };
      this.link.onPad = (seat, m) => this.pad(seat, m);
      if (this.stage) this.stage.match = this.match;
      this.sound.cheer(0.3);
      this.set({ screen: "pit", code: room.code });
      this.refresh();
    } catch (e) {
      this.set({ screen: "error", error: e instanceof TypeError ? "Could not reach the room server. Check the internet connection." : (e as Error).message });
    }
  }

  private pad(seat: number, m: PadMsg) {
    const g = this.match;
    const n = g.newcomers.get(seat);
    if (n && m.t === "ready") n.ready = m.v;
    // Until their round starts, somebody else is driving this seat.
    if (n && m.t !== "hello" && m.t !== "build") return;
    if (m.t === "i") {
      this.seen[seat] = m.n;
      g.steer(seat, m.x, m.y);
      return;
    }
    if (m.t === "aim") {
      const s = g.seats[seat];
      if (s && s.ripped === null) s.aim = m.a;
      return;
    }
    if (m.t === "dash") return g.dash(seat, m.x, m.y);
    if (m.t === "sp") return g.special(seat);
    if (m.t === "rip") return g.rip(seat, m.p);
    if (m.t === "hello") {
      const fresh = !n && (!g.seats[seat] || g.seats[seat]!.bot);
      g.join(seat, m.name, m.build, m.ready, m.taught);
      this.lastState = "";
      if (fresh) {
        this.sound.clang(0.5);
        this.sound.cheer(0.5);
      }
    } else if (m.t === "build") g.setBuild(seat, m.build);
    else if (m.t === "ready") {
      const s = g.seats[seat];
      if (s && g.phase === "lobby") {
        s.ready = m.v;
        if (m.v) this.sound.play("thud", 0.7);
      }
    } else if (m.t === "start" && seat === g.leader) this.start();
    else if (m.t === "skip" && seat === g.leader) this.skip();
    this.refresh();
  }

  start() {
    this.match.start();
    this.refresh();
  }
  learn() {
    this.match.learn();
    this.refresh();
  }
  skip() {
    this.match.skip();
    this.refresh();
  }
  addBot() {
    this.match.addBot();
    this.sound.clang(0.35);
    this.refresh();
  }
  removeBot() {
    this.match.removeBot();
    this.refresh();
  }
  endMatch() {
    this.match.toLobby();
    this.refresh();
  }

  /** Runs after every drawn frame. */
  tick(now: number) {
    if (this.stage) for (const f of this.drawn) f(this.stage);
    const live = this.view.screen === "pit" ? this.match : this.demo;
    if (this.view.screen !== "pit") {
      if ((live.phase === "roundEnd" || live.phase === "matchEnd") && live.clock > 2.6) this.newDemo();
      return;
    }
    if (live.phase === "roundEnd" && live.clock > AUTO_NEXT) this.start();
    const sim = live.sim;
    if (sim && live.phase === "fight") for (const b of sim.blades) this.sound.hum(b.id, b.alive && b.launched ? b.spin / 1000 : 0, b.x / 11, b.meter / 100);
    else this.sound.quiet();
    if (sim && live.phase === "fight" && now - this.lastFb > 100) {
      this.lastFb = now;
      const r = (v: number) => Math.round(v * 1000) / 1000;
      const each = (f: (b: Blade) => number) => [0, 1, 2, 3].map((i) => {
        const b = sim.get(i);
        return b?.alive ? f(b) : 0;
      });
      this.link?.send("*", { t: "fb", s: each((b) => r(b.spin / 1000)), m: each((b) => r(b.meter / 100)), a: each((b) => r(b.special)), n: this.seen });
    }
    if (now - this.lastStateAt > 1000) this.refresh();
  }

  /** Rebuilds what React and the phones show, and sends it only when it changed. */
  private refresh() {
    const m = this.match;
    this.lastStateAt = performance.now();
    const seats = m.seats.map((s, id): SeatPlate | null => s && {
      id, name: s.name, bot: s.bot, ready: s.ready, here: s.connected, score: s.score, gain: s.gain, rounds: [...s.rounds], out: !!m.sim && !m.sim.get(id)?.alive,
      core: CORES[s.build.core].name, next: m.newcomers.get(id)?.name ?? "",
      build: `${ELEMENTS[s.build.element].name} ${RINGS[s.build.ring].name}, ${CORES[s.build.core].name}`,
    });
    const lesson = m.lesson && { step: m.lesson.step, got: [...m.lesson.got] };
    const anyNew = m.players.some((s) => !s.bot && !s.taught);
    const msg: HostMsg = {
      t: "state", phase: m.phase, round: m.round, rounds: ROUNDS, lesson, leader: m.leader, calm: this.settings.calm,
      seats: seats.map((s) => s && { name: s.name, score: s.score, ready: s.ready && s.here, bot: s.bot, out: s.out, gain: s.gain }),
    };
    const text = JSON.stringify([msg, seats, m.canStart, m.canLearn, anyNew]);
    if (text === this.lastState) return;
    this.lastState = text;
    this.link?.send("*", msg);
    this.set({ phase: m.phase, round: m.round, seats, leader: m.leader, canStart: m.canStart, winner: m.winner, champion: m.champion, tied: m.tied, lesson, canLearn: m.canLearn, anyNew });
  }

  private callout(what: Omit<Callout, "id">, secs = 2.2) {
    const c: Callout = { id: this.nextCallout++, ...what };
    this.set({ callouts: [...this.view.callouts.slice(-2), c] });
    setTimeout(() => this.set({ callouts: this.view.callouts.filter((x) => x !== c) }), secs * 1000);
  }

  private tell(seat: number, k: Extract<HostMsg, { t: "ev" }>["k"], p?: number) {
    const s = this.match.seats[seat];
    if (s && !s.bot) this.link?.send(seat, { t: "ev", k, p: p === undefined ? undefined : Math.round(p * 100) / 100 });
  }

  private heard(e: MatchEvent) {
    // The title screen fight is silent.
    if (this.view.screen !== "pit") return;
    const m = this.match;
    const s = this.sound;
    const name = (id: number) => m.seats[id]?.name ?? "";
    switch (e.k) {
      case "phase":
        if (e.phase === "countdown") {
          this.set({ overtime: false, callouts: [], rips: NO_RIPS });
          s.cheer(0.45, 2);
          this.link?.send("*", { t: "go", ms: Math.round(m.untilGo * 1000) });
        }
        if (e.phase === "matchEnd") {
          s.play("horn", 0.5);
          s.cheer(1, 5);
          if (m.champion >= 0) this.tell(m.champion, "win", 1);
        } else if (e.phase === "roundEnd") {
          s.cheer(0.9, 2.5);
          if (m.winner >= 0) this.tell(m.winner, "win", 0);
        }
        this.refresh();
        break;
      case "count":
        clearTimeout(this.countTimer);
        this.set({ count: e.n });
        if (e.n) s.clang(0.55);
        else {
          s.play("horn", 0.55);
          s.cheer(0.9);
          this.countTimer = window.setTimeout(() => this.set({ count: null }), 700);
        }
        // Again, so a phone that joined late still gets the beat.
        if (e.n) this.link?.send("*", { t: "go", ms: Math.round(m.untilGo * 1000) });
        break;
      case "lesson":
        if (e.id < 0) s.play("thud", 0.6);
        else {
          s.play("tick", 0.6);
          this.tell(e.id, "good");
          const need = LESSON[e.step].need;
          if (m.lesson && m.players.every((p) => p.bot || !p.connected || m.lesson!.got[p.id] >= need)) s.cheer(0.6, 1.5);
        }
        this.refresh();
        break;
      case "launch":
        s.play("whoosh", 0.4 + e.power * 0.5, e.x / 11, 0.8 + e.power * 0.5);
        this.set({ rips: this.view.rips.map((v, i) => (i === e.id ? e.power : v)) });
        setTimeout(() => this.set({ rips: this.view.rips.map((v, i) => (i === e.id ? null : v)) }), 1700);
        break;
      case "land":
        s.clang(0.5, e.x / 11);
        break;
      case "hit": {
        s.clang(e.power, e.x / 11);
        if (e.power > 0.5) s.cheer(0.3 + e.power * 0.5);
        if (e.steal > 0) s.play("drain", 0.45, e.x / 11);
        const a = m.sim?.get(e.a);
        const b = m.sim?.get(e.b);
        if (e.power > 0.4 && a && b) s.play((a.special > 0 || b.special <= 0 ? a : b).build.element, 0.25 + e.power * 0.3, e.x / 11);
        this.tell(e.a, "hit", e.power);
        this.tell(e.b, "hit", e.power);
        break;
      }
      case "wall":
        if (e.power > 0.15) s.clang(e.power * 0.55, e.x / 11);
        this.tell(e.id, "wall", e.power);
        break;
      case "dash":
        s.play("whoosh", 0.45, e.x / 11, 1.25);
        this.tell(e.id, "dash");
        break;
      case "ready":
        s.play("tick", 0.3);
        this.tell(e.id, "ready");
        break;
      case "special": {
        const b = m.sim!.get(e.id)!;
        s.play(b.build.element, 0.95, b.x / 11);
        s.play("boom", 0.4, b.x / 11, 1.35);
        s.cheer(0.7);
        this.tell(e.id, "special");
        break;
      }
      case "out":
        if (e.how === "burst") s.play("boom", 1, e.x / 11);
        else s.play("thud", 0.8, e.x / 11);
        s.cheer(1, 2);
        {
          const lost = { name: name(e.id), seat: e.id };
          if (e.by >= 0 && m.seats[e.by]) this.callout({ by: { name: name(e.by), seat: e.by }, text: BEAT[e.how], on: lost, points: POINTS[e.how] });
          else this.callout({ by: lost, text: ALONE[e.how] });
        }
        this.tell(e.id, "out");
        this.refresh();
        break;
      case "score":
        this.refresh();
        break;
      case "overtime":
        this.set({ overtime: true });
        s.play("horn", 0.4, 0, 0.8);
        this.callout({ text: "Overtime", sub: `Spin drains ${OVERTIME_DRAIN} times faster` });
        break;
    }
  }
}
