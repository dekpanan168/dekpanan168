/**
 * หน้าผู้ใช้งานทั่วไป (Lobby เลือกเกม + ตั้งชื่อก่อนเข้าเล่น + ไฮโลสด + รูเล็ตสด + กระเป๋าเครดิต)
 */

import { APP_CONFIG } from './config.js';
import { getOrCreateDeviceIdentity } from './device-lock.js';
import {
  getStore,
  getDisplayName,
  formatNumber,
  formatDateTime,
  escapeHtml
} from './store.js';
import { initHiLoGame } from './hilo-game.js';
import { initRouletteGame } from './roulette-game.js';

const els = {
  appTitle: document.getElementById('appTitle'),
  headerPlayerName: document.getElementById('headerPlayerName'),
  modeBanner: document.getElementById('modeBanner'),
  liveBadge: document.getElementById('liveBadge'),

  // Name Gate
  nameGateView: document.getElementById('nameGateView'),
  gateUserCode: document.getElementById('gateUserCode'),
  nameGateForm: document.getElementById('nameGateForm'),
  playerNameInput: document.getElementById('playerNameInput'),
  nameGateError: document.getElementById('nameGateError'),
  nameGateSubmitBtn: document.getElementById('nameGateSubmitBtn'),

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
  userCode: document.getElementById('userCode'),
  deviceTypeLabel: document.getElementById('deviceTypeLabel'),
  deviceLockText: document.getElementById('deviceLockText'),
  totalAdded: document.getElementById('totalAdded'),
  totalSubtracted: document.getElementById('totalSubtracted'),
  historySubtitle: document.getElementById('historySubtitle'),
  historyList: document.getElementById('historyList'),
  filterTabs: Array.from(document.querySelectorAll('[data-filter]')),

  toastContainer: document.getElementById('toastContainer')
};

let store = null;
let currentUser = null;
let activeDeviceId = null;
let activeView = 'lobby';
let lastKnownBalance = null;
let isGameSettling = false;
let allTransactions = [];
let activeFilter = 'all';
let deltaTimer = null;
let flashTimer = null;

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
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

function updateGateVisibility(user) {
  const hasName = Boolean(user && (user.playerName || user.nickname));
  if (!hasName) {
    els.gateUserCode.textContent = user ? user.username : '-';
    els.nameGateView.style.display = 'grid';
    els.playerMainView.style.display = 'none';
  } else {
    els.nameGateView.style.display = 'none';
    els.playerMainView.style.display = 'flex';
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
  els.userCode.textContent = user.username;
  els.deviceTypeLabel.textContent = user.deviceLabel || '-';
  els.deviceLockText.textContent =
    user.deviceType === 'mobile' ? 'ล็อคมือถือนี้แล้ว' : 'ล็อค PC นี้แล้ว';
  els.totalAdded.textContent = `+${formatNumber(user.totalAdded || 0)}`;
  els.totalSubtracted.textContent = `-${formatNumber(user.totalSubtracted || 0)}`;

  updateGateVisibility(user);
}

function renderHistory() {
  const filtered =
    activeFilter === 'all'
      ? allTransactions
      : allTransactions.filter((tx) => tx.type === activeFilter);

  els.historySubtitle.textContent =
    allTransactions.length > 0
      ? `${allTransactions.length.toLocaleString('th-TH')} รายการ`
      : 'แสดงรายการเฉพาะอุปกรณ์ที่ล็อคอยู่';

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
  if (!currentUser || !currentUser.username) return;
  const label = getDisplayName(currentUser);
  const copyText = currentUser.username;
  try {
    await navigator.clipboard.writeText(copyText);
    showToast(`คัดลอกรหัส ${copyText} (${label}) แล้ว`, 'success');
  } catch {
    const temp = document.createElement('textarea');
    temp.value = copyText;
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    temp.remove();
    showToast(`คัดลอกรหัส ${copyText} แล้ว`, 'success');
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

function setupEvents() {
  els.copyCodeBtn.addEventListener('click', copyUserCode);

  els.nameGateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.nameGateError.style.display = 'none';
    const name = els.playerNameInput.value.trim();
    if (!name) {
      els.nameGateError.textContent = 'กรุณากรอกชื่อผู้เล่นก่อนเข้าใช้งาน';
      els.nameGateError.style.display = 'block';
      return;
    }

    els.nameGateSubmitBtn.disabled = true;
    try {
      await store.setPlayerName(activeDeviceId, name);
      if (currentUser) {
        currentUser = { ...currentUser, playerName: name };
        renderUser(currentUser);
      }
      showToast(`ยินดีต้อนรับ ${name}`, 'success');
    } catch (err) {
      els.nameGateError.textContent = err.message || 'ไม่สามารถบันทึกชื่อได้';
      els.nameGateError.style.display = 'block';
    } finally {
      els.nameGateSubmitBtn.disabled = false;
    }
  });

  for (const tab of els.viewTabs) {
    tab.addEventListener('click', () => switchView(tab.dataset.viewTab));
  }

  for (const btn of els.openViewBtns) {
    btn.addEventListener('click', () => switchView(btn.dataset.openView));
  }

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
}

async function bootstrap() {
  els.appTitle.textContent = APP_CONFIG.appName;
  els.creditUnit.textContent = APP_CONFIG.currencyUnit;
  setupEvents();

  els.playerMainView.style.display = 'none';

  try {
    store = await getStore();

    if (store.mode === 'local') {
      els.modeBanner.style.display = 'flex';
    } else {
      els.liveBadge.innerHTML =
        '<span class="status-dot online" aria-hidden="true"></span><span>Cloud สด</span>';
    }

    const identity = await getOrCreateDeviceIdentity();
    // ถ้าเครื่องนี้เพิ่งสลับมาจากหน้าแอดมิน ให้ปลดล็อคและออกจากระบบแอดมินอัตโนมัติทันที
    try {
      const adminFlag = sessionStorage.getItem('dpn_admin_logged_in_v1');
      const curAdmin = await store.getAdminSession();
      if (adminFlag === identity.deviceId || (curAdmin && curAdmin.deviceId === identity.deviceId)) {
        sessionStorage.removeItem('dpn_admin_logged_in_v1');
        await store.releaseAdminSession(identity.deviceId);
      }
    } catch {
      // Ignore
    }

    const user = await store.registerOrRestoreUser(identity);
    activeDeviceId = user.deviceId;
    renderUser(user);

    const settleHandler = async ({ totalBet, totalPayout, summaryNote }) => {
      isGameSettling = true;
      try {
        await store.settleGameRound({
          deviceId: activeDeviceId,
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

    // Initialize Hi-Lo Live Loop
    initHiLoGame({
      store,
      deviceId: activeDeviceId,
      getBalance: () => Number(currentUser ? currentUser.credits : 0),
      onSettleRound: settleHandler,
      showToast,
      isVisible: () => activeView === 'hilo',
      onLobbyStatus: (st) => updateLobbyBadge(els.lobbyHiloStatus, st, 'กำลังเขย่า')
    });

    // Initialize Roulette Live Loop
    initRouletteGame({
      store,
      deviceId: activeDeviceId,
      getBalance: () => Number(currentUser ? currentUser.credits : 0),
      onSettleRound: settleHandler,
      showToast,
      isVisible: () => activeView === 'roulette',
      onLobbyStatus: (st) => updateLobbyBadge(els.lobbyRouletteStatus, st, 'กำลังหมุน')
    });

    store.subscribeUser(activeDeviceId, async (updatedUser) => {
      if (!updatedUser) {
        const freshIdentity = await getOrCreateDeviceIdentity();
        const recreated = await store.registerOrRestoreUser(freshIdentity);
        activeDeviceId = recreated.deviceId;
        lastKnownBalance = Number(recreated.credits || 0);
        renderUser(recreated);
        showToast('แอดมินรีเซ็ตเครื่องนี้แล้ว กรุณาตั้งชื่อใหม่อีกครั้ง', 'warning');
        return;
      }
      renderUser(updatedUser);
    });

    store.subscribeDeviceTransactions(activeDeviceId, (txList) => {
      allTransactions = txList;
      renderHistory();
    });

    const heartbeat = setInterval(() => {
      if (document.visibilityState === 'visible') {
        store.updateUserPresence(activeDeviceId, true).catch(() => {});
      }
    }, 15_000);

    document.addEventListener('visibilitychange', () => {
      store.updateUserPresence(activeDeviceId, document.visibilityState === 'visible').catch(() => {});
    });

    window.addEventListener('pagehide', () => {
      clearInterval(heartbeat);
      store.updateUserPresence(activeDeviceId, false).catch(() => {});
    });
  } catch (err) {
    console.error(err);
    els.playerMainView.style.display = 'flex';
    els.headerPlayerName.textContent = 'เชื่อมต่อไม่สำเร็จ';
    els.views.lobby.innerHTML = `
      <div class="alert-box">
        ไม่สามารถเชื่อมต่อฐานข้อมูลได้: ${escapeHtml(err.message || err)}
      </div>
    `;
  }
}

bootstrap();
