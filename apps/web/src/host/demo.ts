/** Development page for judging the look: /demo.html. Not part of the shipped build. */
import { Match, STARTERS } from "@ripcore/game";
import { Vector3 } from "three";
import { Stage } from "./stage.ts";

const stage = new Stage(document.getElementById("c") as HTMLCanvasElement);
const q = new URLSearchParams(location.search);
await stage.load();
const match = new Match(Number(q.get("seed") ?? 5));
for (let i = 0; i < Number(q.get("n") ?? 4); i++) match.addBot();
for (const s of match.players) s.build = { ...STARTERS[s.id].build };
stage.match = match;
if (!q.has("lobby")) match.start();
Object.assign(window, { stage, match });
// ?close=2 sits the camera right on one blade.
const close = q.has("close") ? Number(q.get("close")) : -1;
const camera = stage.world.frame.bind(stage.world);
if (close >= 0) {
  stage.world.frame = () => {
    const b = match.sim?.get(close);
    if (b) camera(new Vector3(b.x, 0.7, -b.y), Number(q.get("d") ?? 6), 0.55, 1000);
  };
}
const loop = (t: number) => {
  stage.frame(t);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
stage.onEvent = (e) => {
  if (e.k === "phase" && (e.phase === "roundEnd" || e.phase === "matchEnd")) setTimeout(() => match.start(), 4000);
};
