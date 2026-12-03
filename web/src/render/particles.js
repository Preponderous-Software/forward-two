// Particles that live for more than a frame: spray thrown by a paddle blade,
// the plume at the foot of a drop, the burst off a rock, confetti for a medal.
// A fixed pool (struct of arrays, no allocation per frame); each particle
// arcs under gravity with a little air drag and dies when its life runs out
// or it falls back into the water (floorAt). Pure: no DOM, no engine; draw()
// pushes point rows (see render/bridge.js Rows) for the frame.

export const MAX_PARTICLES = 900;

export class Particles {
  constructor(cap = MAX_PARTICLES, rnd = Math.random) {
    this.cap = cap; this.rnd = rnd; this.n = 0; this.cursor = 0;
    const F = () => new Float32Array(cap);
    this.x = F(); this.y = F(); this.z = F(); this.vx = F(); this.vy = F(); this.vz = F();
    this.life = F(); this.max = F(); this.size = F(); this.px = F(); this.g = F(); this.drag = F();
    this.r = F(); this.gr = F(); this.b = F(); this.a = F(); this.floor = new Uint8Array(cap);
    this.scale = 1;   // the device tier's share of each burst (perf: low tiers throw fewer drops)
  }

  get count() { return this.n; }

  // Throw `n` particles from (x, y, z). Options: speed (sideways m/s), up
  // (upward m/s), dir [dx, dz] to bias the throw, spread (radius at the
  // start, m), size (world m), px (min pixels), life (s), colour [r, g, b]
  // or colours (a list, one picked per particle), alpha, gravity, drag,
  // floor (die on falling back below the water). Returns how many were added.
  burst(x, y, z, o = {}) {
    const R = this.rnd, n = Math.max(0, Math.round((o.n ?? 12) * this.scale));
    const speed = o.speed ?? 2.5, up = o.up ?? 3, spread = o.spread ?? 0.3, life = o.life ?? 0.9;
    const dx = o.dir ? o.dir[0] : 0, dz = o.dir ? o.dir[1] : 0;
    let added = 0;
    for (let k = 0; k < n; k++) {
      // When full, slots are reused round-robin, so a new burst always shows.
      const i = this.n < this.cap ? this.n++ : (this.cursor = (this.cursor + 1) % this.cap);
      const a = R() * Math.PI * 2, s = speed * (0.35 + R() * 0.65), rr = spread * Math.sqrt(R());
      this.x[i] = x + Math.cos(a) * rr; this.y[i] = y; this.z[i] = z + Math.sin(a) * rr;
      this.vx[i] = Math.cos(a) * s + dx; this.vz[i] = Math.sin(a) * s + dz; this.vy[i] = up * (0.55 + R() * 0.45);
      const l = life * (0.6 + R() * 0.4);
      this.life[i] = l; this.max[i] = l;
      this.size[i] = (o.size ?? 0.22) * (0.7 + R() * 0.6); this.px[i] = o.px ?? 3;
      this.g[i] = o.gravity ?? 9.8; this.drag[i] = o.drag ?? 0.8;
      const c = o.colours ? o.colours[(R() * o.colours.length) | 0] : (o.colour || [0.93, 0.96, 1]);
      this.r[i] = c[0]; this.gr[i] = c[1]; this.b[i] = c[2]; this.a[i] = o.alpha ?? 0.8;
      this.floor[i] = o.floor === false ? 0 : 1;
      added++;
    }
    return added;
  }

  // Advance every particle by dt. floorAt(x, z) gives the water (or ground)
  // height there, or NaN; a particle that falls below it is gone.
  step(dt, floorAt = null) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= k; this.vz[i] *= k; this.vy[i] = this.vy[i] * k - this.g[i] * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
      let dead = this.life[i] <= 0;
      if (!dead && this.floor[i] && floorAt && this.vy[i] < 0) {
        const f = floorAt(this.x[i], this.z[i]);
        if (f === f && this.y[i] < f) dead = true;
      }
      if (dead) this.kill(i); else i++;
    }
  }

  // Swap-remove: the last particle takes slot i.
  kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (const A of [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.life, this.max, this.size, this.px, this.g, this.drag, this.r, this.gr, this.b, this.a, this.floor]) A[i] = A[j];
  }

  clear() { this.n = 0; }

  // Point rows: x, y, z, px, world size, r, g, b, alpha, flags. Particles
  // fade out over the last part of their life and swell a little as they go.
  draw(points, flags = 1) {
    for (let i = 0; i < this.n; i++) {
      const f = this.life[i] / this.max[i], fade = Math.min(1, f * 2.5);
      points.push(this.x[i], this.y[i], this.z[i], this.px[i], this.size[i] * (1.4 - 0.4 * f), this.r[i], this.gr[i], this.b[i], this.a[i] * fade, flags);
    }
  }
}
