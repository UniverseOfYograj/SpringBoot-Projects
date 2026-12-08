import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { modalBackdropVariants, modalDialogVariants } from '@/lib/motion';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
  showCloseButton?: boolean;
  placement?: 'center' | 'bottom';
}

const maxWidthMap = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
};

/**
 * World-Class Accessible Modal Dialog Primitive with Physics-Based Motion
 *
 * Implements WCAG 2.2 & W3C ARIA Dialog (Modal) pattern:
 * - Graceful spring entrance & exit physics (stiffness: 220, damping: 22, mass: 1.4)
 * - Focus trap (keeps Tab/Shift+Tab cycle within dialog)
 * - Restores focus to trigger element on dismiss
 * - Dismisses on Escape key
 * - Background body scroll locking with clean teardown
 * - Calm backdrop blur and high-contrast boundaries
 */
export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  className,
  maxWidth = '2xl',
  showCloseButton = true,
  placement = 'center',
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);

  // Capture trigger element before modal opens and lock body scroll
  useEffect(() => {
    if (isOpen) {
      triggerElementRef.current = document.activeElement as HTMLElement;
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      // Focus first focusable element inside modal or dialog itself
      const timer = setTimeout(() => {
        if (dialogRef.current) {
          const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          );
          if (focusable.length > 0) {
            focusable[0].focus();
          } else {
            dialogRef.current.focus();
          }
        }
      }, 50);

      return () => {
        clearTimeout(timer);
        document.body.style.overflow = originalOverflow;
        // Restore focus to original trigger element
        if (triggerElementRef.current && typeof triggerElementRef.current.focus === 'function') {
          triggerElementRef.current.focus();
        }
      };
    }
  }, [isOpen]);

  // Handle keyboard: Escape dismiss & Tab focus trapping
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;

        const firstElement = focusable[0];
        const lastElement = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="modal-backdrop"
          variants={modalBackdropVariants}
          initial="closed"
          animate="open"
          exit="closed"
          className={cn(
            'fixed inset-0 z-50 flex justify-center p-3 sm:p-4 bg-navy-950/75 backdrop-blur-sm overflow-hidden',
            placement === 'bottom' ? 'items-end sm:items-center' : 'items-center',
          )}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? 'modal-dialog-title' : undefined}
          aria-describedby={description ? 'modal-dialog-desc' : undefined}
        >
          <motion.div
            key="modal-content"
            variants={modalDialogVariants}
            initial="closed"
            animate="open"
            exit="closed"
            ref={dialogRef}
            tabIndex={-1}
            className={cn(
              'relative w-full rounded-2xl bg-surface-card shadow-2xl border border-surface-border overflow-hidden flex flex-col focus:outline-none max-h-[92vh]',
              placement === 'bottom' && 'rounded-t-2xl rounded-b-none sm:rounded-2xl',
              maxWidthMap[maxWidth],
              className
            )}
          >
            {/* Header if title or close button is present */}
            {(title || showCloseButton) && (
              <div className="flex-shrink-0 flex items-center justify-between border-b border-surface-border bg-slate-50/70 px-5 sm:px-6 py-4">
                <div>
                  {title && (
                    <h2 id="modal-dialog-title" className="text-base sm:text-lg font-bold text-ink-primary">
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p id="modal-dialog-desc" className="text-xs text-ink-muted mt-0.5">
                      {description}
                    </p>
                  )}
                </div>

                {showCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-ink-muted hover:bg-slate-200/60 hover:text-ink-primary button-spring transition-interact cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt-500"
                    aria-label="Close dialog"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            )}

            {/* Modal content body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default Modal;
