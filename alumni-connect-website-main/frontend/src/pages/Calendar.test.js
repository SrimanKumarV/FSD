import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import Calendar from './Calendar';
import { api } from '../utils/api';

jest.mock('../utils/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
  api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-alumni', name: 'Asha Menon', role: 'alumni' },
  }),
}));

jest.mock('../contexts/SocketContext', () => ({
  useSocket: () => ({ socket: null }),
}));

jest.mock('../hooks/useGoogleCalendar', () => ({
  useGoogleCalendarStatus: () => ({ data: { connected: true, status: 'connected' }, isLoading: false, refetch: jest.fn() }),
  useGoogleCalendars: () => ({ data: [], isLoading: false }),
  useGoogleCalendarEvents: () => ({ data: [], isLoading: false, refetch: jest.fn() }),
  useGoogleCalendarSync: () => ({ mutate: jest.fn(), isLoading: false }),
  useUpdateGoogleCalendarSettings: () => ({ mutateAsync: jest.fn(), isLoading: false }),
  useDisconnectGoogleCalendar: () => ({ mutateAsync: jest.fn(), isLoading: false }),
  useCreateGoogleCalendarEvent: () => ({ mutateAsync: jest.fn(), isLoading: false }),
  useDeleteGoogleCalendarEvent: () => ({ mutateAsync: jest.fn(), isLoading: false }),
  useExportAlumnexEvent: () => ({ mutate: jest.fn(), isLoading: false }),
}));

describe('Unified Events & Calendar Page', () => {
  test('includes coding contests in virtual calendar, toggles sections cleanly, and renders Upcoming Schedule section toggles + count UI', async () => {
    const now = Date.now();
    const futureStart = new Date(now + 24 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(now + 25 * 60 * 60 * 1000).toISOString();
    const contestStart = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    const contestEnd = new Date(now + 50 * 60 * 60 * 1000).toISOString();

    api.get.mockImplementation((url) => {
      if (url === '/events') {
        return Promise.resolve({
          data: {
            events: [
              {
                _id: 'evt-1',
                title: 'Alumni System Design Talk',
                description: 'Architecture walkthrough with staff engineers',
                location: 'Zoom',
                startDate: futureStart,
                endDate: futureEnd,
                eventType: 'webinar',
                isVirtual: true,
                isRegistrationRequired: true,
                organizer: { _id: 'u-alumni', name: 'Asha Menon' },
                registrations: [],
              },
            ],
          },
        });
      }
      if (url === '/contests') {
        return Promise.resolve({ data: { contests: [] } });
      }
      if (url === '/contests/external') {
        return Promise.resolve({
          contests: [
            {
              _id: 'lc-weekly-999',
              title: 'LeetCode Weekly Contest 999',
              platform: 'LeetCode',
              startDate: contestStart,
              endDate: contestEnd,
              externalLink: 'https://leetcode.com/contest/',
            },
          ],
        });
      }
      return Promise.resolve({ data: {} });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/events']}>
          <Calendar />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole('heading', { name: 'Events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Community Event' })).toBeInTheDocument();

    // Wait for both Alumnex Event and Coding Contest to appear inside virtual calendar & upcoming schedule
    await waitFor(() => {
      expect(screen.getAllByText('Alumni System Design Talk').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('LeetCode Weekly Contest 999').length).toBeGreaterThanOrEqual(1);
    });

    // Upcoming Schedule header must not have the removed Total badge, while showing section counts
    expect(screen.queryByLabelText(/Upcoming total count/i)).toBeNull();
    expect(screen.queryByText('Total')).toBeNull();

    // Switch main view using the Coding & Contests section tab near Agenda
    const headerTablist = screen.getByRole('tablist', { name: 'Events sections' });
    const contestsHeaderTab = Array.from(headerTablist.querySelectorAll('[role="tab"]')).find(
      (el) => el.textContent.includes('Coding & Contests')
    );
    expect(contestsHeaderTab).toBeTruthy();
    fireEvent.click(contestsHeaderTab);

    expect(screen.getByRole('heading', { name: 'Coding & Contests' })).toBeInTheDocument();
    expect(screen.getByText('Coding & Contests Hub')).toBeInTheDocument();

    // Toggle Upcoming Schedule section to Coding & Contests
    const upcomingTablist = screen.getByRole('tablist', { name: 'Upcoming schedule sections' });
    const upcomingContestsTab = Array.from(upcomingTablist.querySelectorAll('[role="tab"]')).find(
      (el) => el.textContent.includes('Coding & Contests')
    );
    fireEvent.click(upcomingContestsTab);
    expect(screen.getAllByText('LeetCode Weekly Contest 999').length).toBeGreaterThanOrEqual(1);
  });
});
