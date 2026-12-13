# عيادة ابتسامة — Ibtisama Dental Clinic

منصة حجز مواعيد عيادة أسنان باللغة العربية (RTL).

## المتطلبات

- Node.js 18+
- MongoDB 6+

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
│   └── web/          Next.js 15+ App Router (RTL)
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
