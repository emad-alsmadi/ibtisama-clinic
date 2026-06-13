'use client';

import Link from 'next/link';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { Calendar, Shield, Clock, Star, ArrowLeft } from 'lucide-react';
import { PageTransition } from '@/components/ui/PageTransition';
import { ServiceCard } from '@/components/cards/ServiceCard';
import { DentistCard } from '@/components/cards/DentistCard';
import { useServices } from '@/hooks/services/useServices';
import { useDentists } from '@/hooks/dentists/useDentists';
import { TESTIMONIALS } from '@/lib/utils';
import { staggerContainer, fadeInUp } from '@/lib/motion';

export default function HomePage() {
  const { data: servicesData } = useServices();
  const { data: dentistsData } = useDentists();

  const services = servicesData?.services?.slice(0, 4) || [];
  const dentists = dentistsData?.dentists?.slice(0, 3) || [];

  return (
    <PageTransition>
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl glass-card p-8 sm:p-12 mb-16 glow-teal">
        <div className="absolute top-0 end-0 w-64 h-64 opacity-20 pointer-events-none">
          <div className="absolute inset-0 bg-gradient-radial from-medical-teal to-transparent rounded-full blur-3xl" />
        </div>
        <div className="grid lg:grid-cols-2 gap-8 items-center relative">
          <motion.div {...fadeInUp}>
            <span className="inline-flex items-center gap-1 text-sm text-medical-teal bg-clinic-mint px-3 py-1 rounded-full mb-4">
              ✦ عيادة أسنان موثوقة
            </span>
            <h1 className="text-4xl sm:text-5xl font-bold text-trust-navy leading-tight mb-4">
              احجز موعدك
              <span className="text-medical-teal"> بسهولة</span>
            </h1>
            <p className="text-lg text-trust-navy/60 mb-8 leading-relaxed">
              رعاية أسنان متكاملة مع أطباء متخصصين. احجز موعدك أونلاين في دقائق معدودة.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/book"
                className="inline-flex items-center gap-2 px-6 py-3 bg-medical-teal text-white rounded-xl font-semibold hover:bg-medical-teal/90 transition-colors glow-teal"
              >
                <Calendar className="w-5 h-5" />
                احجز الآن
              </Link>
              <Link
                href="/services"
                className="inline-flex items-center gap-2 px-6 py-3 bg-white/70 text-trust-navy rounded-xl font-semibold hover:bg-white transition-colors border border-border-soft"
              >
                تصفح الخدمات
                <ArrowLeft className="w-4 h-4" />
              </Link>
            </div>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.2 }}
            className="relative h-64 sm:h-80 rounded-2xl overflow-hidden hidden lg:block"
          >
            <Image
              src="https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=800&h=600&fit=crop"
              alt="عيادة أسنان حديثة"
              fill
              className="object-cover"
              priority
            />
          </motion.div>
        </div>
      </section>

      {/* Features */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-16">
        {[
          { icon: Calendar, title: 'حجز سريع', desc: 'احجز موعدك في 4 خطوات بسيطة' },
          { icon: Shield, title: 'رعاية موثوقة', desc: 'أطباء معتمدون ومعدات حديثة' },
          { icon: Clock, title: 'مواعيد مرنة', desc: 'اختر الوقت المناسب لك' },
        ].map((f, i) => (
          <motion.div
            key={f.title}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="glass-card p-6 text-center"
          >
            <div className="w-12 h-12 rounded-xl bg-medical-teal/10 flex items-center justify-center mx-auto mb-3">
              <f.icon className="w-6 h-6 text-medical-teal" />
            </div>
            <h3 className="font-bold text-trust-navy mb-1">{f.title}</h3>
            <p className="text-sm text-trust-navy/60">{f.desc}</p>
          </motion.div>
        ))}
      </section>

      {/* Services */}
      <section className="mb-16">
        <div className="flex items-center justify-between mb-8">
          <h2 className="text-2xl font-bold text-trust-navy">خدماتنا المميزة</h2>
          <Link href="/services" className="text-sm text-clinical-blue hover:underline flex items-center gap-1">
            عرض الكل <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>
        <motion.div variants={staggerContainer} initial="initial" animate="animate" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {services.map((s, i) => (
            <ServiceCard key={s._id} service={s} index={i} />
          ))}
        </motion.div>
      </section>

      {/* Dentists */}
      <section className="mb-16">
        <div className="flex items-center justify-between mb-8">
          <h2 className="text-2xl font-bold text-trust-navy">فريق الأطباء</h2>
          <Link href="/dentists" className="text-sm text-clinical-blue hover:underline flex items-center gap-1">
            عرض الكل <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {dentists.map((d, i) => (
            <DentistCard key={d._id} dentist={d} index={i} />
          ))}
        </div>
      </section>

      {/* Booking Steps */}
      <section className="glass-card p-8 mb-16">
        <h2 className="text-2xl font-bold text-trust-navy text-center mb-8">كيف تحجز موعدك؟</h2>
        <div className="grid sm:grid-cols-4 gap-6">
          {['اختر الخدمة', 'اختر الطبيب', 'حدد التاريخ والوقت', 'أكّد الحجز'].map((step, i) => (
            <div key={step} className="text-center">
              <div className="w-12 h-12 rounded-full bg-medical-teal text-white flex items-center justify-center mx-auto mb-3 font-bold text-lg">
                {i + 1}
              </div>
              <p className="font-medium text-trust-navy">{step}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Testimonials */}
      <section className="mb-8">
        <h2 className="text-2xl font-bold text-trust-navy text-center mb-8">آراء مرضانا</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          {TESTIMONIALS.map((t, i) => (
            <motion.div
              key={t.name}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
              className="glass-card p-6"
            >
              <div className="flex gap-1 mb-3">
                {Array.from({ length: t.rating }).map((_, j) => (
                  <Star key={j} className="w-4 h-4 fill-amber-400 text-amber-400" />
                ))}
              </div>
              <p className="text-sm text-trust-navy/70 mb-3 leading-relaxed">&ldquo;{t.text}&rdquo;</p>
              <p className="text-sm font-semibold text-trust-navy">{t.name}</p>
            </motion.div>
          ))}
        </div>
      </section>
    </PageTransition>
  );
}
