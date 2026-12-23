import { ARENA, gapAt, type Blade, type Sim } from "./sim.ts";

/** A sparring partner. `skill` 0..1 changes reaction speed and how often it makes mistakes. */
export class Bot {
  private next = 0;
  private x = 0;
  private y = 0;
  private mood = 0;

  constructor(private id: number, private rand: () => number, private skill = 0.7) {}

  think(sim: Sim) {
    const me = sim.get(this.id);
    if (!me || !me.alive || !me.launched || sim.time < this.next) return;
    this.next = sim.time + 0.07 + (1 - this.skill) * 0.22 * this.rand() + 0.03;
    if (this.rand() < 0.06) this.mood = (this.rand() - 0.5) * 1.6;

    let foe: Blade | null = null;
    let best = Infinity;
    for (const b of sim.living) {
      if (b.id === me.id || !b.launched) continue;
      const d = Math.hypot(b.x - me.x, b.y - me.y) + b.spin * 0.004;
      if (d < best) [best, foe] = [d, b];
    }
    if (!foe) return sim.steer(this.id, 0, 0);

    const dist = Math.hypot(foe.x - me.x, foe.y - me.y);
    const lead = Math.min(0.5, dist / 16);
    let tx = foe.x + foe.vx * lead - me.x;
    let ty = foe.y + foe.vy * lead - me.y;

    // Circle away to rebuild distance when weak, so fights breathe.
    const weak = me.spin < foe.spin * 0.45 && me.special <= 0;
    if ((weak && dist < 3.5) || (dist < 2.6 && this.rand() < 0.35)) {
      [tx, ty] = [-tx * 0.5 - ty * me.build.dir, -ty * 0.5 + tx * me.build.dir];
    }
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;

    // Stay clear of the gaps unless busy winning.
    const r = Math.hypot(me.x, me.y);
    const outward = (me.vx * me.x + me.vy * me.y) / (r || 1);
    if (r > ARENA * 0.55 && gapAt(Math.atan2(me.y + me.vy * 0.25, me.x + me.vx * 0.25), 0.42) >= 0 && outward > 0) {
      tx = tx * 0.2 - me.x / r;
      ty = ty * 0.2 - me.y / r;
    }
    const wobble = this.mood * (1.15 - this.skill);
    const c = Math.cos(wobble);
    const s = Math.sin(wobble);
    this.x = tx * c - ty * s;
    this.y = tx * s + ty * c;
    sim.steer(this.id, this.x, this.y);

    const facing = (foe.x - me.x) * me.vx + (foe.y - me.y) * me.vy > 0;
    if (dist > 2.4 && dist < 6.5 && facing && !weak && me.spin > 260 && this.rand() < 0.02 + 0.03 * this.skill) sim.dash(this.id, tx, ty);
    if (me.meter >= 100) {
      const core = me.build.core;
      const good = core === "leech" ? dist < 5.5 : core === "wild" ? me.spin > 330 || me.spin < 130 : me.spin < 880 || dist < 6;
      if (good && this.rand() < 0.12 + 0.3 * this.skill) sim.special(this.id);
    }
  }
}
