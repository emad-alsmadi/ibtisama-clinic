# عيادة ابتسامة — Ibtisama Dental Clinic

منصة حجز مواعيد عيادة أسنان باللغة العربية (RTL).

## المتطلبات

- Node.js 22.12+ (انظر `.nvmrc`)
- MongoDB 6+ (يُفضَّل replica set؛ الحجز يستخدم المعاملات transactions بدءاً من المرحلة صفر)

## التثبيت

```bash
cd ibtisama-clinic
npm install

# إعداد البيئة
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

# بيانات تجريبية في قاعدة تطوير محلية (يرفض العمل مع NODE_ENV=production أو قاعدة بعيدة)
npm run seed:demo              # يرفض إن كانت القاعدة فيها مستخدمون
npm run seed:demo -- --reset   # يمسح المستخدمين والخدمات والأطباء والمواعيد ثم يعبّئ
```

### أول حساب مدير (للإنتاج أو أي قاعدة حقيقية)

```bash
npm run create-admin -- --email owner@clinic.example --name "اسم المدير" --phone 0500000000
```

يسأل عن كلمة المرور في الطرفية (أو يقرؤها من `ADMIN_PASSWORD`)، ولا تقل عن 12 حرفاً. لا تُمرَّر كلمة المرور كوسيط في سطر الأوامر.

## التشغيل

```bash
# تشغيل الخادم والواجهة معاً
npm run dev

# أو كل واحد على حدة
npm run dev:api   # http://localhost:5000
npm run dev:web   # http://localhost:3000
```

## الاختبارات

```bash
npm test   # اختبارات الـ API (Vitest + Supertest) على MongoDB في الذاكرة (replica set)
```

لا تحتاج الاختبارات إلى خادم MongoDB. في أول تشغيل تُنزَّل نسخة `mongod` تلقائياً؛ وإن كان `mongod` مثبتاً على جهازك يمكنك استخدامه بدلاً من التنزيل:

```bash
MONGOMS_SYSTEM_BINARY=$(which mongod) npm test
```

## السجلات وسجل التدقيق

- يكتب الـ API سجلاته بصيغة JSON على stdout، وفي كل سطر `reqId` يطابق ترويسة `X-Request-Id` في الاستجابة. المستوى يُضبط بـ `LOG_LEVEL`. للقراءة أثناء التطوير: `npm run dev:api | npx pino-pretty`.
- لا تُكتب في السجلات كلمات المرور ولا التوكنات ولا ترويسات `Authorization` أو `Cookie`.
- الأحداث الأمنية تُحفظ في مجموعة `audit_logs`:
  - الدخول الناجح والفاشل؛
  - طلب إعادة تعيين كلمة المرور وإتمامها؛
  - إنشاء المواعيد وتغيير حالتها؛
  - تعديل ملاحظات الطاقم والاطلاع عليها؛
  - إنشاء مدير.

## ترقية قاعدة بيانات قائمة (المرحلة صفر)

قبل تشغيل نسخة الـ API الجديدة على قاعدة فيها بيانات، شغّل مرة واحدة:

```bash
npm run migrate:2026-12              # تجربة: يفحص ويطبع ما سيغيّره فقط
npm run migrate:2026-12 -- --apply   # ينفّذ
```

يتحقق من أن MongoDB يعمل كـ replica set (الحجز يستخدم المعاملات)، ويستبدل فهرس المواعيد الفريد بفهرس يتجاهل المواعيد الملغاة، ويحذف رموز إعادة التعيين القديمة، وينسخ الملاحظات الطبية الحالية لكل مريض إلى ملاحظات الطاقم مع علامة «للمراجعة» (لأن الحقل كان مشتركاً ولا يُعرف كاتبه)، وينبّه إلى المواعيد المتداخلة وساعات العمل غير الصالحة دون تعديلها. إعادة تشغيله آمنة.

## حسابات تجريبية (بعد seed:demo)

| الدور | البريد |
|-------|--------|
| مدير | admin@ibtisama.com |
| استقبال | reception@ibtisama.com |
| مريض | patient@ibtisama.com |

كلمة المرور واحدة للحسابات الثلاثة: قيمة `DEMO_PASSWORD` إن عيّنتها (12 حرفاً على الأقل)، وإلا فكلمة عشوائية يطبعها `seed:demo` في نهايته. كلمة المرور القديمة `password123` لم تعد مستخدمة؛ إن سبق تشغيل seed على قاعدة مشتركة فغيّر كلمات مرور هذه الحسابات أو احذفها.

## البنية

```
ibtisama-clinic/
├── apps/
│   ├── api/          Express + MongoDB + JWT (JavaScript)
│   └── web/          Next.js 16 App Router (RTL)
└── package.json      Monorepo workspaces
```

## API

الخادم: `http://localhost:5000/api`

- `GET /health` — فحص الصحة
- `POST /auth/register|login` — المصادقة
- `GET /services` — الخدمات
- `GET /dentists` — الأطباء
- `GET /slots/available` — الفترات المتاحة
- `POST /appointments` — حجز موعد (JWT)

> **شهادات الشبكة:** إن كانت شبكتك تعترض اتصالات TLS (وكيل مؤسسي) وفشل جلب الصور أو الطلبات من الخادم، فاضبط `NODE_EXTRA_CA_CERTS=/path/to/corporate-ca.pem` بدلاً من خيار `--use-system-ca` الذي كان في السكربتات وكان يُفشل `npm run build`.

## المتغيرات

### API (`apps/api/.env`)

| المتغير | الوصف |
|---------|--------|
| `MONGODB_URI` | رابط MongoDB |
| `JWT_SECRET` | مفتاح JWT |
| `AUTO_CONFIRM` | تأكيد تلقائي للمواعيد |
| `CANCEL_HOURS_BEFORE` | سياسة الإلغاء (ساعات) |

### Web (`apps/web/.env.local`)

| المتغير | الوصف |
|---------|--------|
| `NEXT_PUBLIC_API_URL` | رابط API |
