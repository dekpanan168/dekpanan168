/**
 * หน้าผู้ใช้งานทั่วไป (User Portal)
 * - สุ่มรหัสผู้ใช้ (User) อัตโนมัติและล็อคติดกับเครื่อง (PC / Mobile)
 * - แสดงยอดเครดิตอัพเดทแบบเรียลไทม์ทันทีที่แอดมินเพิ่มหรือลด
 * - แสดงประวัติการเพิ่ม/ลดเครดิตเฉพาะเครื่องนี้
 */

import { APP_CONFIG } from './config.js';
import { getOrCreateDeviceIdentity } from './device-lock.js';
import {
  getStore,
  formatNumber,
  formatDateTime,
  escapeHtml
} from './store.js';

const els = {
  appTitle: document.getElementById('appTitle'),
  modeBanner: document.getElementById('modeBanner'),
  liveBadge: document.getElementById('liveBadge'),
  creditBalance: document.getElementById('creditBalance'),
  creditUnit: document.getElementById('creditUnit'),
  creditDelta: document.getElementById('creditDelta'),
  deviceLockText: document.getElementById('deviceLockText'),
  userCode: document.getElementById('userCode'),
  deviceTypeLabel: document.getElementById('deviceTypeLabel'),
  deviceShortId: document.getElementById('deviceShortId'),
  copyCodeBtn: document.getElementById('copyCodeBtn'),
  totalAdded: document.getElementById('totalAdded'),
  totalSubtracted: document.getElementById('totalSubtracted'),
  historySubtitle: document.getElementById('historySubtitle'),
  historyList: document.getElementById('historyList'),
  toastContainer: document.getElementById('toastContainer'),
  filterTabs: Array.from(document.querySelectorAll('.filter-tab'))
};

let currentUser = null;
let lastKnownBalance = null;
let allTransactions = [];
let activeFilter = 'all';
let deltaTimer = null;
let flashTimer = null;

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}

function animateBalanceChange(prev, next) {
  const diff = Math.round((next - prev) * 100) / 100;
  if (diff === 0) return;

  const isAdd = diff > 0;
  els.creditBalance.classList.remove('flash-add', 'flash-subtract');
  // Force reflow for crisp restart
  void els.creditBalance.offsetWidth;
  els.creditBalance.classList.add(isAdd ? 'flash-add' : 'flash-subtract');

  els.creditDelta.textContent = `${isAdd ? '+' : ''}${formatNumber(diff)}`;
  els.creditDelta.className = `credit-delta-chip tabular-nums show ${isAdd ? 'add' : 'subtract'}`;

  clearTimeout(flashTimer);
  clearTimeout(deltaTimer);

  flashTimer = setTimeout(() => {
    els.creditBalance.classList.remove('flash-add', 'flash-subtract');
  }, 900);

  deltaTimer = setTimeout(() => {
    els.creditDelta.classList.remove('show');
  }, 3500);

  showToast(
    isAdd
      ? `แอดมินเพิ่มเครดิต +${formatNumber(diff)} ${APP_CONFIG.currencyUnit}`
      : `แอดมินลดเครดิต ${formatNumber(diff)} ${APP_CONFIG.currencyUnit}`,
    isAdd ? 'success' : 'danger'
  );
}

function renderUser(user) {
  if (!user) return;
  const nextBalance = Number(user.credits || 0);

  if (lastKnownBalance !== null && nextBalance !== lastKnownBalance) {
    animateBalanceChange(lastKnownBalance, nextBalance);
  }
  lastKnownBalance = nextBalance;
  currentUser = user;

  els.creditBalance.textContent = formatNumber(nextBalance);
  els.userCode.textContent = user.username;
  els.deviceTypeLabel.textContent = `อุปกรณ์: ${user.deviceLabel || '-'}`;
  els.deviceShortId.textContent = `ID: ${user.deviceId}`;
  els.deviceLockText.textContent =
    user.deviceType === 'mobile' ? 'ล็อคเครื่องมือถือนี้แล้ว' : 'ล็อคเครื่อง PC นี้แล้ว';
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
      ? `ทั้งหมด ${allTransactions.length.toLocaleString('th-TH')} รายการ (เฉพาะอุปกรณ์นี้)`
      : 'แสดงรายการทั้งหมดเฉพาะอุปกรณ์ที่ล็อคอยู่';

  if (filtered.length === 0) {
    els.historyList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-title">ยังไม่มีประวัติรายการ</div>
        <div class="empty-state-desc">
          ${
            activeFilter === 'all'
              ? 'ส่งรหัสผู้ใช้ด้านบนให้แอดมิน เมื่อมีการเพิ่มหรือลดเครดิต รายการจะแสดงที่นี่ทันที'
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
            <div class="history-balance tabular-nums">คงเหลือ ${formatNumber(tx.after)}</div>
          </div>
        </article>
      `;
    })
    .join('');
}

async function copyUserCode() {
  if (!currentUser || !currentUser.username) return;
  try {
    await navigator.clipboard.writeText(currentUser.username);
    showToast(`คัดลอกรหัส ${currentUser.username} แล้ว`, 'success');
  } catch {
    // Fallback for older mobile browsers
    const temp = document.createElement('textarea');
    temp.value = currentUser.username;
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    temp.remove();
    showToast(`คัดลอกรหัส ${currentUser.username} แล้ว`, 'success');
  }
}

function setupEvents() {
  els.copyCodeBtn.addEventListener('click', copyUserCode);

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

  try {
    const store = await getStore();

    if (store.mode === 'local') {
      els.modeBanner.style.display = 'flex';
    } else {
      els.liveBadge.innerHTML =
        '<span class="status-dot online" aria-hidden="true"></span><span>Cloud เรียลไทม์</span>';
    }

    const identity = await getOrCreateDeviceIdentity();
    const user = await store.registerOrRestoreUser(identity);
    const activeDeviceId = user.deviceId;
    renderUser(user);

    // Subscribe real-time user balance
    store.subscribeUser(activeDeviceId, async (updatedUser) => {
      if (!updatedUser) {
        // กรณีแอดมินรีเซ็ต/ลบเครื่องนี้ ให้ลงทะเบียนเครื่องใหม่ทันที
        const freshIdentity = await getOrCreateDeviceIdentity();
        const recreated = await store.registerOrRestoreUser(freshIdentity);
        lastKnownBalance = Number(recreated.credits || 0);
        renderUser(recreated);
        showToast('แอดมินได้รีเซ็ตข้อมูลเครื่องนี้แล้ว ระบบสร้างรหัสใหม่ให้เรียบร้อย', 'warning');
        return;
      }
      renderUser(updatedUser);
    });

    // Subscribe real-time per-device transaction history
    store.subscribeDeviceTransactions(activeDeviceId, (txList) => {
      allTransactions = txList;
      renderHistory();
    });

    // Heartbeat presence (ทุก 15 วินาที)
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
    els.userCode.textContent = 'เชื่อมต่อไม่สำเร็จ';
    els.historyList.innerHTML = `
      <div class="form-alert">
        ไม่สามารถเชื่อมต่อฐานข้อมูลได้: ${escapeHtml(err.message || err)}
      </div>
    `;
  }
}

bootstrap();
