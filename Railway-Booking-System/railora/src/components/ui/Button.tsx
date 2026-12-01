import React, { forwardRef } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { microSpring, hoverSpring } from '@/lib/motion';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-cobalt-500 text-ink-inverse hover:bg-cobalt-600 active:bg-cobalt-700 border border-transparent shadow-e1 focus-visible:ring-2 focus-visible:ring-cobalt-500 focus-visible:ring-offset-2',
  accent:
    'bg-cobalt-500 text-ink-inverse hover:bg-cobalt-600 active:bg-cobalt-700 border border-transparent shadow-e1 focus-visible:ring-2 focus-visible:ring-cobalt-500 focus-visible:ring-offset-2',
  secondary:
    'bg-surface-card text-ink-primary border border-surface-border hover:bg-surface-muted hover:border-surface-subtle active:bg-surface-muted shadow-e1 focus-visible:ring-2 focus-visible:ring-cobalt-500 focus-visible:ring-offset-2',
  ghost:
    'bg-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-muted active:bg-surface-muted border border-transparent focus-visible:ring-2 focus-visible:ring-cobalt-500 focus-visible:ring-offset-1',
  danger:
    'bg-status-danger-text text-white hover:brightness-95 active:brightness-90 border border-transparent shadow-e1 focus-visible:ring-2 focus-visible:ring-status-danger-text focus-visible:ring-offset-2',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 text-xs gap-2 rounded-input font-medium',
  md: 'min-h-12 px-4 text-sm gap-2 rounded-input font-semibold',
  lg: 'min-h-14 px-6 text-base gap-2.5 rounded-input font-semibold',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      className,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || isLoading;

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={isLoading}
        whileHover={isDisabled ? undefined : { scale: 1.01, transition: hoverSpring }}
        whileTap={isDisabled ? undefined : { scale: 0.97, transition: microSpring }}
        className={cn(
          'inline-flex items-center justify-center select-none cursor-pointer',
          'disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none disabled:transform-none',
          variantStyles[variant],
          sizeStyles[size],
          fullWidth && 'w-full',
          className,
        )}
        {...(props as HTMLMotionProps<'button'>)}
      >
        {isLoading && (
          <Loader2
            className="shrink-0 animate-spin motion-reduce:animate-none"
            size={size === 'sm' ? 16 : size === 'lg' ? 20 : 18}
            aria-hidden="true"
          />
        )}
        {!isLoading && leftIcon && <span className="inline-flex shrink-0" aria-hidden="true">{leftIcon}</span>}
        <span className="inline-flex min-w-0 items-center justify-center gap-2">{children}</span>
        {!isLoading && rightIcon && <span className="inline-flex shrink-0" aria-hidden="true">{rightIcon}</span>}
      </motion.button>
    );
  },
);

Button.displayName = 'Button';
export default Button;
