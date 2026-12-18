(function (exports) {
  'use strict';

  const C = typeof module !== 'undefined' && module.exports
    ? require('./constants')
    : window.SurvivShared;
  const MapGen = typeof module !== 'undefined' && module.exports
    ? require('./mapGen')
    : window.SurvivShared;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  function segmentIntersectsRect(x1, y1, x2, y2, r) {
    let t0 = 0;
    let t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const p = [-dx, dx, -dy, dy];
    const q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return null;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return null;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return null;
          if (t < t1) t1 = t;
        }
      }
    }
    if (t0 <= t1) return t0;
    return null;
  }

  function segmentIntersectsCircle(x1, y1, x2, y2, cx, cy, cr) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const fx = x1 - cx;
    const fy = y1 - cy;
    const a = dx * dx + dy * dy;
    if (a < 1e-8) return null;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - cr * cr;
    let disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    disc = Math.sqrt(disc);
    const t1 = (-b - disc) / (2 * a);
    const t2 = (-b + disc) / (2 * a);
    if (t1 >= 0 && t1 <= 1) return t1;
    if (t2 >= 0 && t2 <= 1) return t2;
    if (c <= 0) return 0;
    return null;
  }

  function resolveCircleRect(ent, radius, r) {
    const closestX = clamp(ent.x, r.x, r.x + r.w);
    const closestY = clamp(ent.y, r.y, r.y + r.h);
    const dx = ent.x - closestX;
    const dy = ent.y - closestY;
    const dSq = dx * dx + dy * dy;
    if (dSq >= radius * radius) return false;

    if (dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const overlap = radius - d;
      ent.x += (dx / d) * overlap;
      ent.y += (dy / d) * overlap;
    } else {
      // Center is inside rect: push out nearest edge
      const left = ent.x - r.x;
      const right = r.x + r.w - ent.x;
      const top = ent.y - r.y;
      const bottom = r.y + r.h - ent.y;
      const m = Math.min(left, right, top, bottom);
      if (m === left) ent.x = r.x - radius;
      else if (m === right) ent.x = r.x + r.w + radius;
      else if (m === top) ent.y = r.y - radius;
      else ent.y = r.y + r.h + radius;
    }
    return true;
  }

  function resolveCircleCircle(ent, r1, cx, cy, r2) {
    const dx = ent.x - cx;
    const dy = ent.y - cy;
    const minD = r1 + r2;
    const dSq = dx * dx + dy * dy;
    if (dSq >= minD * minD) return false;
    const d = Math.sqrt(dSq) || 0.001;
    const overlap = minD - d;
    ent.x += (dx / d) * overlap;
    ent.y += (dy / d) * overlap;
    return true;
  }

  function getObstacleRect(o) {
    const half = o.size * 0.5;
    return { x: o.x - half, y: o.y - half, w: o.size, h: o.size };
  }

  function stepPlayerMotion(p, input, map, obstacles, doors, otherPlayers, dt) {
    let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const mLen = Math.hypot(mx, my);
    if (mLen > 0) { mx /= mLen; my /= mLen; }

    p.inWater = map.isWater(p.x, p.y);
    let spd = C.PLAYER_BASE_SPEED;
    if ((p.adrenaline || 0) >= 50) spd *= 1 + C.BOOST_SPEED_BONUS;
    if (p.inWater) spd *= C.WATER_SPEED_MULT;
    if ((p.healTimer || 0) > 0) spd *= C.HEAL_SPEED_MULT;
    if ((p.activeSlot === 0 || p.activeSlot === 1) && p.weapons && p.weapons[p.activeSlot]) {
      spd *= C.WEAPONS[p.weapons[p.activeSlot].id].speedMult || 1.0;
    } else if (p.activeSlot === 2) {
      spd *= (C.MELEE[p.melee] && C.MELEE[p.melee].speedMult) || 1.02;
    }

    p.vx = mx * spd;
    p.vy = my * spd;
    p.x = clamp(p.x + p.vx * dt, C.PLAYER_RADIUS + 8, map.worldSize - C.PLAYER_RADIUS - 8);
    p.y = clamp(p.y + p.vy * dt, C.PLAYER_RADIUS + 8, map.worldSize - C.PLAYER_RADIUS - 8);

    for (const w of map.walls) resolveCircleRect(p, C.PLAYER_RADIUS, w);
    for (const dr of doors) {
      if (!dr.open) resolveCircleRect(p, C.PLAYER_RADIUS, dr);
    }
    p.inBush = false;
    for (const o of obstacles) {
      if (o.walkThrough) {
        if (dist(p.x, p.y, o.x, o.y) < o.radius) p.inBush = true;
        continue;
      }
      if (o.size) resolveCircleRect(p, C.PLAYER_RADIUS, getObstacleRect(o));
      else if (o.radius) resolveCircleCircle(p, C.PLAYER_RADIUS, o.x, o.y, o.radius);
    }
    if (otherPlayers) {
      for (const other of otherPlayers) {
        if (!other.alive || other.id === p.id) continue;
        resolveCircleCircle(p, C.PLAYER_RADIUS, other.x, other.y, C.PLAYER_RADIUS);
      }
    }
  }

  class GameEngine {
    constructor(options) {
      const opts = options || {};
      const seed = opts.seed || Math.floor(Math.random() * 1e9);
      this.rng = MapGen.createRng(seed + 7);
      this.map = MapGen.generateMap(seed);
      this.players = new Map();
      this.bullets = [];
      this.grenades = [];
      this.smokes = [];
      this.airdrops = [];
      this.killFeed = [];
      this.events = [];
      this.time = 0;
      this.nextEntityId = this.map.nextId + 100;
      this.matchOver = false;
      this.winnerId = null;
      this.totalPlayers = 0;
      this.autoLootIds = new Set();
      this.royale = opts.royale !== false;

      // Red zone state
      const half = this.map.worldSize * 0.5;
      this.zone = {
        enabled: this.royale,
        phase: 0,
        state: this.royale ? 'waiting' : 'disabled', // 'waiting' | 'shrinking' | 'final' | 'disabled'
        timer: this.royale ? C.RED_ZONE_PHASES[0].wait : 0,
        x: half,
        y: half,
        radius: this.royale ? half * 1.38 : this.map.worldSize * 2,
        startX: half,
        startY: half,
        startRadius: this.royale ? half * 1.38 : this.map.worldSize * 2,
        nextX: half + (this.rng() - 0.5) * 520,
        nextY: half + (this.rng() - 0.5) * 520,
        nextRadius: C.RED_ZONE_PHASES[0].radius,
        dps: this.royale ? C.RED_ZONE_PHASES[0].dps : 0,
      };

      this.airdropSchedule = [42, 96];
      this.airdropTriggered = 0;
    }

    findSafeSpawn() {
      const pad = this.map.oceanBorder + this.map.beachWidth + 110;
      const S = this.map.worldSize;
      for (let i = 0; i < 180; i++) {
        const x = pad + this.rng() * (S - pad * 2);
        const y = pad + this.rng() * (S - pad * 2);
        if (this.map.isWater(x, y)) continue;
        let blocked = false;
        for (const w of this.map.walls) {
          if (x > w.x - 32 && x < w.x + w.w + 32 && y > w.y - 32 && y < w.y + w.h + 32) {
            blocked = true; break;
          }
        }
        if (blocked) continue;
        for (const o of this.map.obstacles) {
          if (o.walkThrough) continue;
          const r = o.radius || o.size * 0.72;
          if (dist(x, y, o.x, o.y) < r + C.PLAYER_RADIUS + 16) {
            blocked = true; break;
          }
        }
        if (blocked) continue;
        let nearPlayer = false;
        for (const p of this.players.values()) {
          if (p.alive && dist(x, y, p.x, p.y) < 260) {
            nearPlayer = true; break;
          }
        }
        if (!nearPlayer || i > 120) return { x, y };
      }
      return { x: S * 0.5, y: S * 0.5 };
    }

    addPlayer(id, name, isBot) {
      const pos = this.findSafeSpawn();
      const player = {
        id,
        name: name || (isBot ? 'Bot' : 'Surviv'),
        isBot: !!isBot,
        alive: true,
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        angle: this.rng() * Math.PI * 2,
        hp: 100,
        adrenaline: 0,
        helmet: 0,
        vest: 0,
        backpack: 0,
        scope: 1,
        scopesOwned: { 1: true, 2: false, 4: false, 8: false },
        weapons: [null, null],
        melee: 'fists',
        activeSlot: 2, // start with fists!
        lastSlot: 2,
        activeThrowable: 'frag',
        ammo: { '9mm': 0, '12ga': 0, '556': 0, '762': 0 },
        inventory: { bandage: 0, medkit: 0, soda: 0, pills: 0, frag: 0, smoke: 0 },
        fireCooldown: 0,
        reloadTimer: 0,
        reloadDuration: 0,
        burstRemaining: 0,
        burstTimer: 0,
        healTimer: 0,
        healDuration: 0,
        healKind: null,
        punchTimer: 0,
        punchDuration: 0.24,
        punchHand: 1,
        kills: 0,
        damageDealt: 0,
        survivalTime: 0,
        placement: 0,
        autoLoot: false,
        inWater: false,
        inBush: false,
        input: {
          up: false, down: false, left: false, right: false,
          angle: 0, shoot: false, shootJustPressed: false,
          reload: false, interact: false, throwDist: 280,
        },
        ai: isBot ? {
          state: 'loot',
          thinkTimer: 0,
          strafeDir: this.rng() < 0.5 ? 1 : -1,
          strafeTimer: 1 + this.rng() * 1.5,
          targetId: null,
          targetX: pos.x,
          targetY: pos.y,
          stuckTimer: 0,
          lastX: pos.x,
          lastY: pos.y,
        } : null,
      };
      this.players.set(id, player);
      this.totalPlayers = this.players.size;
      return player;
    }

    getAliveCount() {
      let c = 0;
      for (const p of this.players.values()) if (p.alive) c++;
      return c;
    }

    hasLineOfSight(x1, y1, x2, y2) {
      for (const w of this.map.walls) {
        if (segmentIntersectsRect(x1, y1, x2, y2, w) !== null) return false;
      }
      for (const d of this.map.doors) {
        if (!d.open && segmentIntersectsRect(x1, y1, x2, y2, d) !== null) return false;
      }
      for (const o of this.map.obstacles) {
        if (o.walkThrough) continue;
        if (o.size) {
          if (segmentIntersectsRect(x1, y1, x2, y2, getObstacleRect(o)) !== null) return false;
        } else if (o.radius) {
          if (segmentIntersectsCircle(x1, y1, x2, y2, o.x, o.y, o.radius) !== null) return false;
        }
      }
      return true;
    }

    switchSlot(p, slot) {
      if (!p.alive) return;
      if (slot === p.activeSlot) return;
      if (slot === 0 && !p.weapons[0]) return;
      if (slot === 1 && !p.weapons[1]) return;
      if (slot === 3 && p.inventory.frag <= 0 && p.inventory.smoke <= 0) return;

      // Cancel reload / heal on slot switch
      p.reloadTimer = 0;
      p.reloadDuration = 0;
      p.burstRemaining = 0;
      if (slot === 3) {
        if (p.inventory[p.activeThrowable] <= 0) {
          p.activeThrowable = p.inventory.frag > 0 ? 'frag' : 'smoke';
        }
      }
      if (p.activeSlot === 0 || p.activeSlot === 1 || p.activeSlot === 2) {
        p.lastSlot = p.activeSlot;
      }
      p.activeSlot = slot;
    }

    quickSwitch(p) {
      if (!p.alive) return;
      if (p.lastSlot !== p.activeSlot) {
        const target = p.lastSlot;
        if ((target === 0 && p.weapons[0]) || (target === 1 && p.weapons[1]) || target === 2) {
          this.switchSlot(p, target);
          return;
        }
      }
      const alt = p.activeSlot === 0 ? 1 : 0;
      if (p.weapons[alt]) this.switchSlot(p, alt);
      else if (p.activeSlot !== 2) this.switchSlot(p, 2);
    }

    setScope(p, level) {
      if (p.scopesOwned[level]) p.scope = level;
    }

    startHeal(p, kind) {
      if (!p.alive) return false;
      const spec = C.CONSUMABLES[kind];
      if (!spec) return false;
      if ((p.inventory[kind] || 0) <= 0) return false;
      if (spec.heal > 0 && p.hp >= 99.9) return false;
      if (spec.boost > 0 && p.adrenaline >= 99.9) return false;
      if (p.healKind === kind && p.healTimer > 0) return false;

      p.reloadTimer = 0;
      p.reloadDuration = 0;
      p.healKind = kind;
      p.healDuration = spec.castTime;
      p.healTimer = spec.castTime;
      return true;
    }

    cancelHeal(p) {
      p.healTimer = 0;
      p.healDuration = 0;
      p.healKind = null;
    }

    startReload(p) {
      if (!p.alive) return false;
      if (p.activeSlot !== 0 && p.activeSlot !== 1) return false;
      const slot = p.weapons[p.activeSlot];
      if (!slot) return false;
      const w = C.WEAPONS[slot.id];
      if (slot.mag >= w.magSize) return false;
      if ((p.ammo[w.ammo] || 0) <= 0) return false;
      if (p.reloadTimer > 0) return false;

      this.cancelHeal(p);
      p.reloadDuration = w.reloadTime;
      p.reloadTimer = w.reloadTime;
      this.events.push({ type: 'reload', playerId: p.id, x: p.x, y: p.y });
      return true;
    }

    spawnLoot(item, x, y) {
      const id = this.nextEntityId++;
      this.map.loot.push(Object.assign({ id, x, y }, item));
    }

    pickupItem(p, itemIdx) {
      const item = this.map.loot[itemIdx];
      if (!item) return false;
      const cap = C.BACKPACK_CAP[p.backpack];

      if (item.kind === 'weapon') {
        const w = C.WEAPONS[item.id];
        if (!w) return false;
        // Prefer empty slot
        let targetSlot = !p.weapons[0] ? 0 : (!p.weapons[1] ? 1 : -1);
        if (targetSlot === -1) {
          targetSlot = (p.activeSlot === 0 || p.activeSlot === 1) ? p.activeSlot : 0;
          const old = p.weapons[targetSlot];
          // Drop old weapon
          this.spawnLoot({ kind: 'weapon', id: old.id, mag: old.mag }, p.x + (this.rng() - 0.5) * 18, p.y + (this.rng() - 0.5) * 18);
        }
        const initialMag = typeof item.mag === 'number' ? item.mag : w.magSize;
        p.weapons[targetSlot] = { id: item.id, mag: initialMag };
        if (typeof item.mag !== 'number') {
          // Fresh weapon pickup grants a little reserve ammo too
          const bonus = Math.ceil(w.magSize * 0.5);
          p.ammo[w.ammo] = Math.min(cap[w.ammo], (p.ammo[w.ammo] || 0) + bonus);
        }
        p.reloadTimer = 0;
        p.activeSlot = targetSlot;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'weapon', label: w.name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'ammo') {
        const cur = p.ammo[item.id] || 0;
        const max = cap[item.id];
        if (cur >= max) return false;
        const take = Math.min(item.amount, max - cur);
        p.ammo[item.id] = cur + take;
        if (take >= item.amount) this.map.loot.splice(itemIdx, 1);
        else item.amount -= take;
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'ammo', label: `+${take} ${C.AMMO_TYPES[item.id].name}`, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'consumable') {
        const cur = p.inventory[item.id] || 0;
        const max = cap[item.id];
        if (cur >= max) return false;
        const take = Math.min(item.amount || 1, max - cur);
        p.inventory[item.id] = cur + take;
        if (take >= (item.amount || 1)) this.map.loot.splice(itemIdx, 1);
        else item.amount -= take;
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'consumable', label: C.CONSUMABLES[item.id].name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'throwable') {
        const cur = p.inventory[item.id] || 0;
        const max = cap[item.id];
        if (cur >= max) return false;
        const take = Math.min(item.amount || 1, max - cur);
        p.inventory[item.id] = cur + take;
        p.activeThrowable = item.id;
        if (take >= (item.amount || 1)) this.map.loot.splice(itemIdx, 1);
        else item.amount -= take;
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'throwable', label: C.THROWABLES[item.id].name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'helmet') {
        if (item.level <= p.helmet) return false;
        if (p.helmet > 0) this.spawnLoot({ kind: 'helmet', level: p.helmet }, p.x, p.y);
        p.helmet = item.level;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'gear', label: C.ARMOR_STATS.helmet[item.level].name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'vest') {
        if (item.level <= p.vest) return false;
        if (p.vest > 0) this.spawnLoot({ kind: 'vest', level: p.vest }, p.x, p.y);
        p.vest = item.level;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'gear', label: C.ARMOR_STATS.vest[item.level].name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'backpack') {
        if (item.level <= p.backpack) return false;
        p.backpack = item.level;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'gear', label: C.BACKPACK_CAP[item.level].name, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'scope') {
        if (p.scopesOwned[item.level]) return false;
        p.scopesOwned[item.level] = true;
        if (item.level > p.scope) p.scope = item.level;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'scope', label: `${item.level}x Scope`, x: p.x, y: p.y });
        return true;
      }

      if (item.kind === 'melee') {
        if (p.melee === item.id) return false;
        if (p.melee !== 'fists') this.spawnLoot({ kind: 'melee', id: p.melee }, p.x, p.y);
        p.melee = item.id;
        this.map.loot.splice(itemIdx, 1);
        this.events.push({ type: 'pickup', playerId: p.id, kind: 'melee', label: C.MELEE[item.id].name, x: p.x, y: p.y });
        return true;
      }

      return false;
    }

    findBestInteract(p) {
      let bestLootIdx = -1;
      let bestLootDist = 56;
      for (let i = 0; i < this.map.loot.length; i++) {
        const l = this.map.loot[i];
        const d = dist(p.x, p.y, l.x, l.y);
        if (d < bestLootDist && this.canUseLoot(p, l)) {
          bestLootDist = d;
          bestLootIdx = i;
        }
      }

      let bestDoorIdx = -1;
      let bestDoorDist = 66;
      for (let i = 0; i < this.map.doors.length; i++) {
        const dr = this.map.doors[i];
        const cx = dr.x + dr.w * 0.5;
        const cy = dr.y + dr.h * 0.5;
        const d = dist(p.x, p.y, cx, cy);
        if (d < bestDoorDist) {
          bestDoorDist = d;
          bestDoorIdx = i;
        }
      }

      if (bestLootIdx !== -1 && (bestDoorIdx === -1 || bestLootDist <= bestDoorDist + 6)) {
        return { type: 'loot', idx: bestLootIdx, item: this.map.loot[bestLootIdx] };
      }
      if (bestDoorIdx !== -1) {
        return { type: 'door', idx: bestDoorIdx, door: this.map.doors[bestDoorIdx] };
      }
      return null;
    }

    canUseLoot(p, item) {
      const cap = C.BACKPACK_CAP[p.backpack];
      if (item.kind === 'weapon') return true;
      if (item.kind === 'ammo') return (p.ammo[item.id] || 0) < cap[item.id];
      if (item.kind === 'consumable') return (p.inventory[item.id] || 0) < cap[item.id];
      if (item.kind === 'throwable') return (p.inventory[item.id] || 0) < cap[item.id];
      if (item.kind === 'helmet') return item.level > p.helmet;
      if (item.kind === 'vest') return item.level > p.vest;
      if (item.kind === 'backpack') return item.level > p.backpack;
      if (item.kind === 'scope') return !p.scopesOwned[item.level];
      if (item.kind === 'melee') return item.id !== p.melee;
      return false;
    }

    toggleDoor(door) {
      door.open = !door.open;
      if (door.open) {
        if (door.orientation === 'h') {
          door.x = door.closedX - door.closedH;
          door.y = door.closedY - door.closedW + door.closedH;
          door.w = door.closedH;
          door.h = door.closedW;
        } else {
          door.x = door.closedX - door.closedH + door.closedW;
          door.y = door.closedY;
          door.w = door.closedH;
          door.h = door.closedW;
        }
      } else {
        door.x = door.closedX;
        door.y = door.closedY;
        door.w = door.closedW;
        door.h = door.closedH;
      }
      this.events.push({ type: 'door', x: door.x + door.w * 0.5, y: door.y + door.h * 0.5, open: door.open });
    }

    interact(p) {
      if (!p.alive) return false;
      const target = this.findBestInteract(p);
      if (!target) return false;
      if (target.type === 'loot') return this.pickupItem(p, target.idx);
      if (target.type === 'door') {
        this.toggleDoor(target.door);
        return true;
      }
      return false;
    }

    damageObstacle(idx, dmg, attackerId) {
      const o = this.map.obstacles[idx];
      if (!o || o.walkThrough) return;
      o.hp -= dmg;
      if (o.hp > 0) return;

      this.map.obstacles.splice(idx, 1);
      if (o.kind === 'barrel') {
        this.triggerExplosion(o.x, o.y, 185, 128, attackerId, 'Barrel');
        return;
      }
      if (o.kind === 'crate' || o.kind === 'ammoCrate' || o.kind === 'goldenCrate') {
        const items = MapGen.rollLootItem(this.rng, o.kind);
        for (const it of items) {
          this.spawnLoot(it, o.x + (this.rng() - 0.5) * 38, o.y + (this.rng() - 0.5) * 38);
        }
        this.events.push({ type: 'crateBreak', kind: o.kind, x: o.x, y: o.y });
      } else if (o.kind === 'tree') {
        this.events.push({ type: 'treeBreak', x: o.x, y: o.y });
      } else if (o.kind === 'rock') {
        this.events.push({ type: 'rockBreak', x: o.x, y: o.y });
      }
    }

    triggerExplosion(x, y, radius, maxDamage, ownerId, sourceName) {
      this.events.push({ type: 'explosion', x, y, radius });

      // Damage nearby obstacles
      for (let i = this.map.obstacles.length - 1; i >= 0; i--) {
        const o = this.map.obstacles[i];
        if (o.walkThrough) continue;
        const d = dist(x, y, o.x, o.y);
        if (d < radius) {
          const mult = 1 - d / radius;
          this.damageObstacle(i, maxDamage * mult * 1.4, ownerId);
        }
      }

      // Damage nearby doors
      for (let i = this.map.doors.length - 1; i >= 0; i--) {
        const dr = this.map.doors[i];
        const d = dist(x, y, dr.x + dr.w * 0.5, dr.y + dr.h * 0.5);
        if (d < radius) {
          dr.hp -= maxDamage * (1 - d / radius);
          if (dr.hp <= 0) this.map.doors.splice(i, 1);
        }
      }

      // Damage players (blocked by solid walls!)
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const d = dist(x, y, p.x, p.y);
        if (d >= radius) continue;
        // Wall check
        let blocked = false;
        for (const w of this.map.walls) {
          if (segmentIntersectsRect(x, y, p.x, p.y, w) !== null) {
            blocked = true; break;
          }
        }
        if (blocked) continue;
        const dmg = maxDamage * Math.max(0.15, 1 - d / radius);
        this.applyPlayerDamage(p, dmg, ownerId, sourceName || 'Explosion', true);
      }
    }

    applyPlayerDamage(target, rawDmg, attackerId, weaponName, ignoreArmor) {
      if (!target.alive) return;
      let dmg = rawDmg;
      if (!ignoreArmor) {
        const hRed = C.ARMOR_STATS.helmet[target.helmet].reduction;
        const vRed = C.ARMOR_STATS.vest[target.vest].reduction;
        // Combined surviv-style mitigation
        const totalRed = 1 - (1 - hRed * 0.5) * (1 - vRed);
        dmg = rawDmg * (1 - totalRed);
      }
      target.hp -= dmg;
      if (attackerId && attackerId !== target.id) {
        const atk = this.players.get(attackerId);
        if (atk) atk.damageDealt += dmg;
      }

      if (target.hp <= 0) {
        target.hp = 0;
        target.alive = false;
        const aliveLeft = this.getAliveCount();
        target.placement = aliveLeft + 1;
        target.survivalTime = this.time;

        let killerName = weaponName || 'Red Zone';
        if (attackerId && attackerId !== target.id) {
          const atk = this.players.get(attackerId);
          if (atk) {
            atk.kills++;
            killerName = atk.name;
          }
        } else if (attackerId === target.id) {
          killerName = target.name;
        }

        this.killFeed.unshift({
          killer: killerName,
          victim: target.name,
          weapon: weaponName,
          self: attackerId === target.id,
          time: this.time,
        });
        if (this.killFeed.length > 6) this.killFeed.pop();

        this.events.push({
          type: 'kill',
          x: target.x,
          y: target.y,
          killerId: attackerId,
          victimId: target.id,
          victimName: target.name,
          killerName,
          weapon: weaponName,
        });

        // Drop death loot
        for (const sl of target.weapons) {
          if (sl) this.spawnLoot({ kind: 'weapon', id: sl.id, mag: sl.mag }, target.x + (this.rng() - 0.5) * 34, target.y + (this.rng() - 0.5) * 34);
        }
        for (const aKey of Object.keys(target.ammo)) {
          if (target.ammo[aKey] > 0) {
            this.spawnLoot({ kind: 'ammo', id: aKey, amount: target.ammo[aKey] }, target.x + (this.rng() - 0.5) * 34, target.y + (this.rng() - 0.5) * 34);
          }
        }
        if (target.helmet > 0) this.spawnLoot({ kind: 'helmet', level: target.helmet }, target.x + (this.rng() - 0.5) * 28, target.y + (this.rng() - 0.5) * 28);
        if (target.vest > 0) this.spawnLoot({ kind: 'vest', level: target.vest }, target.x + (this.rng() - 0.5) * 28, target.y + (this.rng() - 0.5) * 28);
        if (target.backpack > 0) this.spawnLoot({ kind: 'backpack', level: target.backpack }, target.x + (this.rng() - 0.5) * 28, target.y + (this.rng() - 0.5) * 28);
        if (target.scope > 1) this.spawnLoot({ kind: 'scope', level: target.scope }, target.x + (this.rng() - 0.5) * 28, target.y + (this.rng() - 0.5) * 28);
        if (target.melee !== 'fists') this.spawnLoot({ kind: 'melee', id: target.melee }, target.x + (this.rng() - 0.5) * 28, target.y + (this.rng() - 0.5) * 28);
        for (const cKey of Object.keys(C.CONSUMABLES)) {
          if ((target.inventory[cKey] || 0) > 0) {
            this.spawnLoot({ kind: 'consumable', id: cKey, amount: target.inventory[cKey] }, target.x + (this.rng() - 0.5) * 34, target.y + (this.rng() - 0.5) * 34);
          }
        }
        for (const tKey of Object.keys(C.THROWABLES)) {
          if ((target.inventory[tKey] || 0) > 0) {
            this.spawnLoot({ kind: 'throwable', id: tKey, amount: target.inventory[tKey] }, target.x + (this.rng() - 0.5) * 34, target.y + (this.rng() - 0.5) * 34);
          }
        }

        // Check match end
        if (aliveLeft <= 1 && !this.matchOver && (this.players.size > 1 || aliveLeft === 0)) {
          this.matchOver = true;
          for (const survivor of this.players.values()) {
            if (survivor.alive) {
              survivor.placement = 1;
              survivor.survivalTime = this.time;
              this.winnerId = survivor.id;
              break;
            }
          }
        }
      }
    }

    fireGun(p, slot) {
      const w = C.WEAPONS[slot.id];
      if (!w || slot.mag <= 0) return;
      slot.mag--;
      p.reloadTimer = 0;
      p.reloadDuration = 0;
      this.cancelHeal(p);

      const moving = Math.hypot(p.vx, p.vy) > 25;
      const totalSpread = w.spread + (moving ? w.moveSpread : 0);
      const muzzleDist = C.PLAYER_RADIUS + w.length * 0.85;
      const mx = p.x + Math.cos(p.angle) * muzzleDist;
      const my = p.y + Math.sin(p.angle) * muzzleDist;

      for (let i = 0; i < w.pellets; i++) {
        const ang = p.angle + (this.rng() - 0.5) * totalSpread * 2;
        this.bullets.push({
          id: this.nextEntityId++,
          ownerId: p.id,
          weaponName: w.name,
          x: mx,
          y: my,
          vx: Math.cos(ang) * w.bulletSpeed,
          vy: Math.sin(ang) * w.bulletSpeed,
          damage: w.damage,
          traveled: 0,
          maxRange: w.range,
          color: w.tracerColor,
          width: w.tracerWidth || 2.3,
        });
      }

      this.events.push({
        type: 'shot',
        playerId: p.id,
        weaponId: w.id,
        sound: w.sound,
        x: mx,
        y: my,
        angle: p.angle,
      });

      if (slot.mag === 0 && (p.ammo[w.ammo] || 0) > 0) {
        // Auto-reload on empty if ammo available (slight delay handled cleanly)
        this.startReload(p);
      }
    }

    doMelee(p) {
      const m = C.MELEE[p.melee] || C.MELEE.fists;
      p.fireCooldown = m.cooldown;
      p.punchDuration = m.cooldown * 0.85;
      p.punchTimer = p.punchDuration;
      p.punchHand = -p.punchHand;
      this.cancelHeal(p);

      const hx = p.x + Math.cos(p.angle) * m.reach;
      const hy = p.y + Math.sin(p.angle) * m.reach;

      this.events.push({ type: 'melee', playerId: p.id, meleeId: m.id, x: hx, y: hy, angle: p.angle });

      // Hit players
      for (const other of this.players.values()) {
        if (!other.alive || other.id === p.id) continue;
        if (dist(hx, hy, other.x, other.y) <= m.radius + C.PLAYER_RADIUS) {
          this.applyPlayerDamage(other, m.damage, p.id, m.name, false);
          this.events.push({ type: 'hit', kind: 'player', x: other.x, y: other.y });
        }
      }

      // Hit obstacles
      for (let i = this.map.obstacles.length - 1; i >= 0; i--) {
        const o = this.map.obstacles[i];
        if (o.walkThrough) continue;
        const r = o.radius || o.size * 0.6;
        if (dist(hx, hy, o.x, o.y) <= m.radius + r) {
          this.damageObstacle(i, m.damage * (m.obstacleMult || 1), p.id);
          this.events.push({ type: 'hit', kind: o.kind, x: o.x, y: o.y });
        }
      }

      // Hit doors
      for (let i = this.map.doors.length - 1; i >= 0; i--) {
        const dr = this.map.doors[i];
        if (dist(hx, hy, dr.x + dr.w * 0.5, dr.y + dr.h * 0.5) <= m.radius + 32) {
          dr.hp -= m.damage;
          this.events.push({ type: 'hit', kind: 'crate', x: hx, y: hy });
          if (dr.hp <= 0) this.map.doors.splice(i, 1);
        }
      }
    }

    throwGrenade(p) {
      const kind = p.activeThrowable;
      if ((p.inventory[kind] || 0) <= 0) return;
      p.inventory[kind]--;
      p.fireCooldown = 0.45;
      this.cancelHeal(p);

      const spec = C.THROWABLES[kind];
      const throwD = clamp(p.input.throwDist || 280, 90, 440);
      const speed = throwD * 1.65;
      this.grenades.push({
        id: this.nextEntityId++,
        kind,
        ownerId: p.id,
        x: p.x + Math.cos(p.angle) * 26,
        y: p.y + Math.sin(p.angle) * 26,
        vx: Math.cos(p.angle) * speed,
        vy: Math.sin(p.angle) * speed,
        fuse: spec.fuse,
        rot: 0,
      });
      this.events.push({ type: 'grenadeThrow', x: p.x, y: p.y });

      if (p.inventory[kind] <= 0) {
        const other = kind === 'frag' ? 'smoke' : 'frag';
        if (p.inventory[other] > 0) p.activeThrowable = other;
        else this.switchSlot(p, p.weapons[0] ? 0 : (p.weapons[1] ? 1 : 2));
      }
    }

    updateBotAI(p, dt) {
      const ai = p.ai;
      if (!ai) return;
      ai.thinkTimer -= dt;
      ai.strafeTimer -= dt;
      if (ai.strafeTimer <= 0) {
        ai.strafeDir = -ai.strafeDir;
        ai.strafeTimer = 0.7 + this.rng() * 1.4;
      }

      // Check stuck
      if (dist(p.x, p.y, ai.lastX, ai.lastY) < 12 * dt) ai.stuckTimer += dt;
      else ai.stuckTimer = 0;
      ai.lastX = p.x;
      ai.lastY = p.y;

      // Reset transient inputs
      p.input.shoot = false;
      p.input.shootJustPressed = false;
      p.input.reload = false;
      p.input.interact = false;

      // 1. Check nearby closed door blocking path -> open it!
      for (const dr of this.map.doors) {
        if (!dr.open && dist(p.x, p.y, dr.x + dr.w * 0.5, dr.y + dr.h * 0.5) < 58) {
          this.toggleDoor(dr);
          break;
        }
      }

      // 2. Auto-interact nearby useful loot
      const inter = this.findBestInteract(p);
      if (inter && inter.type === 'loot') {
        const it = inter.item;
        // Only swap weapon if empty slot or upgrading from M9/none
        let shouldGrab = true;
        if (it.kind === 'weapon' && p.weapons[0] && p.weapons[1]) {
          const wNew = C.WEAPONS[it.id].tier;
          const wCur = Math.min(C.WEAPONS[p.weapons[0].id].tier, C.WEAPONS[p.weapons[1].id].tier);
          shouldGrab = wNew > wCur;
        }
        if (shouldGrab) this.pickupItem(p, inter.idx);
      }

      // 3. Find nearest visible enemy
      const sightRange = C.SCOPES[ [1,2,4,8].indexOf(p.scope) ].range * 0.85;
      let nearestEnemy = null;
      let enemyDist = sightRange;
      for (const other of this.players.values()) {
        if (!other.alive || other.id === p.id) continue;
        const d = dist(p.x, p.y, other.x, other.y);
        if (d < enemyDist && this.hasLineOfSight(p.x, p.y, other.x, other.y)) {
          enemyDist = d;
          nearestEnemy = other;
        }
      }

      const distToZoneCenter = dist(p.x, p.y, this.zone.x, this.zone.y);
      const outsideSafe = this.royale && distToZoneCenter > this.zone.radius - 70;

      // 4. Heal if hurt and not actively under close fire
      if (!nearestEnemy || enemyDist > 380) {
        if (p.hp < 55 && p.inventory.medkit > 0 && !p.healKind) this.startHeal(p, 'medkit');
        else if (p.hp < 75 && p.inventory.bandage > 0 && !p.healKind) this.startHeal(p, 'bandage');
        else if (p.adrenaline < 50 && p.inventory.soda > 0 && !p.healKind && p.hp < 95) this.startHeal(p, 'soda');
      }

      // 5. Combat decision
      if (nearestEnemy) {
        // Pick best weapon for distance
        let bestSlot = 2;
        let bestScore = -1;
        for (let s = 0; s < 2; s++) {
          const sl = p.weapons[s];
          if (!sl) continue;
          const w = C.WEAPONS[sl.id];
          if (sl.mag <= 0 && (p.ammo[w.ammo] || 0) <= 0) continue;
          let sc = w.tier * 10;
          if (w.ammo === '12ga' && enemyDist < 260) sc += 25;
          if (w.ammo === '12ga' && enemyDist > 360) sc -= 18;
          if ((w.id === 'mosin' || w.id === 'awm') && enemyDist > 320) sc += 20;
          if (sc > bestScore) { bestScore = sc; bestSlot = s; }
        }
        this.switchSlot(p, bestSlot);

        // Aim with slight inaccuracy
        const lead = enemyDist / 1600;
        const tx = nearestEnemy.x + nearestEnemy.vx * lead * 0.55;
        const ty = nearestEnemy.y + nearestEnemy.vy * lead * 0.55;
        const aimAng = Math.atan2(ty - p.y, tx - p.x);
        p.input.angle = aimAng + (this.rng() - 0.5) * 0.14;

        if (bestSlot < 2) {
          const sl = p.weapons[bestSlot];
          if (sl.mag === 0) {
            p.input.reload = true;
          } else {
            p.input.shoot = true;
            p.input.shootJustPressed = true;
          }
        } else if (enemyDist < 85) {
          p.input.shoot = true;
          p.input.shootJustPressed = true;
        }

        // Strafe & space
        const desiredDist = bestSlot < 2 && C.WEAPONS[p.weapons[bestSlot].id].ammo === '12ga' ? 145 : 310;
        const moveAng = aimAng + (enemyDist < desiredDist - 40 ? Math.PI : (enemyDist > desiredDist + 60 ? 0 : Math.PI * 0.5 * ai.strafeDir));
        const mx = Math.cos(moveAng) + (outsideSafe ? (this.zone.x - p.x) * 0.004 : 0);
        const my = Math.sin(moveAng) + (outsideSafe ? (this.zone.y - p.y) * 0.004 : 0);
        p.input.left = mx < -0.25;
        p.input.right = mx > 0.25;
        p.input.up = my < -0.25;
        p.input.down = my > 0.25;
        return;
      }

      // 6. Reload empty equipped gun when safe
      if (p.activeSlot < 2 && p.weapons[p.activeSlot]) {
        const sl = p.weapons[p.activeSlot];
        const w = C.WEAPONS[sl.id];
        if (sl.mag < w.magSize && (p.ammo[w.ammo] || 0) > 0 && p.reloadTimer <= 0) {
          p.input.reload = true;
        }
      }

      // 7. Navigation: Escape red zone OR seek loot/crates
      if (outsideSafe) {
        ai.targetX = this.zone.x + (this.rng() - 0.5) * 180;
        ai.targetY = this.zone.y + (this.rng() - 0.5) * 180;
      } else if (ai.thinkTimer <= 0 || ai.stuckTimer > 0.8) {
        ai.thinkTimer = 1.2 + this.rng() * 1.2;
        if (ai.stuckTimer > 0.8) {
          ai.stuckTimer = 0;
          ai.targetX = p.x + (this.rng() - 0.5) * 420;
          ai.targetY = p.y + (this.rng() - 0.5) * 420;
        } else {
          // Look for nearby useful loot or breakable crate
          let found = false;
          let bestD = 480;
          for (const l of this.map.loot) {
            if (!this.canUseLoot(p, l)) continue;
            const d = dist(p.x, p.y, l.x, l.y);
            if (d < bestD && dist(l.x, l.y, this.zone.x, this.zone.y) < this.zone.radius) {
              bestD = d;
              ai.targetX = l.x;
              ai.targetY = l.y;
              found = true;
            }
          }
          if (!found) {
            // Look for crate to punch
            for (const o of this.map.obstacles) {
              if (o.kind !== 'crate' && o.kind !== 'ammoCrate' && o.kind !== 'goldenCrate') continue;
              const d = dist(p.x, p.y, o.x, o.y);
              if (d < 360 && dist(o.x, o.y, this.zone.x, this.zone.y) < this.zone.radius) {
                ai.targetX = o.x;
                ai.targetY = o.y;
                found = true;
                break;
              }
            }
          }
          if (!found) {
            if (!this.royale && this.getAliveCount() <= 6) {
              const foes = [];
              for (const other of this.players.values()) {
                if (other.alive && other.id !== p.id) foes.push(other);
              }
              if (foes.length > 0) {
                const targetFoe = foes[Math.floor(this.rng() * foes.length)];
                ai.targetX = clamp(targetFoe.x + (this.rng() - 0.5) * 420, 220, this.map.worldSize - 220);
                ai.targetY = clamp(targetFoe.y + (this.rng() - 0.5) * 420, 220, this.map.worldSize - 220);
                found = true;
              }
            }
          }
          if (!found) {
            const ang = this.rng() * Math.PI * 2;
            const maxRad = this.royale ? Math.max(120, this.zone.radius * 0.65) : this.map.worldSize * 0.38;
            const rad = this.rng() * maxRad;
            ai.targetX = clamp(this.zone.x + Math.cos(ang) * rad, 220, this.map.worldSize - 220);
            ai.targetY = clamp(this.zone.y + Math.sin(ang) * rad, 220, this.map.worldSize - 220);
          }
        }
      }

      // Check if standing next to a crate -> punch it!
      for (const o of this.map.obstacles) {
        if ((o.kind === 'crate' || o.kind === 'ammoCrate' || o.kind === 'goldenCrate') && dist(p.x, p.y, o.x, o.y) < 76) {
          this.switchSlot(p, 2);
          p.input.angle = Math.atan2(o.y - p.y, o.x - p.x);
          p.input.shoot = true;
          p.input.shootJustPressed = true;
          break;
        }
      }

      const dx = ai.targetX - p.x;
      const dy = ai.targetY - p.y;
      if (Math.hypot(dx, dy) > 28) {
        if (!p.input.shoot) p.input.angle = Math.atan2(dy, dx);
        p.input.left = dx < -18;
        p.input.right = dx > 18;
        p.input.up = dy < -18;
        p.input.down = dy > 18;
      } else {
        p.input.left = p.input.right = p.input.up = p.input.down = false;
      }
    }

    step(dt) {
      dt = Math.min(dt, 0.05);
      this.time += dt;
      this.events.length = 0;

      // 1. Airdrop schedule
      if (this.airdropTriggered < this.airdropSchedule.length && this.time >= this.airdropSchedule[this.airdropTriggered]) {
        this.airdropTriggered++;
        const ang = this.rng() * Math.PI * 2;
        const r = this.rng() * (this.royale ? Math.max(80, this.zone.radius * 0.55) : this.map.worldSize * 0.34);
        const ax = clamp(this.zone.x + Math.cos(ang) * r, 260, this.map.worldSize - 260);
        const ay = clamp(this.zone.y + Math.sin(ang) * r, 260, this.map.worldSize - 260);
        if (!this.map.isWater(ax, ay)) {
          this.airdrops.push({ id: this.nextEntityId++, x: ax, y: ay, timer: 5.5, landed: false });
          this.events.push({ type: 'airdropIncoming', x: ax, y: ay });
        }
      }

      for (let i = this.airdrops.length - 1; i >= 0; i--) {
        const ad = this.airdrops[i];
        if (!ad.landed) {
          ad.timer -= dt;
          if (ad.timer <= 0) {
            ad.landed = true;
            this.map.obstacles.push({
              id: this.nextEntityId++,
              kind: 'goldenCrate',
              x: ad.x,
              y: ad.y,
              size: 58,
              hp: 95,
              maxHp: 95,
              isAirdrop: true,
            });
            for (const item of MapGen.rollLootItem(this.rng, 'airdrop')) {
              this.spawnLoot(item, ad.x + (this.rng() - 0.5) * 44, ad.y + (this.rng() - 0.5) * 44);
            }
            this.events.push({ type: 'airdropLanded', x: ad.x, y: ad.y });
            this.airdrops.splice(i, 1);
          }
        }
      }

      // 2. Red zone update
      const z = this.zone;
      if (this.royale) {
        if (z.state === 'waiting') {
          z.timer -= dt;
          if (z.timer <= 0) {
            const ph = C.RED_ZONE_PHASES[z.phase];
            z.state = 'shrinking';
            z.timer = ph.shrink;
            z.startX = z.x;
            z.startY = z.y;
            z.startRadius = z.radius;
            z.dps = ph.dps;
          }
        } else if (z.state === 'shrinking') {
          const ph = C.RED_ZONE_PHASES[z.phase];
          z.timer -= dt;
          const t = clamp(1 - z.timer / ph.shrink, 0, 1);
          z.x = z.startX + (z.nextX - z.startX) * t;
          z.y = z.startY + (z.nextY - z.startY) * t;
          z.radius = z.startRadius + (z.nextRadius - z.startRadius) * t;
          if (z.timer <= 0) {
            z.phase++;
            if (z.phase >= C.RED_ZONE_PHASES.length) {
              z.state = 'final';
              z.timer = 0;
            } else {
              const nextPh = C.RED_ZONE_PHASES[z.phase];
              z.state = 'waiting';
              z.timer = nextPh.wait;
              z.dps = nextPh.dps;
              const offsetMax = Math.max(0, z.radius - nextPh.radius) * 0.65;
              const ang = this.rng() * Math.PI * 2;
              const mag = this.rng() * offsetMax;
              z.nextX = clamp(z.x + Math.cos(ang) * mag, 300, this.map.worldSize - 300);
              z.nextY = clamp(z.y + Math.sin(ang) * mag, 300, this.map.worldSize - 300);
              z.nextRadius = nextPh.radius;
            }
          }
        }
      }

      // 3. Players
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (p.isBot) this.updateBotAI(p, dt);

        p.angle = p.input.angle;

        // Adrenaline passive heal & decay
        if (p.adrenaline > 0) {
          const regen = p.adrenaline > 50 ? 2.6 : 1.4;
          if (p.hp < 100) p.hp = Math.min(100, p.hp + regen * dt);
          p.adrenaline = Math.max(0, p.adrenaline - 1.5 * dt);
        }

        // Red zone damage
        if (this.royale && dist(p.x, p.y, z.x, z.y) > z.radius) {
          this.applyPlayerDamage(p, z.dps * dt, null, 'Red Zone', true);
          if (!p.alive) continue;
        }

        // Timers
        if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
        if (p.punchTimer > 0) p.punchTimer = Math.max(0, p.punchTimer - dt);

        // Reload completion
        if (p.reloadTimer > 0) {
          p.reloadTimer -= dt;
          if (p.reloadTimer <= 0) {
            p.reloadTimer = 0;
            p.reloadDuration = 0;
            const slot = p.weapons[p.activeSlot];
            if (slot) {
              const w = C.WEAPONS[slot.id];
              const need = w.magSize - slot.mag;
              const avail = p.ammo[w.ammo] || 0;
              const take = Math.min(need, avail);
              slot.mag += take;
              p.ammo[w.ammo] = avail - take;
            }
          }
        }

        // Heal completion
        if (p.healTimer > 0) {
          p.healTimer -= dt;
          if (p.healTimer <= 0) {
            const spec = C.CONSUMABLES[p.healKind];
            if (spec && (p.inventory[p.healKind] || 0) > 0) {
              p.inventory[p.healKind]--;
              if (spec.heal > 0) p.hp = Math.min(spec.maxHp || 100, p.hp + spec.heal);
              if (spec.boost > 0) p.adrenaline = Math.min(100, p.adrenaline + spec.boost);
              this.events.push({ type: 'healDone', playerId: p.id, kind: p.healKind, x: p.x, y: p.y });
            }
            p.healTimer = 0;
            p.healDuration = 0;
            p.healKind = null;
          }
        }

        // Input actions
        if (p.input.reload) {
          p.input.reload = false;
          this.startReload(p);
        }
        if (p.input.interact) {
          p.input.interact = false;
          this.interact(p);
        }

        // Burst fire continuation
        if (p.burstRemaining > 0) {
          p.burstTimer -= dt;
          if (p.burstTimer <= 0) {
            const sl = p.weapons[p.activeSlot];
            if (sl && sl.mag > 0) {
              this.fireGun(p, sl);
              p.burstRemaining--;
              p.burstTimer = C.WEAPONS[sl.id].burstInterval || 0.06;
            } else {
              p.burstRemaining = 0;
            }
          }
        }

        // Firing / punching / throwing
        if (p.fireCooldown <= 0) {
          if (p.activeSlot === 0 || p.activeSlot === 1) {
            const sl = p.weapons[p.activeSlot];
            if (sl) {
              const w = C.WEAPONS[sl.id];
              const wantsFire = w.auto ? p.input.shoot : p.input.shootJustPressed;
              if (wantsFire) {
                if (sl.mag > 0) {
                  p.fireCooldown = w.fireDelay;
                  this.fireGun(p, sl);
                  if (w.burstCount && w.burstCount > 1 && sl.mag > 0) {
                    p.burstRemaining = w.burstCount - 1;
                    p.burstTimer = w.burstInterval || 0.06;
                  }
                } else if ((p.ammo[w.ammo] || 0) > 0) {
                  this.startReload(p);
                } else if (p.input.shootJustPressed) {
                  this.events.push({ type: 'dryFire', playerId: p.id, x: p.x, y: p.y });
                }
              }
            }
          } else if (p.activeSlot === 2) {
            if (p.input.shoot || p.input.shootJustPressed) {
              this.doMelee(p);
            }
          } else if (p.activeSlot === 3) {
            if (p.input.shootJustPressed) {
              this.throwGrenade(p);
            }
          }
        }
        p.input.shootJustPressed = false;

        // Movement & collision resolution
        stepPlayerMotion(p, p.input, this.map, this.map.obstacles, this.map.doors, this.players.values(), dt);

        // Optional auto-loot for human players who enable it (ammo, meds, gear upgrades)
        if (p.autoLoot && !p.isBot) {
          for (let i = this.map.loot.length - 1; i >= 0; i--) {
            const it = this.map.loot[i];
            if (it.kind === 'weapon' || it.kind === 'melee') continue;
            if (dist(p.x, p.y, it.x, it.y) < 36 && this.canUseLoot(p, it)) {
              this.pickupItem(p, i);
            }
          }
        }
      }

      // 4. Bullets
      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const b = this.bullets[i];
        const nx = b.x + b.vx * dt;
        const ny = b.y + b.vy * dt;
        const stepDist = Math.hypot(nx - b.x, ny - b.y);

        let hitT = 2;
        let hitKind = null;
        let hitRef = null;
        let hitIdx = -1;

        for (const w of this.map.walls) {
          const t = segmentIntersectsRect(b.x, b.y, nx, ny, w);
          if (t !== null && t < hitT) { hitT = t; hitKind = 'wall'; hitRef = w; }
        }
        for (let di = 0; di < this.map.doors.length; di++) {
          const dr = this.map.doors[di];
          if (dr.open) continue;
          const t = segmentIntersectsRect(b.x, b.y, nx, ny, dr);
          if (t !== null && t < hitT) { hitT = t; hitKind = 'door'; hitIdx = di; }
        }
        for (let oi = 0; oi < this.map.obstacles.length; oi++) {
          const o = this.map.obstacles[oi];
          if (o.walkThrough) continue;
          const t = o.size
            ? segmentIntersectsRect(b.x, b.y, nx, ny, getObstacleRect(o))
            : segmentIntersectsCircle(b.x, b.y, nx, ny, o.x, o.y, o.radius);
          if (t !== null && t < hitT) { hitT = t; hitKind = 'obstacle'; hitIdx = oi; }
        }
        for (const p of this.players.values()) {
          if (!p.alive || p.id === b.ownerId) continue;
          const t = segmentIntersectsCircle(b.x, b.y, nx, ny, p.x, p.y, C.PLAYER_RADIUS);
          if (t !== null && t < hitT) { hitT = t; hitKind = 'player'; hitRef = p; }
        }

        if (hitKind) {
          const hx = b.x + (nx - b.x) * hitT;
          const hy = b.y + (ny - b.y) * hitT;
          if (hitKind === 'player') {
            this.applyPlayerDamage(hitRef, b.damage, b.ownerId, b.weaponName, false);
            this.events.push({ type: 'hit', kind: 'player', x: hx, y: hy, attackerId: b.ownerId });
          } else if (hitKind === 'obstacle') {
            const okind = this.map.obstacles[hitIdx] ? this.map.obstacles[hitIdx].kind : 'rock';
            this.damageObstacle(hitIdx, b.damage, b.ownerId);
            this.events.push({ type: 'hit', kind: okind, x: hx, y: hy });
          } else if (hitKind === 'door') {
            const dr = this.map.doors[hitIdx];
            if (dr) {
              dr.hp -= b.damage;
              this.events.push({ type: 'hit', kind: 'crate', x: hx, y: hy });
              if (dr.hp <= 0) this.map.doors.splice(hitIdx, 1);
            }
          } else if (hitKind === 'wall') {
            this.events.push({ type: 'hit', kind: hitRef.material || 'wood', x: hx, y: hy });
          }
          this.bullets.splice(i, 1);
          continue;
        }

        b.x = nx;
        b.y = ny;
        b.traveled += stepDist;
        if (b.traveled >= b.maxRange || b.x < 0 || b.y < 0 || b.x > this.map.worldSize || b.y > this.map.worldSize) {
          this.bullets.splice(i, 1);
        }
      }

      // 5. Grenades
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const g = this.grenades[i];
        g.fuse -= dt;
        g.rot += Math.hypot(g.vx, g.vy) * dt * 0.03;
        const drag = Math.exp(-3.1 * dt);
        g.vx *= drag;
        g.vy *= drag;

        const prevX = g.x;
        const prevY = g.y;
        g.x += g.vx * dt;
        g.y += g.vy * dt;

        // Bounce off walls & closed doors
        for (const w of this.map.walls) {
          if (resolveCircleRect(g, 8, w)) {
            if (Math.abs(g.x - prevX) < Math.abs(g.vx * dt) * 0.5) g.vx = -g.vx * 0.55;
            else g.vy = -g.vy * 0.55;
          }
        }
        for (const dr of this.map.doors) {
          if (!dr.open && resolveCircleRect(g, 8, dr)) {
            g.vx = -g.vx * 0.5;
            g.vy = -g.vy * 0.5;
          }
        }

        if (g.fuse <= 0) {
          this.grenades.splice(i, 1);
          if (g.kind === 'frag') {
            this.triggerExplosion(g.x, g.y, C.THROWABLES.frag.radius, C.THROWABLES.frag.maxDamage, g.ownerId, 'Frag Grenade');
          } else {
            this.smokes.push({
              id: this.nextEntityId++,
              x: g.x,
              y: g.y,
              radius: 30,
              maxRadius: C.THROWABLES.smoke.radius,
              life: C.THROWABLES.smoke.duration,
              maxLife: C.THROWABLES.smoke.duration,
            });
            this.events.push({ type: 'smokePop', x: g.x, y: g.y });
          }
        }
      }

      // 6. Smoke clouds
      for (let i = this.smokes.length - 1; i >= 0; i--) {
        const sm = this.smokes[i];
        sm.life -= dt;
        sm.radius = Math.min(sm.maxRadius, sm.radius + 210 * dt);
        if (sm.life <= 0) this.smokes.splice(i, 1);
      }
    }
  }

  exports.GameEngine = GameEngine;
  exports.stepPlayerMotion = stepPlayerMotion;
})(typeof module !== 'undefined' && module.exports ? module.exports : (window.SurvivShared = window.SurvivShared || {}));
