/**
 * เกมไฮโลไทย (Thai Hi-Lo) — อนิเมชั่นสั่น เขย่า เปิดฝา + เสียง Web Audio + เชื่อมเครดิตเรียลไทม์
 */

import { formatNumber } from './store.js';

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

function fairRollDie() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

/* ---------- Web Audio Sound Synthesizer (Zero external assets) ---------- */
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
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  shakeRattle() {
    const ctx = this._ensure();
    if (!ctx) return;
    const hits = [0, 0.11, 0.21, 0.34, 0.46, 0.57, 0.7, 0.82, 0.94];
    for (const offset of hits) {
      const t = ctx.currentTime + offset;
      // Short filtered noise burst simulating dice hitting ceramic bowl
      const bufferSize = Math.floor(ctx.sampleRate * 0.035);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400 + Math.random() * 900, t);
      filter.Q.setValueAtTime(3.2, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.038);

      noise.connect(filter).connect(gain).connect(ctx.destination);
      noise.start(t);
    }
  }

  lidOpen() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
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
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}

/* ---------- Payout Rules (Thai Hi-Lo) ---------- */
export function evaluateHiLo(dice, bets) {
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
        // ออก 1 ลูก จ่าย 1:1 (x2), 2 ลูก จ่าย 1:2 (x3), 3 ลูก จ่าย 1:3 (x4)
        totalPayout += amt * (matchCount + 1);
      }
    }
  }

  totalBet = Math.round(totalBet * 100) / 100;
  totalPayout = Math.round(totalPayout * 100) / 100;
  const net = Math.round((totalPayout - totalBet) * 100) / 100;

  let label = is11 ? '11 ไฮโล' : isHigh ? 'สูง' : 'ต่ำ';
  if (isTriple) label = `ตอง ${dice[0]} (${label})`;

  return {
    dice,
    sum,
    isTriple,
    is11,
    isLow,
    isHigh,
    label,
    winningSpots,
    totalBet,
    totalPayout,
    net
  };
}

/* ---------- Game Controller ---------- */
export function initHiLoGame({ getBalance, onSettleRound, showToast }) {
  const sound = new HiLoSound();

  const els = {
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
    rollBtn: document.getElementById('hiloRollBtn'),
    chipBtns: Array.from(document.querySelectorAll('[data-chip]')),
    betSpots: Array.from(document.querySelectorAll('[data-bet-spot]'))
  };

  let selectedChip = 10;
  let currentBets = {};
  let lastBets = {};
  let isRolling = false;
  let recentRolls = [];

  // Render initial 3 dice cleanly inside the bowl
  function renderDice(dice, reveal = false) {
    els.diceRow.innerHTML = dice
      .map((v, i) => `<div class="hilo-die-slot${reveal ? ' die-pop' : ''}" style="--i:${i}">${renderDieHtml(v)}</div>`)
      .join('');
  }

  // Render mini dice inside 1..6 betting spots
  for (const spot of els.betSpots) {
    const key = spot.dataset.betSpot;
    if (key && key.startsWith('num_')) {
      const n = Number(key.slice(4));
      const slot = spot.querySelector('.spot-die-icon');
      if (slot) slot.innerHTML = renderDieHtml(n, true);
    }
  }

  function getTotalBet() {
    return Math.round(
      Object.values(currentBets).reduce((s, v) => s + Number(v || 0), 0) * 100
    ) / 100;
  }

  function renderBets() {
    const total = getTotalBet();
    els.betTotalText.textContent = formatNumber(total);
    els.rollBtn.disabled = isRolling || total <= 0;
    els.clearBtn.disabled = isRolling || total <= 0;
    els.rebetBtn.disabled = isRolling || Object.keys(lastBets).length === 0;

    for (const spot of els.betSpots) {
      const key = spot.dataset.betSpot;
      const amt = Number(currentBets[key] || 0);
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

  function clearWinningHighlights() {
    for (const spot of els.betSpots) {
      spot.classList.remove('win-hit');
    }
  }

  function renderRecentStrip() {
    if (recentRolls.length === 0) {
      els.recentStrip.innerHTML = '<span class="text-muted" style="font-size: 12px;">ยังไม่มีผลย้อนหลัง — วางชิปแล้วกดเขย่าเลย</span>';
      return;
    }
    els.recentStrip.innerHTML = recentRolls
      .map((r) => {
        const cls = r.is11 ? 'r-11' : r.isHigh ? 'r-high' : 'r-low';
        return `<span class="roll-pill ${cls} tabular-nums">${r.is11 ? '11' : r.isHigh ? 'สูง' : 'ต่ำ'} ${r.sum}</span>`;
      })
      .join('');
  }

  function placeBet(spotKey) {
    if (isRolling) return;
    clearWinningHighlights();

    const balance = Number(getBalance() || 0);
    const currentTotal = getTotalBet();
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
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function rollRound() {
    if (isRolling) return;
    const totalBet = getTotalBet();
    if (totalBet <= 0) {
      showToast('กรุณากดเลือกช่องเดิมพันก่อนเขย่า', 'warning');
      return;
    }

    const balance = Number(getBalance() || 0);
    if (totalBet > balance) {
      showToast('เครดิตคงเหลือไม่พอสำหรับยอดวางเดิมพันนี้', 'danger');
      return;
    }

    isRolling = true;
    clearWinningHighlights();
    els.rollBtn.disabled = true;
    els.clearBtn.disabled = true;
    els.rebetBtn.disabled = true;

    const roundBets = { ...currentBets };
    lastBets = { ...currentBets };

    els.resultBanner.className = 'hilo-result-banner';
    els.resultBanner.textContent = 'กำลังปิดฝาเขย่า...';

    // Phase 1: Close lid over bowl
    els.bowlLid.classList.remove('lid-open');
    els.bowlLid.classList.add('lid-closed');
    await wait(240);

    // Phase 2: Vigorous shake + sound + mobile haptic vibration
    els.resultBanner.textContent = 'เขย่าไฮโล...';
    els.bowlRig.classList.add('shaking');
    sound.shakeRattle();
    if (navigator.vibrate) {
      try {
        navigator.vibrate([35, 30, 45, 25, 55, 30, 45]);
      } catch {
        // Ignore
      }
    }

    // Roll fair dice while lid is closed
    const dice = [fairRollDie(), fairRollDie(), fairRollDie()];
    const outcome = evaluateHiLo(dice, roundBets);

    await wait(1050);
    els.bowlRig.classList.remove('shaking');

    // Update dice faces underneath lid before revealing
    renderDice(dice, true);

    // Phase 3: Open lid & settle credits in Firebase/Local store
    els.bowlLid.classList.remove('lid-closed');
    els.bowlLid.classList.add('lid-open');
    sound.lidOpen();

    // Highlight winning spots
    for (const spot of els.betSpots) {
      if (outcome.winningSpots.has(spot.dataset.betSpot)) {
        spot.classList.add('win-hit');
      }
    }

    // Add to recent strip
    recentRolls = [outcome, ...recentRolls].slice(0, 8);
    renderRecentStrip();

    // Settle credits
    try {
      const summaryNote = `ไฮโล [${dice.join('-')}] รวม ${outcome.sum} (${outcome.label})`;
      await onSettleRound({
        totalBet: outcome.totalBet,
        totalPayout: outcome.totalPayout,
        summaryNote
      });

      if (outcome.net > 0) {
        sound.win();
        els.resultBanner.className = 'hilo-result-banner win';
        els.resultBanner.textContent = `${outcome.label} · รวม ${outcome.sum} · ชนะ +${formatNumber(outcome.net)} เครดิต`;
      } else if (outcome.net === 0) {
        sound.win();
        els.resultBanner.className = 'hilo-result-banner';
        els.resultBanner.textContent = `${outcome.label} · รวม ${outcome.sum} · คืนทุน`;
      } else {
        sound.lose();
        els.resultBanner.className = 'hilo-result-banner lose';
        els.resultBanner.textContent = `${outcome.label} · รวม ${outcome.sum} · เสีย ${formatNumber(Math.abs(outcome.net))} เครดิต`;
      }
    } catch (err) {
      els.resultBanner.className = 'hilo-result-banner lose';
      els.resultBanner.textContent = err.message || 'ไม่สามารถบันทึกผลได้';
      showToast(err.message || 'บันทึกผลไม่สำเร็จ', 'danger');
    }

    currentBets = {};
    isRolling = false;
    renderBets();
  }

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
    spot.addEventListener('click', () => {
      placeBet(spot.dataset.betSpot);
    });
  }

  // Controls
  els.clearBtn.addEventListener('click', () => {
    if (isRolling) return;
    currentBets = {};
    clearWinningHighlights();
    renderBets();
  });

  els.rebetBtn.addEventListener('click', () => {
    if (isRolling) return;
    const balance = Number(getBalance() || 0);
    const needed = Object.values(lastBets).reduce((s, v) => s + Number(v || 0), 0);
    if (needed <= 0) return;
    if (needed > balance) {
      showToast('เครดิตไม่พอสำหรับวางซ้ำรอบก่อน', 'warning');
      return;
    }
    currentBets = { ...lastBets };
    clearWinningHighlights();
    sound.chip();
    renderBets();
  });

  els.rollBtn.addEventListener('click', rollRound);

  els.soundBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    els.soundLabel.textContent = sound.enabled ? 'เสียงเปิด' : 'เสียงปิด';
    els.soundBtn.classList.toggle('muted', !sound.enabled);
  });

  // Initial render
  renderDice([4, 5, 2], false);
  renderRecentStrip();
  renderBets();
}
