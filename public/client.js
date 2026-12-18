(function () {
  'use strict';

  const C = window.SurvivShared;
  const { GameEngine, generateMap, stepPlayerMotion } = window.SurvivShared;

  const canvas = document.getElementById('game-canvas');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const minimapWrap = document.getElementById('minimap-wrap');

  const authOverlay = document.getElementById('auth-overlay');
  const authTabLogin = document.getElementById('auth-tab-login');
  const authTabRegister = document.getElementById('auth-tab-register');
  const authForm = document.getElementById('auth-form');
  const authUsername = document.getElementById('auth-username');
  const authPassword = document.getElementById('auth-password');
  const authConfirmWrap = document.getElementById('auth-confirm-wrap');
  const authPasswordConfirm = document.getElementById('auth-password-confirm');
  const authError = document.getElementById('auth-error');
  const btnAuthSubmit = document.getElementById('btn-auth-submit');

  const menuOverlay = document.getElementById('menu-overlay');
  const statsOverlay = document.getElementById('stats-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const hud = document.getElementById('hud');

  const soloBotsSelect = document.getElementById('solo-bots');
  const lanWithBotsChk = document.getElementById('lan-with-bots');
  const lanBotsSelect = document.getElementById('lan-bots');
  const royaleChk = document.getElementById('opt-royale');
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
  let lanObstaclesMap = new Map();
  let lanDoorsMap = new Map();
  let lanLootMap = new Map();
  let lanPlayersMap = new Map();
  let localPlayerId = 'local_player';
  let lastKillFeedKey = '';

  let bannerTimer = 0;
  let lastZoneState = 'waiting';
  let gameOverShown = false;
  let authMode = 'login'; // 'login' | 'register'
  let currentProfile = null;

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

  // --- Auth & Stats UI ---
  function formatDuration(totalSec) {
    const s = Math.max(0, Math.round(totalSec || 0));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m < 60) return `${m}m ${rem}s`;
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }

  function applyProfile(profile) {
    currentProfile = profile;
    if (!profile) {
      authOverlay.classList.remove('hidden');
      menuOverlay.classList.add('hidden');
      statsOverlay.classList.add('hidden');
      return;
    }
    const u = profile.user;
    const st = profile.stats;
    document.getElementById('profile-name').textContent = `@${u.username}`;
    document.getElementById('profile-quick').textContent =
      `${st.wins} Wins · ${st.kills} Kills · ${st.games_played} Matches`;

    document.getElementById('stats-username').textContent = `@${u.username}`;
    const winRate = st.games_played > 0 ? Math.round((st.wins / st.games_played) * 100) : 0;
    const kd = st.deaths > 0 ? (st.kills / st.deaths).toFixed(2) : st.kills.toFixed(2);
    document.getElementById('st-games').textContent = st.games_played;
    document.getElementById('st-wins').textContent = st.wins;
    document.getElementById('st-winrate').textContent = `${winRate}%`;
    document.getElementById('st-kills').textContent = st.kills;
    document.getElementById('st-kd').textContent = kd;
    document.getElementById('st-bestkills').textContent = st.best_kills;
    document.getElementById('st-damage').textContent = st.damage_dealt;
    document.getElementById('st-time').textContent = formatDuration(st.time_survived);
    document.getElementById('st-bestrank').textContent = st.best_placement > 0 ? `#${st.best_placement}` : '-';

    const histEl = document.getElementById('stats-history');
    histEl.innerHTML = '';
    const history = profile.history || [];
    if (history.length === 0) {
      histEl.innerHTML = '<div class="empty-note">No matches played yet.</div>';
    } else {
      for (const h of history) {
        const row = document.createElement('div');
        row.className = 'hist-row' + (h.won ? ' win' : '');
        row.innerHTML = `
          <strong>${h.mode.toUpperCase()}</strong>
          <span>#${h.placement}/${h.total_players}</span>
          <span>${h.kills} kills</span>
          <span>${h.damage} dmg</span>
          <span>${formatDuration(h.survival_time)}</span>
        `;
        histEl.appendChild(row);
      }
    }

    authOverlay.classList.add('hidden');
    if (mode === 'menu') menuOverlay.classList.remove('hidden');
  }

  function setAuthMode(next) {
    authMode = next;
    authError.classList.add('hidden');
    authTabLogin.classList.toggle('active', next === 'login');
    authTabRegister.classList.toggle('active', next === 'register');
    authConfirmWrap.classList.toggle('hidden', next !== 'register');
    btnAuthSubmit.textContent = next === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT';
  }

  authTabLogin.addEventListener('click', () => setAuthMode('login'));
  authTabRegister.addEventListener('click', () => setAuthMode('register'));

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authError.classList.add('hidden');
    const username = authUsername.value.trim();
    const password = authPassword.value;
    if (authMode === 'register' && password !== authPasswordConfirm.value) {
      authError.textContent = 'Passwords do not match.';
      authError.classList.remove('hidden');
      return;
    }

    btnAuthSubmit.disabled = true;
    try {
      const resp = await fetch(authMode === 'login' ? '/api/login' : '/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        authError.textContent = data.error || 'Authentication failed.';
        authError.classList.remove('hidden');
      } else {
        authPassword.value = '';
        authPasswordConfirm.value = '';
        applyProfile(data);
      }
    } catch {
      authError.textContent = 'Server connection failed.';
      authError.classList.remove('hidden');
    } finally {
      btnAuthSubmit.disabled = false;
    }
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    if (ws) {
      ws.close();
      ws = null;
    }
    applyProfile(null);
  });

  const statsTabMe = document.getElementById('stats-tab-me');
  const statsTabLb = document.getElementById('stats-tab-lb');
  const statsPanelMe = document.getElementById('stats-panel-me');
  const statsPanelLb = document.getElementById('stats-panel-lb');

  async function refreshProfile() {
    try {
      const resp = await fetch('/api/me');
      if (resp.ok) {
        const data = await resp.json();
        applyProfile(data);
      } else {
        applyProfile(null);
      }
    } catch {
      applyProfile(null);
    }
  }

  async function loadLeaderboard() {
    const lbEl = document.getElementById('leaderboard-list');
    lbEl.innerHTML = '<div class="empty-note">Loading...</div>';
    try {
      const resp = await fetch('/api/leaderboard');
      if (!resp.ok) return;
      const data = await resp.json();
      const list = data.leaderboard || [];
      if (list.length === 0) {
        lbEl.innerHTML = '<div class="empty-note">No players yet.</div>';
        return;
      }
      lbEl.innerHTML = '<div class="lb-row head"><span>#</span><span>Player</span><span>Wins</span><span>Kills</span><span>Matches</span></div>';
      list.forEach((row, idx) => {
        const div = document.createElement('div');
        const isSelf = currentProfile && row.username === currentProfile.user.username;
        div.className = 'lb-row' + (isSelf ? ' self' : '');
        div.innerHTML = `
          <strong>${idx + 1}</strong>
          <span>${escapeHtml(row.username)}</span>
          <span>${row.wins}</span>
          <span>${row.kills}</span>
          <span>${row.games_played}</span>
        `;
        lbEl.appendChild(div);
      });
    } catch {
      lbEl.innerHTML = '<div class="empty-note">Failed to load leaderboard.</div>';
    }
  }

  document.getElementById('btn-open-stats').addEventListener('click', () => {
    statsOverlay.classList.remove('hidden');
    statsTabMe.classList.add('active');
    statsTabLb.classList.remove('active');
    statsPanelMe.classList.remove('hidden');
    statsPanelLb.classList.add('hidden');
    refreshProfile();
  });

  document.getElementById('btn-close-stats').addEventListener('click', () => {
    statsOverlay.classList.add('hidden');
  });

  statsTabMe.addEventListener('click', () => {
    statsTabMe.classList.add('active');
    statsTabLb.classList.remove('active');
    statsPanelMe.classList.remove('hidden');
    statsPanelLb.classList.add('hidden');
    refreshProfile();
  });

  statsTabLb.addEventListener('click', () => {
    statsTabLb.classList.add('active');
    statsTabMe.classList.remove('active');
    statsPanelLb.classList.remove('hidden');
    statsPanelMe.classList.add('hidden');
    loadLeaderboard();
  });

  refreshProfile();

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

  function getClampedCount(el, min, max) {
    const val = Math.round(Number(el.value));
    if (!Number.isFinite(val) || val < min) return min;
    if (val > max) return max;
    return val;
  }

  function getLanBotFill() {
    return getClampedCount(lanBotsSelect, 1, 30);
  }

  function syncLanBotInput() {
    const disabled = !lanWithBotsChk.checked;
    lanBotsSelect.disabled = disabled;
    const wrap = document.getElementById('lan-bots-wrap');
    if (wrap) {
      wrap.classList.toggle('disabled', disabled);
      wrap.querySelectorAll('.spin-btn').forEach((btn) => { btn.disabled = disabled; });
    }
  }
  syncLanBotInput();

  document.querySelectorAll('.spin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input || input.disabled) return;
      const step = Number(btn.dataset.step) || 0;
      const min = Number(input.min) || 1;
      const max = Number(input.max) || 30;
      const cur = getClampedCount(input, min, max);
      input.value = Math.max(min, Math.min(max, cur + step));
      input.dispatchEvent(new Event('change'));
    });
  });

  soloBotsSelect.addEventListener('change', () => {
    soloBotsSelect.value = getClampedCount(soloBotsSelect, 1, 30);
  });

  document.getElementById('btn-play-again').addEventListener('click', () => {
    audio.init();
    if (mode === 'solo') startSoloMatch();
    else {
      gameoverOverlay.classList.add('hidden');
      if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({
          type: 'startMatch',
          withBots: lanWithBotsChk.checked,
          botFill: getLanBotFill(),
          royale: royaleChk.checked,
        }));
      }
    }
  });

  btnPlayLan.addEventListener('click', () => {
    audio.init();
    if (!currentProfile) return;
    if (ws && ws.readyState === 1) {
      const botFill = getLanBotFill();
      const withBots = lanWithBotsChk.checked;
      lanBotsSelect.value = botFill;
      ws.send(JSON.stringify({
        type: 'joinLobby',
        withBots,
        botFill,
        royale: royaleChk.checked,
      }));
      ws.send(JSON.stringify({ type: 'startMatch', withBots, botFill, royale: royaleChk.checked }));
    }
  });

  lanWithBotsChk.addEventListener('change', () => {
    syncLanBotInput();
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'joinLobby',
        withBots: lanWithBotsChk.checked,
        botFill: getLanBotFill(),
        royale: royaleChk.checked,
      }));
    }
  });

  royaleChk.addEventListener('change', () => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'joinLobby',
        withBots: lanWithBotsChk.checked,
        botFill: getLanBotFill(),
        royale: royaleChk.checked,
      }));
    }
  });

  lanBotsSelect.addEventListener('change', () => {
    const botFill = getLanBotFill();
    lanBotsSelect.value = botFill;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'joinLobby',
        withBots: lanWithBotsChk.checked,
        botFill,
        royale: royaleChk.checked,
      }));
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
        withBots: lanWithBotsChk.checked,
        botFill: getLanBotFill(),
        royale: royaleChk.checked,
      }));
    };

    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'welcome') {
        lanClientId = msg.id;
      } else if (msg.type === 'profileUpdate' && msg.profile) {
        applyProfile(msg.profile);
      } else if (msg.type === 'error') {
        lanStatus.textContent = msg.error || 'LAN error.';
        btnPlayLan.disabled = true;
      } else if (msg.type === 'lobby') {
        btnPlayLan.disabled = msg.status === 'playing';
        if (typeof msg.withBots === 'boolean') {
          lanWithBotsChk.checked = msg.withBots;
          syncLanBotInput();
        }
        if (typeof msg.royale === 'boolean') {
          royaleChk.checked = msg.royale;
        }
        if (typeof msg.botFill === 'number' && document.activeElement !== lanBotsSelect) {
          lanBotsSelect.value = msg.botFill;
        }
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
        lanObstaclesMap.clear();
        lanDoorsMap.clear();
        lanLootMap.clear();
        lanPlayersMap.clear();
        lastKillFeedKey = '';
        gameOverShown = false;
        lastZoneState = 'waiting';
        menuOverlay.classList.add('hidden');
        gameoverOverlay.classList.add('hidden');
        hud.classList.remove('hidden');
        renderer.showFullMap = false;
        minimapWrap.classList.remove('full');
      } else if (msg.type === 'state') {
        applyLanState(msg);
        const me = lanPlayersMap.get(localPlayerId);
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
    if (!currentProfile) return;
    mode = 'solo';
    localPlayerId = 'local_player';
    const seed = Math.floor(Math.random() * 1e9);
    localEngine = new GameEngine({ seed, royale: royaleChk.checked });
    localEngine.addPlayer(localPlayerId, currentProfile.user.username, false);

    const botCount = getClampedCount(soloBotsSelect, 1, 30);
    soloBotsSelect.value = botCount;
    const names = [...C.BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < botCount; i++) {
      localEngine.addPlayer(`bot_${i + 1}`, names[i % names.length], true);
    }

    gameOverShown = false;
    lastKillFeedKey = '';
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

  function applyCollectionDelta(mapObj, upserted, removed) {
    if (removed) {
      for (let i = 0; i < removed.length; i++) mapObj.delete(removed[i]);
    }
    if (upserted) {
      for (let i = 0; i < upserted.length; i++) {
        const it = upserted[i];
        mapObj.set(it.id, it);
      }
    }
  }

  function applyLanState(msg) {
    if (msg.fullSync) {
      lanObstaclesMap.clear();
      for (const o of (msg.obstacles || [])) lanObstaclesMap.set(o.id, o);
      lanDoorsMap.clear();
      for (const d of (msg.doors || [])) lanDoorsMap.set(d.id, d);
      lanLootMap.clear();
      for (const l of (msg.loot || [])) lanLootMap.set(l.id, l);
    } else {
      applyCollectionDelta(lanObstaclesMap, msg.obsUpserted, msg.obsRemoved);
      applyCollectionDelta(lanDoorsMap, msg.doorsUpserted, msg.doorsRemoved);
      applyCollectionDelta(lanLootMap, msg.lootUpserted, msg.lootRemoved);
    }

    const seenIds = new Set();
    for (const sp of msg.players) {
      seenIds.add(sp.id);
      const existing = lanPlayersMap.get(sp.id);
      if (!existing) {
        sp.srvX = sp.x;
        sp.srvY = sp.y;
        sp.srvAngle = sp.angle;
        lanPlayersMap.set(sp.id, sp);
      } else {
        const curX = existing.x;
        const curY = existing.y;
        const curAng = existing.angle;
        const srvX = sp.x;
        const srvY = sp.y;
        const srvAng = sp.angle;

        Object.assign(existing, sp);
        existing.srvX = srvX;
        existing.srvY = srvY;
        existing.srvAngle = srvAng;

        if (!existing.alive) {
          existing.x = srvX;
          existing.y = srvY;
        } else {
          const err = Math.hypot(srvX - curX, srvY - curY);
          if (err > 110) {
            existing.x = srvX;
            existing.y = srvY;
          } else {
            existing.x = curX;
            existing.y = curY;
          }
          existing.angle = sp.id === localPlayerId ? inputState.angle : curAng;
        }
      }
    }
    for (const id of lanPlayersMap.keys()) {
      if (!seenIds.has(id)) lanPlayersMap.delete(id);
    }

    lanState = {
      map: lanMap,
      time: msg.time,
      aliveCount: msg.aliveCount,
      totalPlayers: msg.totalPlayers,
      matchOver: msg.matchOver,
      winnerId: msg.winnerId,
      zone: msg.zone,
      killFeed: msg.killFeed,
      bullets: msg.bullets || [],
      grenades: msg.grenades || [],
      smokes: msg.smokes || [],
      airdrops: msg.airdrops || [],
      obstacles: Array.from(lanObstaclesMap.values()),
      doors: Array.from(lanDoorsMap.values()),
      loot: Array.from(lanLootMap.values()),
      players: Array.from(lanPlayersMap.values()),
    };
  }

  function stepLanPrediction(dt) {
    if (!lanState || !lanMap) return;
    const players = lanState.players;
    const localP = lanPlayersMap.get(localPlayerId);
    const blendRemote = 1 - Math.exp(-18 * dt);

    for (let i = 0; i < players.length; i++) {
      const pl = players[i];
      if (!pl.alive) continue;
      if (pl.id === localPlayerId) {
        stepPlayerMotion(pl, inputState, lanMap, lanState.obstacles, lanState.doors, players, dt);
        pl.angle = inputState.angle;
        const err = Math.hypot((pl.srvX || pl.x) - pl.x, (pl.srvY || pl.y) - pl.y);
        if (err > 3) {
          const pull = 1 - Math.exp(-10 * dt);
          pl.x += (pl.srvX - pl.x) * pull;
          pl.y += (pl.srvY - pl.y) * pull;
        }
      } else {
        pl.srvX = (pl.srvX ?? pl.x) + (pl.vx || 0) * dt;
        pl.srvY = (pl.srvY ?? pl.y) + (pl.vy || 0) * dt;
        pl.x += (pl.srvX - pl.x) * blendRemote;
        pl.y += (pl.srvY - pl.y) * blendRemote;
        let da = (pl.srvAngle ?? pl.angle) - pl.angle;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        pl.angle += da * blendRemote;
      }
    }

    for (let i = 0; i < lanState.bullets.length; i++) {
      const b = lanState.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    for (let i = 0; i < lanState.grenades.length; i++) {
      const g = lanState.grenades[i];
      const drag = Math.exp(-3.1 * dt);
      g.vx *= drag;
      g.vy *= drag;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.rot += Math.hypot(g.vx, g.vy) * dt * 0.03;
    }
    for (let i = 0; i < lanState.smokes.length; i++) {
      const sm = lanState.smokes[i];
      sm.radius = Math.min(sm.maxRadius, sm.radius + 210 * dt);
    }
  }

  function sendLanInputNow() {
    if (mode !== 'lan' || !ws || ws.readyState !== 1) return;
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

  window.addEventListener('keydown', (e) => {
    if (mode === 'menu') return;
    const code = e.code;
    if (code === 'Tab' || code === 'KeyM') {
      e.preventDefault();
      renderer.showFullMap = !renderer.showFullMap;
      minimapWrap.classList.toggle('full', renderer.showFullMap);
      return;
    }
    let moveChanged = false;
    if (code === 'KeyW' || code === 'ArrowUp') { if (!inputState.up) moveChanged = true; inputState.up = true; }
    else if (code === 'KeyS' || code === 'ArrowDown') { if (!inputState.down) moveChanged = true; inputState.down = true; }
    else if (code === 'KeyA' || code === 'ArrowLeft') { if (!inputState.left) moveChanged = true; inputState.left = true; }
    else if (code === 'KeyD' || code === 'ArrowRight') { if (!inputState.right) moveChanged = true; inputState.right = true; }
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
    if (moveChanged) sendLanInputNow();
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    let moveChanged = false;
    if (code === 'KeyW' || code === 'ArrowUp') { if (inputState.up) moveChanged = true; inputState.up = false; }
    else if (code === 'KeyS' || code === 'ArrowDown') { if (inputState.down) moveChanged = true; inputState.down = false; }
    else if (code === 'KeyA' || code === 'ArrowLeft') { if (inputState.left) moveChanged = true; inputState.left = false; }
    else if (code === 'KeyD' || code === 'ArrowRight') { if (inputState.right) moveChanged = true; inputState.right = false; }
    if (moveChanged) sendLanInputNow();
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
    sendLanInputNow();
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0 && inputState.shoot) {
      inputState.shoot = false;
      sendLanInputNow();
    }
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
    if (mode === 'lan' && lanState) return lanPlayersMap.get(localPlayerId);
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
    if (state.zone.enabled === false || state.zone.state === 'disabled') {
      zp.textContent = 'Last Survivor';
      zp.classList.remove('shrinking');
    } else if (state.zone.state === 'waiting') {
      zp.textContent = `Red Zone in ${Math.ceil(state.zone.timer)}s`;
      zp.classList.remove('shrinking');
    } else if (state.zone.state === 'shrinking') {
      zp.textContent = `Shrinking (${Math.ceil(state.zone.timer)}s)`;
      zp.classList.add('shrinking');
    } else {
      zp.textContent = 'Final Circle';
      zp.classList.add('shrinking');
    }

    // Kill feed (only update DOM when changed)
    const kfSlice = (state.killFeed || []).slice(0, 5);
    const kfKey = kfSlice.map((k) => `${k.killer}|${k.weapon}|${k.victim}|${k.time}`).join(';');
    if (kfKey !== lastKillFeedKey) {
      lastKillFeedKey = kfKey;
      const kfEl = document.getElementById('kill-feed');
      kfEl.innerHTML = '';
      for (const k of kfSlice) {
        const div = document.createElement('div');
        div.className = 'kf-item';
        div.innerHTML = `<span>${escapeHtml(k.killer)}</span><span class="kf-w">[${escapeHtml(k.weapon)}]</span><span>${escapeHtml(k.victim)}</span>`;
        kfEl.appendChild(div);
      }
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
    const kills = p.kills || 0;
    const damageDealt = Math.round(p.damageDealt || 0);
    const survivalTime = Math.round(p.survivalTime || state.time);
    document.getElementById('go-rank').textContent = `#${rank}`;
    document.getElementById('go-title').textContent = won
      ? 'Winner Winner Chicken Dinner!'
      : (rank <= 3 ? 'So Close! Top 3 Finish!' : 'You Were Eliminated!');
    document.getElementById('go-kills').textContent = kills;
    document.getElementById('go-damage').textContent = damageDealt;
    document.getElementById('go-time').textContent = `${survivalTime}s`;
    gameoverOverlay.classList.remove('hidden');

    if (mode === 'solo' && currentProfile) {
      fetch('/api/match-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          placement: rank,
          totalPlayers: state.totalPlayers,
          kills,
          damageDealt,
          survivalTime,
          won,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((profile) => { if (profile) applyProfile(profile); })
        .catch(() => {});
    }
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
      const p = lanPlayersMap.get(localPlayerId);
      const worldAim = renderer.screenToWorld(inputState.mouseX, inputState.mouseY);
      if (p && p.alive) {
        inputState.angle = Math.atan2(worldAim.y - p.y, worldAim.x - p.x);
        inputState.throwDist = Math.hypot(worldAim.x - p.x, worldAim.y - p.y);
      }
      netInputAcc += dt;
      if (netInputAcc >= 1 / 60 && ws && ws.readyState === 1) {
        sendLanInputNow();
      }
      stepLanPrediction(dt);
      renderer.render(lanState, p, dt);
      updateHud(lanState, p, dt);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
