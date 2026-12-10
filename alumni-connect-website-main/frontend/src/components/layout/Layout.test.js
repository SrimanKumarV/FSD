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

  const renderLayout = (userOverrides = {}, isAdminUser = false) => {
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
      <MemoryRouter initialEntries={['/dashboard']}>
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
});
