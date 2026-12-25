import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import Notifications from './Notifications';

const mockUseNotifications = jest.fn();
const mockNavigate = jest.fn();

jest.mock('../contexts/NotificationContext', () => ({
  useNotifications: () => mockUseNotifications(),
}));

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

describe('Notifications Page Activity Intelligence Category', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockUseNotifications.mockReturnValue({
      notifications: [
        {
          _id: 'n1',
          type: 'activity-streak-warning',
          title: 'Streak at Risk',
          content: 'Finish one goal before midnight',
          isRead: false,
          createdAt: new Date().toISOString(),
          actionUrl: '/activity',
        },
        {
          _id: 'n2',
          type: 'activity-weekly-summary',
          title: 'Weekly Summary',
          content: '6/7 active days completed',
          isRead: true,
          createdAt: new Date().toISOString(),
          actionUrl: '/activity',
        },
        {
          _id: 'n3',
          type: 'message-received',
          title: 'Direct Message',
          content: 'Hey there',
          isRead: false,
          createdAt: new Date().toISOString(),
        },
      ],
      unreadCount: 2,
      markAsRead: jest.fn(),
      markAllAsRead: jest.fn(),
      formatNotificationTime: () => 'Just now',
    });
  });

  test('renders all category tabs inside a horizontally scrollable tablist, filters activity notifications, and navigates on click', () => {
    render(
      <MemoryRouter>
        <Notifications />
      </MemoryRouter>
    );

    const tablist = screen.getByRole('tablist', { name: /Notification categories/i });
    expect(tablist).toHaveClass('alumnex-horizontal-tabs');

    expect(screen.getByRole('tab', { name: /^All/i })).toBeInTheDocument();
    const activityTab = screen.getByRole('tab', { name: /Activity Intelligence/i });
    expect(activityTab).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Social/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Chat/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^System/i })).toBeInTheDocument();

    fireEvent.click(activityTab);

    expect(activityTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Streak at Risk')).toBeInTheDocument();
    expect(screen.getByText('Weekly Summary')).toBeInTheDocument();
    expect(screen.queryByText('Direct Message')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Streak at Risk'));
    expect(mockNavigate).toHaveBeenCalledWith('/activity');
  });
});
