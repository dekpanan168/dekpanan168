/**
 * เกมไฮโลไทยแบบเรียลไทม์ลูปอัตโนมัติ (Multiplayer Synchronized Loop)
 * - ทุกคนบนมือถือ/PC เห็นเวลานับถอยหลัง เขย่า และผลลูกเต๋าเดียวกันพร้อมกันแบบเรียลไทม์
 * - เล่นวนเป็นลูปอัตโนมัติ ไม่ต้องรอคนลงเดิมพัน
 * - อนิเมชั่นเขย่าจาน + ลูกเต๋าเด้งกระดอนหลายจังหวะพร้อมเงาและเสียงกระทบจาน
 * - สถิติไฮโล (สูง/ต่ำ/11/ตอง, หน้าเต๋าออกบ่อย 1–6) และประวัติผลย้อนหลังร่วมกัน
 */

import { formatNumber } from './store.js';

export const ROUND_MS = 24_000;   // 1 รอบ = 24 วินาที
export const BET_END_MS = 15_000; // 0–15 วิ: เปิดรับเดิมพัน
export const SHAKE_END_MS = 18_200; // 15–18.2 วิ: ปิดรับ + เขย่าจาน
// 18.2–24 วิ: เปิดฝา ลูกเด้ง ประกาศผล เคลียร์เครดิต

const SETTLED_STORAGE_KEY = 'dpn_hilo_settled_rounds_v1';

/* ---------- Authentic 3x3 Pip Layouts for Dice Faces 1..6 ---------- */
const PIP_MAP = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8]
};

export function renderDieHtml(value, mini = false) {
  const pips = PIP_MAP[value] || PIP_MAP[1];
  const isRed = value === 1 || value === 4;
  const cells = [];
  for (let i = 0; i < 9; i++) {
    const active = pips.includes(i);
    const bigOne = value === 1 && i === 4 ? ' pip-one' : '';
    cells.push(
      `<span class="die-pip${active ? ' on' : ''}${isRed ? ' red' : ''}${bigOne}"></span>`
    );
  }
  return `<span class="die-face${mini ? ' mini' : ''}" data-val="${value}" aria-label="ลูกเต๋า ${value}">${cells.join('')}</span>`;
}

function fairRandomFloat() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

function fairRollDie() {
  return Math.floor(fairRandomFloat() * 6) + 1;
}

function fairPick(list) {
  return list[Math.floor(fairRandomFloat() * list.length)];
}

/**
 * รวมยอดเดิมพันของผู้เล่นทุกคนในรอบเดียวกัน
 */
export function aggregateRoundBets(betsByDevice) {
  const totals = {};
  if (!betsByDevice || typeof betsByDevice !== 'object') return totals;
  for (const playerBets of Object.values(betsByDevice)) {
    if (!playerBets || typeof playerBets !== 'object') continue;
    for (const [spot, amt] of Object.entries(playerBets)) {
      const n = Number(amt || 0);
      if (n > 0) {
        totals[spot] = Math.round((Number(totals[spot] || 0) + n) * 100) / 100;
      }
    }
  }
  return totals;
}

/**
 * สุ่มลูกเต๋าแบบระบบล็อคสมดุล (House Edge / Anti-Win-Streak)
 * - ประเมินผลลัพธ์ที่เป็นไปได้ทั้ง 216 รูปแบบเทียบกับยอดเดิมพันรวมของโต๊ะ
 * - คุมโอกาสไม่ให้ผู้เล่นชนะบ่อยเกินไปตามค่า lockStrength (0–95%)
 * - ยังคงกระจายหน้าลูกเต๋าอย่างเป็นธรรมชาติ ไม่ให้ผลออกซ้ำเดิมผิดสังเกต
 */
export function pickBalancedDice(tableBets, config = {}, recentRounds = []) {
  const mode = config.mode || 'balanced';
  const baseStrength =
    mode === 'fair'
      ? 0
      : Math.max(0, Math.min(95, Number(config.lockStrength ?? 70)));

  const totalBet = Object.values(tableBets || {}).reduce((s, v) => s + Number(v || 0), 0);
  if (totalBet <= 0 || baseStrength <= 0) {
    return [fairRollDie(), fairRollDie(), fairRollDie()];
  }

  // เพิ่มแรงล็อคเล็กน้อยหากรอบก่อนหน้าผู้เล่นเพิ่งชนะติดต่อกัน
  let effectiveProb = baseStrength / 100;
  if (recentRounds.length > 0 && recentRounds[0] && recentRounds[0].houseLost) {
    effectiveProb = Math.min(0.96, effectiveProb + 0.14);
  }

  if (fairRandomFloat() >= effectiveProb) {
    return [fairRollDie(), fairRollDie(), fairRollDie()];
  }

  const lastSum = recentRounds.length > 0 ? Number(recentRounds[0].sum) : null;
  const allOutcomes = [];
  let minPayout = Infinity;

  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= 6; b++) {
      for (let c = 1; c <= 6; c++) {
        const dice = [a, b, c];
        const ev = evaluateHiLo(dice, tableBets);
        if (ev.totalPayout < minPayout) minPayout = ev.totalPayout;
        allOutcomes.push({ dice, sum: ev.sum, payout: ev.totalPayout });
      }
    }
  }

  // เลือกกลุ่มที่โต๊ะได้กำไร (payout < totalBet)
  let pool = allOutcomes.filter((o) => o.payout < totalBet);
  if (pool.length === 0) {
    // กรณีผู้เล่นดักแทงทุกช่อง ให้เลือกกลุ่มที่จ่ายน้อยที่สุด
    pool = allOutcomes.filter((o) => o.payout === minPayout);
  } else if (baseStrength >= 80) {
    // โหมดล็อคเข้ม: เน้นกลุ่มที่จ่ายต่ำสุด 40% แรกของกลุ่มที่โต๊ะชนะ
    pool.sort((x, y) => x.payout - y.payout);
    pool = pool.slice(0, Math.max(6, Math.ceil(pool.length * 0.45)));
  }

  // หลีกเลี่ยงผลรวมซ้ำกับรอบก่อนหน้าทันทีถ้ายังมีตัวเลือกอื่น เพื่อให้สถิติดูเป็นธรรมชาติ
  if (lastSum !== null) {
    const varied = pool.filter((o) => o.sum !== lastSum);
    if (varied.length >= 6) pool = varied;
  }

  return fairPick(pool).dice;
}

/**
 * สร้างค่าตำแหน่ง/องศาการเด้งของลูกเต๋าแบบ deterministic ต่อ roundId
 * เพื่อให้ลูกเต๋าวางกระจายอย่างเป็นธรรมชาติและทุกเครื่องเห็นมุมเดียวกัน
 */
function seededJitter(seed, index) {
  const x = Math.sin(seed * 9301 + index * 49297 + 233) * 10000;
  return x - Math.floor(x);
}

/* ---------- Web Audio Sound Synthesizer ---------- */
class HiLoSound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  _ensure() {
    if (!this.enabled) return null;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  chip() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  tick() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  _ceramicHit(t, freqBase = 1600, vol = 0.22) {
    const ctx = this._ensure();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * 0.032);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.3));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freqBase + Math.random() * 750, t);
    filter.Q.setValueAtTime(3.6, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
  }

  shakeRattle() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hits = [
      0.04, 0.14, 0.23, 0.34, 0.45, 0.56, 0.68, 0.79, 0.91, 1.03,
      1.16, 1.29, 1.41, 1.54, 1.68, 1.82, 1.98, 2.15
    ];
    for (const offset of hits) {
      this._ceramicHit(now + offset, 1350, 0.22);
    }
  }

  diceBounce() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 3 dice hitting plate, then smaller secondary bounces
    this._ceramicHit(now + 0.26, 1900, 0.26);
    this._ceramicHit(now + 0.31, 2100, 0.24);
    this._ceramicHit(now + 0.37, 1750, 0.22);
    this._ceramicHit(now + 0.50, 2250, 0.14);
    this._ceramicHit(now + 0.57, 2000, 0.11);
    this._ceramicHit(now + 0.68, 2400, 0.07);
  }

  lidOpen() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  win() {
    const ctx = this._ensure();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = ctx.currentTime + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  lose() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.18);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}

/* ---------- Payout & Round Metadata Evaluation ---------- */
export function evaluateHiLo(dice, bets = {}) {
  const sum = dice[0] + dice[1] + dice[2];
  const isTriple = dice[0] === dice[1] && dice[1] === dice[2];
  const is11 = sum === 11;
  const isLow = sum >= 3 && sum <= 10;
  const isHigh = sum >= 12 && sum <= 18;
  const isEven = sum % 2 === 0;
  const isOdd = sum % 2 === 1;

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const d of dice) counts[d]++;

  const winningSpots = new Set();
  if (isLow) winningSpots.add('low');
  if (is11) winningSpots.add('hilo11');
  if (isHigh) winningSpots.add('high');
  if (isEven) winningSpots.add('even');
  if (isOdd) winningSpots.add('odd');
  for (let n = 1; n <= 6; n++) {
    if (counts[n] > 0) winningSpots.add(`num_${n}`);
  }

  let totalBet = 0;
  let totalPayout = 0;

  for (const [spot, amount] of Object.entries(bets)) {
    const amt = Number(amount || 0);
    if (amt <= 0) continue;
    totalBet += amt;

    if (spot === 'low' && isLow) totalPayout += amt * 2;
    else if (spot === 'high' && isHigh) totalPayout += amt * 2;
    else if (spot === 'hilo11' && is11) totalPayout += amt * 6;
    else if (spot === 'even' && isEven) totalPayout += amt * 2;
    else if (spot === 'odd' && isOdd) totalPayout += amt * 2;
    else if (spot.startsWith('num_')) {
      const n = Number(spot.slice(4));
      const matchCount = counts[n] || 0;
      if (matchCount > 0) {
        totalPayout += amt * (matchCount + 1);
      }
    }
  }

  totalBet = Math.round(totalBet * 100) / 100;
  totalPayout = Math.round(totalPayout * 100) / 100;
  const net = Math.round((totalPayout - totalBet) * 100) / 100;

  let label = is11 ? '11 ไฮโล' : isHigh ? 'สูง' : 'ต่ำ';
  if (isTriple) label = `ตอง ${dice[0]}`;

  return {
    dice,
    sum,
    isTriple,
    is11,
    isLow,
    isHigh,
    isEven,
    isOdd,
    label,
    winningSpots,
    totalBet,
    totalPayout,
    net
  };
}

export function computeHiLoStats(rounds) {
  const total = rounds.length;
  let low = 0;
  let high = 0;
  let hilo11 = 0;
  let triple = 0;
  const faceCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };

  for (const r of rounds) {
    const dice = Array.isArray(r.dice) ? r.dice : [1, 1, 1];
    const sum = Number(r.sum || dice[0] + dice[1] + dice[2]);
    if (sum === 11) hilo11++;
    else if (sum >= 12) high++;
    else low++;
    if (dice[0] === dice[1] && dice[1] === dice[2]) triple++;
    for (const d of dice) {
      if (faceCounts[d] !== undefined) faceCounts[d]++;
    }
  }

  const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const maxFaceCount = Math.max(1, ...Object.values(faceCounts));

  return {
    total,
    low,
    high,
    hilo11,
    triple,
    lowPct: pct(low),
    highPct: pct(high),
    hilo11Pct: pct(hilo11),
    faceCounts,
    maxFaceCount
  };
}

function loadSettledRounds() {
  try {
    const raw = sessionStorage.getItem(SETTLED_STORAGE_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {
    // Ignore
  }
  return new Set();
}

function saveSettledRound(set, roundId) {
  set.add(String(roundId));
  try {
    const arr = Array.from(set).slice(-40);
    sessionStorage.setItem(SETTLED_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore
  }
}

/* ---------- Real-Time Multiplayer Loop Game Controller ---------- */
export function initHiLoGame({ store, deviceId, getBalance, onSettleRound, showToast }) {
  const sound = new HiLoSound();

  const els = {
    roundCode: document.getElementById('hiloRoundCode'),
    phaseBadge: document.getElementById('hiloPhaseBadge'),
    timerNum: document.getElementById('hiloTimerNum'),
    timerFill: document.getElementById('hiloTimerFill'),
    bowlRig: document.getElementById('hiloBowlRig'),
    bowlLid: document.getElementById('hiloLid'),
    diceRow: document.getElementById('hiloDiceRow'),
    resultBanner: document.getElementById('hiloResultBanner'),
    recentStrip: document.getElementById('hiloRecentStrip'),
    soundBtn: document.getElementById('hiloSoundBtn'),
    soundLabel: document.getElementById('hiloSoundLabel'),
    betTotalText: document.getElementById('hiloBetTotal'),
    clearBtn: document.getElementById('hiloClearBtn'),
    rebetBtn: document.getElementById('hiloRebetBtn'),
    boardWrap: document.getElementById('hiloBoard'),
    chipBtns: Array.from(document.querySelectorAll('[data-chip]')),
    betSpots: Array.from(document.querySelectorAll('[data-bet-spot]')),

    // Statistics & Shared History Elements
    statsTotalRounds: document.getElementById('hiloStatsTotalRounds'),
    statLowPct: document.getElementById('statLowPct'),
    stat11Pct: document.getElementById('stat11Pct'),
    statHighPct: document.getElementById('statHighPct'),
    statTripleCount: document.getElementById('statTripleCount'),
    ratioBarLow: document.getElementById('ratioBarLow'),
    ratioBar11: document.getElementById('ratioBar11'),
    ratioBarHigh: document.getElementById('ratioBarHigh'),
    faceStatsGrid: document.getElementById('hiloFaceStatsGrid'),
    roundHistoryList: document.getElementById('hiloRoundHistoryList')
  };

  let serverTimeOffset = 0;
  let selectedChip = 10;
  let currentRoundId = null;
  let currentPhase = null; // 'betting' | 'shaking' | 'result'
  let currentBets = {};    // Active bets for currentRoundId
  let lockedBets = {};     // Locked bets once shaking starts
  let lastBets = {};       // Previous round bets for 1-tap Rebet
  let committedRounds = new Map(); // roundId -> roundData from Firebase/Local
  let sharedRoundsList = [];
  let hiloConfig = { mode: 'balanced', lockStrength: 70 };
  let settledRounds = loadSettledRounds();
  let lastCountdownSec = null;
  let revealedRoundId = null;
  let pendingCommitRoundId = null;

  // Render mini dice inside 1..6 betting spots
  for (const spot of els.betSpots) {
    const key = spot.dataset.betSpot;
    if (key && key.startsWith('num_')) {
      const n = Number(key.slice(4));
      const slot = spot.querySelector('.spot-die-icon');
      if (slot) slot.innerHTML = renderDieHtml(n, true);
    }
  }

  function serverNow() {
    return Date.now() + serverTimeOffset;
  }

  function formatRoundNo(roundId) {
    return `#${String(roundId).slice(-4)}`;
  }

  function renderDice(dice, roundId, animateBounce = false) {
    els.diceRow.innerHTML = dice
      .map((v, i) => {
        const j1 = seededJitter(roundId || 1, i * 3 + 1);
        const j2 = seededJitter(roundId || 1, i * 3 + 2);
        const j3 = seededJitter(roundId || 1, i * 3 + 3);
        const rot = Math.round((j1 - 0.5) * 26); // -13deg .. +13deg natural resting angle
        const ty = Math.round((j2 - 0.5) * 12);  // -6px .. +6px organic plate scatter
        const tx = Math.round((j3 - 0.5) * 8);
        const spinDir = i === 1 ? -1 : 1;
        return `
          <div class="hilo-die-unit${animateBounce ? ' die-bounce' : ''}"
               style="--i:${i}; --rot:${rot}deg; --tx:${tx}px; --ty:${ty}px; --spin:${spinDir * (290 + i * 70)}deg;">
            <div class="hilo-die-shadow"></div>
            <div class="hilo-die-body">${renderDieHtml(v)}</div>
          </div>
        `;
      })
      .join('');
  }

  function getTotalBet(betMap = currentBets) {
    return Math.round(
      Object.values(betMap).reduce((s, v) => s + Number(v || 0), 0) * 100
    ) / 100;
  }

  function clearWinningHighlights() {
    for (const spot of els.betSpots) {
      spot.classList.remove('win-hit');
    }
  }

  function renderBets() {
    const activeMap = currentPhase === 'betting' ? currentBets : lockedBets;
    const total = getTotalBet(activeMap);
    const isLocked = currentPhase !== 'betting';

    els.betTotalText.textContent = formatNumber(total);
    els.clearBtn.disabled = isLocked || total <= 0;
    els.rebetBtn.disabled = isLocked || Object.keys(lastBets).length === 0;
    els.boardWrap.classList.toggle('board-locked', isLocked);

    for (const spot of els.betSpots) {
      const key = spot.dataset.betSpot;
      const amt = Number(activeMap[key] || 0);
      let chipEl = spot.querySelector('.spot-chip');
      if (amt > 0) {
        spot.classList.add('has-bet');
        if (!chipEl) {
          chipEl = document.createElement('span');
          chipEl.className = 'spot-chip tabular-nums';
          spot.appendChild(chipEl);
        }
        chipEl.textContent = formatNumber(amt);
      } else {
        spot.classList.remove('has-bet');
        if (chipEl) chipEl.remove();
      }
    }
  }

  function renderStatsAndHistory() {
    // Only show completed rounds (hide the active round while it's still in shaking before reveal)
    const visibleRounds = sharedRoundsList.filter((r) => {
      if (Number(r.roundId) === currentRoundId && currentPhase !== 'result') return false;
      return true;
    });

    // 1. Compact Recent Strip (top 10)
    if (visibleRounds.length === 0) {
      els.recentStrip.innerHTML = '<span class="text-muted" style="font-size: 12px;">กำลังรอผลรอบแรก...</span>';
    } else {
      els.recentStrip.innerHTML = visibleRounds
        .slice(0, 10)
        .map((r) => {
          const sum = Number(r.sum);
          const is11 = sum === 11;
          const isHigh = sum >= 12;
          const cls = is11 ? 'r-11' : isHigh ? 'r-high' : 'r-low';
          return `<span class="roll-pill ${cls} tabular-nums">${is11 ? '11' : isHigh ? 'สูง' : 'ต่ำ'} ${sum}</span>`;
        })
        .join('');
    }

    // 2. Statistics Panel
    const stats = computeHiLoStats(visibleRounds);
    els.statsTotalRounds.textContent = `สถิติจาก ${stats.total} รอบล่าสุด`;
    els.statLowPct.textContent = `${stats.lowPct}% (${stats.low})`;
    els.stat11Pct.textContent = `${stats.hilo11Pct}% (${stats.hilo11})`;
    els.statHighPct.textContent = `${stats.highPct}% (${stats.high})`;
    els.statTripleCount.textContent = `${stats.triple} ครั้ง`;

    els.ratioBarLow.style.width = `${stats.total ? (stats.low / stats.total) * 100 : 33.3}%`;
    els.ratioBar11.style.width = `${stats.total ? (stats.hilo11 / stats.total) * 100 : 33.4}%`;
    els.ratioBarHigh.style.width = `${stats.total ? (stats.high / stats.total) * 100 : 33.3}%`;

    // 3. Hot Dice Faces 1..6
    const maxVal = stats.maxFaceCount;
    els.faceStatsGrid.innerHTML = [1, 2, 3, 4, 5, 6]
      .map((n) => {
        const c = stats.faceCounts[n];
        const barPct = stats.total > 0 ? Math.round((c / maxVal) * 100) : 0;
        const isHot = stats.total >= 3 && c === maxVal && c > 0;
        return `
          <div class="face-stat-cell${isHot ? ' hot' : ''}">
            ${renderDieHtml(n, true)}
            <div class="face-stat-bar"><span style="width:${barPct}%"></span></div>
            <span class="face-stat-num tabular-nums">${c}</span>
          </div>
        `;
      })
      .join('');

    // 4. Shared Round History Table (Latest 20)
    if (visibleRounds.length === 0) {
      els.roundHistoryList.innerHTML = `
        <div class="empty-state" style="padding: 24px 16px;">
          <div class="empty-title">ยังไม่มีประวัติรอบไฮโล</div>
          <div class="empty-desc">รอบแรกจะบันทึกสถิติให้อัตโนมัติเมื่อเปิดฝา</div>
        </div>
      `;
      return;
    }

    els.roundHistoryList.innerHTML = visibleRounds
      .slice(0, 20)
      .map((r) => {
        const dice = Array.isArray(r.dice) ? r.dice : [1, 1, 1];
        const sum = Number(r.sum);
        const isTriple = dice[0] === dice[1] && dice[1] === dice[2];
        const is11 = sum === 11;
        const isHigh = sum >= 12;
        const cls = is11 ? 'r-11' : isHigh ? 'r-high' : 'r-low';
        const tagText = isTriple ? `ตอง ${dice[0]}` : is11 ? '11 ไฮโล' : isHigh ? 'สูง' : 'ต่ำ';
        return `
          <div class="round-hist-row">
            <span class="mono text-muted" style="font-size: 12px;">${formatRoundNo(r.roundId)}</span>
            <div class="round-hist-dice">${dice.map((d) => renderDieHtml(d, true)).join('')}</div>
            <div class="round-hist-meta">
              <span class="tabular-nums" style="font-weight: 500; font-size: 14px;">${sum}</span>
              <span class="roll-pill ${cls}">${tagText}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function ensureRoundCommitted(roundId) {
    if (committedRounds.has(roundId)) return committedRounds.get(roundId);
    if (pendingCommitRoundId === roundId) return null;
    pendingCommitRoundId = roundId;

    // อ่านยอดเดิมพันรวมของผู้เล่นทุกคนในรอบนี้ (รวมยอดของเครื่องนี้ด้วยเผื่อกำลังซิงค์)
    const betsByDevice = await store.getHiLoRoundBets(roundId);
    if (deviceId && Object.keys(lockedBets).length > 0) {
      betsByDevice[deviceId] = lockedBets;
    }
    const tableBets = aggregateRoundBets(betsByDevice);

    const dice = pickBalancedDice(tableBets, hiloConfig, sharedRoundsList);
    const meta = evaluateHiLo(dice, tableBets);
    const candidate = {
      roundId,
      dice,
      sum: meta.sum,
      label: meta.label,
      isTriple: meta.isTriple,
      is11: meta.is11,
      isLow: meta.isLow,
      isHigh: meta.isHigh,
      houseLost: meta.totalBet > 0 && meta.totalPayout > meta.totalBet,
      rolledAt: serverNow()
    };

    try {
      const authoritative = await store.commitHiLoRound(roundId, candidate);
      committedRounds.set(roundId, authoritative);
      return authoritative;
    } catch {
      // Fallback locally if offline/rules not yet updated
      committedRounds.set(roundId, candidate);
      return candidate;
    } finally {
      if (pendingCommitRoundId === roundId) pendingCommitRoundId = null;
    }
  }

  async function revealAndSettleRound(roundId, roundData) {
    if (!roundData || revealedRoundId === roundId) return;
    revealedRoundId = roundId;

    const dice = Array.isArray(roundData.dice) ? roundData.dice : [1, 1, 1];
    const betsToSettle = { ...lockedBets };
    const outcome = evaluateHiLo(dice, betsToSettle);

    // Trigger bouncing dice reveal + lid lift + ceramic bounce clatter
    els.bowlRig.classList.remove('shaking');
    renderDice(dice, roundId, true);
    els.bowlLid.classList.remove('lid-closed');
    els.bowlLid.classList.add('lid-open');
    sound.lidOpen();
    sound.diceBounce();

    clearWinningHighlights();
    for (const spot of els.betSpots) {
      if (outcome.winningSpots.has(spot.dataset.betSpot)) {
        spot.classList.add('win-hit');
      }
    }

    renderStatsAndHistory();

    // If player didn't bet this round, just show result cleanly
    if (outcome.totalBet <= 0) {
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent = `ออก ${outcome.label} · รวม ${outcome.sum} (ไม่ได้วางเดิมพันรอบนี้)`;
      return;
    }

    // Prevent double-settlement on reload
    if (settledRounds.has(String(roundId))) {
      return;
    }
    saveSettledRound(settledRounds, roundId);

    try {
      const summaryNote = `ไฮโล ${formatRoundNo(roundId)} [${dice.join('-')}] รวม ${outcome.sum} (${outcome.label})`;
      await onSettleRound({
        totalBet: outcome.totalBet,
        totalPayout: outcome.totalPayout,
        summaryNote
      });

      if (outcome.net > 0) {
        sound.win();
        els.resultBanner.className = 'hilo-result-banner win';
        els.resultBanner.textContent = `ออก ${outcome.label} (${outcome.sum}) · ชนะ +${formatNumber(outcome.net)} เครดิต`;
      } else if (outcome.net === 0) {
        sound.win();
        els.resultBanner.className = 'hilo-result-banner';
        els.resultBanner.textContent = `ออก ${outcome.label} (${outcome.sum}) · คืนทุน`;
      } else {
        sound.lose();
        els.resultBanner.className = 'hilo-result-banner lose';
        els.resultBanner.textContent = `ออก ${outcome.label} (${outcome.sum}) · เสีย ${formatNumber(Math.abs(outcome.net))} เครดิต`;
      }
    } catch (err) {
      els.resultBanner.className = 'hilo-result-banner lose';
      els.resultBanner.textContent = err.message || 'ไม่สามารถบันทึกผลได้';
      showToast(err.message || 'บันทึกผลไม่สำเร็จ', 'danger');
    }
  }

  function enterPhase(roundId, phase, elapsedMs) {
    const isNewRound = currentRoundId !== roundId;
    currentRoundId = roundId;
    currentPhase = phase;

    els.roundCode.textContent = `รอบ ${formatRoundNo(roundId)}`;

    if (phase === 'betting') {
      if (isNewRound) {
        currentBets = {};
        lockedBets = {};
        clearWinningHighlights();
      }
      els.bowlRig.classList.remove('shaking');
      els.bowlLid.classList.remove('lid-closed');
      els.bowlLid.classList.add('lid-open');
      els.phaseBadge.className = 'phase-badge phase-bet';
      els.phaseBadge.textContent = 'เปิดรับเดิมพัน';
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent = 'วางชิปได้เลย ระบบเขย่าอัตโนมัติเมื่อหมดเวลา';
      renderBets();
      renderStatsAndHistory();
      return;
    }

    if (phase === 'shaking') {
      // Lock player's current bets for this round
      if (Object.keys(currentBets).length > 0) {
        lockedBets = { ...currentBets };
        lastBets = { ...currentBets };
      } else if (isNewRound) {
        lockedBets = {};
      }
      clearWinningHighlights();
      renderBets();

      els.phaseBadge.className = 'phase-badge phase-shake';
      els.phaseBadge.textContent = 'กำลังเขย่า';
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent =
        getTotalBet(lockedBets) > 0
          ? `ปิดรับแทง · วางไว้ ${formatNumber(getTotalBet(lockedBets))} เครดิต · กำลังเขย่า...`
          : 'ปิดรับแทง · กำลังเขย่าไฮโล...';

      // Close lid & start energetic shake
      els.bowlLid.classList.remove('lid-open');
      els.bowlLid.classList.add('lid-closed');

      const shakeDelay = Math.max(0, 220 - Math.max(0, elapsedMs - BET_END_MS));
      setTimeout(() => {
        if (currentRoundId === roundId && currentPhase === 'shaking') {
          els.bowlRig.classList.remove('shaking');
          void els.bowlRig.offsetWidth;
          els.bowlRig.classList.add('shaking');
          sound.shakeRattle();
          if (navigator.vibrate) {
            try {
              navigator.vibrate([40, 30, 50, 25, 60, 30, 50, 30, 45]);
            } catch {
              // Ignore
            }
          }
        }
      }, shakeDelay);

      // รอ 450ms ให้เดิมพันวินาทีสุดท้ายซิงค์ครบทุกเครื่อง แล้วค่อยสุ่มและล็อคผลร่วมกัน
      const commitDelay = Math.max(0, 450 - Math.max(0, elapsedMs - BET_END_MS));
      setTimeout(() => {
        if (currentRoundId === roundId) {
          ensureRoundCommitted(roundId);
        }
      }, commitDelay);
      return;
    }

    if (phase === 'result') {
      els.phaseBadge.className = 'phase-badge phase-result';
      els.phaseBadge.textContent = 'เปิดผล';
      renderBets();

      const existing = committedRounds.get(roundId);
      if (existing) {
        revealAndSettleRound(roundId, existing);
      } else {
        ensureRoundCommitted(roundId).then((data) => {
          if (data && currentRoundId === roundId && currentPhase === 'result') {
            revealAndSettleRound(roundId, data);
          }
        });
      }
    }
  }

  function tickLoop() {
    const now = serverNow();
    const roundId = Math.floor(now / ROUND_MS);
    const elapsed = now % ROUND_MS;

    let phase = 'betting';
    let remainingMs = BET_END_MS - elapsed;
    let progressPct = 0;

    if (elapsed < BET_END_MS) {
      phase = 'betting';
      remainingMs = BET_END_MS - elapsed;
      progressPct = (remainingMs / BET_END_MS) * 100;
    } else if (elapsed < SHAKE_END_MS) {
      phase = 'shaking';
      remainingMs = SHAKE_END_MS - elapsed;
      progressPct = (remainingMs / (SHAKE_END_MS - BET_END_MS)) * 100;
    } else {
      phase = 'result';
      remainingMs = ROUND_MS - elapsed;
      progressPct = (remainingMs / (ROUND_MS - SHAKE_END_MS)) * 100;
    }

    if (roundId !== currentRoundId || phase !== currentPhase) {
      enterPhase(roundId, phase, elapsed);
    }

    const sec = Math.max(0, Math.ceil(remainingMs / 1000));
    els.timerNum.textContent = `${sec}s`;
    els.timerFill.style.transform = `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`;

    const isUrgent = phase === 'betting' && sec <= 5 && sec > 0;
    els.timerNum.classList.toggle('urgent', isUrgent);
    els.timerFill.classList.toggle('urgent', isUrgent);
    els.timerFill.classList.toggle('shaking', phase === 'shaking');

    if (phase === 'betting' && sec <= 3 && sec > 0 && lastCountdownSec !== sec) {
      sound.tick();
    }
    lastCountdownSec = sec;
  }

  function placeBet(spotKey) {
    if (currentPhase !== 'betting') {
      showToast('ปิดรับเดิมพันแล้ว รอรอบถัดไปสักครู่', 'warning');
      return;
    }

    const balance = Number(getBalance() || 0);
    const currentTotal = getTotalBet(currentBets);
    const available = Math.round((balance - currentTotal) * 100) / 100;

    if (available <= 0) {
      showToast('เครดิตไม่พอ กรุณาแจ้งแอดมินเพิ่มเครดิต', 'warning');
      return;
    }

    let addAmt = selectedChip === 'all' ? available : Number(selectedChip);
    if (addAmt > available) addAmt = available;
    addAmt = Math.round(addAmt * 100) / 100;
    if (addAmt <= 0) return;

    currentBets[spotKey] = Math.round((Number(currentBets[spotKey] || 0) + addAmt) * 100) / 100;
    sound.chip();
    renderBets();
    if (deviceId && currentRoundId !== null) {
      store.setHiLoRoundBet(currentRoundId, deviceId, currentBets);
    }
  }

  // Subscribe to Hi-Lo table lock config (controlled in real-time by Admin)
  store.subscribeHiLoConfig((cfg) => {
    if (cfg) hiloConfig = cfg;
  });

  // Subscribe to Firebase Server Time Offset (keeps all devices in sync)
  store.subscribeServerTimeOffset((offset) => {
    serverTimeOffset = Number(offset || 0);
  });

  // Subscribe to Shared Hi-Lo Rounds (real-time multiplayer results & stats)
  store.subscribeHiLoRounds(50, (rounds) => {
    sharedRoundsList = rounds;
    for (const r of rounds) {
      committedRounds.set(Number(r.roundId), r);
    }

    // If we're currently in result phase and waiting for this round's dice, reveal immediately
    if (currentPhase === 'result' && committedRounds.has(currentRoundId)) {
      revealAndSettleRound(currentRoundId, committedRounds.get(currentRoundId));
    }

    // Show latest completed dice inside bowl on first load
    if (revealedRoundId === null && rounds.length > 0) {
      const latest = rounds.find((r) => Number(r.roundId) !== currentRoundId) || rounds[0];
      if (latest && Array.isArray(latest.dice)) {
        renderDice(latest.dice, Number(latest.roundId), false);
      }
    }

    renderStatsAndHistory();
  });

  // Bind Chip Selector
  for (const btn of els.chipBtns) {
    btn.addEventListener('click', () => {
      selectedChip = btn.dataset.chip === 'all' ? 'all' : Number(btn.dataset.chip);
      for (const b of els.chipBtns) {
        b.classList.toggle('active', b === btn);
      }
      sound.chip();
    });
  }

  // Bind Betting Spots
  for (const spot of els.betSpots) {
    spot.addEventListener('click', () => placeBet(spot.dataset.betSpot));
  }

  // Controls
  els.clearBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting') return;
    currentBets = {};
    renderBets();
    if (deviceId && currentRoundId !== null) {
      store.setHiLoRoundBet(currentRoundId, deviceId, {});
    }
  });

  els.rebetBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting') return;
    const balance = Number(getBalance() || 0);
    const needed = getTotalBet(lastBets);
    if (needed <= 0) return;
    if (needed > balance) {
      showToast('เครดิตไม่พอสำหรับวางซ้ำรอบก่อน', 'warning');
      return;
    }
    currentBets = { ...lastBets };
    sound.chip();
    renderBets();
    if (deviceId && currentRoundId !== null) {
      store.setHiLoRoundBet(currentRoundId, deviceId, currentBets);
    }
  });

  els.soundBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    els.soundLabel.textContent = sound.enabled ? 'เสียงเปิด' : 'เสียงปิด';
    els.soundBtn.classList.toggle('muted', !sound.enabled);
  });

  // Initial dice placeholder & start synchronized 100ms loop clock
  renderDice([4, 5, 2], 1, false);
  tickLoop();
  const loopInterval = setInterval(tickLoop, 100);

  return () => clearInterval(loopInterval);
}
