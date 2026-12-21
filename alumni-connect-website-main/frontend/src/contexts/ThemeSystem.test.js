import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider, useTheme, PREMIUM_THEMES } from './ThemeContext';
import AppearancePreferencesCard from '../components/settings/AppearancePreferencesCard';
import { getThemePalette } from '../components/ui/ThemedToaster';

const mockUpdateProfile = jest.fn(() => Promise.resolve({ success: true }));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-theme-1', name: 'Aarav Patel', role: 'student' },
  }),
}));

jest.mock('../contexts/ProfileContext', () => ({
  useProfile: () => ({
    updateProfile: (...args) => mockUpdateProfile(...args),
  }),
}));

const ThemeHarness = () => {
  const { theme, animationIntensity, interfaceDensity, ambientEffects, syncPreferencesFromUser } = useTheme();
  return (
    <div>
      <span data-testid="current-theme">{theme}</span>
      <span data-testid="current-motion">{animationIntensity}</span>
      <span data-testid="current-density">{interfaceDensity}</span>
      <span data-testid="current-ambient">{String(ambientEffects)}</span>
      <button
        type="button"
        onClick={() => syncPreferencesFromUser({ theme: 'forest-olive', animationIntensity: 'reduced', interfaceDensity: 'compact', ambientEffects: false })}
      >
        Sync User Prefs
      </button>
    </div>
  );
};

describe('Five Premium Global Themes & Appearance Preferences', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-premium-theme');
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-density');
    document.documentElement.removeAttribute('data-ambient');
  });

  test('renders Default Light, Default Dark, Stitch, and all 5 signature themes individually', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <AppearancePreferencesCard onOpenStitchModal={jest.fn()} />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Default Light')).toBeInTheDocument();
    expect(screen.getByText('Default Dark')).toBeInTheDocument();
    expect(screen.getByText('Stitch')).toBeInTheDocument();

    for (const item of PREMIUM_THEMES) {
      expect(screen.getByText(item.name)).toBeInTheDocument();
      expect(screen.getByLabelText(`Select ${item.name} theme`)).toBeInTheDocument();
    }
  });

  test('selecting any of the 5 themes updates DOM attributes, localStorage, and backend profile preference', async () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ThemeHarness />
          <AppearancePreferencesCard onOpenStitchModal={jest.fn()} />
        </ThemeProvider>
      </MemoryRouter>
    );

    for (const item of PREMIUM_THEMES) {
      await act(async () => {
        fireEvent.click(screen.getByLabelText(`Select ${item.name} theme`));
      });
      expect(screen.getByTestId('current-theme')).toHaveTextContent(item.id);
      expect(document.documentElement).toHaveClass(`theme-${item.id}`, 'dark');
      expect(document.documentElement).toHaveAttribute('data-theme', item.id);
      expect(document.documentElement).toHaveAttribute('data-premium-theme', 'true');
      expect(localStorage.getItem('theme')).toBe(item.id);
      expect(mockUpdateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          appearancePreferences: expect.objectContaining({ theme: item.id }),
        }),
        null,
        { silent: true }
      );
    }
  });

  test('supports Default Light and Default Dark alongside motion, density, ambient effects, and reset', async () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ThemeHarness />
          <AppearancePreferencesCard onOpenStitchModal={jest.fn()} />
        </ThemeProvider>
      </MemoryRouter>
    );

    await act(async () => {
      fireEvent.click(screen.getByText('Reduced'));
      fireEvent.click(screen.getByText('Compact'));
      fireEvent.click(screen.getByRole('switch', { name: 'Enable ambient visual effects' }));
    });

    expect(document.documentElement).toHaveAttribute('data-motion', 'reduced');
    expect(document.documentElement).toHaveAttribute('data-density', 'compact');
    expect(document.documentElement).toHaveAttribute('data-ambient', 'off');

    await act(async () => {
      fireEvent.click(screen.getByText('Default Dark'));
    });
    expect(document.documentElement).toHaveClass('theme-designcode-dark', 'dark');
    expect(document.documentElement).not.toHaveAttribute('data-premium-theme');

    await act(async () => {
      fireEvent.click(screen.getByText('Reset Appearance'));
    });
    expect(screen.getByTestId('current-theme')).toHaveTextContent('designcode-light');
    expect(screen.getByTestId('current-motion')).toHaveTextContent('standard');
    expect(screen.getByTestId('current-density')).toHaveTextContent('comfortable');
    expect(screen.getByTestId('current-ambient')).toHaveTextContent('true');
  });

  test('restores saved theme from localStorage and syncs authenticated user preferences', async () => {
    localStorage.setItem('theme', 'burgundy-rose');
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ThemeHarness />
        </ThemeProvider>
      </MemoryRouter>
    );
    expect(screen.getByTestId('current-theme')).toHaveTextContent('burgundy-rose');

    await act(async () => {
      fireEvent.click(screen.getByText('Sync User Prefs'));
    });
    expect(screen.getByTestId('current-theme')).toHaveTextContent('forest-olive');
    expect(screen.getByTestId('current-motion')).toHaveTextContent('reduced');
    expect(screen.getByTestId('current-density')).toHaveTextContent('compact');
    expect(screen.getByTestId('current-ambient')).toHaveTextContent('false');
  });

  test('ThemedToaster provides custom palette definitions for every premium theme', () => {
    const expectedBg = {
      'smoky-lavender': 'rgba(41, 37, 49, 0.96)',
      'warm-mocha': 'rgba(56, 42, 40, 0.96)',
      'forest-olive': 'rgba(52, 75, 58, 0.96)',
      'midnight-slate': 'rgba(30, 38, 59, 0.96)',
      'burgundy-rose': 'rgba(66, 27, 41, 0.96)',
    };
    Object.entries(expectedBg).forEach(([id, bg]) => {
      const p = getThemePalette(id);
      expect(p.mode).toBe(id);
      expect(p.background).toBe(bg);
    });
  });
});
