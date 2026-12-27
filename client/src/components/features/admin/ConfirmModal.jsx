import { useEffect } from "react";
import { useConfirm } from "./AdminUI";

/** Open/close version of the shared confirmation box, for pages that keep their own open state. */
const ConfirmModal = ({ isOpen, onClose, onConfirm, title = "Are you sure?", message, confirmText = "Confirm", cancelText = "Cancel", variant = "danger" }) => {
  const [ask, dialog] = useConfirm();
  useEffect(() => {
    if (isOpen) ask({ title, message, confirmText, cancelText, danger: variant === "danger" }).then(async (yes) => { if (yes) await onConfirm(); onClose(); });
    // Asks once each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  return isOpen ? dialog : null;
};

export default ConfirmModal;
