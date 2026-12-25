import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import NotificationCard from './NotificationCard';

const renderCard = (notification, handlers = {}) =>
  render(
    <MemoryRouter>
      <NotificationCard
        notification={notification}
        formattedTime="2m ago"
        onClick={handlers.onClick || jest.fn()}
        onActionClick={handlers.onActionClick || jest.fn()}
      />
    </MemoryRouter>
  );

describe('NotificationCard type-specific rendering', () => {
  test('renders mentorship request with requester metadata, badge, and action button without double-firing onClick', () => {
    const onClick = jest.fn();
    const onActionClick = jest.fn();
    renderCard(
      {
        _id: 'm1',
        type: 'mentorship-request',
        title: 'New Mentorship Request',
        content: 'Hi!<br><br>Would love guidance on **backend interviews**.',
        sender: { name: 'Aarav Sharma' },
        isRead: false,
        actionUrl: '/mentorship'
      },
      { onClick, onActionClick }
    );

    expect(screen.getByText('Mentorship')).toBeInTheDocument();
    expect(screen.getByText('New Mentorship Request')).toBeInTheDocument();
    expect(screen.getByText('From Aarav Sharma')).toBeInTheDocument();
    expect(screen.getByText('backend interviews')).toBeInTheDocument();
    expect(screen.queryByText(/<br>/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Review Request/i }));
    expect(onActionClick).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  test('renders job referral notification with company metadata chip and View Referral action', () => {
    renderCard({
      _id: 'j1',
      type: 'job-referral',
      title: 'Referral Available',
      content: 'Senior SWE role open.<br/>Apply before Friday!',
      relatedData: { data: { jobTitle: 'Backend Engineer', company: 'Razorpay' } },
      isRead: true
    });

    expect(screen.getByText('Job Referral')).toBeInTheDocument();
    expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.getByText('Razorpay')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Referral/i })).toBeInTheDocument();
  });

  test('renders call notification, security alert, event reminder, and legacy message records distinctly', () => {
    const c1 = renderCard({
      _id: 'c1',
      type: 'system-announcement',
      title: '📞 Missed Voice Call',
      content: 'Priya tried to voice call you',
      relatedData: { callId: 'call-123' },
      isRead: false
    });
    expect(screen.getByText('Call')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Chat/i })).toBeInTheDocument();
    c1.unmount();

    const c2 = renderCard({
      _id: 's1',
      type: 'security-alert',
      title: 'New Sign-In Detected',
      content: 'Signed in from a new device.<script>alert(1)</script>',
      priority: 'high',
      isRead: false
    });
    expect(screen.getByText('Security')).toBeInTheDocument();
    expect(screen.getByText('High Priority')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review Security/i })).toBeInTheDocument();
    expect(c2.container.querySelector('script')).toBeNull();
    c2.unmount();

    const c3 = renderCard({
      _id: 'old1',
      type: 'event-reminder',
      title: 'Hackathon Kickoff',
      message: 'Starts soon! Bring your laptop.',
      relatedData: { data: { eventDate: '2026-12-26T10:00:00.000Z' } },
      isRead: true
    });
    expect(screen.getByText('Event')).toBeInTheDocument();
    expect(screen.getByText(/Starts soon!/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Event/i })).toBeInTheDocument();
    c3.unmount();
  });
});
