// End to end check of the room server. Start it with `pnpm --filter room dev`, then run this.
const base = process.argv[2] ?? "http://localhost:8787";
const Origin = process.argv[3] ?? "http://localhost:5173";
const ok = (name, pass) => { console.log(pass ? "ok  " : "FAIL", name); if (!pass) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const join = (code, id) => new Promise((res) => {
  const ws = new WebSocket(`${base.replace("http", "ws")}/rooms/${code}?id=${id}`, { headers: { Origin } });
  const got = []; ws.onmessage = (e) => got.push(e.data); ws.onopen = () => res({ ws, got }); ws.onerror = () => res({ ws, got, failed: true });
});
ok("strangers are refused", (await fetch(base + "/rooms", { method: "POST", headers: { Origin: "https://evil.example" } })).status === 403);
const { code, key } = await (await fetch(base + "/rooms", { method: "POST", headers: { Origin } })).json();
ok("room code " + code, /^[A-Z]{4}$/.test(code));
const host = await join(code, key);
const pads = [];
for (let i = 0; i < 4; i++) pads.push(await join(code, "phone-number-" + i));
await wait(300);
ok("four seats in order", pads.every((p, i) => p.got.includes(`{"t":"joined","seat":${i}}`)));
const fifth = await join(code, "phone-number-9"); await wait(200);
ok("fifth phone is told the room is full", fifth.got.includes('{"t":"full"}'));
const nowhere = await join("QQQQ", "phone-number-9"); await wait(200);
ok("unknown room is reported", nowhere.got.includes('{"t":"noroom"}'));
pads[2].ws.send('{"t":"sp"}'); host.ws.send('1{"t":"go","ms":5}'); host.ws.send('*{"t":"x"}'); await wait(200);
ok("phone reaches the screen with its seat", host.got.includes('2{"t":"sp"}'));
ok("screen reaches one phone", pads[1].got.includes('{"t":"go","ms":5}') && !pads[0].got.includes('{"t":"go","ms":5}'));
ok("screen reaches everyone", pads.every((p) => p.got.includes('{"t":"x"}')));
const t0 = performance.now(); const trips = [];
for (let i = 0; i < 40; i++) { const s = performance.now(); const n = host.got.length; pads[0].ws.send('{"t":"i"}'); while (host.got.length === n) await wait(1); trips.push(performance.now() - s); }
trips.sort((a, b) => a - b); console.log(`     phone to screen: median ${trips[20].toFixed(0)}ms, 95% under ${trips[37].toFixed(0)}ms`);
pads[3].ws.close(); await wait(300);
ok("screen hears a phone leave", host.got.includes('{"t":"pad","seat":3,"on":false}'));
const back = await join(code, "phone-number-3"); await wait(300);
ok("same phone gets its seat back", back.got.includes('{"t":"joined","seat":3}'));
host.ws.close(); await wait(300);
ok("phones hear the screen leave", pads[0].got.includes('{"t":"host","on":false}'));
const again = await join(code, key); await wait(300);
ok("screen can refresh and see who is here", [0, 1, 2, 3].every((s) => again.got.includes(`{"t":"pad","seat":${s},"on":true}`)));
process.exit();
