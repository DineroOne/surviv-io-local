(function (exports) {
  'use strict';

  const C = typeof module !== 'undefined' && module.exports
    ? require('./constants')
    : window.SurvivShared;

  function createRng(seed) {
    let s = (seed >>> 0) || 1337;
    return function () {
      s += 0x6D2B79F5;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function pointInRect(px, py, r, pad) {
    const p = pad || 0;
    return px >= r.x - p && px <= r.x + r.w + p && py >= r.y - p && py <= r.y + r.h + p;
  }

  function rectsOverlap(a, b, pad) {
    const p = pad || 0;
    return !(
      a.x + a.w + p < b.x ||
      a.x - p > b.x + b.w ||
      a.y + a.h + p < b.y ||
      a.y - p > b.y + b.h
    );
  }

  function rollLootItem(rng, table) {
    const r = rng();
    if (table === 'airdrop') {
      const guns = ['awm', 'm249', 'scar', 'saiga', 'vector'];
      const gun = guns[Math.floor(rng() * guns.length)];
      return [
        { kind: 'weapon', id: gun },
        { kind: 'ammo', id: C.WEAPONS[gun].ammo, amount: C.WEAPONS[gun].magSize * 2 },
        { kind: 'helmet', level: 3 },
        { kind: 'vest', level: 3 },
        { kind: 'scope', level: rng() < 0.65 ? 8 : 4 },
        { kind: 'consumable', id: 'medkit', amount: 1 },
        { kind: 'consumable', id: 'pills', amount: 1 },
      ];
    }
    if (table === 'goldenCrate') {
      const out = [];
      const guns = ['mosin', 'scar', 'vector', 'saiga', 'm416', 'ak47'];
      const gun = guns[Math.floor(rng() * guns.length)];
      out.push({ kind: 'weapon', id: gun });
      out.push({ kind: 'ammo', id: C.WEAPONS[gun].ammo, amount: C.WEAPONS[gun].magSize });
      if (rng() < 0.6) out.push({ kind: rng() < 0.5 ? 'helmet' : 'vest', level: rng() < 0.45 ? 3 : 2 });
      if (rng() < 0.55) out.push({ kind: 'scope', level: rng() < 0.4 ? 8 : 4 });
      if (rng() < 0.5) out.push({ kind: 'melee', id: rng() < 0.5 ? 'katana' : 'pan' });
      out.push({ kind: 'consumable', id: rng() < 0.4 ? 'medkit' : 'pills', amount: 1 });
      return out;
    }
    if (table === 'ammoCrate') {
      const ammoKeys = Object.keys(C.AMMO_TYPES);
      const a1 = ammoKeys[Math.floor(rng() * ammoKeys.length)];
      const a2 = ammoKeys[Math.floor(rng() * ammoKeys.length)];
      const out = [
        { kind: 'ammo', id: a1, amount: a1 === '12ga' ? 10 : 30 },
        { kind: 'ammo', id: a2, amount: a2 === '12ga' ? 10 : 30 },
      ];
      if (rng() < 0.6) {
        const guns = ['ak47', 'm416', 'mp5', 'm870', 'mp220', 'famas'];
        const gun = guns[Math.floor(rng() * guns.length)];
        out.push({ kind: 'weapon', id: gun });
      }
      if (rng() < 0.45) out.push({ kind: 'throwable', id: rng() < 0.65 ? 'frag' : 'smoke', amount: 2 });
      return out;
    }
    // Standard wooden crate or floor loot
    const out = [];
    if (r < 0.42) {
      const pool = ['m9', 'mp5', 'mac10', 'm870', 'mp220', 'ak47', 'm416', 'famas', 'scar'];
      const weights = [0.16, 0.16, 0.14, 0.14, 0.10, 0.10, 0.10, 0.06, 0.04];
      let acc = 0;
      const roll = rng();
      let gun = pool[0];
      for (let i = 0; i < pool.length; i++) {
        acc += weights[i];
        if (roll <= acc) { gun = pool[i]; break; }
      }
      out.push({ kind: 'weapon', id: gun });
      out.push({ kind: 'ammo', id: C.WEAPONS[gun].ammo, amount: C.WEAPONS[gun].magSize });
    } else if (r < 0.65) {
      const meds = ['bandage', 'soda', 'pills', 'medkit'];
      const mRoll = rng();
      const m = mRoll < 0.45 ? meds[0] : mRoll < 0.78 ? meds[1] : mRoll < 0.93 ? meds[2] : meds[3];
      out.push({ kind: 'consumable', id: m, amount: m === 'bandage' ? 2 : 1 });
    } else if (r < 0.84) {
      const gearRoll = rng();
      if (gearRoll < 0.34) out.push({ kind: 'backpack', level: rng() < 0.65 ? 1 : (rng() < 0.8 ? 2 : 3) });
      else if (gearRoll < 0.68) out.push({ kind: rng() < 0.5 ? 'helmet' : 'vest', level: rng() < 0.65 ? 1 : 2 });
      else out.push({ kind: 'scope', level: rng() < 0.65 ? 2 : 4 });
    } else {
      const ammoKeys = Object.keys(C.AMMO_TYPES);
      const a = ammoKeys[Math.floor(rng() * ammoKeys.length)];
      out.push({ kind: 'ammo', id: a, amount: a === '12ga' ? 8 : 25 });
      if (rng() < 0.4) out.push({ kind: 'throwable', id: rng() < 0.7 ? 'frag' : 'smoke', amount: 1 });
    }
    if (out.length === 0) out.push({ kind: 'consumable', id: 'bandage', amount: 2 });
    return out;
  }

  function generateMap(seed) {
    const rng = createRng(seed || Math.floor(Math.random() * 1e9));
    const S = C.WORLD_SIZE;
    const OCEAN_BORDER = 120;
    const BEACH_WIDTH = 65;

    // 1. River polyline across the map (either top-left to bottom-right or left-to-right wavy)
    const horizontal = rng() < 0.55;
    const riverPoints = [];
    const steps = 8;
    const riverWidth = 105 + rng() * 25;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (horizontal) {
        const x = t * S;
        const y = S * (0.34 + 0.32 * rng() * 0.4 + Math.sin(t * Math.PI * 2.2 + 0.6) * 0.14);
        riverPoints.push({ x, y });
      } else {
        const y = t * S;
        const x = S * (0.34 + 0.32 * rng() * 0.4 + Math.sin(t * Math.PI * 2.2 + 0.4) * 0.14);
        riverPoints.push({ x, y });
      }
    }

    function distToRiver(x, y) {
      let minD = Infinity;
      for (let i = 0; i < riverPoints.length - 1; i++) {
        const d = distToSegment(x, y, riverPoints[i].x, riverPoints[i].y, riverPoints[i + 1].x, riverPoints[i + 1].y);
        if (d < minD) minD = d;
      }
      return minD;
    }

    // 2. Bridges across the river (3 bridges)
    const bridges = [];
    const bridgeFractions = [0.22, 0.5, 0.78];
    for (const frac of bridgeFractions) {
      const idx = Math.min(riverPoints.length - 2, Math.floor(frac * (riverPoints.length - 1)));
      const p1 = riverPoints[idx];
      const p2 = riverPoints[idx + 1];
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) + Math.PI / 2;
      bridges.push({
        x: mx,
        y: my,
        angle,
        length: riverWidth * 2 + 56,
        width: 112,
      });
    }

    function pointOnBridge(px, py) {
      for (const b of bridges) {
        const dx = px - b.x;
        const dy = py - b.y;
        const ca = Math.cos(-b.angle);
        const sa = Math.sin(-b.angle);
        const lx = dx * ca - dy * sa;
        const ly = dx * sa + dy * ca;
        if (Math.abs(lx) <= b.length * 0.5 && Math.abs(ly) <= b.width * 0.5) return true;
      }
      return false;
    }

    function isWater(px, py) {
      if (px < OCEAN_BORDER || px > S - OCEAN_BORDER || py < OCEAN_BORDER || py > S - OCEAN_BORDER) {
        return true;
      }
      if (pointOnBridge(px, py)) return false;
      return distToRiver(px, py) < riverWidth;
    }

    function isSand(px, py) {
      if (isWater(px, py)) return false;
      if (
        px < OCEAN_BORDER + BEACH_WIDTH ||
        px > S - OCEAN_BORDER - BEACH_WIDTH ||
        py < OCEAN_BORDER + BEACH_WIDTH ||
        py > S - OCEAN_BORDER - BEACH_WIDTH
      ) return true;
      return distToRiver(px, py) < riverWidth + 32;
    }

    // 3. Buildings
    const buildings = [];
    const walls = [];
    const doors = [];
    const obstacles = [];
    const loot = [];
    let nextId = 1;

    function addWall(x, y, w, h, material, buildingId) {
      walls.push({ id: nextId++, x, y, w, h, material: material || 'wood', buildingId });
    }

    function addDoor(x, y, w, h, orientation, buildingId) {
      // orientation: 'h' (horizontal wall gap) or 'v' (vertical wall gap)
      doors.push({
        id: nextId++,
        x, y, w, h,
        closedX: x, closedY: y, closedW: w, closedH: h,
        orientation,
        open: false,
        buildingId,
        hp: 110,
        maxHp: 110,
      });
    }

    function addObstacle(kind, x, y, extra) {
      const o = Object.assign({ id: nextId++, kind, x, y }, extra || {});
      obstacles.push(o);
      return o;
    }

    function addLootItem(item, x, y) {
      loot.push(Object.assign({ id: nextId++, x, y }, item));
    }

    const buildingTemplates = [
      { kind: 'warehouse', w: 460, h: 320, count: 2 },
      { kind: 'barn', w: 380, h: 280, count: 3 },
      { kind: 'house', w: 310, h: 250, count: 5 },
      { kind: 'bunker', w: 230, h: 230, count: 2 },
      { kind: 'shack', w: 170, h: 150, count: 4 },
    ];

    const margin = OCEAN_BORDER + BEACH_WIDTH + 90;

    for (const tpl of buildingTemplates) {
      let placed = 0;
      let attempts = 0;
      while (placed < tpl.count && attempts < 250) {
        attempts++;
        const bx = margin + rng() * (S - margin * 2 - tpl.w);
        const by = margin + rng() * (S - margin * 2 - tpl.h);
        const cx = bx + tpl.w * 0.5;
        const cy = by + tpl.h * 0.5;

        // Avoid river & beaches
        if (distToRiver(cx, cy) < riverWidth + Math.max(tpl.w, tpl.h) * 0.62) continue;

        const candidate = { x: bx, y: by, w: tpl.w, h: tpl.h };
        let overlap = false;
        for (const b of buildings) {
          if (rectsOverlap(candidate, b, 110)) { overlap = true; break; }
        }
        if (overlap) continue;

        const bId = nextId++;
        const b = { id: bId, kind: tpl.kind, x: bx, y: by, w: tpl.w, h: tpl.h };
        buildings.push(b);
        placed++;

        const T = 16; // wall thickness
        const DOOR = 66;
        const WIN = 76;

        if (tpl.kind === 'house') {
          b.floorColor = '#a67f58';
          b.roofColor = '#8f3026';
          // Top wall with window
          addWall(bx, by, 100, T, 'wood', bId);
          addWall(bx + 100 + WIN, by, tpl.w - 100 - WIN, T, 'wood', bId);
          // Bottom wall with door
          addWall(bx, by + tpl.h - T, 120, T, 'wood', bId);
          addDoor(bx + 120, by + tpl.h - T + 3, DOOR, T - 6, 'h', bId);
          addWall(bx + 120 + DOOR, by + tpl.h - T, tpl.w - 120 - DOOR, T, 'wood', bId);
          // Left wall with window
          addWall(bx, by, T, 85, 'wood', bId);
          addWall(bx, by + 85 + WIN, T, tpl.h - 85 - WIN, 'wood', bId);
          // Right wall with door
          addWall(bx + tpl.w - T, by, T, 90, 'wood', bId);
          addDoor(bx + tpl.w - T + 3, by + 90, T - 6, DOOR, 'v', bId);
          addWall(bx + tpl.w - T, by + 90 + DOOR, T, tpl.h - 90 - DOOR, 'wood', bId);
          // Interior divider wall with doorway
          addWall(bx + 150, by + T, T, 90, 'wood', bId);
          addWall(bx + 150, by + T + 90 + 62, T, tpl.h - T * 2 - 90 - 62, 'wood', bId);
          // Interior crates & loot
          addObstacle('crate', bx + 52, by + 56, { size: 46, hp: 65, maxHp: 65 });
          addObstacle('crate', bx + tpl.w - 56, by + tpl.h - 56, { size: 46, hp: 65, maxHp: 65 });
          if (rng() < 0.65) addObstacle('ammoCrate', bx + tpl.w - 58, by + 54, { size: 50, hp: 85, maxHp: 85 });
          for (const item of rollLootItem(rng, 'crate')) {
            addLootItem(item, bx + 95 + (rng() - 0.5) * 30, by + tpl.h * 0.68 + (rng() - 0.5) * 20);
          }
          for (const item of rollLootItem(rng, 'crate')) {
            addLootItem(item, bx + 225 + (rng() - 0.5) * 30, by + 95 + (rng() - 0.5) * 20);
          }
        } else if (tpl.kind === 'barn') {
          b.floorColor = '#8c6b47';
          b.roofColor = '#7d2620';
          // Top wall with 2 windows
          addWall(bx, by, 90, T, 'wood', bId);
          addWall(bx + 90 + WIN, by, 60, T, 'wood', bId);
          addWall(bx + 90 + WIN + 60 + WIN, by, tpl.w - (90 + WIN + 60 + WIN), T, 'wood', bId);
          // Bottom wall with wide barn double-opening (no door or 1 side door)
          addWall(bx, by + tpl.h - T, 130, T, 'wood', bId);
          addWall(bx + tpl.w - 130, by + tpl.h - T, 130, T, 'wood', bId);
          // Left & Right walls
          addWall(bx, by, T, 95, 'wood', bId);
          addWall(bx, by + 95 + WIN, T, tpl.h - 95 - WIN, 'wood', bId);
          addWall(bx + tpl.w - T, by, T, 95, 'wood', bId);
          addDoor(bx + tpl.w - T + 3, by + 95, T - 6, DOOR, 'v', bId);
          addWall(bx + tpl.w - T, by + 95 + DOOR, T, tpl.h - 95 - DOOR, 'wood', bId);
          // Crates & Barrels
          addObstacle('crate', bx + 58, by + 58, { size: 48, hp: 65, maxHp: 65 });
          addObstacle('crate', bx + 114, by + 58, { size: 48, hp: 65, maxHp: 65 });
          addObstacle('ammoCrate', bx + tpl.w - 64, by + 60, { size: 52, hp: 85, maxHp: 85 });
          addObstacle('barrel', bx + 58, by + tpl.h - 60, { radius: 23, hp: 45, maxHp: 45 });
          for (const item of rollLootItem(rng, 'ammoCrate')) {
            addLootItem(item, cx + (rng() - 0.5) * 60, cy + (rng() - 0.5) * 40);
          }
        } else if (tpl.kind === 'warehouse') {
          b.floorColor = '#666b70';
          b.roofColor = '#3f474f';
          // Steel walls with wide loading doors on left and right
          addWall(bx, by, tpl.w, T, 'steel', bId);
          addWall(bx, by + tpl.h - T, 175, T, 'steel', bId);
          addWall(bx + tpl.w - 175, by + tpl.h - T, 175, T, 'steel', bId);
          addWall(bx, by, T, 105, 'steel', bId);
          addWall(bx, by + tpl.h - 105, T, 105, 'steel', bId);
          addWall(bx + tpl.w - T, by, T, 105, 'steel', bId);
          addWall(bx + tpl.w - T, by + tpl.h - 105, T, 105, 'steel', bId);
          // Shipping containers inside as solid steel walls
          addWall(bx + 90, by + 70, 120, 56, 'steel', bId);
          addWall(bx + tpl.w - 210, by + tpl.h - 126, 120, 56, 'steel', bId);
          // High-tier crates
          addObstacle('goldenCrate', bx + tpl.w - 72, by + 66, { size: 54, hp: 110, maxHp: 110 });
          addObstacle('ammoCrate', bx + 70, by + tpl.h - 68, { size: 52, hp: 85, maxHp: 85 });
          addObstacle('crate', bx + 130, by + tpl.h - 68, { size: 48, hp: 65, maxHp: 65 });
          addObstacle('barrel', cx, cy, { radius: 23, hp: 45, maxHp: 45 });
          for (const item of rollLootItem(rng, 'ammoCrate')) {
            addLootItem(item, cx + 60 + (rng() - 0.5) * 35, cy - 35 + (rng() - 0.5) * 30);
          }
        } else if (tpl.kind === 'bunker') {
          b.floorColor = '#595e5c';
          b.roofColor = '#343b38';
          const CT = 20;
          addWall(bx, by, tpl.w, CT, 'stone', bId);
          addWall(bx, by, CT, tpl.h, 'stone', bId);
          addWall(bx + tpl.w - CT, by, CT, tpl.h, 'stone', bId);
          addWall(bx, by + tpl.h - CT, 80, CT, 'stone', bId);
          addDoor(bx + 80, by + tpl.h - CT + 4, 70, CT - 8, 'h', bId);
          addWall(bx + 150, by + tpl.h - CT, tpl.w - 150, CT, 'stone', bId);
          addObstacle('goldenCrate', cx, by + 68, { size: 54, hp: 110, maxHp: 110 });
          addObstacle('ammoCrate', bx + 58, by + 68, { size: 50, hp: 85, maxHp: 85 });
          for (const item of rollLootItem(rng, 'goldenCrate')) {
            addLootItem(item, cx + (rng() - 0.5) * 40, cy + 25 + (rng() - 0.5) * 30);
          }
        } else if (tpl.kind === 'shack') {
          b.floorColor = '#99754f';
          b.roofColor = '#6e4e2e';
          addWall(bx, by, tpl.w, T, 'wood', bId);
          addWall(bx, by, T, tpl.h, 'wood', bId);
          addWall(bx + tpl.w - T, by, T, tpl.h, 'wood', bId);
          addWall(bx, by + tpl.h - T, 52, T, 'wood', bId);
          addDoor(bx + 52, by + tpl.h - T + 3, 66, T - 6, 'h', bId);
          addWall(bx + 52 + 66, by + tpl.h - T, tpl.w - 52 - 66, T, 'wood', bId);
          addObstacle('crate', bx + 48, by + 48, { size: 46, hp: 65, maxHp: 65 });
          for (const item of rollLootItem(rng, 'crate')) {
            addLootItem(item, bx + 110 + (rng() - 0.5) * 20, by + 70 + (rng() - 0.5) * 20);
          }
        }
      }
    }

    function insideAnyBuilding(px, py, pad) {
      for (const b of buildings) {
        if (pointInRect(px, py, b, pad || 0)) return true;
      }
      return false;
    }

    function overlapsExistingObstacle(x, y, r) {
      for (const o of obstacles) {
        const or = o.radius || (o.size ? o.size * 0.72 : 24);
        if (Math.hypot(x - o.x, y - o.y) < r + or + 14) return true;
      }
      return false;
    }

    // 4. Natural terrain & outdoor crates/barrels
    const spawnPad = OCEAN_BORDER + BEACH_WIDTH + 30;

    // Trees
    let treeCount = 0;
    for (let i = 0; i < 420 && treeCount < 115; i++) {
      const x = spawnPad + rng() * (S - spawnPad * 2);
      const y = spawnPad + rng() * (S - spawnPad * 2);
      if (isWater(x, y) || isSand(x, y) || insideAnyBuilding(x, y, 52)) continue;
      if (overlapsExistingObstacle(x, y, 36)) continue;
      const canopy = 54 + rng() * 20;
      addObstacle('tree', x, y, {
        radius: 17,
        canopyRadius: canopy,
        hp: 130,
        maxHp: 130,
        variant: Math.floor(rng() * 3),
      });
      treeCount++;
    }

    // Rocks
    let rockCount = 0;
    for (let i = 0; i < 240 && rockCount < 58; i++) {
      const x = spawnPad + rng() * (S - spawnPad * 2);
      const y = spawnPad + rng() * (S - spawnPad * 2);
      if (isWater(x, y) || insideAnyBuilding(x, y, 48)) continue;
      if (overlapsExistingObstacle(x, y, 38)) continue;
      const r = 28 + rng() * 17;
      addObstacle('rock', x, y, {
        radius: r,
        hp: 260,
        maxHp: 260,
        rot: rng() * Math.PI * 2,
      });
      rockCount++;
    }

    // Bushes
    let bushCount = 0;
    for (let i = 0; i < 240 && bushCount < 75; i++) {
      const x = spawnPad + rng() * (S - spawnPad * 2);
      const y = spawnPad + rng() * (S - spawnPad * 2);
      if (isWater(x, y) || isSand(x, y) || insideAnyBuilding(x, y, 34)) continue;
      if (overlapsExistingObstacle(x, y, 32)) continue;
      addObstacle('bush', x, y, {
        radius: 42 + rng() * 14,
        hp: 9999,
        maxHp: 9999,
        walkThrough: true,
      });
      bushCount++;
    }

    // Outdoor Crates, Ammo Crates & Explosive Barrels
    let crateCount = 0;
    for (let i = 0; i < 240 && crateCount < 65; i++) {
      const x = spawnPad + rng() * (S - spawnPad * 2);
      const y = spawnPad + rng() * (S - spawnPad * 2);
      if (isWater(x, y) || insideAnyBuilding(x, y, 36)) continue;
      if (overlapsExistingObstacle(x, y, 34)) continue;
      const roll = rng();
      if (roll < 0.65) {
        addObstacle('crate', x, y, { size: 48, hp: 65, maxHp: 65 });
      } else if (roll < 0.85) {
        addObstacle('ammoCrate', x, y, { size: 52, hp: 85, maxHp: 85 });
      } else {
        addObstacle('barrel', x, y, { radius: 23, hp: 45, maxHp: 45 });
      }
      crateCount++;
    }

    // Scatter a bit of outdoor ground loot
    for (let i = 0; i < 40; i++) {
      const x = spawnPad + rng() * (S - spawnPad * 2);
      const y = spawnPad + rng() * (S - spawnPad * 2);
      if (isWater(x, y) || insideAnyBuilding(x, y, 24) || overlapsExistingObstacle(x, y, 28)) continue;
      const items = rollLootItem(rng, 'crate');
      for (let k = 0; k < items.length; k++) {
        addLootItem(items[k], x + (rng() - 0.5) * 28, y + (rng() - 0.5) * 28);
      }
    }

    // Road segments connecting buildings near center
    const roads = [];
    for (let i = 0; i < buildings.length - 1; i++) {
      if (buildings[i].kind === 'shack') continue;
      const b1 = buildings[i];
      const b2 = buildings[i + 1];
      const d = Math.hypot(b1.x - b2.x, b1.y - b2.y);
      if (d < 1300) {
        roads.push({
          x1: b1.x + b1.w * 0.5,
          y1: b1.y + b1.h * 0.5,
          x2: b2.x + b2.w * 0.5,
          y2: b2.y + b2.h * 0.5,
        });
      }
    }

    return {
      seed,
      worldSize: S,
      oceanBorder: OCEAN_BORDER,
      beachWidth: BEACH_WIDTH,
      riverPoints,
      riverWidth,
      bridges,
      roads,
      buildings,
      walls,
      doors,
      obstacles,
      loot,
      nextId,
      isWater,
      isSand,
      pointOnBridge,
    };
  }

  exports.createRng = createRng;
  exports.generateMap = generateMap;
  exports.rollLootItem = rollLootItem;
  exports.distToSegment = distToSegment;
})(typeof module !== 'undefined' && module.exports ? module.exports : (window.SurvivShared = window.SurvivShared || {}));
