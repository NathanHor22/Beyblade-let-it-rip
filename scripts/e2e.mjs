// Plays a whole match in real browsers: one big screen, three phones and a bot.
//   node scripts/e2e.mjs [site] [folder for screenshots] [--video]
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";

const site = process.argv[2] ?? "http://localhost:5173";
const out = process.argv[3] ?? "test-results";
mkdirSync(out, { recursive: true });
let failed = 0;
const ok = (name, pass, more = "") => {
  console.log(pass ? "ok  " : "FAIL", name, more);
  if (!pass) failed++;
};

const gpu = ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ args: process.platform === "win32" ? gpu : [] });
const errors = [];
const watch = (page, who) => {
  page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${who}: ${m.text()}`));
};

const video = process.argv.includes("--video") ? { recordVideo: { dir: `${out}/video`, size: { width: 1280, height: 720 } } } : {};
const screen = await (await browser.newContext({ viewport: video.recordVideo ? { width: 1280, height: 720 } : { width: 1600, height: 900 }, ...video })).newPage();
watch(screen, "screen");
await screen.goto(`${site}/?debug&screen`);
const opening = screen.locator("#production-intro");
await screen.locator("#production-intro.is-play").waitFor({ timeout: 20_000 });
await screen.waitForTimeout(3300);
await screen.screenshot({ path: `${out}/0-opening.png` });
await opening.waitFor({ state: "detached", timeout: 60_000 });
ok("the opening clears and leaves the start button selected", await screen.evaluate(() => document.activeElement?.textContent === "Open the pit"));
await screen.waitForTimeout(3500);
await screen.screenshot({ path: `${out}/1-title.png` });
await screen.getByRole("button", { name: "Open the pit" }).click();
const code = (await screen.locator(".code").textContent()).trim();
ok("room opened", /^[A-Z]{4}$/.test(code), code);

const phones = [];
for (let i = 0; i < 3; i++) {
  const page = await (await browser.newContext({ ...devices["iPhone 14"], defaultBrowserType: undefined })).newPage();
  watch(page, `phone ${i}`);
  await page.addInitScript(() => {
    window.flashes = [];
    new MutationObserver((all) => {
      for (const m of all) for (const n of m.addedNodes) if (n.classList?.contains("flash")) window.flashes.push(performance.now());
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${site}/j/${code}?touch&debug`);
  await page.getByRole("button", { name: "Ready", exact: true }).waitFor();
  phones.push(page);
}
await phones[0].screenshot({ path: `${out}/2-garage.png` });
const picks = [["Wild", "Fire"], ["Overdrive", "Wind"], ["Leech", "Frost"]];
for (const [i, [core, element]] of picks.entries()) {
  await phones[i].getByRole("radio", { name: core }).click();
  await phones[i].getByRole("navigation").getByRole("button", { name: /^Element/ }).click();
  await phones[i].getByRole("radio", { name: element }).click();
}
await phones[1].getByRole("navigation").getByRole("button", { name: /^Ring/ }).click();
await phones[1].waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
await phones[1].screenshot({ path: `${out}/3-garage-ring.png` });
for (const p of phones) await p.getByRole("button", { name: "Ready", exact: true }).click();
await phones[0].getByText("You're Red").waitFor();
await screen.getByRole("button", { name: "Add a bot" }).click();
await screen.waitForTimeout(1500);
await screen.screenshot({ path: `${out}/4-lobby.png` });
await phones[0].screenshot({ path: `${out}/5-waiting.png` });
ok("all seats filled", (await screen.locator(".plate.is-ready").count()) === 4);
ok("only the first phone can start", (await phones[0].getByRole("button", { name: "Start the fight" }).count()) === 1 && (await phones[1].getByRole("button", { name: "Start the fight" }).count()) === 0);
await phones[0].getByRole("button", { name: "Start the fight" }).click();

const state = () => screen.evaluate(() => { const m = window.game.match; return { phase: m.phase, round: m.round, scores: m.seats.map((s) => s?.score), ripped: m.seats.map((s) => s?.ripped), direct: [...window.game.link.direct], fps: Math.round(window.stage.fps), q: window.stage.world.quality }; });
const swipe = async (p) => {
  await p.evaluate(() => {
    const send = (type, x, y) => document.body.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, bubbles: true }));
    send("pointerdown", 200, 300);
    setTimeout(() => send("pointermove", 200, 390), 30);
    setTimeout(() => send("pointerup", 200, 390), 60);
  });
};
// Hold a direction, as a thumb would.
const steer = (p, x, y) => p.evaluate(([x, y]) => {
  const send = (type, a, b) => document.body.dispatchEvent(new PointerEvent(type, { pointerId: 9, clientX: a, clientY: b, bubbles: true }));
  if (!window.held) send("pointerdown", 200, 400);
  window.held = true;
  send("pointermove", 200 + x * 80, 400 - y * 80);
}, [x, y]);

// New phones get the lesson first. Play it with nothing but phone input.
const step = () => screen.evaluate(() => window.game.match.lesson?.step ?? "over");
await screen.waitForFunction(() => window.game.match.lesson?.step === "rip");
await screen.waitForTimeout(1500);
await screen.screenshot({ path: `${out}/lesson-1-rip.png` });
await phones[0].locator(".rip.now").waitFor();
await Promise.all(phones.map(swipe));
const learned = [];
const lessonBegan = Date.now();
while (Date.now() - lessonBegan < 90_000) {
  const now = await step();
  if (now === "over" || now === "points") break;
  if (learned.at(-1) !== now) {
    learned.push(now);
    await screen.waitForTimeout(500);
    await screen.screenshot({ path: `${out}/lesson-${learned.length}-${now}.png` });
    await phones[0].screenshot({ path: `${out}/lesson-${learned.length}-${now}-phone.png` });
  }
  if (now === "steer") {
    const ways = await screen.evaluate(() => [0, 1, 2].map((i) => {
      const to = window.game.match.marker(i);
      const b = window.game.match.sim.get(i);
      const l = to ? Math.hypot(to.x - b.x, to.y - b.y) || 1 : 1;
      return to ? [(to.x - b.x) / l, (to.y - b.y) / l] : [0, 0];
    }));
    await Promise.all(phones.map((p, i) => steer(p, ...ways[i])));
  } else if (now === "dash") for (const p of phones) await p.keyboard.press(" ");
  else if (now === "special") for (const p of phones) await p.keyboard.press("e");
  await screen.waitForTimeout(90);
}
ok("the lesson teaches every move", learned.join() === "rip,steer,dash,special" && (await step()) === "points", `${learned} in ${((Date.now() - lessonBegan) / 1000).toFixed(0)}s`);
await screen.waitForTimeout(700);
await screen.screenshot({ path: `${out}/lesson-5-points.png` });
await screen.waitForFunction(() => window.game.match.round === 1 && window.game.match.phase === "countdown", null, { timeout: 20_000 });
ok("round one follows the lesson, bot included", (await screen.evaluate(() => window.game.match.sim.blades.length)) === 4);
await screen.waitForTimeout(2300);
await screen.screenshot({ path: `${out}/6-countdown.png` });
await phones[0].screenshot({ path: `${out}/7-aim.png` });
await phones[0].locator(".rip.now").waitFor();
await Promise.all(phones.map(swipe));
await phones[0].waitForTimeout(600);
ok("the phone shows how good the rip was", /\d+%/.test(await phones[0].locator("main").innerText()));
await phones[0].screenshot({ path: `${out}/8-ripped.png` });
await screen.waitForFunction(() => window.game.match.phase === "fight" && window.game.match.sim.time > 0.6);
const s1 = await state();
ok("every phone's rip counted", s1.ripped.slice(0, 3).every((v) => v > 0.3), JSON.stringify(s1.ripped));
ok("phones are connected directly", s1.direct.length === 3, JSON.stringify(s1.direct));

// Hold right on phone 0 and check the blade obeys.
await steer(phones[0], 1, 0);
await screen.waitForTimeout(250);
const right = await screen.evaluate(() => window.game.match.sim.get(0).sx);
await steer(phones[0], -1, 0);
await screen.waitForTimeout(250);
const left = await screen.evaluate(() => window.game.match.sim.get(0).sx);
ok("steering reaches the blade both ways", right > 0.9 && left < -0.9, `${right} ${left}`);
await phones[0].screenshot({ path: `${out}/9-fight-phone.png` });
await screen.screenshot({ path: `${out}/10-fight.png` });

// Chase the nearest rival until somebody wins the match.
let shots = 0;
const seen = new Set();
let rounds = 0;
const began = Date.now();
let from = began;
while (Date.now() - began < 420_000) {
  const s = await state();
  if (s.phase === "matchEnd") break;
  if ((s.phase === "countdown" || s.phase === "fight") && s.ripped[0] === null && (await phones[0].locator(".rip.now").count())) await Promise.all(phones.map(swipe));
  if (s.phase === "fight") {
    const aims = await screen.evaluate(() => {
      const { sim } = window.game.match;
      return [0, 1, 2].map((i) => {
        const me = sim.get(i);
        if (!me?.alive || !me.launched) return null;
        const foe = sim.living.filter((b) => b.id !== i).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
        if (!foe) return null;
        const l = Math.hypot(foe.x - me.x, foe.y - me.y) || 1;
        return [(foe.x - me.x) / l, (foe.y - me.y) / l, me.meter >= 100];
      });
    });
    await Promise.all(phones.map(async (p, i) => {
      const a = aims[i];
      if (!a) return;
      await steer(p, a[0], a[1]);
      if (a[2]) await p.keyboard.press("e");
      else if (Math.random() < 0.06) await p.keyboard.press(" ");
    }));
    const call = await screen.evaluate(() => window.game.view.callouts.at(-1)?.text ?? "");
    if (call && !seen.has(call)) {
      seen.add(call);
      await screen.screenshot({ path: `${out}/call-${call.replace(/\W/g, "")}.png` });
    }
    if (shots < 10 && Math.random() < 0.25) await screen.screenshot({ path: `${out}/fight-${shots++}.png` });
  } else if (s.phase === "roundEnd" && s.round > rounds) {
    rounds = s.round;
    const now = Date.now();
    console.log(`     round ${rounds}: ${((now - from) / 1000).toFixed(0)}s real, ${(await screen.evaluate(() => window.game.match.sim.time)).toFixed(0)}s of play, scores ${s.scores}`);
    from = now;
    await screen.waitForTimeout(900);
    if (rounds === 1) {
      await screen.screenshot({ path: `${out}/11-round.png` });
      await phones[0].screenshot({ path: `${out}/12-round-phone.png` });
    }
  }
  await screen.waitForTimeout(60);
}
const end = await state();
ok("a match was won", end.phase === "matchEnd", JSON.stringify(end));
ok("it took three rounds, or more only to break a tie", end.round === 3 || (end.round > 3 && rounds === end.round - 1), `${end.round} rounds in ${((Date.now() - began) / 1000).toFixed(0)}s`);
await screen.waitForTimeout(1500);
await screen.screenshot({ path: `${out}/13-champion.png` });
await phones[0].screenshot({ path: `${out}/14-champion-phone.png` });
const busiest = await Promise.all(phones.map((p) => p.evaluate(() => Math.max(0, ...window.flashes.map((t) => window.flashes.filter((u) => u >= t && u < t + 1000).length)))));
ok("no phone flashes more than three times a second", busiest.every((n) => n <= 3), JSON.stringify(busiest));
await phones[1].reload();
await phones[1].getByText("Your blade is waiting").waitFor({ timeout: 8000 });
ok("a refreshed phone keeps its seat", (await screen.evaluate(() => window.game.match.seats[1]?.connected)) === true);
await phones[0].getByRole("button", { name: "Back to the lobby" }).click();
await screen.getByText("Scan to join").waitFor();
ok("back in the lobby", true);
ok("no errors in any browser", !errors.length, errors.slice(0, 6).join("\n     "));
await screen.context().close();
await browser.close();
process.exit(failed ? 1 : 0);
