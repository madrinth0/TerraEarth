/**
 * Police and fire crews. Somebody has to see or hear trouble and call it in; crews then drive in along
 * the streets, look round the last place reported, and leave again. Without a street plan nobody comes.
 */
export interface StreetLine {
  axis: 'x' | 'z';
  center: number;
  min: number;
  max: number;
  y?: number;
  bridgeProfile?: unknown;
}
interface Spot { x: number; z: number }
interface Node extends Spot { links: Node[] }

export interface EmergencyUnit extends Spot {
  kind: 'police' | 'firetruck';
  active: boolean;
  hijacked: boolean;
  leaving: boolean;
  parked: boolean;
  y: number;
  yaw: number;
  speed: number;
  steer: number;
  /** Smoothed push along the road, m/s². */
  pull: number;
  /** Metres rolled, for the wheels. */
  rolled: number;
  route: Spot[];
  leg: number;
  /** Metres short of the end of the route to stop at, so crews queue rather than stack up. */
  stopShort: number;
  bay: Spot;
}

/** The point a given distance before the end of a route. */
function placeBefore(route: Spot[], back: number): Spot {
  for (let i = route.length - 1; i > 0; i--) {
    const a = route[i], b = route[i - 1], length = Math.hypot(b.x - a.x, b.z - a.z);
    if (back <= length) return { x: a.x + ((b.x - a.x) * back) / length, z: a.z + ((b.z - a.z) * back) / length };
    back -= length;
  }
  return route[0] ?? { x: 0, z: 0 };
}

const UNITS = 12;
const PATIENCE = 40;
const CORNER_SPEED = 6.5;
/** Crews run just beside the centre line; traffic holds its lane and stops for them. */
const LANE = 0.6;
const KERB = 3.2;

export class EmergencyService {
  public readonly units: EmergencyUnit[] = [];
  /** 0..1: how much has been reported lately. */
  public heat = 0;
  public x = 0;
  public z = 0;
  private nodes: Node[] = [];
  private streets: Array<StreetLine & { nodes: Node[] }> = [];
  private side: (axis: 'x' | 'z', dir: 1 | -1) => number = () => 1;
  private calls: Array<{ x: number; z: number; severity: number; fire: boolean; wait: number }> = [];
  private quiet = 1e9;
  private fire = 0;
  private dispatchWait = 0;

  constructor() {
    for (let i = 0; i < UNITS; i++) {
      this.units.push({ kind: i % 3 === 2 ? 'firetruck' : 'police', active: false, hijacked: false, leaving: false, parked: false, x: 0, y: -200, z: 0, yaw: 0, speed: 0, steer: 0, pull: 0, rolled: 0, route: [], leg: 0, stopShort: 0, bay: { x: 0, z: 0 } });
    }
  }

  /** Takes over the street plan of the city just entered; an empty one means nobody is on duty. */
  public setCity(streets: StreetLine[], originX: number, originZ: number, side: (axis: 'x' | 'z', dir: 1 | -1) => number): void {
    this.reset();
    this.side = side;
    this.nodes = [];
    this.streets = streets.filter((s) => (s.y ?? 0) < 2 && !s.bridgeProfile).map((s) => {
      const across = s.axis === 'x' ? originZ : originX, along = s.axis === 'x' ? originX : originZ;
      return { axis: s.axis, center: s.center + across, min: s.min + along, max: s.max + along, nodes: [] };
    });
    for (const a of this.streets) {
      if (a.axis !== 'x') continue;
      for (const b of this.streets) {
        if (b.axis !== 'z' || b.center < a.min - 8 || b.center > a.max + 8 || a.center < b.min - 8 || a.center > b.max + 8) continue;
        const node: Node = { x: b.center, z: a.center, links: [] };
        this.nodes.push(node);
        a.nodes.push(node);
        b.nodes.push(node);
      }
    }
    for (const s of this.streets) {
      s.nodes.sort((p, q) => (s.axis === 'x' ? p.x - q.x : p.z - q.z));
      for (let i = 1; i < s.nodes.length; i++) {
        s.nodes[i].links.push(s.nodes[i - 1]);
        s.nodes[i - 1].links.push(s.nodes[i]);
      }
    }
  }

  public reset(): void {
    this.heat = this.fire = this.calls.length = 0;
    this.quiet = 1e9;
    for (const u of this.units) u.active = u.hijacked = false;
  }

  /** Somebody saw it: they get clear, find their phone and call. */
  public report(x: number, z: number, severity: number, fire: boolean): void {
    if (!this.nodes.length) return;
    const same = this.calls.find((c) => Math.hypot(c.x - x, c.z - z) < 60);
    if (same) {
      same.severity += severity;
      same.fire ||= fire;
    } else if (this.calls.length < 6) this.calls.push({ x, z, severity, fire, wait: this.heat > 0 ? 1 : 2.5 + Math.random() * 2 });
  }

  public update(dt: number, playerX: number, playerZ: number, hidden: (x: number, z: number) => boolean): void {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const call = this.calls[i];
      if ((call.wait -= dt) > 0) continue;
      this.calls.splice(i, 1);
      const moved = Math.hypot(call.x - this.x, call.z - this.z) > 45;
      this.heat = Math.min(1, this.heat + call.severity);
      if (call.fire) this.fire = 60;
      this.x = call.x;
      this.z = call.z;
      this.quiet = 0;
      this.units.forEach((u) => { if (u.active && (moved || u.leaving)) this.send(u, call); });
    }
    // The search only starts once somebody has got there.
    this.quiet += dt * (this.units.some((u) => u.active && u.parked) ? 1 : 0.35);
    this.fire = Math.max(0, this.fire - dt);
    if (this.quiet > PATIENCE) this.heat = Math.max(0, this.heat - dt * 0.05);

    const searching = this.quiet < PATIENCE && this.heat > 0.05;
    this.dispatchWait -= dt;
    let police = Math.ceil(this.heat * 8), engines = this.fire > 0 ? Math.ceil(this.heat * 3) : 0;
    this.units.forEach((u, slot) => {
      if (u.hijacked) return;
      const needed = searching && (u.kind === 'police' ? police-- > 0 : engines-- > 0);
      if (!u.active) {
        if (needed && this.dispatchWait <= 0) {
          this.dispatchWait = 0.8;
          this.spawn(u, playerX, playerZ, hidden);
        }
        return;
      }
      if (!searching && !u.leaving && (u.parked || this.quiet > PATIENCE + 20) && this.dispatchWait <= 0) {
        this.dispatchWait = 1.2;
        u.leaving = true;
        const out = this.nodes.reduce((best, n) => (Math.hypot(n.x - playerX, n.z - playerZ) > Math.hypot(best.x - playerX, best.z - playerZ) ? n : best));
        this.send(u, out);
        u.leaving = true;
      }
      this.drive(u, slot, dt);
      const far = Math.hypot(u.x - playerX, u.z - playerZ);
      if (u.leaving && far > 200 && (far > 450 || u.parked || hidden(u.x, u.z))) u.active = false;
    });
  }

  private spawn(u: EmergencyUnit, playerX: number, playerZ: number, hidden: (x: number, z: number) => boolean): void {
    let start: Node | null = null, least = Infinity;
    for (let tries = 0; tries < 24; tries++) {
      const n = this.nodes[Math.floor(Math.random() * this.nodes.length)];
      const far = Math.hypot(n.x - playerX, n.z - playerZ), work = Math.hypot(n.x - this.x, n.z - this.z);
      if (far < 150 || work < 100 || work > 520 || work > least) continue;
      if (this.units.some((o) => o.active && Math.hypot(o.x - n.x, o.z - n.z) < 15)) continue;
      if (far > 380 || hidden(n.x, n.z)) { start = n; least = work; }
    }
    if (!start) return;
    u.x = start.x;
    u.z = start.z;
    u.speed = 9;
    u.steer = 0;
    this.send(u, this);
    if (u.route.length < 2) return;
    u.x = u.route[0].x;
    u.z = u.route[0].z;
    u.yaw = Math.atan2(u.route[1].x - u.x, u.route[1].z - u.z);
    u.active = true;
  }

  private send(u: EmergencyUnit, to: Spot): void {
    u.route = this.plan(u, to);
    u.leg = 0;
    u.leaving = u.parked = false;
    // Everybody gets a place of their own along the way in.
    for (u.stopShort = 3; u.stopShort < 140; u.stopShort += 3) {
      u.bay = placeBefore(u.route, u.stopShort);
      if (!this.units.some((o) => o !== u && o.active && !o.leaving && Math.hypot(o.bay.x - u.bay.x, o.bay.z - u.bay.z) < 9.5)) break;
    }
  }

  private nearestStreet(at: Spot): { street: StreetLine & { nodes: Node[] }; x: number; z: number } | null {
    let best = null, gap = Infinity;
    for (const street of this.streets) {
      if (!street.nodes.length) continue;
      const along = Math.min(street.max, Math.max(street.min, street.axis === 'x' ? at.x : at.z));
      const x = street.axis === 'x' ? along : street.center, z = street.axis === 'x' ? street.center : along;
      const d = Math.hypot(x - at.x, z - at.z);
      if (d < gap) { gap = d; best = { street, x, z }; }
    }
    return best;
  }

  /** The shortest way through the streets, already shifted into the lane. */
  private plan(from: Spot, to: Spot): Spot[] {
    const a = this.nearestStreet(from), b = this.nearestStreet(to);
    if (!a || !b) return [];
    let line: Spot[] = [];
    if (a.street === b.street) line = [a, b];
    else {
      const cost = new Map<Node, number>(), back = new Map<Node, Node>(), open = new Set<Node>();
      const length = (p: Spot, q: Spot) => Math.abs(p.x - q.x) + Math.abs(p.z - q.z);
      for (const n of a.street.nodes) { cost.set(n, length(a, n)); open.add(n); }
      while (open.size) {
        let at: Node | null = null;
        for (const n of open) if (!at || cost.get(n)! < cost.get(at)!) at = n;
        open.delete(at!);
        for (const n of at!.links) {
          const c = cost.get(at!)! + length(at!, n);
          if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); back.set(n, at!); open.add(n); }
        }
      }
      let end: Node | undefined, total = Infinity;
      for (const n of b.street.nodes) {
        const c = (cost.get(n) ?? Infinity) + length(n, b);
        if (c < total) { total = c; end = n; }
      }
      if (!end) return [];
      for (let n: Node | undefined = end; n; n = back.get(n)) line.unshift(n);
      line = [a, ...line, b];
    }
    const kept: Spot[] = [];
    for (const p of line) {
      const n = kept.length, q = kept[n - 1], o = kept[n - 2];
      if (q && Math.abs(q.x - p.x) + Math.abs(q.z - p.z) < 1) continue;
      // Straight on: the crossing in between is no corner.
      if (o && ((Math.abs(o.x - q.x) < 0.5 && Math.abs(q.x - p.x) < 0.5) || (Math.abs(o.z - q.z) < 0.5 && Math.abs(q.z - p.z) < 0.5))) kept.pop();
      kept.push({ x: p.x, z: p.z });
    }
    const out = kept.map((p) => ({ ...p }));
    for (let i = 1; i < kept.length; i++) {
      const alongX = Math.abs(kept[i].x - kept[i - 1].x) > Math.abs(kept[i].z - kept[i - 1].z), axis = alongX ? 'z' : 'x';
      const dir = Math.sign(alongX ? kept[i].x - kept[i - 1].x : kept[i].z - kept[i - 1].z) as 1 | -1;
      const shift = this.side(alongX ? 'x' : 'z', dir) * LANE;
      out[i][axis] += shift;
      out[i - 1][axis] += shift;
    }
    return out;
  }

  private drive(u: EmergencyUnit, slot: number, dt: number): void {
    const truck = u.kind === 'firetruck', wheelbase = truck ? 4.6 : 2.9, top = truck ? 16 : 23;
    if (u.parked) { u.pull -= u.pull * Math.min(1, dt * 5); return; }
    if (u.route.length < 2) { u.parked = true; return; }
    let a = u.route[u.leg], b = u.route[u.leg + 1];
    let length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let along = ((u.x - a.x) * (b.x - a.x) + (u.z - a.z) * (b.z - a.z)) / length;
    const look = 4.5 + u.speed * 0.4;
    if (along > length - look * 0.6 && u.leg < u.route.length - 2) {
      u.leg++;
      a = b;
      b = u.route[u.leg + 1];
      length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      along = Math.max(0, ((u.x - a.x) * (b.x - a.x) + (u.z - a.z) * (b.z - a.z)) / length);
    }
    const last = u.leg === u.route.length - 2, reach = last ? along + look : Math.min(length, along + look);
    let left = length - along;
    for (let i = u.leg + 1; i < u.route.length - 1; i++) left += Math.hypot(u.route[i + 1].x - u.route[i].x, u.route[i + 1].z - u.route[i].z);
    const stop = left - u.stopShort;
    // Pull over to the kerb at the end, so that the next crew gets past.
    const alongX = Math.abs(b.x - a.x) > Math.abs(b.z - a.z), dir = Math.sign(alongX ? b.x - a.x : b.z - a.z) as 1 | -1;
    const kerb = stop < 24 ? this.side(alongX ? 'x' : 'z', dir) * KERB : 0;
    const aimX = a.x + ((b.x - a.x) / length) * reach + (alongX ? 0 : kerb), aimZ = a.z + ((b.z - a.z) / length) * reach + (alongX ? kerb : 0);
    const off = Math.atan2(aimX - u.x, aimZ - u.z) - u.yaw, bend = Math.atan2(Math.sin(off), Math.cos(off));
    const wanted = Math.max(-0.62, Math.min(0.62, Math.atan2(2 * wheelbase * Math.sin(bend), look)));
    u.steer += (wanted - u.steer) * Math.min(1, dt * 7);

    let goal = last ? Infinity : Math.sqrt(CORNER_SPEED ** 2 + 2 * 4.5 * Math.max(0, length - along - 7));
    goal = Math.min(goal, stop > 0 ? Math.sqrt(2 * 4 * stop) : 0, top, Math.abs(bend) > 0.35 ? CORNER_SPEED : top);
    for (let i = 0; i < UNITS; i++) {
      const o = this.units[i];
      // Of two on the move the later one yields, so they cannot wait for each other.
      if (i === slot || (i > slot && !o.parked)) continue;
      const dx = o.x - u.x, dz = o.z - u.z;
      const ahead = dx * Math.sin(u.yaw) + dz * Math.cos(u.yaw);
      if (o.active && ahead > 0 && ahead < 26 && Math.abs(dx * Math.cos(u.yaw) - dz * Math.sin(u.yaw)) < 1.7) goal = Math.min(goal, Math.max(0, (ahead - 9) * 1.2));
    }
    const change = Math.max(-7 * dt, Math.min(4.2 * dt, goal - u.speed));
    u.speed += change;
    if (dt > 0) u.pull += (change / dt - u.pull) * Math.min(1, dt * 5);
    if (stop < 1 && u.speed < 0.3) { u.speed = 0; u.parked = true; }
    u.yaw += (u.speed / wheelbase) * Math.tan(u.steer) * dt;
    u.x += Math.sin(u.yaw) * u.speed * dt;
    u.z += Math.cos(u.yaw) * u.speed * dt;
    u.rolled += u.speed * dt;
  }
}
