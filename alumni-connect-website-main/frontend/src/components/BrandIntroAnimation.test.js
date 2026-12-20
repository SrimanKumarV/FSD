import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import BrandIntroAnimation, {
  IntroSplash,
  INTRO_SEEN_STORAGE_KEY,
  REPLAY_INTRO_EVENT,
  shouldPlayIntroOnBoot,
  replayIntro
} from './IntroSplash';

describe('BrandIntroAnimation / IntroSplash', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    jest.useFakeTimers();
    sessionStorage.clear();
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn()
    }));
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    window.matchMedia = originalMatchMedia;
  });

  test('exports both BrandIntroAnimation and IntroSplash aliases and drives full choreography when appReady is true', () => {
    expect(IntroSplash).toBe(BrandIntroAnimation);
    const onComplete = jest.fn();

    render(<BrandIntroAnimation isActive appReady onComplete={onComplete} />);

    const dialog = screen.getByTestId('brand-intro-animation');
    expect(dialog).toHaveAttribute('data-phase', 'enter');
    expect(screen.getByAltText('Alumnex Connect logo')).toHaveAttribute('src', '/logo.png');
    expect(screen.getByText('Alumnex Connect')).toBeInTheDocument();
    expect(screen.queryByLabelText('Skip intro animation')).not.toBeInTheDocument();

    // 600ms -> Skip button appears; 700ms -> slide
    act(() => { jest.advanceTimersByTime(720); });
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'slide');
    expect(screen.getByLabelText('Skip intro animation')).toBeInTheDocument();

    // 1250ms -> wordmark reveal
    act(() => { jest.advanceTimersByTime(550); });
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'reveal');

    // 2050ms -> final hold
    act(() => { jest.advanceTimersByTime(800); });
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'hold');

    // 2700ms -> exit triggers, 420ms later -> onComplete fires & persists session key
    act(() => { jest.advanceTimersByTime(680); });
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'exit');

    act(() => { jest.advanceTimersByTime(450); });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(INTRO_SEEN_STORAGE_KEY)).toBe('1');
  });

  test('holds gracefully if appReady is false after Scene 4 and exits immediately when appReady turns true', () => {
    const onComplete = jest.fn();
    const { rerender } = render(<BrandIntroAnimation isActive appReady={false} onComplete={onComplete} />);

    act(() => { jest.advanceTimersByTime(2800); });
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'hold');
    expect(onComplete).not.toHaveBeenCalled();

    rerender(<BrandIntroAnimation isActive appReady onComplete={onComplete} />);
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'exit');

    act(() => { jest.advanceTimersByTime(420); });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  test('allows keyboard/click Skip after 600ms and persists seen state', () => {
    const onComplete = jest.fn();
    render(<BrandIntroAnimation isActive appReady={false} onComplete={onComplete} />);

    act(() => { jest.advanceTimersByTime(650); });
    fireEvent.click(screen.getByLabelText('Skip intro animation'));
    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'exit');

    act(() => { jest.advanceTimersByTime(420); });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(INTRO_SEEN_STORAGE_KEY)).toBe('1');
  });

  test('honors prefers-reduced-motion: reduce with fast crossfade', () => {
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn()
    }));

    const onComplete = jest.fn();
    render(<BrandIntroAnimation isActive appReady onComplete={onComplete} />);

    expect(screen.getByTestId('brand-intro-animation')).toHaveAttribute('data-phase', 'hold');
    act(() => { jest.advanceTimersByTime(750); });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  test('shouldPlayIntroOnBoot protects OAuth redirects, persists session, and supports ?intro=1 and replayIntro()', () => {
    expect(shouldPlayIntroOnBoot({ pathname: '/', search: '' })).toBe(true);

    sessionStorage.setItem(INTRO_SEEN_STORAGE_KEY, '1');
    expect(shouldPlayIntroOnBoot({ pathname: '/dashboard', search: '' })).toBe(false);
    expect(shouldPlayIntroOnBoot({ pathname: '/dashboard', search: '?intro=1' })).toBe(true);

    sessionStorage.clear();
    expect(shouldPlayIntroOnBoot({ pathname: '/oauth/google/callback', search: '' })).toBe(false);
    expect(shouldPlayIntroOnBoot({ pathname: '/login', search: '?code=abc123' })).toBe(false);
    expect(shouldPlayIntroOnBoot({ pathname: '/', search: '?intro=0' })).toBe(false);

    sessionStorage.setItem(INTRO_SEEN_STORAGE_KEY, '1');
    const replayListener = jest.fn();
    window.addEventListener(REPLAY_INTRO_EVENT, replayListener);
    replayIntro();
    expect(sessionStorage.getItem(INTRO_SEEN_STORAGE_KEY)).toBeNull();
    expect(replayListener).toHaveBeenCalledTimes(1);
    window.removeEventListener(REPLAY_INTRO_EVENT, replayListener);
  });
});
