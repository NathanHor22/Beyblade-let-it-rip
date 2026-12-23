import { LESSON, POINTS, ROUNDS, type LessonStep } from "@ripcore/game";
import { useEffect, useState } from "react";
import type { Game, View } from "./game.ts";
import { ink } from "./ink.ts";

const MOVES: Record<Exclude<LessonStep, "points">, { title: string; how: string }> = {
  rip: { title: "Yank to launch", how: "Hold your phone flat, screen up. When the count reaches Rip, pull it up hard." },
  steer: { title: "Tilt to steer", how: "Tip your phone the way you want to go. Roll over your three lights." },
  dash: { title: "Jab to dash", how: "Push your phone sharply, like a punch, the way you want to go. Do it twice." },
  special: { title: "Twist for your special", how: "It is charged. Turn your phone like a dial to set it off." },
};
const STEPS = Object.keys(MOVES) as (keyof typeof MOVES)[];

/** The way to win, in the order people care about it. */
const PAYS = [
  [POINTS.burst, "Burst a rival"],
  [POINTS.ringout, "Throw one out of the pit"],
  [POINTS.spinout, "Outspin one"],
  [1, "Be the last one left"],
] as const;

/** A phone doing the move, over and over. Its screen shows the same gauge as the one in your hand. */
function Phone({ step, seat }: { step: keyof typeof MOVES; seat: number }) {
  return (
    <div className={`show show-${step}`} style={ink(seat)} aria-hidden="true">
      <div className="slab">
        {[5, 4, 3, 2, 1].map((n) => <i key={n} style={{ transform: `translateZ(${-n * 0.18}em)` }} />)}
        <div className="face"><i className="mini" style={{ backgroundImage: `url(/assets/ui/gauge-${seat}.webp)` }} /><i className="marble" /></div>
      </div>
      <svg viewBox="0 0 200 120">
        {step === "steer" && <><path d="M26 74 Q12 60 22 42" /><path d="M174 74 Q188 60 178 42" /><path className="tip" d="M10 46 L28 30 L34 52 Z M190 46 L172 30 L166 52 Z" /></>}
        {step === "rip" && <><path d="M168 96 V44" /><path className="tip" d="M152 48 L168 22 L184 48 Z" /></>}
        {step === "dash" && <><path d="M168 96 L168 52" /><path className="tip" d="M152 56 L168 30 L184 56 Z" /></>}
        {step === "special" && <><path d="M34 84 A78 40 0 0 1 78 22" /><path className="tip" d="M70 8 L98 20 L74 38 Z" /></>}
      </svg>
    </div>
  );
}

/** The tutorial panel. The pit moves over to make room, and everyone practises on their own blade. */
export function Lesson({ game, view }: { game: Game; view: View }) {
  const { step, got } = view.lesson!;
  const people = view.seats.filter((s) => s && !s.bot && s.here);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      const l = game.match.lesson;
      if (l) setLeft(Math.max(1, Math.ceil(LESSON[l.step].secs - l.clock)));
    }, 200);
    return () => clearInterval(t);
  }, [game]);
  const move = step === "points" ? null : MOVES[step];
  const { need } = LESSON[step];
  const seat = Math.max(0, view.leader);
  return (
    <section className="lesson">
      <div className="panel-metal" key={step}>
        <p className="step">{move ? `Move ${STEPS.indexOf(step as never) + 1} of ${STEPS.length}` : `${ROUNDS} rounds, most points wins`}</p>
        {!move && <div className="drain" style={ink(seat)} aria-hidden="true"><i />{["tip_ball", `disc_balanced_${seat}`, `ring_fang_${seat}`, `core_leech_${seat}`].map((n) => <img key={n} src={`/assets/cards/layer_${n}.webp`} alt="" />)}</div>}
        {move && <Phone step={step as keyof typeof MOVES} seat={seat} />}
        <h2 className="sprayed" aria-live="polite">{move ? move.title : "How to win"}</h2>
        {move ? <p>{move.how}</p> : <p>The ring round your blade is its spin. When the ring is empty, you are out.</p>}
        {move ? (
          <ul className="learners">
            {people.map((s) => s && (
              <li key={s.id} style={ink(s.id)}>
                <b className="painted"><span>{s.name}</span></b>
                <span className="channel" role="img" aria-label={`${got[s.id]} of ${need}`}>{Array.from({ length: need }, (_, k) => <i key={k} className={`lamp ${k < got[s.id] ? "on" : ""}`} />)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <dl>{PAYS.map(([points, text]) => <div key={text}><dt className="painted">+{points}</dt><dd>{text}</dd></div>)}</dl>
        )}
        <button className="btn" onClick={() => game.skip()}>{move ? "Skip the lesson" : game.match.lesson?.then === "lobby" ? "Back to the lobby" : `Start round one${left ? ` (${left})` : ""}`}</button>
      </div>
    </section>
  );
}
