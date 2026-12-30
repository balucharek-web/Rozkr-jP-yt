import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseToastResult {
  message: string;
  visible: boolean;
  showToast: (text: string) => void;
}

export function useToast(durationMs = 2400): UseToastResult {
  const [message, setMessage] = useState('');
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (text: string) => {
      setMessage(text);
      setVisible(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setVisible(false);
      }, durationMs);
    },
    [durationMs],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { message, visible, showToast };
}
