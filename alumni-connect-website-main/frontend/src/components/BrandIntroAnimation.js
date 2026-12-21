import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import '../styles/introSplash.css';

export const INTRO_SEEN_STORAGE_KEY = 'alumnex_intro_seen_v1';
export const REPLAY_INTRO_EVENT = 'alumnex:replay-intro';

const OAUTH_SKIP_PREFIXES = ['/oauth/', '/auth/callback', '/verify-email', '/verify-2fa'];

export function isOAuthOrAuthCallbackLocation(loc = typeof window !== 'undefined' ? window.location : null) {
  if (!loc) return false;
  const path = String(loc.pathname || '').toLowerCase();
  if (OAUTH_SKIP_PREFIXES.some(prefix => path.startsWith(prefix))) return true;
  const params = new URLSearchParams(loc.search || '');
  return params.has('code') || params.has('oauth');
}

export function shouldPlayIntroOnBoot(loc = typeof window !== 'undefined' ? window.location : null) {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(loc?.search || '');
  if (params.get('intro') === '0') return false;
  if (params.get('intro') === '1') return true;
  if (isOAuthOrAuthCallbackLocation(loc)) return false;

  try {
    return sessionStorage.getItem(INTRO_SEEN_STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

export function replayIntro() {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(INTRO_SEEN_STORAGE_KEY);
  } catch { /* ignore storage restrictions */ }
  window.dispatchEvent(new CustomEvent(REPLAY_INTRO_EVENT));
}

if (typeof window !== 'undefined') {
  window.__alumnexReplayIntro = replayIntro;
}

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1];

export const BrandIntroAnimation = ({
  isActive = true,
  appReady = true,
  onComplete,
  logoSrc = '/logo.png',
  brandName = 'Alumnex Connect'
}) => {
  // Phases: 'enter' -> 'slide' -> 'reveal' -> 'hold' -> 'exit'
  const [phase, setPhase] = useState('enter');
  const [showSkip, setShowSkip] = useState(false);
  const [showWaitBar, setShowWaitBar] = useState(false);
  const [centerShiftPx, setCenterShiftPx] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth < 480 ? 78 : 114
  ));

  const lockupRef = useRef(null);
  const wordmarkRef = useRef(null);
  const timersRef = useRef([]);
  const completedRef = useRef(false);
  const holdReachedRef = useRef(false);

  const reducedMotion = (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) || (
    typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-motion') === 'reduced'
  );

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach(id => clearTimeout(id));
    timersRef.current = [];
  }, []);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearAllTimers();
    try {
      sessionStorage.setItem(INTRO_SEEN_STORAGE_KEY, '1');
    } catch { /* ignore storage errors */ }
    onComplete?.();
  }, [clearAllTimers, onComplete]);

  const triggerExit = useCallback(() => {
    if (phase === 'exit' || completedRef.current) return;
    setPhase('exit');
    const doneDelay = reducedMotion ? 160 : 380;
    const t = setTimeout(() => finishIntro(), doneDelay);
    timersRef.current.push(t);
  }, [phase, reducedMotion, finishIntro]);

  // Measure lockup geometry synchronously before paint so Scene 1 starts dead-center
  useLayoutEffect(() => {
    if (!isActive || reducedMotion) return;
    const wordmarkEl = wordmarkRef.current;
    const lockupEl = lockupRef.current;
    if (!wordmarkEl || !lockupEl) return;

    const wWidth = wordmarkEl.offsetWidth || 0;
    const computedStyle = window.getComputedStyle(lockupEl);
    const gapPx = parseFloat(computedStyle.columnGap || computedStyle.gap || '16') || 16;
    if (wWidth > 0) {
      setCenterShiftPx(Math.round((wWidth + gapPx) / 2));
    }
  }, [isActive, reducedMotion]);

  // Preload logo image explicitly
  useEffect(() => {
    if (!isActive || typeof Image === 'undefined') return;
    const img = new Image();
    img.src = logoSrc;
  }, [isActive, logoSrc]);

  // Orchestrate multi-scene animation timeline
  useEffect(() => {
    if (!isActive) return undefined;

    completedRef.current = false;
    holdReachedRef.current = false;
    setShowSkip(false);
    setShowWaitBar(false);
    clearAllTimers();

    if (reducedMotion) {
      setPhase('hold');
      const skipTimer = setTimeout(() => setShowSkip(true), 150);
      const exitTimer = setTimeout(() => {
        holdReachedRef.current = true;
        if (appReady) {
          triggerExit();
        } else {
          setShowWaitBar(true);
        }
      }, 550);
      const capTimer = setTimeout(() => finishIntro(), 4500);
      timersRef.current.push(skipTimer, exitTimer, capTimer);
      return () => clearAllTimers();
    }

    setPhase('enter');

    // Scene 2: Slide emblem left slowly (~0.70s)
    const tSlide = setTimeout(() => setPhase('slide'), 700);
    // Allow subtle accessible skip control at 600ms
    const tSkip = setTimeout(() => setShowSkip(true), 600);
    // Scene 3: Reveal wordmark smoothly as logo finishes leftward glide (~1.25s)
    const tReveal = setTimeout(() => setPhase('reveal'), 1250);
    // Scene 4: Brand hold (~2.05s)
    const tHold = setTimeout(() => setPhase('hold'), 2050);
    // Scene 5 readiness check after natural ~0.65s brand hold (~2.70s)
    const tReadyGate = setTimeout(() => {
      holdReachedRef.current = true;
      if (appReady) {
        setPhase('exit');
        const tDone = setTimeout(() => finishIntro(), 420);
        timersRef.current.push(tDone);
      } else {
        setShowWaitBar(true);
      }
    }, 2700);
    // Hard safety cap so network/backend delay never locks UI indefinitely
    const tSafetyCap = setTimeout(() => {
      setPhase('exit');
      const tForce = setTimeout(() => finishIntro(), 320);
      timersRef.current.push(tForce);
    }, 5500);

    timersRef.current.push(tSlide, tSkip, tReveal, tHold, tReadyGate, tSafetyCap);

    return () => clearAllTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, reducedMotion]);

  // If hold already completed while waiting on auth/app hydration, exit as soon as appReady flips true
  useEffect(() => {
    if (isActive && holdReachedRef.current && appReady && phase !== 'exit' && !completedRef.current) {
      setShowWaitBar(false);
      triggerExit();
    }
  }, [isActive, appReady, phase, triggerExit]);

  if (!isActive) return null;

  const isEntering = phase === 'enter';
  const showWordmark = phase === 'reveal' || phase === 'hold' || phase === 'exit';

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Alumnex Connect loading intro"
      data-testid="brand-intro-animation"
      data-phase={phase}
      className="alumnex-intro-overlay"
      initial={{ opacity: 1, y: 0 }}
      animate={
        phase === 'exit'
          ? { opacity: 0, y: reducedMotion ? 0 : -10 }
          : { opacity: 1, y: 0 }
      }
      transition={{ duration: reducedMotion ? 0.16 : 0.38, ease: EASE_OUT_EXPO }}
    >
      {/* Soft radial aura */}
      <motion.div
        aria-hidden="true"
        className="alumnex-intro-halo"
        initial={{ opacity: 0, scale: 0.75 }}
        animate={
          phase === 'exit'
            ? { opacity: 0, scale: 1.05 }
            : { opacity: isEntering ? 0.85 : 0.6, scale: isEntering ? 1.05 : 0.95 }
        }
        transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
      />

      {/* Horizontal centered brand lockup: [Emblem]  Alumnex Connect */}
      <div ref={lockupRef} className="alumnex-intro-lockup">
        <motion.div
          className="alumnex-intro-logo-wrap"
          initial={
            reducedMotion
              ? { opacity: 0, x: 0, scale: 1 }
              : { opacity: 0, x: centerShiftPx, scale: 0.82 }
          }
          animate={
            reducedMotion
              ? { opacity: phase === 'exit' ? 0 : 1, x: 0, scale: 1 }
              : isEntering
                ? { opacity: 1, x: centerShiftPx, scale: 1.12 }
                : { opacity: 1, x: 0, scale: 1 }
          }
          transition={
            isEntering || reducedMotion
              ? { duration: reducedMotion ? 0.2 : 0.62, ease: EASE_OUT_EXPO }
              : { duration: 0.95, ease: [0.42, 0, 0.2, 1] }
          }
        >
          <div className="alumnex-intro-logo-badge">
            <img
              src={logoSrc}
              alt={`${brandName} logo`}
              className="alumnex-intro-logo-img"
              decoding="async"
              fetchPriority="high"
            />
          </div>
        </motion.div>

        <motion.div
          ref={wordmarkRef}
          className="alumnex-intro-wordmark-clip"
          initial={
            reducedMotion
              ? { opacity: 0, x: 0, clipPath: 'inset(0 0% 0 0)' }
              : { opacity: 0, x: 18, clipPath: 'inset(0 100% 0 0)' }
          }
          animate={
            reducedMotion
              ? { opacity: 1, x: 0, clipPath: 'inset(0 0% 0 0)' }
              : showWordmark
                ? { opacity: 1, x: 0, clipPath: 'inset(0 0% 0 0)' }
                : { opacity: 0, x: 18, clipPath: 'inset(0 100% 0 0)' }
          }
          transition={{ duration: reducedMotion ? 0.2 : 0.78, ease: EASE_OUT_EXPO }}
        >
          <span className={`alumnex-intro-wordmark ${phase === 'hold' && !reducedMotion ? 'alumnex-intro-wordmark-sheen' : ''}`}>{brandName}</span>
        </motion.div>
      </div>

      {/* Subtle hairline progress bar only if network hydration exceeds natural animation duration */}
      {showWaitBar && (
        <div className="alumnex-intro-progress-track" aria-hidden="true">
          <div className="alumnex-intro-progress-bar" />
        </div>
      )}

      {/* Accessible Skip trigger */}
      {showSkip && phase !== 'exit' && (
        <button
          type="button"
          onClick={triggerExit}
          aria-label="Skip intro animation"
          className="alumnex-intro-skip-btn"
        >
          Skip
        </button>
      )}
    </motion.div>
  );
};

export const IntroSplash = BrandIntroAnimation;
export default BrandIntroAnimation;
