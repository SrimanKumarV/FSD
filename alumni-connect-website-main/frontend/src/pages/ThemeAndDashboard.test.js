import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider, useTheme } from '../contexts/ThemeContext';
import Settings from './Settings';
import DefaultDashboard from './DefaultDashboard';
import { api } from '../utils/api';

jest.mock('../utils/api', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-1', name: 'Test User', email: 'test@example.com', role: 'student' },
    logout: jest.fn(),
  }),
}));

jest.mock('../contexts/ProfileContext', () => ({
  useProfile: () => ({
    updateProfile: jest.fn(),
  }),
}));

jest.mock('../services/updateService', () => ({
  isAndroidApp: () => false,
  checkForUpdate: jest.fn(),
  getCurrentAppInfo: () => Promise.resolve({ versionName: '1.0.0', versionCode: 1, platform: 'Web', isNative: false }),
}));

jest.mock('../components/profile/DevProfileSettings', () => () => <div>DevProfileSettings</div>);
jest.mock('../components/settings/GoogleCalendarSettingsCard', () => () => <div>GoogleCalendarSettingsCard</div>);
jest.mock('../components/settings/NotificationSettingsCard', () => () => <div>NotificationSettingsCard</div>);
jest.mock('../components/settings/BlockedUsersCard', () => () => <div>BlockedUsersCard</div>);
jest.mock('../components/AnimatedOTP', () => () => null);
jest.mock('../components/profile/CollegeProfileExtractor', () => () => null);
jest.mock('../components/activity/ActivityMomentumBanner', () => () => <div>MomentumBanner</div>);
jest.mock('../components/activity/DashboardTodayGoals', () => () => <div>TodayGoals</div>);
jest.mock('../components/activity/DashboardWeeklyActivity', () => () => <div data-testid="weekly-activity-card">Activity This Week</div>);
jest.mock('../components/activity/DashboardStreaks', () => () => <div data-testid="your-streaks-card">Your Streaks</div>);
jest.mock('../components/activity/DashboardMomentumInsight', () => () => null);
jest.mock('../components/dashboard/NextBestAction', () => () => null);
jest.mock('../components/dashboard/TodayScheduleWidget', () => () => null);
jest.mock('../utils/streakPushNotification', () => ({
  checkAndTriggerStreakPushNotification: jest.fn(),
}));

const ThemeProbe = () => {
  const { theme } = useTheme();
  return <span data-testid="active-theme">{theme}</span>;
};

describe('Theme Pruning & Dashboard Swapped Layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  test('ThemeContext migrates removed themes and Settings displays only Default Light, Default Dark, and Stitch', () => {
    localStorage.setItem('theme', 'cyber-neon');

    render(
      <MemoryRouter>
        <ThemeProvider>
          <ThemeProbe />
          <Settings />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('active-theme')).toHaveTextContent('designcode-dark');
    expect(screen.getByText('Default Light')).toBeInTheDocument();
    expect(screen.getByText('Default Dark')).toBeInTheDocument();
    expect(screen.getByText('Stitch')).toBeInTheDocument();

    expect(screen.queryByText('Classic Light')).not.toBeInTheDocument();
    expect(screen.queryByText('Classic Dark')).not.toBeInTheDocument();
    expect(screen.queryByText('Minimal Light')).not.toBeInTheDocument();
    expect(screen.queryByText('Minimal Dark')).not.toBeInTheDocument();
    expect(screen.queryByText('Cyber Neon')).not.toBeInTheDocument();
    expect(screen.queryByText('HeroUI Light')).not.toBeInTheDocument();
    expect(screen.queryByText('HeroUI Dark')).not.toBeInTheDocument();

    // Language selector & label remain untranslated when switching platform language
    const languageHeading = screen.getByText('Language');
    expect(languageHeading).toHaveClass('notranslate');
    expect(languageHeading).toHaveAttribute('translate', 'no');
    const languageSelect = screen.getByRole('combobox', { name: 'Language' });
    expect(languageSelect).toHaveClass('notranslate');
    expect(languageSelect).toHaveAttribute('translate', 'no');
  });

  test('DefaultDashboard swaps Upcoming Events and Your Streaks and puts Upcoming Events in an inner scroll container', async () => {
    const soon = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    api.get.mockResolvedValue({
      data: {
        stats: [],
        recentActivities: [],
        activity: {},
        upcomingEvents: Array.from({ length: 6 }, (_, i) => ({
          id: `evt-${i + 1}`,
          title: `Upcoming Event ${i + 1}`,
          startDate: soon,
          date: 'Tomorrow',
          host: 'Alumnex',
          type: 'community',
        })),
      },
    });

    render(
      <MemoryRouter>
        <DefaultDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Upcoming Event 1')).toBeInTheDocument();
    });

    const scrollBox = screen.getByTestId('dashboard-upcoming-events-scroll');
    expect(scrollBox).toHaveClass('max-h-72', 'overflow-y-auto');
    expect(screen.getByText('Upcoming Event 6')).toBeInTheDocument();

    // Verify Upcoming Events renders right after Activity This Week and BEFORE Your Streaks
    const weeklyEl = screen.getByTestId('weekly-activity-card');
    const upcomingEl = screen.getByText('Upcoming Events');
    const streaksEl = screen.getByTestId('your-streaks-card');
    const quickActionsEl = screen.getByText('Quick Actions');

    expect(weeklyEl.compareDocumentPosition(upcomingEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(upcomingEl.compareDocumentPosition(streaksEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(streaksEl.compareDocumentPosition(quickActionsEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
