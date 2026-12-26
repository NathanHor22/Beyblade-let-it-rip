// The Synapze opening, copied from For Honors: the same art, timings and notes.
import "./intro.css";

const ART = "/assets/branding/synapze.webp";
/** When the last glint is gone and only the finished logo is left. */
const STILL_MS = 3300;
const HOLD_MS = 3900;
const EXIT_MS = 750;

/** Where each letter sits in the artwork, how wide it is, and when it pops up. */
const LETTERS = [
  [0, 246, 0.35],
  [290, 286, 0.6],
  [618, 286, 0.85],
  [947, 320, 1.4],
  [1310, 286, 1.48],
  [1640, 250, 1.56],
  [1934, 246, 1.64],
];

const MARKUP = `
  <div class="sp-glow"></div>
  <div class="sp-rig">
    <span class="sp-a">A</span>
    <div class="sp-logo"></div>
    <div class="sp-mirror"><div class="sp-logo"></div></div>
    <span class="sp-ring"></span>
    <span class="sp-glint"></span>
    <span class="sp-production">Production</span>
  </div>`;

function fillLogo(logo: HTMLElement) {
  for (const [x, width, at] of LETTERS) {
    const letter = document.createElement("span");
    letter.className = "sp-letter";
    letter.style.left = `${(x / 2180) * 100}%`;
    letter.style.width = `${(width / 2180) * 100}%`;
    letter.style.backgroundPositionX = `${(x / (2180 - width)) * 100}%`;
    letter.style.backgroundSize = `${(2180 / width) * 100}% 100%`;
    letter.style.animationDelay = `${at}s`;
    logo.append(letter);
  }
  logo.insertAdjacentHTML("beforeend", `
    <i class="sp-dot sp-dot-top"></i>
    <i class="sp-dot sp-dot-low"></i>
    <span class="sp-gloss"></span>
    <span class="sp-ball"><i></i></span>`);
}

let ctx: AudioContext | null = null;
let out: GainNode;

async function wake() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    // At this game's normal volume the notes are as loud as in For Honors. A muted screen stays muted.
    out.gain.value = (JSON.parse(localStorage.getItem("settings") ?? "{}").volume ?? 0.8) / 0.8;
    out.connect(ctx.destination);
  }
  await ctx.resume();
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo: number | undefined, delay: number) {
  const t = ctx!.currentTime + delay;
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur);
}

function noise(dur: number, vol: number, cutoff: number, delay: number) {
  const len = Math.floor(ctx!.sampleRate * dur);
  const buf = ctx!.createBuffer(1, len, ctx!.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = ctx!.createBufferSource();
  const f = ctx!.createBiquadFilter();
  const g = ctx!.createGain();
  src.buffer = buf;
  f.type = "lowpass";
  f.frequency.value = cutoff;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(out);
  src.start(ctx!.currentTime + delay);
}

async function playNotes() {
  try {
    // Browsers may hold sound back until the first tap. Skip the notes then, so they do not sound late.
    await Promise.race([wake(), new Promise((done) => setTimeout(done, 80))]);
  } catch {
    return;
  }
  if (ctx?.state !== "running") return;
  [262, 330, 392].forEach((f, i) => tone(f, 0.22, "sine", 0.25, f * 1.5, 0.27 + i * 0.25));
  tone(110, 0.9, "sine", 0.5, 40, 1.32);
  noise(0.35, 0.3, 900, 1.32);
  [262, 392, 523, 659].forEach((f) => tone(f, 2, "triangle", 0.09, undefined, 1.34));
  [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.6, "sine", 0.08, undefined, 2.25 + i * 0.08));
}

let ready = false;
let held = false;
let playing = false;
let leave = () => {};
let settle = () => {};
const left = new Promise<void>((done) => (leave = done));
/** Nothing is moving any more, or somebody skipped ahead. Until then, heavy 3D work would make the opening stutter. */
export const introStill = new Promise<void>((done) => (settle = done));

/** It opens once it has played, or been skipped, and the game behind it can be shown. */
function openWhenReady() {
  if (playing && ready && held) leave();
}

/** The game is ready to be seen. Resolves when the opening starts to clear. */
export function introOver() {
  ready = true;
  openWhenReady();
  return left;
}

export function playIntro(game: HTMLElement) {
  const stage = document.createElement("div");
  stage.id = "production-intro";
  stage.className = "splash is-wait";
  stage.role = "img";
  stage.ariaLabel = "A Synapze production";
  stage.innerHTML = MARKUP;
  stage.querySelectorAll<HTMLElement>(".sp-logo").forEach(fillLogo);
  document.body.append(stage);
  game.inert = true;
  playing = true;

  const input = new AbortController();
  let hold = 0;
  void left.then(() => {
    input.abort();
    clearTimeout(hold);
    stage.className = "splash is-out";
    game.inert = false;
    setTimeout(() => stage.remove(), EXIT_MS);
  });

  const skip = () => {
    void wake().catch(() => {});
    // Let the press finish first, or its late mouse-down would take the focus off the start button.
    setTimeout(settle);
    held = true;
    openWhenReady();
  };
  stage.addEventListener("pointerdown", skip, { signal: input.signal });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) skip();
  }, { capture: true, signal: input.signal });

  const image = new Image();
  image.src = ART;
  void image.decode().catch(() => {}).then(() => {
    if (input.signal.aborted) return;
    stage.className = "splash is-play";
    void playNotes();
    setTimeout(settle, STILL_MS);
    hold = window.setTimeout(() => {
      held = true;
      openWhenReady();
    }, HOLD_MS);
  });
}
