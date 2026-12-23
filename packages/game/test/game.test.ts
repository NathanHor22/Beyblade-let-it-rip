import { describe, expect, it } from "vitest";
import { duel } from "../src/balance.ts";
import { ARENA, BLADE, GAPS, LESSON, Match, ROUNDS, STARTERS, STEP, Sim, parsePad, type Build, type SimEvent } from "../src/index.ts";

const base: Build = { core: "leech", ring: "fang", disc: "balanced", tip: "ball", element: "lightning", dir: 1 };
const run = (sim: Sim, seconds: number, each?: () => void) => {
  const log: SimEvent[] = [];
  for (let i = 0; i < seconds / STEP; i++) {
    each?.();
    sim.step();
    log.push(...sim.events.splice(0));
  }
  return log;
};
/** Two landed blades, placed by hand. */
const pair = (a: Partial<Build> = {}, b: Partial<Build> = {}) => {
  const sim = new Sim([{ id: 0, build: { ...base, ...a } }, { id: 1, build: { ...base, ...b } }]);
  sim.launch(0, 1, 0);
  sim.launch(1, 1, 0);
  for (const x of sim.blades) Object.assign(x, { air: 0, vx: 0, vy: 0, y: 0 });
  sim.blades[0].x = -3;
  sim.blades[1].x = 3;
  sim.events.length = 0;
  return sim;
};

describe("launch", () => {
  it("turns rip power into 600 to 1000 spin", () => {
    const sim = new Sim([{ id: 0, build: base }, { id: 1, build: base }]);
    sim.launch(0, 0, 0);
    sim.launch(1, 5, 0);
    expect(sim.get(0)!.spin).toBe(600);
    expect(sim.get(1)!.spin).toBe(1000);
  });
});

describe("spin", () => {
  it("cannot last forever even if nobody touches you", () => {
    const sim = new Sim([{ id: 0, build: { ...base, tip: "needle" } }]);
    sim.launch(0, 1, 0);
    const log = run(sim, 150);
    expect(log.some((e) => e.k === "out" && e.how === "spinout")).toBe(true);
  });
  it("is cheaper to dash with wind", () => {
    const sim = pair({ element: "wind" }, { element: "fire" });
    sim.dash(0, 0, 1);
    sim.dash(1, 0, 1);
    expect(sim.get(0)!.spin - sim.get(1)!.spin).toBe(15);
  });
});

describe("hits", () => {
  it("hurt the blade being struck more than the striker", () => {
    const sim = pair();
    sim.blades[0].vx = 13;
    const log = run(sim, 0.6);
    expect(log.some((e) => e.k === "hit")).toBe(true);
    expect(sim.get(1)!.spin).toBeLessThan(sim.get(0)!.spin);
  });
  it("credit the last rival who touched you, and burst a blade that is nearly dead", () => {
    const sim = pair();
    sim.blades[0].vx = 14;
    sim.blades[1].spin = 60;
    const out = run(sim, 0.6).find((e) => e.k === "out");
    expect(out).toMatchObject({ id: 1, by: 0, how: "burst" });
  });
  it("never blow up the numbers", () => {
    for (let seed = 1; seed < 40; seed++) {
      const r = duel({ ...base, core: "wild" }, { ...base, core: "wild", ring: "hammer" }, seed);
      expect(Number.isFinite(r.time)).toBe(true);
      expect(r.winner).not.toBe(-1);
    }
  });
});

describe("walls", () => {
  const shoot = (angle: number, spin: number, core: Build["core"] = "leech") => {
    const sim = pair({ core });
    const b = sim.blades[0];
    sim.blades[1].x = 0;
    Object.assign(b, { spin, x: Math.cos(angle) * 5, y: Math.sin(angle) * 5, vx: Math.cos(angle) * 15, vy: Math.sin(angle) * 15 });
    if (core === "wild") b.special = 5;
    return { sim, log: run(sim, 0.8) };
  };
  it("throw a weak blade out through a gap", () => {
    expect(shoot(GAPS[0], 250).log.some((e) => e.k === "out" && e.how === "ringout")).toBe(true);
  });
  it("hold a healthy blade at the same gap", () => {
    expect(shoot(GAPS[0], 1000).log.some((e) => e.k === "out")).toBe(false);
  });
  it("never let a wild blade ring itself out", () => {
    expect(shoot(GAPS[0], 250, "wild").log.some((e) => e.k === "out" && e.how === "ringout")).toBe(false);
  });
  it("keep everyone else inside", () => {
    const { sim } = shoot(GAPS[0] + 1, 400);
    expect(Math.hypot(sim.blades[0].x, sim.blades[0].y)).toBeLessThanOrEqual(ARENA - BLADE + 0.2);
  });
});

describe("cores", () => {
  const charge = (sim: Sim, id: number) => ((sim.get(id)!.meter = 100), sim.special(id));
  it("leech moves spin from the target to you", () => {
    const sim = pair({ core: "leech" });
    sim.blades[0].spin = 500;
    charge(sim, 0);
    sim.blades[0].vx = 13;
    const hit = run(sim, 0.6).find((e) => e.k === "hit");
    expect(hit?.k === "hit" && hit.steal).toBeGreaterThan(3);
  });
  it("overdrive goes past the cap, then burns out", () => {
    const sim = pair({ core: "overdrive" });
    charge(sim, 0);
    expect(sim.get(0)!.spin).toBeGreaterThan(1000);
    expect(run(sim, 4.1).some((e) => e.k === "burnout")).toBe(true);
  });
  it("need a full meter", () => {
    expect(pair().special(0)).toBe(false);
  });
});

describe("match", () => {
  it("plays bots through three rounds to a champion, with more only to break a tie", () => {
    for (let seed = 1; seed < 9; seed++) {
      const m = new Match(seed);
      for (let i = 0; i < 4; i++) m.addBot();
      m.start();
      for (let i = 0; i < 60 * 1200 && m.phase !== "matchEnd"; i++) {
        m.tick(1 / 60, 0);
        if (m.phase === "roundEnd" && m.clock > 3) {
          expect(m.round < ROUNDS || m.tied).toBe(true);
          m.start();
        }
        m.events.length = 0;
      }
      expect(m.phase).toBe("matchEnd");
      expect(m.round).toBeGreaterThanOrEqual(ROUNDS);
      const champion = m.seats[m.champion]!;
      expect(m.players.every((s) => s === champion || s.score < champion.score)).toBe(true);
      for (const s of m.players) {
        expect(s.rounds.length).toBe(m.round);
        expect(s.rounds.reduce((a, b) => a + b, 0)).toBe(s.score);
      }
    }
  });
  it("ignores a rip long before GO, accepts one just before, and launches sleepers weakly", () => {
    const m = new Match(5);
    m.join(0, "A", STARTERS[0].build, true, true);
    m.join(1, "B", STARTERS[1].build, true, true);
    m.start();
    m.rip(0, 1);
    expect(m.seats[0]!.ripped).toBeNull();
    while (m.untilGo > 0.2) m.tick(1 / 60, 0);
    m.rip(0, 1);
    while (m.phase === "countdown" || m.clock < 2) m.tick(1 / 60, 0);
    expect(m.seats[0]!.ripped).toBe(1);
    expect(m.seats[1]!.ripped).toBe(0.05);
  });
  it("lets a newcomer take over a bot's seat and points, but only from the next round and once ready", () => {
    const m = new Match(5);
    m.join(0, "A", base, true, true);
    m.addBot();
    m.addBot();
    m.start();
    const bot = m.seats[1]!;
    m.join(1, "Late", base, false);
    expect(m.seats[1]).toBe(bot);
    const round = () => {
      for (let i = 0; i < 60 * 300 && (m.phase === "countdown" || m.phase === "fight"); i++) m.tick(1 / 60, 0);
      bot.score = 4;
    };
    round();
    expect(m.phase).toBe("roundEnd");
    m.start();
    expect(m.seats[1]!.name).toBe(bot.name);
    m.join(1, "Late", base, true);
    round();
    m.start();
    expect(m.seats[1]).toMatchObject({ name: "Late", bot: false, score: 4, gain: 0, ready: true });
    expect(m.newcomers.size).toBe(0);
  });
  it("counts what each round paid, and plays on while the lead is shared", () => {
    const m = new Match(5);
    m.addBot();
    m.addBot();
    m.start();
    for (const s of m.players) s.score = 5;
    expect(m.tied).toBe(false);
    m.round = ROUNDS;
    expect(m.tied).toBe(true);
    while (m.phase !== "roundEnd" && m.phase !== "matchEnd") m.tick(1 / 60, 0);
    const paid = m.players.map((s) => s.gain);
    expect(paid).toEqual(m.players.map((s) => s.score - 5));
    expect(m.phase === "matchEnd").toBe(paid[0] !== paid[1]);
  });
  it("never shows two blades under one name", () => {
    const m = new Match(5);
    m.join(0, "Anvil", base, true);
    m.join(1, "Anvil", base, true);
    m.join(0, "Anvil", base, true);
    m.join(1, "Anvil", base, true);
    m.addBot();
    const bot = m.seats[2]!.name;
    m.join(3, bot, base, true);
    expect(m.players.map((s) => s.name).slice(0, 2)).toEqual(["Anvil", "Anvil 2"]);
    expect(m.seats[3]!.name).toBe(bot);
    expect(new Set(m.players.map((s) => s.name)).size).toBe(4);
  });
  it("will not start until everyone is ready", () => {
    const m = new Match(5);
    m.join(0, "A", base, true);
    m.join(1, "B", base, false);
    m.start();
    expect(m.phase).toBe("lobby");
  });
});

describe("lesson", () => {
  let shown = 0;
  /** Plays along perfectly until the lesson or `until` stops it. */
  const follow = (m: Match, until: (m: Match) => boolean) => {
    const steps: string[] = [];
    let since = 0;
    for (let i = 0; i < 60 * 200 && m.lesson && !until(m); i++) {
      if (steps.at(-1) !== m.lesson.step) {
        steps.push(m.lesson.step);
        since = i;
      }
      // Long enough to read how a match is won.
      if (m.lesson.step === "points") shown = (i - since) / 60;
      for (const s of m.players.filter((p) => !p.bot)) {
        if (m.phase === "fight") m.rip(s.id, 0.8);
        const b = m.sim!.get(s.id)!;
        const at = m.marker(s.id);
        m.steer(s.id, at ? at.x - b.x : 0, at ? at.y - b.y : 0);
        if (m.lesson.step === "dash") m.dash(s.id, 1, 0);
        m.special(s.id);
      }
      m.tick(1 / 60, 0);
      m.events.length = 0;
    }
    return steps;
  };
  const lobby = (taught: boolean) => {
    const m = new Match(5);
    m.join(0, "A", STARTERS[0].build, true, true);
    m.join(1, "B", STARTERS[1].build, true, taught);
    m.addBot();
    return m;
  };
  it("runs before the match when someone is new, teaches every move, then starts round one", () => {
    const m = lobby(false);
    m.start();
    expect(m.round).toBe(0);
    expect(m.sim!.blades.map((b) => b.id)).toEqual([0, 1]);
    expect(follow(m, () => false)).toEqual(Object.keys(LESSON));
    expect(shown).toBeGreaterThan(LESSON.points.secs - 0.5);
    expect(m).toMatchObject({ phase: "countdown", round: 1, lesson: null });
    expect(m.sim!.blades.length).toBe(3);
    expect(m.players.every((s) => s.score === 0 && !s.rounds.length)).toBe(true);
  });
  it("is left out when everybody knows the moves, or when skipped", () => {
    const m = lobby(true);
    m.start();
    expect(m.lesson).toBeNull();
    expect(m.round).toBe(1);
    const n = lobby(false);
    n.start();
    n.skip();
    expect(n).toMatchObject({ round: 1, lesson: null });
    expect(n.seats[1]!.taught).toBe(true);
  });
  it("returns to the lobby when it was asked for there, even for one player alone", () => {
    const m = new Match(5);
    m.learn();
    expect(m.lesson).toBeNull();
    m.join(0, "A", STARTERS[0].build, true);
    m.learn();
    follow(m, () => false);
    expect(m.phase).toBe("lobby");
  });
  it("knocks nobody out and never gets stuck on someone who does nothing", () => {
    const m = lobby(false);
    m.start();
    let secs = 0;
    while (m.lesson && secs < 200) {
      m.tick(1 / 60, 0);
      expect(m.sim!.living.length).toBeGreaterThan(1);
      secs += 1 / 60;
    }
    expect(m.round).toBe(1);
    expect(secs).toBeLessThan(120);
  });
});

describe("phone messages", () => {
  it("clamps and rejects rubbish", () => {
    expect(parsePad("nope")).toBeNull();
    expect(parsePad('{"t":"i","x":99,"y":"a","n":1}')).toEqual({ t: "i", x: 1, y: 0, n: 1 });
    expect(parsePad('{"t":"hello","name":"<b>Al</b>","build":{"core":"god","dir":-1}}')).toMatchObject({ name: "bAlb", build: { core: "wild", dir: -1 } });
    expect(parsePad('{"t":"hello","build":{"core":"constructor"}}')).toMatchObject({ build: { core: "wild" } });
  });
});
