# 📦 Banjong Bot Version Log

### [v9.4.0] - 2026-04-26 (Security & Stability Update)
**"Secure Edition"**
- ✅ Security: Removed hardcoded secrets from wrangler.toml (use wrangler secret put instead)
- ✅ Validation: Added input validation for all API endpoints (task detail length, status values, task IDs)
- ✅ Error Handling: Improved error responses (no sensitive info leakage)
- ✅ Code: Added backup before changes and better comments

### [v9.3.0] - 2026-04-26 (Latest)
**"The Unified Edition"**
- ✅ Backend: รวมระบบ LINE Webhook กลับมา (แชทสั่งงานได้)
- ✅ Backend: รองรับคำสั่ง `./banjong summary` จาก Terminal
- ✅ Dashboard: ระบบ Floating Undo Toast เมื่อกด Archive
- ✅ Dashboard: แก้ไขบั๊ก API Routing ระหว่าง HTML/API/Webhook
- ✅ Security: ระบบ Authorization Check สำหรับทั้ง Web และ Chat

### [v1.0.0] - 2026-04-23
**"The Masterpiece Edition"**
- ✅ Dashboard: กราฟแท่งพร้อมรูปโปรไฟล์บนยอด (Top Avatar)
- ✅ Dashboard: ปุ่มจัดเก็บขนาด XS มินิมอล
- ✅ Dashboard: ระบบ Floating Undo Toast (แจ้งเตือนลอยตัว)
- ✅ Dashboard: ตัด Confirm Dialog ออกเพื่อความลื่นไหล
- ✅ Edit System: แก้ไขงานแบบเต็มหน้าจอ (Full-screen LIFF)
- ✅ UI: ฟอนต์ไม่มีหัว (Modern Sans) และ Compact Layout

---
### [Pre-v1.0] - Backups
- `index.avatar-top.js`
- `index.lightning.js`
- `index.stable.js`
