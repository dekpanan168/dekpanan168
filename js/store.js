/**
 * Dual-Mode Realtime Data Store
 * ------------------------------------------------------------------
 * - Cloud Mode: Firebase Realtime Database (WebSocket เรียลไทม์จริงข้าม PC/Mobile บน github.io)
 * - Local Mode: localStorage + BroadcastChannel (ทดสอบเรียลไทม์ข้ามแท็บได้ทันทีโดยไม่ต้องตั้งค่า)
 */

import { APP_CONFIG, isFirebaseConfigured } from './config.js';
import { generateRandomUsername, persistDeviceId, sha256Hex } from './device-lock.js';

const LOCAL_DB_KEY = 'dpn_credit_db_v1';
const CHANNEL_NAME = 'dpn_credit_sync_v1';
const ONLINE_TTL_MS = 45_000;
const ADMIN_OFFLINE_TTL_MS = 35_000;

function nowMs() {
  return Date.now();
}

function makeTxId() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `TX-${Date.now()}-${rand}`;
}

export async function buildAccountId(username) {
  const clean = String(username || '').trim();
  const digest = await sha256Hex(`user:${clean.toLowerCase()}`);
  return `ACC-${digest.slice(0, 16).toUpperCase()}`;
}

export async function hashPlayerPin(accountId, pin) {
  return sha256Hex(`pin:${accountId}:${String(pin || '').trim()}`);
}

export function validateUsernameAndPin(username, pin) {
  const cleanUser = String(username || '').trim();
  const cleanPin = String(pin || '').trim();
  if (cleanUser.length < 2 || cleanUser.length > 24) {
    throw new Error('ชื่อผู้ใช้ต้องมีความยาว 2–24 ตัวอักษร');
  }
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error('รหัส PIN ต้องเป็นตัวเลข 4 หลัก (เช่น 1234)');
  }
  return { cleanUser, cleanPin };
}

/* ==========================================================================
   LOCAL REALTIME ADAPTER (No backend needed for immediate local testing)
   ========================================================================== */

class LocalRealtimeStore {
  constructor() {
    this.mode = 'local';
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
    this.listeners = new Set();

    if (this.channel) {
      this.channel.onmessage = () => this._emitAll();
    }
    window.addEventListener('storage', (e) => {
      if (e.key === LOCAL_DB_KEY) this._emitAll();
    });
  }

  async init() {
    return this;
  }

  _readDB() {
    try {
      const raw = localStorage.getItem(LOCAL_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          users: parsed.users || {},
          fingerprints: parsed.fingerprints || {},
          transactions: parsed.transactions || {},
          hiloRounds: parsed.hiloRounds || {},
          hiloBets: parsed.hiloBets || {},
          rouletteRounds: parsed.rouletteRounds || {},
          rouletteBets: parsed.rouletteBets || {},
          hiloConfig: parsed.hiloConfig || { mode: 'balanced', lockStrength: 70 },
          adminSession: parsed.adminSession || null
        };
      }
    } catch {
      // Fallback empty
    }
    return {
      users: {},
      fingerprints: {},
      transactions: {},
      hiloRounds: {},
      hiloBets: {},
      rouletteRounds: {},
      rouletteBets: {},
      hiloConfig: { mode: 'balanced', lockStrength: 70 },
      adminSession: null
    };
  }

  _writeDB(db) {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
    if (this.channel) {
      try {
        this.channel.postMessage({ type: 'db_updated', ts: nowMs() });
      } catch {
        // Ignore
      }
    }
    this._emitAll();
  }

  _emitAll() {
    const db = this._readDB();
    for (const listener of this.listeners) {
      try {
        listener(db);
      } catch (err) {
        console.error('Local listener error:', err);
      }
    }
  }

  async registerPlayerAccount({ username, pin, deviceInfo }) {
    const { cleanUser, cleanPin } = validateUsernameAndPin(username, pin);
    const accountId = await buildAccountId(cleanUser);
    const pinHash = await hashPlayerPin(accountId, cleanPin);
    const db = this._readDB();

    if (db.users[accountId]) {
      throw new Error('ชื่อผู้ใช้นี้มีคนใช้แล้ว กรุณาใช้ชื่ออื่น หรือสลับไปเข้าสู่ระบบ');
    }

    const ts = nowMs();
    const newUser = {
      deviceId: accountId,
      username: cleanUser,
      playerName: cleanUser,
      nickname: '',
      pinHash,
      credits: 0,
      totalAdded: 0,
      totalSubtracted: 0,
      txCount: 0,
      deviceType: deviceInfo.deviceType,
      os: deviceInfo.os,
      browser: deviceInfo.browser,
      deviceLabel: deviceInfo.deviceLabel,
      createdAt: ts,
      lastSeen: ts,
      online: true
    };
    db.users[accountId] = newUser;
    this._writeDB(db);
    return newUser;
  }

  async loginPlayerAccount({ username, pin, deviceInfo }) {
    const { cleanUser, cleanPin } = validateUsernameAndPin(username, pin);
    const accountId = await buildAccountId(cleanUser);
    const pinHash = await hashPlayerPin(accountId, cleanPin);
    const db = this._readDB();
    const user = db.users[accountId];

    if (!user) {
      throw new Error('ไม่พบบัญชีนี้ กรุณาตรวจสอบชื่อผู้ใช้ หรือสร้างบัญชีใหม่');
    }
    if (!user.pinHash || user.pinHash !== pinHash) {
      throw new Error('รหัส PIN 4 หลักไม่ถูกต้อง');
    }

    const ts = nowMs();
    user.deviceType = deviceInfo.deviceType;
    user.os = deviceInfo.os;
    user.browser = deviceInfo.browser;
    user.deviceLabel = deviceInfo.deviceLabel;
    user.lastSeen = ts;
    user.online = true;
    this._writeDB(db);
    return user;
  }

  async restorePlayerAccount(accountId, deviceInfo) {
    if (!accountId) return null;
    const db = this._readDB();
    const user = db.users[accountId];
    if (!user) return null;
    user.deviceType = deviceInfo.deviceType;
    user.os = deviceInfo.os;
    user.browser = deviceInfo.browser;
    user.deviceLabel = deviceInfo.deviceLabel;
    user.lastSeen = nowMs();
    user.online = true;
    this._writeDB(db);
    return user;
  }

  async resetPlayerPin(accountId, newPin) {
    const cleanPin = String(newPin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      throw new Error('รหัส PIN ใหม่ต้องเป็นตัวเลข 4 หลัก');
    }
    const db = this._readDB();
    if (!db.users[accountId]) throw new Error('ไม่พบบัญชีนี้');
    db.users[accountId].pinHash = await hashPlayerPin(accountId, cleanPin);
    this._writeDB(db);
  }

  async registerOrRestoreUser(identity) {
    const db = this._readDB();
    let targetDeviceId = identity.deviceId;

    // กู้คืน user เดิมจาก fingerprint ถ้าเครื่องนี้เคยเข้ามาก่อนแล้วถูกล้างแคช
    if (!db.users[targetDeviceId] && identity.fpHash && db.fingerprints[identity.fpHash]) {
      const mappedId = db.fingerprints[identity.fpHash];
      if (db.users[mappedId]) {
        targetDeviceId = mappedId;
        await persistDeviceId(targetDeviceId);
      }
    }

    const ts = nowMs();
    if (!db.users[targetDeviceId]) {
      // สุ่ม username ไม่ซ้ำ
      const existingNames = new Set(Object.values(db.users).map((u) => u.username));
      let username = generateRandomUsername(APP_CONFIG.userIdPrefix);
      let guard = 0;
      while (existingNames.has(username) && guard < 20) {
        username = generateRandomUsername(APP_CONFIG.userIdPrefix);
        guard++;
      }

      db.users[targetDeviceId] = {
        deviceId: targetDeviceId,
        username,
        nickname: '',
        credits: 0,
        totalAdded: 0,
        totalSubtracted: 0,
        txCount: 0,
        deviceType: identity.deviceType,
        os: identity.os,
        browser: identity.browser,
        deviceLabel: identity.deviceLabel,
        fpHash: identity.fpHash,
        createdAt: ts,
        lastSeen: ts,
        online: true
      };
    } else {
      const u = db.users[targetDeviceId];
      u.deviceType = identity.deviceType;
      u.os = identity.os;
      u.browser = identity.browser;
      u.deviceLabel = identity.deviceLabel;
      u.fpHash = identity.fpHash || u.fpHash;
      u.lastSeen = ts;
      u.online = true;
    }

    if (identity.fpHash) {
      db.fingerprints[identity.fpHash] = targetDeviceId;
    }

    this._writeDB(db);
    return db.users[targetDeviceId];
  }

  async updateUserPresence(deviceId, online) {
    const db = this._readDB();
    if (!db.users[deviceId]) return;
    db.users[deviceId].online = Boolean(online);
    db.users[deviceId].lastSeen = nowMs();
    this._writeDB(db);
  }

  subscribeUser(deviceId, callback) {
    const fn = (db) => callback(db.users[deviceId] || null);
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  subscribeDeviceTransactions(deviceId, callback) {
    const fn = (db) => {
      const map = db.transactions[deviceId] || {};
      const list = Object.values(map).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      callback(list);
    };
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  subscribeAllUsers(callback) {
    const fn = (db) => {
      const list = Object.values(db.users).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
      callback(list);
    };
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  subscribeAllTransactions(callback) {
    const fn = (db) => {
      const all = [];
      for (const devTxMap of Object.values(db.transactions)) {
        for (const tx of Object.values(devTxMap || {})) {
          all.push(tx);
        }
      }
      all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      callback(all);
    };
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  subscribeAdminSession(callback) {
    const fn = (db) => callback(db.adminSession || null);
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  async getAdminSession() {
    return this._readDB().adminSession || null;
  }

  async claimAdminSession({ username, deviceId, deviceLabel, os, browser, force = false }) {
    const db = this._readDB();
    const existing = db.adminSession;
    const isStale = existing && nowMs() - Number(existing.lastHeartbeat || existing.lockedAt || 0) > ADMIN_OFFLINE_TTL_MS;
    if (existing && existing.active && !isStale && existing.deviceId !== deviceId && !force) {
      return {
        ok: false,
        reason: 'LOCKED_OTHER_DEVICE',
        lockedBy: existing
      };
    }
    const ts = nowMs();
    const session = {
      active: true,
      username,
      deviceId,
      deviceLabel,
      os,
      browser,
      lockedAt: existing && existing.deviceId === deviceId && !isStale ? existing.lockedAt : ts,
      lastHeartbeat: ts
    };
    db.adminSession = session;
    this._writeDB(db);
    return { ok: true, session };
  }

  async heartbeatAdminSession(deviceId) {
    const db = this._readDB();
    if (db.adminSession && db.adminSession.active && db.adminSession.deviceId === deviceId) {
      db.adminSession.lastHeartbeat = nowMs();
      this._writeDB(db);
      return true;
    }
    return false;
  }

  async releaseAdminSession(deviceId) {
    const db = this._readDB();
    if (!db.adminSession || db.adminSession.deviceId === deviceId) {
      db.adminSession = null;
      this._writeDB(db);
    }
  }

  async adjustCredits({ deviceId, type, amount, note, adminUser }) {
    const numericAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error('กรุณาระบุจำนวนเครดิตที่มากกว่า 0');
    }

    const db = this._readDB();
    const user = db.users[deviceId];
    if (!user) throw new Error('ไม่พบผู้ใช้งาน/เครื่องนี้ในระบบ');

    const before = Number(user.credits || 0);
    let after = before;

    if (type === 'add') {
      after = Math.round((before + numericAmount) * 100) / 100;
      user.totalAdded = Math.round((Number(user.totalAdded || 0) + numericAmount) * 100) / 100;
    } else if (type === 'subtract') {
      if (numericAmount > before) {
        throw new Error(`เครดิตคงเหลือไม่พอ (คงเหลือ ${before.toLocaleString('th-TH')})`);
      }
      after = Math.round((before - numericAmount) * 100) / 100;
      user.totalSubtracted = Math.round((Number(user.totalSubtracted || 0) + numericAmount) * 100) / 100;
    } else {
      throw new Error('ประเภทรายการไม่ถูกต้อง');
    }

    user.credits = after;
    user.txCount = Number(user.txCount || 0) + 1;

    const txId = makeTxId();
    const txRecord = {
      id: txId,
      deviceId,
      username: user.username,
      type,
      source: 'admin',
      amount: numericAmount,
      before,
      after,
      note: (note || '').trim() || (type === 'add' ? 'แอดมินเพิ่มเครดิต' : 'แอดมินลดเครดิต'),
      adminUser: adminUser || APP_CONFIG.admin.username,
      timestamp: nowMs()
    };

    if (!db.transactions[deviceId]) db.transactions[deviceId] = {};
    db.transactions[deviceId][txId] = txRecord;

    this._writeDB(db);
    return { user, tx: txRecord };
  }

  async setPlayerName(deviceId, playerName) {
    const clean = String(playerName || '').trim().slice(0, 30);
    if (!clean) throw new Error('กรุณากรอกชื่อผู้เล่น');
    const db = this._readDB();
    if (!db.users[deviceId]) throw new Error('ไม่พบเครื่องนี้');
    db.users[deviceId].playerName = clean;
    this._writeDB(db);
    return db.users[deviceId];
  }

  async settleGameRound({ deviceId, totalBet, totalPayout, summaryNote }) {
    const bet = Math.round(Number(totalBet) * 100) / 100;
    const payout = Math.round(Number(totalPayout) * 100) / 100;
    if (!Number.isFinite(bet) || bet <= 0) throw new Error('ยอดเดิมพันไม่ถูกต้อง');

    const db = this._readDB();
    const user = db.users[deviceId];
    if (!user) throw new Error('ไม่พบผู้ใช้งาน');

    const before = Number(user.credits || 0);
    if (bet > before) {
      throw new Error('เครดิตคงเหลือไม่พอสำหรับเดิมพันนี้');
    }

    const net = Math.round((payout - bet) * 100) / 100;
    const after = Math.max(0, Math.round((before + net) * 100) / 100);
    user.credits = after;
    if (net > 0) {
      user.totalAdded = Math.round((Number(user.totalAdded || 0) + net) * 100) / 100;
    } else if (net < 0) {
      user.totalSubtracted = Math.round((Number(user.totalSubtracted || 0) + Math.abs(net)) * 100) / 100;
    }
    user.txCount = Number(user.txCount || 0) + 1;
    user.lastSeen = nowMs();

    const txId = makeTxId();
    const txRecord = {
      id: txId,
      deviceId,
      username: user.username,
      type: net >= 0 ? 'add' : 'subtract',
      source: 'game',
      amount: Math.abs(net),
      bet,
      payout,
      before,
      after,
      note: summaryNote || 'เล่นเกมไฮโล',
      timestamp: nowMs()
    };

    if (!db.transactions[deviceId]) db.transactions[deviceId] = {};
    db.transactions[deviceId][txId] = txRecord;

    this._writeDB(db);
    return { user, tx: txRecord, net };
  }

  async updateUserNickname(deviceId, nickname) {
    const db = this._readDB();
    if (!db.users[deviceId]) throw new Error('ไม่พบเครื่องนี้');
    db.users[deviceId].nickname = String(nickname || '').trim().slice(0, 40);
    this._writeDB(db);
  }

  async deleteDeviceAndHistory(deviceId) {
    const db = this._readDB();
    const user = db.users[deviceId];
    if (user && user.fpHash && db.fingerprints[user.fpHash] === deviceId) {
      delete db.fingerprints[user.fpHash];
    }
    delete db.users[deviceId];
    delete db.transactions[deviceId];
    this._writeDB(db);
  }

  subscribeServerTimeOffset(callback) {
    callback(0);
    return () => {};
  }

  async commitHiLoRound(roundId, roundData) {
    const key = String(roundId);
    const db = this._readDB();
    if (!db.hiloRounds[key]) {
      db.hiloRounds[key] = roundData;
      // Keep latest 60 rounds locally
      const keys = Object.keys(db.hiloRounds).sort((a, b) => Number(a) - Number(b));
      while (keys.length > 60) {
        const oldKey = keys.shift();
        delete db.hiloRounds[oldKey];
      }
      this._writeDB(db);
    }
    return db.hiloRounds[key];
  }

  subscribeHiLoRounds(limit, callback) {
    const fn = (db) => {
      const list = Object.values(db.hiloRounds || {})
        .sort((a, b) => Number(b.roundId || 0) - Number(a.roundId || 0))
        .slice(0, limit);
      callback(list);
    };
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  async setHiLoRoundBet(roundId, deviceId, bets) {
    const db = this._readDB();
    const rKey = String(roundId);
    if (!db.hiloBets[rKey]) db.hiloBets[rKey] = {};
    const hasBets = bets && Object.values(bets).some((v) => Number(v) > 0);
    if (hasBets) {
      db.hiloBets[rKey][deviceId] = bets;
    } else {
      delete db.hiloBets[rKey][deviceId];
    }
    // Keep only recent 10 rounds of bets locally
    const keys = Object.keys(db.hiloBets).sort((a, b) => Number(a) - Number(b));
    while (keys.length > 10) {
      delete db.hiloBets[keys.shift()];
    }
    this._writeDB(db);
  }

  async getHiLoRoundBets(roundId) {
    const db = this._readDB();
    return db.hiloBets[String(roundId)] || {};
  }

  subscribeHiLoConfig(callback) {
    const fn = (db) => callback(db.hiloConfig || { mode: 'balanced', lockStrength: 70 });
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  async updateHiLoConfig(config) {
    const db = this._readDB();
    db.hiloConfig = {
      mode: config.mode || 'balanced',
      lockStrength: Math.max(0, Math.min(95, Number(config.lockStrength ?? 70)))
    };
    this._writeDB(db);
    return db.hiloConfig;
  }

  async commitRouletteRound(roundId, roundData) {
    const key = String(roundId);
    const db = this._readDB();
    if (!db.rouletteRounds[key]) {
      db.rouletteRounds[key] = roundData;
      const keys = Object.keys(db.rouletteRounds).sort((a, b) => Number(a) - Number(b));
      while (keys.length > 60) {
        delete db.rouletteRounds[keys.shift()];
      }
      this._writeDB(db);
    }
    return db.rouletteRounds[key];
  }

  subscribeRouletteRounds(limit, callback) {
    const fn = (db) => {
      const list = Object.values(db.rouletteRounds || {})
        .sort((a, b) => Number(b.roundId || 0) - Number(a.roundId || 0))
        .slice(0, limit);
      callback(list);
    };
    this.listeners.add(fn);
    fn(this._readDB());
    return () => this.listeners.delete(fn);
  }

  async setRouletteRoundBet(roundId, deviceId, bets) {
    const db = this._readDB();
    const rKey = String(roundId);
    if (!db.rouletteBets[rKey]) db.rouletteBets[rKey] = {};
    const hasBets = bets && Object.values(bets).some((v) => Number(v) > 0);
    if (hasBets) {
      db.rouletteBets[rKey][deviceId] = bets;
    } else {
      delete db.rouletteBets[rKey][deviceId];
    }
    const keys = Object.keys(db.rouletteBets).sort((a, b) => Number(a) - Number(b));
    while (keys.length > 10) {
      delete db.rouletteBets[keys.shift()];
    }
    this._writeDB(db);
  }

  async getRouletteRoundBets(roundId) {
    const db = this._readDB();
    return db.rouletteBets[String(roundId)] || {};
  }
}

/* ==========================================================================
   FIREBASE REALTIME DATABASE ADAPTER (Production Cross-Device on github.io)
   ========================================================================== */

class FirebaseRealtimeStore {
  constructor() {
    this.mode = 'firebase';
    this.db = null;
    this.auth = null;
    this.fbDbMod = null;
    this.fbAuthMod = null;
  }

  async init() {
    const [appMod, dbMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js')
    ]);

    const app = appMod.getApps().length
      ? appMod.getApp()
      : appMod.initializeApp(APP_CONFIG.firebase);

    this.db = dbMod.getDatabase(app);
    this.fbDbMod = dbMod;

    if (APP_CONFIG.admin.firebaseAdminEmail) {
      this.fbAuthMod = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
      this.auth = this.fbAuthMod.getAuth(app);
      if (typeof this.auth.authStateReady === 'function') {
        await this.auth.authStateReady();
      }
    }

    return this;
  }

  async signInFirebaseAdminIfEnabled(password) {
    if (!this.auth || !this.fbAuthMod || !APP_CONFIG.admin.firebaseAdminEmail) {
      return;
    }
    await this.fbAuthMod.signInWithEmailAndPassword(
      this.auth,
      APP_CONFIG.admin.firebaseAdminEmail,
      password
    );
  }

  async signOutFirebaseAdminIfEnabled() {
    if (this.auth && this.fbAuthMod) {
      try {
        await this.fbAuthMod.signOut(this.auth);
      } catch {
        // Ignore
      }
    }
  }

  async registerPlayerAccount({ username, pin, deviceInfo }) {
    const { cleanUser, cleanPin } = validateUsernameAndPin(username, pin);
    const accountId = await buildAccountId(cleanUser);
    const pinHash = await hashPlayerPin(accountId, cleanPin);
    const { ref, get, set, onDisconnect } = this.fbDbMod;
    const userRef = ref(this.db, `users/${accountId}`);

    const snap = await get(userRef);
    if (snap.exists()) {
      throw new Error('ชื่อผู้ใช้นี้มีคนใช้แล้ว กรุณาใช้ชื่ออื่น หรือสลับไปเข้าสู่ระบบ');
    }

    const ts = nowMs();
    const newUser = {
      deviceId: accountId,
      username: cleanUser,
      playerName: cleanUser,
      nickname: '',
      pinHash,
      credits: 0,
      totalAdded: 0,
      totalSubtracted: 0,
      txCount: 0,
      deviceType: deviceInfo.deviceType,
      os: deviceInfo.os,
      browser: deviceInfo.browser,
      deviceLabel: deviceInfo.deviceLabel,
      createdAt: ts,
      lastSeen: ts,
      online: true
    };

    await set(userRef, newUser);
    onDisconnect(ref(this.db, `users/${accountId}/online`)).set(false);
    return newUser;
  }

  async loginPlayerAccount({ username, pin, deviceInfo }) {
    const { cleanUser, cleanPin } = validateUsernameAndPin(username, pin);
    const accountId = await buildAccountId(cleanUser);
    const pinHash = await hashPlayerPin(accountId, cleanPin);
    const { ref, get, update, onDisconnect } = this.fbDbMod;
    const userRef = ref(this.db, `users/${accountId}`);

    const snap = await get(userRef);
    if (!snap.exists()) {
      throw new Error('ไม่พบบัญชีนี้ กรุณาตรวจสอบชื่อผู้ใช้ หรือสร้างบัญชีใหม่');
    }
    const existing = snap.val();
    if (!existing.pinHash || existing.pinHash !== pinHash) {
      throw new Error('รหัส PIN 4 หลักไม่ถูกต้อง');
    }

    const ts = nowMs();
    await update(userRef, {
      deviceType: deviceInfo.deviceType,
      os: deviceInfo.os,
      browser: deviceInfo.browser,
      deviceLabel: deviceInfo.deviceLabel,
      lastSeen: ts,
      online: true
    });
    onDisconnect(ref(this.db, `users/${accountId}/online`)).set(false);
    return { ...existing, deviceLabel: deviceInfo.deviceLabel, lastSeen: ts, online: true };
  }

  async restorePlayerAccount(accountId, deviceInfo) {
    if (!accountId) return null;
    const { ref, get, update, onDisconnect } = this.fbDbMod;
    const userRef = ref(this.db, `users/${accountId}`);
    const snap = await get(userRef);
    if (!snap.exists()) return null;

    const existing = snap.val();
    const ts = nowMs();
    await update(userRef, {
      deviceType: deviceInfo.deviceType,
      os: deviceInfo.os,
      browser: deviceInfo.browser,
      deviceLabel: deviceInfo.deviceLabel,
      lastSeen: ts,
      online: true
    });
    onDisconnect(ref(this.db, `users/${accountId}/online`)).set(false);
    return { ...existing, deviceLabel: deviceInfo.deviceLabel, lastSeen: ts, online: true };
  }

  async resetPlayerPin(accountId, newPin) {
    const cleanPin = String(newPin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      throw new Error('รหัส PIN ใหม่ต้องเป็นตัวเลข 4 หลัก');
    }
    const { ref, update } = this.fbDbMod;
    const pinHash = await hashPlayerPin(accountId, cleanPin);
    await update(ref(this.db, `users/${accountId}`), { pinHash });
  }

  async registerOrRestoreUser(identity) {
    const { ref, get, set, update, onDisconnect } = this.fbDbMod;
    let targetDeviceId = identity.deviceId;

    // ตรวจสอบว่าเครื่องนี้มีข้อมูลอยู่แล้วหรือไม่
    let userSnap = await get(ref(this.db, `users/${targetDeviceId}`));

    // ถ้ายังไม่เจอ ให้ตรวจจาก fingerprint เพื่อกู้คืน user เดิมของเครื่องนี้
    if (!userSnap.exists() && identity.fpHash) {
      const fpSnap = await get(ref(this.db, `fingerprints/${identity.fpHash}`));
      if (fpSnap.exists()) {
        const mappedId = fpSnap.val();
        const mappedUserSnap = await get(ref(this.db, `users/${mappedId}`));
        if (mappedUserSnap.exists()) {
          targetDeviceId = mappedId;
          userSnap = mappedUserSnap;
          await persistDeviceId(targetDeviceId);
        }
      }
    }

    const ts = nowMs();
    const userRef = ref(this.db, `users/${targetDeviceId}`);

    if (!userSnap.exists()) {
      const username = generateRandomUsername(APP_CONFIG.userIdPrefix);
      const newUser = {
        deviceId: targetDeviceId,
        username,
        nickname: '',
        credits: 0,
        totalAdded: 0,
        totalSubtracted: 0,
        txCount: 0,
        deviceType: identity.deviceType,
        os: identity.os,
        browser: identity.browser,
        deviceLabel: identity.deviceLabel,
        fpHash: identity.fpHash,
        createdAt: ts,
        lastSeen: ts,
        online: true
      };
      await set(userRef, newUser);
      if (identity.fpHash) {
        try {
          await set(ref(this.db, `fingerprints/${identity.fpHash}`), targetDeviceId);
        } catch {
          // Ignore if another tab already mapped this fingerprint
        }
      }
      onDisconnect(ref(this.db, `users/${targetDeviceId}/online`)).set(false);
      onDisconnect(ref(this.db, `users/${targetDeviceId}/lastSeen`)).set(ts);
      return newUser;
    }

    const existing = userSnap.val();
    await update(userRef, {
      deviceType: identity.deviceType,
      os: identity.os,
      browser: identity.browser,
      deviceLabel: identity.deviceLabel,
      fpHash: identity.fpHash || existing.fpHash || '',
      lastSeen: ts,
      online: true
    });
    if (identity.fpHash && existing.fpHash !== identity.fpHash) {
      try {
        await set(ref(this.db, `fingerprints/${identity.fpHash}`), targetDeviceId);
      } catch {
        // Ignore if fingerprint already mapped
      }
    }
    onDisconnect(ref(this.db, `users/${targetDeviceId}/online`)).set(false);
    return { ...existing, lastSeen: ts, online: true };
  }

  async updateUserPresence(deviceId, online) {
    const { ref, update } = this.fbDbMod;
    await update(ref(this.db, `users/${deviceId}`), {
      online: Boolean(online),
      lastSeen: nowMs()
    });
  }

  subscribeUser(deviceId, callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, `users/${deviceId}`), (snap) => {
      callback(snap.exists() ? snap.val() : null);
    });
  }

  subscribeDeviceTransactions(deviceId, callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, `transactions/${deviceId}`), (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      callback(list);
    });
  }

  subscribeAllUsers(callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, 'users'), (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
      callback(list);
    });
  }

  subscribeAllTransactions(callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, 'transactions'), (snap) => {
      const root = snap.val() || {};
      const all = [];
      for (const devTxMap of Object.values(root)) {
        for (const tx of Object.values(devTxMap || {})) {
          all.push(tx);
        }
      }
      all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      callback(all);
    });
  }

  subscribeAdminSession(callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, 'adminSession'), (snap) => {
      callback(snap.exists() ? snap.val() : null);
    });
  }

  async getAdminSession() {
    const { ref, get } = this.fbDbMod;
    const snap = await get(ref(this.db, 'adminSession'));
    return snap.exists() ? snap.val() : null;
  }

  async claimAdminSession({ username, deviceId, deviceLabel, os, browser, force = false }) {
    const { ref, runTransaction, onDisconnect } = this.fbDbMod;
    const sessionRef = ref(this.db, 'adminSession');
    let blockedBy = null;

    const result = await runTransaction(sessionRef, (current) => {
      const isStale =
        current &&
        nowMs() - Number(current.lastHeartbeat || current.lockedAt || 0) > ADMIN_OFFLINE_TTL_MS;
      if (current && current.active && !isStale && current.deviceId !== deviceId && !force) {
        blockedBy = current;
        return; // abort transaction
      }
      const ts = nowMs();
      return {
        active: true,
        username,
        deviceId,
        deviceLabel,
        os,
        browser,
        lockedAt: current && current.deviceId === deviceId && !isStale ? current.lockedAt : ts,
        lastHeartbeat: ts
      };
    });

    if (!result.committed) {
      return {
        ok: false,
        reason: 'LOCKED_OTHER_DEVICE',
        lockedBy: blockedBy || result.snapshot.val()
      };
    }

    // ถ้าแอดมินออฟไลน์ / ปิดแท็บ / เน็ตหลุด ให้ Firebase ลบ adminSession อัตโนมัติทันที
    try {
      await onDisconnect(sessionRef).remove();
    } catch {
      // Ignore
    }

    return { ok: true, session: result.snapshot.val() };
  }

  async heartbeatAdminSession(deviceId) {
    const { ref, get, update, onDisconnect } = this.fbDbMod;
    const sessionRef = ref(this.db, 'adminSession');
    const snap = await get(sessionRef);
    const cur = snap.val();
    if (cur && cur.active && cur.deviceId === deviceId) {
      await update(sessionRef, { lastHeartbeat: nowMs() });
      try {
        await onDisconnect(sessionRef).remove();
      } catch {
        // Ignore
      }
      return true;
    }
    return false;
  }

  async releaseAdminSession(deviceId) {
    const { ref, get, remove, onDisconnect } = this.fbDbMod;
    const sessionRef = ref(this.db, 'adminSession');
    try {
      await onDisconnect(sessionRef).cancel();
    } catch {
      // Ignore
    }
    try {
      const snap = await get(sessionRef);
      const cur = snap.val();
      if (!cur || cur.deviceId === deviceId) {
        await remove(sessionRef);
      }
    } catch {
      // Ignore if already signed out
    }
    await this.signOutFirebaseAdminIfEnabled();
  }

  async adjustCredits({ deviceId, type, amount, note, adminUser }) {
    const { ref, runTransaction, set } = this.fbDbMod;
    const numericAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error('กรุณาระบุจำนวนเครดิตที่มากกว่า 0');
    }

    const userRef = ref(this.db, `users/${deviceId}`);
    let txMeta = null;
    let errorMsg = null;

    const res = await runTransaction(userRef, (user) => {
      if (!user) {
        errorMsg = 'ไม่พบผู้ใช้งาน/เครื่องนี้ในระบบ';
        return;
      }
      const before = Number(user.credits || 0);
      let after = before;
      if (type === 'add') {
        after = Math.round((before + numericAmount) * 100) / 100;
        user.totalAdded = Math.round((Number(user.totalAdded || 0) + numericAmount) * 100) / 100;
      } else if (type === 'subtract') {
        if (numericAmount > before) {
          errorMsg = `เครดิตคงเหลือไม่พอ (คงเหลือ ${before.toLocaleString('th-TH')})`;
          return;
        }
        after = Math.round((before - numericAmount) * 100) / 100;
        user.totalSubtracted = Math.round((Number(user.totalSubtracted || 0) + numericAmount) * 100) / 100;
      } else {
        errorMsg = 'ประเภทรายการไม่ถูกต้อง';
        return;
      }
      user.credits = after;
      user.txCount = Number(user.txCount || 0) + 1;
      txMeta = { username: user.username, before, after };
      return user;
    });

    if (!res.committed) {
      throw new Error(errorMsg || 'ไม่สามารถอัพเดทเครดิตได้ กรุณาลองใหม่');
    }

    const txId = makeTxId();
    const txRecord = {
      id: txId,
      deviceId,
      username: txMeta.username,
      type,
      source: 'admin',
      amount: numericAmount,
      before: txMeta.before,
      after: txMeta.after,
      note: (note || '').trim() || (type === 'add' ? 'แอดมินเพิ่มเครดิต' : 'แอดมินลดเครดิต'),
      adminUser: adminUser || APP_CONFIG.admin.username,
      timestamp: nowMs()
    };

    await set(ref(this.db, `transactions/${deviceId}/${txId}`), txRecord);
    return { user: res.snapshot.val(), tx: txRecord };
  }

  async setPlayerName(deviceId, playerName) {
    const clean = String(playerName || '').trim().slice(0, 30);
    if (!clean) throw new Error('กรุณากรอกชื่อผู้เล่น');
    const { ref, update } = this.fbDbMod;
    await update(ref(this.db, `users/${deviceId}`), {
      playerName: clean,
      lastSeen: nowMs()
    });
  }

  async settleGameRound({ deviceId, totalBet, totalPayout, summaryNote }) {
    const { ref, runTransaction, set } = this.fbDbMod;
    const bet = Math.round(Number(totalBet) * 100) / 100;
    const payout = Math.round(Number(totalPayout) * 100) / 100;
    if (!Number.isFinite(bet) || bet <= 0) throw new Error('ยอดเดิมพันไม่ถูกต้อง');

    const userRef = ref(this.db, `users/${deviceId}`);
    let txMeta = null;
    let errorMsg = null;

    const res = await runTransaction(userRef, (user) => {
      if (!user) {
        errorMsg = 'ไม่พบผู้ใช้งาน';
        return;
      }
      const before = Number(user.credits || 0);
      if (bet > before) {
        errorMsg = 'เครดิตคงเหลือไม่พอสำหรับเดิมพันนี้';
        return;
      }
      const net = Math.round((payout - bet) * 100) / 100;
      const after = Math.max(0, Math.round((before + net) * 100) / 100);
      user.credits = after;
      if (net > 0) {
        user.totalAdded = Math.round((Number(user.totalAdded || 0) + net) * 100) / 100;
      } else if (net < 0) {
        user.totalSubtracted = Math.round((Number(user.totalSubtracted || 0) + Math.abs(net)) * 100) / 100;
      }
      user.txCount = Number(user.txCount || 0) + 1;
      user.lastSeen = nowMs();
      txMeta = { username: user.username, before, after, net };
      return user;
    });

    if (!res.committed) {
      throw new Error(errorMsg || 'ไม่สามารถบันทึกผลเกมได้');
    }

    const txId = makeTxId();
    const txRecord = {
      id: txId,
      deviceId,
      username: txMeta.username,
      type: txMeta.net >= 0 ? 'add' : 'subtract',
      source: 'game',
      amount: Math.abs(txMeta.net),
      bet,
      payout,
      before: txMeta.before,
      after: txMeta.after,
      note: summaryNote || 'เล่นเกมไฮโล',
      timestamp: nowMs()
    };

    try {
      await set(ref(this.db, `transactions/${deviceId}/${txId}`), txRecord);
    } catch {
      // Do not fail round if history write rejected by older rules
    }
    return { user: res.snapshot.val(), tx: txRecord, net: txMeta.net };
  }

  async updateUserNickname(deviceId, nickname) {
    const { ref, update } = this.fbDbMod;
    await update(ref(this.db, `users/${deviceId}`), {
      nickname: String(nickname || '').trim().slice(0, 40)
    });
  }

  async deleteDeviceAndHistory(deviceId) {
    const { ref, get, remove } = this.fbDbMod;
    const snap = await get(ref(this.db, `users/${deviceId}`));
    const user = snap.val();
    if (user && user.fpHash) {
      const fpRef = ref(this.db, `fingerprints/${user.fpHash}`);
      const fpSnap = await get(fpRef);
      if (fpSnap.exists() && fpSnap.val() === deviceId) {
        await remove(fpRef);
      }
    }
    await remove(ref(this.db, `users/${deviceId}`));
    await remove(ref(this.db, `transactions/${deviceId}`));
  }

  subscribeServerTimeOffset(callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, '.info/serverTimeOffset'), (snap) => {
      callback(Number(snap.val() || 0));
    });
  }

  async commitHiLoRound(roundId, roundData) {
    const { ref, runTransaction } = this.fbDbMod;
    const roundRef = ref(this.db, `hiloRounds/${roundId}`);
    const res = await runTransaction(roundRef, (current) => {
      if (current) return; // Keep first authoritative roll
      return roundData;
    });
    return res.snapshot.val() || roundData;
  }

  subscribeHiLoRounds(limit, callback) {
    const { ref, query, orderByKey, limitToLast, onValue } = this.fbDbMod;
    const q = query(ref(this.db, 'hiloRounds'), orderByKey(), limitToLast(limit));
    return onValue(q, (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val).sort((a, b) => Number(b.roundId || 0) - Number(a.roundId || 0));
      callback(list);
    });
  }

  async setHiLoRoundBet(roundId, deviceId, bets) {
    const { ref, set, remove } = this.fbDbMod;
    const betRef = ref(this.db, `hiloBets/${roundId}/${deviceId}`);
    const hasBets = bets && Object.values(bets).some((v) => Number(v) > 0);
    try {
      if (hasBets) {
        await set(betRef, bets);
      } else {
        await remove(betRef);
      }
    } catch {
      // Ignore if rules not yet updated
    }
  }

  async getHiLoRoundBets(roundId) {
    const { ref, get } = this.fbDbMod;
    try {
      const snap = await get(ref(this.db, `hiloBets/${roundId}`));
      return snap.exists() ? snap.val() : {};
    } catch {
      return {};
    }
  }

  subscribeHiLoConfig(callback) {
    const { ref, onValue } = this.fbDbMod;
    return onValue(ref(this.db, 'hiloConfig'), (snap) => {
      callback(snap.exists() ? snap.val() : { mode: 'balanced', lockStrength: 70 });
    });
  }

  async updateHiLoConfig(config) {
    const { ref, set } = this.fbDbMod;
    const clean = {
      mode: config.mode || 'balanced',
      lockStrength: Math.max(0, Math.min(95, Number(config.lockStrength ?? 70)))
    };
    await set(ref(this.db, 'hiloConfig'), clean);
    return clean;
  }

  async commitRouletteRound(roundId, roundData) {
    const { ref, runTransaction } = this.fbDbMod;
    const roundRef = ref(this.db, `rouletteRounds/${roundId}`);
    const res = await runTransaction(roundRef, (current) => {
      if (current) return;
      return roundData;
    });
    return res.snapshot.val() || roundData;
  }

  subscribeRouletteRounds(limit, callback) {
    const { ref, query, orderByKey, limitToLast, onValue } = this.fbDbMod;
    const q = query(ref(this.db, 'rouletteRounds'), orderByKey(), limitToLast(limit));
    return onValue(q, (snap) => {
      const val = snap.val() || {};
      const list = Object.values(val).sort((a, b) => Number(b.roundId || 0) - Number(a.roundId || 0));
      callback(list);
    });
  }

  async setRouletteRoundBet(roundId, deviceId, bets) {
    const { ref, set, remove } = this.fbDbMod;
    const betRef = ref(this.db, `rouletteBets/${roundId}/${deviceId}`);
    const hasBets = bets && Object.values(bets).some((v) => Number(v) > 0);
    try {
      if (hasBets) {
        await set(betRef, bets);
      } else {
        await remove(betRef);
      }
    } catch {
      // Ignore if rules not yet updated
    }
  }

  async getRouletteRoundBets(roundId) {
    const { ref, get } = this.fbDbMod;
    try {
      const snap = await get(ref(this.db, `rouletteBets/${roundId}`));
      return snap.exists() ? snap.val() : {};
    } catch {
      return {};
    }
  }
}

/* ==========================================================================
   SHARED HELPERS & SINGLETON FACTORY
   ========================================================================== */

let storePromise = null;

export function getStore() {
  if (!storePromise) {
    storePromise = (async () => {
      if (isFirebaseConfigured()) {
        const fbStore = new FirebaseRealtimeStore();
        return fbStore.init();
      }
      const localStore = new LocalRealtimeStore();
      return localStore.init();
    })();
  }
  return storePromise;
}

export async function verifyAdminCredentials(username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) return false;
  if (cleanUser !== APP_CONFIG.admin.username) return false;
  const hash = await sha256Hex(cleanPass);
  return hash === APP_CONFIG.admin.passwordHash;
}

export function getDisplayName(user) {
  if (!user) return '-';
  return (user.playerName || user.nickname || user.username || '-').trim();
}

export function isAdminSessionActive(session) {
  if (!session || !session.active) return false;
  return nowMs() - Number(session.lastHeartbeat || session.lockedAt || 0) <= ADMIN_OFFLINE_TTL_MS;
}

export function isUserOnline(user) {
  if (!user) return false;
  if (!user.online) return false;
  return nowMs() - Number(user.lastSeen || 0) < ONLINE_TTL_MS;
}

export function formatNumber(n) {
  const num = Number(n || 0);
  const hasDecimals = Math.abs(num % 1) > 0.0001;
  return num.toLocaleString('th-TH', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2
  });
}

export function formatDateTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString('th-TH', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return String(ts);
  }
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
