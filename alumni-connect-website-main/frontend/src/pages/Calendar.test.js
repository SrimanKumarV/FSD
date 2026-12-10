import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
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
  test('renders Calendar schedule together with integrated Events & Coding Contests section', async () => {
    const futureStart = new Date(Date.now() + 86400000).toISOString();
    const futureEnd = new Date(Date.now() + 90000000).toISOString();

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
        return Promise.resolve({ contests: [] });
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
    expect(screen.getByRole('heading', { name: 'Events & Coding Contests' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByText('Alumni System Design Talk').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByRole('button', { name: 'Create Community Event' })).toBeInTheDocument();
  });
});
