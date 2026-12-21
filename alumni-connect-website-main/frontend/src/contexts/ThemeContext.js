import React, { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo } from 'react';

const ThemeContext = createContext();

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export const useOptionalTheme = () => useContext(ThemeContext) || {
  theme: 'designcode-light',
  isDark: false,
  isPremiumTheme: false,
  animationIntensity: 'standard',
  interfaceDensity: 'comfortable',
  ambientEffects: true,
};

export const CLASSIC_THEMES = [
  {
    id: 'designcode-light',
    name: 'Default Light',
    badge: 'Classic',
    personality: 'Crisp glassmorphism with bright violet & sky blue accents.',
    swatches: ['#F2F2F7', '#FFFFFF', '#E8DEFF', '#C9E4FF', '#7B61FF', '#1C1C1E'],
    isDark: false,
    isPremium: false,
  },
  {
    id: 'designcode-dark',
    name: 'Default Dark',
    badge: 'Classic',
    personality: 'Deep obsidian contrast with vibrant violet glow.',
    swatches: ['#000000', '#1D1D1F', '#2C2C2E', '#2D1B69', '#7B61FF', '#F5F5F7'],
    isDark: true,
    isPremium: false,
  },
  {
    id: 'stitch',
    name: 'Stitch',
    badge: 'SOON',
    personality: 'Experimental Material navy glass shell workspace.',
    swatches: ['#0B0D18', '#15192D', '#2563EB', '#7C3AED', '#60A5FA', '#F1F5F9'],
    isDark: true,
    isPremium: false,
    isPreviewOnly: true,
  },
];

export const PREMIUM_THEMES = [
  {
    id: 'smoky-lavender',
    number: '01',
    name: 'Smoky Lavender',
    personality: 'Elegant, Creative, Modern, Sophisticated.',
    description: 'Soft lavender borders, subtle ambient glows, and refined creative-professional surfaces.',
    swatches: ['#17151C', '#292531', '#45404F', '#716879', '#AAA2B3', '#E2DDE7'],
    isDark: true,
    isPremium: true,
  },
  {
    id: 'warm-mocha',
    number: '02',
    name: 'Warm Mocha',
    personality: 'Warm, Luxury, Timeless, Premium.',
    description: 'Rich espresso surfaces, warm ambient lighting, and soft champagne highlights.',
    swatches: ['#211B1A', '#382A28', '#60433D', '#916B60', '#C1A094', '#E8D8CE'],
    isDark: true,
    isPremium: true,
  },
  {
    id: 'forest-olive',
    number: '03',
    name: 'Forest & Olive',
    personality: 'Natural, Organic, Refined, Calm.',
    description: 'Deep forest foliage tones layered with muted olive highlights and ivory contrast.',
    swatches: ['#17251F', '#344B3A', '#65745A', '#A6A078', '#D6C99A', '#F1EBDD'],
    isDark: true,
    isPremium: true,
  },
  {
    id: 'midnight-slate',
    number: '04',
    name: 'Midnight Slate',
    personality: 'Professional, Technical, Premium, Corporate.',
    description: 'Enterprise midnight navy surfaces paired with cool technical slate highlights.',
    swatches: ['#111522', '#1E263B', '#303D59', '#536684', '#98A9C4', '#DCE3EF'],
    isDark: true,
    isPremium: true,
  },
  {
    id: 'burgundy-rose',
    number: '05',
    name: 'Burgundy Rose',
    personality: 'Bold, Romantic, Fashion-Forward, Distinctive.',
    description: 'Velvet burgundy layers accented with warm rose illumination and blush ink.',
    swatches: ['#1D1015', '#421B29', '#702B40', '#A64C61', '#D28B96', '#F1DDE0'],
    isDark: true,
    isPremium: true,
  },
];

export const ALL_THEMES = [...CLASSIC_THEMES, ...PREMIUM_THEMES];

const PREMIUM_IDS = new Set(PREMIUM_THEMES.map((t) => t.id));
const ALLOWED_THEMES = ALL_THEMES.map((t) => t.id);
const ALL_THEME_CLASSES = [
  'dark',
  'theme-minimalist-light',
  'theme-minimalist-dark',
  'theme-cyber-neon',
  'theme-heroui-light',
  'theme-heroui-dark',
  'theme-designcode-light',
  'theme-designcode-dark',
  'theme-stitch',
  'theme-smoky-lavender',
  'theme-warm-mocha',
  'theme-forest-olive',
  'theme-midnight-slate',
  'theme-burgundy-rose',
];

const MOTION_STORAGE_KEY = 'alumnex_animation_intensity';
const DENSITY_STORAGE_KEY = 'alumnex_interface_density';
const AMBIENT_STORAGE_KEY = 'alumnex_ambient_effects';

export const normalizeTheme = (saved) => {
  if (!saved || typeof saved !== 'string') return 'designcode-light';
  if (ALLOWED_THEMES.includes(saved)) return saved;
  if (saved === 'dark' || saved.includes('dark') || saved === 'cyber-neon') return 'designcode-dark';
  return 'designcode-light';
};

const normalizeMotion = (val) => (
  ['reduced', 'standard', 'enhanced'].includes(val) ? val : 'standard'
);

const normalizeDensity = (val) => (
  ['comfortable', 'compact'].includes(val) ? val : 'comfortable'
);

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => {
    try {
      const savedTheme = localStorage.getItem('theme');
      if (savedTheme) return normalizeTheme(savedTheme);
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'designcode-dark';
      }
    } catch { /* ignore storage restrictions */ }
    return 'designcode-light';
  });

  const [animationIntensity, setAnimationIntensityState] = useState(() => {
    try {
      return normalizeMotion(localStorage.getItem(MOTION_STORAGE_KEY));
    } catch {
      return 'standard';
    }
  });

  const [interfaceDensity, setInterfaceDensityState] = useState(() => {
    try {
      return normalizeDensity(localStorage.getItem(DENSITY_STORAGE_KEY));
    } catch {
      return 'comfortable';
    }
  });

  const [ambientEffects, setAmbientEffectsState] = useState(() => {
    try {
      const saved = localStorage.getItem(AMBIENT_STORAGE_KEY);
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });

  // Tracks whether dark mode is forced (e.g. by landing page)
  const [isDarkForced, setIsDarkForced] = useState(false);
  const transitionTimerRef = useRef(null);
  const hasMountedRef = useRef(false);

  const activeTheme = isDarkForced ? 'designcode-dark' : theme;
  const isPremiumTheme = PREMIUM_IDS.has(activeTheme);
  const isDark = activeTheme === 'designcode-dark' || activeTheme === 'stitch' || isPremiumTheme;

  const activeThemeMeta = useMemo(
    () => ALL_THEMES.find((t) => t.id === activeTheme) || CLASSIC_THEMES[0],
    [activeTheme]
  );

  // Sync theme classes, data attributes, and smooth theme crossfade onto <html>
  useEffect(() => {
    try {
      if (!isDarkForced) {
        localStorage.setItem('theme', theme);
      }
    } catch { /* ignore */ }

    const applied = isDarkForced ? 'designcode-dark' : normalizeTheme(theme);
    const rootEl = document.documentElement;

    if (hasMountedRef.current && animationIntensity !== 'reduced') {
      rootEl.classList.add('theme-transitioning');
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = setTimeout(() => {
        rootEl.classList.remove('theme-transitioning');
      }, 380);
    }
    hasMountedRef.current = true;

    rootEl.classList.remove(...ALL_THEME_CLASSES);

    if (applied === 'designcode-light') {
      rootEl.classList.add('theme-designcode-light');
    } else if (applied === 'designcode-dark') {
      rootEl.classList.add('theme-designcode-dark', 'dark');
    } else if (applied === 'stitch') {
      rootEl.classList.add('theme-stitch', 'dark');
    } else {
      rootEl.classList.add(`theme-${applied}`, 'dark');
    }

    rootEl.setAttribute('data-theme', applied);
    if (PREMIUM_IDS.has(applied)) {
      rootEl.setAttribute('data-premium-theme', 'true');
    } else {
      rootEl.removeAttribute('data-premium-theme');
    }

    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, [theme, isDarkForced, animationIntensity]);

  // Apply motion, density, and ambient attributes globally
  useEffect(() => {
    const rootEl = document.documentElement;
    rootEl.setAttribute('data-motion', animationIntensity);
    rootEl.setAttribute('data-density', interfaceDensity);
    rootEl.setAttribute('data-ambient', ambientEffects ? 'on' : 'off');
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, animationIntensity);
      localStorage.setItem(DENSITY_STORAGE_KEY, interfaceDensity);
      localStorage.setItem(AMBIENT_STORAGE_KEY, String(Boolean(ambientEffects)));
    } catch { /* ignore */ }
  }, [animationIntensity, interfaceDensity, ambientEffects]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const darkActive = prev === 'designcode-dark' || prev === 'stitch' || PREMIUM_IDS.has(prev);
      return darkActive ? 'designcode-light' : 'designcode-dark';
    });
  }, []);

  const changeTheme = useCallback((newTheme) => {
    setTheme(normalizeTheme(newTheme));
  }, []);

  const setAnimationIntensity = useCallback((intensity) => {
    setAnimationIntensityState(normalizeMotion(intensity));
  }, []);

  const setInterfaceDensity = useCallback((density) => {
    setInterfaceDensityState(normalizeDensity(density));
  }, []);

  const setAmbientEffects = useCallback((enabled) => {
    setAmbientEffectsState(Boolean(enabled));
  }, []);

  const resetAppearanceSettings = useCallback(() => {
    setTheme('designcode-light');
    setAnimationIntensityState('standard');
    setInterfaceDensityState('comfortable');
    setAmbientEffectsState(true);
    return {
      theme: 'designcode-light',
      animationIntensity: 'standard',
      interfaceDensity: 'comfortable',
      ambientEffects: true,
    };
  }, []);

  const syncPreferencesFromUser = useCallback((prefs) => {
    if (!prefs || typeof prefs !== 'object') return;
    if (prefs.theme && ALLOWED_THEMES.includes(prefs.theme)) {
      setTheme(prefs.theme);
    }
    if (prefs.animationIntensity) {
      setAnimationIntensityState(normalizeMotion(prefs.animationIntensity));
    }
    if (prefs.interfaceDensity) {
      setInterfaceDensityState(normalizeDensity(prefs.interfaceDensity));
    }
    if (typeof prefs.ambientEffects === 'boolean') {
      setAmbientEffectsState(prefs.ambientEffects);
    }
  }, []);

  const forceDarkMode = useCallback(() => {
    setIsDarkForced(true);
  }, []);

  const releaseDarkMode = useCallback(() => {
    setIsDarkForced(false);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme: activeTheme,
        userTheme: theme,
        isDark,
        isPremiumTheme,
        activeThemeMeta,
        animationIntensity,
        interfaceDensity,
        ambientEffects,
        toggleTheme,
        changeTheme,
        setAnimationIntensity,
        setInterfaceDensity,
        setAmbientEffects,
        resetAppearanceSettings,
        syncPreferencesFromUser,
        forceDarkMode,
        releaseDarkMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};
