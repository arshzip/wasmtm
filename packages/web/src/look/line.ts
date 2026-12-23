/*
 * The way round a map: a point every nine metres (x, y, z) along a driven
 * line, smoothed (tools/maps/line.py makes them). Where the rubber lies,
 * which way the lights run, where no tree stands.
 */

/** A place seen from above, from the line. */
export interface Nearest {
  /* m */
  distance: number;
  /* the same with a sign: negative to the left */
  across: number;
  /* how far round (m) */
  along: number;
  /* which way the line goes there */
  dx: number;
  dz: number;
}

export class Line {
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /* metres from the start */
  readonly along: Float32Array;
  readonly length: number;

  constructor(points: number[]) {
    this.count = points.length / 3;
    const of = (k: number) => Float32Array.from({ length: this.count }, (_, i) => points[i * 3 + k]);
    const [x, y, z] = [of(0), of(1), of(2)];
    const along = new Float32Array(this.count);
    for (let i = 1; i < this.count; i++) along[i] = along[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1], z[i] - z[i - 1]);
    this.x = x;
    this.y = y;
    this.z = z;
    this.along = along;
    this.length = along[this.count - 1];
  }

  /** The nearest place on the line, seen from above. */
  nearest(x: number, z: number): Nearest {
    let best = Infinity;
    const out = { distance: 0, across: 0, along: 0, dx: 1, dz: 0 };
    for (let i = 1; i < this.count; i++) {
      const ax = this.x[i - 1];
      const az = this.z[i - 1];
      const bx = this.x[i] - ax;
      const bz = this.z[i] - az;
      const length = bx * bx + bz * bz;
      const t = length > 0 ? Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / length)) : 0;
      const px = x - ax - bx * t;
      const pz = z - az - bz * t;
      const d = px * px + pz * pz;
      if (d >= best) continue;
      best = d;
      out.along = this.along[i - 1] + (this.along[i] - this.along[i - 1]) * t;
      const l = Math.sqrt(length) || 1;
      out.dx = bx / l;
      out.dz = bz / l;
      out.across = Math.sqrt(d) * (px * bz - pz * bx > 0 ? -1 : 1);
    }
    out.distance = Math.sqrt(best);
    return out;
  }
}
