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

# تعبئة قاعدة البيانات
npm run seed
```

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

## حسابات تجريبية (بعد seed)

| الدور | البريد | كلمة المرور |
|-------|--------|-------------|
| مدير | admin@ibtisama.com | password123 |
| استقبال | reception@ibtisama.com | password123 |
| مريض | patient@ibtisama.com | password123 |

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
