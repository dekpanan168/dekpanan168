/**
 * เกมรูเล็ตยุโรป (European Roulette 0–36) — ลูปเรียลไทม์พร้อมกันทุกคน
 * - วงล้อ SVG คมชัด + ลูกบอลหมุนสวนทางและตกลงช่องตรงกับเลขที่ออกจริง
 * - ระบบวางชิป / ถอนชิป / ย้อนกลับ / ยืนยันเดิมพัน (30 วินาที)
 * - ระบบล็อคสมดุลเชื่อมกับการตั้งค่าของแอดมิน + ประวัติและสถิติรูเล็ตร่วมกัน
 */

import { formatNumber } from './store.js';

export const RL_ROUND_MS = 39_000;
export const RL_BET_END_MS = 30_000;
export const RL_SPIN_END_MS = 34_600;

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
];

export const RED_NUMS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36
]);

const SETTLED_RL_KEY = 'dpn_rl_settled_rounds_v1';

export function getRouletteColor(num) {
  const n = Number(num);
  if (n === 0) return 'green';
  return RED_NUMS.has(n) ? 'red' : 'black';
}

function colorLabelThai(color) {
  if (color === 'green') return 'เขียว 0';
  return color === 'red' ? 'แดง' : 'ดำ';
}

function fairRandomFloat() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

function fairPick(list) {
  return list[Math.floor(fairRandomFloat() * list.length)];
}

export function aggregateRouletteBets(betsByDevice) {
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

export function evaluateRoulette(number, bets = {}) {
  const n = Number(number);
  const color = getRouletteColor(n);
  const isZero = n === 0;
  const isEven = !isZero && n % 2 === 0;
  const isOdd = !isZero && n % 2 === 1;
  const isLow = n >= 1 && n <= 18;
  const isHigh = n >= 19 && n <= 36;
  const dozen = isZero ? 0 : n <= 12 ? 1 : n <= 24 ? 2 : 3;

  const winningSpots = new Set([`n_${n}`]);
  if (color === 'red') winningSpots.add('red');
  if (color === 'black') winningSpots.add('black');
  if (isEven) winningSpots.add('even');
  if (isOdd) winningSpots.add('odd');
  if (isLow) winningSpots.add('low18');
  if (isHigh) winningSpots.add('high18');
  if (dozen === 1) winningSpots.add('dozen1');
  if (dozen === 2) winningSpots.add('dozen2');
  if (dozen === 3) winningSpots.add('dozen3');

  let totalBet = 0;
  let totalPayout = 0;

  for (const [spot, amount] of Object.entries(bets)) {
    const amt = Number(amount || 0);
    if (amt <= 0) continue;
    totalBet += amt;

    if (spot === `n_${n}`) totalPayout += amt * 36;
    else if (spot === 'red' && color === 'red') totalPayout += amt * 2;
    else if (spot === 'black' && color === 'black') totalPayout += amt * 2;
    else if (spot === 'even' && isEven) totalPayout += amt * 2;
    else if (spot === 'odd' && isOdd) totalPayout += amt * 2;
    else if (spot === 'low18' && isLow) totalPayout += amt * 2;
    else if (spot === 'high18' && isHigh) totalPayout += amt * 2;
    else if (spot === 'dozen1' && dozen === 1) totalPayout += amt * 3;
    else if (spot === 'dozen2' && dozen === 2) totalPayout += amt * 3;
    else if (spot === 'dozen3' && dozen === 3) totalPayout += amt * 3;
  }

  totalBet = Math.round(totalBet * 100) / 100;
  totalPayout = Math.round(totalPayout * 100) / 100;
  const net = Math.round((totalPayout - totalBet) * 100) / 100;

  return {
    number: n,
    color,
    colorLabel: colorLabelThai(color),
    isZero,
    isEven,
    isOdd,
    isLow,
    isHigh,
    dozen,
    winningSpots,
    totalBet,
    totalPayout,
    net
  };
}

export function pickBalancedRouletteNumber(tableBets, config = {}, recentRounds = []) {
  const mode = config.mode || 'balanced';
  const baseStrength =
    mode === 'fair'
      ? 0
      : Math.max(0, Math.min(95, Number(config.lockStrength ?? 70)));

  const totalBet = Object.values(tableBets || {}).reduce((s, v) => s + Number(v || 0), 0);
  if (totalBet <= 0 || baseStrength <= 0) {
    return Math.floor(fairRandomFloat() * 37);
  }

  let effectiveProb = baseStrength / 100;
  if (recentRounds.length > 0 && recentRounds[0] && recentRounds[0].houseLost) {
    effectiveProb = Math.min(0.96, effectiveProb + 0.14);
  }

  if (fairRandomFloat() >= effectiveProb) {
    return Math.floor(fairRandomFloat() * 37);
  }

  const lastNum = recentRounds.length > 0 ? Number(recentRounds[0].number) : null;
  const all = [];
  let minPayout = Infinity;

  for (let n = 0; n <= 36; n++) {
    const ev = evaluateRoulette(n, tableBets);
    if (ev.totalPayout < minPayout) minPayout = ev.totalPayout;
    all.push({ number: n, payout: ev.totalPayout });
  }

  let pool = all.filter((o) => o.payout < totalBet);
  if (pool.length === 0) {
    pool = all.filter((o) => o.payout === minPayout);
  } else if (baseStrength >= 80) {
    pool.sort((a, b) => a.payout - b.payout);
    pool = pool.slice(0, Math.max(4, Math.ceil(pool.length * 0.45)));
  }

  if (lastNum !== null) {
    const varied = pool.filter((o) => o.number !== lastNum);
    if (varied.length >= 3) pool = varied;
  }

  return fairPick(pool).number;
}

export function computeRouletteStats(rounds) {
  const total = rounds.length;
  let red = 0;
  let black = 0;
  let green = 0;
  let even = 0;
  let odd = 0;

  for (const r of rounds) {
    const n = Number(r.number);
    const c = getRouletteColor(n);
    if (c === 'green') green++;
    else if (c === 'red') red++;
    else black++;
    if (n > 0) {
      if (n % 2 === 0) even++;
      else odd++;
    }
  }

  const pct = (v) => (total > 0 ? Math.round((v / total) * 100) : 0);
  return {
    total,
    red,
    black,
    green,
    even,
    odd,
    redPct: pct(red),
    blackPct: pct(black),
    greenPct: pct(green)
  };
}

/* ---------- Web Audio Sound Synthesizer for Roulette ---------- */
class RouletteSound {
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
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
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
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    gain.gain.setValueAtTime(0.1, now);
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
    osc.frequency.setValueAtTime(860, now);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  spinWheel() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Decelerating ivory ball clicks along wheel frets
    let t = 0.06;
    let step = 0.065;
    while (t < 3.65) {
      const hitTime = now + t;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const pitch = 900 + Math.random() * 240 - t * 65;
      osc.frequency.setValueAtTime(Math.max(420, pitch), hitTime);
      gain.gain.setValueAtTime(0.075, hitTime);
      gain.gain.exponentialRampToValueAtTime(0.001, hitTime + 0.028);
      osc.connect(gain).connect(ctx.destination);
      osc.start(hitTime);
      osc.stop(hitTime + 0.032);
      t += step;
      step *= 1.075;
    }
  }

  ballLand() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.09, 0.17].forEach((off, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520 - idx * 45, now + off);
      gain.gain.setValueAtTime(0.14 / (idx + 1), now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.07);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.075);
    });
  }

  win() {
    const ctx = this._ensure();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const t = ctx.currentTime + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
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
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}

/* ---------- Build Crisp SVG European Roulette Wheel ---------- */
function buildWheelSvg() {
  const cx = 130;
  const cy = 130;
  const rOuter = 122;
  const rInner = 64;
  const rText = 104;
  const sliceDeg = 360 / 37;

  const slices = WHEEL_ORDER.map((num, idx) => {
    const a1 = ((idx * sliceDeg - 90 - sliceDeg / 2) * Math.PI) / 180;
    const a2 = (((idx + 1) * sliceDeg - 90 - sliceDeg / 2) * Math.PI) / 180;
    const midDeg = idx * sliceDeg;

    const x1 = cx + rOuter * Math.cos(a1);
    const y1 = cy + rOuter * Math.sin(a1);
    const x2 = cx + rOuter * Math.cos(a2);
    const y2 = cy + rOuter * Math.sin(a2);
    const x3 = cx + rInner * Math.cos(a2);
    const y3 = cy + rInner * Math.sin(a2);
    const x4 = cx + rInner * Math.cos(a1);
    const y4 = cy + rInner * Math.sin(a1);

    const c = getRouletteColor(num);
    const fill = c === 'green' ? '#258c5d' : c === 'red' ? '#b83238' : '#1b1c20';

    const radMid = ((midDeg - 90) * Math.PI) / 180;
    const tx = cx + rText * Math.cos(radMid);
    const ty = cy + rText * Math.sin(radMid);

    return `
      <path d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z"
            fill="${fill}" stroke="rgba(229,196,122,0.55)" stroke-width="0.9" />
      <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}"
            fill="#f5f3ee" font-size="8.5" font-weight="600" font-family="JetBrains Mono, monospace"
            text-anchor="middle" dominant-baseline="central"
            transform="rotate(${midDeg.toFixed(2)} ${tx.toFixed(2)} ${ty.toFixed(2)})">${num}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 260 260" class="rl-wheel-svg" aria-hidden="true">
      <circle cx="130" cy="130" r="127" fill="#2a1f16" stroke="rgba(229,196,122,0.65)" stroke-width="2.5" />
      ${slices}
      <circle cx="130" cy="130" r="64" fill="#18191c" stroke="rgba(229,196,122,0.55)" stroke-width="1.5" />
      <circle cx="130" cy="130" r="46" fill="#242220" stroke="rgba(229,196,122,0.35)" stroke-width="1" />
      <line x1="130" y1="88" x2="130" y2="172" stroke="rgba(229,196,122,0.55)" stroke-width="2.5" stroke-linecap="round" />
      <line x1="88" y1="130" x2="172" y2="130" stroke="rgba(229,196,122,0.55)" stroke-width="2.5" stroke-linecap="round" />
      <circle cx="130" cy="130" r="15" fill="#d9b76a" stroke="#fff0c8" stroke-width="1.2" />
      <circle cx="130" cy="130" r="6" fill="#8f6f2c" />
    </svg>
  `;
}

function loadSettled() {
  try {
    const raw = sessionStorage.getItem(SETTLED_RL_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {
    // Ignore
  }
  return new Set();
}

function saveSettled(set, roundId) {
  set.add(String(roundId));
  try {
    sessionStorage.setItem(SETTLED_RL_KEY, JSON.stringify(Array.from(set).slice(-40)));
  } catch {
    // Ignore
  }
}

/* ---------- Roulette Controller ---------- */
export function initRouletteGame({ store, deviceId, getBalance, onSettleRound, showToast, isVisible, onLobbyStatus }) {
  const sound = new RouletteSound();

  const els = {
    roundCode: document.getElementById('rlRoundCode'),
    phaseBadge: document.getElementById('rlPhaseBadge'),
    timerNum: document.getElementById('rlTimerNum'),
    timerFill: document.getElementById('rlTimerFill'),
    wheelRotor: document.getElementById('rlWheelRotor'),
    ballOrbit: document.getElementById('rlBallOrbit'),
    ballDot: document.getElementById('rlBallDot'),
    centerNum: document.getElementById('rlCenterNum'),
    resultBanner: document.getElementById('rlResultBanner'),
    recentStrip: document.getElementById('rlRecentStrip'),
    soundBtn: document.getElementById('rlSoundBtn'),
    soundLabel: document.getElementById('rlSoundLabel'),
    boardWrap: document.getElementById('rlBoard'),
    numGrid: document.getElementById('rlNumberGrid'),
    betTotalText: document.getElementById('rlBetTotal'),
    betStatusTag: document.getElementById('rlBetStatusTag'),
    withdrawBtn: document.getElementById('rlWithdrawBtn'),
    undoBtn: document.getElementById('rlUndoBtn'),
    clearBtn: document.getElementById('rlClearBtn'),
    rebetBtn: document.getElementById('rlRebetBtn'),
    confirmBtn: document.getElementById('rlConfirmBtn'),
    chipBtns: Array.from(document.querySelectorAll('[data-rl-chip]')),

    // Stats
    statsTotalRounds: document.getElementById('rlStatsTotalRounds'),
    statRedPct: document.getElementById('rlStatRedPct'),
    statGreenPct: document.getElementById('rlStatGreenPct'),
    statBlackPct: document.getElementById('rlStatBlackPct'),
    statParityText: document.getElementById('rlStatParityText'),
    ratioRed: document.getElementById('rlRatioRed'),
    ratioGreen: document.getElementById('rlRatioGreen'),
    ratioBlack: document.getElementById('rlRatioBlack'),
    roundHistoryList: document.getElementById('rlRoundHistoryList')
  };

  // Inject SVG Wheel & 1–36 Number Grid dynamically for crisp, clean HTML
  els.wheelRotor.innerHTML = buildWheelSvg();

  const numButtonsHtml = [];
  for (let n = 1; n <= 36; n++) {
    const c = getRouletteColor(n);
    numButtonsHtml.push(
      `<button type="button" class="rl-num-btn rl-${c}" data-rl-spot="n_${n}">
        <span class="tabular-nums">${n}</span>
      </button>`
    );
  }
  els.numGrid.innerHTML = numButtonsHtml.join('');

  const betSpots = Array.from(document.querySelectorAll('[data-rl-spot]'));

  let serverTimeOffset = 0;
  let selectedChip = 10;
  let withdrawMode = false;
  let currentRoundId = null;
  let currentPhase = null;
  let draftBets = {};
  let confirmedBets = {};
  let undoStack = [];
  let lastConfirmedBets = {};
  let committedRounds = new Map();
  let sharedRoundsList = [];
  let gameConfig = { mode: 'balanced', lockStrength: 70 };
  let settledRounds = loadSettled();
  let lastCountdownSec = null;
  let spunRoundId = null;
  let revealedRoundId = null;
  let pendingCommitRoundId = null;
  let currentWheelAngle = 0;
  let currentBallAngle = 0;

  function canPlayAudio() {
    return typeof isVisible === 'function' ? isVisible() : true;
  }

  function serverNow() {
    return Date.now() + serverTimeOffset;
  }

  function formatRoundNo(roundId) {
    return `#${String(roundId).slice(-4)}`;
  }

  function betsEqual(a, b) {
    const ka = Object.keys(a).filter((k) => Number(a[k]) > 0);
    const kb = Object.keys(b).filter((k) => Number(b[k]) > 0);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Number(a[k]) === Number(b[k]));
  }

  function getTotalBet(betMap = draftBets) {
    return Math.round(Object.values(betMap).reduce((s, v) => s + Number(v || 0), 0) * 100) / 100;
  }

  function clearWinningHighlights() {
    for (const s of betSpots) s.classList.remove('win-hit');
  }

  function renderBets() {
    const isLocked = currentPhase !== 'betting';
    const activeMap = isLocked ? confirmedBets : draftBets;
    const draftTotal = getTotalBet(draftBets);
    const confirmedTotal = getTotalBet(confirmedBets);
    const hasPending = !betsEqual(draftBets, confirmedBets);

    els.betTotalText.textContent = formatNumber(isLocked ? confirmedTotal : draftTotal);
    els.undoBtn.disabled = isLocked || undoStack.length === 0;
    els.clearBtn.disabled = isLocked || draftTotal <= 0;
    els.rebetBtn.disabled = isLocked || Object.keys(lastConfirmedBets).length === 0;
    els.withdrawBtn.disabled = isLocked;
    els.withdrawBtn.classList.toggle('active-withdraw', withdrawMode && !isLocked);
    els.boardWrap.classList.toggle('board-locked', isLocked);
    els.boardWrap.classList.toggle('withdraw-mode', withdrawMode && !isLocked);

    if (isLocked) {
      els.confirmBtn.disabled = true;
      els.confirmBtn.className = 'btn btn-block hilo-confirm-btn';
      els.confirmBtn.textContent = confirmedTotal > 0 ? `ยืนยันแล้ว (${formatNumber(confirmedTotal)})` : 'ปิดรับเดิมพัน';
      els.betStatusTag.className = confirmedTotal > 0 ? 'bet-status confirmed' : 'bet-status';
      els.betStatusTag.textContent = confirmedTotal > 0 ? 'ยืนยันแล้ว' : 'ไม่ได้ลงรอบนี้';
    } else if (hasPending) {
      els.confirmBtn.disabled = false;
      els.confirmBtn.className = 'btn btn-positive btn-block hilo-confirm-btn';
      els.confirmBtn.textContent =
        draftTotal > 0 ? `ยืนยันเดิมพัน (${formatNumber(draftTotal)})` : 'ยืนยันถอนเดิมพันทั้งหมด';
      els.betStatusTag.className = 'bet-status pending';
      els.betStatusTag.textContent = 'ยังไม่ยืนยัน';
    } else if (confirmedTotal > 0) {
      els.confirmBtn.disabled = true;
      els.confirmBtn.className = 'btn btn-block hilo-confirm-btn';
      els.confirmBtn.textContent = `ยืนยันแล้ว (${formatNumber(confirmedTotal)})`;
      els.betStatusTag.className = 'bet-status confirmed';
      els.betStatusTag.textContent = 'ยืนยันแล้ว';
    } else {
      els.confirmBtn.disabled = true;
      els.confirmBtn.className = 'btn btn-block hilo-confirm-btn';
      els.confirmBtn.textContent = 'กดเลือกช่องแล้วกดยืนยัน';
      els.betStatusTag.className = 'bet-status';
      els.betStatusTag.textContent = 'รอวางชิป';
    }

    for (const spot of betSpots) {
      const key = spot.dataset.rlSpot;
      const amt = Number(activeMap[key] || 0);
      const isSpotConfirmed = !isLocked ? Number(confirmedBets[key] || 0) === amt && amt > 0 : amt > 0;
      let chipEl = spot.querySelector('.spot-chip');
      if (amt > 0) {
        spot.classList.add('has-bet');
        spot.classList.toggle('is-confirmed', isSpotConfirmed);
        if (!chipEl) {
          chipEl = document.createElement('span');
          chipEl.className = 'spot-chip tabular-nums';
          spot.appendChild(chipEl);
        }
        chipEl.classList.toggle('confirmed', isSpotConfirmed);
        chipEl.textContent = formatNumber(amt);
      } else {
        spot.classList.remove('has-bet', 'is-confirmed');
        if (chipEl) chipEl.remove();
      }
    }
  }

  function renderStatsAndHistory() {
    const visibleRounds = sharedRoundsList.filter((r) => {
      if (Number(r.roundId) === currentRoundId && currentPhase !== 'result') return false;
      return true;
    });

    if (visibleRounds.length === 0) {
      els.recentStrip.innerHTML = '<span class="text-muted" style="font-size: 12px;">กำลังรอผลรอบแรก...</span>';
    } else {
      els.recentStrip.innerHTML = visibleRounds
        .slice(0, 12)
        .map((r) => {
          const n = Number(r.number);
          const c = getRouletteColor(n);
          return `<span class="rl-ball-pill rl-pill-${c} tabular-nums">${n}</span>`;
        })
        .join('');
    }

    const st = computeRouletteStats(visibleRounds);
    els.statsTotalRounds.textContent = `สถิติจาก ${st.total} รอบล่าสุด`;
    els.statRedPct.textContent = `${st.redPct}% (${st.red})`;
    els.statGreenPct.textContent = `${st.greenPct}% (${st.green})`;
    els.statBlackPct.textContent = `${st.blackPct}% (${st.black})`;
    els.statParityText.textContent = `คู่ ${st.even} · คี่ ${st.odd}`;

    els.ratioRed.style.width = `${st.total ? (st.red / st.total) * 100 : 48}%`;
    els.ratioGreen.style.width = `${st.total ? (st.green / st.total) * 100 : 4}%`;
    els.ratioBlack.style.width = `${st.total ? (st.black / st.total) * 100 : 48}%`;

    if (visibleRounds.length === 0) {
      els.roundHistoryList.innerHTML = `
        <div class="empty-state" style="padding: 24px 16px;">
          <div class="empty-title">ยังไม่มีประวัติรอบรูเล็ต</div>
        </div>
      `;
      return;
    }

    els.roundHistoryList.innerHTML = visibleRounds
      .slice(0, 20)
      .map((r) => {
        const n = Number(r.number);
        const ev = evaluateRoulette(n, {});
        const desc = ev.isZero
          ? 'เลข 0'
          : `${ev.isLow ? '1–18' : '19–36'} · ${ev.isEven ? 'คู่' : 'คี่'}`;
        return `
          <div class="round-hist-row">
            <span class="mono text-muted" style="font-size: 12px;">${formatRoundNo(r.roundId)}</span>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="rl-ball-pill rl-pill-${ev.color} tabular-nums">${n}</span>
              <span style="font-size: 13px; color: var(--text-secondary);">${ev.colorLabel}</span>
            </div>
            <span class="text-muted" style="font-size: 12px;">${desc}</span>
          </div>
        `;
      })
      .join('');
  }

  function animateWheelToNumber(targetNumber, durationMs = 4000) {
    const idx = WHEEL_ORDER.indexOf(Number(targetNumber));
    const pocketAngle = (idx >= 0 ? idx : 0) * (360 / 37);

    // Wheel rotates smoothly clockwise +3 full turns
    const nextWheel = currentWheelAngle + 360 * 3 + 45;
    // Ball rotates counter-clockwise and lands precisely at the winning pocket's world angle
    const targetWorldAngle = nextWheel + pocketAngle;
    // Choose a counter-clockwise angle 5 turns behind currentBallAngle matching targetWorldAngle mod 360
    const modDiff = (((targetWorldAngle - currentBallAngle) % 360) + 360) % 360;
    const nextBall = currentBallAngle - 360 * 5 + modDiff - 360;

    currentWheelAngle = nextWheel;
    currentBallAngle = nextBall;

    els.wheelRotor.style.transition = `transform ${durationMs}ms cubic-bezier(0.14, 0.85, 0.22, 1)`;
    els.wheelRotor.style.transform = `rotate(${currentWheelAngle.toFixed(2)}deg)`;

    els.ballOrbit.style.transition = `transform ${durationMs}ms cubic-bezier(0.12, 0.88, 0.2, 1)`;
    els.ballOrbit.style.transform = `rotate(${currentBallAngle.toFixed(2)}deg)`;

    els.ballDot.classList.remove('settled');
    void els.ballDot.offsetWidth;
    els.ballDot.classList.add('spinning');

    setTimeout(() => {
      els.ballDot.classList.remove('spinning');
      els.ballDot.classList.add('settled');
      if (canPlayAudio()) sound.ballLand();
    }, Math.max(400, durationMs - 650));
  }

  async function ensureRoundCommitted(roundId) {
    if (committedRounds.has(roundId)) return committedRounds.get(roundId);
    if (pendingCommitRoundId === roundId) return null;
    pendingCommitRoundId = roundId;

    const betsByDevice = await store.getRouletteRoundBets(roundId);
    if (deviceId && Object.keys(confirmedBets).length > 0) {
      betsByDevice[deviceId] = confirmedBets;
    }
    const tableBets = aggregateRouletteBets(betsByDevice);

    const num = pickBalancedRouletteNumber(tableBets, gameConfig, sharedRoundsList);
    const ev = evaluateRoulette(num, tableBets);
    const candidate = {
      roundId,
      number: num,
      color: ev.color,
      houseLost: ev.totalBet > 0 && ev.totalPayout > ev.totalBet,
      rolledAt: serverNow()
    };

    try {
      const authoritative = await store.commitRouletteRound(roundId, candidate);
      committedRounds.set(roundId, authoritative);
      return authoritative;
    } catch {
      committedRounds.set(roundId, candidate);
      return candidate;
    } finally {
      if (pendingCommitRoundId === roundId) pendingCommitRoundId = null;
    }
  }

  async function revealAndSettle(roundId, roundData) {
    if (!roundData || revealedRoundId === roundId) return;
    revealedRoundId = roundId;

    const n = Number(roundData.number);
    const outcome = evaluateRoulette(n, { ...confirmedBets });

    els.centerNum.className = `rl-center-badge rl-pill-${outcome.color} tabular-nums`;
    els.centerNum.textContent = String(n);

    clearWinningHighlights();
    for (const spot of betSpots) {
      if (outcome.winningSpots.has(spot.dataset.rlSpot)) {
        spot.classList.add('win-hit');
      }
    }
    renderStatsAndHistory();

    if (outcome.totalBet <= 0) {
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent = `ออกเลข ${n} (${outcome.colorLabel}) · ไม่ได้วางเดิมพันรอบนี้`;
      return;
    }

    if (settledRounds.has(String(roundId))) return;
    saveSettled(settledRounds, roundId);

    try {
      const summaryNote = `รูเล็ต ${formatRoundNo(roundId)} ออก ${n} (${outcome.colorLabel})`;
      await onSettleRound({
        totalBet: outcome.totalBet,
        totalPayout: outcome.totalPayout,
        summaryNote
      });

      if (outcome.net > 0) {
        if (canPlayAudio()) sound.win();
        els.resultBanner.className = 'hilo-result-banner win';
        els.resultBanner.textContent = `ออก ${n} (${outcome.colorLabel}) · ชนะ +${formatNumber(outcome.net)} เครดิต`;
      } else if (outcome.net === 0) {
        if (canPlayAudio()) sound.win();
        els.resultBanner.className = 'hilo-result-banner';
        els.resultBanner.textContent = `ออก ${n} (${outcome.colorLabel}) · คืนทุน`;
      } else {
        if (canPlayAudio()) sound.lose();
        els.resultBanner.className = 'hilo-result-banner lose';
        els.resultBanner.textContent = `ออก ${n} (${outcome.colorLabel}) · เสีย ${formatNumber(Math.abs(outcome.net))} เครดิต`;
      }
    } catch (err) {
      els.resultBanner.className = 'hilo-result-banner lose';
      els.resultBanner.textContent = err.message || 'บันทึกผลไม่สำเร็จ';
    }
  }

  function enterPhase(roundId, phase, elapsedMs) {
    const isNewRound = currentRoundId !== roundId;
    currentRoundId = roundId;
    currentPhase = phase;

    els.roundCode.textContent = `รอบ ${formatRoundNo(roundId)}`;

    if (phase === 'betting') {
      if (isNewRound) {
        draftBets = {};
        confirmedBets = {};
        undoStack = [];
        withdrawMode = false;
        clearWinningHighlights();
      }
      els.phaseBadge.className = 'phase-badge phase-bet';
      els.phaseBadge.textContent = 'เปิดรับเดิมพัน';
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent = 'วางชิปแล้วกด "ยืนยันเดิมพัน" ก่อนหมดเวลา';
      renderBets();
      renderStatsAndHistory();
      return;
    }

    if (phase === 'spinning') {
      withdrawMode = false;
      if (isNewRound) {
        draftBets = {};
        confirmedBets = {};
        undoStack = [];
      }
      const hadUnconfirmed = !betsEqual(draftBets, confirmedBets) && getTotalBet(draftBets) > 0;
      if (hadUnconfirmed && canPlayAudio()) {
        showToast('หมดเวลา — เฉพาะยอดที่กด "ยืนยันเดิมพัน" แล้วเท่านั้นที่ถูกนับ', 'warning');
      }
      draftBets = { ...confirmedBets };
      undoStack = [];
      clearWinningHighlights();
      renderBets();

      const confTotal = getTotalBet(confirmedBets);
      els.phaseBadge.className = 'phase-badge phase-shake';
      els.phaseBadge.textContent = 'กำลังหมุนวงล้อ';
      els.centerNum.className = 'rl-center-badge';
      els.centerNum.textContent = '…';
      els.resultBanner.className = 'hilo-result-banner';
      els.resultBanner.textContent =
        confTotal > 0
          ? `ปิดรับแทง · ยืนยันไว้ ${formatNumber(confTotal)} เครดิต · กำลังหมุน...`
          : 'ปิดรับแทง · กำลังหมุนวงล้อรูเล็ต...';

      const commitDelay = Math.max(0, 420 - Math.max(0, elapsedMs - RL_BET_END_MS));
      setTimeout(async () => {
        if (currentRoundId !== roundId) return;
        const data = await ensureRoundCommitted(roundId);
        if (data && currentRoundId === roundId && spunRoundId !== roundId) {
          spunRoundId = roundId;
          const remainingSpin = Math.max(1200, RL_SPIN_END_MS - (serverNow() % RL_ROUND_MS));
          if (canPlayAudio()) sound.spinWheel();
          animateWheelToNumber(data.number, remainingSpin);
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
        revealAndSettle(roundId, existing);
      } else {
        ensureRoundCommitted(roundId).then((data) => {
          if (data && currentRoundId === roundId && currentPhase === 'result') {
            revealAndSettle(roundId, data);
          }
        });
      }
    }
  }

  function tickLoop() {
    const now = serverNow();
    const roundId = Math.floor(now / RL_ROUND_MS);
    const elapsed = now % RL_ROUND_MS;

    let phase = 'betting';
    let remainingMs = RL_BET_END_MS - elapsed;
    let progressPct = 0;

    if (elapsed < RL_BET_END_MS) {
      phase = 'betting';
      remainingMs = RL_BET_END_MS - elapsed;
      progressPct = (remainingMs / RL_BET_END_MS) * 100;
    } else if (elapsed < RL_SPIN_END_MS) {
      phase = 'spinning';
      remainingMs = RL_SPIN_END_MS - elapsed;
      progressPct = (remainingMs / (RL_SPIN_END_MS - RL_BET_END_MS)) * 100;
    } else {
      phase = 'result';
      remainingMs = RL_ROUND_MS - elapsed;
      progressPct = (remainingMs / (RL_ROUND_MS - RL_SPIN_END_MS)) * 100;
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
    els.timerFill.classList.toggle('shaking', phase === 'spinning');

    if (phase === 'betting' && sec <= 3 && sec > 0 && lastCountdownSec !== sec && canPlayAudio()) {
      sound.tick();
    }
    lastCountdownSec = sec;

    if (typeof onLobbyStatus === 'function') {
      onLobbyStatus({ phase, remainingSec: sec, roundId });
    }
  }

  function withdrawSpot(spotKey, removeAll = false) {
    if (currentPhase !== 'betting') return;
    const cur = Number(draftBets[spotKey] || 0);
    if (cur <= 0) return;

    undoStack.push({ ...draftBets });
    if (removeAll || selectedChip === 'all' || Number(selectedChip) >= cur) {
      delete draftBets[spotKey];
    } else {
      draftBets[spotKey] = Math.round((cur - Number(selectedChip)) * 100) / 100;
      if (draftBets[spotKey] <= 0) delete draftBets[spotKey];
    }
    sound.chip();
    renderBets();
  }

  function placeBet(spotKey) {
    if (currentPhase !== 'betting') {
      showToast('ปิดรับเดิมพันแล้ว รอรอบถัดไปสักครู่', 'warning');
      return;
    }
    if (withdrawMode) {
      withdrawSpot(spotKey, false);
      return;
    }

    const balance = Number(getBalance() || 0);
    const available = Math.round((balance - getTotalBet(draftBets)) * 100) / 100;
    if (available <= 0) {
      showToast('เครดิตไม่พอ กรุณาแจ้งแอดมินเพิ่มเครดิต', 'warning');
      return;
    }

    let addAmt = selectedChip === 'all' ? available : Number(selectedChip);
    if (addAmt > available) addAmt = available;
    addAmt = Math.round(addAmt * 100) / 100;
    if (addAmt <= 0) return;

    undoStack.push({ ...draftBets });
    draftBets[spotKey] = Math.round((Number(draftBets[spotKey] || 0) + addAmt) * 100) / 100;
    sound.chip();
    renderBets();
  }

  async function confirmCurrentBets() {
    if (currentPhase !== 'betting') {
      showToast('หมดเวลาวางเดิมพันรอบนี้แล้ว', 'warning');
      return;
    }
    const total = getTotalBet(draftBets);
    const balance = Number(getBalance() || 0);
    if (total > balance) {
      showToast('เครดิตคงเหลือไม่พอสำหรับยอดเดิมพันนี้', 'danger');
      return;
    }

    const clean = {};
    for (const [k, v] of Object.entries(draftBets)) {
      if (Number(v) > 0) clean[k] = Number(v);
    }

    confirmedBets = { ...clean };
    draftBets = { ...clean };
    if (total > 0) lastConfirmedBets = { ...clean };
    withdrawMode = false;
    sound.chip();
    renderBets();

    if (deviceId && currentRoundId !== null) {
      await store.setRouletteRoundBet(currentRoundId, deviceId, confirmedBets);
    }

    showToast(
      total > 0
        ? `ยืนยันเดิมพันรูเล็ต ${formatNumber(total)} เครดิตแล้ว`
        : 'ถอนเดิมพันรอบนี้ทั้งหมดแล้ว',
      'success'
    );
  }

  // Store Subscriptions
  store.subscribeServerTimeOffset((off) => {
    serverTimeOffset = Number(off || 0);
  });

  store.subscribeHiLoConfig((cfg) => {
    if (cfg) gameConfig = cfg;
  });

  store.subscribeRouletteRounds(50, (rounds) => {
    sharedRoundsList = rounds;
    for (const r of rounds) committedRounds.set(Number(r.roundId), r);

    if (currentPhase === 'result' && committedRounds.has(currentRoundId)) {
      revealAndSettle(currentRoundId, committedRounds.get(currentRoundId));
    }

    if (revealedRoundId === null && rounds.length > 0) {
      const latest = rounds.find((r) => Number(r.roundId) !== currentRoundId) || rounds[0];
      if (latest) {
        const c = getRouletteColor(latest.number);
        els.centerNum.className = `rl-center-badge rl-pill-${c} tabular-nums`;
        els.centerNum.textContent = String(latest.number);
      }
    }
    renderStatsAndHistory();
  });

  // Bind Chips & Spots
  for (const btn of els.chipBtns) {
    btn.addEventListener('click', () => {
      selectedChip = btn.dataset.rlChip === 'all' ? 'all' : Number(btn.dataset.rlChip);
      for (const b of els.chipBtns) b.classList.toggle('active', b === btn);
      sound.chip();
    });
  }

  for (const spot of betSpots) {
    spot.addEventListener('click', () => placeBet(spot.dataset.rlSpot));
    spot.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      withdrawSpot(spot.dataset.rlSpot, true);
    });
  }

  els.withdrawBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting') return;
    withdrawMode = !withdrawMode;
    renderBets();
    if (withdrawMode) showToast('โหมดถอนชิป: แตะช่องที่ต้องการเอาเงินออกได้เลย', 'warning');
  });

  els.undoBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting' || undoStack.length === 0) return;
    draftBets = undoStack.pop();
    sound.chip();
    renderBets();
  });

  els.clearBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting' || getTotalBet(draftBets) <= 0) return;
    undoStack.push({ ...draftBets });
    draftBets = {};
    sound.chip();
    renderBets();
  });

  els.rebetBtn.addEventListener('click', () => {
    if (currentPhase !== 'betting') return;
    const balance = Number(getBalance() || 0);
    const needed = getTotalBet(lastConfirmedBets);
    if (needed <= 0) return;
    if (needed > balance) {
      showToast('เครดิตไม่พอสำหรับวางซ้ำรอบก่อน', 'warning');
      return;
    }
    undoStack.push({ ...draftBets });
    draftBets = { ...lastConfirmedBets };
    withdrawMode = false;
    sound.chip();
    renderBets();
  });

  els.confirmBtn.addEventListener('click', confirmCurrentBets);

  els.soundBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    els.soundLabel.textContent = sound.enabled ? 'เสียงเปิด' : 'เสียงปิด';
    els.soundBtn.classList.toggle('muted', !sound.enabled);
  });

  tickLoop();
  const loopInterval = setInterval(tickLoop, 100);
  return () => clearInterval(loopInterval);
}
