export const easeOutExpo = [0.16, 1, 0.3, 1] as const;

export const springSnappy = { type: 'spring' as const, stiffness: 400, damping: 30 };
export const springSoft = { type: 'spring' as const, stiffness: 260, damping: 28 };

export const staggerChildren = 0.06;
export const pageTransition = { duration: 0.45, ease: easeOutExpo };

export const fadeInUp = {
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -12 },
  transition: pageTransition,
};

export const staggerContainer = {
  animate: { transition: { staggerChildren } },
};

export const cardHover = {
  rest: { scale: 1, y: 0 },
  hover: { scale: 1.02, y: -4, transition: springSoft },
};

export const reducedMotionProps = {
  initial: false as const,
  animate: false as const,
};
