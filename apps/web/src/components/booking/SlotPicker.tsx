'use client';

import { motion } from 'framer-motion';
import { cn, formatTimeArabic } from '@/lib/utils';
import type { Slot } from '@/lib/api';

interface SlotPickerProps {
  slots: Slot[];
  selected?: string;
  onSelect: (startTime: string) => void;
  loading?: boolean;
}

export function SlotPicker({ slots, selected, onSelect, loading }: SlotPickerProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-12 rounded-xl bg-clinic-sky/50 animate-pulse" />
        ))}
      </div>
    );
  }

  if (!slots.length) {
    return (
      <p className="text-center text-trust-navy/50 py-8">لا توجد فترات متاحة في هذا اليوم</p>
    );
  }

  const morning = slots.filter((s) => parseInt(s.startTime.split(':')[0]) < 12);
  const afternoon = slots.filter((s) => parseInt(s.startTime.split(':')[0]) >= 12);

  const renderGroup = (group: Slot[], label: string) => (
    <div className="mb-4">
      <h4 className="text-sm font-semibold text-trust-navy/60 mb-2">{label}</h4>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {group.map((slot) => (
          <motion.button
            key={slot.startTime}
            whileTap={{ scale: 0.95 }}
            disabled={!slot.available}
            onClick={() => slot.available && onSelect(slot.startTime)}
            className={cn(
              'py-2.5 px-2 rounded-xl text-sm font-medium transition-all border',
              !slot.available && 'bg-slot-busy/20 text-slot-busy border-slot-busy/30 cursor-not-allowed line-through',
              slot.available && selected === slot.startTime && 'bg-medical-teal text-white border-medical-teal glow-teal',
              slot.available && selected !== slot.startTime && 'bg-slot-free/20 text-medical-teal border-slot-free/50 hover:bg-slot-free/40'
            )}
          >
            {formatTimeArabic(slot.startTime)}
          </motion.button>
        ))}
      </div>
    </div>
  );

  return (
    <div>
      {morning.length > 0 && renderGroup(morning, 'صباحاً')}
      {afternoon.length > 0 && renderGroup(afternoon, 'مساءً')}
    </div>
  );
}
