import type { ElementId } from "@ripcore/game";

type Name = "clang0" | "clang1" | "clang2" | "clang3" | "thud" | "boom" | "horn" | "whoosh" | "tick" | "crowd" | "drain" | ElementId;

const TAU = Math.PI * 2;
const rnd = () => Math.random() * 2 - 1;
/** Vibration modes of a struck steel plate. */
const PLATE = [1, 1.59, 2.14, 2.3, 2.65, 2.92, 3.16, 3.5, 4.06, 4.9];

/** Every sound is computed here, so there is nothing to download. */
function recipes(rate: number): Record<Name, () => Float32Array<ArrayBuffer>> {
  const make = (secs: number, f: (t: number, i: number) => number) => {
    const out = new Float32Array(Math.floor(secs * rate));
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(f(i / rate, i));
    return out;
  };
  /** One-pole low pass with a moving cutoff. */
  const low = () => {
    let y = 0;
    return (x: number, hz: number) => (y += (x - y) * (1 - Math.exp((-TAU * hz) / rate)));
  };
  const clang = (base: number, length: number) => () => {
    const parts = PLATE.map((r, k) => ({ f: base * r * (1 + rnd() * 0.012), a: 0.42 / (k + 1) ** 0.45, d: length / (1 + k * 0.32), p: Math.random() * TAU }));
    const soft = low();
    return make(length * 3.2, (t) => {
      let v = 0;
      for (const p of parts) v += Math.sin(TAU * p.f * t + p.p) * p.a * Math.exp(-t / p.d);
      return v * 1.3 + rnd() * Math.exp(-t / 0.011) * 0.9 + Math.sin(TAU * 78 * t) * Math.exp(-t / 0.055) * 1.1 + soft(rnd(), 5200) * Math.exp(-t / 0.12) * 0.22;
    });
  };
  return {
    clang0: clang(410, 0.34),
    clang1: clang(530, 0.27),
    clang2: clang(305, 0.42),
    clang3: clang(690, 0.2),
    thud: () => {
      const f = low();
      return make(0.4, (t) => f(rnd(), 900) * Math.exp(-t / 0.05) * 3 + Math.sin(TAU * (62 + 60 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.1) * 1.4);
    },
    boom: () => {
      const f = low();
      const g = low();
      return make(2.2, (t) => f(rnd(), 180 + 3200 * Math.exp(-t / 0.13)) * Math.exp(-t / 0.5) * 3.6 + Math.sin(TAU * (34 + 70 * Math.exp(-t / 0.11)) * t) * Math.exp(-t / 0.42) * 1.6 + g(rnd(), 6000) * (Math.random() < 0.02 ? 1 : 0) * Math.exp(-t / 0.7) * 2);
    },
    horn: () => {
      const f = low();
      return make(1.5, (t) => {
        let v = 0;
        for (const hz of [185, 233, 277]) for (let h = 1; h < 13; h++) v += Math.sin(TAU * hz * h * t * (1 + 0.0018 * Math.sin(TAU * 5.5 * t))) / h;
        return f(v * 0.42, 700 + 3600 * Math.min(1, t * 14)) * Math.min(1, t * 45) * (t < 1 ? 1 : Math.exp(-(t - 1) / 0.12));
      });
    },
    whoosh: () => {
      const f = low();
      const g = low();
      return make(0.5, (t) => {
        const s = Math.sin(Math.min(1, t / 0.42) * Math.PI);
        const n = rnd();
        return (f(n, 700 + 3600 * s) - g(n, 260 + 900 * s)) * s * 2.6;
      });
    },
    tick: () => make(0.16, (t) => Math.sin(TAU * 1240 * t) * Math.exp(-t / 0.03) * 0.7 + Math.sin(TAU * 1970 * t) * Math.exp(-t / 0.02) * 0.4),
    crowd: () => {
      const f = low();
      const g = low();
      const slow = low();
      const secs = 7;
      const raw = make(secs, () => {
        const n = rnd();
        return (f(n, 1350) - g(n, 300)) * 2.4 * (0.75 + 9 * slow(rnd(), 3));
      });
      // Cross-fade the ends so the loop has no seam.
      const edge = Math.floor(rate * 0.8);
      for (let i = 0; i < edge; i++) raw[i] = raw[i] * (i / edge) + raw[raw.length - edge + i] * (1 - i / edge);
      return raw.slice(0, raw.length - edge);
    },
    drain: () => make(0.7, (t) => Math.sin(TAU * (900 - 760 * (t / 0.7)) * t + 3 * Math.sin(TAU * 37 * t)) * Math.sin((t / 0.7) * Math.PI) * 0.6),
    fire: () => {
      const f = low();
      const slow = low();
      return make(1.7, (t) => f(rnd(), 500 + 1500 * Math.exp(-t / 0.3)) * (1 + 14 * slow(rnd(), 11)) * Math.min(1, t * 30) * Math.exp(-t / 0.6) * 2.6);
    },
    wind: () => {
      const f = low();
      const g = low();
      return make(1.9, (t) => {
        const s = Math.sin(Math.min(1, t / 1.8) * Math.PI) * (0.75 + 0.25 * Math.sin(t * 9));
        const n = rnd();
        return (f(n, 480 + 1500 * s) - g(n, 330 + 900 * s)) * s * 3.6;
      });
    },
    lightning: () => {
      let gate = 0;
      const f = low();
      return make(1.1, (t) => {
        if (Math.random() < 0.0016) gate = 0.4 + Math.random();
        gate *= 0.9985;
        return rnd() * gate * Math.exp(-t / 0.5) * 0.9 + f(rnd(), 240) * Math.exp(-t / 0.35) * 2.6 + rnd() * Math.exp(-t / 0.02) * 0.9;
      });
    },
    frost: () => {
      const bells = Array.from({ length: 16 }, () => ({ at: Math.random() ** 1.6 * 0.6, f: 2100 + Math.random() * 4200, d: 0.05 + Math.random() * 0.14 }));
      return make(1.2, (t) => {
        let v = rnd() * Math.exp(-t / 0.03) * 0.5;
        for (const b of bells) if (t > b.at) v += Math.sin(TAU * b.f * (t - b.at)) * Math.exp(-(t - b.at) / b.d) * 0.22;
        return v;
      });
    },
  };
}

interface Hum {
  osc: OscillatorNode;
  whine: OscillatorNode;
  gain: GainNode;
  high: GainNode;
  tone: BiquadFilterNode;
  pan: StereoPannerNode;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private recipes!: ReturnType<typeof recipes>;
  private buffers = new Map<Name, AudioBuffer>();
  private hums: Hum[] = [];
  private crowd: GainNode | null = null;
  private level = 0.8;
  private lastClang = 0;

  /** Call from a tap or click: browsers stay silent until then. `all` prepares every sound up front. */
  unlock(all = false) {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.out = this.ctx.createGain();
      this.out.gain.value = this.level;
      const press = this.ctx.createDynamicsCompressor();
      press.threshold.value = -14;
      press.ratio.value = 5;
      this.out.connect(press).connect(this.ctx.destination);
      this.recipes = recipes(this.ctx.sampleRate);
      if (all) for (const name of Object.keys(this.recipes) as Name[]) this.buffer(name);
    }
    void this.ctx.resume();
  }

  private buffer(name: Name) {
    let b = this.buffers.get(name);
    if (!b) {
      const data = this.recipes[name]();
      b = this.ctx!.createBuffer(1, data.length, this.ctx!.sampleRate);
      b.copyToChannel(data, 0);
      this.buffers.set(name, b);
    }
    return b;
  }

  set volume(v: number) {
    this.level = v;
    if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  play(name: Name, gain = 1, pan = 0, speed = 1) {
    if (!this.ctx || this.ctx.state !== "running") return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffer(name);
    s.playbackRate.value = speed;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    s.connect(g).connect(p).connect(this.out);
    s.start();
  }

  clang(power: number, pan = 0) {
    const now = performance.now();
    if (now - this.lastClang < 28) return;
    this.lastClang = now;
    const n = Math.floor(Math.random() * 4);
    this.play(`clang${n}` as Name, 0.14 + power * 0.75, pan, 1.12 - power * 0.3 + rnd() * 0.07);
    if (power > 0.45) this.play("thud", power * 0.8, pan, 0.85 + Math.random() * 0.2);
  }

  /** The people in the stands, 0..1. */
  cheer(level: number, hold = 1.4) {
    if (!this.ctx) return;
    if (!this.crowd) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.buffer("crowd");
      s.loop = true;
      this.crowd = this.ctx.createGain();
      this.crowd.gain.value = 0;
      s.connect(this.crowd).connect(this.out);
      s.start();
    }
    const g = this.crowd.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.05 + level * 0.3, t, 0.12);
    g.setTargetAtTime(0.05, t + hold, 0.9);
  }

  /** Each blade's drone. Pitch follows spin, so you can hear who is dying. */
  hum(i: number, spin: number, pan: number, charge: number) {
    if (!this.ctx) return;
    let h = this.hums[i];
    if (!h) {
      if (spin <= 0) return;
      const c = this.ctx;
      const osc = c.createOscillator();
      const whine = c.createOscillator();
      osc.type = "sawtooth";
      whine.type = "triangle";
      h = this.hums[i] = { osc, whine, gain: c.createGain(), high: c.createGain(), tone: c.createBiquadFilter(), pan: c.createStereoPanner() };
      h.gain.gain.value = h.high.gain.value = 0;
      h.tone.type = "lowpass";
      osc.connect(h.tone).connect(h.gain).connect(h.pan);
      whine.connect(h.high).connect(h.pan);
      h.pan.connect(this.out);
      osc.start();
      whine.start();
    }
    const t = this.ctx.currentTime;
    const hz = 34 + 74 * spin + i * 2.3;
    h.osc.frequency.setTargetAtTime(hz, t, 0.06);
    h.whine.frequency.setTargetAtTime(hz * 9.02 * (1 + charge * 0.12), t, 0.06);
    h.tone.frequency.setTargetAtTime(160 + 900 * spin, t, 0.08);
    h.gain.gain.setTargetAtTime(spin > 0 ? 0.035 + 0.055 * spin : 0, t, 0.1);
    h.high.gain.setTargetAtTime(spin > 0 ? 0.004 + 0.009 * spin * (0.4 + charge) : 0, t, 0.1);
    h.pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, pan)), t, 0.08);
  }

  quiet() {
    for (let i = 0; i < 4; i++) this.hum(i, 0, 0, 0);
  }
}
