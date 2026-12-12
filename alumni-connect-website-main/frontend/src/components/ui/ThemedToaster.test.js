import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import toast from 'react-hot-toast';
import ThemedToaster from './ThemedToaster';
import notify from '../../utils/notify';

const mockUseTheme = jest.fn();

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

describe('ThemedToaster & Centralized Notify Architecture', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: jest.fn().mockImplementation((query) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })),
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    act(() => {
      toast.remove();
    });
  });

  test('renders top-right toast notifications in light mode with dismiss button', () => {
    mockUseTheme.mockReturnValue({ theme: 'light', isDark: false });

    render(<ThemedToaster />);

    act(() => {
      notify.success('Profile updated successfully.');
    });

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Profile updated successfully.');
    expect(notice).toHaveAttribute('data-theme-mode', 'light');
    expect(notice).toHaveAttribute('data-toast-variant', 'success');

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(dismissBtn).toBeInTheDocument();
  });

  test('renders assertive alert notifications for error and warning variants in dark mode', () => {
    mockUseTheme.mockReturnValue({ theme: 'dark', isDark: true });

    render(<ThemedToaster />);

    act(() => {
      notify.error('Unable to save changes.');
      notify.warning('Your session will expire soon.');
    });

    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveAttribute('data-theme-mode', 'dark');
    expect(alerts.some((el) => el.textContent.includes('Unable to save changes.'))).toBe(true);
    expect(alerts.some((el) => el.textContent.includes('Your session will expire soon.'))).toBe(true);
  });

  test('deduplicates rapid identical notifications and skips errors already handled by api interceptor', () => {
    mockUseTheme.mockReturnValue({ theme: 'light', isDark: false });

    render(<ThemedToaster />);

    act(() => {
      notify.info('Draft saved locally.');
      notify.info('Draft saved locally.');
      notify.fromError({ _userNotified: true, response: { data: { message: 'Internal failure' } } }, 'Fallback');
    });

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(screen.queryByText('Internal failure')).toBeNull();
    expect(screen.queryByText('Fallback')).toBeNull();
  });
});
