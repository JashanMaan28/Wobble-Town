"""Wobble Town: ride in other people's cars.
- Every car has 3 passenger seats. Walk up to a car someone is driving, or to someone else's own car, and press E to ride.
- Your own spawned car is shared online, so other players see it and can hop in.
- Cars online are named by a stable key (0-2 for the town's parked cars, the owner's id for a spawned car) instead of
  their position in the local list, so a remote player's spawned car no longer moves yours.
Runs after patch_town_net.py."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:120])
    s = s.replace(a, b)

# ---------- the car: seats for passengers ----------
sub("        this.pos = new V3(x, 0, z); this.yaw = yaw; this.speed = 0; this.steer = 0; this.driver = null; this.owner = owner; this.color = color;",
    "        this.pos = new V3(x, 0, z); this.yaw = yaw; this.speed = 0; this.steer = 0; this.driver = null; this.owner = owner; this.color = color;\n        this.riders = [null, null, null]; this.key = null;   // passengers: front, back-left, back-right")
sub("    sync() { this.group.position.copy(this.pos); this.group.rotation.y = this.yaw; }\n    seatPos() { return new V3(this.pos.x + Math.cos(this.yaw) * 1.3 + Math.sin(this.yaw) * -0.8, this.pos.y + 3.2, this.pos.z - Math.sin(this.yaw) * 1.3 + Math.cos(this.yaw) * -0.8); }",
    """    sync() {
        this.group.position.copy(this.pos); this.group.rotation.y = this.yaw;
        if (this.riders) for (let i = 0; i < 3; i++) { const r = this.riders[i]; if (r) { r.pos.copy(this.seatPos(i + 1)).add(new V3(0, -1.6, 0)); r.yaw = this.yaw; r.vel.set(0, 0, 0); } }
    }
    // seat 0 is the driver, 1 the front passenger, 2 and 3 the back seats
    seatPos(i = 0) {
        const lx = i % 2 ? -1.3 : 1.3, fz = i < 2 ? -0.8 : -3.4, c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
        return new V3(this.pos.x + c * lx + sn * fz, this.pos.y + 3.2, this.pos.z - sn * lx + c * fz);
    }
    freeSeats() { return this.riders.filter(r => !r).length; }
    ride(ch, seat = 0) {
        if (ch.ride === this) return true;
        let i = seat >= 1 && seat <= 3 && !this.riders[seat - 1] ? seat - 1 : this.riders.indexOf(null);
        if (i < 0) return false;
        if (ch.ride) ch.ride.unride(ch, true);
        if (ch.seat) { ch.seat.by = null; ch.seat = null; }
        this.riders[i] = ch; ch.ride = this; ch.rideSeat = i + 1; ch.vel.set(0, 0, 0); ch.emote = null;
        this.sync();
        if (ch.isPlayer) Sound.door();
        return true;
    }
    unride(ch, quiet = false) {
        const i = this.riders.indexOf(ch); if (i < 0) { if (ch.ride === this) ch.ride = null; return; }
        this.riders[i] = null; ch.ride = null; ch.rideSeat = 0;
        if (!quiet) { this.stepOut(ch, (i + 1) % 2 ? -5 : 5, i ? -3.4 : -0.8); Sound.door(); }
    }
    // put someone on the ground next to the car (sx: sideways, fz: forwards, in the car's frame)
    stepOut(ch, sx, fz) {
        const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
        ch.pos.set(this.pos.x + c * sx + sn * fz, 0, this.pos.z - sn * sx + c * fz);
        query(ch.pos.x - 1, ch.pos.z - 1, ch.pos.x + 1, ch.pos.z + 1, QL);
        let top = 0; for (const s of QL) if (ch.pos.x > s.min.x - 1 && ch.pos.x < s.max.x + 1 && ch.pos.z > s.min.z - 1 && ch.pos.z < s.max.z + 1 && s.max.y < 3) top = Math.max(top, s.max.y);
        ch.pos.y = top; ch.vel.set(0, 0, 0);
    }""")
sub("    dispose() { scene.remove(this.group);",
    "    dispose() {\n        if (this.driver) this.exit();\n        for (const r of this.riders) if (r) this.unride(r);\n        scene.remove(this.group);")
# passengers aren't pushed out of the way by the car they're sitting in
sub("            if (p.car || p.dead) continue;", "            if (p.car || p.ride || p.dead) continue;")

# ---------- characters ----------
sub("this.emote = null; this.seat = null; this.car = null; this.dead = false;", "this.emote = null; this.seat = null; this.car = null; this.ride = null; this.rideSeat = 0; this.dead = false;")
sub("        if (this.dead || this.seat || this.car) return;", "        if (this.dead || this.seat || this.car || this.ride) return;")
sub("        if (this.car) st = 'drive';", "        if (this.car) st = 'drive';\n        else if (this.ride) st = 'sit';")
sub("        if (this.car) this.car.exit(true);\n        this.av.root.updateMatrixWorld(true);", "        if (this.car) this.car.exit(true);\n        if (this.ride) this.ride.unride(this, true);\n        this.av.root.updateMatrixWorld(true);")
sub("        this.pos.copy(this.spawnPos()); this.vel.set(0, 0, 0); this.dead = false; this.seat = null; this.emote = null; this.ff = 2.5;",
    "        if (this.ride) this.ride.unride(this, true);\n        this.pos.copy(this.spawnPos()); this.vel.set(0, 0, 0); this.dead = false; this.seat = null; this.emote = null; this.ff = 2.5;")
sub("        for (const o of people) { if (o === ch || o.dead || o.car || o.seat) continue;", "        for (const o of people) { if (o === ch || o.dead || o.car || o.ride || o.seat) continue;")

# ---------- getting in and out ----------
s = s.replace("if (me.car) me.car.exit(); if (me.seat) standUp(me);", "if (me.car) me.car.exit(); if (me.ride) me.ride.unride(me); if (me.seat) standUp(me);")
assert s.count("if (me.ride) me.ride.unride(me); if (me.seat) standUp(me);") >= 5
sub("    if (me.car) me.car.exit();\n    if (myCar) myCar.dispose();", "    if (me.car) me.car.exit(); if (me.ride) me.ride.unride(me);\n    if (myCar) myCar.dispose();")
sub("    if (me.car) return { text: 'Get out', obj: 'Car', act: () => me.car.exit(), anchor: me.car.pos.clone().add(new V3(0, 7, 0)) };",
    "    if (me.car) return { text: 'Get out', obj: 'Car', act: () => me.car.exit(), anchor: me.car.pos.clone().add(new V3(0, 7, 0)) };\n"
    "    if (me.ride) { const c = me.ride; return { text: 'Get out', obj: c.driver ? `${c.driver.cfg.name}'s ride` : 'Car', act: () => c.unride(me), anchor: c.pos.clone().add(new V3(0, 7, 0)) }; }")
sub("    for (const c of cars) { if (c.driver) continue; const d = c.pos.distanceTo(me.pos); if (d < 9 && d < bd) { bd = d; best = { text: 'Drive', obj: 'Car', act: () => c.enter(me), anchor: c.pos.clone().add(new V3(0, 7, 0)) }; } }",
    """    for (const c of cars) {
        const d = c.pos.distanceTo(me.pos); if (d >= 9 || d >= bd) continue;
        // someone else's car (being driven, or their own spawned car): hop in as a passenger
        const theirs = c.driver || c.net || (c.owner && c.owner !== me);
        if (theirs) { if (!c.freeSeats()) continue; const who = c.driver ? c.driver.cfg.name : c.owner ? c.owner.cfg.name : ''; bd = d; best = { text: 'Ride', obj: who ? `${who}'s car` : 'Car', act: () => c.ride(me), anchor: c.pos.clone().add(new V3(0, 7, 0)) }; continue; }
        bd = d; best = { text: 'Drive', obj: 'Car', act: () => c.enter(me), anchor: c.pos.clone().add(new V3(0, 7, 0)) };
    }""")
# a passenger just sits there; Space hops out
sub("        else if (me.car) me.car.update(dt, inp);", "        else if (me.car) me.car.update(dt, inp);\n        else if (me.ride) { if (inp.jump) me.ride.unride(me); }")
sub("        $('carHint').classList.toggle('hidden', !me.car);",
    "        $('carHint').classList.toggle('hidden', !me.car && !me.ride);\n        { const ht = me.ride ? 'Riding along · E or Space to get out' : 'W/S drive · A/D steer · H horn · E get out'; if ($('carHint').textContent !== ht) $('carHint').textContent = ht; }")

# ---------- camera follows the car you're riding in ----------
sub("    cam.first = arena.active ? !me.dead : (cam.distT < 1.2 && !me.car);", "    cam.first = arena.active ? !me.dead : (cam.distT < 1.2 && !me.car && !me.ride);")
sub("    const focus = me.car ? me.car.pos.clone().add(new V3(0, 5, 0)) :", "    const veh = me.car || me.ride;\n    const focus = veh ? veh.pos.clone().add(new V3(0, 5, 0)) :")
sub("    cam.target.lerp(focus, me.car ? 1 : 1 - Math.pow(0.000001, dt));", "    cam.target.lerp(focus, veh ? 1 : 1 - Math.pow(0.000001, dt));")
sub("        let d = me.car ? Math.max(cam.dist, 16) :", "        let d = veh ? Math.max(cam.dist, 16) :")

# ---------- stable car keys ----------
sub("    new Car('#e53935', 100, 39, Math.PI); new Car('#1e88e5', 140, 93, 0); new Car('#fdd835', 160, 39, Math.PI);",
    "    [new Car('#e53935', 100, 39, Math.PI), new Car('#1e88e5', 140, 93, 0), new Car('#fdd835', 160, 39, Math.PI)].forEach((c, i) => { c.key = i; });")

# ---------- online ----------
# my state: [x, y, z, yaw, anim, drivingCar, carSpeed, ridingCar, seat, myCarColor, myCarX, myCarY, myCarZ, myCarYaw]
sub("    const s = [r2(src.pos.x), r2(c ? c.pos.y : me.pos.y), r2(src.pos.z), Math.round(src.yaw * 1000) / 1000, st, c ? cars.indexOf(c) : -1, c ? Math.round(c.speed) : 0];",
    """    const s = [r2(src.pos.x), r2(c ? c.pos.y : me.pos.y), r2(src.pos.z), Math.round(src.yaw * 1000) / 1000, me.ride && !me.dead ? 'sit' : st, c ? carKey(c) : -1, c ? Math.round(c.speed) : 0,
        me.ride ? carKey(me.ride) : -1, me.ride ? me.rideSeat : 0];
    if (myCar && cars.includes(myCar)) s.push(myCar.color, r2(myCar.pos.x), r2(myCar.pos.y), r2(myCar.pos.z), Math.round(myCar.yaw * 1000) / 1000);""")
sub("    const [x, y, z, yaw, st, ci, cs] = s;\n    r.zone = zone || r.zone; r.st = st;\n    r.buf.push({ t: performance.now(), x, y, z, yaw, st, ci, cs });",
    "    const [x, y, z, yaw, st, ci, cs, rk, rs] = s;\n    r.zone = zone || r.zone; r.st = st;\n    r.buf.push({ t: performance.now(), x, y, z, yaw, st, ci, cs, rk, rs });\n    remoteOwnCar(r, s[9], s[10], s[11], s[12], s[13]);")
sub("        const car = cur.ci >= 0 ? cars[cur.ci] : null;", "        const car = carByKey(cur.ci);")
sub("""ch.pos.copy(car.seatPos()).add(new V3(0, -1.6, 0)); ch.yaw = yaw; ch.vel.set(0, 0, 0); continue; }
        }""", """ch.pos.copy(car.seatPos()).add(new V3(0, -1.6, 0)); ch.yaw = yaw; ch.vel.set(0, 0, 0); continue; }
        }
        // passengers sit in their seat, wherever the car is on our screen
        const rcar = r.zone === 'town' && cur.st !== 'dead' ? carByKey(cur.rk) : null;
        if (ch.ride && ch.ride !== rcar) ch.ride.unride(ch, true);
        if (rcar && (ch.ride === rcar || rcar.ride(ch, cur.rs))) { ch.seat = null; ch.emote = null; continue; }""")
sub("        if (r.car) { r.car.driver = null; r.car.net = null; r.ch.car = null; }\n        if (r.ch) { scene.remove(r.ch.av.root);",
    "        if (r.car) { r.car.driver = null; r.car.net = null; r.ch.car = null; }\n        if (r.ch && r.ch.ride) r.ch.ride.unride(r.ch, true);\n        if (r.pcar) { r.pcar.dispose(); r.pcar = null; }\n        if (r.ch) { scene.remove(r.ch.av.root);")
sub("// draw remote players ~120ms in the past", """// cars online are named by a key: 0-2 for the town's parked cars, the owner's player id for a spawned car
function carKey(c) { return c.key !== null && c.key !== undefined ? c.key : c === myCar ? (Net.id || 'me') : -1; }
function carByKey(k) {
    if (typeof k === 'number') return k >= 0 ? cars.find(c => c.key === k) || null : null;
    if (typeof k !== 'string' || !k) return null;
    if (k === Net.id) return myCar && cars.includes(myCar) ? myCar : null;
    const r = Net.remotes.get(k); return r && r.pcar || null;
}
// someone else's spawned car: shown parked where their game says it is (while nobody is driving it)
function remoteOwnCar(r, col, x, y, z, yaw) {
    const ok = typeof col === 'string' && /^#[0-9a-f]{6}$/i.test(col) && [x, y, z, yaw].every(v => typeof v === 'number' && isFinite(v));
    if (!ok || (r.pcar && r.pcar.color !== col)) { if (r.pcar) { r.pcar.dispose(); r.pcar = null; } if (!ok) return; }
    if (!r.pcar) { r.pcar = new Car(col, x, z, yaw, r.ch); r.pcar.key = r.id; }
    const c = r.pcar;
    if (!c.driver) { c.pos.set(x, y, z); c.yaw = yaw; c.speed = 0; c.sync(); }
}
// draw remote players ~120ms in the past""")

open(p, 'w', encoding='utf-8').write(s)
print('patched cars', len(s))
