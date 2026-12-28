/**
 * หน้าผู้ใช้งานทั่วไป (สร้างบัญชี/เข้าสู่ระบบด้วย ชื่อผู้ใช้ + PIN 4 หลัก + Lobby + ไฮโล + รูเล็ต)
 * - ไม่ล็อคเครื่อง: ออกจากระบบและสลับบัญชีบน PC/Mobile ได้อิสระ
 */

import { APP_CONFIG } from './config.js';
import { detectDeviceInfo, getOrCreateDeviceIdentity } from './device-lock.js';
import {
  getStore,
  getDisplayName,
  formatNumber,
  formatDateTime,
  escapeHtml
} from './store.js';
import { initHiLoGame } from './hilo-game.js';
import { initRouletteGame } from './roulette-game.js';

const PLAYER_SESSION_KEY = 'dpn_player_session_v1';

const els = {
  appTitle: document.getElementById('appTitle'),
  headerPlayerName: document.getElementById('headerPlayerName'),
  modeBanner: document.getElementById('modeBanner'),
  liveBadge: document.getElementById('liveBadge'),
  playerLogoutBtn: document.getElementById('playerLogoutBtn'),

  // Auth Gate (Login / Register with Username + 4-digit PIN)
  authGateView: document.getElementById('authGateView'),
  authTitle: document.getElementById('authTitle'),
  authSubtitle: document.getElementById('authSubtitle'),
  authTabs: Array.from(document.querySelectorAll('[data-auth-tab]')),
  authError: document.getElementById('authError'),
  playerLoginForm: document.getElementById('playerLoginForm'),
  loginUsernameInput: document.getElementById('loginUsernameInput'),
  loginPinInput: document.getElementById('loginPinInput'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  playerRegisterForm: document.getElementById('playerRegisterForm'),
  regUsernameInput: document.getElementById('regUsernameInput'),
  regPinInput: document.getElementById('regPinInput'),
  regPinConfirmInput: document.getElementById('regPinConfirmInput'),
  regSubmitBtn: document.getElementById('regSubmitBtn'),
  togglePinBtns: Array.from(document.querySelectorAll('[data-toggle-pin]')),

  // Main View & Navigation
  playerMainView: document.getElementById('playerMainView'),
  stripPlayerName: document.getElementById('stripPlayerName'),
  stripUserCode: document.getElementById('stripUserCode'),
  creditBalance: document.getElementById('creditBalance'),
  creditUnit: document.getElementById('creditUnit'),
  creditDelta: document.getElementById('creditDelta'),
  copyCodeBtn: document.getElementById('copyCodeBtn'),

  viewTabs: Array.from(document.querySelectorAll('[data-view-tab]')),
  openViewBtns: Array.from(document.querySelectorAll('[data-open-view]')),
  views: {
    lobby: document.getElementById('view-lobby'),
    hilo: document.getElementById('view-hilo'),
    roulette: document.getElementById('view-roulette'),
    wallet: document.getElementById('view-wallet')
  },
  lobbyHiloStatus: document.getElementById('lobbyHiloStatus'),
  lobbyRouletteStatus: document.getElementById('lobbyRouletteStatus'),

  // Wallet & History
  walletPlayerName: document.getElementById('walletPlayerName'),
  walletLogoutBtn: document.getElementById('walletLogoutBtn'),
  userCode: document.getElementById('userCode'),
  deviceTypeLabel: document.getElementById('deviceTypeLabel'),
  totalAdded: document.getElementById('totalAdded'),
  totalSubtracted: document.getElementById('totalSubtracted'),
  historySubtitle: document.getElementById('historySubtitle'),
  historyList: document.getElementById('historyList'),
  filterTabs: Array.from(document.querySelectorAll('[data-filter]')),

  toastContainer: document.getElementById('toastContainer')
};

let store = null;
let deviceInfo = detectDeviceInfo();
let currentUser = null;
let activeAccountId = null;
let activeView = 'lobby';
let lastKnownBalance = null;
let isGameSettling = false;
let allTransactions = [];
let activeFilter = 'all';
let deltaTimer = null;
let flashTimer = null;
let gamesInitialized = false;
let heartbeatTimer = null;

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function setAuthError(msg) {
  if (!msg) {
    els.authError.style.display = 'none';
    els.authError.textContent = '';
    return;
  }
  els.authError.textContent = msg;
  els.authError.style.display = 'block';
}

function switchAuthTab(tabName) {
  setAuthError('');
  for (const t of els.authTabs) {
    const active = t.dataset.authTab === tabName;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  }
  if (tabName === 'register') {
    els.authTitle.textContent = 'สร้างบัญชีผู้เล่นใหม่';
    els.authSubtitle.textContent = 'ตั้งชื่อผู้ใช้ง่ายๆ พร้อมรหัส PIN 4 หลัก';
    els.playerLoginForm.style.display = 'none';
    els.playerRegisterForm.style.display = 'flex';
    els.regUsernameInput.focus();
  } else {
    els.authTitle.textContent = 'เข้าสู่ระบบผู้เล่น';
    els.authSubtitle.textContent = 'ใช้ชื่อผู้ใช้และรหัส PIN 4 หลัก สลับเครื่องเล่นได้อิสระ';
    els.playerRegisterForm.style.display = 'none';
    els.playerLoginForm.style.display = 'flex';
    els.loginUsernameInput.focus();
  }
}

function switchView(viewName) {
  if (!els.views[viewName]) return;
  activeView = viewName;

  for (const [key, section] of Object.entries(els.views)) {
    section.style.display = key === viewName ? 'flex' : 'none';
  }
  for (const tab of els.viewTabs) {
    const active = tab.dataset.viewTab === viewName;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function animateBalanceChange(prev, next, suppressAdminToast = false) {
  const diff = Math.round((next - prev) * 100) / 100;
  if (diff === 0) return;

  const isAdd = diff > 0;
  els.creditBalance.classList.remove('flash-add', 'flash-subtract');
  void els.creditBalance.offsetWidth;
  els.creditBalance.classList.add(isAdd ? 'flash-add' : 'flash-subtract');

  els.creditDelta.textContent = `${isAdd ? '+' : ''}${formatNumber(diff)}`;
  els.creditDelta.className = `ledger-delta tabular-nums show ${isAdd ? 'add' : 'subtract'}`;

  clearTimeout(flashTimer);
  clearTimeout(deltaTimer);

  flashTimer = setTimeout(() => {
    els.creditBalance.classList.remove('flash-add', 'flash-subtract');
  }, 750);

  deltaTimer = setTimeout(() => {
    els.creditDelta.classList.remove('show');
  }, 3000);

  if (!suppressAdminToast) {
    showToast(
      isAdd
        ? `แอดมินเพิ่มเครดิต +${formatNumber(diff)} ${APP_CONFIG.currencyUnit}`
        : `แอดมินลดเครดิต ${formatNumber(diff)} ${APP_CONFIG.currencyUnit}`,
      isAdd ? 'success' : 'danger'
    );
  }
}

function renderUser(user) {
  if (!user) return;
  const nextBalance = Number(user.credits || 0);

  if (lastKnownBalance !== null && nextBalance !== lastKnownBalance) {
    animateBalanceChange(lastKnownBalance, nextBalance, isGameSettling);
  }
  lastKnownBalance = nextBalance;
  currentUser = user;

  const name = getDisplayName(user);
  els.headerPlayerName.textContent = name;
  els.stripPlayerName.textContent = name;
  els.stripUserCode.textContent = user.username;
  els.walletPlayerName.textContent = name;
  els.creditBalance.textContent = formatNumber(nextBalance);
  els.userCode.textContent = user.deviceId;
  els.deviceTypeLabel.textContent = user.deviceLabel || deviceInfo.deviceLabel;
  els.totalAdded.textContent = `+${formatNumber(user.totalAdded || 0)}`;
  els.totalSubtracted.textContent = `-${formatNumber(user.totalSubtracted || 0)}`;
}

function renderHistory() {
  const filtered =
    activeFilter === 'all'
      ? allTransactions
      : allTransactions.filter((tx) => tx.type === activeFilter);

  els.historySubtitle.textContent =
    allTransactions.length > 0
      ? `${allTransactions.length.toLocaleString('th-TH')} รายการ`
      : 'แสดงรายการเพิ่ม/ลดและผลเกมทั้งหมด';

  if (filtered.length === 0) {
    els.historyList.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">ยังไม่มีประวัติรายการ</div>
        <div class="empty-desc">
          ${
            activeFilter === 'all'
              ? 'เมื่อแอดมินเพิ่ม/ลดเครดิต หรือเล่นเกม รายการจะแสดงที่นี่ทันที'
              : 'ไม่มีรายการในหมวดหมู่ที่เลือก'
          }
        </div>
      </div>
    `;
    return;
  }

  els.historyList.innerHTML = filtered
    .map((tx) => {
      const isAdd = tx.type === 'add';
      const sign = isAdd ? '+' : '-';
      const cls = isAdd ? 'add' : 'subtract';
      const textCls = isAdd ? 'text-positive' : 'text-negative';
      return `
        <article class="history-row">
          <div class="history-left">
            <div class="history-glyph ${cls}" aria-hidden="true">${sign}</div>
            <div class="history-text">
              <div class="history-note">${escapeHtml(tx.note || (isAdd ? 'เพิ่มเครดิต' : 'ลดเครดิต'))}</div>
              <div class="history-time tabular-nums">${escapeHtml(formatDateTime(tx.timestamp))}</div>
            </div>
          </div>
          <div class="history-right">
            <div class="history-amount tabular-nums ${textCls}">${sign}${formatNumber(tx.amount)}</div>
            <div class="history-after tabular-nums">คงเหลือ ${formatNumber(tx.after)}</div>
          </div>
        </article>
      `;
    })
    .join('');
}

async function copyUserCode() {
  if (!currentUser) return;
  const copyText = getDisplayName(currentUser);
  try {
    await navigator.clipboard.writeText(copyText);
    showToast(`คัดลอกชื่อผู้ใช้ "${copyText}" แล้ว`, 'success');
  } catch {
    const temp = document.createElement('textarea');
    temp.value = copyText;
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    temp.remove();
    showToast(`คัดลอกชื่อผู้ใช้ "${copyText}" แล้ว`, 'success');
  }
}

function updateLobbyBadge(el, { phase, remainingSec }, activeLabel) {
  if (!el) return;
  if (phase === 'betting') {
    el.className = 'phase-badge phase-bet tabular-nums';
    el.textContent = `เปิดรับ ${remainingSec}s`;
  } else if (phase === 'shaking' || phase === 'spinning') {
    el.className = 'phase-badge phase-shake';
    el.textContent = activeLabel;
  } else {
    el.className = 'phase-badge phase-result tabular-nums';
    el.textContent = `เปิดผล ${remainingSec}s`;
  }
}

async function handlePlayerLogout() {
  try {
    if (activeAccountId) {
      await store.updateUserPresence(activeAccountId, false);
    }
  } catch {
    // Ignore
  }
  localStorage.removeItem(PLAYER_SESSION_KEY);
  window.location.reload();
}

function enterPlayerApp(user) {
  activeAccountId = user.deviceId;
  localStorage.setItem(PLAYER_SESSION_KEY, activeAccountId);

  els.authGateView.style.display = 'none';
  els.playerMainView.style.display = 'flex';
  els.playerLogoutBtn.style.display = 'inline-flex';
  renderUser(user);

  const settleHandler = async ({ totalBet, totalPayout, summaryNote }) => {
    isGameSettling = true;
    try {
      await store.settleGameRound({
        deviceId: activeAccountId,
        totalBet,
        totalPayout,
        summaryNote
      });
    } finally {
      setTimeout(() => {
        isGameSettling = false;
      }, 300);
    }
  };

  if (!gamesInitialized) {
    gamesInitialized = true;
    initHiLoGame({
      store,
      deviceId: activeAccountId,
      getBalance: () => Number(currentUser ? currentUser.credits : 0),
      onSettleRound: settleHandler,
      showToast,
      isVisible: () => activeView === 'hilo',
      onLobbyStatus: (st) => updateLobbyBadge(els.lobbyHiloStatus, st, 'กำลังเขย่า')
    });

    initRouletteGame({
      store,
      deviceId: activeAccountId,
      getBalance: () => Number(currentUser ? currentUser.credits : 0),
      onSettleRound: settleHandler,
      showToast,
      isVisible: () => activeView === 'roulette',
      onLobbyStatus: (st) => updateLobbyBadge(els.lobbyRouletteStatus, st, 'กำลังหมุน')
    });
  }

  store.subscribeUser(activeAccountId, (updatedUser) => {
    if (!updatedUser) {
      localStorage.removeItem(PLAYER_SESSION_KEY);
      showToast('บัญชีนี้ถูกรีเซ็ตโดยแอดมิน กรุณาเข้าสู่ระบบหรือสร้างบัญชีใหม่', 'warning');
      setTimeout(() => window.location.reload(), 1200);
      return;
    }
    renderUser(updatedUser);
  });

  store.subscribeDeviceTransactions(activeAccountId, (txList) => {
    allTransactions = txList;
    renderHistory();
  });

  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && activeAccountId) {
      store.updateUserPresence(activeAccountId, true).catch(() => {});
    }
  }, 15_000);
}

function setupEvents() {
  els.copyCodeBtn.addEventListener('click', copyUserCode);
  els.playerLogoutBtn.addEventListener('click', handlePlayerLogout);
  els.walletLogoutBtn.addEventListener('click', handlePlayerLogout);

  // Restrict PIN inputs strictly to digits 0-9 (max 4)
  for (const pinEl of [els.loginPinInput, els.regPinInput, els.regPinConfirmInput]) {
    pinEl.addEventListener('input', () => {
      pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 4);
    });
  }

  // Toggle show/hide PIN
  for (const btn of els.togglePinBtns) {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.togglePin);
      if (!target) return;
      target.type = target.type === 'password' ? 'text' : 'password';
    });
  }

  // Switch Login / Register tabs
  for (const tab of els.authTabs) {
    tab.addEventListener('click', () => switchAuthTab(tab.dataset.authTab));
  }

  // Login submit
  els.playerLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const username = els.loginUsernameInput.value.trim();
    const pin = els.loginPinInput.value.trim();

    els.loginSubmitBtn.disabled = true;
    try {
      const user = await store.loginPlayerAccount({ username, pin, deviceInfo });
      enterPlayerApp(user);
      showToast(`ยินดีต้อนรับกลับ ${getDisplayName(user)}`, 'success');
    } catch (err) {
      setAuthError(err.message || 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      els.loginSubmitBtn.disabled = false;
    }
  });

  // Register submit
  els.playerRegisterForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setAuthError('');
    const username = els.regUsernameInput.value.trim();
    const pin = els.regPinInput.value.trim();
    const confirmPin = els.regPinConfirmInput.value.trim();

    if (pin !== confirmPin) {
      setAuthError('รหัส PIN 4 หลักทั้งสองช่องไม่ตรงกัน');
      return;
    }

    els.regSubmitBtn.disabled = true;
    try {
      const user = await store.registerPlayerAccount({ username, pin, deviceInfo });
      enterPlayerApp(user);
      showToast(`สร้างบัญชี "${getDisplayName(user)}" สำเร็จ`, 'success');
    } catch (err) {
      setAuthError(err.message || 'สร้างบัญชีไม่สำเร็จ');
    } finally {
      els.regSubmitBtn.disabled = false;
    }
  });

  // Main navigation & game views
  for (const tab of els.viewTabs) {
    tab.addEventListener('click', () => switchView(tab.dataset.viewTab));
  }
  for (const btn of els.openViewBtns) {
    btn.addEventListener('click', () => switchView(btn.dataset.openView));
  }

  // History filters
  for (const tab of els.filterTabs) {
    tab.addEventListener('click', () => {
      activeFilter = tab.dataset.filter || 'all';
      for (const t of els.filterTabs) {
        const isActive = t === tab;
        t.classList.toggle('active', isActive);
        t.setAttribute('aria-selected', String(isActive));
      }
      renderHistory();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (activeAccountId) {
      store.updateUserPresence(activeAccountId, document.visibilityState === 'visible').catch(() => {});
    }
  });

  window.addEventListener('pagehide', () => {
    clearInterval(heartbeatTimer);
    if (activeAccountId) {
      store.updateUserPresence(activeAccountId, false).catch(() => {});
    }
  });
}

async function bootstrap() {
  els.appTitle.textContent = APP_CONFIG.appName;
  els.creditUnit.textContent = APP_CONFIG.currencyUnit;
  setupEvents();

  els.playerMainView.style.display = 'none';
  els.authGateView.style.display = 'none';

  try {
    store = await getStore();

    if (store.mode === 'local') {
      els.modeBanner.style.display = 'flex';
    } else {
      els.liveBadge.innerHTML =
        '<span class="status-dot online" aria-hidden="true"></span><span>Cloud สด</span>';
    }

    // ถ้าเครื่องนี้เพิ่งสลับมาจากหน้าแอดมิน ให้ปลดล็อคแอดมินอัตโนมัติทันที
    try {
      const devIdentity = await getOrCreateDeviceIdentity();
      const adminFlag = sessionStorage.getItem('dpn_admin_logged_in_v1');
      const curAdmin = await store.getAdminSession();
      if (adminFlag === devIdentity.deviceId || (curAdmin && curAdmin.deviceId === devIdentity.deviceId)) {
        sessionStorage.removeItem('dpn_admin_logged_in_v1');
        await store.releaseAdminSession(devIdentity.deviceId);
      }
    } catch {
      // Ignore
    }

    // พยายามกู้คืนบัญชีที่ล็อกอินค้างไว้ในเครื่องนี้
    const savedAccountId = localStorage.getItem(PLAYER_SESSION_KEY);
    if (savedAccountId) {
      const restored = await store.restorePlayerAccount(savedAccountId, deviceInfo);
      if (restored) {
        enterPlayerApp(restored);
        return;
      }
      localStorage.removeItem(PLAYER_SESSION_KEY);
    }

    // ยังไม่ได้ล็อกอิน -> แสดงหน้าเข้าสู่ระบบ / สร้างบัญชี
    els.headerPlayerName.textContent = 'เข้าสู่ระบบ / สมัครบัญชี';
    els.authGateView.style.display = 'grid';
    els.loginUsernameInput.focus();
  } catch (err) {
    console.error(err);
    els.headerPlayerName.textContent = 'เชื่อมต่อไม่สำเร็จ';
    els.authGateView.style.display = 'grid';
    setAuthError(`ไม่สามารถเชื่อมต่อฐานข้อมูลได้: ${err.message || err}`);
  }
}

bootstrap();
