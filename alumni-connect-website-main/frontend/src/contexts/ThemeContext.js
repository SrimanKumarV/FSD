import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';

const ThemeContext = createContext();

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

const ALLOWED_THEMES = ['designcode-light', 'designcode-dark', 'stitch'];

// Migrate legacy or removed theme values to the supported themes (Default Light, Default Dark, Stitch)
const normalizeTheme = (saved) => {
  if (!saved || typeof saved !== 'string') return 'designcode-light';
  if (ALLOWED_THEMES.includes(saved)) return saved;
  if (saved === 'dark' || saved.includes('dark') || saved === 'cyber-neon') return 'designcode-dark';
  return 'designcode-light';
};

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => {
    // Check local storage or system preference on initial load
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
      return normalizeTheme(savedTheme);
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'designcode-dark';
    }
    return 'designcode-light';
  });

  // Tracks whether dark mode is being forced (e.g. by the landing page)
  const [isDarkForced, setIsDarkForced] = useState(false);

  // The theme value that CSS actually sees (forced override or user choice)
  const activeTheme = isDarkForced ? 'designcode-dark' : theme;

  useEffect(() => {
    // Persist the user's real preference (not the forced override)
    if (!isDarkForced) {
      localStorage.setItem('theme', theme);
    }

    const applied = isDarkForced ? 'designcode-dark' : normalizeTheme(theme);

    // Remove previous theme classes (including any legacy classes)
    document.documentElement.classList.remove(
      'dark',
      'theme-minimalist-light',
      'theme-minimalist-dark',
      'theme-cyber-neon',
      'theme-heroui-light',
      'theme-heroui-dark',
      'theme-designcode-light',
      'theme-designcode-dark',
      'theme-stitch'
    );

    if (applied === 'designcode-light') {
      document.documentElement.classList.add('theme-designcode-light');
    } else if (applied === 'designcode-dark') {
      document.documentElement.classList.add('theme-designcode-dark', 'dark');
    } else if (applied === 'stitch') {
      document.documentElement.classList.add('theme-stitch', 'dark');
    }
  }, [theme, isDarkForced]);

  // Toggle between the two DC default themes
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const isDarkMode = prev === 'designcode-dark' || prev === 'stitch';
      return isDarkMode ? 'designcode-light' : 'designcode-dark';
    });
  }, []);

  const changeTheme = useCallback((newTheme) => {
    setTheme(normalizeTheme(newTheme));
  }, []);

  // Force dark mode (used by landing page). Overrides display without mutating user preference.
  const forceDarkMode = useCallback(() => {
    setIsDarkForced(true);
  }, []);

  // Release dark mode override cleanly and restore the active theme naturally.
  const releaseDarkMode = useCallback(() => {
    setIsDarkForced(false);
  }, []);

  // Helper: is the active theme visually dark?
  const isDark = activeTheme === 'designcode-dark' || activeTheme === 'stitch';

  return (
    <ThemeContext.Provider value={{ theme: activeTheme, isDark, toggleTheme, changeTheme, forceDarkMode, releaseDarkMode }}>
      {children}
    </ThemeContext.Provider>
  );
};
