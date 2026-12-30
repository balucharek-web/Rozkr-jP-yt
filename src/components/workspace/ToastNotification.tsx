export interface ToastNotificationProps {
  message: string;
  visible: boolean;
}

export function ToastNotification({ message, visible }: ToastNotificationProps) {
  return (
    <div id="proToast" className={`pro-toast${visible ? ' is-visible' : ''}`} role="status" aria-live="polite">
      {message}
    </div>
  );
}
