import React, { useEffect, useRef, useState } from 'react';
import { getActiveApiRequestCount, subscribeApiActivity } from '../services/api';

const CLICK_PULSE_MIN_MS = 320;
const CLICK_API_WINDOW_MS = 1000;

export function ButtonClickSpinner() {
  const [pulseActive, setPulseActive] = useState(false);
  const [apiActive, setApiActive] = useState(false);
  const pulseTimerRef = useRef<number | null>(null);
  const lastClickAtRef = useRef<number>(0);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const buttonEl = target.closest('button, [role="button"]') as HTMLButtonElement | HTMLElement | null;
      if (!buttonEl) return;
      if ((buttonEl as HTMLButtonElement).disabled || buttonEl.getAttribute('aria-disabled') === 'true') {
        return;
      }

      lastClickAtRef.current = Date.now();
      setPulseActive(true);
      if (getActiveApiRequestCount() > 0) {
        setApiActive(true);
      }

      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      pulseTimerRef.current = window.setTimeout(() => {
        setPulseActive(false);
        pulseTimerRef.current = null;
      }, CLICK_PULSE_MIN_MS);
    };

    const unsubApi = subscribeApiActivity((count) => {
      if (count > 0) {
        const withinClickWindow = Date.now() - lastClickAtRef.current <= CLICK_API_WINDOW_MS;
        if (withinClickWindow) {
          setApiActive(true);
        }
      } else {
        setApiActive(false);
      }
    });

    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      unsubApi();
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  if (!pulseActive && !apiActive) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memproses"
      className="fixed inset-0 z-[200] flex items-center justify-center pointer-events-none bg-transparent"
    >
      <div className="w-10 h-10 rounded-full border-[3.5px] border-[#033EDD]/25 border-t-[#033EDD] dark:border-blue-400/25 dark:border-t-blue-400 animate-spin" />
    </div>
  );
}
