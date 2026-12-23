import { MISSED_RIP, CORES, DISCS, ELEMENTS, GAME_NAME, LESSON, PLAYER_COLORS, RINGS, STARTERS, TIPS, type Build, type LessonStep } from "@ripcore/game";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import "./pad.css";
import { PadSession, type Move, type PadView } from "./session.ts";

type Slot = keyof Build;
const SLOTS: { id: Slot; name: string; about: string }[] = [
  { id: "core", name: "Core", about: "Your special move" },
  { id: "ring", name: "Ring", about: "What you hit with" },
  { id: "disc", name: "Disc", about: "Your weight" },
  { id: "tip", name: "Tip", about: "How you move" },
  { id: "element", name: "Element", about: "Your aura" },
  { id: "dir", name: "Spin", about: "Which way you turn" },
];
const SPINS = {
  "1": { name: "Left spin", line: "Anticlockwise. Same-way spinners hit each other harder" },
  "-1": { name: "Right spin", line: "Clockwise. Leech steals more from opposite spinners" },
};
const TABLES: Record<Slot, Record<string, { name: string; line: string }>> = { core: CORES, ring: RINGS, disc: DISCS, tip: TIPS, element: ELEMENTS, dir: SPINS };
const same = (a: Build, b: Build) => SLOTS.every((s) => a[s.id] === b[s.id]);

export default function Pad({ code }: { code: string }) {
  const [session, setSession] = useState<PadSession | null>(null);
  useEffect(() => {
    // A short wait keeps React's development double-run from taking two seats.
    let s: PadSession | null = null;
    const t = setTimeout(() => {
      s = new PadSession(code);
      if (import.meta.env.DEV) Object.assign(window, { session: s });
      setSession(s);
    }, 20);
    return () => {
      clearTimeout(t);
      s?.stop();
    };
  }, [code]);
  return session ? <Live session={session} code={code} /> : <Notice title="Connecting" />;
}

function Live({ session, code }: { session: PadSession; code: string }) {
  const v = useSyncExternalStore(session.subscribe, session.snapshot);
  const colour = PLAYER_COLORS[v.seat] ?? PLAYER_COLORS[3];
  const { color, hot } = ELEMENTS[v.build.element];
  const style = { "--seat": colour.ui, "--paint": colour.plate, "--mark": colour.mark, "--element": color, "--hot": hot } as CSSProperties;
  const phase = v.st?.phase ?? "lobby";

  if (v.conn === "noroom") return <Notice title="No such pit" body={`Nothing is open under ${code}. Check the letters on the big screen.`} action={<a className="btn main" href="/j/">Type the code again</a>} />;
  if (v.conn === "full") return <Notice title="Pit is full" body="Four blades are already in. Wait for a seat, then try again." action={<button className="btn main" onClick={() => location.reload()}>Try again</button>} />;
  if (v.seat < 0) return <Notice title="Connecting" body={v.conn === "lost" ? "Still trying to reach the pit." : undefined} />;

  const waitingToRip = v.rip === null && v.count !== null && !v.st?.seats[v.seat]?.out;
  let body: ReactNode;
  if (session.late) body = v.ready ? <Waiting session={session} v={v} /> : <Garage session={session} v={v} />;
  else if (phase !== "lobby" && v.mode === "off") body = <Wake session={session} />;
  else if (phase === "countdown" || (phase === "fight" && (v.ripShown || waitingToRip))) body = <Rip v={v} />;
  else if (phase === "fight" && v.st?.lesson) body = <Learn session={session} v={v} />;
  else if (phase === "fight") body = <Fight session={session} v={v} />;
  else if (phase === "roundEnd" || phase === "matchEnd") body = <After session={session} v={v} />;
  else if (v.ready) body = <Waiting session={session} v={v} />;
  else body = <Garage session={session} v={v} />;

  // Once you are in, the whole phone is a plate in your colour, so a glance at your hand says who you are.
  return (
    <div className={`shell ${v.ready ? "mine" : ""}`} style={style}>
      {v.flash && <div key={v.flash.id} className={`flash f-${v.flash.k}`} style={{ "--p": v.flash.p } as CSSProperties} aria-hidden="true" />}
      {body}
      {(v.conn === "lost" || !v.host) && <p className="signal painted" role="status">{v.conn === "lost" ? "Signal lost. Reconnecting" : "The big screen has gone. Waiting for it"}</p>}
      {new URLSearchParams(location.search).has("debug") && <p className="debug">{v.mode} · {session.link.isDirect ? "direct" : "relay"} · {session.ping.toFixed(0)} ms there and back</p>}
    </div>
  );
}

/** A message before you have a seat, so there is no colour to light the metal with yet. */
function Notice(props: Parameters<typeof Note>[0]) {
  return <div className="shell"><Note {...props} /></div>;
}

function Note({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <main className="pad note">
      <div className="card panel-metal">
        <h1 className="sprayed">{title}</h1>
        {body && <p>{body}</p>}
        {action}
      </div>
    </main>
  );
}

/** Taps meant for the button that was here a moment ago should not press the new one. */
function useSettled(ms = 650) {
  const born = useRef(0);
  useEffect(() => void (born.current = performance.now()), []);
  return (act: () => void) => () => {
    if (born.current && performance.now() - born.current > ms) act();
  };
}

/** The page was refreshed mid-match, so motion has to be switched on again. */
function Wake({ session }: { session: PadSession }) {
  return (
    <Note title="Your blade is waiting" body="Tap to take the controls back." action={<button className="btn main" onClick={() => void session.ready()}>Take control</button>} />
  );
}

/** Where each seat starts, and where its plate hangs on the big screen. */
const CORNERS = ["bottom left", "bottom right", "top left", "top right"];

const joins = (v: PadView) => {
  const from = v.st?.seats[v.seat]?.name;
  const when = v.st?.phase === "matchEnd" ? "in the next match" : "next round";
  return from ? `You take over from ${from} ${when}` : `You're in ${when}`;
};

/** Every picture wears the seat's colour, except the tip, which is bare steel on all four. */
const card = (slot: Slot, id: string, seat: number) => `/assets/cards/${slot}_${id}${slot === "tip" ? "" : `_${seat}`}.webp`;

/** The key gives every part its own element, so a slow connection never shows the last part under a new name. */
const Picture = ({ src }: { src: string }) => <img key={src} src={src} alt="" />;

const STACK = ["tip", "disc", "ring", "core"] as const;
const layer = (slot: (typeof STACK)[number], id: string, seat: number) => card(slot, id, seat).replace("cards/", "cards/layer_");

/** Fetches every picture at once, so changing parts is instant. */
let pictures: HTMLImageElement[] | null = null;
const loadPictures = (seat: number) => {
  const all = [
    ...SLOTS.filter((s) => s.id !== "dir").flatMap((s) => Object.keys(TABLES[s.id]).map((id) => card(s.id, id, seat))),
    ...STACK.flatMap((s) => Object.keys(TABLES[s]).map((id) => layer(s, id, seat))),
    ...[`gauge-${seat}`, `gauge-${seat}-spin`, "iris", "ball"].map((n) => `/assets/ui/${n}.webp`),
  ];
  pictures ??= all.map((src) => Object.assign(new Image(), { src }));
};

/** How far each layer moves when a part is picked: tip, disc, ring, core. One is a fifth of the picture. */
const APART: Partial<Record<Slot, number[]>> = { tip: [-1.05, 0.5, 0.5, 0.5], disc: [-1, -0.1, 0.8, 0.8], ring: [-0.95, -0.95, 0, 0.85], core: [-0.3, -0.3, -0.3, 0.85] };

/** Your whole blade. The part being changed lifts clear of the rest and lights up. */
function Blade({ build, slot, seat }: { build: Build; slot: Slot; seat: number }) {
  if (slot === "element") return <div className="blade aura"><Picture src={card("element", build.element, seat)} /></div>;
  const apart = APART[slot];
  return (
    <div className={`blade ${apart ? "open" : ""} ${build.dir === 1 ? "" : "right"}`}>
      {STACK.map((s, k) => (
        <div key={s} className={`layer ${s} ${s === slot ? "lit" : ""}`} style={{ "--up": apart?.[k] ?? 0 } as CSSProperties}>
          <Picture src={layer(s, build[s], seat)} />
        </div>
      ))}
      {slot === "dir" && (
        <svg viewBox="0 0 640 480" aria-hidden="true">
          <path d="M44 295 A294 160 0 0 0 560 332" />
          <path d="M604 268 L590 356 L518 306 Z" className="head" />
        </svg>
      )}
    </div>
  );
}

function Garage({ session, v }: { session: PadSession; v: PadView }) {
  const [slot, setSlot] = useState<Slot>("core");
  const [busy, setBusy] = useState(false);
  const press = useSettled(400);
  useEffect(() => loadPictures(v.seat), [v.seat]);
  const { build } = v;
  const now = String(build[slot]);
  const info = TABLES[slot][now];
  const rename = () => {
    // The browser's own box on purpose: typing in the page makes iPhones offer "Undo" when shaken.
    const typed = prompt("Your name on the big screen. Leave it empty for a random one.", v.name);
    if (typed !== null) session.rename(typed);
  };
  return (
    <main className="pad garage">
      <header>
        <button className="btn name" onClick={rename} aria-label={`Change your name, now ${v.name}`}><b style={{ "--len": Math.max(8, v.name.length) } as CSSProperties}>{v.name}</b><span>Rename</span></button>
        <button className="btn" onClick={() => session.shuffle()}>Shuffle blade</button>
      </header>
      {session.late && <p className="late">{joins(v)}. Build while you wait.</p>}
      <div className="starters" role="group" aria-label="Ready-made blades">
        {STARTERS.map((s) => <button key={s.name} className="btn" aria-pressed={same(s.build, build)} onClick={() => session.setBuild(s.build)}><b>{s.name}</b><span>{s.line}</span></button>)}
      </div>
      <section className="part">
        <Blade build={build} slot={slot} seat={v.seat} />
        <h1>{info.name}</h1>
        <p>{info.line}</p>
      </section>
      <div className="choices" role="radiogroup" aria-label={SLOTS.find((s) => s.id === slot)!.about}>
        {Object.entries(TABLES[slot]).map(([id, o]) => (
          <button key={id} className="btn" role="radio" aria-checked={id === now} onClick={() => session.setBuild({ ...build, [slot]: slot === "dir" ? Number(id) : id } as Build)}>
            {slot !== "dir" && <Picture src={card(slot, id, v.seat)} />}
            <span>{o.name}</span>
          </button>
        ))}
      </div>
      <nav aria-label="Parts">
        {SLOTS.map((s) => (
          <button key={s.id} className="btn" aria-current={s.id === slot} onClick={() => setSlot(s.id)}>
            <b>{s.name}</b>
            <span>{TABLES[s.id][String(build[s.id])].name}</span>
          </button>
        ))}
      </nav>
      <button className="btn main big" disabled={busy} onClick={press(() => { setBusy(true); void session.ready().finally(() => setBusy(false)); })}>{busy ? "One second" : "Ready"}</button>
    </main>
  );
}

const MOVES: { id: Move; motion: string; touch: string; does: string }[] = [
  { id: "tilt", motion: "Tilt", touch: "Drag", does: "to steer" },
  { id: "jab", motion: "Jab", touch: "Tap", does: "to dash" },
  { id: "twist", motion: "Twist", touch: "Tap with two fingers", does: "for your special" },
  { id: "yank", motion: "Yank", touch: "Swipe", does: "to rip" },
];

/** How many times its own size the ball can roll. */
const FAR = 1.35;

/** A spirit level: shows the phone understands which way you lean. */
function Level({ session }: { session: PadSession }) {
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let f = 0;
    const loop = () => {
      const { x, y } = session.controls.steer;
      if (dot.current) dot.current.style.transform = `translate(${x * FAR * 100}%, ${-y * FAR * 100}%)`;
      f = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(f);
  }, [session]);
  return <div className="level"><div ref={dot} /></div>;
}

function Waiting({ session, v }: { session: PadSession; v: PadView }) {
  const seats = v.st?.seats.filter((s) => s) ?? [];
  const slow = seats.filter((s) => !s!.ready).map((s) => s!.name);
  const lead = v.st?.leader === v.seat;
  const can = seats.length >= 2 && !slow.length;
  const press = useSettled();
  return (
    <main className="pad waiting">
      <div>
        <h1 className="sprayed">You're {PLAYER_COLORS[v.seat].name}</h1>
        <p>{session.late ? `${joins(v)}. Try the moves while you wait.` : seats.length < 2 ? "Waiting for someone to fight. Bots can be added on the big screen." : slow.length ? `Waiting for ${slow.join(" and ")}` : lead ? "Everyone is ready. Your call." : `${v.st!.seats[v.st!.leader]?.name ?? "Someone"} starts the fight`}</p>
        {v.refused && <p className="warn">Motion is blocked, so you will steer by dragging. To use tilt: close this tab, scan again, and tap Allow.</p>}
      </div>
      <Dial session={session} seat={v.seat} lights={v.tried.size * 8} charge={v.tried.size / 4} iris={[0, 2, 4, 6, 11][v.tried.size]} />
      <ul className="moves">
        {MOVES.map((m) => <li key={m.id} className={v.tried.has(m.id) ? "done" : ""}><i className={`lamp ${v.tried.has(m.id) ? "on" : ""}`} aria-hidden="true" /><span><b>{v.mode === "touch" ? m.touch : m.motion}</b> {m.does}</span></li>)}
      </ul>
      <footer>
        <button className="btn" onClick={press(() => session.unready())}>Change my blade</button>
        {lead && !session.late && <button className="btn main big" disabled={!can} onClick={press(() => session.start())}>Start the fight</button>}
      </footer>
    </main>
  );
}

const TEACH: Record<LessonStep, { title: string; line: string; touchTitle?: string; touchLine?: string }> = {
  rip: { title: "Yank", line: "Hold it flat, screen up. On Rip, pull it up hard", touchTitle: "Swipe", touchLine: "On Rip, swipe as fast as you can" },
  steer: { title: "Tilt", line: "Roll over your three lights on the big screen", touchTitle: "Drag" },
  dash: { title: "Jab", line: "Push the phone sharply the way you want to go. Twice", touchTitle: "Tap", touchLine: "Drag the way you want to go, then tap. Twice" },
  special: { title: "Twist", line: "Turn it like a dial to set off your special", touchTitle: "Tap", touchLine: "Two fingers at once sets off your special" },
  points: { title: "Got it", line: "Now look up: the big screen shows how to win" },
};

/** The phone's half of the lesson. The big screen explains, this says which move and whether it worked. */
function Learn({ session, v }: { session: PadSession; v: PadView }) {
  const { step, got } = v.st!.lesson!;
  const { need } = LESSON[step];
  const mine = got[v.seat];
  const done = need > 0 && mine >= need;
  const t = TEACH[step];
  const touch = v.mode === "touch";
  const press = useSettled(1500);
  return (
    <main className="pad learn">
      <div>
        <h1 className="sprayed" key={`${step}${done}`}>{done ? "Got it" : (touch && t.touchTitle) || t.title}</h1>
        <p>{done ? "Waiting for the others" : (touch && t.touchLine) || t.line}</p>
      </div>
      <Dial session={session} seat={v.seat} lights={need ? Math.round((mine / need) * LIGHTS) : LIGHTS} charge={step === "special" || v.active ? 1 : 0.2} iris={v.active || (step === "special" && !done) ? 11 : 0} />
      {v.st!.leader === v.seat && <button className="btn" onClick={press(() => session.skip())}>Skip the lesson</button>}
    </main>
  );
}

function Rip({ v }: { v: PadView }) {
  const done = v.rip !== null;
  const missed = done && v.rip! <= MISSED_RIP;
  const touch = v.mode === "touch";
  const word = touch ? "Swipe" : "Yank";
  if (!done && v.count === null) {
    return (
      <main className="pad rip">
        <h1 className="sprayed">{word} to launch</h1>
        <p>{touch ? TEACH.rip.touchLine : TEACH.rip.line}</p>
      </main>
    );
  }
  return (
    <main className={`pad rip ${v.count === 0 && !done ? "now" : ""}`}>
      <h1 className={`huge sprayed ${missed ? "" : "cut"}`} key={done ? "done" : v.count}>{missed ? "Late" : done ? `${Math.round(v.rip! * 100)}%` : v.count === 0 ? "Rip!" : v.count}</h1>
      {!done && v.count !== 0 && <p className="you">You're {PLAYER_COLORS[v.seat].name}, {CORNERS[v.seat]}</p>}
      <p>{missed ? `${word} the moment you see Rip` : done ? (v.rip! > 0.85 ? "Monster rip" : v.rip! > 0.55 ? "Good rip" : `${word} harder next time`) : v.early ? "Too early. Wait for Rip" : v.count === 0 ? `${word}!` : `${touch ? "Drag" : "Tilt"} to aim. ${word} hard on Rip`}</p>
    </main>
  );
}

const LIGHTS = 32;

/** The metal gauge: a ring of lamps, a shutter with a furnace behind it, and a steel ball that rolls the way you lean. */
function Dial({ session, seat, lights, charge, iris }: { session: PadSession; seat: number; lights: number; charge: number; iris: number }) {
  return (
    <div className="gauge" style={{ "--lights": lights, "--charge": charge, "--iris": iris } as CSSProperties} aria-hidden="true">
      <i className="fire" />
      <i className="iris" />
      <i className="ring" style={{ backgroundImage: `url(/assets/ui/gauge-${seat}.webp)` }} />
      <i className="lights" style={{ backgroundImage: `url(/assets/ui/gauge-${seat}-spin.webp)` }} />
      <Level session={session} />
    </div>
  );
}

/** Spin runs round the rim as lights. The shutter in the middle opens as your special charges. */
function Gauge({ session, v }: { session: PadSession; v: PadView }) {
  const box = useRef<HTMLDivElement>(null);
  const full = v.active || v.meter >= 0.999;
  useEffect(() => {
    if (!v.jolt || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const p = v.jolt.p * (v.st?.calm ? 0.4 : 1);
    const a = Math.random() * 6.283;
    const at = (k: number) => ({ transform: `translate(${Math.cos(a) * 26 * p * k}px, ${Math.sin(a) * 26 * p * k}px) rotate(${(a > 3.14 ? 5 : -5) * p * k}deg)` });
    box.current?.animate([at(0), at(1), at(-0.55), at(0.25), at(0)], { duration: 160 + 160 * p, easing: "ease-out" });
  }, [v.jolt?.id]);
  return (
    <div
      ref={box}
      className={`fighting ${v.spin > 0 && v.spin < 0.16 ? "low" : ""} ${v.active ? "active" : full ? "full" : ""}`}
      role="img"
      aria-label={`Spin ${Math.round(v.spin * 100)} percent, special ${Math.round(v.meter * 100)} percent`}
    >
      <Dial session={session} seat={v.seat} lights={Math.ceil(Math.min(1, v.spin) * LIGHTS)} charge={full ? 1 : v.meter} iris={full ? 11 : Math.round(v.meter * 7)} />
    </div>
  );
}

function Fight({ session, v }: { session: PadSession; v: PadView }) {
  const me = v.st?.seats[v.seat];
  if (me?.out) {
    return (
      <main className="pad out">
        <div className="card panel-metal hung">
          <h1 className="sprayed">You're out</h1>
          <p>Back in next round.</p>
        </div>
      </main>
    );
  }
  const special = CORES[v.build.core].name;
  const touch = v.mode === "touch";
  return (
    <main className="pad fight">
      <h1 className="only-read">Fight</h1>
      <Gauge session={session} v={v} />
      <p>{v.active ? special : v.meter >= 0.999 ? `${touch ? "Two fingers" : "Twist"} for ${special}` : v.spin > 0 && v.spin < 0.16 ? "Almost out of spin" : touch ? "Drag to steer, tap to dash" : "Tilt to steer, jab to dash"}</p>
    </main>
  );
}

const PLACE = ["", "first", "second", "third", "fourth"];

function After({ session, v }: { session: PadSession; v: PadView }) {
  const st = v.st!;
  const press = useSettled(800);
  const seats = st.seats.filter((s) => !!s);
  const me = st.seats[v.seat]!;
  const over = st.phase === "matchEnd";
  const top = Math.max(...seats.map((s) => s.score));
  const rank = 1 + seats.filter((s) => s.score > me.score).length;
  const shared = seats.filter((s) => s.score === me.score).length > 1;
  const title = over ? (rank === 1 ? "Champion" : `${seats.find((s) => s.score === top)!.name} wins`) : rank === 1 && !shared ? "You're leading" : shared ? `Tied for ${PLACE[rank]}` : `${PLACE[rank]} place`;
  const next = over ? (st.leader === v.seat ? "" : `${st.seats[st.leader]?.name ?? GAME_NAME} starts the next match`)
    : st.round >= st.rounds ? "Tie-break next. Whoever leads after it wins" : st.round === st.rounds - 1 ? "Last round next" : `Round ${st.round + 1} of ${st.rounds} next`;
  return (
    <main className="pad after">
      <h1 className="sprayed">{title}</h1>
      <div>
        <p>Your score</p>
        <div className="tally painted"><p className="huge sprayed cut">{me.score}</p></div>
        <p>{me.gain ? <><b>+{me.gain}</b> this round</> : "Nothing this round"}</p>
      </div>
      {next && <p>{next}</p>}
      {st.leader === v.seat && <button className="btn main big" onClick={press(() => session.start())}>{over ? "Back to the lobby" : "Next round"}</button>}
    </main>
  );
}
