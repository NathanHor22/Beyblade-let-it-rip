// Photographs each element in the real game for the garage. Needs `pnpm dev` running.
//   node art/elements.mjs art/build/elements
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const out = process.argv[2] ?? "art/build/elements";
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: process.platform === "win32" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] : [] });
let failed = false;
for (const el of ["fire", "wind", "lightning", "frost"]) {
  const p = await b.newPage({ viewport: { width: 840, height: 620 } });
  p.on("pageerror", (e) => { failed = true; console.log("page error:", e.message); });
  await p.goto("http://localhost:5173/demo.html?close=0&d=6.2&n=2");
  await p.waitForFunction(() => window.match?.sim, null, { timeout: 60_000 });
  await p.evaluate((el) => {
    match.seats[0].build = { ...match.seats[0].build, element: el, core: "leech" };
    match.sim.blades[0].build = match.seats[0].build;
  }, el);
  await p.waitForFunction(() => match.phase === "fight" && match.sim.time > 1, null, { timeout: 60_000 });
  // One blade on a steady lap, dashing, with nobody to run into.
  await p.evaluate((el) => {
    const s = match.sim;
    const [me, other] = s.blades;
    Object.assign(other, { x: 0, y: 0, alive: true });
    let a = 2.2;
    s.step = () => {
      s.time += 1 / 120;
      a += (el === "fire" || el === "wind" ? 2.1 : 0.5) / 120;
      const r = 4.2;
      const v = r * (el === "fire" || el === "wind" ? 2.1 : 0.5);
      Object.assign(me, { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: -Math.sin(a) * v, vy: Math.cos(a) * v, spin: 850, meter: 60, special: 0, dashTime: el === "fire" ? 0 : 0.2, wear: 0.2, burn: 0, chill: 0 });
      Object.assign(other, { x: Math.cos(a) * -8, y: Math.sin(a) * -8, vx: 0, vy: 0, spin: 850, dashTime: 0, special: 0, burn: 0, chill: 0 });
    };
  }, el);
  await p.waitForTimeout(2400);
  for (let i = 0; i < 6; i++) {
    await p.screenshot({ path: `${out}/${el}-${i}.png` });
    await p.waitForTimeout(260);
  }
  await p.close();
}
await b.close();
process.exit(failed ? 1 : 0);
