import React from 'react';
import { motion } from 'framer-motion';
import { useOptionalTheme } from '../../contexts/ThemeContext';

const PageWrapper = ({ children, className = '' }) => {
  const { animationIntensity } = useOptionalTheme();
  const osReduced = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isReduced = animationIntensity === 'reduced' || osReduced;
  const isEnhanced = animationIntensity === 'enhanced' && !isReduced;

  const variants = isReduced
    ? {
        initial: { opacity: 1, y: 0, scale: 1 },
        in: { opacity: 1, y: 0, scale: 1 },
        out: { opacity: 1, y: 0, scale: 1 },
      }
    : {
        initial: {
          opacity: 0,
          y: isEnhanced ? 16 : 8,
          scale: isEnhanced ? 0.988 : 0.996,
        },
        in: {
          opacity: 1,
          y: 0,
          scale: 1,
        },
        out: {
          opacity: 0,
          y: isEnhanced ? -10 : -4,
          scale: 1,
        },
      };

  const transition = isReduced
    ? { duration: 0.01 }
    : isEnhanced
      ? { type: 'spring', stiffness: 320, damping: 28, mass: 0.78 }
      : { duration: 0.22, ease: [0.22, 1, 0.36, 1] };

  return (
    <motion.div
      initial="initial"
      animate="in"
      exit="out"
      variants={variants}
      transition={transition}
      className={`w-full ${className}`}
    >
      {children}
    </motion.div>
  );
};

export default PageWrapper;
