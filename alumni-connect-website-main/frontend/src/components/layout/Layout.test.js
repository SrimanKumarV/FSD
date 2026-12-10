import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import Layout from './Layout';

const mockUseAuth = jest.fn();
const mockUseTheme = jest.fn();
const mockUseNotifications = jest.fn();

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotifications: () => mockUseNotifications(),
}));

jest.mock('./CommandPalette', () => () => null);
jest.mock('./PageWrapper', () => ({ children }) => <div>{children}</div>);

describe('Layout Navigation Redesign', () => {
  beforeEach(() => {
    mockUseTheme.mockReturnValue({
      theme: 'designcode-light',
      toggleTheme: jest.fn(),
    });
    mockUseNotifications.mockReturnValue({
      notifications: [],
      unreadCount: 2,
      markAsRead: jest.fn(),
      markAllAsRead: jest.fn(),
      formatNotificationTime: () => 'Just now',
    });
  });

  const renderLayout = (userOverrides = {}, isAdminUser = false, initialRoute = '/dashboard') => {
    mockUseAuth.mockReturnValue({
      user: {
        _id: 'u1',
        name: 'Aarav Patel',
        role: isAdminUser ? 'admin' : 'student',
        department: 'CSE',
        photo: 'https://example.com/avatar.jpg',
        ...userOverrides,
      },
      logout: jest.fn(),
      isAdmin: () => isAdminUser,
    });

    return render(
      <MemoryRouter initialEntries={[initialRoute]}>
        <Layout>
          <div>Page Body Content</div>
        </Layout>
      </MemoryRouter>
    );
  };

  test('replaces Support & Admin with Support and Settings and links Settings gear to /settings for non-admin users', () => {
    const { container } = renderLayout({}, false);

    expect(screen.getByText('Support and Settings')).toBeInTheDocument();
    expect(screen.queryByText('Support & Admin')).not.toBeInTheDocument();

    const settingsLink = screen.getByRole('link', { name: 'Settings' });
    expect(settingsLink).toHaveAttribute('href', '/settings');
    expect(settingsLink.querySelector('svg')).toBeInTheDocument();

    // Top navigation bar is removed
    expect(container.querySelector('.glass-nav')).toBeNull();
  });

  test('retains Support & Admin and includes Settings link for admin users', () => {
    renderLayout({}, true);

    expect(screen.getByText('Support & Admin')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.getByRole('link', { name: 'Admin Portal' })).toHaveAttribute('href', '/admin');
  });

  test('places user avatar and name at the bottom of the left navigation bar after Support and Settings', () => {
    const { container } = renderLayout({ name: 'Priya Sharma' }, false);

    const sidebar = container.querySelector('aside[aria-label="Primary Navigation"]');
    expect(sidebar).toBeInTheDocument();

    const navEl = sidebar.querySelector('nav');
    const footerEl = sidebar.querySelector('.alumnex-sidebar-footer');
    expect(navEl).toBeInTheDocument();
    expect(footerEl).toBeInTheDocument();

    // Footer comes after nav in DOM order
    expect(navEl.compareDocumentPosition(footerEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(footerEl).toHaveTextContent('Priya Sharma');
    const avatarImg = footerEl.querySelector('img[alt="Priya Sharma"]');
    expect(avatarImg).toBeInTheDocument();
  });

  test('renders mobile bottom navigation and opens mobile drawer containing Support and Settings and profile footer', () => {
    renderLayout({ name: 'Kiran Rao' }, false);

    const menuButton = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(menuButton).toBeInTheDocument();

    fireEvent.click(menuButton);

    expect(screen.getAllByText('Support and Settings').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Kiran Rao').length).toBeGreaterThanOrEqual(2);
  });

  test('opens desktop profile popup menu cleanly, toggles on re-click, and closes on outside click or Escape', () => {
    const { container } = renderLayout({ name: 'Riya Verma', email: 'riya@example.com' }, false);

    const desktopTrigger = container.querySelector('.alumnex-sidebar-footer button[aria-label="Account menu"]');
    expect(desktopTrigger).toBeInTheDocument();
    expect(desktopTrigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(desktopTrigger);
    expect(desktopTrigger).toHaveAttribute('aria-expanded', 'true');

    const menu = screen.getByRole('menu', { name: 'Account menu' });
    expect(menu).toBeInTheDocument();
    expect(menu).toHaveTextContent('View / Edit Profile');
    expect(menu).toHaveTextContent('Sign out');

    // Clicking outside closes the popup
    fireEvent.click(document.body);
    expect(desktopTrigger).toHaveAttribute('aria-expanded', 'false');

    // Re-open and close with Escape
    fireEvent.click(desktopTrigger);
    expect(desktopTrigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(desktopTrigger).toHaveAttribute('aria-expanded', 'false');
  });

  test('opens mobile drawer profile popup menu cleanly without unmounting navigation links', () => {
    renderLayout({ name: 'Arjun Mehta' }, false);

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));

    const triggers = screen.getAllByRole('button', { name: 'Account menu' });
    const mobileTrigger = triggers[0];
    fireEvent.click(mobileTrigger);

    const menus = screen.getAllByRole('menu', { name: 'Account menu' });
    expect(menus.length).toBeGreaterThanOrEqual(1);
    expect(menus[0]).toHaveTextContent('View / Edit Profile');
    expect(menus[0]).toHaveTextContent('Sign out');
  });

  test('renders top-right floating notification bell on /dashboard only', () => {
    const { unmount } = renderLayout({}, false, '/dashboard');

    const bellButton = screen.getByRole('button', { name: 'Notifications' });
    expect(bellButton).toBeInTheDocument();
    expect(bellButton).toHaveTextContent('2');

    fireEvent.click(bellButton);
    expect(screen.getByText('No new notifications')).toBeInTheDocument();
    unmount();

    // Not rendered on non-dashboard routes
    renderLayout({}, false, '/network');
    expect(screen.queryByRole('button', { name: 'Notifications' })).toBeNull();
  });

  test('lists Events only (no separate Calendar link) and keeps Events active on /calendar', () => {
    renderLayout({}, false, '/calendar');

    const eventsLink = screen.getByRole('link', { name: 'Events' });
    expect(eventsLink).toHaveAttribute('href', '/events');
    expect(screen.queryByRole('link', { name: 'Calendar' })).toBeNull();
    expect(eventsLink.className).toContain('bg-primary-100');
  });
});
