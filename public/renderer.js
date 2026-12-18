(function (global) {
  'use strict';

  const C = window.SurvivShared;

  class ParticleSystem {
    constructor() {
      this.particles = [];
      this.flashes = [];
      this.shockwaves = [];
      this.ripples = [];
    }

    addHit(kind, x, y) {
      const count = kind === 'player' ? 6 : 5;
      const color = kind === 'player' ? '#d93829' : (kind === 'rock' || kind === 'steel' ? '#ffd866' : '#b8834d');
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 70 + Math.random() * 140;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0.22 + Math.random() * 0.16,
          maxLife: 0.38,
          r: 2.2 + Math.random() * 2.5,
          color,
        });
      }
    }

    addCrateBreak(kind, x, y) {
      const color = kind === 'ammoCrate' ? '#586e3d' : (kind === 'goldenCrate' ? '#d4a63f' : '#9c693b');
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 190;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
          r: 3.5 + Math.random() * 4,
          color,
        });
      }
    }

    addExplosion(x, y, radius) {
      this.shockwaves.push({ x, y, r: 16, maxR: radius, life: 0.35, maxLife: 0.35 });
      for (let i = 0; i < 28; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 340;
        const palette = ['#ff5a1f', '#ff9d2e', '#ffe066', '#4a4540'];
        this.particles.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0.35 + Math.random() * 0.4,
          maxLife: 0.75,
          r: 6 + Math.random() * 10,
          color: palette[Math.floor(Math.random() * palette.length)],
        });
      }
    }

    addMuzzleFlash(x, y, angle) {
      this.flashes.push({ x, y, angle, life: 0.055, maxLife: 0.055 });
    }

    addRipple(x, y) {
      this.ripples.push({ x, y, r: 10, maxR: 32, life: 0.45, maxLife: 0.45 });
    }

    update(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.91;
        p.vy *= 0.91;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        this.flashes[i].life -= dt;
        if (this.flashes[i].life <= 0) this.flashes.splice(i, 1);
      }
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const sw = this.shockwaves[i];
        sw.life -= dt;
        sw.r = sw.maxR * (1 - sw.life / sw.maxLife);
        if (sw.life <= 0) this.shockwaves.splice(i, 1);
      }
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.life -= dt;
        rp.r = 10 + (rp.maxR - 10) * (1 - rp.life / rp.maxLife);
        if (rp.life <= 0) this.ripples.splice(i, 1);
      }
    }
  }

  class GameRenderer {
    constructor(canvas, minimapCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.minimapCanvas = minimapCanvas;
      this.mctx = minimapCanvas.getContext('2d');
      this.particles = new ParticleSystem();
      this.cam = { x: C.WORLD_SIZE * 0.5, y: C.WORLD_SIZE * 0.5, zoom: 1.0, shake: 0 };
      this.showFullMap = false;
      this.rippleTimer = 0;
    }

    addShake(amount) {
      this.cam.shake = Math.min(22, this.cam.shake + amount);
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
      }
      this.dpr = dpr;
      this.viewW = w;
      this.viewH = h;
    }

    screenToWorld(sx, sy) {
      const baseScale = Math.max(this.viewW / 1380, this.viewH / 820);
      const scale = this.cam.zoom * baseScale;
      const wx = (sx - this.viewW * 0.5) / scale + this.cam.x;
      const wy = (sy - this.viewH * 0.5) / scale + this.cam.y;
      return { x: wx, y: wy };
    }

    render(state, localPlayer, dt) {
      this.resize();
      this.particles.update(dt);
      this.cam.shake = Math.max(0, this.cam.shake - 45 * dt);

      const ctx = this.ctx;
      const map = state.map;

      // Update camera toward localPlayer (or alive spectated player)
      const target = localPlayer || state.players.find((p) => p.alive) || { x: C.WORLD_SIZE * 0.5, y: C.WORLD_SIZE * 0.5, scope: 1 };
      const lerp = 1 - Math.exp(-14 * dt);
      this.cam.x += (target.x - this.cam.x) * lerp;
      this.cam.y += (target.y - this.cam.y) * lerp;

      const scopeSpec = C.SCOPES.find((s) => s.level === (target.scope || 1)) || C.SCOPES[0];
      this.cam.zoom += (scopeSpec.zoom - this.cam.zoom) * (1 - Math.exp(-6 * dt));

      // Water ripples for moving local player
      if (target.inWater && Math.hypot(target.vx || 0, target.vy || 0) > 25) {
        this.rippleTimer -= dt;
        if (this.rippleTimer <= 0) {
          this.rippleTimer = 0.22;
          this.particles.addRipple(target.x, target.y);
        }
      }

      const baseScale = Math.max(this.viewW / 1380, this.viewH / 820);
      const scale = this.cam.zoom * baseScale;

      const shakeX = (Math.random() - 0.5) * this.cam.shake;
      const shakeY = (Math.random() - 0.5) * this.cam.shake;

      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.fillStyle = '#33759e';
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      ctx.translate(this.viewW * 0.5 + shakeX, this.viewH * 0.5 + shakeY);
      ctx.scale(scale, scale);
      ctx.translate(-this.cam.x, -this.cam.y);

      const halfW = (this.viewW * 0.5) / scale + 160;
      const halfH = (this.viewH * 0.5) / scale + 160;
      const minX = this.cam.x - halfW;
      const maxX = this.cam.x + halfW;
      const minY = this.cam.y - halfH;
      const maxY = this.cam.y + halfH;

      // 1. Island ground (sand + grass)
      const S = map.worldSize;
      const ob = map.oceanBorder;
      const bw = map.beachWidth;

      ctx.fillStyle = '#d4bc7c';
      ctx.fillRect(ob, ob, S - ob * 2, S - ob * 2);

      ctx.fillStyle = '#80af49';
      ctx.fillRect(ob + bw, ob + bw, S - (ob + bw) * 2, S - (ob + bw) * 2);

      // 2. Grass grid lines (signature surviv.io grid!)
      ctx.strokeStyle = 'rgba(30, 56, 15, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const gStartX = Math.max(ob + bw, Math.floor(minX / C.GRID_STEP) * C.GRID_STEP);
      const gEndX = Math.min(S - ob - bw, maxX);
      const gStartY = Math.max(ob + bw, Math.floor(minY / C.GRID_STEP) * C.GRID_STEP);
      const gEndY = Math.min(S - ob - bw, maxY);
      for (let gx = gStartX; gx <= gEndX; gx += C.GRID_STEP) {
        ctx.moveTo(gx, Math.max(ob + bw, minY));
        ctx.lineTo(gx, Math.min(S - ob - bw, maxY));
      }
      for (let gy = gStartY; gy <= gEndY; gy += C.GRID_STEP) {
        ctx.moveTo(Math.max(ob + bw, minX), gy);
        ctx.lineTo(Math.min(S - ob - bw, maxX), gy);
      }
      ctx.stroke();

      // 3. Dirt roads
      if (map.roads && map.roads.length > 0) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#9c8359';
        ctx.lineWidth = 54;
        ctx.beginPath();
        for (const r of map.roads) {
          ctx.moveTo(r.x1, r.y1);
          ctx.lineTo(r.x2, r.y2);
        }
        ctx.stroke();
      }

      // 4. River & sandy banks
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#d4bc7c';
      ctx.lineWidth = (map.riverWidth + 32) * 2;
      ctx.beginPath();
      map.riverPoints.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();

      ctx.strokeStyle = '#33759e';
      ctx.lineWidth = map.riverWidth * 2;
      ctx.beginPath();
      map.riverPoints.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();

      ctx.strokeStyle = '#4794bd';
      ctx.lineWidth = map.riverWidth * 1.45;
      ctx.beginPath();
      map.riverPoints.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();

      // 5. Bridges
      for (const b of map.bridges) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.fillStyle = '#75502d';
        ctx.fillRect(-b.length * 0.5, -b.width * 0.5, b.length, b.width);
        ctx.strokeStyle = '#4a3119';
        ctx.lineWidth = 4;
        ctx.strokeRect(-b.length * 0.5, -b.width * 0.5, b.length, b.width);
        // Planks
        ctx.strokeStyle = 'rgba(40,24,10,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let px = -b.length * 0.5 + 18; px < b.length * 0.5; px += 18) {
          ctx.moveTo(px, -b.width * 0.5);
          ctx.lineTo(px, b.width * 0.5);
        }
        ctx.stroke();
        // Side rails
        ctx.fillStyle = '#57391e';
        ctx.fillRect(-b.length * 0.5, -b.width * 0.5 - 3, b.length, 8);
        ctx.fillRect(-b.length * 0.5, b.width * 0.5 - 5, b.length, 8);
        ctx.restore();
      }

      // 6. Water ripples
      for (const rp of this.particles.ripples) {
        ctx.strokeStyle = `rgba(255,255,255,${(rp.life / rp.maxLife) * 0.45})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 7. Building floors
      for (const b of map.buildings) {
        if (b.x + b.w < minX || b.x > maxX || b.y + b.h < minY || b.y > maxY) continue;
        ctx.fillStyle = b.floorColor;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let fy = b.y + 24; fy < b.y + b.h; fy += 24) {
          ctx.moveTo(b.x, fy);
          ctx.lineTo(b.x + b.w, fy);
        }
        ctx.stroke();
      }

      // 8. Loot items
      for (const item of state.loot) {
        if (item.x < minX || item.x > maxX || item.y < minY || item.y > maxY) continue;
        this.drawLootItem(ctx, item);
      }

      // 9. Ground-level Obstacles (crates, rocks, barrels, tree trunks)
      for (const o of state.obstacles) {
        if (o.x < minX - 80 || o.x > maxX + 80 || o.y < minY - 80 || o.y > maxY + 80) continue;
        if (o.kind === 'bush' || o.kind === 'tree') {
          if (o.kind === 'tree') {
            ctx.fillStyle = '#573c22';
            ctx.beginPath();
            ctx.arc(o.x, o.y, o.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#362312';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
          continue;
        }
        this.drawObstacle(ctx, o);
      }

      // 10. Doors & Walls
      for (const dr of state.doors) {
        if (dr.x + dr.w < minX || dr.x > maxX || dr.y + dr.h < minY || dr.y > maxY) continue;
        ctx.fillStyle = '#8f5b2e';
        ctx.fillRect(dr.x, dr.y, dr.w, dr.h);
        ctx.strokeStyle = '#3b2410';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(dr.x, dr.y, dr.w, dr.h);
      }
      for (const w of map.walls) {
        if (w.x + w.w < minX || w.x > maxX || w.y + w.h < minY || w.y > maxY) continue;
        ctx.fillStyle = w.material === 'steel' ? '#404852' : (w.material === 'stone' ? '#5e6361' : '#633e1f');
        ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = '#1e2124';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(w.x, w.y, w.w, w.h);
      }

      // 11. Grenades on ground
      for (const g of state.grenades) {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.rot);
        ctx.fillStyle = g.kind === 'frag' ? '#3f572c' : '#7b878a';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1a1e1a';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (g.kind === 'frag' && Math.floor(g.fuse * 10) % 2 === 0) {
          ctx.fillStyle = '#ff4733';
          ctx.beginPath();
          ctx.arc(0, -3, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 12. Bullets
      for (const b of state.bullets) {
        if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const tailLen = Math.min(44, spd * 0.026);
        const ux = b.vx / spd;
        const uy = b.vy / spd;
        ctx.strokeStyle = b.color || '#ffe77a';
        ctx.lineWidth = b.width || 2.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x - ux * tailLen, b.y - uy * tailLen);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 13. Players
      for (const p of state.players) {
        if (!p.alive) continue;
        if (p.x < minX - 60 || p.x > maxX + 60 || p.y < minY - 60 || p.y > maxY + 60) continue;
        this.drawPlayer(ctx, p, target && p.id === target.id);
      }

      // 14. Muzzle flashes & particles
      for (const fl of this.particles.flashes) {
        ctx.save();
        ctx.translate(fl.x, fl.y);
        ctx.rotate(fl.angle);
        ctx.fillStyle = 'rgba(255, 232, 128, 0.88)';
        ctx.beginPath();
        ctx.moveTo(0, -5);
        ctx.lineTo(18, 0);
        ctx.lineTo(0, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      for (const pt of this.particles.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (const sw of this.particles.shockwaves) {
        ctx.strokeStyle = `rgba(255, 160, 60, ${(sw.life / sw.maxLife) * 0.7})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 15. Building roofs (smoothly hide when player approaches or enters!)
      for (const b of map.buildings) {
        if (b.x + b.w < minX || b.x > maxX || b.y + b.h < minY || b.y > maxY) continue;
        let roofAlpha = 0.96;
        if (target && target.id) {
          const dx = Math.max(b.x - target.x, 0, target.x - (b.x + b.w));
          const dy = Math.max(b.y - target.y, 0, target.y - (b.y + b.h));
          const distToBuilding = Math.hypot(dx, dy);
          const fadeStart = 55;
          const fadeEnd = 175;
          const t = Math.max(0, Math.min(1, (distToBuilding - fadeStart) / (fadeEnd - fadeStart)));
          roofAlpha = t * 0.96;
        }
        if (roofAlpha <= 0.01) continue;
        ctx.save();
        ctx.globalAlpha = roofAlpha;
        ctx.fillStyle = b.roofColor;
        ctx.fillRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 4;
        ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
        // Roof ridge line
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        if (b.w >= b.h) {
          ctx.moveTo(b.x + 12, b.y + b.h * 0.5);
          ctx.lineTo(b.x + b.w - 12, b.y + b.h * 0.5);
        } else {
          ctx.moveTo(b.x + b.w * 0.5, b.y + 12);
          ctx.lineTo(b.x + b.w * 0.5, b.y + b.h - 12);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 16. Bushes & Tree Canopies (overhead layer, translucent when player under!)
      for (const o of state.obstacles) {
        if (o.x < minX - 100 || o.x > maxX + 100 || o.y < minY - 100 || o.y > maxY + 100) continue;
        if (o.kind === 'bush') {
          const near = target && Math.hypot(target.x - o.x, target.y - o.y) < o.radius + 16;
          ctx.save();
          ctx.globalAlpha = near ? 0.42 : 0.92;
          ctx.fillStyle = '#4e872f';
          ctx.beginPath();
          ctx.arc(o.x, o.y, o.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#62a33d';
          ctx.beginPath();
          ctx.arc(o.x - o.radius * 0.2, o.y - o.radius * 0.18, o.radius * 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#2d521a';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(o.x, o.y, o.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (o.kind === 'tree') {
          const hpRatio = Math.max(0.55, o.hp / o.maxHp);
          const cr = o.canopyRadius * hpRatio;
          const under = target && Math.hypot(target.x - o.x, target.y - o.y) < cr + 14;
          ctx.save();
          ctx.globalAlpha = under ? 0.36 : 0.92;
          ctx.fillStyle = o.variant === 1 ? '#366e22' : (o.variant === 2 ? '#457a29' : '#3d7525');
          ctx.beginPath();
          ctx.arc(o.x, o.y, cr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(130, 196, 82, 0.32)';
          ctx.beginPath();
          ctx.arc(o.x - cr * 0.22, o.y - cr * 0.22, cr * 0.56, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#224514';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(o.x, o.y, cr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 17. Smoke Clouds
      for (const sm of state.smokes) {
        const alpha = Math.min(0.86, (sm.life / sm.maxLife) * 1.6);
        const grad = ctx.createRadialGradient(sm.x, sm.y, sm.radius * 0.2, sm.x, sm.y, sm.radius);
        grad.addColorStop(0, `rgba(210, 218, 222, ${alpha})`);
        grad.addColorStop(0.7, `rgba(175, 184, 190, ${alpha * 0.85})`);
        grad.addColorStop(1, 'rgba(160, 168, 175, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sm.x, sm.y, sm.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 18. Incoming Airdrop Indicators
      for (const ad of state.airdrops) {
        const pulse = 1 + Math.sin(state.time * 8) * 0.14;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 196, 46, 0.85)';
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(ad.x, ad.y, 48 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // Chute shadow
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.arc(ad.x, ad.y, 26 * (ad.timer / 5.5 + 0.35), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 19. Red Zone (Storm)
      const z = state.zone;
      if (z && z.enabled !== false && z.state !== 'disabled') {
        ctx.save();
        ctx.fillStyle = 'rgba(214, 30, 30, 0.32)';
        ctx.beginPath();
        ctx.rect(-2000, -2000, S + 4000, S + 4000);
        ctx.arc(z.x, z.y, Math.max(1, z.radius), 0, Math.PI * 2, true);
        ctx.fill('evenodd');

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(z.x, z.y, Math.max(1, z.radius), 0, Math.PI * 2);
        ctx.stroke();

        if (z.state !== 'final') {
          ctx.strokeStyle = 'rgba(130, 210, 255, 0.65)';
          ctx.lineWidth = 3;
          ctx.setLineDash([16, 12]);
          ctx.beginPath();
          ctx.arc(z.nextX, z.nextY, Math.max(1, z.nextRadius), 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      ctx.restore();

      // 20. Minimap / Full Map
      this.renderMinimap(state, target);
    }

    drawObstacle(ctx, o) {
      const hpRatio = o.maxHp ? Math.max(0.65, 0.65 + 0.35 * (o.hp / o.maxHp)) : 1;
      if (o.kind === 'crate' || o.kind === 'ammoCrate' || o.kind === 'goldenCrate') {
        const s = o.size * hpRatio;
        const hs = s * 0.5;
        ctx.save();
        ctx.translate(o.x, o.y);
        if (o.kind === 'crate') {
          ctx.fillStyle = '#9e6c3b';
          ctx.fillRect(-hs, -hs, s, s);
          ctx.strokeStyle = '#4a2e14';
          ctx.lineWidth = 3;
          ctx.strokeRect(-hs, -hs, s, s);
          ctx.beginPath();
          ctx.moveTo(-hs + 5, -hs + 5);
          ctx.lineTo(hs - 5, hs - 5);
          ctx.moveTo(hs - 5, -hs + 5);
          ctx.lineTo(-hs + 5, hs - 5);
          ctx.stroke();
        } else if (o.kind === 'ammoCrate') {
          ctx.fillStyle = '#465936';
          ctx.fillRect(-hs, -hs, s, s);
          ctx.strokeStyle = '#232e1a';
          ctx.lineWidth = 3;
          ctx.strokeRect(-hs, -hs, s, s);
          ctx.fillStyle = '#d9b53b';
          ctx.fillRect(-hs + 6, -5, s - 12, 10);
        } else {
          ctx.fillStyle = o.isAirdrop ? '#c9882c' : '#b89135';
          ctx.fillRect(-hs, -hs, s, s);
          ctx.strokeStyle = '#523b0d';
          ctx.lineWidth = 3.5;
          ctx.strokeRect(-hs, -hs, s, s);
          ctx.fillStyle = '#ffe580';
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (o.kind === 'barrel') {
        const r = o.radius * hpRatio;
        ctx.fillStyle = '#cc2e29';
        ctx.beginPath();
        ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#451210';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = '#f2c744';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(o.x, o.y, r * 0.55, 0, Math.PI * 2);
        ctx.stroke();
      } else if (o.kind === 'rock') {
        const r = o.radius * hpRatio;
        ctx.save();
        ctx.translate(o.x, o.y);
        ctx.rotate(o.rot || 0);
        ctx.fillStyle = '#7c8085';
        ctx.beginPath();
        const sides = 7;
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          const rad = r * (i % 2 === 0 ? 1.02 : 0.88);
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#3b3e42';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.arc(-r * 0.2, -r * 0.2, r * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawLootItem(ctx, item) {
      let bg = '#2d3338';
      let border = '#b0b8bf';
      let label = '';

      if (item.kind === 'weapon') {
        const w = C.WEAPONS[item.id];
        const aSpec = C.AMMO_TYPES[w.ammo];
        border = aSpec.color;
        bg = '#24292e';
        label = w.name;
      } else if (item.kind === 'ammo') {
        const aSpec = C.AMMO_TYPES[item.id];
        border = aSpec.color;
        bg = aSpec.bg;
        label = `${item.amount}`;
      } else if (item.kind === 'consumable') {
        const spec = C.CONSUMABLES[item.id];
        border = spec.color;
        bg = '#23282d';
        label = item.id === 'bandage' ? 'Band' : (item.id === 'medkit' ? 'Med' : (item.id === 'soda' ? 'Soda' : 'Pills'));
      } else if (item.kind === 'throwable') {
        border = item.id === 'frag' ? '#70a848' : '#b2bec3';
        bg = '#242a26';
        label = item.id === 'frag' ? 'Frag' : 'Smoke';
      } else if (item.kind === 'helmet' || item.kind === 'vest') {
        border = item.level === 3 ? '#ffd24d' : (item.level === 2 ? '#59b2ff' : '#cfd8dc');
        bg = '#272c33';
        label = `${item.kind === 'helmet' ? 'H' : 'V'}${item.level}`;
      } else if (item.kind === 'backpack') {
        border = item.level === 3 ? '#ffd24d' : (item.level === 2 ? '#59b2ff' : '#cfd8dc');
        bg = '#382e24';
        label = `Bag${item.level}`;
      } else if (item.kind === 'scope') {
        border = '#78e08f';
        bg = '#1e2c26';
        label = `${item.level}x`;
      } else if (item.kind === 'melee') {
        border = '#dfe6e9';
        bg = '#2b3036';
        label = C.MELEE[item.id].name;
      }

      const r = item.kind === 'weapon' ? 18 : 14;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.arc(item.x + 1.5, item.y + 2, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = border;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = item.kind === 'weapon' ? 'bold 9.5px sans-serif' : 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, item.x, item.y + 0.5);
      ctx.restore();
    }

    drawPlayer(ctx, p, isLocal) {
      const R = C.PLAYER_RADIUS;
      ctx.save();
      ctx.translate(p.x, p.y);

      // Slightly faded if hiding inside a bush (enemy feels concealed)
      if (p.inBush && !isLocal) ctx.globalAlpha = 0.55;

      ctx.save();
      ctx.rotate(p.angle);

      // Backpack on back
      if (p.backpack > 0) {
        ctx.fillStyle = p.backpack === 3 ? '#2c302e' : (p.backpack === 2 ? '#47593d' : '#6e5239');
        ctx.beginPath();
        ctx.arc(-R * 0.62, 0, 11 + p.backpack * 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1b1d1e';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Vest ring
      if (p.vest > 0) {
        ctx.fillStyle = C.ARMOR_STATS.vest[p.vest].color;
        ctx.beginPath();
        ctx.arc(0, 0, R + 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player body
      ctx.fillStyle = '#f8c574';
      ctx.beginPath();
      ctx.arc(0, 0, R - (p.vest > 0 ? 2 : 0), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241c10';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Helmet cap
      if (p.helmet > 0) {
        ctx.fillStyle = C.ARMOR_STATS.helmet[p.helmet].color;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.68, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#181a1c';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Weapon & Hands
      const punchProg = p.punchTimer > 0 ? Math.sin((p.punchTimer / (p.punchDuration || 0.24)) * Math.PI) : 0;
      if ((p.activeSlot === 0 || p.activeSlot === 1) && p.weapons[p.activeSlot]) {
        const w = C.WEAPONS[p.weapons[p.activeSlot].id];
        // Gun barrel
        ctx.fillStyle = w.barrelColor;
        ctx.fillRect(R * 0.35, -w.width * 0.5, w.length, w.width);
        ctx.strokeStyle = '#141618';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(R * 0.35, -w.width * 0.5, w.length, w.width);

        // Two gripping hands
        this.drawHand(ctx, R * 0.8, 7);
        this.drawHand(ctx, R * 0.8 + w.length * 0.42, -5);
      } else if (p.activeSlot === 3) {
        const gColor = p.activeThrowable === 'frag' ? '#3f572c' : '#7b878a';
        this.drawHand(ctx, R * 0.9, 10);
        this.drawHand(ctx, R * 0.95, -10);
        ctx.fillStyle = gColor;
        ctx.beginPath();
        ctx.arc(R * 1.15, -9, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#151815';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        // Melee / Fists
        const leftExt = p.punchHand < 0 ? punchProg * 18 : 0;
        const rightExt = p.punchHand > 0 ? punchProg * 18 : 0;
        this.drawHand(ctx, R * 0.9 + leftExt, -12);
        this.drawHand(ctx, R * 0.9 + rightExt, 12);
        if (p.melee === 'katana') {
          ctx.save();
          ctx.translate(R * 0.9 + rightExt, 12);
          ctx.rotate(-0.4 + punchProg * 1.1);
          ctx.fillStyle = '#dce6f2';
          ctx.fillRect(0, -2.5, 42, 4.5);
          ctx.strokeStyle = '#252a30';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(0, -2.5, 42, 4.5);
          ctx.restore();
        } else if (p.melee === 'pan') {
          ctx.save();
          ctx.translate(R * 0.9 + rightExt, 12);
          ctx.rotate(-0.3 + punchProg * 0.9);
          ctx.fillStyle = '#1e2226';
          ctx.fillRect(0, -2, 16, 4);
          ctx.beginPath();
          ctx.arc(24, 0, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#0d0f12';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore(); // unrotate

      // Name tag (don't draw for self to keep center clean like surviv.io)
      if (!isLocal) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.name, 1, R + 17);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(p.name, 0, R + 16);
      }

      ctx.restore();
    }

    drawHand(ctx, x, y) {
      ctx.fillStyle = '#f8c574';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241c10';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    renderMinimap(state, target) {
      const mc = this.minimapCanvas;
      const ctx = this.mctx;
      const size = this.showFullMap ? Math.min(window.innerWidth, window.innerHeight) * 0.78 : 176;
      if (mc.width !== Math.round(size) || mc.height !== Math.round(size)) {
        mc.width = Math.round(size);
        mc.height = Math.round(size);
      }
      const map = state.map;
      const sc = mc.width / map.worldSize;

      ctx.clearRect(0, 0, mc.width, mc.height);
      ctx.fillStyle = '#33759e';
      ctx.fillRect(0, 0, mc.width, mc.height);

      const ob = map.oceanBorder * sc;
      const bw = map.beachWidth * sc;
      ctx.fillStyle = '#d4bc7c';
      ctx.fillRect(ob, ob, mc.width - ob * 2, mc.height - ob * 2);
      ctx.fillStyle = '#75a340';
      ctx.fillRect(ob + bw, ob + bw, mc.width - (ob + bw) * 2, mc.height - (ob + bw) * 2);

      // River
      ctx.strokeStyle = '#33759e';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = map.riverWidth * 2 * sc;
      ctx.beginPath();
      map.riverPoints.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x * sc, pt.y * sc) : ctx.lineTo(pt.x * sc, pt.y * sc)));
      ctx.stroke();

      // Bridges
      for (const b of map.bridges) {
        ctx.save();
        ctx.translate(b.x * sc, b.y * sc);
        ctx.rotate(b.angle);
        ctx.fillStyle = '#8a623c';
        ctx.fillRect(-b.length * 0.5 * sc, -b.width * 0.5 * sc, b.length * sc, b.width * sc);
        ctx.restore();
      }

      // Buildings
      for (const b of map.buildings) {
        ctx.fillStyle = b.roofColor;
        ctx.fillRect(b.x * sc, b.y * sc, Math.max(3, b.w * sc), Math.max(3, b.h * sc));
      }

      // Airdrops
      for (const ad of state.airdrops) {
        ctx.fillStyle = '#ffcc33';
        ctx.beginPath();
        ctx.arc(ad.x * sc, ad.y * sc, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Red zone
      const z = state.zone;
      if (z && z.enabled !== false && z.state !== 'disabled') {
        ctx.fillStyle = 'rgba(220, 35, 35, 0.35)';
        ctx.beginPath();
        ctx.rect(0, 0, mc.width, mc.height);
        ctx.arc(z.x * sc, z.y * sc, Math.max(1, z.radius * sc), 0, Math.PI * 2, true);
        ctx.fill('evenodd');

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(z.x * sc, z.y * sc, Math.max(1, z.radius * sc), 0, Math.PI * 2);
        ctx.stroke();

        if (z.state !== 'final') {
          ctx.strokeStyle = 'rgba(130, 210, 255, 0.85)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(z.nextX * sc, z.nextY * sc, Math.max(1, z.nextRadius * sc), 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Local player marker
      if (target) {
        ctx.save();
        ctx.translate(target.x * sc, target.y * sc);
        ctx.rotate(target.angle || 0);
        ctx.fillStyle = '#fff37a';
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, -4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  global.GameRenderer = GameRenderer;
})(window);
