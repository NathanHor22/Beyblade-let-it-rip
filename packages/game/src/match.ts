import { Bot } from "./bot.ts";
import { STARTERS, randomBuild, type Build } from "./parts.ts";
import { LESSON, NAMES, SEATS, type LessonStep, type Phase } from "./protocol.ts";
import { BLADE, STEP, Sim, rng, seatAngle, type Finish, type SimEvent } from "./sim.ts";

/** A match is this long. A shared lead after the last one is settled by tie-break rounds. */
export const ROUNDS = 3;
export const COUNTDOWN = 4.2;
export const RIP_WINDOW = 1.6;
/** The rip a blade gets when its player never pulled. */
export const MISSED_RIP = 0.05;
/** The first rip of the lesson gives everyone time to read. */
const LESSON_COUNTDOWN = 9;
export const POINTS: Record<Finish, number> = { spinout: 1, ringout: 2, burst: 3 };

export interface Seat {
  id: number;
  name: string;
  build: Build;
  bot: boolean;
  connected: boolean;
  lostAt: number;
  ready: boolean;
  score: number;
  /** Points won this round. */
  gain: number;
  /** Points won in each round so far, this one last. */
  rounds: number[];
  /** Has been through the lesson, on this phone or tonight. */
  taught: boolean;
  aim: number;
  ripped: number | null;
}

export type MatchEvent = SimEvent | { k: "phase"; phase: Phase } | { k: "count"; n: number }
  | { k: "score"; id: number; points: number; how: Finish | "last" }
  /** Somebody got one right, or with id -1 the lesson moved on. */
  | { k: "lesson"; id: number; step: LessonStep };

/** The playable tutorial. Nobody can be knocked out while it runs. */
export interface Lesson {
  step: LessonStep;
  /** Seconds spent on this step. */
  clock: number;
  /** How often each seat has done it. */
  got: number[];
  /** Counts up once everybody is done, so the last move can be seen before the next step. */
  settled: number;
  then: "round" | "lobby";
}

/** Runs a whole session: lobby, countdown, rounds and scoring. The big screen owns one of these. */
export class Match {
  phase: Phase = "lobby";
  seats: (Seat | null)[] = Array(SEATS).fill(null);
  /** People who scanned in mid-match. They take the seat, and any bot's points, when the next round starts. */
  newcomers = new Map<number, { name: string; build: Build; ready: boolean; taught: boolean }>();
  sim: Sim | null = null;
  round = 0;
  clock = 0;
  winner = -1;
  champion = -1;
  lesson: Lesson | null = null;
  events: MatchEvent[] = [];
  private bots = new Map<number, Bot>();
  private botRip = new Map<number, { at: number; power: number }>();
  private rand: () => number;
  private carry = 0;
  private lastCount = 0;
  private settle = 0;
  private lead = COUNTDOWN;

  constructor(private seed = Date.now() >>> 0) {
    this.rand = rng(seed);
  }

  get players() {
    return this.seats.filter((s): s is Seat => !!s);
  }

  get leader() {
    return this.players.find((s) => !s.bot && s.connected)?.id ?? -1;
  }

  /** All rounds are played, but the lead is shared, so another one settles it. */
  get tied() {
    const [a, b] = this.players.map((s) => s.score).sort((x, y) => y - x);
    return this.round >= ROUNDS && a === b;
  }

  private get people() {
    return this.players.filter((s) => !s.bot && s.connected);
  }

  /** Seconds until GO, negative afterwards. */
  get untilGo() {
    return this.phase === "countdown" ? this.lead - this.clock : 0;
  }

  /** Phones pick random names too, so two can clash. A bot makes way, a second person gets a number. */
  private unique(id: number, name: string) {
    for (const s of this.players) if (s.bot && s.id !== id && s.name === name) s.name = this.freeName();
    const taken = new Set([...this.players.filter((s) => s.id !== id).map((s) => s.name), ...[...this.newcomers].filter(([k]) => k !== id).map(([, n]) => n.name)]);
    let free = name;
    for (let n = 2; taken.has(free); n++) free = `${name.slice(0, 12)} ${n}`;
    return free;
  }

  join(id: number, raw: string, build: Build, ready: boolean, taught = false) {
    const old = this.seats[id];
    const name = raw && this.unique(id, raw);
    if (old && !old.bot) {
      Object.assign(old, { connected: true, lostAt: 0, ready: ready || old.ready, name: name || old.name, taught: taught || old.taught });
      if (this.phase !== "countdown" && this.phase !== "fight") old.build = build;
      return;
    }
    if (this.phase === "lobby") this.seats[id] = this.seat(id, name || this.freeName(), build, false, ready, taught);
    else this.newcomers.set(id, { name: name || this.freeName(), build, ready, taught });
  }

  /** Swaps newcomers into their seats. Mid-match, only those who have finished building. */
  private admit(all: boolean) {
    for (const [id, n] of this.newcomers) {
      if (!all && !n.ready) continue;
      const { score = 0, rounds = [] } = this.seats[id] ?? {};
      this.seats[id] = { ...this.seat(id, n.name, n.build, false, n.ready, n.taught), score, rounds };
      this.newcomers.delete(id);
    }
  }

  addBot() {
    const id = this.seats.indexOf(null);
    if (id < 0 || this.phase !== "lobby") return;
    const starter = STARTERS[Math.floor(this.rand() * STARTERS.length)].build;
    this.seats[id] = this.seat(id, this.freeName(), this.rand() < 0.5 ? starter : randomBuild(this.rand), true, true);
  }

  removeBot() {
    const s = this.players.filter((p) => p.bot).pop();
    if (s && this.phase === "lobby") this.seats[s.id] = null;
  }

  drop(id: number) {
    this.newcomers.delete(id);
    const s = this.seats[id];
    if (!s || s.bot) return;
    s.connected = false;
    s.lostAt = performance.now();
    this.sim?.steer(id, 0, 0);
  }

  setBuild(id: number, build: Build) {
    const n = this.newcomers.get(id);
    if (n) n.build = build;
    const s = this.seats[id];
    if (s && !n && this.phase !== "countdown" && this.phase !== "fight") s.build = build;
  }

  get canStart() {
    const p = this.players;
    return p.length >= 2 && p.every((s) => s.ready && s.connected);
  }

  /** Everybody holding a phone is ready, so they could all take the lesson. */
  get canLearn() {
    const p = this.players.filter((s) => !s.bot);
    return this.phase === "lobby" && !!p.length && p.every((s) => s.ready && s.connected);
  }

  start() {
    if (this.phase === "matchEnd") return this.toLobby();
    if (this.phase === "roundEnd") return this.next();
    if (this.phase !== "lobby" || !this.canStart) return;
    this.wipe();
    this.champion = -1;
    // Anyone new gets shown the moves first, and the others can warm up.
    if (this.people.some((s) => !s.taught)) this.beginLesson("round");
    else this.beginRound();
  }

  learn() {
    if (this.canLearn) this.beginLesson("lobby");
  }

  /** Ends the lesson, whether or not it is finished. */
  skip() {
    if (!this.lesson) return;
    const { then } = this.lesson;
    this.lesson = null;
    for (const s of this.people) s.taught = true;
    if (then === "lobby") this.toLobby();
    else this.next();
  }

  private next() {
    this.prune(performance.now());
    this.admit(false);
    if (this.players.length < 2) this.toLobby();
    else this.beginRound();
  }

  private wipe() {
    this.round = 0;
    for (const s of this.players) Object.assign(s, { score: 0, gain: 0, rounds: [] });
  }

  toLobby() {
    this.sim = null;
    this.lesson = null;
    this.admit(true);
    this.wipe();
    this.set("lobby");
  }

  rip(id: number, power: number) {
    const s = this.seats[id];
    if (!s || s.ripped !== null || !this.sim) return;
    if (this.phase === "countdown" && this.untilGo > 0.35) return;
    if (this.phase !== "countdown" && this.phase !== "fight") return;
    s.ripped = power;
    if (this.phase === "fight") this.sim.launch(id, power, s.aim);
  }

  steer(id: number, x: number, y: number) {
    if (this.phase === "fight") this.sim?.steer(id, x, y);
  }

  dash(id: number, x: number, y: number) {
    if (this.phase === "fight") this.sim?.dash(id, x, y);
  }

  special(id: number) {
    if (this.phase === "fight") this.sim?.special(id);
  }

  /** `dt` is game time, so slow motion is just a smaller number. */
  tick(dt: number, now = performance.now()) {
    this.clock += dt;
    if (this.phase === "lobby" || this.phase === "matchEnd") this.prune(now);
    if (this.phase === "countdown") {
      const n = Math.ceil(this.untilGo);
      if (n !== this.lastCount && n <= 3 && n > 0) this.events.push({ k: "count", n });
      this.lastCount = n;
      if (this.untilGo <= 0) {
        this.set("fight");
        this.events.push({ k: "count", n: 0 });
        for (const s of this.players) if (s.ripped !== null) this.sim!.launch(s.id, s.ripped, s.aim);
      }
      return;
    }
    if (this.phase !== "fight" && this.phase !== "roundEnd") return;
    const sim = this.sim;
    if (!sim) return;

    if (this.phase === "fight" && !this.lesson) {
      for (const [id, plan] of this.botRip) if (this.clock >= plan.at && this.seats[id]?.ripped === null) this.rip(id, plan.power);
      if (this.clock > RIP_WINDOW) for (const s of this.players) if (s.ripped === null) this.rip(s.id, MISSED_RIP);
    }

    this.carry = Math.min(0.1, this.carry + dt);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      if (this.phase === "fight") for (const b of this.bots.values()) b.think(sim);
      sim.step();
    }
    for (const e of sim.events) {
      this.events.push(e);
      if (e.k === "out" && e.by >= 0 && this.phase === "fight") this.award(e.by, POINTS[e.how], e.how);
    }
    if (this.lesson) this.teach(this.lesson, sim, dt);
    sim.events.length = 0;
    if (this.lesson) return;

    if (this.phase === "fight" && this.players.every((s) => s.ripped !== null) && sim.living.length <= 1) {
      // A short beat lets the last hit play out before the round is called.
      this.settle += dt;
      if (this.settle > 0.5) this.endRound();
    }
  }

  /** Where each blade has to go next in the steering step. Everyone gets their own lights, spread round the bowl. */
  marker(id: number) {
    const l = this.lesson;
    if (l?.step !== "steer" || l.got[id] >= LESSON.steer.need) return null;
    const a = seatAngle(id) + [1.1, -1.5, 2.9][l.got[id]];
    const r = [4.6, 5.2, 3.6][l.got[id]];
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  }

  private teach(l: Lesson, sim: Sim, dt: number) {
    l.clock += dt;
    const { need, secs, rest } = LESSON[l.step];
    const did = (id: number) => {
      if (l.got[id] >= need) return;
      l.got[id]++;
      this.events.push({ k: "lesson", id, step: l.step });
    };
    for (const e of sim.events) if ((e.k === "launch" && l.step === "rip") || (e.k === "dash" && l.step === "dash") || (e.k === "special" && l.step === "special")) did(e.id);
    for (const b of sim.blades) {
      const m = this.marker(b.id);
      if (m && b.launched && b.air <= 0 && Math.hypot(b.x - m.x, b.y - m.y) < BLADE * 1.35) did(b.id);
      // Specials wait for their turn, then charge at once.
      if (b.special <= 0) b.meter = l.step === "special" && l.got[b.id] < need ? Math.max(b.meter, 99.9) : Math.min(b.meter, 40);
    }
    const late = l.clock > secs;
    if (l.step === "rip") {
      // Nobody is left on the start line: anyone who has not pulled by now gets launched.
      if (late) for (const b of sim.blades) if (!b.launched) this.rip(b.id, MISSED_RIP);
      if (sim.blades.some((b) => !b.launched)) return;
    }
    if (!late && (!need || this.people.some((s) => l.got[s.id] < need))) return;
    l.settled += dt;
    if (l.settled < rest) return;
    const steps = Object.keys(LESSON) as LessonStep[];
    const step = steps[steps.indexOf(l.step) + 1];
    if (!step) return this.skip();
    Object.assign(l, { step, clock: 0, settled: 0, got: Array(SEATS).fill(0) });
    this.events.push({ k: "lesson", id: -1, step });
  }

  /** Gives up the seats of phones that have been gone for ten seconds. */
  private prune(now: number) {
    for (const s of this.players) if (!s.bot && !s.connected && now - s.lostAt > 10_000) this.seats[s.id] = null;
  }

  private award(id: number, points: number, how: Finish | "last") {
    const s = this.seats[id];
    if (!s) return;
    s.score += points;
    s.gain += points;
    this.events.push({ k: "score", id, points, how });
  }

  private endRound() {
    this.winner = this.sim!.living[0]?.id ?? -1;
    if (this.winner >= 0) this.award(this.winner, 1, "last");
    const top = Math.max(...this.players.map((s) => s.score));
    const leaders = this.players.filter((s) => s.score === top);
    for (const s of this.players) s.rounds.push(s.gain);
    if (this.round >= ROUNDS && leaders.length === 1) {
      this.champion = leaders[0].id;
      this.set("matchEnd");
    } else this.set("roundEnd");
  }

  private beginLesson(then: Lesson["then"]) {
    this.lesson = { step: "rip", clock: 0, got: Array(SEATS).fill(0), settled: 0, then };
    this.reset(this.people);
    this.sim!.safe = true;
    this.lead = LESSON_COUNTDOWN;
    this.set("countdown");
  }

  private beginRound() {
    this.round++;
    this.reset(this.players);
    this.lead = COUNTDOWN;
    this.set("countdown");
  }

  private reset(seats: Seat[]) {
    this.winner = -1;
    this.settle = 0;
    this.carry = 0;
    this.lastCount = 0;
    this.bots.clear();
    this.botRip.clear();
    for (const s of this.players) {
      s.ripped = null;
      s.aim = s.gain = 0;
      if (s.bot && !this.lesson) {
        this.bots.set(s.id, new Bot(s.id, this.rand, 0.45 + this.rand() * 0.4));
        this.botRip.set(s.id, { at: 0.05 + this.rand() * 0.5, power: 0.35 + this.rand() * 0.6 });
        s.aim = (this.rand() - 0.5) * 0.7;
      }
    }
    this.sim = new Sim(seats.map((s) => ({ id: s.id, build: s.build })), (this.seed + this.round * 7919) >>> 0);
  }

  private set(phase: Phase) {
    this.phase = phase;
    this.clock = 0;
    this.events.push({ k: "phase", phase });
  }

  private seat(id: number, name: string, build: Build, bot: boolean, ready: boolean, taught = false): Seat {
    return { id, name, build, bot, connected: true, lostAt: 0, ready, score: 0, gain: 0, rounds: [], taught, aim: 0, ripped: null };
  }

  private freeName() {
    const used = new Set(this.players.map((s) => s.name));
    const free = NAMES.filter((n) => !used.has(n));
    return free[Math.floor(this.rand() * free.length)];
  }
}
