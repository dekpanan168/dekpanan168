/**
 * หน้าผู้ดูแลระบบ (Admin Console)
 * - ล็อกอินด้วย Username / Password
 * - ล็อคแอดมิน 1 เครื่อง (Single-Device Lock) จนกว่าเครื่องนั้นจะกดออกจากระบบ
 * - ดูรายชื่อเครื่องผู้ใช้งานแบบเรียลไทม์ (PC / Mobile)
 * - เพิ่มและลดเครดิตอัพเดทเรียลไทม์ พร้อมประวัติรายเครื่องและการส่งออก CSV
 */

import { APP_CONFIG } from './config.js';
import { getOrCreateDeviceIdentity, sha256Hex } from './device-lock.js';
import {
  getStore,
  verifyAdminCredentials,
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
  userList: document.getElementById('userList'),

  noSelectionState: document.getElementById('noSelectionState'),
  selectedUserPanel: document.getElementById('selectedUserPanel'),
  selUsername: document.getElementById('selUsername'),
  selOnlineBadge: document.getElementById('selOnlineBadge'),
  selOnlineDot: document.getElementById('selOnlineDot'),
  selOnlineText: document.getElementById('selOnlineText'),
  selDeviceTypeBadge: document.getElementById('selDeviceTypeBadge'),
  selDeviceMeta: document.getElementById('selDeviceMeta'),
  deleteDeviceBtn: document.getElementById('deleteDeviceBtn'),
  nicknameInput: document.getElementById('nicknameInput'),
  saveNicknameBtn: document.getElementById('saveNicknameBtn'),
  selCredits: document.getElementById('selCredits'),
  selTotalAdded: document.getElementById('selTotalAdded'),
  selTotalSubtracted: document.getElementById('selTotalSubtracted'),

  creditForm: document.getElementById('creditForm'),
  opAddBtn: document.getElementById('opAddBtn'),
  opSubBtn: document.getElementById('opSubBtn'),
  quickBtns: Array.from(document.querySelectorAll('[data-quick]')),
  creditAmountInput: document.getElementById('creditAmountInput'),
  creditNoteInput: document.getElementById('creditNoteInput'),
  creditFormError: document.getElementById('creditFormError'),
  creditSubmitBtn: document.getElementById('creditSubmitBtn'),

  selHistoryCount: document.getElementById('selHistoryCount'),
  txFilterTabs: Array.from(document.querySelectorAll('[data-tx-filter]')),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  selHistoryList: document.getElementById('selHistoryList'),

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

let allUsers = [];
let allTransactions = [];
let selectedDeviceId = null;
let selectedDeviceTx = [];

let userSearchQuery = '';
let userFilter = 'all';
let txFilter = 'all';
let currentOp = 'add';
let confirmCallback = null;

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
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

function setLoginError(msg) {
  if (!msg) {
    els.loginError.style.display = 'none';
    els.loginError.textContent = '';
    return;
  }
  els.loginError.textContent = msg;
  els.loginError.style.display = 'block';
}

function setCreditError(msg) {
  if (!msg) {
    els.creditFormError.style.display = 'none';
    els.creditFormError.textContent = '';
    return;
  }
  els.creditFormError.textContent = msg;
  els.creditFormError.style.display = 'block';
}

function updateLockedBanner(session) {
  if (session && session.active && myIdentity && session.deviceId !== myIdentity.deviceId) {
    els.lockedInfoBanner.innerHTML = `
      <strong>บัญชีแอดมินกำลังถูกล็อคอยู่บนเครื่องอื่น</strong><br />
      อุปกรณ์: ${escapeHtml(session.deviceLabel || '-')}<br />
      เวลาเข้าสู่ระบบ: ${escapeHtml(formatDateTime(session.lockedAt))}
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

function setOperation(op) {
  currentOp = op;
  setCreditError('');
  if (op === 'add') {
    els.opAddBtn.className = 'op-btn active-add';
    els.opSubBtn.className = 'op-btn';
    els.creditSubmitBtn.className = 'btn btn-primary btn-block';
    els.creditSubmitBtn.textContent = 'ยืนยันเพิ่มเครดิต (อัพเดทเรียลไทม์)';
  } else {
    els.opAddBtn.className = 'op-btn';
    els.opSubBtn.className = 'op-btn active-subtract';
    els.creditSubmitBtn.className = 'btn btn-danger btn-block';
    els.creditSubmitBtn.textContent = 'ยืนยันลดเครดิต (อัพเดทเรียลไทม์)';
  }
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

function renderUserList() {
  const q = userSearchQuery.trim().toLowerCase();
  const filtered = allUsers.filter((u) => {
    if (userFilter === 'online' && !isUserOnline(u)) return false;
    if (userFilter === 'mobile' && u.deviceType !== 'mobile') return false;
    if (userFilter === 'pc' && u.deviceType !== 'pc') return false;
    if (!q) return true;
    const haystack = [u.username, u.nickname, u.deviceId, u.deviceLabel, u.os, u.browser]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  if (filtered.length === 0) {
    els.userList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-title">${allUsers.length === 0 ? 'ยังไม่มีผู้ใช้งานเข้ามาในระบบ' : 'ไม่พบผู้ใช้งานที่ตรงกับเงื่อนไข'}</div>
        <div class="empty-state-desc">
          ${allUsers.length === 0 ? 'เมื่อมีคนเปิดหน้าเว็บผู้ใช้งาน ระบบจะสุ่มรหัส ล็อคเครื่อง และแสดงที่นี่ทันที' : 'ลองเปลี่ยนคำค้นหาหรือตัวกรองด้านบน'}
        </div>
      </div>
    `;
    return;
  }

  els.userList.innerHTML = filtered
    .map((u) => {
      const online = isUserOnline(u);
      const selected = u.deviceId === selectedDeviceId;
      const typeTag = u.deviceType === 'mobile' ? 'Mobile' : 'PC';
      const nickHtml = u.nickname
        ? `<span class="badge" style="padding: 2px 8px; font-size: 0.72rem;">${escapeHtml(u.nickname)}</span>`
        : '';
      return `
        <button type="button" class="user-row ${selected ? 'selected' : ''}" data-device-id="${escapeHtml(u.deviceId)}">
          <div class="user-row-left">
            <div class="user-row-top">
              <span class="status-dot ${online ? 'online' : 'offline'}" aria-hidden="true"></span>
              <span class="user-code mono">${escapeHtml(u.username)}</span>
              <span class="badge badge-info" style="padding: 2px 7px; font-size: 0.7rem;">${typeTag}</span>
              ${nickHtml}
            </div>
            <div class="user-device-info">
              ${escapeHtml(u.deviceLabel || '-')} • รายการ ${Number(u.txCount || 0).toLocaleString('th-TH')}
            </div>
          </div>
          <div class="user-row-right">
            <div class="user-credit-val tabular-nums">${formatNumber(u.credits || 0)}</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(APP_CONFIG.currencyUnit)}</div>
          </div>
        </button>
      `;
    })
    .join('');

  for (const btn of els.userList.querySelectorAll('.user-row')) {
    btn.addEventListener('click', () => {
      selectDevice(btn.dataset.deviceId);
    });
  }
}

function renderSelectedUser() {
  const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
  if (!user) {
    els.noSelectionState.style.display = 'block';
    els.selectedUserPanel.style.display = 'none';
    return;
  }

  els.noSelectionState.style.display = 'none';
  els.selectedUserPanel.style.display = 'block';

  const online = isUserOnline(user);
  els.selUsername.textContent = user.username;
  els.selOnlineDot.className = `status-dot ${online ? 'online' : 'offline'}`;
  els.selOnlineText.textContent = online ? 'ออนไลน์' : `ล่าสุด ${formatDateTime(user.lastSeen)}`;
  els.selOnlineBadge.className = online ? 'badge badge-success' : 'badge';
  els.selDeviceTypeBadge.textContent = user.deviceType === 'mobile' ? 'Mobile ล็อคเครื่อง' : 'PC ล็อคเครื่อง';
  els.selDeviceMeta.textContent = `${user.deviceLabel || '-'} | ${user.deviceId}`;

  if (document.activeElement !== els.nicknameInput) {
    els.nicknameInput.value = user.nickname || '';
  }

  els.selCredits.textContent = formatNumber(user.credits || 0);
  els.selTotalAdded.textContent = `+${formatNumber(user.totalAdded || 0)}`;
  els.selTotalSubtracted.textContent = `-${formatNumber(user.totalSubtracted || 0)}`;
}

function renderSelectedHistory() {
  const filtered =
    txFilter === 'all'
      ? selectedDeviceTx
      : selectedDeviceTx.filter((tx) => tx.type === txFilter);

  els.selHistoryCount.textContent = `${selectedDeviceTx.length.toLocaleString('th-TH')} รายการ`;

  if (filtered.length === 0) {
    els.selHistoryList.innerHTML = `
      <div class="empty-state" style="padding: 24px 16px;">
        <div class="empty-state-title">ยังไม่มีประวัติการเพิ่ม/ลดเครดิตของเครื่องนี้</div>
      </div>
    `;
    return;
  }

  els.selHistoryList.innerHTML = filtered
    .map((tx) => {
      const isAdd = tx.type === 'add';
      const sign = isAdd ? '+' : '-';
      const cls = isAdd ? 'add' : 'subtract';
      const textCls = isAdd ? 'text-success' : 'text-danger';
      return `
        <article class="history-item">
          <div class="history-left">
            <div class="history-icon ${cls}" aria-hidden="true">${sign}</div>
            <div class="history-info">
              <div class="history-note">${escapeHtml(tx.note || (isAdd ? 'เพิ่มเครดิต' : 'ลดเครดิต'))}</div>
              <div class="history-time tabular-nums">${escapeHtml(formatDateTime(tx.timestamp))}</div>
            </div>
          </div>
          <div class="history-right">
            <div class="history-delta tabular-nums ${textCls}">${sign}${formatNumber(tx.amount)}</div>
            <div class="history-balance tabular-nums">${formatNumber(tx.before)} → ${formatNumber(tx.after)}</div>
          </div>
        </article>
      `;
    })
    .join('');
}

function selectDevice(deviceId) {
  selectedDeviceId = deviceId;
  setCreditError('');

  if (unsubSelTx) {
    unsubSelTx();
    unsubSelTx = null;
  }

  renderUserList();
  renderSelectedUser();

  if (selectedDeviceId) {
    unsubSelTx = store.subscribeDeviceTransactions(selectedDeviceId, (list) => {
      selectedDeviceTx = list;
      renderSelectedHistory();
    });
  }
}

function enterDashboard(session) {
  isLoggedIn = true;
  sessionStorage.setItem(ADMIN_AUTH_FLAG, myIdentity.deviceId);

  els.loginView.style.display = 'none';
  els.dashboardView.style.display = 'block';
  els.logoutBtn.style.display = 'inline-flex';
  els.openPassModalBtn.style.display = 'inline-flex';

  els.activeAdminDeviceText.textContent = `${session.deviceLabel} (เข้าใช้งานเมื่อ ${formatDateTime(session.lockedAt)})`;
  els.activeAdminDeviceId.textContent = session.deviceId;

  if (store.mode === 'local') {
    els.dashModeBanner.style.display = 'flex';
  }

  // Subscribe to all users & transactions in real-time
  if (unsubUsers) unsubUsers();
  if (unsubAllTx) unsubAllTx();

  unsubUsers = store.subscribeAllUsers((users) => {
    allUsers = users;
    if (selectedDeviceId && !users.some((u) => u.deviceId === selectedDeviceId)) {
      selectedDeviceId = null;
      selectedDeviceTx = [];
    }
    renderStats();
    renderUserList();
    renderSelectedUser();
  });

  unsubAllTx = store.subscribeAllTransactions((txs) => {
    allTransactions = txs;
    renderStats();
  });

  // Refresh online badges periodically
  clearInterval(adminHeartbeatTimer);
  adminHeartbeatTimer = setInterval(() => {
    if (!isLoggedIn) return;
    store.heartbeatAdminSession(myIdentity.deviceId).catch(() => {});
    renderStats();
    renderUserList();
    renderSelectedUser();
  }, 15_000);
}

function exitDashboard(reasonMessage = '') {
  isLoggedIn = false;
  sessionStorage.removeItem(ADMIN_AUTH_FLAG);
  clearInterval(adminHeartbeatTimer);

  if (unsubUsers) {
    unsubUsers();
    unsubUsers = null;
  }
  if (unsubAllTx) {
    unsubAllTx();
    unsubAllTx = null;
  }
  if (unsubSelTx) {
    unsubSelTx();
    unsubSelTx = null;
  }

  selectedDeviceId = null;
  selectedDeviceTx = [];

  els.dashboardView.style.display = 'none';
  els.loginView.style.display = 'grid';
  els.logoutBtn.style.display = 'none';
  els.openPassModalBtn.style.display = 'none';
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
    setLoginError('กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน');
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
      setLoginError(
        'ไม่สามารถเข้าสู่ระบบได้ เนื่องจากบัญชีแอดมินกำลังล็อคใช้งานอยู่บนเครื่องอื่น กรุณาออกจากระบบที่เครื่องเดิมก่อน'
      );
      return;
    }

    enterDashboard(claim.session);
    showToast('เข้าสู่ระบบแอดมินสำเร็จ และล็อคสิทธิ์กับเครื่องนี้แล้ว', 'success');
  } catch (err) {
    console.error(err);
    setLoginError(`เกิดข้อผิดพลาดในการเข้าสู่ระบบ: ${err.message || err}`);
  } finally {
    els.loginSubmitBtn.disabled = false;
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

function setupEvents() {
  // Login form
  els.loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleLogin(false);
  });

  els.forceTakeoverBtn.addEventListener('click', () => {
    openConfirmDialog(
      'บังคับย้ายสิทธิ์แอดมินมาเครื่องนี้?',
      'เครื่องแอดมินเดิมจะถูกตัดการเชื่อมต่อทันที คุณต้องการดำเนินการต่อหรือไม่',
      () => handleLogin(true)
    );
  });

  els.togglePasswordBtn.addEventListener('click', () => {
    const isPass = els.adminPassword.type === 'password';
    els.adminPassword.type = isPass ? 'text' : 'password';
  });

  // Logout & unlock admin device
  els.logoutBtn.addEventListener('click', async () => {
    try {
      await store.releaseAdminSession(myIdentity.deviceId);
    } catch {
      // Ignore
    }
    exitDashboard();
    showToast('ออกจากระบบและปลดล็อคเครื่องแอดมินเรียบร้อย', 'success');
  });

  // Search & user filter
  els.userSearchInput.addEventListener('input', (e) => {
    userSearchQuery = e.target.value;
    renderUserList();
  });

  for (const tab of els.userFilterTabs) {
    tab.addEventListener('click', () => {
      userFilter = tab.dataset.userFilter || 'all';
      for (const t of els.userFilterTabs) {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      }
      renderUserList();
    });
  }

  // Operation toggle
  els.opAddBtn.addEventListener('click', () => setOperation('add'));
  els.opSubBtn.addEventListener('click', () => setOperation('subtract'));

  // Quick amount buttons
  for (const btn of els.quickBtns) {
    btn.addEventListener('click', () => {
      els.creditAmountInput.value = btn.dataset.quick;
      setCreditError('');
      els.creditAmountInput.focus();
    });
  }

  // Save nickname
  els.saveNicknameBtn.addEventListener('click', async () => {
    if (!selectedDeviceId) return;
    try {
      await store.updateUserNickname(selectedDeviceId, els.nicknameInput.value);
      showToast('บันทึกชื่อช่วยจำแล้ว', 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกไม่สำเร็จ', 'danger');
    }
  });

  // Credit adjust submit
  els.creditForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setCreditError('');
    if (!selectedDeviceId) return;

    const amount = Number(els.creditAmountInput.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      setCreditError('กรุณาระบุจำนวนเครดิตที่มากกว่า 0');
      return;
    }

    els.creditSubmitBtn.disabled = true;
    try {
      const { user, tx } = await store.adjustCredits({
        deviceId: selectedDeviceId,
        type: currentOp,
        amount,
        note: els.creditNoteInput.value,
        adminUser: APP_CONFIG.admin.username
      });
      els.creditAmountInput.value = '';
      els.creditNoteInput.value = '';
      showToast(
        `${tx.type === 'add' ? 'เพิ่ม' : 'ลด'}เครดิต ${user.username} ${tx.type === 'add' ? '+' : '-'}${formatNumber(tx.amount)} (คงเหลือ ${formatNumber(tx.after)})`,
        tx.type === 'add' ? 'success' : 'danger'
      );
    } catch (err) {
      setCreditError(err.message || 'ไม่สามารถทำรายการได้');
    } finally {
      els.creditSubmitBtn.disabled = false;
    }
  });

  // Per-device tx filters
  for (const tab of els.txFilterTabs) {
    tab.addEventListener('click', () => {
      txFilter = tab.dataset.txFilter || 'all';
      for (const t of els.txFilterTabs) {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      }
      renderSelectedHistory();
    });
  }

  // Export CSV
  els.exportCsvBtn.addEventListener('click', exportDeviceCsv);

  // Delete / Reset Device
  els.deleteDeviceBtn.addEventListener('click', () => {
    const user = allUsers.find((u) => u.deviceId === selectedDeviceId);
    if (!user) return;
    openConfirmDialog(
      `รีเซ็ตเครื่อง ${user.username}?`,
      `ยอดเครดิต (${formatNumber(user.credits)}) และประวัติทั้งหมดของเครื่องนี้จะถูกลบออก และเครื่องนี้จะได้รหัสสุ่มใหม่เมื่อเข้าเว็บอีกครั้ง`,
      async () => {
        try {
          await store.deleteDeviceAndHistory(user.deviceId);
          showToast(`รีเซ็ตเครื่อง ${user.username} เรียบร้อยแล้ว`, 'warning');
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
  els.openPassModalBtn.addEventListener('click', () => {
    els.newPassInput.value = '';
    els.newPassHashOut.value = '';
    els.passwordModal.classList.add('open');
    els.newPassInput.focus();
  });

  els.closePassModalBtn.addEventListener('click', () => {
    els.passwordModal.classList.remove('open');
  });

  els.newPassInput.addEventListener('input', async () => {
    const val = els.newPassInput.value;
    if (!val) {
      els.newPassHashOut.value = '';
      return;
    }
    els.newPassHashOut.value = await sha256Hex(val);
  });

  els.copyHashBtn.addEventListener('click', async () => {
    const hash = els.newPassHashOut.value;
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(hash);
      showToast('คัดลอก SHA-256 Hash แล้ว นำไปใส่ใน js/config.js ได้เลย', 'success');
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

    els.loginDeviceLabel.textContent = `เครื่องนี้: ${myIdentity.deviceLabel}`;

    if (store.mode === 'local') {
      els.loginModeBanner.style.display = 'flex';
      els.adminLiveText.textContent = 'Local เรียลไทม์';
    } else {
      els.adminLiveText.textContent = 'Cloud เรียลไทม์';
    }

    // เฝ้าดูสถานะล็อคแอดมิน 1 เครื่องแบบเรียลไทม์
    store.subscribeAdminSession((session) => {
      updateLockedBanner(session);

      if (isLoggedIn) {
        if (!session || !session.active || session.deviceId !== myIdentity.deviceId) {
          exitDashboard('เซสชันแอดมินของเครื่องนี้ถูกปลดล็อคหรือย้ายไปเครื่องอื่นแล้ว');
        }
      }
    });

    // กู้คืนเซสชันถ้าเครื่องนี้เป็นเครื่องแอดมินที่ล็อคอยู่และเพิ่งรีเฟรชหน้า
    const savedFlag = sessionStorage.getItem(ADMIN_AUTH_FLAG);
    const currentSession = await store.getAdminSession();
    if (
      savedFlag === myIdentity.deviceId &&
      currentSession &&
      currentSession.active &&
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
