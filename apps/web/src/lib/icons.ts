import * as LucideIcons from 'lucide-react';
import { Stethoscope, type LucideIcon } from 'lucide-react';

export function getLucideIcon(name: string): LucideIcon {
  const icons = LucideIcons as unknown as Record<string, LucideIcon | undefined>;
  return icons[name] || Stethoscope;
}
