import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { connectDB } from './config/db.js';
import { User } from './models/User.js';
import { Service } from './models/Service.js';
import { Dentist } from './models/Dentist.js';

dotenv.config();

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

async function seed() {
  await connectDB();

  console.log('🌱 بدء تعبئة البيانات...');

  await Promise.all([User.deleteMany({}), Service.deleteMany({}), Dentist.deleteMany({})]);

  const password = await bcrypt.hash('password123', 12);

  await User.create([
    {
      fullName: 'مدير النظام',
      email: 'admin@ibtisama.com',
      phone: '0500000001',
      password,
      roles: ['admin'],
    },
    {
      fullName: 'موظف الاستقبال',
      email: 'reception@ibtisama.com',
      phone: '0500000002',
      password,
      roles: ['receptionist'],
    },
    {
      fullName: 'أحمد المريض',
      email: 'patient@ibtisama.com',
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
  console.log('  admin@ibtisama.com / password123');
  console.log('  reception@ibtisama.com / password123');
  console.log('  patient@ibtisama.com / password123');
  process.exit(0);
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
