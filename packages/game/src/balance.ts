import { Bot } from "./bot.ts";
import { CORES, DISCS, ELEMENTS, RINGS, TIPS, randomBuild, type Build } from "./parts.ts";
import { Sim, rng } from "./sim.ts";

/** Plays bot duels where only one part differs, and prints how often each option wins. */

export function duel(a: Build, b: Build, seed: number) {
  const rand = rng(seed);
  const flip = rand() < 0.5;
  const seats = flip ? [1, 0] : [0, 1];
  const sim = new Sim([{ id: seats[0], build: a }, { id: seats[1], build: b }], seed);
  const bots = [new Bot(0, rand, 0.75), new Bot(1, rand, 0.75)];
  for (const s of seats) sim.launch(s, 0.4 + rand() * 0.6, (rand() - 0.5) * 0.8);
  let hits = 0;
  while (sim.living.length > 1 && sim.time < 150) {
    for (const t of bots) t.think(sim);
    sim.step();
    for (const e of sim.events) if (e.k === "hit" && e.power > 0.2) hits++;
    if (sim.living.length > 1) sim.events.length = 0;
  }
  const out = sim.events.find((e) => e.k === "out");
  return { winner: sim.living.length === 1 ? (sim.living[0].id === seats[0] ? 0 : 1) : -1, time: sim.time, how: out?.k === "out" ? out.how : null, hits };
}

if (process.argv[1]?.endsWith("balance.ts")) {
  const N = Number(process.argv[2] ?? 1700);
  const rand = rng(99);
  let time = 0, count = 0, hits = 0;
  const how: Record<string, number> = {};
  const lengths: number[] = [];
  const run = <K extends keyof Build>(slot: K, options: Build[K][]) => {
    console.log(`\n${slot}`);
    for (const row of options) {
      const cells: string[] = [];
      let total = 0, n = 0;
      for (const col of options) {
        if (col === row) { cells.push("   -  "); continue; }
        let win = 0, played = 0;
        for (let i = 0; i < N; i++) {
          const base = randomBuild(rand);
          const r = duel({ ...base, [slot]: row }, { ...randomBuild(rand), [slot]: col }, Math.floor(rand() * 1e9));
          if (r.winner >= 0) { played++; if (r.winner === 0) win++; }
          time += r.time; hits += r.hits; count++; lengths.push(r.time);
          if (r.how) how[r.how] = (how[r.how] ?? 0) + 1;
        }
        total += win; n += played;
        cells.push(((win / played) * 100).toFixed(1).padStart(5) + "%");
      }
      console.log(String(row).padEnd(11), cells.join(" "), "  avg", ((total / n) * 100).toFixed(1) + "%");
    }
  };
  run("core", Object.keys(CORES) as Build["core"][]);
  run("element", Object.keys(ELEMENTS) as Build["element"][]);
  run("ring", Object.keys(RINGS) as Build["ring"][]);
  run("disc", Object.keys(DISCS) as Build["disc"][]);
  run("tip", Object.keys(TIPS) as Build["tip"][]);
  lengths.sort((a, b) => a - b);
  console.log(`\n${count} duels, average ${(time / count).toFixed(1)}s, middle 80% ${lengths[Math.floor(count * 0.1)].toFixed(0)}-${lengths[Math.floor(count * 0.9)].toFixed(0)}s, ${(hits / count).toFixed(1)} real hits each`);
  console.log(Object.entries(how).map(([k, v]) => `${k} ${((v / count) * 100).toFixed(0)}%`).join(", "));
}
