/**
 * ระบบล็อคเครื่อง (Device Lock) สำหรับทั้ง PC และ Mobile
 * ใช้การเก็บร่วมกัน 3 ชั้น (localStorage + IndexedDB + Cookie)
 * พร้อม Device Fingerprint Hash (ทนต่อการหมุนจอ และกู้คืน User เดิมได้แม้ล้างแคช)
 */

const LS_KEY = 'dpn_device_lock_v1';
const COOKIE_KEY = 'dpn_device_id';
const IDB_NAME = 'DekPaNanLockDB';
const IDB_STORE = 'device_identity';

/**
 * Pure-JS SHA-256 fallback (ใช้กรณีรันผ่าน HTTP LAN ที่ไม่มี crypto.subtle)
 */
function sha256Fallback(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = ascii.length * 8;
  let hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};

  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0, 8);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export async function sha256Hex(text) {
  const input = String(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const data = new TextEncoder().encode(input);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  // UTF-8 encode for fallback
  const utf8 = unescape(encodeURIComponent(input));
  return sha256Fallback(utf8);
}

export function detectDeviceInfo() {
  const ua = navigator.userAgent || '';
  const platform =
    (navigator.userAgentData && navigator.userAgentData.platform) ||
    navigator.platform ||
    '';

  const isIPad =
    /iPad/i.test(ua) ||
    (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isMobileUA = /Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isMobile = isIPhone || isIPad || isAndroid || isMobileUA;

  let os = 'Unknown OS';
  if (isIPhone || isIPad) os = isIPad ? 'iPadOS' : 'iOS';
  else if (isAndroid) os = 'Android';
  else if (/Win/i.test(platform) || /Windows/i.test(ua)) os = 'Windows';
  else if (/Mac/i.test(platform) || /Mac OS/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(platform) || /Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Line\//i.test(ua)) browser = 'LINE';
  else if (/FBAN|FBAV/i.test(ua)) browser = 'Facebook';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/CriOS/i.test(ua)) browser = 'Chrome iOS';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const deviceType = isMobile ? 'mobile' : 'pc';
  const typeLabel = isMobile ? 'Mobile' : 'PC';
  const sw = Math.min(screen.width || 0, screen.height || 0);
  const sh = Math.max(screen.width || 0, screen.height || 0);

  return {
    deviceType,
    typeLabel,
    os,
    browser,
    screenNorm: `${sw}x${sh}`,
    deviceLabel: `${typeLabel} · ${os} (${browser})`
  };
}

function getWebGLSignature() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return 'no-webgl';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (!debugInfo) return 'webgl-basic';
    const vendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || '';
    const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '';
    return `${vendor}|${renderer}`;
  } catch {
    return 'webgl-err';
  }
}

function getCanvasSignature() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-2d';
    ctx.textBaseline = 'top';
    ctx.font = '14px Arial, sans-serif';
    ctx.fillStyle = '#10b981';
    ctx.fillRect(8, 6, 60, 22);
    ctx.fillStyle = '#0b0f14';
    ctx.fillText('DPN-LOCK-v1', 12, 10);
    return canvas.toDataURL().slice(-80);
  } catch {
    return 'canvas-err';
  }
}

export async function computeDeviceFingerprint() {
  const info = detectDeviceInfo();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const raw = [
    info.deviceType,
    info.os,
    info.screenNorm,
    screen.colorDepth || 0,
    Math.round((window.devicePixelRatio || 1) * 100),
    navigator.hardwareConcurrency || 0,
    navigator.deviceMemory || 0,
    navigator.maxTouchPoints || 0,
    navigator.language || '',
    tz,
    getWebGLSignature(),
    getCanvasSignature()
  ].join('||');

  const fullHash = await sha256Hex(raw);
  return fullHash.slice(0, 24);
}

/* ---------- 3-Layer Storage Helpers ---------- */

function readCookie(name) {
  try {
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith(name + '='));
    return match ? decodeURIComponent(match.split('=')[1]) : null;
  } catch {
    return null;
  }
}

function writeCookie(name, value) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=315360000; path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function openIDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIDB(key) {
  const db = await openIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIDB(key, value) {
  const db = await openIDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function readLocal(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore
  }
}

function randomChars(length) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateRandomUsername(prefix = 'USR') {
  return `${prefix}-${randomChars(6)}`;
}

/**
 * บันทึก Device ID ลงครบทั้ง 3 ชั้น เพื่อล็อคเครื่องไม่ให้หลุดง่าย
 */
export async function persistDeviceId(deviceId) {
  writeLocal(LS_KEY, deviceId);
  writeCookie(COOKIE_KEY, deviceId);
  await writeIDB('deviceId', deviceId);
}

/**
 * อ่านหรือสร้างตัวตนประจำเครื่อง (ล็อคถาวรต่อเครื่อง PC/Mobile)
 */
export async function getOrCreateDeviceIdentity() {
  const deviceInfo = detectDeviceInfo();
  const fpHash = await computeDeviceFingerprint();

  const fromLS = readLocal(LS_KEY);
  const fromIDB = await readIDB('deviceId');
  const fromCookie = readCookie(COOKIE_KEY);

  let deviceId = fromLS || fromIDB || fromCookie;
  const isRestoredFromStorage = Boolean(deviceId);

  if (!deviceId) {
    deviceId = `DEV-${fpHash.slice(0, 8).toUpperCase()}-${randomChars(6)}`;
  }

  // ซ่อมแซมและบันทึกให้ครบทั้ง 3 ชั้นเสมอ
  await persistDeviceId(deviceId);

  return {
    deviceId,
    fpHash,
    isRestoredFromStorage,
    ...deviceInfo
  };
}
