# دليل النشر السحابي الدائم — Koyeb + Neon PostgreSQL (بديل Render)

يتيح لك هذا الدليل استضافة خادم **LASER CRM Cloud Server** مجاناً وبشكل دائم على منصة **Koyeb** مع قاعدة بيانات **Neon PostgreSQL** الدائمة، بدون الاعتماد على Render وبدون فقدان أي بيانات أو صور عند إعادة تشغيل الخادم.

---

## لماذا Koyeb + Neon؟
- **Koyeb** توفر استضافة Node.js مجانية وسريعة مع دعم كامل لبروتوكولي **HTTPS** و **WebSocket (WSS)** للمزامنة الفورية بين تطبيق الإدارة وتطبيق الموظف.
- **Neon** توفر قاعدة بيانات **PostgreSQL** مجانية ودائمة تحفظ فيها:
  - جدول `crm_state`: كامل بيانات النظام (العملاء، الطلبات، الفواتير، الموظفين، التسعير، الموردين، المصاريف، وجلسات الموظفين النشطة).
  - جدول `crm_photos`: صور الطلبات المرفوعة بصيغة ثنائية (`BYTEA`) وتُقدَّم عبر المسار `/uploads/:filename` حتى لا تضيع الصور أبداً عند إعادة تشغيل الخادم.
- يعمل النظام أيضاً مع **Supabase** أو أي قاعدة بيانات **PostgreSQL** أخرى عبر متغير البيئة `DATABASE_URL` فقط.
- في حال عدم تعيين `DATABASE_URL`، يعود الخادم تلقائياً إلى وضع الحفظ المحلي (`database.json` و `sessions.json` ومجلد `uploads/`).

---

## الخطوة 1: إنشاء قاعدة بيانات PostgreSQL دائمة على Neon (مجاناً)

1. افتح موقع **Neon**: `https://neon.tech` وأنشئ حساباً مجانياً (يمكنك الدخول بحساب GitHub).
2. اضغط **Create a project**:
   - اسم المشروع: `laser-crm` (أو أي اسم تختاره).
   - اختر أقرب منطقة جغرافية لك (مثلاً Europe / Frankfurt).
3. بعد إنشاء المشروع، اضغط **Connect** وانسخ رابط الاتصال (**Connection String**) والذي يكون بالشكل التالي:
   ```text
   postgresql://neondb_owner:PASSWORD@ep-xxxx-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```
4. احتفظ بهذا الرابط — سنضعه في متغير البيئة `DATABASE_URL` داخل Koyeb.

> **ملاحظة:** لا تحتاج لإنشاء أي جداول يدوياً! سيقوم الخادم تلقائياً عند أول تشغيل بإنشاء جدولي `crm_state` و `crm_photos` تلقائياً.

---

## الخطوة 2: رفع المشروع على GitHub ونشر الخادم على Koyeb

1. ارفع مجلد المشروع إلى مستودع **GitHub** (عام أو خاص).
2. افتح موقع **Koyeb**: `https://app.koyeb.com` وسجّل الدخول بحساب GitHub.
3. اضغط **Create Service** ← اختر **Web Service** ← اختر **GitHub** وحدد المستودع الخاص بك.
4. في إعدادات البناء والتشغيل (**Builder / Build & Deployment**):
   - **Builder**: `Buildpack` (أو Node.js)
   - **Build command** (أمر البناء — لتثبيت مكتبة `pg`):
     ```bash
     npm install --prefix cloud-server
     ```
   - **Run command** (أمر التشغيل):
     ```bash
     npm run server:start
     ```
     *(أو `node cloud-server/index.cjs`)*
5. في قسم **Environment variables** (متغيرات البيئة)، أضف:
   - `DATABASE_URL` = رابط الاتصال الذي نسخته من **Neon** في الخطوة 1.
   - `PORT` = `3000` *(اختياري — Koyeb يمرر `PORT` تلقائياً، وتأكد أن المنفذ المكشوف Exposed Port مطابق له، مثلاً `3000` أو `8000`)*.
   - `ADMIN_KEY` = *(اختياري)* مفتاح سري لتأمين صلاحيات الإدارة عن بُعد إن رغبت.
6. في قسم **Exposed ports**:
   - تأكد أن المنفذ مطابق لـ `PORT` (الافتراضي `3000`) وبروتوكول `HTTP` مع تفعيل **Public** (`/`).
7. اختر الخطة المجانية (**Free**) ثم اضغط **Deploy**.

---

## الخطوة 3: التحقق من نجاح التشغيل وربط PostgreSQL

بعد انتهاء النشر، ستعطيك Koyeb رابطاً آمناً يبدأ بـ `https://`، مثل:
```text
https://laser-crm-yourname.koyeb.app
```

افتح في المتصفح الرابط التالي للتحقق:
```text
https://laser-crm-yourname.koyeb.app/api/health
```

إذا كانت الاستجابة تحتوي على:
```json
{
  "ok": true,
  "mode": "cloud",
  "storage": "postgresql",
  "postgresConnected": true
}
```
فهذا يعني أن الخادم يعمل بنجاح ومرتبط بقاعدة بيانات **Neon PostgreSQL** الدائمة!

---

## الخطوة 4: ربط تطبيقي الإدارة والموظف بالخادم

1. **تطبيق الإدارة (LASER CRM Admin):**
   - افتح تبويب **⚙️ الإعدادات والمزامنة**.
   - اختر **☁️ الوضع السحابي عن بُعد (العمل من أي مكان)**.
   - الصق رابط Koyeb (مثال: `https://laser-crm-yourname.koyeb.app`).
   - اضغط **🔍 فحص الاتصال** ثم **💾 حفظ وتفعيل الوضع السحابي**.
2. **تطبيق الموظف (LASER CRM Employee):**
   - في شاشة تسجيل الدخول، اختر **☁️ سحابي عن بُعد (Remote)**.
   - الصق نفس رابط Koyeb واضغط **🔄 فحص الاتصال** ثم اختر اسم الموظف وأدخل رمز `PIN`.

---

## متغيرات البيئة المدعومة

| المتغير | مطلوب؟ | الوصف |
| :--- | :---: | :--- |
| `DATABASE_URL` | مستحسن للسحابة | رابط اتصال PostgreSQL (Neon / Supabase / إلخ). عند تعيينه تُحفظ البيانات والصور بشكل دائم في PostgreSQL. عند تركه فارغاً يُستخدم التخزين المحلي `DATA_DIR`. |
| `PORT` | لا | منفذ التشغيل (الافتراضي `3000`، وتمرّره Koyeb تلقائياً). |
| `DATA_DIR` | لا | مجلد التخزين المحلي الاحتياطي عند عدم استخدام `DATABASE_URL` (الافتراضي `./data`). |
| `ADMIN_KEY` | لا | مفتاح حماية اختياري لطلبات الإدارة عن بُعد. |

---

## التشغيل المحلي للاختبار

- **بدون PostgreSQL (تخزين JSON محلي):**
  ```bash
  npm run server:start
  ```
- **مع PostgreSQL (Neon أو محلي):**
  ```bash
  npm install --prefix cloud-server
  DATABASE_URL="postgresql://..." npm run server:start
  ```
