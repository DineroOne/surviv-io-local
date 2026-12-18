'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const C = require('./shared/constants');
const { GameEngine } = require('./shared/gameEngine');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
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

const wss = new WebSocketServer({ server });

// Single LAN multiplayer room state
let room = {
  status: 'lobby', // 'lobby' | 'playing'
  clients: new Map(), // clientId -> { ws, id, name }
  engine: null,
  botFill: 20,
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
    botFill: room.botFill,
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

function startLanMatch(botFill) {
  if (room.tickInterval) clearInterval(room.tickInterval);
  const seed = Math.floor(Math.random() * 1e9);
  const engine = new GameEngine({ seed });
  room.engine = engine;
  room.status = 'playing';
  room.accumulatedEvents = [];

  for (const c of room.clients.values()) {
    engine.addPlayer(c.id, c.name, false);
  }
  const targetTotal = Math.max(room.clients.size + 1, Math.min(30, botFill || room.botFill));
  const botsToAdd = Math.max(0, targetTotal - room.clients.size);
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

  let lastTime = Date.now();
  let tickCount = 0;
  room.tickInterval = setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    engine.step(dt);
    if (engine.events.length > 0) {
      room.accumulatedEvents.push(...engine.events);
    }

    tickCount++;
    // Broadcast snapshots at 30 Hz (step at 60 Hz)
    if (tickCount % 2 === 0) {
      const playersList = Array.from(engine.players.values());
      const sharedState = {
        type: 'state',
        time: engine.time,
        aliveCount: engine.getAliveCount(),
        totalPlayers: engine.totalPlayers,
        matchOver: engine.matchOver,
        winnerId: engine.winnerId,
        zone: engine.zone,
        killFeed: engine.killFeed,
        bullets: engine.bullets,
        grenades: engine.grenades,
        smokes: engine.smokes,
        airdrops: engine.airdrops,
        obstacles: engine.map.obstacles,
        doors: engine.map.doors,
        loot: engine.map.loot,
        events: room.accumulatedEvents,
      };
      room.accumulatedEvents = [];

      for (const c of room.clients.values()) {
        if (c.ws.readyState !== 1) continue;
        const players = playersList.map((p) => serializePlayer(p, p.id === c.id));
        c.ws.send(JSON.stringify(Object.assign({}, sharedState, { players })));
      }
    }

    if (engine.matchOver) {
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

wss.on('connection', (ws) => {
  const id = `p_${nextClientId++}`;
  const client = { ws, id, name: `Surviv_${id.slice(2)}` };
  room.clients.set(id, client);

  ws.send(JSON.stringify({ type: 'welcome', id }));
  broadcastLobby();

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'joinLobby') {
      if (typeof msg.name === 'string' && msg.name.trim()) {
        client.name = msg.name.trim().slice(0, 16);
      }
      if (typeof msg.botFill === 'number') {
        room.botFill = Math.max(2, Math.min(30, Math.round(msg.botFill)));
      }
      broadcastLobby();
    } else if (msg.type === 'startMatch') {
      if (typeof msg.botFill === 'number') {
        room.botFill = Math.max(2, Math.min(30, Math.round(msg.botFill)));
      }
      startLanMatch(room.botFill);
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
