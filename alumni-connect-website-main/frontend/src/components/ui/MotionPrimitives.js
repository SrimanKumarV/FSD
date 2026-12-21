import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useOptionalTheme } from '../../contexts/ThemeContext';

const prefersReduced = () => (
  typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

/**
 * Staggered container for grids and lists. Adapts timing to animationIntensity.
 */
export const StaggerGrid = ({ children, className = '', staggerDelay = 0.045, ...props }) => {
  const { animationIntensity } = useOptionalTheme();
  const isReduced = animationIntensity === 'reduced' || prefersReduced();
  const multiplier = animationIntensity === 'enhanced' ? 1.35 : 1;

  if (isReduced) {
    return (
      <div className={className} {...props}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: staggerDelay * multiplier,
          },
        },
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem = ({ children, className = '', ...props }) => {
  const { animationIntensity } = useOptionalTheme();
  const isReduced = animationIntensity === 'reduced' || prefersReduced();

  if (isReduced) {
    return (
      <div className={className} {...props}>
        {children}
      </div>
    );
  }

  const yOffset = animationIntensity === 'enhanced' ? 14 : 9;

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: yOffset },
        visible: {
          opacity: 1,
          y: 0,
          transition: {
            duration: animationIntensity === 'enhanced' ? 0.36 : 0.24,
            ease: [0.22, 1, 0.36, 1],
          },
        },
      }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
};

/**
 * Interactive card wrapper with GPU-composited hover lift and subtle glow border.
 */
export const MotionCard = React.forwardRef(({ children, className = '', hoverLift = true, ...props }, ref) => {
  const { animationIntensity } = useOptionalTheme();
  const isReduced = animationIntensity === 'reduced' || prefersReduced();

  if (isReduced || !hoverLift) {
    return (
      <div ref={ref} className={`glass-card ${className}`} {...props}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      ref={ref}
      whileHover={{ y: animationIntensity === 'enhanced' ? -4 : -2 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={`glass-card ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
});

MotionCard.displayName = 'MotionCard';

/**
 * GPU-friendly numeric counter using requestAnimationFrame with full cleanup.
 */
export const AnimatedCounter = ({ value = 0, duration = 550, suffix = '' }) => {
  const { animationIntensity } = useOptionalTheme();
  const target = Number(value) || 0;
  const isReduced = animationIntensity === 'reduced' || prefersReduced();
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (isReduced) {
      setDisplay(target);
      return undefined;
    }

    let frameId = null;
    const startVal = 0;
    const startTime = performance.now();
    const effectiveDuration = animationIntensity === 'enhanced' ? duration * 1.25 : duration;

    const tick = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / effectiveDuration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + (target - startVal) * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [target, duration, animationIntensity, isReduced]);

  return (
    <span className="tabular-nums">
      {display.toLocaleString()}
      {suffix}
    </span>
  );
};
