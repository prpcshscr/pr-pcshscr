# คู่มือติดตั้งและ Deployment (ภาษาไทย)

> ห้าม Deploy เป็น Production หรือเปลี่ยนสิทธิ์ Google Drive โดยไม่ได้รับอนุญาตจากผู้รับผิดชอบระบบของโรงเรียน
> ให้ติดตั้งในบัญชี/โฟลเดอร์ทดสอบก่อนเสมอ (APP_ENV=test)

## 1. สิ่งที่ต้องมี
- บัญชี Google Workspace ของโรงเรียน (แนะนำบัญชีกลางของงานประชาสัมพันธ์ เป็นเจ้าของสคริปต์ ฐานข้อมูล และโฟลเดอร์)
- Node.js 18 ขึ้นไป, Git
- เปิดใช้ Google Apps Script API ที่ https://script.google.com/home/usersettings

## 1.1 Node.js บนเครื่องนี้
ติดตั้งแบบพกพาจาก nodejs.org (v26.14.0, ตรวจ SHA-256 แล้ว) ที่ `%LOCALAPPDATA%\Programs\node-v26.14.0-win-x64` และเพิ่มใน PATH ของผู้ใช้
(เปิด Terminal ใหม่เพื่อให้ `node`/`npm` ใช้งานได้)

## 2. เตรียมโปรเจกต์
```powershell
npm install
```
```powershell
npx clasp login
```
```powershell
npx clasp create --type webapp --title "PR-PCSHSCR" --rootDir dist
```
จากนั้นแก้ `.clasp.json` ให้มี `rootDir: "dist"` และ `filePushOrder` ตาม `.clasp.json.example` (จำเป็น: Config.gs ต้องโหลดก่อน)

## 3. Build และ Push
```powershell
npm run validate
```
```powershell
npm test
```
```powershell
npm run push
```

## 3.1 ทางเลือก: ติดตั้งแบบคัดลอก-วาง (ไม่ใช้ clasp)
```powershell
npm run bundle
```
ได้โฟลเดอร์ `deploy/` (ไม่ถูกส่งขึ้น Git): `Code.gs` (รวมทุกไฟล์ .gs ตามลำดับที่ถูกต้อง), `index.html`, `login.html`, `appsscript.json`
และขั้นตอนใน `deploy/ติดตั้ง.txt` — วางทั้ง 4 ไฟล์ในโปรเจกต์ Apps Script แล้วทำข้อ 4–7 ด้านล่างต่อ

## 4. ตั้งค่า Script Properties
Apps Script Editor → Project Settings → Script Properties

| Key | ค่า | หมายเหตุ |
|---|---|---|
| ADMIN_EMAIL | อีเมลเจ้าของสคริปต์ | ต้องตรงกับบัญชีที่รัน Setup |
| ALLOWED_DOMAINS | เช่น `pcshscr.ac.th` (คั่นด้วย , ได้) | ว่าง = ปฏิเสธทุกคน |
| APP_ENV | `test` หรือ `production` | |
| ROOT_FOLDER_ID | (ไม่บังคับ) ID โฟลเดอร์ใน Shared Drive | ถ้าไม่ใส่ ระบบสร้างโฟลเดอร์ PR-PCSHSCR ใน My Drive |
| SPREADSHEET_ID | ไม่ต้องใส่ | Setup สร้างและบันทึกให้ |
| AI_PROVIDER | `gemini` (แนะนำ), `openai` หรือ `none` | |
| AI_MODEL | ชื่อ Model ของผู้ให้บริการ (ระบบไม่กำหนดรุ่นตายตัว) | ดูชื่อ Model ปัจจุบันจากเอกสารของผู้ให้บริการ |
| GEMINI_API_KEY / OPENAI_API_KEY | API Key | ใส่เฉพาะใน Script Properties ห้ามใส่ใน Sheet หรือ Git |
| LINE_CHANNEL_ACCESS_TOKEN | ยังไม่ใช้ | |
| TIMEZONE | `Asia/Bangkok` | Setup ใส่ค่าเริ่มต้นให้ |

## 5. รัน Setup
ใน Apps Script Editor เลือกฟังก์ชัน `runSetup` แล้วกด Run (อนุญาตสิทธิ์ตามที่ระบบขอ) ระบบจะ
สร้างโฟลเดอร์ Drive → Spreadsheet `PR-PCSHSCR_DATABASE` และทุก Sheet → Roles/Permissions/Settings/ข้อมูลอ้างอิง →
เพิ่ม Super Admin จาก ADMIN_EMAIL → Trigger (Queue ทุก 5 นาที, SLA ทุกชั่วโมง, Backup ทุกวัน 02:00) → ตรวจสอบการติดตั้ง
ผลลัพธ์ดูได้ที่ Execution log. รันซ้ำได้อย่างปลอดภัย (Idempotent) แต่ต้องตั้ง `SETUP_LOCK=UNLOCKED` ก่อน
ตรวจสอบภายหลังได้ด้วย `runVerifyInstallation`

## 5.1 ตรวจสอบระบบ (Diagnostics)
รัน `runDiagnostics` ใน Editor หรือเมนู "ตั้งค่าระบบ" → "ตรวจสอบระบบ" ในเว็บ ระบบตรวจ: Script Properties, ตัวตนผู้ใช้, ชีต/คอลัมน์/โฟลเดอร์/Trigger,
เวลาอ่านแต่ละตาราง, Lock/Cache, Drive (สร้าง-คัดลอก-ลบไฟล์ทดสอบ), PDF ภาษาไทย, XLSX, โควตาอีเมล, คิวงาน, การสำรองข้อมูล และ AI (ทดสอบจริงได้ 1 ครั้ง)
ใช้ร่วมกับ [UAT_CHECKLIST.md](UAT_CHECKLIST.md)

## 6. Deploy Web App (ทดสอบ)
Deploy → New deployment → Web app → Execute as: **Me** → Who has access: **Anyone within [โดเมนโรงเรียน]**

## 7. ทดสอบการยืนยันตัวตน (บังคับก่อน Production)
1. เปิด URL ด้วยบัญชีเจ้าของ → ต้องเห็นชื่อ "ผู้ดูแลระบบ" มุมขวาบน
2. เพิ่มผู้ใช้ทดสอบอีกบัญชีในเมนู "ผู้ใช้งานและสิทธิ์" แล้วเปิด URL ด้วยบัญชีนั้น (หน้าต่าง Incognito) → ต้องเห็นชื่อของบัญชีทดสอบ
3. เปิดด้วยบัญชีที่ไม่ได้ลงทะเบียน → ต้องเห็นหน้า "ไม่สามารถเข้าสู่ระบบได้"
หากข้อ 2 แสดงอีเมลว่างหรือเป็นของเจ้าของ **ห้ามใช้งานจริง** ให้ดู SECURITY.md (Fallback: Google Identity token)

## 7.1 โหมด GitHub Pages (หน้าเว็บบน github.io + ข้อมูลจริงใน Google Sheets/Drive)
หน้าเว็บ `app/` บน GitHub Pages เรียก Apps Script Web App ผ่าน `doPost` (ApiGateway.gs) และยืนยันตัวตนด้วย Google Sign-In
ข้อมูลทั้งหมดยังอยู่ใน Google Sheets / Drive ของโรงเรียน (ไม่มีข้อมูลเก็บบน GitHub)

1. **สร้าง OAuth Client ID** — https://console.cloud.google.com/apis/credentials (ใช้บัญชีโรงเรียน)
   - OAuth consent screen: User type **Internal** (เฉพาะบัญชีในโดเมนโรงเรียน — แนะนำ)
   - Create credentials → OAuth client ID → Application type **Web application**
   - Authorized JavaScript origins: `https://prpcshscr.github.io` (และ `http://localhost:8765` ถ้าจะทดสอบในเครื่อง)
   - คัดลอก Client ID (ลงท้าย `.apps.googleusercontent.com`) — ค่านี้ไม่ใช่ความลับ
2. **Script Properties** เพิ่ม `GOOGLE_CLIENT_ID` = Client ID ข้างบน
3. **app/config.js** ใส่ `googleClientId` = Client ID เดียวกัน และ `hostedDomain` = โดเมนโรงเรียน แล้ว commit + push
4. **Deploy Web App**: Execute as **Me** · Who has access: **Anyone**
   (จำเป็นสำหรับโหมดนี้ — ทุกคำขอต้องมี Google ID token ที่ Server ตรวจสอบ issuer, audience, วันหมดอายุ, email_verified,
   โดเมน และรายชื่อใน USERS ก่อนเข้าถึงข้อมูลใด ๆ)
5. **GitHub Pages**: Settings → Pages → Deploy from a branch → `master` / `(root)`
6. เปิด `https://prpcshscr.github.io/pr-pcshscr/app/` → เข้าสู่ระบบด้วย Google → ต้องเห็นชื่อของตนเอง
   ทดสอบด้วยบัญชีที่สองและบัญชีนอกโดเมน (ต้องถูกปฏิเสธ)

หมายเหตุ: เมื่อ Deploy แบบ "Anyone" หน้า `/exec` ของ Apps Script เอง (HTML Service) จะระบุตัวผู้ใช้ไม่ได้ ให้ใช้หน้า GitHub Pages เป็นหน้าหลัก

## 8. Backup & Recovery
- Trigger `trigger_dailyBackup` คัดลอก Spreadsheet ไปที่ `04_BACKUPS/Database` ทุกวัน ตรวจสอบว่าไฟล์สำรองเปิดได้และมีทุก Sheet
  บันทึก `last_backup_at`, `last_backup_result` ใน SYSTEM_SETTINGS และเก็บตามจำนวน `backup_retention_count` (ไฟล์เก่าย้ายไปถังขยะ)
- สำรองด้วยตนเอง: เมนู "ตั้งค่าระบบ" → "สำรองข้อมูลตอนนี้"
- ก่อนรัน Migration ที่มีข้อมูลอยู่แล้ว ระบบสำรองให้อัตโนมัติ
- ไฟล์งาน (Drive) ไม่ถูกคัดลอกโดยระบบ — ให้ใช้นโยบาย Shared Drive/Google Vault ของโรงเรียน

**ขั้นตอน Restore (ทำด้วยมือเท่านั้น ระบบไม่เขียนทับ Production อัตโนมัติ)**
1. ทดสอบก่อน: ตั้งค่าโปรเจกต์ทดสอบให้ `SPREADSHEET_ID` ชี้ไปที่ไฟล์สำรอง แล้วตรวจสอบข้อมูล
2. ปิดการใช้งานชั่วคราว (Undeploy หรือแจ้งผู้ใช้)
3. ทำสำเนาไฟล์สำรองที่ต้องการ ตั้งชื่อใหม่ แล้วเปลี่ยน Script Property `SPREADSHEET_ID` ใน Production ให้ชี้ไปที่สำเนานั้น
4. รัน `runVerifyInstallation` แล้วเปิดระบบใหม่ เก็บไฟล์ฐานข้อมูลเดิมไว้ ห้ามลบ

## 8.1 เปิดใช้ AI Content Assistant
1. ตั้งค่า AI_PROVIDER, AI_MODEL และ API Key ใน Script Properties
2. เมนู "ตั้งค่าระบบ" → `ai_enabled` = เปิด (ปรับ `ai_max_calls_per_hour` ตามงบประมาณ)
3. ทดสอบกับข่าวทดสอบ: AI Workspace → แท็บ Key Message → "สร้างด้วย AI" ต้องได้เวอร์ชันใหม่ที่ระบุชื่อ Model
4. ระบบที่ติดตั้งเวอร์ชันก่อนหน้าไว้แล้ว: ตั้ง `SETUP_LOCK=UNLOCKED` แล้วรัน `runMigrations` (Migration 002) — ระบบสำรองฐานข้อมูลให้ก่อนอัตโนมัติ

ถ้าไม่ตั้งค่า AI ระบบยังใช้งานได้ โดยเจ้าหน้าที่เขียนเนื้อหาเองได้ทุกแท็บ

## 8.2 อัปเกรดเป็นเวอร์ชันที่มี Phase 5
ตั้ง `SETUP_LOCK=UNLOCKED` แล้วรัน `runMigrations` (Migration 003: เพิ่มคอลัมน์ MEDIA_VERSIONS/REVIEWS และรหัสประเภทสื่อ) ระบบสำรองฐานข้อมูลก่อนอัตโนมัติ
จากนั้นรัน `runVerifyInstallation`

## 9. อัปเดตเวอร์ชัน
`npm run push` → Deploy → Manage deployments → แก้ไข deployment เดิม → New version (URL เดิมไม่เปลี่ยน)

## 10. Configuration ที่ผู้ดูแลระบบต้องตั้งค่า (สรุป)
Script Properties (ข้อ 4) · ผู้ใช้และบทบาท · กลุ่มงาน/ฝ่าย (ตาราง DEPARTMENTS: ตอนนี้มีเฉพาะกลุ่มสาระ 8 กลุ่ม + กิจกรรมพัฒนาผู้เรียน
ต้องเพิ่มกลุ่มงาน/ฝ่ายของโรงเรียนเอง `department_type` ≠ `LEARNING_AREA`) · วันหยุด (`holidays_json`) · เวลาทำการ · ขนาดไฟล์สูงสุด ·
AI (ข้อ 8.1) · AI Prompt (เมนู "AI Prompt") · SLA_SETTINGS · โลโก้โรงเรียน (`school_logo_file_id`, ยังไม่แสดงผล) · เปิดอีเมลแจ้งเตือน (`email_notifications_enabled`)
