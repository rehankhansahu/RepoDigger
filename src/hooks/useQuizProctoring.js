import { useEffect, useRef } from 'react';

/**
 * 1-Strike Anti-Cheat Proctoring Hook.
 * Immediately calls `onViolation(reason)` on the first tab switch, window blur,
 * copy/context-menu attempt, blocked DevTools shortcut, or fullscreen exit.
 */
export function useQuizProctoring({
  enabled = false,
  requireFullscreenExitCheck = false,
  blockExternalClicks = false,
  onViolation,
}) {
  const triggeredRef = useRef(false);
  const enteredFullscreenRef = useRef(false);
  const onViolationRef = useRef(onViolation);

  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  useEffect(() => {
    if (!enabled) {
      triggeredRef.current = false;
      enteredFullscreenRef.current = false;
      return;
    }

    triggeredRef.current = false;
    enteredFullscreenRef.current = Boolean(document.fullscreenElement);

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
      // Short microtask check avoids false positives when an internal element grabs focus
      setTimeout(() => {
        if (!triggeredRef.current && !document.hasFocus()) {
          triggerOnce('Switched to another window or application (lost focus)');
        }
      }, 80);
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
      if (document.fullscreenElement) {
        enteredFullscreenRef.current = true;
      } else if (requireFullscreenExitCheck && enteredFullscreenRef.current) {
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
    document.addEventListener('click', handleRestrictedClick, true);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('click', handleRestrictedClick, true);
    };
  }, [enabled, requireFullscreenExitCheck, blockExternalClicks]);
}
