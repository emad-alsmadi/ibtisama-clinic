'use client';

import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

const steps = [
  { num: 1, label: 'الخدمة' },
  { num: 2, label: 'الطبيب' },
  { num: 3, label: 'التاريخ والوقت' },
  { num: 4, label: 'التأكيد' },
];

interface StepperProps {
  current: number;
}

export function Stepper({ current }: StepperProps) {
  return (
    <div className="flex items-center justify-between mb-8 max-w-2xl mx-auto">
      {steps.map((step, i) => (
        <div key={step.num} className="flex items-center flex-1 last:flex-none">
          <div className="flex flex-col items-center">
            <motion.div
              animate={{
                scale: current === step.num ? 1.1 : 1,
                backgroundColor: current >= step.num ? '#0D9488' : '#E8F4FC',
              }}
              className={cn(
                'w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-colors',
                current >= step.num ? 'border-medical-teal text-white' : 'border-border-soft text-trust-navy/40'
              )}
            >
              {current > step.num ? <Check className="w-5 h-5" /> : step.num}
            </motion.div>
            <span className={cn(
              'text-xs mt-2 font-medium hidden sm:block',
              current >= step.num ? 'text-medical-teal' : 'text-trust-navy/40'
            )}>
              {step.label}
            </span>
          </div>
          {i < steps.length - 1 && (
            <div className={cn(
              'flex-1 h-0.5 mx-2 sm:mx-4',
              current > step.num ? 'bg-medical-teal' : 'bg-border-soft'
            )} />
          )}
        </div>
      ))}
    </div>
  );
}
