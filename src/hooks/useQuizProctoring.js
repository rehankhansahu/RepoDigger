import { useEffect, useRef } from 'react';

/**
 * 1-Strike Anti-Cheat Proctoring Hook.
 * Immediately calls `onViolation(reason)` on tab switch, window blur,
 * copy/context-menu attempt, blocked DevTools shortcut, fullscreen exit,
 * or restricted outside click — with a brief grace period on initial fullscreen entry.
 */
export function useQuizProctoring({
  enabled = false,
  requireFullscreenExitCheck = false,
  blockExternalClicks = false,
  onViolation,
}) {
  const triggeredRef = useRef(false);
  const enteredFullscreenRef = useRef(false);
  const graceUntilRef = useRef(0);
  const onViolationRef = useRef(onViolation);

  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  useEffect(() => {
    if (!enabled) {
      triggeredRef.current = false;
      enteredFullscreenRef.current = false;
      graceUntilRef.current = 0;
      return;
    }

    triggeredRef.current = false;
    enteredFullscreenRef.current = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    // Avoid false triggers during browser fullscreen transition / permission prompt
    graceUntilRef.current = Date.now() + 500;

    const triggerOnce = (reason) => {
      if (triggeredRef.current) return;
      triggeredRef.current = true;
      onViolationRef.current?.(reason);
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        triggerOnce('Switched browser tab or minimized window');
      }
    };

    const handleWindowBlur = () => {
      if (Date.now() < graceUntilRef.current) return;
      setTimeout(() => {
        if (!triggeredRef.current && Date.now() >= graceUntilRef.current && !document.hasFocus()) {
          triggerOnce('Switched to another window or application (lost focus)');
        }
      }, 90);
    };

    const handleContextMenu = (e) => {
      e.preventDefault();
      triggerOnce('Attempted right-click / context menu');
    };

    const handleCopyOrCut = (e) => {
      e.preventDefault();
      triggerOnce('Attempted to copy quiz content');
    };

    const handleKeyDown = (e) => {
      const key = (e.key || '').toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'F12') {
        e.preventDefault();
        triggerOnce('Pressed DevTools shortcut (F12)');
        return;
      }

      if (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
        e.preventDefault();
        triggerOnce(`Pressed DevTools shortcut (${e.ctrlKey ? 'Ctrl' : 'Cmd'}+Shift+${key.toUpperCase()})`);
        return;
      }

      if (mod && (key === 'u' || key === 'c' || key === 'x' || key === 's')) {
        e.preventDefault();
        triggerOnce(`Pressed blocked shortcut (${e.ctrlKey ? 'Ctrl' : 'Cmd'}+${key.toUpperCase()})`);
      }
    };

    const handleFullscreenChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) {
        enteredFullscreenRef.current = true;
      } else if (
        requireFullscreenExitCheck &&
        enteredFullscreenRef.current &&
        Date.now() >= graceUntilRef.current
      ) {
        triggerOnce('Exited fullscreen mode during proctored quiz');
      }
    };

    const handleRestrictedClick = (e) => {
      if (!blockExternalClicks) return;
      const interactive = e.target?.closest?.('button, a, [role="button"]');
      if (!interactive) return;
      if (interactive.closest('[data-proctor-allow="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
      const label = (interactive.getAttribute('aria-label') || interactive.textContent || 'Restricted button')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 48);
      triggerOnce(`Clicked restricted button (${label})`);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('click', handleRestrictedClick, true);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('click', handleRestrictedClick, true);
    };
  }, [enabled, requireFullscreenExitCheck, blockExternalClicks]);
}
