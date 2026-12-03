import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Native dialog gives focus trapping and Escape to close. */
export default function Modal({ title, onClose, children, drawer }: { title: string; onClose: () => void; children: ReactNode; drawer?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className={drawer ? 'modal drawer' : 'modal'} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="modalHead">
        <h2>{title}</h2>
        <button type="button" className="btn small" onClick={onClose} aria-label="Close"><X size={16} /></button>
      </header>
      <div className="modalBody">{children}</div>
    </dialog>
  );
}
