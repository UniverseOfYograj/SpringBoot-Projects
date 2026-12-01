import type { Transition, Variants } from 'framer-motion';

export const motionDuration = {
  micro: 0.12,
  standard: 0.22,
  emphasized: 0.36,
} as const;

export const motionEase = [0.2, 0.8, 0.2, 1] as const;

export const buttonSpring: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
};

export const sheetSpring: Transition = {
  type: 'spring',
  stiffness: 260,
  damping: 28,
};

export const berthSpring: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 30,
};

export const reducedMotionTransition: Transition = {
  duration: motionDuration.micro,
  ease: 'easeOut',
};

export const microSpring = buttonSpring;
export const hoverSpring = sheetSpring;
export const modalSpring = sheetSpring;
export const seatSpring = berthSpring;

export const smoothFade: Transition = {
  duration: motionDuration.standard,
  ease: motionEase,
};

export const interactiveCardVariants: Variants = {
  idle: { scale: 1, y: 0, transition: sheetSpring },
  hover: { scale: 1.008, y: -2, transition: sheetSpring },
  tap: { scale: 0.992, y: 0, transition: buttonSpring },
};

export const buttonPressVariants: Variants = {
  idle: { scale: 1 },
  hover: { scale: 1.015, transition: buttonSpring },
  tap: { scale: 0.97, transition: buttonSpring },
};

export const berthSelectVariants: Variants = {
  unselected: { scale: 1, transition: berthSpring },
  selected: { scale: 1.05, y: -2, transition: berthSpring },
  tap: { scale: 0.98, transition: buttonSpring },
};

export const modalDialogVariants: Variants = {
  closed: {
    opacity: 0,
    scale: 0.98,
    y: 8,
    transition: reducedMotionTransition,
  },
  open: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: sheetSpring,
  },
};

export const modalBackdropVariants: Variants = {
  closed: { opacity: 0, transition: reducedMotionTransition },
  open: { opacity: 1, transition: smoothFade },
};

export const staggerContainerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04, delayChildren: 0.02 },
  },
};

export const staggerItemVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: sheetSpring },
};

export const confirmationBadgeVariants: Variants = {
  initial: { scale: 0.96, opacity: 0 },
  animate: {
    scale: 1,
    opacity: 1,
    transition: { ...buttonSpring, delay: motionDuration.micro },
  },
};
