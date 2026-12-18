'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const C = require('./shared/constants');
const { GameEngine } = require('./shared/gameEngine');
const { createDatabase } = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');
const SESSION_COOKIE = 'surviv_sid';

const db = createDatabase();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function getSessionFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  return token ? db.getSession(token) : null;
}

function sendJson(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, extraHeaders || {}));
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16384) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function buildCookieHeader(token, maxAgeSec) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const method = (req.method || 'GET').toUpperCase();

  // API Routes
  if (urlPath.startsWith('/api/')) {
    try {
      if (urlPath === '/api/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = db.register(body.username, body.password);
        if (!result.ok) return sendJson(res, result.status, { error: result.error });
        return sendJson(res, 201, result.profile, {
          'Set-Cookie': buildCookieHeader(result.token, 60 * 60 * 24 * 30),
        });
      }

      if (urlPath === '/api/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = db.login(body.username, body.password);
        if (!result.ok) return sendJson(res, result.status, { error: result.error });
        return sendJson(res, 200, result.profile, {
          'Set-Cookie': buildCookieHeader(result.token, 60 * 60 * 24 * 30),
        });
      }

      if (urlPath === '/api/logout' && method === 'POST') {
        const cookies = parseCookies(req.headers.cookie);
        if (cookies[SESSION_COOKIE]) db.logout(cookies[SESSION_COOKIE]);
        return sendJson(res, 200, { ok: true }, {
          'Set-Cookie': buildCookieHeader('', 0),
        });
      }

      if (urlPath === '/api/me' && method === 'GET') {
        const sess = getSessionFromReq(req);
        if (!sess) return sendJson(res, 401, { error: 'Not authenticated.' });
        const profile = db.getProfile(sess.user_id);
        if (!profile) return sendJson(res, 401, { error: 'Session invalid.' });
        return sendJson(res, 200, profile);
      }

      if (urlPath === '/api/leaderboard' && method === 'GET') {
        const sess = getSessionFromReq(req);
        if (!sess) return sendJson(res, 401, { error: 'Not authenticated.' });
        return sendJson(res, 200, { leaderboard: db.getLeaderboard(20) });
      }

      if (urlPath === '/api/match-result' && method === 'POST') {
        const sess = getSessionFromReq(req);
        if (!sess) return sendJson(res, 401, { error: 'Not authenticated.' });
        const body = await readJsonBody(req);
        const profile = db.recordMatchResult(sess.user_id, {
          mode: 'solo',
          placement: body.placement,
          totalPlayers: body.totalPlayers,
          kills: body.kills,
          damageDealt: body.damageDealt,
          survivalTime: body.survivalTime,
          won: !!body.won,
        });
        return sendJson(res, 200, profile);
      }

      return sendJson(res, 404, { error: 'API route not found.' });
    } catch (err) {
      return sendJson(res, 400, { error: err.message || 'Bad request.' });
    }
  }

  // Static files
  let filePath;
  if (urlPath.startsWith('/shared/')) {
    const rel = path.normalize(urlPath.slice('/shared/'.length)).replace(/^(\.\.[/\\])+/, '');
    filePath = path.join(SHARED_DIR, rel);
  } else {
    const clean = urlPath === '/' ? 'index.html' : urlPath.slice(1);
    const rel = path.normalize(clean).replace(/^(\.\.[/\\])+/, '');
    filePath = path.join(PUBLIC_DIR, rel);
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, perMessageDeflate: false });

// Single LAN multiplayer room state
let room = {
  status: 'lobby', // 'lobby' | 'playing'
  clients: new Map(), // clientId -> { ws, id, userId, name }
  engine: null,
  withBots: true,
  botFill: 23,
  royale: true,
  tickInterval: null,
  accumulatedEvents: [],
};

let nextClientId = 1;

function broadcast(msg) {
  const str = JSON.stringify(msg);
  for (const c of room.clients.values()) {
    if (c.ws.readyState === 1) c.ws.send(str);
  }
}

function broadcastLobby() {
  const players = [];
  for (const c of room.clients.values()) {
    players.push({ id: c.id, name: c.name });
  }
  broadcast({
    type: 'lobby',
    status: room.status,
    players,
    withBots: room.withBots,
    botFill: room.botFill,
    royale: room.royale,
  });
}

function serializePlayer(p, isSelf) {
  const base = {
    id: p.id,
    name: p.name,
    isBot: p.isBot,
    alive: p.alive,
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
    vx: Math.round(p.vx),
    vy: Math.round(p.vy),
    angle: Math.round(p.angle * 1000) / 1000,
    hp: Math.round(p.hp * 10) / 10,
    helmet: p.helmet,
    vest: p.vest,
    backpack: p.backpack,
    activeSlot: p.activeSlot,
    weapons: p.weapons,
    melee: p.melee,
    activeThrowable: p.activeThrowable,
    punchTimer: p.punchTimer,
    punchDuration: p.punchDuration,
    punchHand: p.punchHand,
    inWater: p.inWater,
    inBush: p.inBush,
    kills: p.kills,
    placement: p.placement,
  };
  if (isSelf) {
    base.adrenaline = Math.round(p.adrenaline * 10) / 10;
    base.scope = p.scope;
    base.scopesOwned = p.scopesOwned;
    base.ammo = p.ammo;
    base.inventory = p.inventory;
    base.reloadTimer = p.reloadTimer;
    base.reloadDuration = p.reloadDuration;
    base.healTimer = p.healTimer;
    base.healDuration = p.healDuration;
    base.healKind = p.healKind;
    base.damageDealt = Math.round(p.damageDealt);
    base.survivalTime = Math.round(p.survivalTime);
  }
  return base;
}

function recordLanParticipantIfFinished(engine, client, recordedIds) {
  if (!client || !client.userId || recordedIds.has(client.id)) return;
  const p = engine.players.get(client.id);
  if (!p) return;
  if (p.alive && !engine.matchOver) return;

  recordedIds.add(client.id);
  const won = p.alive && engine.matchOver;
  const placement = won ? 1 : (p.placement || engine.getAliveCount() + 1);
  const profile = db.recordMatchResult(client.userId, {
    mode: 'lan',
    placement,
    totalPlayers: engine.totalPlayers,
    kills: p.kills,
    damageDealt: p.damageDealt,
    survivalTime: p.survivalTime || engine.time,
    won,
  });
  if (client.ws.readyState === 1 && profile) {
    client.ws.send(JSON.stringify({ type: 'profileUpdate', profile }));
  }
}

function diffCollection(items, prevMap, keyFn) {
  const upserted = [];
  const nextKeys = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const k = keyFn(it);
    nextKeys.set(it.id, k);
    if (prevMap.get(it.id) !== k) {
      upserted.push(it);
    }
  }
  const removed = [];
  for (const id of prevMap.keys()) {
    if (!nextKeys.has(id)) removed.push(id);
  }
  prevMap.clear();
  for (const [id, k] of nextKeys) prevMap.set(id, k);
  return { upserted, removed };
}

function startLanMatch(botFill, withBots, royale) {
  if (room.tickInterval) clearInterval(room.tickInterval);
  const seed = Math.floor(Math.random() * 1e9);
  const useRoyale = typeof royale === 'boolean' ? royale : room.royale;
  const engine = new GameEngine({ seed, royale: useRoyale });
  room.engine = engine;
  room.status = 'playing';
  room.accumulatedEvents = [];

  const matchClients = new Map();
  const recordedIds = new Set();

  for (const c of room.clients.values()) {
    engine.addPlayer(c.id, c.name, false);
    matchClients.set(c.id, c);
  }
  const useBots = typeof withBots === 'boolean' ? withBots : room.withBots;
  const botsToAdd = useBots ? Math.max(1, Math.min(30, botFill || room.botFill)) : 0;
  const names = [...C.BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < botsToAdd; i++) {
    engine.addPlayer(`bot_${i + 1}`, names[i % names.length], true);
  }

  // Send initial map seed & client playerId
  for (const c of room.clients.values()) {
    if (c.ws.readyState === 1) {
      c.ws.send(JSON.stringify({
        type: 'matchStart',
        seed,
        playerId: c.id,
        totalPlayers: engine.totalPlayers,
      }));
    }
  }

  const prevObs = new Map();
  const prevDoors = new Map();
  const prevLoot = new Map();
  let firstSync = true;
  let matchEndScheduled = false;
  let lastTime = Date.now();

  room.tickInterval = setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    engine.step(dt);
    if (engine.events.length > 0) {
      room.accumulatedEvents.push(...engine.events);
    }

    for (const c of matchClients.values()) {
      recordLanParticipantIfFinished(engine, c, recordedIds);
    }

    const playersList = Array.from(engine.players.values());
    const bullets = engine.bullets.map((b) => ({
      id: b.id,
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      vx: Math.round(b.vx),
      vy: Math.round(b.vy),
      color: b.color,
      width: b.width,
    }));

    const sharedState = {
      type: 'state',
      time: Math.round(engine.time * 100) / 100,
      aliveCount: engine.getAliveCount(),
      totalPlayers: engine.totalPlayers,
      matchOver: engine.matchOver,
      winnerId: engine.winnerId,
      zone: engine.zone,
      killFeed: engine.killFeed,
      bullets,
      grenades: engine.grenades,
      smokes: engine.smokes,
      airdrops: engine.airdrops,
      events: room.accumulatedEvents,
    };
    room.accumulatedEvents = [];

    if (firstSync) {
      firstSync = false;
      sharedState.fullSync = true;
      sharedState.obstacles = engine.map.obstacles;
      sharedState.doors = engine.map.doors;
      sharedState.loot = engine.map.loot;
      for (const o of engine.map.obstacles) prevObs.set(o.id, o.hp);
      for (const d of engine.map.doors) prevDoors.set(d.id, `${d.open ? 1 : 0}:${d.hp}`);
      for (const l of engine.map.loot) prevLoot.set(l.id, `${Math.round(l.x)}:${Math.round(l.y)}:${l.amount || 0}`);
    } else {
      const obsDiff = diffCollection(engine.map.obstacles, prevObs, (o) => o.hp);
      const doorDiff = diffCollection(engine.map.doors, prevDoors, (d) => `${d.open ? 1 : 0}:${d.hp}`);
      const lootDiff = diffCollection(engine.map.loot, prevLoot, (l) => `${Math.round(l.x)}:${Math.round(l.y)}:${l.amount || 0}`);
      if (obsDiff.upserted.length) sharedState.obsUpserted = obsDiff.upserted;
      if (obsDiff.removed.length) sharedState.obsRemoved = obsDiff.removed;
      if (doorDiff.upserted.length) sharedState.doorsUpserted = doorDiff.upserted;
      if (doorDiff.removed.length) sharedState.doorsRemoved = doorDiff.removed;
      if (lootDiff.upserted.length) sharedState.lootUpserted = lootDiff.upserted;
      if (lootDiff.removed.length) sharedState.lootRemoved = lootDiff.removed;
    }

    for (const c of room.clients.values()) {
      if (c.ws.readyState !== 1) continue;
      const players = playersList.map((p) => serializePlayer(p, p.id === c.id));
      c.ws.send(JSON.stringify(Object.assign({}, sharedState, { players })));
    }

    if (engine.matchOver && !matchEndScheduled) {
      matchEndScheduled = true;
      // Keep running briefly so final stats arrive, then allow restart
      setTimeout(() => {
        if (room.engine === engine) {
          clearInterval(room.tickInterval);
          room.tickInterval = null;
          room.status = 'lobby';
          broadcastLobby();
        }
      }, 4500);
    }
  }, 1000 / 60);
}

wss.on('connection', (ws, req) => {
  if (ws._socket && ws._socket.setNoDelay) ws._socket.setNoDelay(true);
  const sess = getSessionFromReq(req);
  if (!sess) {
    ws.send(JSON.stringify({ type: 'error', error: 'Authentication required.' }));
    ws.close(4001, 'Authentication required');
    return;
  }

  // Ensure unique registered user in lobby (disconnect older socket for same user if reconnecting)
  for (const [oldId, existing] of room.clients.entries()) {
    if (existing.userId === sess.user_id) {
      existing.ws.close(4002, 'Replaced by new session connection');
      room.clients.delete(oldId);
    }
  }

  const id = `p_${nextClientId++}`;
  const client = { ws, id, userId: sess.user_id, name: sess.username };
  room.clients.set(id, client);

  ws.send(JSON.stringify({ type: 'welcome', id, name: sess.username }));
  broadcastLobby();

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'joinLobby') {
      if (typeof msg.withBots === 'boolean') {
        room.withBots = msg.withBots;
      }
      if (typeof msg.royale === 'boolean') {
        room.royale = msg.royale;
      }
      if (typeof msg.botFill === 'number' && Number.isFinite(msg.botFill)) {
        room.botFill = Math.max(1, Math.min(30, Math.round(msg.botFill)));
      }
      broadcastLobby();
    } else if (msg.type === 'startMatch') {
      if (typeof msg.withBots === 'boolean') {
        room.withBots = msg.withBots;
      }
      if (typeof msg.royale === 'boolean') {
        room.royale = msg.royale;
      }
      if (typeof msg.botFill === 'number' && Number.isFinite(msg.botFill)) {
        room.botFill = Math.max(1, Math.min(30, Math.round(msg.botFill)));
      }
      startLanMatch(room.botFill, room.withBots, room.royale);
    } else if (msg.type === 'input' && room.engine) {
      const p = room.engine.players.get(id);
      if (!p || !p.alive) return;
      if (msg.input) {
        p.input.up = !!msg.input.up;
        p.input.down = !!msg.input.down;
        p.input.left = !!msg.input.left;
        p.input.right = !!msg.input.right;
        if (typeof msg.input.angle === 'number') p.input.angle = msg.input.angle;
        p.input.shoot = !!msg.input.shoot;
        if (msg.input.shootJustPressed) p.input.shootJustPressed = true;
        if (typeof msg.input.throwDist === 'number') p.input.throwDist = msg.input.throwDist;
      }
    } else if (msg.type === 'action' && room.engine) {
      const p = room.engine.players.get(id);
      if (!p || !p.alive) return;
      if (msg.action === 'reload') room.engine.startReload(p);
      else if (msg.action === 'interact') room.engine.interact(p);
      else if (msg.action === 'switchSlot') room.engine.switchSlot(p, msg.slot);
      else if (msg.action === 'quickSwitch') room.engine.quickSwitch(p);
      else if (msg.action === 'heal') room.engine.startHeal(p, msg.kind);
      else if (msg.action === 'scope') room.engine.setScope(p, msg.level);
      else if (msg.action === 'autoLoot') p.autoLoot = !!msg.value;
      else if (msg.action === 'throwable') {
        if (p.inventory[msg.kind] > 0) p.activeThrowable = msg.kind;
        room.engine.switchSlot(p, 3);
      }
    } else if (msg.type === 'leaveMatch') {
      if (room.engine) {
        const p = room.engine.players.get(id);
        if (p && p.alive) room.engine.applyPlayerDamage(p, 9999, null, 'Disconnected', true);
      }
    }
  });

  ws.on('close', () => {
    room.clients.delete(id);
    if (room.engine) {
      const p = room.engine.players.get(id);
      if (p && p.alive) room.engine.applyPlayerDamage(p, 9999, null, 'Disconnected', true);
    }
    if (room.clients.size === 0 && room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
      room.engine = null;
      room.status = 'lobby';
    } else {
      broadcastLobby();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nSurviv.io Local Clone running!`);
  console.log(`  Local:   http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  LAN:     http://${net.address}:${PORT}`);
      }
    }
  }
  console.log('');
});
