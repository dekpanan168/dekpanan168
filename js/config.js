/**
 * การตั้งค่าระบบเว็บไซต์เครดิต (GitHub Pages Ready)
 * ------------------------------------------------------------------
 * 1) โหมดทดสอบบนเครื่อง (Local Realtime Mode):
 *    ถ้ายังไม่กรอก firebase.databaseURL ด้านล่าง ระบบจะทำงานในโหมด
 *    Local Realtime อัตโนมัติ (ซิงค์เรียลไทม์ข้ามแท็บในเบราว์เซอร์เดียวกันได้ทันที)
 *
 * 2) โหมดออนไลน์จริงข้ามอุปกรณ์ PC/Mobile บน github.io (Firebase Realtime Database):
 *    ให้นำค่าจาก Firebase Console > Project Settings > Web App มาใส่ใน firebase ด้านล่าง
 *    ดูขั้นตอนละเอียดในไฟล์ README.md
 */

export const APP_CONFIG = {
  appName: 'DekPaNan Credit',
  currencyUnit: 'เครดิต',
  userIdPrefix: 'USR',

  /**
   * บัญชีแอดมิน (1 เครื่อง)
   * ค่าเริ่มต้น:
   *   Username: admin
   *   Password: admin1234
   *
   * หมายเหตุ: เก็บเป็น SHA-256 Hash เพื่อไม่ให้เห็นรหัสผ่านเป็นข้อความตรงๆ
   * สามารถสร้าง Hash ใหม่ได้ในหน้าแอดมิน (เมนู "ตั้งค่ารหัสผ่าน") แล้วนำมาแทนที่ตรงนี้
   */
  admin: {
    username: 'admin',
    // SHA-256 ของ "admin1234"
    passwordHash: 'ac9689e2272427085e35b9d3e3e8bed88cb3434828b43b86fc0596cad4c6e270',

    // ล็อคแอดมิน 1 เครื่องแบบเข้มงวด:
    // false = ถ้ามีเครื่องอื่นล็อกอินอยู่ จะไม่สามารถแย่งเข้าได้จนกว่าเครื่องเดิมจะกด "ออกจากระบบ"
    // true  = อนุญาตให้เครื่องใหม่กด "บังคับย้ายเครื่องแอดมิน" ได้ (กรณีเครื่องเดิมหาย)
    allowForceTakeover: false,

    // ถ้าเปิดใช้ Firebase Email/Password Auth ด้วย ให้ใส่ email ของแอดมินที่นี่ (ไม่บังคับ)
    // ถ้าไม่ใส่ ระบบจะใช้ Firebase Realtime Database ตรงๆ คู่กับ SHA-256 + Admin Lock
    firebaseAdminEmail: 'admin@dekpanan.local'
  },

  /**
   * ตั้งค่า Firebase Realtime Database (ฟรี Spark Plan)
   * เมื่อนำขึ้น github.io เพื่อให้ซิงค์เรียลไทม์ระหว่างแอดมินกับมือถือ/PC ของผู้ใช้จริง
   * ให้กรอกค่าด้านล่างให้ครบ (สำคัญที่สุดคือ apiKey และ databaseURL)
   */
  firebase: {
    apiKey: 'AIzaSyA95oTm1RaF2gFuf4C8k3lZ4gOxBxL1uos',
    authDomain: 'dekpanan168.firebaseapp.com',
    databaseURL: 'https://dekpanan168-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'dekpanan168',
    storageBucket: 'dekpanan168.firebasestorage.app',
    messagingSenderId: '53315992649',
    appId: '1:53315992649:web:1494281d62a1b40e3b1398',
    measurementId: 'G-FHKZD9FYWB'
  }
};

export function isFirebaseConfigured() {
  const fb = APP_CONFIG.firebase;
  return Boolean(
    fb &&
    fb.apiKey &&
    fb.databaseURL &&
    fb.projectId &&
    !fb.apiKey.includes('YOUR_') &&
    !fb.databaseURL.includes('YOUR_')
  );
}
