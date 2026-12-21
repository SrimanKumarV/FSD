import React from 'react';
import { render, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import io from 'socket.io-client';
import { SocketProvider, useSocket } from './SocketContext';
import { mobileTokenStore } from '../utils/api';

const listeners = {};
const mockSocketInstance = {
  connected: true,
  auth: {},
  io: { uri: 'https://alumnex-backend-9y5t.onrender.com', engine: { transport: { name: 'websocket' } } },
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn(),
  connect: jest.fn(),
  disconnect: jest.fn(),
};

jest.mock('socket.io-client', () => jest.fn());

let mockAuthState = { user: { _id: 'u1', name: 'Alice' }, token: 'jwt-initial' };
jest.mock('./AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

const mockApiPost = jest.fn();
jest.mock('../utils/api', () => ({
  __esModule: true,
  default: {
    post: (...args) => mockApiPost(...args),
  },
  getActiveBackendUrl: () => 'https://alumnex-backend-9y5t.onrender.com/api',
  triggerFailover: jest.fn((url) => url),
  mobileTokenStore: {
    get: jest.fn(),
    set: jest.fn(),
  },
}));

function Harness({ onCtx }) {
  const ctx = useSocket();
  React.useEffect(() => {
    onCtx(ctx);
  }, [ctx, onCtx]);
  return null;
}

describe('SocketContext — Real-Time Multi-Status Presence & Auth Refresh', () => {
  let latestCtx;

  beforeEach(() => {
    Object.keys(listeners).forEach((k) => delete listeners[k]);
    jest.clearAllMocks();
    mockSocketInstance.connected = true;
    mockSocketInstance.on.mockImplementation((event, handler) => {
      listeners[event] = handler;
    });
    mockSocketInstance.off.mockImplementation((event) => {
      delete listeners[event];
    });
    io.mockReturnValue(mockSocketInstance);
    mobileTokenStore.get.mockImplementation(() => mockAuthState.token);
    mobileTokenStore.set.mockImplementation((t) => { mockAuthState.token = t; });
    mockAuthState = { user: { _id: 'u1', name: 'Alice' }, token: 'jwt-initial' };
  });

  test('tracks online, away, in_call, and offline with lastSeen across users:online and granular events', async () => {
    render(
      <SocketProvider>
        <Harness onCtx={(ctx) => { latestCtx = ctx; }} />
      </SocketProvider>
    );

    act(() => {
      listeners.connect();
    });
    expect(mockSocketInstance.emit).toHaveBeenCalledWith('get:users:online');
    expect(latestCtx.isConnected).toBe(true);
    expect(latestCtx.socketDiagnostics.status).toBe('connected');

    act(() => {
      listeners['users:online']([
        { userId: 'u2', userName: 'Bob', status: 'online', activeSessions: 1 },
        { userId: 'u3', userName: 'Carol', status: 'away', activeSessions: 1 },
      ]);
    });

    expect(latestCtx.onlineUsersMap.has('u2')).toBe(true);
    expect(latestCtx.getUserPresence('u2').status).toBe('online');
    expect(latestCtx.getUserPresence('u3').status).toBe('away');

    act(() => {
      listeners['user:presence']({ userId: 'u2', status: 'in_call', activeSessions: 2 });
    });
    expect(latestCtx.getUserPresence('u2').status).toBe('in_call');
    expect(latestCtx.onlineUsersMap.has('u2')).toBe(true);

    act(() => {
      listeners['user:offline']({ userId: 'u2', lastSeen: '2026-12-21T19:00:00.000Z' });
    });
    expect(latestCtx.getUserPresence('u2').status).toBe('offline');
    expect(latestCtx.getUserPresence('u2').lastSeen).toBe('2026-12-21T19:00:00.000Z');
    expect(latestCtx.onlineUsersMap.has('u2')).toBe(false);
  });

  test('refreshes JWT on expired-token connect_error and reconnects without dropping session', async () => {
    mockApiPost.mockResolvedValueOnce({ data: { token: 'jwt-refreshed-2', user: { _id: 'u1', name: 'Alice' } } });
    const refreshedListener = jest.fn();
    window.addEventListener('auth:token-refreshed', refreshedListener);

    render(
      <SocketProvider>
        <Harness onCtx={(ctx) => { latestCtx = ctx; }} />
      </SocketProvider>
    );

    await act(async () => {
      await listeners.connect_error(new Error('Authentication error: Token expired'));
    });

    await waitFor(() => expect(mockApiPost).toHaveBeenCalledWith('/auth/refresh', {}));
    expect(mockSocketInstance.auth.token).toBe('jwt-refreshed-2');
    expect(mockSocketInstance.connect).toHaveBeenCalled();
    expect(refreshedListener).toHaveBeenCalled();
    window.removeEventListener('auth:token-refreshed', refreshedListener);
  });
});
