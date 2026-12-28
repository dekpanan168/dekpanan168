# DekPaNan Credit — เว็บไซต์เครดิตเรียลไทม์ (พร้อมอัพขึ้น GitHub Pages)

เว็บไซต์ระบบเครดิตแบบเรียลไทม์ รองรับทั้ง **PC และ Mobile** และออกแบบมาเพื่ออัพโหลดขึ้น **GitHub Pages (`*.github.io`)** ได้ทันทีโดยไม่ต้องมีขั้นตอน Build

## ฟีเจอร์หลัก
- **แอดมิน 1 เครื่อง (`admin.html`)**: ล็อกอินด้วย Username / Password พร้อมระบบ **ล็อคสิทธิ์แอดมิน 1 เครื่อง** (หากเครื่องอื่นพยายามเข้าด้วยรหัสเดียวกันจะถูกบล็อกจนกว่าเครื่องเดิมจะกด "ออกจากระบบ")
- **สุ่ม User อัตโนมัติ (`index.html`)**: ผู้ใช้งานทั่วไปที่เปิดเว็บจะได้รหัสผู้ใช้แบบสุ่ม (เช่น `USR-7K4M92`) ทันทีพร้อมปุ่มคัดลอกรหัส
- **ล็อคเครื่อง PC / Mobile**: เก็บตัวตนล็อคเครื่อง 3 ชั้น (`localStorage` + `IndexedDB` + `Cookie`) คู่กับ **Device Fingerprint** (กู้คืนรหัสผู้ใช้และยอดเครดิตเดิมได้แม้ล้างแคชหรือหมุนจอ)
- **เพิ่ม / ลดเครดิตแบบเรียลไทม์**: แอดมินเพิ่มหรือลดเครดิตแล้ว หน้าจอของผู้ใช้บนมือถือ/PC จะอัพเดทยอดทันทีแบบไม่ต้องรีเฟรช พร้อมแจ้งเตือน
- **ประวัติเพิ่ม / ลดเครดิตต่อเครื่อง**: เก็บประวัติการเพิ่ม/ลดเครดิตแยกตามเครื่อง พร้อมวันเวลา ยอดก่อน-หลัง หมายเหตุ ตัวกรอง และปุ่มส่งออก CSV สำหรับแอดมิน

---

## โครงสร้างไฟล์
```text
├── index.html          # หน้าผู้ใช้งานทั่วไป (สุ่ม User + ล็อคเครื่อง + เครดิตเรียลไทม์ + ประวัติเครื่องนี้)
├── admin.html          # หน้าแอดมิน (ล็อกอิน + ล็อคแอดมิน 1 เครื่อง + เพิ่ม/ลดเครดิต + ประวัติรายเครื่อง)
├── css/
│   └── styles.css      # ดีไซน์รองรับ PC และ Mobile
├── js/
│   ├── config.js       # ตั้งค่า Firebase และรหัสผ่านแอดมิน
│   ├── device-lock.js  # ระบบล็อคเครื่อง PC/Mobile + Device Fingerprint
│   ├── store.js        # ระบบซิงค์เรียลไทม์ (Firebase RTDB + Local Demo Mode)
│   ├── user-app.js     # ลอจิกหน้าผู้ใช้งาน
│   └── admin-app.js    # ลอจิกหน้าแอดมิน
├── database.rules.json # กฎความปลอดภัย Firebase Realtime Database
└── .nojekyll           # ป้องกัน GitHub Pages เพิกเฉยไฟล์
```

---

## บัญชีแอดมินเริ่มต้น
- **Username**: `admin`
- **Password**: `admin1234`

> **วิธีเปลี่ยนรหัสผ่านแอดมิน**: ล็อกอินเข้าหน้า `admin.html` → กดปุ่ม **"ตั้งรหัสผ่าน"** มุมขวาบน → พิมพ์รหัสใหม่เพื่อสร้าง SHA-256 Hash → คัดลอกไปวางแทนที่ `passwordHash` ในไฟล์ `js/config.js`

---

## วิธีอัพขึ้น GitHub Pages (`github.io`) ให้ซิงค์เรียลไทม์ข้ามเครื่อง PC / Mobile

เนื่องจาก GitHub Pages เป็น Static Hosting จึงต้องเชื่อม **Firebase Realtime Database (ใช้งานฟรี Spark Plan)** เพื่อให้แอดมิน 1 เครื่องซิงค์เครดิตเรียลไทม์ไปยังมือถือ/PC ของผู้ใช้ทุกคนได้จริง

### ขั้นที่ 1: สร้าง Firebase Realtime Database (ฟรี ใช้เวลา ~3 นาที)
1. ไปที่ [Firebase Console](https://console.firebase.google.com/) และกด **Create a project**
2. เมนูด้านซ้ายเลือก **Build → Realtime Database → Create Database** (เลือกโซน Singapore `asia-southeast1` เพื่อความเร็วในไทย)
3. เมนูด้านซ้ายเลือก **Build → Authentication → Get started → Email/Password → Enable**
   - กดแท็บ **Users → Add user** สร้างบัญชีแอดมิน 1 บัญชี (เช่น `admin@dekpanan.local` และรหัสผ่านเดียวกับที่ใช้เข้า `admin.html`)
4. ไปที่ **Realtime Database → แท็บ Rules** คัดลอกเนื้อหาจากไฟล์ `database.rules.json` ไปวางแล้วกด **Publish**
   - กฎนี้ช่วยป้องกันไม่ให้ผู้ใช้ทั่วไปแก้เครดิตตัวเองผ่าน F12 / DevTools ได้ (เฉพาะแอดมินที่ล็อกอินแล้วเท่านั้นที่เพิ่ม/ลดเครดิตและเขียนประวัติได้)
5. ไปที่ **Project Settings (รูปเฟือง) → General → Your apps → เลือกไอคอน Web (`</>`)**
   - ลงทะเบียนแอปแล้วคัดลอกค่า `firebaseConfig` (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`)

### ขั้นที่ 2: ใส่ค่า Firebase ลงใน `js/config.js`
เปิดไฟล์ `js/config.js` แล้วกรอกข้อมูล:
```js
admin: {
  username: 'admin',
  passwordHash: 'ใส่ SHA-256 Hash ของรหัสผ่านแอดมิน',
  allowForceTakeover: false,
  firebaseAdminEmail: 'admin@dekpanan.local' // อีเมลที่สร้างใน Firebase Auth
},
firebase: {
  apiKey: 'AIzaSy...',
  authDomain: 'your-project.firebaseapp.com',
  databaseURL: 'https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'your-project',
  storageBucket: 'your-project.appspot.com',
  messagingSenderId: '123456789',
  appId: '1:123456789:web:abcdef'
}
```

### ขั้นที่ 3: อัพขึ้น GitHub และเปิด GitHub Pages
1. สร้าง Repository ใหม่บน GitHub (เช่น `credit-web`)
2. อัพโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้น Repository (หรือใช้ Git push)
3. ไปที่ **Settings → Pages**
   - **Source**: เลือก `Deploy from a branch`
   - **Branch**: เลือก `main` และโฟลเดอร์ `/ (root)` แล้วกด **Save**
4. รอประมาณ 1–2 นาที เว็บจะพร้อมใช้งานที่:
   - หน้าผู้ใช้งานทั่วไป: `https://<username>.github.io/<repo>/`
   - หน้าแอดมิน: `https://<username>.github.io/<repo>/admin.html`

---

## โหมดทดสอบทันที (Local Realtime Mode)
หากยังไม่ได้กรอกค่า Firebase ใน `js/config.js` เว็บจะทำงานในโหมด **Local Realtime** อัตโนมัติ สามารถเปิด `index.html` และ `admin.html` คนละแท็บในเบราว์เซอร์เดียวกันเพื่อทดสอบการสุ่ม User, ล็อคเครื่อง, เพิ่ม/ลดเครดิตเรียลไทม์ และประวัติรายการได้ทันที
