'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';

// Native modals make the rest of the page inert, even when another dialog
// (e.g. Profile over Results) is the next item in the top layer.
export default function Modal({
  label,
  open = true,
  onClose,
  children,
}: {
  label: string;
  open?: boolean;
  onClose?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!open) return;
    const previous = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className="game-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
    >
      {children}
    </dialog>
  );
}
