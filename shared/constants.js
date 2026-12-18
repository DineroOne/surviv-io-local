(function (exports) {
  'use strict';

  const WORLD_SIZE = 3800;
  const GRID_STEP = 160;
  const PLAYER_RADIUS = 22;
  const PLAYER_BASE_SPEED = 245; // px/sec
  const WATER_SPEED_MULT = 0.62;
  const HEAL_SPEED_MULT = 0.48;
  const BOOST_SPEED_BONUS = 0.14; // at > 50 adrenaline

  const AMMO_TYPES = {
    '9mm': { name: '9mm', color: '#f3d23a', bg: '#7a6510', radius: 7 },
    '12ga': { name: '12 Gauge', color: '#e63c32', bg: '#6e1712', radius: 7 },
    '556': { name: '5.56mm', color: '#45d14b', bg: '#165c19', radius: 7 },
    '762': { name: '7.62mm', color: '#3996f5', bg: '#103c6e', radius: 7 },
  };

  const BACKPACK_CAP = [
    { level: 0, name: 'No Pack', '9mm': 60, '12ga': 15, '556': 60, '762': 60, bandage: 5, medkit: 1, soda: 2, pills: 1, frag: 2, smoke: 2 },
    { level: 1, name: 'Small Pack', '9mm': 120, '12ga': 30, '556': 120, '762': 120, bandage: 10, medkit: 2, soda: 5, pills: 2, frag: 4, smoke: 4 },
    { level: 2, name: 'Regular Pack', '9mm': 240, '12ga': 60, '556': 240, '762': 240, bandage: 15, medkit: 3, soda: 10, pills: 4, frag: 6, smoke: 6 },
    { level: 3, name: 'Military Pack', '9mm': 420, '12ga': 90, '556': 420, '762': 420, bandage: 30, medkit: 4, soda: 15, pills: 6, frag: 9, smoke: 9 },
  ];

  const ARMOR_STATS = {
    helmet: [
      { level: 0, name: 'None', reduction: 0, color: null },
      { level: 1, name: 'Lv.1 Helmet', reduction: 0.14, color: '#5c6b73' },
      { level: 2, name: 'Lv.2 Helmet', reduction: 0.24, color: '#2b4f2f' },
      { level: 3, name: 'Lv.3 Helmet', reduction: 0.34, color: '#212529' },
    ],
    vest: [
      { level: 0, name: 'None', reduction: 0, color: null },
      { level: 1, name: 'Lv.1 Vest', reduction: 0.16, color: '#707980' },
      { level: 2, name: 'Lv.2 Vest', reduction: 0.28, color: '#38543a' },
      { level: 3, name: 'Lv.3 Vest', reduction: 0.40, color: '#1b1f24' },
    ],
  };

  const SCOPES = [
    { level: 1, name: '1x Scope', zoom: 1.0, range: 640 },
    { level: 2, name: '2x Scope', zoom: 0.78, range: 820 },
    { level: 4, name: '4x Scope', zoom: 0.58, range: 1120 },
    { level: 8, name: '8x Scope', zoom: 0.43, range: 1480 },
  ];

  const WEAPONS = {
    m9: {
      id: 'm9', name: 'M9', type: 'gun', ammo: '9mm', auto: false,
      fireDelay: 0.16, reloadTime: 1.4, magSize: 15, damage: 14,
      pellets: 1, spread: 0.045, moveSpread: 0.06, bulletSpeed: 1380, range: 640,
      length: 26, width: 6, barrelColor: '#363b40', speedMult: 1.0,
      tracerColor: '#ffe77a', sound: 'pistol', tier: 1,
    },
    mp5: {
      id: 'mp5', name: 'MP5', type: 'gun', ammo: '9mm', auto: true,
      fireDelay: 0.09, reloadTime: 1.9, magSize: 30, damage: 11.5,
      pellets: 1, spread: 0.04, moveSpread: 0.075, bulletSpeed: 1420, range: 720,
      length: 36, width: 8, barrelColor: '#25292e', speedMult: 0.97,
      tracerColor: '#ffe77a', sound: 'smg', tier: 1,
    },
    mac10: {
      id: 'mac10', name: 'MAC-10', type: 'gun', ammo: '9mm', auto: true,
      fireDelay: 0.055, reloadTime: 1.7, magSize: 32, damage: 9.2,
      pellets: 1, spread: 0.095, moveSpread: 0.11, bulletSpeed: 1280, range: 520,
      length: 28, width: 8, barrelColor: '#1f2326', speedMult: 1.0,
      tracerColor: '#ffe77a', sound: 'mac10', tier: 1,
    },
    vector: {
      id: 'vector', name: 'Vector', type: 'gun', ammo: '9mm', auto: true,
      fireDelay: 0.052, reloadTime: 1.8, magSize: 33, damage: 10.8,
      pellets: 1, spread: 0.032, moveSpread: 0.055, bulletSpeed: 1520, range: 720,
      length: 35, width: 9, barrelColor: '#32373d', speedMult: 0.98,
      tracerColor: '#ffe77a', sound: 'smg', tier: 3,
    },
    m870: {
      id: 'm870', name: 'M870', type: 'gun', ammo: '12ga', auto: false,
      fireDelay: 0.72, reloadTime: 2.2, magSize: 5, damage: 11.5,
      pellets: 9, spread: 0.135, moveSpread: 0.04, bulletSpeed: 1260, range: 430,
      length: 44, width: 8, barrelColor: '#4e3629', speedMult: 0.95,
      tracerColor: '#ff7d6b', sound: 'shotgun', tier: 1,
    },
    mp220: {
      id: 'mp220', name: 'MP220', type: 'gun', ammo: '12ga', auto: false,
      fireDelay: 0.18, reloadTime: 2.3, magSize: 2, damage: 12.2,
      pellets: 9, spread: 0.145, moveSpread: 0.04, bulletSpeed: 1280, range: 410,
      length: 42, width: 9, barrelColor: '#5c3c28', speedMult: 0.96,
      tracerColor: '#ff7d6b', sound: 'shotgun', tier: 2,
    },
    saiga: {
      id: 'saiga', name: 'Saiga-12', type: 'gun', ammo: '12ga', auto: true,
      fireDelay: 0.30, reloadTime: 2.5, magSize: 5, damage: 10.5,
      pellets: 8, spread: 0.14, moveSpread: 0.05, bulletSpeed: 1260, range: 430,
      length: 45, width: 9, barrelColor: '#232629', speedMult: 0.93,
      tracerColor: '#ff7d6b', sound: 'shotgun', tier: 3,
    },
    ak47: {
      id: 'ak47', name: 'AK-47', type: 'gun', ammo: '762', auto: true,
      fireDelay: 0.115, reloadTime: 2.2, magSize: 30, damage: 15.2,
      pellets: 1, spread: 0.036, moveSpread: 0.072, bulletSpeed: 1680, range: 980,
      length: 46, width: 8, barrelColor: '#663c24', speedMult: 0.93,
      tracerColor: '#8ecbff', sound: 'rifle', tier: 2,
    },
    scar: {
      id: 'scar', name: 'SCAR-H', type: 'gun', ammo: '762', auto: true,
      fireDelay: 0.12, reloadTime: 2.1, magSize: 20, damage: 17.5,
      pellets: 1, spread: 0.025, moveSpread: 0.055, bulletSpeed: 1760, range: 1040,
      length: 47, width: 9, barrelColor: '#b59a6b', speedMult: 0.93,
      tracerColor: '#8ecbff', sound: 'rifle', tier: 3,
    },
    m416: {
      id: 'm416', name: 'M416', type: 'gun', ammo: '556', auto: true,
      fireDelay: 0.088, reloadTime: 2.0, magSize: 30, damage: 13.5,
      pellets: 1, spread: 0.026, moveSpread: 0.058, bulletSpeed: 1740, range: 1000,
      length: 45, width: 8, barrelColor: '#2c3036', speedMult: 0.94,
      tracerColor: '#98f59c', sound: 'ar556', tier: 2,
    },
    famas: {
      id: 'famas', name: 'FAMAS', type: 'gun', ammo: '556', auto: false,
      burstCount: 3, burstInterval: 0.06,
      fireDelay: 0.34, reloadTime: 2.1, magSize: 25, damage: 14.5,
      pellets: 1, spread: 0.018, moveSpread: 0.045, bulletSpeed: 1820, range: 1060,
      length: 42, width: 8, barrelColor: '#25292e', speedMult: 0.95,
      tracerColor: '#98f59c', sound: 'ar556', tier: 2,
    },
    mosin: {
      id: 'mosin', name: 'Mosin-Nagant', type: 'gun', ammo: '762', auto: false,
      fireDelay: 1.15, reloadTime: 2.7, magSize: 5, damage: 64,
      pellets: 1, spread: 0.005, moveSpread: 0.04, bulletSpeed: 2450, range: 1550,
      length: 56, width: 7, barrelColor: '#693d22', speedMult: 0.91,
      tracerColor: '#bfe3ff', tracerWidth: 3.4, sound: 'sniper', tier: 3,
    },
    awm: {
      id: 'awm', name: 'AWM-S', type: 'gun', ammo: '762', auto: false,
      fireDelay: 1.35, reloadTime: 3.0, magSize: 5, damage: 94,
      pellets: 1, spread: 0.002, moveSpread: 0.03, bulletSpeed: 2750, range: 1750,
      length: 60, width: 8, barrelColor: '#2f452d', speedMult: 0.89,
      tracerColor: '#ffe066', tracerWidth: 4.2, sound: 'awm', tier: 4,
    },
    m249: {
      id: 'm249', name: 'M249', type: 'gun', ammo: '556', auto: true,
      fireDelay: 0.078, reloadTime: 3.4, magSize: 100, damage: 14.5,
      pellets: 1, spread: 0.045, moveSpread: 0.08, bulletSpeed: 1760, range: 1080,
      length: 54, width: 11, barrelColor: '#282c30', speedMult: 0.86,
      tracerColor: '#98f59c', sound: 'lmg', tier: 4,
    },
  };

  const MELEE = {
    fists: { id: 'fists', name: 'Fists', damage: 24, cooldown: 0.28, reach: 44, radius: 18, speedMult: 1.04, obstacleMult: 1.0 },
    katana: { id: 'katana', name: 'Katana', damage: 46, cooldown: 0.36, reach: 66, radius: 28, speedMult: 1.03, obstacleMult: 1.6, color: '#dce6f2' },
    pan: { id: 'pan', name: 'Pan', damage: 40, cooldown: 0.40, reach: 54, radius: 24, speedMult: 1.0, obstacleMult: 1.5, color: '#1e2226' },
  };

  const CONSUMABLES = {
    bandage: { id: 'bandage', name: 'Bandage', castTime: 1.9, heal: 15, boost: 0, maxHp: 100, color: '#e8e8e8' },
    medkit: { id: 'medkit', name: 'Medkit', castTime: 3.8, heal: 100, boost: 0, maxHp: 100, color: '#d93636' },
    soda: { id: 'soda', name: 'Soda', castTime: 2.0, heal: 0, boost: 25, color: '#2b95d6' },
    pills: { id: 'pills', name: 'Painkillers', castTime: 2.8, heal: 0, boost: 50, color: '#e67e22' },
  };

  const THROWABLES = {
    frag: { id: 'frag', name: 'Frag Grenade', fuse: 2.7, maxDamage: 115, radius: 210, color: '#3b4d2b' },
    smoke: { id: 'smoke', name: 'Smoke Grenade', fuse: 1.5, duration: 13.0, radius: 195, color: '#7f8c8d' },
  };

  const RED_ZONE_PHASES = [
    { wait: 18, shrink: 18, radius: 1650, dps: 2.5 },
    { wait: 16, shrink: 16, radius: 1150, dps: 5.0 },
    { wait: 14, shrink: 15, radius: 700, dps: 9.0 },
    { wait: 12, shrink: 14, radius: 340, dps: 15.0 },
    { wait: 10, shrink: 14, radius: 90, dps: 24.0 },
    { wait: 10, shrink: 12, radius: 0, dps: 35.0 },
  ];

  const BOT_NAMES = [
    'BushWookie', 'MosinMaster', 'CrateSmasher', 'LootGoblin', 'RedZoneRunner',
    'PanKnight', 'DoubleBarrel', 'SodaPop', 'CircleCamper', 'BridgeTroll',
    'VectorViper', 'ShotgunSam', 'TreeHugger', 'BarrelBoom', 'Scope8x',
    'BandageBen', 'FragOut', 'SmokeNinja', 'AirdropHunter', 'ChickenDinner',
    'M4Laser', 'AKSpray', 'BunkerRat', 'RiverRat', 'IslandKing',
    'QuickSwitch', 'FlickShot', 'ZeroPing', 'SurvivLegend', 'LastMan',
  ];

  exports.WORLD_SIZE = WORLD_SIZE;
  exports.GRID_STEP = GRID_STEP;
  exports.PLAYER_RADIUS = PLAYER_RADIUS;
  exports.PLAYER_BASE_SPEED = PLAYER_BASE_SPEED;
  exports.WATER_SPEED_MULT = WATER_SPEED_MULT;
  exports.HEAL_SPEED_MULT = HEAL_SPEED_MULT;
  exports.BOOST_SPEED_BONUS = BOOST_SPEED_BONUS;
  exports.AMMO_TYPES = AMMO_TYPES;
  exports.BACKPACK_CAP = BACKPACK_CAP;
  exports.ARMOR_STATS = ARMOR_STATS;
  exports.SCOPES = SCOPES;
  exports.WEAPONS = WEAPONS;
  exports.MELEE = MELEE;
  exports.CONSUMABLES = CONSUMABLES;
  exports.THROWABLES = THROWABLES;
  exports.RED_ZONE_PHASES = RED_ZONE_PHASES;
  exports.BOT_NAMES = BOT_NAMES;
})(typeof module !== 'undefined' && module.exports ? module.exports : (window.SurvivShared = window.SurvivShared || {}));
