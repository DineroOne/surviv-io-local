(function () {
  'use strict';

  const C = window.SurvivShared;
  const { GameEngine, generateMap } = window.SurvivShared;

  const canvas = document.getElementById('game-canvas');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const minimapWrap = document.getElementById('minimap-wrap');

  const menuOverlay = document.getElementById('menu-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const hud = document.getElementById('hud');

  const nameInput = document.getElementById('player-name');
  const soloBotsSelect = document.getElementById('solo-bots');
  const lanBotsSelect = document.getElementById('lan-bots');
  const autoLootChk = document.getElementById('opt-autoloot');
  const volumeSlider = document.getElementById('opt-volume');

  const tabSolo = document.getElementById('tab-solo');
  const tabLan = document.getElementById('tab-lan');
  const panelSolo = document.getElementById('panel-solo');
  const panelLan = document.getElementById('panel-lan');
  const lanStatus = document.getElementById('lan-status');
  const lanPlayersEl = document.getElementById('lan-players');
  const btnPlayLan = document.getElementById('btn-play-lan');

  const audio = new window.SoundEngine();
  const renderer = new window.GameRenderer(canvas, minimapCanvas);

  let mode = 'menu'; // 'menu' | 'solo' | 'lan'
  let localEngine = null;
  let previewMap = generateMap(4242);
  let ws = null;
  let lanClientId = null;
  let lanState = null;
  let lanMap = null;
  let localPlayerId = 'local_player';

  let bannerTimer = 0;
  let lastZoneState = 'waiting';
  let gameOverShown = false;

  const inputState = {
    up: false,
    down: false,
    left: false,
    right: false,
    mouseX: window.innerWidth * 0.5,
    mouseY: window.innerHeight * 0.5,
    angle: 0,
    shoot: false,
    shootJustPressed: false,
    throwDist: 280,
  };

  // --- Tabs & Menu UI ---
  tabSolo.addEventListener('click', () => {
    tabSolo.classList.add('active');
    tabLan.classList.remove('active');
    panelSolo.classList.remove('hidden');
    panelLan.classList.add('hidden');
  });

  tabLan.addEventListener('click', () => {
    tabLan.classList.add('active');
    tabSolo.classList.remove('active');
    panelLan.classList.remove('hidden');
    panelSolo.classList.add('hidden');
    connectLan();
  });

  volumeSlider.addEventListener('input', () => {
    audio.setVolume(Number(volumeSlider.value) / 100);
  });

  document.getElementById('btn-mute').addEventListener('click', (e) => {
    audio.init();
    audio.setMuted(!audio.muted);
    e.target.textContent = audio.muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-leave').addEventListener('click', returnToMenu);
  document.getElementById('btn-main-menu').addEventListener('click', returnToMenu);

  document.getElementById('btn-play-solo').addEventListener('click', () => {
    audio.init();
    startSoloMatch();
  });

  document.getElementById('btn-play-again').addEventListener('click', () => {
    audio.init();
    if (mode === 'solo') startSoloMatch();
    else {
      gameoverOverlay.classList.add('hidden');
      if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'startMatch', botFill: Number(lanBotsSelect.value) }));
      }
    }
  });

  btnPlayLan.addEventListener('click', () => {
    audio.init();
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'joinLobby',
        name: nameInput.value.trim() || 'Surviv',
        botFill: Number(lanBotsSelect.value),
      }));
      ws.send(JSON.stringify({ type: 'startMatch', botFill: Number(lanBotsSelect.value) }));
    }
  });

  nameInput.addEventListener('change', () => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'joinLobby', name: nameInput.value.trim() || 'Surviv' }));
    }
  });

  autoLootChk.addEventListener('change', () => {
    if (mode === 'solo' && localEngine) {
      const p = localEngine.players.get(localPlayerId);
      if (p) p.autoLoot = autoLootChk.checked;
    } else if (mode === 'lan' && ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'action', action: 'autoLoot', value: autoLootChk.checked }));
    }
  });

  // --- LAN WebSocket ---
  function connectLan() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);
    lanStatus.textContent = 'Connecting to LAN server...';
    btnPlayLan.disabled = true;

    ws.onopen = () => {
      lanStatus.textContent = `Connected (${location.host})`;
      ws.send(JSON.stringify({
        type: 'joinLobby',
        name: nameInput.value.trim() || 'Surviv',
        botFill: Number(lanBotsSelect.value),
      }));
    };

    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'welcome') {
        lanClientId = msg.id;
      } else if (msg.type === 'lobby') {
        btnPlayLan.disabled = msg.status === 'playing';
        lanStatus.textContent = msg.status === 'playing'
          ? 'Match in progress...'
          : `Connected — ${msg.players.length} player(s) in lobby`;
        lanPlayersEl.innerHTML = '';
        for (const pl of msg.players) {
          const span = document.createElement('span');
          span.className = 'lan-chip';
          span.textContent = pl.name + (pl.id === lanClientId ? ' (You)' : '');
          lanPlayersEl.appendChild(span);
        }
      } else if (msg.type === 'matchStart') {
        mode = 'lan';
        localPlayerId = msg.playerId;
        lanMap = generateMap(msg.seed);
        lanState = null;
        gameOverShown = false;
        lastZoneState = 'waiting';
        menuOverlay.classList.add('hidden');
        gameoverOverlay.classList.add('hidden');
        hud.classList.remove('hidden');
        renderer.showFullMap = false;
        minimapWrap.classList.remove('full');
        ws.send(JSON.stringify({ type: 'action', action: 'autoLoot', value: autoLootChk.checked }));
      } else if (msg.type === 'state') {
        lanState = {
          map: lanMap,
          time: msg.time,
          aliveCount: msg.aliveCount,
          totalPlayers: msg.totalPlayers,
          matchOver: msg.matchOver,
          winnerId: msg.winnerId,
          zone: msg.zone,
          killFeed: msg.killFeed,
          bullets: msg.bullets,
          grenades: msg.grenades,
          smokes: msg.smokes,
          airdrops: msg.airdrops,
          obstacles: msg.obstacles,
          doors: msg.doors,
          loot: msg.loot,
          players: msg.players,
        };
        const me = msg.players.find((p) => p.id === localPlayerId);
        if (msg.events) processEvents(msg.events, me);
      }
    };

    ws.onclose = () => {
      lanStatus.textContent = 'Disconnected from LAN server.';
      btnPlayLan.disabled = true;
    };
  }

  // --- Solo Match ---
  function startSoloMatch() {
    mode = 'solo';
    localPlayerId = 'local_player';
    const seed = Math.floor(Math.random() * 1e9);
    localEngine = new GameEngine({ seed });
    const p = localEngine.addPlayer(localPlayerId, nameInput.value.trim() || 'Surviv', false);
    p.autoLoot = autoLootChk.checked;

    const total = Number(soloBotsSelect.value) || 24;
    const names = [...C.BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 1; i < total; i++) {
      localEngine.addPlayer(`bot_${i}`, names[(i - 1) % names.length], true);
    }

    gameOverShown = false;
    lastZoneState = 'waiting';
    menuOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    renderer.showFullMap = false;
    minimapWrap.classList.remove('full');
  }

  function returnToMenu() {
    if (mode === 'lan' && ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'leaveMatch' }));
    }
    mode = 'menu';
    localEngine = null;
    lanState = null;
    hud.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    menuOverlay.classList.remove('hidden');
  }

  // --- Events -> Particles & Sound ---
  function showBanner(text) {
    const el = document.getElementById('hud-banner');
    el.textContent = text;
    el.classList.remove('hidden');
    bannerTimer = 3.2;
  }

  function processEvents(events, listener) {
    const lx = listener ? listener.x : renderer.cam.x;
    const ly = listener ? listener.y : renderer.cam.y;

    for (const ev of events) {
      if (ev.type === 'shot') {
        renderer.particles.addMuzzleFlash(ev.x, ev.y, ev.angle);
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 1250);
        audio.playShot(ev.sound, gain);
        if (ev.playerId === localPlayerId) {
          renderer.addShake(ev.sound === 'shotgun' || ev.sound === 'sniper' || ev.sound === 'awm' ? 4.5 : 1.3);
        }
      } else if (ev.type === 'hit') {
        renderer.particles.addHit(ev.kind, ev.x, ev.y);
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 900);
        audio.playHit(ev.kind, gain);
      } else if (ev.type === 'crateBreak' || ev.type === 'treeBreak' || ev.type === 'rockBreak') {
        renderer.particles.addCrateBreak(ev.kind || 'crate', ev.x, ev.y);
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 950);
        audio.playCrateBreak(gain);
      } else if (ev.type === 'explosion') {
        renderer.particles.addExplosion(ev.x, ev.y, ev.radius);
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 1600);
        audio.playExplosion(gain);
        if (gain > 0.15) renderer.addShake(16 * gain);
      } else if (ev.type === 'melee') {
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 700);
        audio.playMelee(gain);
      } else if (ev.type === 'pickup' && ev.playerId === localPlayerId) {
        audio.playPickup();
      } else if (ev.type === 'reload' && ev.playerId === localPlayerId) {
        audio.playReload();
      } else if (ev.type === 'healDone' && ev.playerId === localPlayerId) {
        audio.playHealDone();
      } else if (ev.type === 'door') {
        const gain = audio.attenuate(ev.x, ev.y, lx, ly, 800);
        audio.playDoor(gain);
      } else if (ev.type === 'airdropIncoming') {
        showBanner('Airdrop Inbound!');
      } else if (ev.type === 'airdropLanded') {
        showBanner('Airdrop Landed!');
      }
    }
  }

  // --- Controls ---
  function sendAction(action, extra) {
    if (mode === 'solo' && localEngine) {
      const p = localEngine.players.get(localPlayerId);
      if (!p || !p.alive) return;
      if (action === 'reload') localEngine.startReload(p);
      else if (action === 'interact') localEngine.interact(p);
      else if (action === 'switchSlot') localEngine.switchSlot(p, extra.slot);
      else if (action === 'quickSwitch') localEngine.quickSwitch(p);
      else if (action === 'heal') localEngine.startHeal(p, extra.kind);
      else if (action === 'scope') localEngine.setScope(p, extra.level);
      else if (action === 'throwable') {
        const next = p.activeThrowable === 'frag' && p.inventory.smoke > 0 ? 'smoke' : (p.inventory.frag > 0 ? 'frag' : 'smoke');
        p.activeThrowable = next;
        localEngine.switchSlot(p, 3);
      }
    } else if (mode === 'lan' && ws && ws.readyState === 1) {
      ws.send(JSON.stringify(Object.assign({ type: 'action', action }, extra || {})));
    }
  }

  window.addEventListener('keydown', (e) => {
    if (mode === 'menu') return;
    const code = e.code;
    if (code === 'Tab' || code === 'KeyM') {
      e.preventDefault();
      renderer.showFullMap = !renderer.showFullMap;
      minimapWrap.classList.toggle('full', renderer.showFullMap);
      return;
    }
    if (code === 'KeyW' || code === 'ArrowUp') inputState.up = true;
    else if (code === 'KeyS' || code === 'ArrowDown') inputState.down = true;
    else if (code === 'KeyA' || code === 'ArrowLeft') inputState.left = true;
    else if (code === 'KeyD' || code === 'ArrowRight') inputState.right = true;
    else if (code === 'KeyR') sendAction('reload');
    else if (code === 'KeyF' || code === 'KeyE') sendAction('interact');
    else if (code === 'KeyQ') sendAction('quickSwitch');
    else if (code === 'KeyG') sendAction('throwable');
    else if (code === 'Digit1') sendAction('switchSlot', { slot: 0 });
    else if (code === 'Digit2') sendAction('switchSlot', { slot: 1 });
    else if (code === 'Digit3') sendAction('switchSlot', { slot: 2 });
    else if (code === 'Digit4') sendAction('switchSlot', { slot: 3 });
    else if (code === 'Digit7') sendAction('heal', { kind: 'bandage' });
    else if (code === 'Digit8') sendAction('heal', { kind: 'medkit' });
    else if (code === 'Digit9') sendAction('heal', { kind: 'soda' });
    else if (code === 'Digit0') sendAction('heal', { kind: 'pills' });
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') inputState.up = false;
    else if (code === 'KeyS' || code === 'ArrowDown') inputState.down = false;
    else if (code === 'KeyA' || code === 'ArrowLeft') inputState.left = false;
    else if (code === 'KeyD' || code === 'ArrowRight') inputState.right = false;
  });

  canvas.addEventListener('mousemove', (e) => {
    inputState.mouseX = e.clientX;
    inputState.mouseY = e.clientY;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (mode === 'menu' || e.button !== 0) return;
    audio.init();
    inputState.shoot = true;
    inputState.shootJustPressed = true;
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) inputState.shoot = false;
  });

  window.addEventListener('wheel', (e) => {
    if (mode === 'menu') return;
    const p = getLocalPlayer();
    if (!p) return;
    const available = [];
    if (p.weapons[0]) available.push(0);
    if (p.weapons[1]) available.push(1);
    available.push(2);
    if ((p.inventory.frag || 0) + (p.inventory.smoke || 0) > 0) available.push(3);
    const idx = available.indexOf(p.activeSlot);
    const dir = e.deltaY > 0 ? 1 : -1;
    const next = available[(idx + dir + available.length) % available.length];
    sendAction('switchSlot', { slot: next });
  });

  // HUD Click bindings
  document.querySelectorAll('.w-slot').forEach((el) => {
    el.addEventListener('click', () => sendAction('switchSlot', { slot: Number(el.dataset.slot) }));
  });
  document.querySelectorAll('.med-btn').forEach((el) => {
    el.addEventListener('click', () => sendAction('heal', { kind: el.dataset.med }));
  });
  document.querySelectorAll('.scope-btn').forEach((el) => {
    el.addEventListener('click', () => sendAction('scope', { level: Number(el.dataset.scope) }));
  });
  minimapWrap.addEventListener('click', () => {
    renderer.showFullMap = !renderer.showFullMap;
    minimapWrap.classList.toggle('full', renderer.showFullMap);
  });

  function getLocalPlayer() {
    if (mode === 'solo' && localEngine) return localEngine.players.get(localPlayerId);
    if (mode === 'lan' && lanState) return lanState.players.find((p) => p.id === localPlayerId);
    return null;
  }

  // --- HUD Sync ---
  function updateHud(state, p, dt) {
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) document.getElementById('hud-banner').classList.add('hidden');
    }

    if (state.zone.state === 'shrinking' && lastZoneState !== 'shrinking') {
      showBanner('Red Zone Shrinking!');
    }
    lastZoneState = state.zone.state;

    document.getElementById('hud-alive').textContent = state.aliveCount;
    document.getElementById('hud-kills').textContent = p ? p.kills : 0;

    const zp = document.getElementById('hud-zone-pill');
    if (state.zone.state === 'waiting') {
      zp.textContent = `Red Zone in ${Math.ceil(state.zone.timer)}s`;
      zp.classList.remove('shrinking');
    } else if (state.zone.state === 'shrinking') {
      zp.textContent = `Shrinking (${Math.ceil(state.zone.timer)}s)`;
      zp.classList.add('shrinking');
    } else {
      zp.textContent = 'Final Circle';
      zp.classList.add('shrinking');
    }

    // Kill feed
    const kfEl = document.getElementById('kill-feed');
    kfEl.innerHTML = '';
    for (const k of (state.killFeed || []).slice(0, 5)) {
      const div = document.createElement('div');
      div.className = 'kf-item';
      div.innerHTML = `<span>${escapeHtml(k.killer)}</span><span class="kf-w">[${escapeHtml(k.weapon)}]</span><span>${escapeHtml(k.victim)}</span>`;
      kfEl.appendChild(div);
    }

    if (!p) return;

    // HP & Boost
    const hpPct = Math.max(0, Math.min(100, p.hp));
    const hpFill = document.getElementById('hud-hp-fill');
    hpFill.style.width = `${hpPct}%`;
    hpFill.style.background = hpPct > 55 ? '#67c23a' : (hpPct > 25 ? '#e6a23c' : '#e6423c');
    document.getElementById('hud-hp-text').textContent = Math.ceil(p.hp);
    document.getElementById('hud-boost-fill').style.width = `${Math.max(0, Math.min(100, p.adrenaline || 0))}%`;

    // Gear
    document.getElementById('gear-helmet').textContent = `Helm: ${p.helmet > 0 ? 'Lv.' + p.helmet : '-'}`;
    document.getElementById('gear-vest').textContent = `Vest: ${p.vest > 0 ? 'Lv.' + p.vest : '-'}`;
    document.getElementById('gear-pack').textContent = `Bag: Lv.${p.backpack}`;

    // Scopes
    document.querySelectorAll('.scope-btn').forEach((btn) => {
      const lvl = Number(btn.dataset.scope);
      const owned = p.scopesOwned && p.scopesOwned[lvl];
      btn.classList.toggle('owned', !!owned);
      btn.classList.toggle('active', p.scope === lvl);
    });

    // Consumables
    for (const k of ['bandage', 'medkit', 'soda', 'pills']) {
      const cnt = (p.inventory && p.inventory[k]) || 0;
      document.getElementById(`cnt-${k}`).textContent = cnt;
      const btn = document.querySelector(`.med-btn[data-med="${k}"]`);
      if (btn) btn.classList.toggle('empty', cnt <= 0);
    }

    // Cast / Reload bar
    const castEl = document.getElementById('hud-cast');
    if (p.reloadTimer > 0 && p.reloadDuration > 0) {
      castEl.classList.remove('hidden');
      document.getElementById('hud-cast-label').textContent = 'Reloading...';
      document.getElementById('hud-cast-fill').style.width = `${(1 - p.reloadTimer / p.reloadDuration) * 100}%`;
    } else if (p.healTimer > 0 && p.healDuration > 0) {
      castEl.classList.remove('hidden');
      const spec = C.CONSUMABLES[p.healKind];
      document.getElementById('hud-cast-label').textContent = `Using ${spec ? spec.name : 'Item'}...`;
      document.getElementById('hud-cast-fill').style.width = `${(1 - p.healTimer / p.healDuration) * 100}%`;
    } else {
      castEl.classList.add('hidden');
    }

    // Ammo & Slots
    const magEl = document.getElementById('hud-mag');
    const resEl = document.getElementById('hud-reserve');
    if ((p.activeSlot === 0 || p.activeSlot === 1) && p.weapons[p.activeSlot]) {
      const sl = p.weapons[p.activeSlot];
      const w = C.WEAPONS[sl.id];
      magEl.textContent = sl.mag;
      resEl.textContent = `/ ${(p.ammo && p.ammo[w.ammo]) || 0}`;
    } else if (p.activeSlot === 3) {
      magEl.textContent = (p.inventory && p.inventory[p.activeThrowable]) || 0;
      resEl.textContent = p.activeThrowable === 'frag' ? 'Frag' : 'Smoke';
    } else {
      magEl.textContent = '--';
      resEl.textContent = C.MELEE[p.melee] ? C.MELEE[p.melee].name : 'Fists';
    }

    const slotEls = document.querySelectorAll('.w-slot');
    slotEls.forEach((el) => {
      const idx = Number(el.dataset.slot);
      el.classList.toggle('active', p.activeSlot === idx);
      const nameEl = el.querySelector('.w-name');
      const dotEl = el.querySelector('.w-ammo-dot');
      if (idx === 0 || idx === 1) {
        const sl = p.weapons[idx];
        if (sl) {
          const w = C.WEAPONS[sl.id];
          nameEl.textContent = w.name;
          if (dotEl) {
            dotEl.style.display = 'block';
            dotEl.style.background = C.AMMO_TYPES[w.ammo].color;
          }
        } else {
          nameEl.textContent = 'Empty';
          if (dotEl) dotEl.style.display = 'none';
        }
      } else if (idx === 2) {
        nameEl.textContent = C.MELEE[p.melee] ? C.MELEE[p.melee].name : 'Fists';
      } else if (idx === 3) {
        const fc = (p.inventory && p.inventory.frag) || 0;
        const sc = (p.inventory && p.inventory.smoke) || 0;
        nameEl.textContent = p.activeThrowable === 'smoke' && sc > 0 ? `Smoke (${sc})` : `Frag (${fc})`;
      }
    });

    // Interact prompt
    const promptEl = document.getElementById('interact-prompt');
    const inter = findNearbyPrompt(state, p);
    if (inter) {
      promptEl.textContent = inter;
      promptEl.classList.remove('hidden');
    } else {
      promptEl.classList.add('hidden');
    }

    // Check Game Over
    if (!gameOverShown && (!p.alive || state.matchOver)) {
      gameOverShown = true;
      showGameOver(p, state);
    }
  }

  function canClientUseLoot(p, item) {
    if (!p.backpack && p.backpack !== 0) return true;
    const cap = C.BACKPACK_CAP[p.backpack];
    if (item.kind === 'weapon') return true;
    if (item.kind === 'ammo') return ((p.ammo && p.ammo[item.id]) || 0) < cap[item.id];
    if (item.kind === 'consumable') return ((p.inventory && p.inventory[item.id]) || 0) < cap[item.id];
    if (item.kind === 'throwable') return ((p.inventory && p.inventory[item.id]) || 0) < cap[item.id];
    if (item.kind === 'helmet') return item.level > p.helmet;
    if (item.kind === 'vest') return item.level > p.vest;
    if (item.kind === 'backpack') return item.level > p.backpack;
    if (item.kind === 'scope') return !(p.scopesOwned && p.scopesOwned[item.level]);
    if (item.kind === 'melee') return item.id !== p.melee;
    return false;
  }

  function findNearbyPrompt(state, p) {
    if (!p.alive) return null;
    let bestLoot = null;
    let bestD = 56;
    for (const l of state.loot) {
      if (!canClientUseLoot(p, l)) continue;
      const d = Math.hypot(p.x - l.x, p.y - l.y);
      if (d < bestD) {
        bestD = d;
        bestLoot = l;
      }
    }
    let bestDoor = null;
    let bestDoorD = 66;
    for (const dr of state.doors) {
      const d = Math.hypot(p.x - (dr.x + dr.w * 0.5), p.y - (dr.y + dr.h * 0.5));
      if (d < bestDoorD) {
        bestDoorD = d;
        bestDoor = dr;
      }
    }
    if (bestLoot && (!bestDoor || bestD <= bestDoorD + 6)) {
      let label = '';
      if (bestLoot.kind === 'weapon') label = C.WEAPONS[bestLoot.id].name;
      else if (bestLoot.kind === 'ammo') label = `${bestLoot.amount} ${C.AMMO_TYPES[bestLoot.id].name}`;
      else if (bestLoot.kind === 'consumable') label = C.CONSUMABLES[bestLoot.id].name;
      else if (bestLoot.kind === 'throwable') label = C.THROWABLES[bestLoot.id].name;
      else if (bestLoot.kind === 'helmet') label = C.ARMOR_STATS.helmet[bestLoot.level].name;
      else if (bestLoot.kind === 'vest') label = C.ARMOR_STATS.vest[bestLoot.level].name;
      else if (bestLoot.kind === 'backpack') label = C.BACKPACK_CAP[bestLoot.level].name;
      else if (bestLoot.kind === 'scope') label = `${bestLoot.level}x Scope`;
      else if (bestLoot.kind === 'melee') label = C.MELEE[bestLoot.id].name;
      return `[F] Pick up ${label}`;
    }
    if (bestDoor) {
      return bestDoor.open ? '[F] Close Door' : '[F] Open Door';
    }
    return null;
  }

  function showGameOver(p, state) {
    const won = p.alive && state.matchOver;
    const rank = won ? 1 : (p.placement || state.aliveCount + 1);
    document.getElementById('go-rank').textContent = `#${rank}`;
    document.getElementById('go-title').textContent = won
      ? 'Winner Winner Chicken Dinner!'
      : (rank <= 3 ? 'So Close! Top 3 Finish!' : 'You Were Eliminated!');
    document.getElementById('go-kills').textContent = p.kills || 0;
    document.getElementById('go-damage').textContent = Math.round(p.damageDealt || 0);
    document.getElementById('go-time').textContent = `${Math.round(p.survivalTime || state.time)}s`;
    gameoverOverlay.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // --- Main Loop ---
  let lastTs = performance.now();
  let netInputAcc = 0;

  function frame(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    if (mode === 'menu') {
      // Gentle panning island preview
      const t = ts * 0.00018;
      const cx = previewMap.worldSize * 0.5 + Math.cos(t) * 650;
      const cy = previewMap.worldSize * 0.5 + Math.sin(t * 0.8) * 650;
      const previewState = {
        map: previewMap,
        time: ts * 0.001,
        loot: previewMap.loot,
        obstacles: previewMap.obstacles,
        doors: previewMap.doors,
        grenades: [],
        bullets: [],
        players: [],
        smokes: [],
        airdrops: [],
        zone: { x: previewMap.worldSize * 0.5, y: previewMap.worldSize * 0.5, radius: 1700, state: 'waiting', nextX: previewMap.worldSize * 0.5, nextY: previewMap.worldSize * 0.5, nextRadius: 1200 },
      };
      renderer.render(previewState, { x: cx, y: cy, scope: 2, angle: 0 }, dt);
    } else if (mode === 'solo' && localEngine) {
      const p = localEngine.players.get(localPlayerId);
      const worldAim = renderer.screenToWorld(inputState.mouseX, inputState.mouseY);
      if (p && p.alive) {
        p.input.up = inputState.up;
        p.input.down = inputState.down;
        p.input.left = inputState.left;
        p.input.right = inputState.right;
        p.input.angle = Math.atan2(worldAim.y - p.y, worldAim.x - p.x);
        p.input.throwDist = Math.hypot(worldAim.x - p.x, worldAim.y - p.y);
        p.input.shoot = inputState.shoot;
        if (inputState.shootJustPressed) {
          p.input.shootJustPressed = true;
          inputState.shootJustPressed = false;
        }
      }

      localEngine.step(dt);
      processEvents(localEngine.events, p);

      const renderState = {
        map: localEngine.map,
        time: localEngine.time,
        aliveCount: localEngine.getAliveCount(),
        totalPlayers: localEngine.totalPlayers,
        matchOver: localEngine.matchOver,
        zone: localEngine.zone,
        killFeed: localEngine.killFeed,
        bullets: localEngine.bullets,
        grenades: localEngine.grenades,
        smokes: localEngine.smokes,
        airdrops: localEngine.airdrops,
        obstacles: localEngine.map.obstacles,
        doors: localEngine.map.doors,
        loot: localEngine.map.loot,
        players: Array.from(localEngine.players.values()),
      };
      renderer.render(renderState, p, dt);
      updateHud(renderState, p, dt);
    } else if (mode === 'lan' && lanState) {
      const p = lanState.players.find((pl) => pl.id === localPlayerId);
      const worldAim = renderer.screenToWorld(inputState.mouseX, inputState.mouseY);
      if (p && p.alive) {
        inputState.angle = Math.atan2(worldAim.y - p.y, worldAim.x - p.x);
        inputState.throwDist = Math.hypot(worldAim.x - p.x, worldAim.y - p.y);
      }
      netInputAcc += dt;
      if (netInputAcc >= 1 / 45 && ws && ws.readyState === 1) {
        netInputAcc = 0;
        ws.send(JSON.stringify({
          type: 'input',
          input: {
            up: inputState.up,
            down: inputState.down,
            left: inputState.left,
            right: inputState.right,
            angle: inputState.angle,
            shoot: inputState.shoot,
            shootJustPressed: inputState.shootJustPressed,
            throwDist: inputState.throwDist,
          },
        }));
        inputState.shootJustPressed = false;
      }
      renderer.render(lanState, p, dt);
      updateHud(lanState, p, dt);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
