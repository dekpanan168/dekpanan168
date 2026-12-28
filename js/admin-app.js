/**
 * หน้าผู้ดูแลระบบ (Admin Console — Live Player Board + Action Drawer/Sheet)
 * - ล็อกอินด้วย Username / Password + ล็อคแอดมิน 1 เครื่อง
 * - แผงกระดานผู้เล่นแบบช่อง (Tile Grid) เห็นผู้เล่นทุกเครื่องชัดเจน
 * - แตะช่องผู้เล่นเพื่อเปิดเมนูจัดการ: เพิ่มเครดิต / ลดเครดิต / ประวัติเครื่องนี้ / ตั้งค่าเครื่อง
 */

import { APP_CONFIG } from './config.js';
import { getOrCreateDeviceIdentity, sha256Hex } from './device-lock.js';
import {
  getStore,
  verifyAdminCredentials,
  getDisplayName,
  isAdminSessionActive,
  isUserOnline,
  formatNumber,
  formatDateTime,
  escapeHtml
} from './store.js';

const ADMIN_AUTH_FLAG = 'dpn_admin_logged_in_v1';

const els = {
  adminAppTitle: document.getElementById('adminAppTitle'),
  adminLiveText: document.getElementById('adminLiveText'),
  openPassModalBtn: document.getElementById('openPassModalBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  mobileMenuWrap: document.getElementById('mobileMenuWrap'),
  mobileMenuBtn: document.getElementById('mobileMenuBtn'),
  mobileMenuPop: document.getElementById('mobileMenuPop'),
  mobilePassBtn: document.getElementById('mobilePassBtn'),
  mobileLogoutBtn: document.getElementById('mobileLogoutBtn'),

  loginView: document.getElementById('loginView'),
  loginModeBanner: document.getElementById('loginModeBanner'),
  lockedInfoBanner: document.getElementById('lockedInfoBanner'),
  loginError: document.getElementById('loginError'),
  loginForm: document.getElementById('loginForm'),
  adminUsername: document.getElementById('adminUsername'),
  adminPassword: document.getElementById('adminPassword'),
  togglePasswordBtn: document.getElementById('togglePasswordBtn'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  forceTakeoverBtn: document.getElementById('forceTakeoverBtn'),
  loginDeviceLabel: document.getElementById('loginDeviceLabel'),

  dashboardView: document.getElementById('dashboardView'),
  dashModeBanner: document.getElementById('dashModeBanner'),
  activeAdminDeviceText: document.getElementById('activeAdminDeviceText'),
  activeAdminDeviceId: document.getElementById('activeAdminDeviceId'),

  statTotalUsers: document.getElementById('statTotalUsers'),
  statOnlineUsers: document.getElementById('statOnlineUsers'),
  statTotalCredits: document.getElementById('statTotalCredits'),
  statTotalTx: document.getElementById('statTotalTx'),

  userSearchInput: document.getElementById('userSearchInput'),
  userFilterTabs: Array.from(document.querySelectorAll('[data-user-filter]')),
  playerGrid: document.getElementById('playerGrid'),

  // Hi-Lo Table Lock Controls
  hiloModeBtns: Array.from(document.querySelectorAll('[data-hilo-mode]')),
  hiloLockSlider: document.getElementById('hiloLockSlider'),
  hiloLockValueTag: document.getElementById('hiloLockValueTag'),
  hiloLockPctLabel: document.getElementById('hiloLockPctLabel'),

  // Drawer / Bottom Sheet (with fallback IDs for stale browser HTML cache)
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  playerDrawer: document.getElementById('playerDrawer'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerOnlineDot: document.getElementById('drawerOnlineDot'),
  drawerDisplayName: document.getElementById('drawerDisplayName') || document.getElementById('drawerUsername'),
  drawerUserCode: document.getElementById('drawerUserCode') || document.getElementById('drawerDeviceTag'),
  drawerSubtitle: document.getElementById('drawerSubtitle'),
  drawerCredits: document.getElementById('drawerCredits'),
  drawerTotalAdded: document.getElementById('drawerTotalAdded'),
  drawerTotalSubtracted: document.getElementById('drawerTotalSubtracted'),
  menuActionBtns: Array.from(document.querySelectorAll('[data-pane]')),
  drawerPanes: {
    add: document.getElementById('pane-add'),
    subtract: document.getElementById('pane-subtract'),
    history: document.getElementById('pane-history'),
    manage: document.getElementById('pane-manage')
  },

  // Add Pane
  addCreditForm: document.getElementById('addCreditForm'),
  addQuickBtns: Array.from(document.querySelectorAll('[data-add-quick]')),
  addAmountInput: document.getElementById('addAmountInput'),
  addNoteInput: document.getElementById('addNoteInput'),
  addFormError: document.getElementById('addFormError'),
  addSubmitBtn: document.getElementById('addSubmitBtn'),

  // Subtract Pane
  subCreditForm: document.getElementById('subCreditForm'),
  subQuickBtns: Array.from(document.querySelectorAll('[data-sub-quick]')),
  subAllQuickBtn: document.getElementById('subAllQuickBtn'),
  subAmountInput: document.getElementById('subAmountInput'),
  subNoteInput: document.getElementById('subNoteInput'),
  subFormError: document.getElementById('subFormError'),
  subSubmitBtn: document.getElementById('subSubmitBtn'),

  // History Pane
  txFilterTabs: Array.from(document.querySelectorAll('[data-tx-filter]')),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  drawerHistoryCount: document.getElementById('drawerHistoryCount'),
  drawerHistoryList: document.getElementById('drawerHistoryList'),

  // Manage Pane
  nicknameInput: document.getElementById('nicknameInput'),
  saveNicknameBtn: document.getElementById('saveNicknameBtn'),
  resetPinInput: document.getElementById('resetPinInput'),
  saveResetPinBtn: document.getElementById('saveResetPinBtn'),
  copyPlayerCodeBtn: document.getElementById('copyPlayerCodeBtn'),
  manageDeviceId: document.getElementById('manageDeviceId'),
  manageDeviceLabel: document.getElementById('manageDeviceLabel'),
  manageCreatedAt: document.getElementById('manageCreatedAt'),
  manageLastSeen: document.getElementById('manageLastSeen'),
  deleteDeviceBtn: document.getElementById('deleteDeviceBtn'),

  // Modals
  confirmModal: document.getElementById('confirmModal'),
  confirmTitle: document.getElementById('confirmTitle'),
  confirmMessage: document.getElementById('confirmMessage'),
  confirmCancelBtn: document.getElementById('confirmCancelBtn'),
  confirmOkBtn: document.getElementById('confirmOkBtn'),

  passwordModal: document.getElementById('passwordModal'),
  newPassInput: document.getElementById('newPassInput'),
  newPassHashOut: document.getElementById('newPassHashOut'),
  copyHashBtn: document.getElementById('copyHashBtn'),
  closePassModalBtn: document.getElementById('closePassModalBtn'),

  toastContainer: document.getElementById('toastContainer')
};

let store = null;
let myIdentity = null;
let isLoggedIn = false;
let adminHeartbeatTimer = null;
let unsubUsers = null;
let unsubAllTx = null;
let unsubSelTx = null;
let unsubHiloCfg = null;

let allUsers = [];
let allTransactions = [];
let selectedDeviceId = null;
let selectedDeviceTx = [];

let userSearchQuery = '';
let userFilter = 'all';
let txFilter = 'all';
let activeDrawerPane = 'add';
let confirmCallback = null;

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

function openConfirmDialog(title, message, onConfirm) {
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  confirmCallback = onConfirm;
  els.confirmModal.classList.add('open');
}

function closeConfirmDialog() {
  els.confirmModal.classList.remove('open');
  confirmCallback = null;
}

function closeMobileMenu() {
  els.mobileMenuPop.classList.remove('open');
  els.mobileMenuBtn.setAttribute('aria-expanded', 'false');
}

function setLoginError(msg) {
  if (!msg) {
    els.loginError.style.display = 'none';
    els.loginError.textContent = '';
    return;
  }
  els.loginError.textContent = msg;
  els.loginError.style.display = 'block';
}

function setPaneError(el, msg) {
  if (!msg) {
    el.style.display = 'none';
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.style.display = 'block';
}

function updateLockedBanner(session) {
  if (isAdminSessionActive(session) && myIdentity && session.deviceId !== myIdentity.deviceId) {
    els.lockedInfoBanner.innerHTML = `
      <strong>บัญชีแอดมินถูกล็อคอยู่บนเครื่องอื่น</strong><br />
      อุปกรณ์: ${escapeHtml(session.deviceLabel || '-')}<br />
      เข้าสู่ระบบเมื่อ: ${escapeHtml(formatDateTime(session.lockedAt))}
    `;
    els.lockedInfoBanner.style.display = 'block';
    if (APP_CONFIG.admin.allowForceTakeover) {
      els.forceTakeoverBtn.style.display = 'inline-flex';
    }
  } else {
    els.lockedInfoBanner.style.display = 'none';
    els.forceTakeoverBtn.style.display = 'none';
  }
}

function switchDrawerPane(pane) {
  activeDrawerPane = pane;
  setPaneError(els.addFormError, '');
  setPaneError(els.subFormError, '');

  for (const btn of els.menuActionBtns) {
    const isTarget = btn.dataset.pane === pane;
    btn.classList.remove('active', 'active-add', 'active-sub');
    if (isTarget) {
      if (pane === 'add') btn.classList.add('active-add');
      else if (pane === 'subtract') btn.classList.add('active-sub');
      else btn.classList.add('active');
    }
  }

  for (const [key, paneEl] of Object.entries(els.drawerPanes)) {
    paneEl.classList.toggle('active', key === pane);
  }
}

function openPlayerDrawer(deviceId, initialPane = 'add') {
  selectedDeviceId = deviceId;
  els.addAmountInput.value = '';
  els.addNoteInput.value = '';
  els.subAmountInput.value = '';
  els.subNoteInput.value = '';
  switchDrawerPane(initialPane);

  if (unsubSelTx) {
    unsubSelTx();
    unsubSelTx = null;
  }

  renderPlayerGrid();
  renderDrawerHeader();

  unsubSelTx = store.subscribeDeviceTransactions(deviceId, (list) => {
    selectedDeviceTx = list;
    renderDrawerHistory();
  });

  els.drawerBackdrop.classList.add('open');
  els.playerDrawer.classList.add('open');
  document.body.classList.add('sheet-open');
}

function closePlayerDrawer() {
  els.drawerBackdrop.classList.remove('open');
  els.playerDrawer.classList.remove('open');
  document.body.classList.remove('sheet-open');

  if (unsubSelTx) {
    unsubSelTx();
    unsubSelTx = null;
  }
  selectedDeviceId = null;
  selectedDeviceTx = [];
  renderPlayerGrid();
}

function renderStats() {
  const totalUsers = allUsers.length;
  const onlineUsers = allUsers.filter(isUserOnline).length;
  const totalCredits = allUsers.reduce((sum, u) => sum + Number(u.credits || 0), 0);
  const totalTx = allTransactions.length;

  els.statTotalUsers.textContent = totalUsers.toLocaleString('th-TH');
  els.statOnlineUsers.textContent = onlineUsers.toLocaleString('th-TH');
  els.statTotalCredits.textContent = formatNumber(totalCredits);
  els.statTotalTx.textContent = totalTx.toLocaleString('th-TH');
}

function renderPlayerGrid() {
  const q = userSearchQuery.trim().toLowerCase();
  const filtered = allUsers.filter((u) => {
    if (userFilter === 'online' && !isUserOnline(u)) return false;
    if (!q) return true;
    const haystack = [u.playerName, u.nickname, u.username, u.deviceId]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  if (filtered.length === 0) {
    els.playerGrid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <div class="empty-title">${allUsers.length === 0 ? 'ยังไม่มีผู้เล่นเข้ามาในระบบ' : 'ไม่พบผู้เล่นที่ค้นหา'}</div>
        <div class="empty-desc">
          ${allUsers.length === 0 ? 'เมื่อมีผู้เข้าหน้าเว็บผู้เล่น รายชื่อจะแสดงที่นี่ทันที' : 'ลองเปลี่ยนคำค้นหาหรือตัวกรอง'}
        </div>
      </div>
    `;
    return;
  }

  els.playerGrid.innerHTML = filtered
    .map((u) => {
      const online = isUserOnline(u);
      const isSelected = u.deviceId === selectedDeviceId;
      const displayName = getDisplayName(u);

      return `
        <button type="button" class="player-row-card ${isSelected ? 'active' : ''}" data-device-id="${escapeHtml(u.deviceId)}">
          <div class="player-row-left">
            <span class="status-dot ${online ? 'online' : ''}" aria-hidden="true"></span>
            <span class="player-row-name">${escapeHtml(displayName)}</span>
          </div>
          <div class="player-row-right">
            <span class="player-row-credits tabular-nums">${formatNumber(u.credits || 0)}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="text-muted" aria-hidden="true">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </div>
        </button>
      `;
    })
    .join('');

  for (const tile of els.playerGrid.querySelectorAll('.player-row-card')) {
    tile.addEventListener('click', () => {
      openPlayerDrawer(tile.dataset.deviceId, 'add');
    });
  }
}

function renderDrawerHeader() {
  const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
  if (!user) return;

  const online = isUserOnline(user);
  const displayName = getDisplayName(user);
  if (els.drawerOnlineDot) els.drawerOnlineDot.className = `status-dot ${online ? 'online' : ''}`;
  if (els.drawerDisplayName) els.drawerDisplayName.textContent = displayName;
  if (els.drawerUserCode) els.drawerUserCode.textContent = user.username;
  if (els.drawerSubtitle) els.drawerSubtitle.textContent = `${user.deviceLabel || '-'} · ${online ? 'ออนไลน์' : `ล่าสุด ${formatDateTime(user.lastSeen)}`}`;

  if (els.drawerCredits) els.drawerCredits.textContent = formatNumber(user.credits || 0);
  if (els.drawerTotalAdded) els.drawerTotalAdded.textContent = `+${formatNumber(user.totalAdded || 0)}`;
  if (els.drawerTotalSubtracted) els.drawerTotalSubtracted.textContent = `-${formatNumber(user.totalSubtracted || 0)}`;

  if (els.nicknameInput && document.activeElement !== els.nicknameInput) {
    els.nicknameInput.value = user.playerName || user.nickname || '';
  }

  if (els.manageDeviceId) els.manageDeviceId.textContent = user.deviceId;
  if (els.manageDeviceLabel) els.manageDeviceLabel.textContent = user.deviceLabel || '-';
  if (els.manageCreatedAt) els.manageCreatedAt.textContent = formatDateTime(user.createdAt);
  if (els.manageLastSeen) els.manageLastSeen.textContent = online ? 'ออนไลน์อยู่' : formatDateTime(user.lastSeen);
}

function renderDrawerHistory() {
  const filtered =
    txFilter === 'all'
      ? selectedDeviceTx
      : selectedDeviceTx.filter((tx) => tx.type === txFilter);

  els.drawerHistoryCount.textContent = `${selectedDeviceTx.length.toLocaleString('th-TH')} รายการ`;

  if (filtered.length === 0) {
    els.drawerHistoryList.innerHTML = `
      <div class="empty-state" style="padding: 28px 16px;">
        <div class="empty-title">ยังไม่มีประวัติรายการของเครื่องนี้</div>
      </div>
    `;
    return;
  }

  els.drawerHistoryList.innerHTML = filtered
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
            <div class="history-after tabular-nums">${formatNumber(tx.before)} → ${formatNumber(tx.after)}</div>
          </div>
        </article>
      `;
    })
    .join('');
}

function enterDashboard(session) {
  isLoggedIn = true;
  sessionStorage.setItem(ADMIN_AUTH_FLAG, myIdentity.deviceId);

  els.loginView.style.display = 'none';
  els.dashboardView.style.display = 'flex';
  els.logoutBtn.style.display = 'inline-flex';
  els.openPassModalBtn.style.display = 'inline-flex';
  els.mobileMenuWrap.style.display = '';

  els.activeAdminDeviceText.textContent = `${session.deviceLabel} (${formatDateTime(session.lockedAt)})`;
  els.activeAdminDeviceId.textContent = session.deviceId;

  if (store.mode === 'local') {
    els.dashModeBanner.style.display = 'flex';
  }

  if (unsubUsers) unsubUsers();
  if (unsubAllTx) unsubAllTx();

  unsubUsers = store.subscribeAllUsers((users) => {
    allUsers = users;
    if (selectedDeviceId && !users.some((u) => u.deviceId === selectedDeviceId)) {
      closePlayerDrawer();
    }
    renderStats();
    renderPlayerGrid();
    if (selectedDeviceId) renderDrawerHeader();
  });

  unsubAllTx = store.subscribeAllTransactions((txs) => {
    allTransactions = txs;
    renderStats();
  });

  if (unsubHiloCfg) unsubHiloCfg();
  unsubHiloCfg = store.subscribeHiLoConfig((cfg) => {
    renderHiLoLockConfig(cfg);
  });

  clearInterval(adminHeartbeatTimer);
  adminHeartbeatTimer = setInterval(() => {
    if (!isLoggedIn) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      handleAutoLogout('ออฟไลน์: ระบบออกจากหน้าแอดมินอัตโนมัติแล้ว');
      return;
    }
    store.heartbeatAdminSession(myIdentity.deviceId).catch(() => {});
    renderStats();
    renderPlayerGrid();
    if (selectedDeviceId) renderDrawerHeader();
  }, 10_000);
}

function exitDashboard(reasonMessage = '') {
  isLoggedIn = false;
  sessionStorage.removeItem(ADMIN_AUTH_FLAG);
  clearInterval(adminHeartbeatTimer);
  closePlayerDrawer();
  closeMobileMenu();

  if (unsubUsers) {
    unsubUsers();
    unsubUsers = null;
  }
  if (unsubAllTx) {
    unsubAllTx();
    unsubAllTx = null;
  }
  if (unsubHiloCfg) {
    unsubHiloCfg();
    unsubHiloCfg = null;
  }

  els.dashboardView.style.display = 'none';
  els.loginView.style.display = 'grid';
  els.logoutBtn.style.display = 'none';
  els.openPassModalBtn.style.display = 'none';
  els.mobileMenuWrap.style.display = 'none';
  els.adminPassword.value = '';

  if (reasonMessage) {
    setLoginError(reasonMessage);
  }
}

async function handleLogin(force = false) {
  setLoginError('');
  const username = els.adminUsername.value.trim();
  const password = els.adminPassword.value;

  if (!username || !password) {
    setLoginError('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
    return;
  }

  els.loginSubmitBtn.disabled = true;
  try {
    const valid = await verifyAdminCredentials(username, password);
    if (!valid) {
      setLoginError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      return;
    }

    if (store.signInFirebaseAdminIfEnabled) {
      await store.signInFirebaseAdminIfEnabled(password);
    }

    const claim = await store.claimAdminSession({
      username,
      deviceId: myIdentity.deviceId,
      deviceLabel: myIdentity.deviceLabel,
      os: myIdentity.os,
      browser: myIdentity.browser,
      force
    });

    if (!claim.ok) {
      updateLockedBanner(claim.lockedBy);
      setLoginError('บัญชีแอดมินถูกล็อคอยู่บนเครื่องอื่น กรุณาออกจากระบบที่เครื่องเดิมก่อน');
      return;
    }

    enterDashboard(claim.session);
    showToast('เข้าสู่ระบบแอดมินและล็อคเครื่องนี้แล้ว', 'success');
  } catch (err) {
    console.error(err);
    setLoginError(`เข้าสู่ระบบไม่สำเร็จ: ${err.message || err}`);
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
}

async function handleAutoLogout(reasonMessage = '') {
  if (!isLoggedIn) return;
  closeMobileMenu();
  try {
    await store.releaseAdminSession(myIdentity.deviceId);
  } catch {
    // Ignore
  }
  exitDashboard(reasonMessage);
}

async function handleLogout() {
  closeMobileMenu();
  try {
    await store.releaseAdminSession(myIdentity.deviceId);
  } catch {
    // Ignore
  }
  exitDashboard();
  showToast('ออกจากระบบและปลดล็อคเครื่องแอดมินแล้ว', 'success');
}

async function submitCreditChange({ type, amountInput, noteInput, errorEl, submitBtn }) {
  setPaneError(errorEl, '');
  if (!selectedDeviceId) return;

  const amount = Number(amountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    setPaneError(errorEl, 'กรุณาระบุจำนวนเครดิตที่มากกว่า 0');
    return;
  }

  submitBtn.disabled = true;
  try {
    const { user, tx } = await store.adjustCredits({
      deviceId: selectedDeviceId,
      type,
      amount,
      note: noteInput.value,
      adminUser: APP_CONFIG.admin.username
    });
    amountInput.value = '';
    noteInput.value = '';
    showToast(
      `${tx.type === 'add' ? 'เพิ่ม' : 'ลด'}เครดิต ${user.username} ${tx.type === 'add' ? '+' : '-'}${formatNumber(tx.amount)} (คงเหลือ ${formatNumber(tx.after)})`,
      tx.type === 'add' ? 'success' : 'danger'
    );
  } catch (err) {
    setPaneError(errorEl, err.message || 'ไม่สามารถทำรายการได้');
  } finally {
    submitBtn.disabled = false;
  }
}

function exportDeviceCsv() {
  const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
  if (!user || selectedDeviceTx.length === 0) {
    showToast('ยังไม่มีประวัติรายการให้ส่งออก', 'warning');
    return;
  }
  const header = ['TxID', 'Timestamp', 'UserCode', 'DeviceID', 'Type', 'Amount', 'Before', 'After', 'Note', 'Admin'];
  const rows = selectedDeviceTx.map((tx) => [
    tx.id,
    new Date(tx.timestamp).toISOString(),
    tx.username,
    tx.deviceId,
    tx.type === 'add' ? 'ADD' : 'SUBTRACT',
    tx.amount,
    tx.before,
    tx.after,
    `"${String(tx.note || '').replaceAll('"', '""')}"`,
    tx.adminUser || ''
  ]);
  const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `credit-history-${user.username}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`ส่งออกประวัติของ ${user.username} แล้ว`, 'success');
}

function renderHiLoLockConfig(cfg) {
  const mode = (cfg && cfg.mode) || 'balanced';
  const strength = mode === 'fair' ? 0 : Math.max(0, Math.min(95, Number(cfg && cfg.lockStrength !== undefined ? cfg.lockStrength : 70)));
  if (els.hiloLockSlider) els.hiloLockSlider.value = String(strength);
  if (els.hiloLockPctLabel) els.hiloLockPctLabel.textContent = `${strength}%`;
  if (els.hiloLockValueTag) {
    els.hiloLockValueTag.textContent = mode === 'fair' || strength === 0 ? 'สุ่มปกติ' : `ล็อค ${strength}%`;
  }
  for (const btn of els.hiloModeBtns) {
    btn.classList.toggle('active', btn.dataset.hiloMode === mode);
  }
}

async function applyHiLoLockConfig(mode, lockStrength) {
  try {
    const saved = await store.updateHiLoConfig({ mode, lockStrength });
    renderHiLoLockConfig(saved);
    showToast(
      saved.mode === 'fair' || saved.lockStrength === 0
        ? 'ปรับโต๊ะไฮโลเป็นโหมดสุ่มปกติแล้ว'
        : `ปรับระดับล็อคโต๊ะไฮโลเป็น ${saved.lockStrength}% แล้ว`,
      'success'
    );
  } catch (err) {
    showToast(err.message || 'บันทึกการตั้งค่าโต๊ะไม่สำเร็จ', 'danger');
  }
}

function openPasswordModal() {
  closeMobileMenu();
  els.newPassInput.value = '';
  els.newPassHashOut.value = '';
  els.passwordModal.classList.add('open');
  els.newPassInput.focus();
}

function setupEvents() {
  // Login & Password Toggle
  els.loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleLogin(false);
  });

  els.forceTakeoverBtn.addEventListener('click', () => {
    openConfirmDialog(
      'บังคับย้ายสิทธิ์แอดมินมาเครื่องนี้',
      'เครื่องแอดมินเดิมจะถูกตัดการเชื่อมต่อทันที ต้องการดำเนินการต่อหรือไม่',
      () => handleLogin(true)
    );
  });

  els.togglePasswordBtn.addEventListener('click', () => {
    els.adminPassword.type = els.adminPassword.type === 'password' ? 'text' : 'password';
  });

  // Topbar Actions (Desktop + Mobile Menu)
  els.logoutBtn.addEventListener('click', handleLogout);
  els.mobileLogoutBtn.addEventListener('click', handleLogout);
  els.openPassModalBtn.addEventListener('click', openPasswordModal);
  els.mobilePassBtn.addEventListener('click', openPasswordModal);

  // ออกจากระบบแอดมินอัตโนมัติเมื่อกดลิงก์ออกไปหน้าผู้เล่น
  for (const link of document.querySelectorAll('a[href="./index.html"]')) {
    link.addEventListener('click', async (e) => {
      if (!isLoggedIn) return;
      e.preventDefault();
      await handleAutoLogout();
      window.location.href = './index.html';
    });
  }

  // ออฟไลน์หรือปิดหน้าต่าง -> ออกจากระบบและปลดล็อคแอดมินอัตโนมัติ
  window.addEventListener('offline', () => {
    if (isLoggedIn) {
      handleAutoLogout('การเชื่อมต่อหลุด (ออฟไลน์) ระบบออกจากระบบแอดมินอัตโนมัติแล้ว');
    }
  });

  window.addEventListener('pagehide', () => {
    if (isLoggedIn && store && myIdentity) {
      sessionStorage.removeItem(ADMIN_AUTH_FLAG);
      store.releaseAdminSession(myIdentity.deviceId).catch(() => {});
    }
  });

  els.mobileMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = els.mobileMenuPop.classList.toggle('open');
    els.mobileMenuBtn.setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('click', (e) => {
    if (!els.mobileMenuWrap.contains(e.target)) {
      closeMobileMenu();
    }
  });

  // Board Search & Filter
  els.userSearchInput.addEventListener('input', (e) => {
    userSearchQuery = e.target.value;
    renderPlayerGrid();
  });

  // Hi-Lo Table Lock Controls
  for (const btn of els.hiloModeBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.hiloMode;
      const preset = mode === 'fair' ? 0 : mode === 'strict' ? 90 : 70;
      applyHiLoLockConfig(mode, preset);
    });
  }

  if (els.hiloLockSlider) {
    els.hiloLockSlider.addEventListener('input', () => {
      const val = Number(els.hiloLockSlider.value);
      if (els.hiloLockPctLabel) els.hiloLockPctLabel.textContent = `${val}%`;
    });
    els.hiloLockSlider.addEventListener('change', () => {
      const val = Number(els.hiloLockSlider.value);
      const mode = val === 0 ? 'fair' : val >= 85 ? 'strict' : 'balanced';
      applyHiLoLockConfig(mode, val);
    });
  }

  for (const tab of els.userFilterTabs) {
    tab.addEventListener('click', () => {
      userFilter = tab.dataset.userFilter || 'all';
      for (const t of els.userFilterTabs) {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      }
      renderPlayerGrid();
    });
  }

  // Drawer Open / Close / Action Menu Tabs
  els.closeDrawerBtn.addEventListener('click', closePlayerDrawer);
  els.drawerBackdrop.addEventListener('click', closePlayerDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (els.confirmModal.classList.contains('open')) closeConfirmDialog();
      else if (els.passwordModal.classList.contains('open')) els.passwordModal.classList.remove('open');
      else if (els.playerDrawer.classList.contains('open')) closePlayerDrawer();
    }
  });

  for (const btn of els.menuActionBtns) {
    btn.addEventListener('click', () => {
      switchDrawerPane(btn.dataset.pane);
    });
  }

  // Add Credits Quick Chips & Submit
  for (const btn of els.addQuickBtns) {
    btn.addEventListener('click', () => {
      els.addAmountInput.value = btn.dataset.addQuick;
      setPaneError(els.addFormError, '');
    });
  }

  els.addCreditForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitCreditChange({
      type: 'add',
      amountInput: els.addAmountInput,
      noteInput: els.addNoteInput,
      errorEl: els.addFormError,
      submitBtn: els.addSubmitBtn
    });
  });

  // Subtract Credits Quick Chips & Submit
  for (const btn of els.subQuickBtns) {
    btn.addEventListener('click', () => {
      els.subAmountInput.value = btn.dataset.subQuick;
      setPaneError(els.subFormError, '');
    });
  }

  els.subAllQuickBtn.addEventListener('click', () => {
    const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
    if (!user) return;
    els.subAmountInput.value = Number(user.credits || 0);
    setPaneError(els.subFormError, '');
  });

  els.subCreditForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitCreditChange({
      type: 'subtract',
      amountInput: els.subAmountInput,
      noteInput: els.subNoteInput,
      errorEl: els.subFormError,
      submitBtn: els.subSubmitBtn
    });
  });

  // Per-Device History Filter & CSV
  for (const tab of els.txFilterTabs) {
    tab.addEventListener('click', () => {
      txFilter = tab.dataset.txFilter || 'all';
      for (const t of els.txFilterTabs) {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      }
      renderDrawerHistory();
    });
  }

  els.exportCsvBtn.addEventListener('click', exportDeviceCsv);

  // Manage Device Actions
  els.saveNicknameBtn.addEventListener('click', async () => {
    if (!selectedDeviceId) return;
    try {
      const val = els.nicknameInput.value.trim();
      if (val) {
        await store.setPlayerName(selectedDeviceId, val);
      } else {
        await store.updateUserNickname(selectedDeviceId, '');
      }
      showToast('บันทึกชื่อผู้เล่นแล้ว', 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกไม่สำเร็จ', 'danger');
    }
  });

  if (els.resetPinInput) {
    els.resetPinInput.addEventListener('input', () => {
      els.resetPinInput.value = els.resetPinInput.value.replace(/\D/g, '').slice(0, 4);
    });
  }

  if (els.saveResetPinBtn) {
    els.saveResetPinBtn.addEventListener('click', async () => {
      if (!selectedDeviceId) return;
      const newPin = els.resetPinInput.value.trim();
      if (!/^\d{4}$/.test(newPin)) {
        showToast('กรุณากรอก PIN ตัวเลข 4 หลัก', 'warning');
        return;
      }
      try {
        await store.resetPlayerPin(selectedDeviceId, newPin);
        els.resetPinInput.value = '';
        showToast(`ตั้งรหัส PIN ใหม่เป็น ${newPin} เรียบร้อยแล้ว`, 'success');
      } catch (err) {
        showToast(err.message || 'ตั้ง PIN ไม่สำเร็จ', 'danger');
      }
    });
  }

  els.copyPlayerCodeBtn.addEventListener('click', async () => {
    const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
    if (!user) return;
    try {
      await navigator.clipboard.writeText(user.username);
      showToast(`คัดลอกรหัส ${user.username} แล้ว`, 'success');
    } catch {
      const temp = document.createElement('textarea');
      temp.value = user.username;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
      showToast(`คัดลอกรหัส ${user.username} แล้ว`, 'success');
    }
  });

  els.deleteDeviceBtn.addEventListener('click', () => {
    const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
    if (!user) return;
    openConfirmDialog(
      `รีเซ็ตเครื่อง ${user.username}`,
      `ยอดเครดิต (${formatNumber(user.credits)}) และประวัติทั้งหมดของเครื่องนี้จะถูกลบออก`,
      async () => {
        try {
          await store.deleteDeviceAndHistory(user.deviceId);
          closePlayerDrawer();
          showToast(`รีเซ็ตเครื่อง ${user.username} เรียบร้อย`, 'warning');
        } catch (err) {
          showToast(err.message || 'ลบข้อมูลไม่สำเร็จ', 'danger');
        }
      }
    );
  });

  // Confirm Dialog
  els.confirmCancelBtn.addEventListener('click', closeConfirmDialog);
  els.confirmOkBtn.addEventListener('click', async () => {
    const fn = confirmCallback;
    closeConfirmDialog();
    if (fn) await fn();
  });

  // Password Hash Modal
  els.closePassModalBtn.addEventListener('click', () => {
    els.passwordModal.classList.remove('open');
  });

  els.newPassInput.addEventListener('input', async () => {
    const val = els.newPassInput.value;
    els.newPassHashOut.value = val ? await sha256Hex(val) : '';
  });

  els.copyHashBtn.addEventListener('click', async () => {
    const hash = els.newPassHashOut.value;
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(hash);
      showToast('คัดลอก SHA-256 Hash แล้ว', 'success');
    } catch {
      els.newPassHashOut.select();
      document.execCommand('copy');
      showToast('คัดลอก SHA-256 Hash แล้ว', 'success');
    }
  });
}

async function bootstrap() {
  els.adminAppTitle.textContent = `${APP_CONFIG.appName} Admin`;
  setupEvents();

  try {
    store = await getStore();
    myIdentity = await getOrCreateDeviceIdentity();

    els.loginDeviceLabel.textContent = myIdentity.deviceLabel;

    if (store.mode === 'local') {
      els.loginModeBanner.style.display = 'flex';
      els.adminLiveText.textContent = 'Local สด';
    } else {
      els.adminLiveText.textContent = 'Cloud สด';
    }

    store.subscribeAdminSession((session) => {
      updateLockedBanner(session);

      if (isLoggedIn) {
        if (!isAdminSessionActive(session) || session.deviceId !== myIdentity.deviceId) {
          exitDashboard('เซสชันแอดมินหมดเวลา ออฟไลน์ หรือถูกปลดล็อคแล้ว');
        }
      }
    });

    const savedFlag = sessionStorage.getItem(ADMIN_AUTH_FLAG);
    const currentSession = await store.getAdminSession();
    if (
      savedFlag === myIdentity.deviceId &&
      isAdminSessionActive(currentSession) &&
      currentSession.deviceId === myIdentity.deviceId
    ) {
      enterDashboard(currentSession);
    }
  } catch (err) {
    console.error(err);
    setLoginError(`ไม่สามารถเชื่อมต่อฐานข้อมูลได้: ${err.message || err}`);
  }
}

bootstrap();
