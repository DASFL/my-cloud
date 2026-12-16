import { useEffect, useRef } from 'react';

export default function ModalDialog({ title, busy, onClose, children }) {
  const dialog = useRef(null);
  const pending = useRef(busy);
  pending.current = busy;
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element.showModal();
    element.querySelector('input, textarea, button')?.focus();
    function beforeUnload(event) {
      if (pending.current) { event.preventDefault(); event.returnValue = ''; }
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      element.close();
      if (previous?.isConnected) previous.focus();
      else document.querySelector('.files-heading button')?.focus();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);
  return <dialog ref={dialog} className="upload-dialog" aria-labelledby="dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!pending.current) onClose();
  }}>
    <h2 id="dialog-title">{title}</h2>
    {children}
  </dialog>;
}
