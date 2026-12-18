'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

function createDatabase(dbPath) {
  const resolved = dbPath || process.env.SURVIV_DB_PATH || path.join(__dirname, 'data', 'surviv.db');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      username_lower TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_stats (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      games_played INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      kills INTEGER NOT NULL DEFAULT 0,
      deaths INTEGER NOT NULL DEFAULT 0,
      damage_dealt INTEGER NOT NULL DEFAULT 0,
      time_survived INTEGER NOT NULL DEFAULT 0,
      best_kills INTEGER NOT NULL DEFAULT 0,
      best_placement INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS match_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL,
      placement INTEGER NOT NULL,
      total_players INTEGER NOT NULL,
      kills INTEGER NOT NULL,
      damage INTEGER NOT NULL,
      survival_time INTEGER NOT NULL,
      won INTEGER NOT NULL,
      played_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_match_history_user ON match_history(user_id, id DESC);
  `);

  function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  function verifyPassword(password, stored) {
    if (typeof stored !== 'string' || !stored.includes(':')) return false;
    const [salt, hashHex] = stored.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  function validateUsername(raw) {
    if (typeof raw !== 'string') return { ok: false, error: 'Nickname is required.' };
    const username = raw.trim();
    if (username.length < 2 || username.length > 16) {
      return { ok: false, error: 'Nickname must be 2-16 characters.' };
    }
    if (!/^[\p{L}\p{N}._-]{2,16}$/u.test(username)) {
      return { ok: false, error: 'Nickname may only contain letters, digits, _, -, and .' };
    }
    return { ok: true, username, lower: username.toLowerCase() };
  }

  function validatePassword(raw) {
    if (typeof raw !== 'string' || raw.length < 4 || raw.length > 64) {
      return { ok: false, error: 'Password must be 4-64 characters.' };
    }
    return { ok: true, password: raw };
  }

  const stmtInsertUser = db.prepare('INSERT INTO users (username, username_lower, password_hash, created_at) VALUES (?, ?, ?, ?)');
  const stmtInitStats = db.prepare('INSERT INTO user_stats (user_id) VALUES (?)');
  const stmtFindUserByLower = db.prepare('SELECT id, username, username_lower, password_hash, created_at FROM users WHERE username_lower = ?');
  const stmtFindUserById = db.prepare('SELECT id, username, created_at FROM users WHERE id = ?');
  const stmtInsertSession = db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)');
  const stmtFindSession = db.prepare('SELECT s.token, u.id AS user_id, u.username, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?');
  const stmtDeleteSession = db.prepare('DELETE FROM sessions WHERE token = ?');
  const stmtGetStats = db.prepare('SELECT games_played, wins, kills, deaths, damage_dealt, time_survived, best_kills, best_placement FROM user_stats WHERE user_id = ?');
  const stmtGetHistory = db.prepare('SELECT id, mode, placement, total_players, kills, damage, survival_time, won, played_at FROM match_history WHERE user_id = ? ORDER BY id DESC LIMIT 15');
  const stmtUpdateStats = db.prepare(`
    UPDATE user_stats SET
      games_played = games_played + 1,
      wins = wins + ?,
      kills = kills + ?,
      deaths = deaths + ?,
      damage_dealt = damage_dealt + ?,
      time_survived = time_survived + ?,
      best_kills = MAX(best_kills, ?),
      best_placement = CASE WHEN best_placement = 0 OR ? < best_placement THEN ? ELSE best_placement END
    WHERE user_id = ?
  `);
  const stmtInsertHistory = db.prepare(`
    INSERT INTO match_history (user_id, mode, placement, total_players, kills, damage, survival_time, won, played_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtLeaderboard = db.prepare(`
    SELECT u.username, s.games_played, s.wins, s.kills, s.deaths, s.damage_dealt, s.best_kills
    FROM user_stats s
    JOIN users u ON u.id = s.user_id
    ORDER BY s.wins DESC, s.kills DESC, s.games_played ASC
    LIMIT ?
  `);

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    stmtInsertSession.run(token, userId, new Date().toISOString());
    return token;
  }

  function getProfile(userId) {
    const user = stmtFindUserById.get(userId);
    if (!user) return null;
    const stats = stmtGetStats.get(userId) || {
      games_played: 0, wins: 0, kills: 0, deaths: 0,
      damage_dealt: 0, time_survived: 0, best_kills: 0, best_placement: 0,
    };
    const history = stmtGetHistory.all(userId);
    return {
      user: { id: user.id, username: user.username, createdAt: user.created_at },
      stats,
      history,
    };
  }

  function register(rawUsername, rawPassword) {
    const uCheck = validateUsername(rawUsername);
    if (!uCheck.ok) return { ok: false, status: 400, error: uCheck.error };
    const pCheck = validatePassword(rawPassword);
    if (!pCheck.ok) return { ok: false, status: 400, error: pCheck.error };

    if (stmtFindUserByLower.get(uCheck.lower)) {
      return { ok: false, status: 409, error: 'This nickname is already taken.' };
    }

    const now = new Date().toISOString();
    const hash = hashPassword(pCheck.password);
    let userId;
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = stmtInsertUser.run(uCheck.username, uCheck.lower, hash, now);
      userId = Number(info.lastInsertRowid);
      stmtInitStats.run(userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      if (String(err.message).includes('UNIQUE')) {
        return { ok: false, status: 409, error: 'This nickname is already taken.' };
      }
      throw err;
    }

    const token = createSession(userId);
    return { ok: true, token, profile: getProfile(userId) };
  }

  function login(rawUsername, rawPassword) {
    const uCheck = validateUsername(rawUsername);
    if (!uCheck.ok) return { ok: false, status: 400, error: uCheck.error };
    if (typeof rawPassword !== 'string' || !rawPassword) {
      return { ok: false, status: 400, error: 'Password is required.' };
    }

    const user = stmtFindUserByLower.get(uCheck.lower);
    if (!user || !verifyPassword(rawPassword, user.password_hash)) {
      return { ok: false, status: 401, error: 'Invalid nickname or password.' };
    }

    const token = createSession(user.id);
    return { ok: true, token, profile: getProfile(user.id) };
  }

  function getSession(token) {
    if (!token || typeof token !== 'string') return null;
    return stmtFindSession.get(token) || null;
  }

  function logout(token) {
    if (token) stmtDeleteSession.run(token);
  }

  function recordMatchResult(userId, data) {
    const mode = data.mode === 'lan' ? 'lan' : 'solo';
    const totalPlayers = Math.max(1, Math.min(64, Math.round(Number(data.totalPlayers) || 1)));
    const placement = Math.max(1, Math.min(totalPlayers, Math.round(Number(data.placement) || totalPlayers)));
    const kills = Math.max(0, Math.min(64, Math.round(Number(data.kills) || 0)));
    const damage = Math.max(0, Math.min(50000, Math.round(Number(data.damageDealt) || 0)));
    const survivalTime = Math.max(0, Math.min(7200, Math.round(Number(data.survivalTime) || 0)));
    const won = data.won ? 1 : 0;
    const death = won ? 0 : 1;
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      stmtUpdateStats.run(won, kills, death, damage, survivalTime, kills, placement, placement, userId);
      stmtInsertHistory.run(userId, mode, placement, totalPlayers, kills, damage, survivalTime, won, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return getProfile(userId);
  }

  function getLeaderboard(limit) {
    const lim = Math.max(1, Math.min(50, Math.round(limit || 20)));
    return stmtLeaderboard.all(lim);
  }

  function close() {
    db.close();
  }

  return {
    register,
    login,
    getSession,
    logout,
    getProfile,
    recordMatchResult,
    getLeaderboard,
    close,
  };
}

module.exports = { createDatabase };
