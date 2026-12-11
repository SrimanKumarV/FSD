import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import toast from 'react-hot-toast';
import ThemedToaster from './ThemedToaster';

const mockUseTheme = jest.fn();

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

describe('ThemedToaster Light/Dark & Field-Anchored Confirmations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  });

  test('anchors confirmation bubble near clicked field in light mode with light theme palette', () => {
    mockUseTheme.mockReturnValue({ theme: 'designcode-light', isDark: false });

    render(
      <div>
        <button type="button">Save Profile</button>
        <ThemedToaster />
      </div>
    );

    const button = screen.getByRole('button', { name: 'Save Profile' });
    button.getBoundingClientRect = () => ({
      top: 320,
      bottom: 360,
      left: 240,
      right: 360,
      width: 120,
      height: 40,
    });

    fireEvent.pointerDown(button);
    act(() => {
      toast.success('Profile saved successfully');
    });

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Profile saved successfully');
    expect(notice).toHaveAttribute('data-theme-mode', 'light');
    expect(notice.style.color).toBe('rgb(15, 23, 42)');
    expect(parseFloat(notice.style.top)).toBeGreaterThanOrEqual(360);
  });

  test('renders anchored confirmation bubble with dark theme palette when isDark is true', () => {
    mockUseTheme.mockReturnValue({ theme: 'designcode-dark', isDark: true });

    render(
      <div>
        <input aria-label="Phone input" />
        <ThemedToaster />
      </div>
    );

    const input = screen.getByLabelText('Phone input');
    input.getBoundingClientRect = () => ({
      top: 400,
      bottom: 440,
      left: 180,
      right: 380,
      width: 200,
      height: 40,
    });

    fireEvent.focusIn(input);
    act(() => {
      toast.error('Please enter a valid phone number');
    });

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Please enter a valid phone number');
    expect(notice).toHaveAttribute('data-theme-mode', 'dark');
    expect(notice.style.color).toBe('rgb(248, 250, 252)');
  });
});
