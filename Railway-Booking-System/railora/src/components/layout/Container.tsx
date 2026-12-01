import type { ElementType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ContainerProps {
  as?: ElementType;
  className?: string;
  children: ReactNode;
}

export function Container({ as: Element = 'div', className, children }: ContainerProps) {
  return (
    <Element className={cn('mx-auto w-full max-w-[1200px] px-4 sm:px-6', className)}>
      {children}
    </Element>
  );
}
