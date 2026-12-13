// Demo data for local development: three accounts, eight services, four dentists.
//
//   npm run seed:demo                 refuses if the database already has users
//   npm run seed:demo -- --reset      wipes users, services, dentists, appointments and blocked slots first
//
// It refuses to run when NODE_ENV=production, and against any database that is not on this
// machine unless SEED_DEMO_ALLOW_REMOTE=true (for a throwaway dev container, never a shared DB).
// The demo password is DEMO_PASSWORD if set, otherwise a random one printed at the end.
import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { User } from '../src/models/User.js';
import { Service } from '../src/models/Service.js';
import { Dentist } from '../src/models/Dentist.js';
import { Appointment } from '../src/models/Appointment.js';
import { BlockedSlot } from '../src/models/BlockedSlot.js';
import { connect, describeUri, disconnect, fail, isLocalMongoUri, mongoUri, parseArgs, passwordProblem } from './lib/cli.js';

const defaultWorkingDays = [
  { day: 0, startTime: '09:00', endTime: '17:00', slotMinutes: 30 },
  { day: 1, startTime: '09:00', endTime: '17:00', slotMinutes: 30 },
  { day: 2, startTime: '09:00', endTime: '17:00', slotMinutes: 30 },
  { day: 3, startTime: '09:00', endTime: '17:00', slotMinutes: 30 },
  { day: 4, startTime: '09:00', endTime: '14:00', slotMinutes: 30 },
];

const services = [
  {
    name: 'فحص دوري',
    slug: 'routine-checkup',
    description: 'فحص شامل للأسنان واللثة مع تقييم الحالة العامة',
    durationMinutes: 30,
    priceEstimate: 150,
    icon: 'Search',
    category: 'preventive',
  },
  {
    name: 'تنظيف أسنان',
    slug: 'teeth-cleaning',
    description: 'تنظيف احترافي وإزالة الجير والبلاك',
    durationMinutes: 45,
    priceEstimate: 200,
    icon: 'Sparkles',
    category: 'preventive',
  },
  {
    name: 'حشوة',
    slug: 'filling',
    description: 'حشو التسوس بمواد عالية الجودة',
    durationMinutes: 45,
    priceEstimate: 250,
    icon: 'Shield',
    category: 'restorative',
  },
  {
    name: 'خلع ضرس',
    slug: 'extraction',
    description: 'خلع الأسنان بأمان وراحة تامة',
    durationMinutes: 60,
    priceEstimate: 350,
    icon: 'Scissors',
    category: 'surgical',
  },
  {
    name: 'تبييض أسنان',
    slug: 'whitening',
    description: 'تبييض احترافي لابتسامة مشرقة',
    durationMinutes: 60,
    priceEstimate: 800,
    icon: 'Sun',
    category: 'cosmetic',
  },
  {
    name: 'استشارة تقويم',
    slug: 'orthodontic-consult',
    description: 'تقييم شامل لاحتياجات التقويم',
    durationMinutes: 30,
    priceEstimate: 100,
    icon: 'AlignCenter',
    category: 'orthodontic',
  },
  {
    name: 'علاج عصب',
    slug: 'root-canal',
    description: 'علاج جذور الأسنان المتقدم',
    durationMinutes: 60,
    priceEstimate: 600,
    icon: 'Activity',
    category: 'restorative',
  },
  {
    name: 'فحص أطفال',
    slug: 'pediatric-checkup',
    description: 'فحص أسنان مخصص للأطفال في بيئة مريحة',
    durationMinutes: 30,
    priceEstimate: 120,
    icon: 'Baby',
    category: 'pediatric',
  },
];

const DEMO_EMAILS = ['admin@ibtisama.com', 'reception@ibtisama.com', 'patient@ibtisama.com'];

async function seed() {
  const args = parseArgs(process.argv.slice(2));
  const uri = mongoUri();

  // Every refusal below happens before connecting, or before writing anything.
  if (process.env.NODE_ENV === 'production') {
    fail('seed:demo لا يعمل مع NODE_ENV=production. لإنشاء مدير استخدم: npm run create-admin', 2);
  }
  if (!isLocalMongoUri(uri) && process.env.SEED_DEMO_ALLOW_REMOTE !== 'true') {
    fail(`قاعدة البيانات ليست على هذا الجهاز (${describeUri(uri)}). seed:demo مخصص لقواعد التطوير المحلية.`, 2);
  }
  const demoPassword = process.env.DEMO_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const problem = passwordProblem(demoPassword);
  if (problem) fail(`DEMO_PASSWORD: ${problem}`, 2);

  await connect(uri);
  if (!args.reset && (await User.estimatedDocumentCount()) > 0) {
    await disconnect();
    fail('قاعدة البيانات فيها مستخدمون. أعد التشغيل مع --reset لمسحها وتعبئتها من جديد.', 2);
  }

  console.log(`🌱 بدء تعبئة البيانات في ${describeUri(uri)}...`);

  if (args.reset) {
    await Promise.all(
      [User, Service, Dentist, Appointment, BlockedSlot].map((model) => model.deleteMany({}))
    );
  }

  const password = await bcrypt.hash(demoPassword, 12);
  const [adminEmail, receptionEmail, patientEmail] = DEMO_EMAILS;

  await User.create([
    {
      fullName: 'مدير النظام',
      email: adminEmail,
      phone: '0500000001',
      password,
      roles: ['admin'],
    },
    {
      fullName: 'موظف الاستقبال',
      email: receptionEmail,
      phone: '0500000002',
      password,
      roles: ['receptionist'],
    },
    {
      fullName: 'أحمد المريض',
      email: patientEmail,
      phone: '0500000003',
      password,
      roles: ['patient'],
    },
  ]);

  const createdServices = await Service.insertMany(services);
  const serviceIds = createdServices.map((s) => s._id);

  await Dentist.insertMany([
    {
      fullName: 'د. أحمد محمد',
      specialty: 'أسنان عامة',
      bio: 'خبرة 12 عاماً في طب الأسنان العام والوقاية. يسعى لتقديم أفضل رعاية للمرضى.',
      avatarUrl: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=400&h=400&fit=crop',
      yearsExperience: 12,
      rating: 4.9,
      workingDays: defaultWorkingDays,
      services: serviceIds.slice(0, 4),
    },
    {
      fullName: 'د. سارة العلي',
      specialty: 'تجميل أسنان',
      bio: 'متخصصة في تجميل الابتسامة والتبييض والفينير. شغفها إبراز جمال ابتسامتك.',
      avatarUrl: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=400&h=400&fit=crop',
      yearsExperience: 8,
      rating: 4.8,
      workingDays: defaultWorkingDays,
      services: [serviceIds[4], serviceIds[1], serviceIds[0]],
    },
    {
      fullName: 'د. خالد الحربي',
      specialty: 'جراحة فم',
      bio: 'جراح فم وأسنان معتمد. خبرة في الخلع الجراحي وزراعة الأسنان.',
      avatarUrl: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=400&h=400&fit=crop',
      yearsExperience: 15,
      rating: 4.7,
      workingDays: defaultWorkingDays,
      services: [serviceIds[3], serviceIds[6], serviceIds[2]],
    },
    {
      fullName: 'د. نورة الشمري',
      specialty: 'تقويم أسنان',
      bio: 'أخصائية تقويم أسنان. تقدم حلول تقويم حديثة للكبار والأطفال.',
      avatarUrl: 'https://images.unsplash.com/photo-1594824476967-48c8b964273f?w=400&h=400&fit=crop',
      yearsExperience: 10,
      rating: 4.9,
      workingDays: defaultWorkingDays,
      services: [serviceIds[5], serviceIds[7]],
    },
  ]);

  console.log('✓ تم تعبئة البيانات بنجاح');
  for (const email of DEMO_EMAILS) console.log(`  ${email}`);
  if (process.env.DEMO_PASSWORD) console.log('  كلمة المرور: قيمة DEMO_PASSWORD');
  else console.log(`  كلمة المرور (عشوائية لهذا التشغيل): ${demoPassword}`);
  await disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
