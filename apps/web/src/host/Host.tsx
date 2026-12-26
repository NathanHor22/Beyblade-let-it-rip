import { MISSED_RIP, GAME_NAME, MAX_SPIN, ROUNDS } from "@ripcore/game";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Game, type SeatPlate, type View } from "./game.ts";
import "./host.css";
import { ink } from "./ink.ts";
import { introOver, introStill } from "./intro.ts";
import { Lesson } from "./Lesson.tsx";
import { Stage } from "./stage.ts";

/** Keeps a keyboard or TV remote on a useful button, without pulling it off one that is in use. */
function useFocus(on = true) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const at = document.activeElement as HTMLButtonElement | null;
    if (on && (!at || at === document.body || at.disabled)) ref.current?.focus();
  });
  return ref;
}

export default function Host() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useMemo(() => new Game(), []);
  const view = useSyncExternalStore(game.subscribe, game.snapshot);
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState(false);
  const [broken, setBroken] = useState("");
  const [panel, setPanel] = useState(false);
  const gear = useRef<HTMLButtonElement>(null);
  const close = () => {
    setPanel(false);
    gear.current?.focus();
  };

  useEffect(() => {
    let frame = 0;
    let live = true;
    // React runs effects twice in development. Waiting a beat keeps that to a single 3D scene.
    const begin = setTimeout(async () => {
      try {
        const stage = new Stage(canvas.current!);
        await stage.load();
        await introStill;
        if (!live) return;
        game.attach(stage);
        if (import.meta.env.DEV || new URLSearchParams(location.search).has("debug")) Object.assign(window, { game, stage });
        const loop = (t: number) => {
          stage.frame(t);
          game.tick(t);
          frame = requestAnimationFrame(loop);
        };
        // The first frame prepares every shader and can take a second. Draw it before the opening clears.
        loop(performance.now());
        setLoaded(true);
      } catch (e) {
        setBroken(e instanceof Error ? e.message : String(e));
      }
    }, 50);
    return () => {
      live = false;
      clearTimeout(begin);
      cancelAnimationFrame(frame);
    };
  }, [game]);

  useEffect(() => {
    if (loaded || broken) void introOver().then(() => setShown(true));
  }, [loaded, broken]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanel((p) => !p);
      if (e.key === "f" && !e.metaKey && !e.ctrlKey) toggleFull();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  if (broken) {
    return (
      <main className="host broken">
        <h1>No 3D here</h1>
        <p>This screen could not start the 3D view. Try Chrome or Edge on a laptop, with hardware acceleration switched on.</p>
        <p className="fine">{broken}</p>
      </main>
    );
  }

  const inPit = view.screen === "pit";
  return (
    <main className={`host at-${inPit ? view.phase : "title"}`}>
      <canvas ref={canvas} aria-hidden="true" />
      {inPit && (view.phase === "lobby" || view.phase === "countdown" || view.phase === "fight") && <Tags game={game} view={view} />}
      {!inPit && <Title view={view} loaded={loaded} shown={shown} open={() => void game.open()} />}
      {inPit && view.phase === "lobby" && <Lobby game={game} view={view} />}
      {inPit && view.phase !== "lobby" && <Hud game={game} view={view} />}
      {inPit && (view.phase === "roundEnd" || view.phase === "matchEnd") && <Result game={game} view={view} />}
      {inPit && view.line === "lost" && <p className="lost painted" role="status">Connection dropped. Reconnecting…</p>}
      <button ref={gear} className="btn gear" onClick={() => setPanel(!panel)} aria-expanded={panel}>Settings</button>
      {panel && <Panel game={game} view={view} close={close} />}
    </main>
  );
}

const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}));

/** Everyone's name, in their colour, riding above their own blade. */
function Tags({ game, view }: { game: Game; view: View }) {
  const tags = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const move = (stage: Stage) => tags.current.forEach((el, id) => {
      const at = el && stage.spot(id);
      if (!el) return;
      el.style.visibility = at ? "visible" : "hidden";
      if (at) el.style.transform = `translate(${(Math.min(0.96, Math.max(0.04, at.x)) * innerWidth).toFixed(1)}px, ${(Math.max(0.07, at.y) * innerHeight).toFixed(1)}px)`;
    });
    game.drawn.add(move);
    return () => void game.drawn.delete(move);
  }, [game]);
  return (
    <div className="tags" aria-hidden="true">
      {view.seats.map((s, i) => s && (
        <div key={i} ref={(el) => void (tags.current[i] = el)} style={{ ...ink(i), "--len": Math.max(8, s.name.length) } as CSSProperties}>
          <b className={s.bot ? "bot" : ""}>{s.name}</b>
        </div>
      ))}
    </div>
  );
}

function Title({ view, loaded, shown, open }: { view: View; loaded: boolean; shown: boolean; open: () => void }) {
  const waiting = !loaded || view.screen === "loading";
  const go = useFocus(!waiting && shown);
  return (
    <section className="title">
      <h1><img src="/assets/ui/sign.webp" width={1506} height={534} alt={GAME_NAME} /></h1>
      <p>Four rusted blades, one pit. This is the big screen. Your phones are the launchers.</p>
      {view.screen === "error" && <p className="error" role="alert">{view.error}</p>}
      <button ref={go} className="btn main" onClick={open} disabled={waiting}>
        {!loaded ? "Warming up" : view.screen === "loading" ? "Opening" : view.screen === "error" ? "Try again" : "Open the pit"}
      </button>
    </section>
  );
}

function Lobby({ game, view }: { game: Game; view: View }) {
  const url = `${location.origin}/j/${view.code}`;
  const [qr, setQr] = useState("");
  useEffect(() => void QRCode.toString(url, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: "#0d0b0a", light: "#ebe3d3" } }).then(setQr), [url]);
  const people = view.seats.filter((s) => s && !s.bot);
  const waiting = view.seats.filter((s) => s && !s.ready).map((s) => s!.name);
  const filled = view.seats.filter(Boolean).length;
  const hint = filled < 2 ? "Needs two blades. Scan in, or add a bot." : waiting.length ? `Waiting for ${waiting.join(" and ")} to tap Ready` 
    : view.anyNew ? "Ready. New players get a quick lesson first." : "Everyone is ready";
  const ready = view.canStart && !!people.length;
  const start = useFocus(ready);
  const add = useFocus(!ready && filled < 4);
  return (
    <section className="lobby">
      <div className="join panel-metal">
        <h2 className="sprayed">Scan to join</h2>
        <div className="qr" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="where">or open <b>{location.host}</b> and enter</p>
        <p className="code">{[...view.code].map((c, i) => <span key={i} className="painted">{c}</span>)}</p>
      </div>
      <div className="roster">
        {view.seats.map((s, i) => (s ? <Plate key={i} s={s} /> : <div key={i} className="plate painted empty"><i className="badge painted" /><b className="who painted"><span className="sprayed">Open seat</span></b><span>Scan the code</span></div>))}
      </div>
      <div className="go">
        <p role="status">{hint}</p>
        <button className="btn" onClick={() => game.learn()} disabled={!view.canLearn}>How to play</button>
        <button ref={add} className="btn" onClick={() => game.addBot()} disabled={filled === 4}>Add a bot</button>
        <button className="btn" onClick={() => game.removeBot()} disabled={!view.seats.some((s) => s?.bot)}>Remove a bot</button>
        <button ref={start} className="btn main" onClick={() => game.start()} disabled={!ready}>Start the fight</button>
      </div>
    </section>
  );
}

function Plate({ s }: { s: SeatPlate }) {
  return (
    <div className={`plate painted ${s.ready ? "is-ready" : ""}`} style={{ ...ink(s.id), "--len": Math.max(8, s.name.length) } as CSSProperties}>
      <i className="badge painted"><i className={`lamp ${s.ready && s.here ? "on" : ""}`} /></i>
      <b className="who painted"><span className="sprayed">{s.name}</span></b>
      <span>{s.build}</span>
      <em>{!s.here ? "Lost signal" : s.bot ? "Bot" : s.ready ? "Ready" : "Building"}</em>
    </div>
  );
}

const LIGHTS = 16;

/** One player's rusted plate. The lights and the lamp are driven straight from the fight, not through React. */
function Corner({ s, view, plate }: { s: SeatPlate; view: View; plate: (el: HTMLDivElement | null) => void }) {
  const rip = view.rips[s.id];
  return (
    <div ref={plate} className={`corner c${s.id} ${s.out && view.phase === "fight" ? "is-out" : ""}`} style={{ ...ink(s.id), "--len": Math.max(8, s.name.length), "--short": Math.max(6, s.core.length) } as CSSProperties}>
      <i className="lights" />
      <i className="bulb" />
      <span className={`score ${s.score > 9 ? "long" : ""}`} key={s.score}>{s.score}</span>
      <span className="who"><b>{s.name}</b><b className="shout" aria-hidden="true">{s.core}</b>{(s.next || !s.here) && <em>{s.here ? `${s.next} is next` : "No signal"}</em>}</span>
      <span className="core">{s.core}</span>
      {rip !== null && <span className="stamp">{rip > MISSED_RIP ? `${Math.round(rip * 100)}% rip` : "No rip"}</span>}
    </div>
  );
}

function Hud({ game, view }: { game: Game; view: View }) {
  const plates = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    let frame = 0;
    const was = ["", "", "", ""];
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const { sim } = game.match;
      plates.current.forEach((el, i) => {
        const b = sim?.get(i);
        const on = !!b?.alive && b.launched;
        const lights = on ? Math.ceil(Math.min(1, b.spin / MAX_SPIN) * LIGHTS) : 0;
        const core = !on ? "" : b.special > 0 ? "firing" : b.meter >= 100 ? "armed" : "charging";
        const low = on && b.spin < 160;
        const charge = on && core === "charging" ? Math.round(b.meter / 5) / 20 : 1;
        const now = `${lights} ${core} ${low} ${charge}`;
        if (!el || now === was[i]) return;
        was[i] = now;
        el.style.setProperty("--lights", String(lights));
        el.style.setProperty("--charge", String(charge));
        el.dataset.core = core;
        el.dataset.low = String(low);
      });
    };
    loop();
    return () => cancelAnimationFrame(frame);
  }, [game]);

  const count = view.count !== null && <p key={view.count} className={`count ${view.count ? "" : "rip"}`}>{view.count || "Rip!"}</p>;
  if (view.lesson) return <><section className="hud teaching">{count}</section><Lesson game={game} view={view} /></>;
  const round = view.round > ROUNDS ? "Tie-break: whoever leads after this wins" : view.round === ROUNDS ? "Last round" : `Round ${view.round} of ${ROUNDS}`;
  return (
    <section className="hud">
      <p className="round painted">{round}{view.overtime && ", overtime"}</p>
      {view.seats.map((s, i) => s && <Corner key={i} s={s} view={view} plate={(el) => void (plates.current[i] = el)} />)}
      {count}
      {view.phase === "countdown" && <p className="cue painted">Tilt to aim. Yank on <b>Rip</b></p>}
      <div className="calls" aria-live="polite">
        {view.callouts.map((c) => (
          <p key={c.id} className="painted">
            {c.by && <b className="display" style={ink(c.by.seat)}>{c.by.name}</b>}
            <span className="display">{c.text}</span>
            {c.on && <b className="display" style={ink(c.on.seat)}>{c.on.name}</b>}
            {c.points && <strong className="display">+{c.points}</strong>}
            {c.sub && <small>{c.sub}</small>}
          </p>
        ))}
      </div>
    </section>
  );
}

function standing(view: View, table: SeatPlate[]) {
  const lead = table.filter((s) => s.score === table[0].score);
  if (view.phase === "matchEnd") return `${view.seats[view.champion]?.name ?? "Nobody"} wins it all`;
  if (lead.length === table.length) return "All level";
  if (lead.length > 2) return "Three-way tie for the lead";
  return lead.length === 2 ? `${lead[0].name} and ${lead[1].name} lead` : `${lead[0].name} leads`;
}

function Result({ game, view }: { game: Game; view: View }) {
  const over = view.phase === "matchEnd";
  const last = view.seats[view.winner];
  const table = view.seats.filter((s): s is SeatPlate => !!s).sort((a, b) => b.score - a.score);
  const alone = over ? view.champion : table[0].score > (table[1]?.score ?? -1) ? table[0].id : -1;
  const again = useFocus(over);
  // Everybody's rounds side by side, with the ones still to come left dark.
  const rounds = Array.from({ length: Math.max(ROUNDS, view.round) }, (_, k) => k);
  const next = view.tied ? "Tie-break next: whoever leads after it wins." : view.round === ROUNDS - 1 ? "Last round next." : `Round ${view.round + 1} of ${ROUNDS} next.`;
  return (
    <section className="result" style={ink(alone)}>
      <h2 className="sprayed">{standing(view, table)}</h2>
      <p>{last ? `${last.name} outlasted everyone this round.` : "Nobody was left spinning."} {!over && next}</p>
      <ol style={{ "--n": rounds.length } as CSSProperties}>
        {table.map((s) => (
          <li key={s.id} className="painted" style={{ ...ink(s.id), "--len": Math.max(8, s.name.length) } as CSSProperties}>
            <b className="painted" aria-label={`${s.score} points`}><span className="sprayed cut">{s.score}</span></b>
            <span className="who"><span className="sprayed">{s.name}</span>{s.next && !over && <em>{s.next} takes over next</em>}</span>
            {rounds.map((k) => (
              <span key={k} className={`leg channel ${k === view.round - 1 ? "new" : ""} ${s.rounds[k] ? "paid" : ""}`}>
                <small>{k < ROUNDS ? `Round ${k + 1}` : "Tie-break"}</small>
                <b className="display">{k < view.round ? (s.rounds[k] ? `+${s.rounds[k]}` : "0") : ""}</b>
              </span>
            ))}
          </li>
        ))}
      </ol>
      {over ? <button ref={again} className="btn main" onClick={() => game.start()}>Back to the lobby</button> : null}
    </section>
  );
}

function Panel({ game, view, close }: { game: Game; view: View; close: () => void }) {
  const s = game.settings;
  return (
    <aside className="panel panel-metal" aria-label="Settings">
      <h2 className="sprayed">Settings</h2>
      <label>
        Volume
        <input autoFocus type="range" min={0} max={1} step={0.05} value={s.volume} style={{ "--fill": `${s.volume * 100}%` } as CSSProperties} onChange={(e) => game.apply({ ...s, volume: Number(e.target.value) })} />
      </label>
      <label className="tick">
        <input type="checkbox" checked={s.calm} onChange={(e) => game.apply({ ...s, calm: e.target.checked })} />
        Softer flashes and less shaking, on the phones too
      </label>
      <button className="btn" onClick={toggleFull}>Full screen</button>
      {view.screen === "pit" && view.phase !== "lobby" && <button className="btn" onClick={() => { game.endMatch(); close(); }}>End this match</button>}
      <p>Does the picture lag behind your hands? Plug into the TV with a cable. Casting adds delay.</p>
      <button className="btn main" onClick={close}>Done</button>
    </aside>
  );
}
