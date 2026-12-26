import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { formatAuthErrorMessage, useAuthActions, AUTH_ACTIONS } from '../../hooks/useAuthActions';
import Login from './Login';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    remove: jest.fn()
  }
}));

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: null })
}));

let mockAuthValue = {};
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockAuthValue
}));

jest.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }) => <div>{children}</div>,
  GoogleLogin: () => <div data-testid="google-login-mock" />,
  useGoogleLogin: () => jest.fn()
}));

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false })
}));

describe('Critical Frontend Login, DB Unavailability & Retry Safeguards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthValue = {
      login: jest.fn(),
      loginWithGoogle: jest.fn(),
      loginWithGithub: jest.fn(),
      completeOAuthLogin: jest.fn(),
      isAuthenticated: false,
      isLoading: false
    };
  });

  test('formatAuthErrorMessage never leaks raw Mongoose buffering errors and reports calm unavailability copy', () => {
    const bufferingErr = {
      response: {
        status: 500,
        data: { message: "Operation 'users.findOne()' buffering timed out after 10000ms" }
      }
    };
    const formatted = formatAuthErrorMessage(bufferingErr);
    expect(formatted).not.toMatch(/users\.findOne|buffering timed out/i);
    expect(formatted).toMatch(/temporarily unavailable/i);

    const db503Err = {
      response: {
        status: 503,
        data: { code: 'DB_UNAVAILABLE', message: 'Service is temporarily unavailable while connecting to the database.' }
      }
    };
    expect(formatAuthErrorMessage(db503Err)).toMatch(/temporarily unavailable/i);
    expect(formatAuthErrorMessage(db503Err)).not.toMatch(/invalid credentials/i);
  });

  test('api.js does not failover-retry POST /auth/login requests on 503 DB_UNAVAILABLE', async () => {
    const originalAdapter = api.defaults.adapter;
    const calledRequests = [];
    api.defaults.adapter = jest.fn(async (config) => {
      calledRequests.push(config);
      const err = new Error('Request failed with status code 503');
      err.config = config;
      err.response = {
        status: 503,
        data: {
          code: 'DB_UNAVAILABLE',
          message: 'Service is temporarily unavailable while connecting to the database.'
        },
        headers: { 'retry-after': '5' }
      };
      throw err;
    });

    try {
      await expect(api.post('/auth/login', { email: 'user@example.com', password: 'secret' })).rejects.toBeDefined();
      expect(calledRequests.length).toBe(1);
    } finally {
      api.defaults.adapter = originalAdapter;
    }
  });

  test('useAuthActions.login clears loading via LOGIN_FAILURE and avoids duplicate toast when api.js already notified user', async () => {
    const postSpy = jest.spyOn(api, 'post').mockRejectedValue({
      _userNotified: true,
      response: {
        status: 503,
        data: { code: 'DB_UNAVAILABLE', message: 'Service temporarily unavailable' }
      }
    });

    const dispatch = jest.fn();
    function TestHarness({ onReady }) {
      const actions = useAuthActions(dispatch);
      React.useEffect(() => {
        onReady(actions);
      }, [actions, onReady]);
      return null;
    }

    let capturedActions;
    render(<TestHarness onReady={(a) => { capturedActions = a; }} />);
    const result = await capturedActions.login('user@example.com', 'Password123!');

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/temporarily unavailable/i);
    expect(dispatch).toHaveBeenCalledWith({ type: AUTH_ACTIONS.LOGIN_START });
    expect(dispatch).toHaveBeenCalledWith({
      type: AUTH_ACTIONS.LOGIN_FAILURE,
      payload: expect.stringMatching(/temporarily unavailable/i)
    });
    expect(toast.error).not.toHaveBeenCalled();

    postSpy.mockRestore();
  });

  test('Login UI resets loading state after 503 failure, shows safe error, navigates on MFA & valid login', async () => {
    mockAuthValue.login
      .mockResolvedValueOnce({
        success: false,
        error: 'Service is temporarily unavailable while connecting to the database. Your data is safe—please try again in a moment.'
      })
      .mockResolvedValueOnce({
        success: true,
        requires2FA: true,
        email: 'user@example.com',
        mfaChallengeToken: 'mfa-tok-1'
      })
      .mockResolvedValueOnce({ success: true });

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    const emailInput = screen.getByLabelText(/email/i);
    const passInput = screen.getByPlaceholderText(/enter your password/i);
    const submitBtn = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'user@example.com' } });
    fireEvent.change(passInput, { target: { value: 'Password123!' } });

    // 1. 503 / temporary DB failure -> error shown & button re-enabled
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(screen.getByText(/temporarily unavailable/i)).toBeInTheDocument();
    });
    expect(submitBtn).not.toBeDisabled();

    // 2. MFA challenge -> navigates to /verify-2fa
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/verify-2fa', expect.objectContaining({
        state: expect.objectContaining({ requires2FA: true, mfaChallengeToken: 'mfa-tok-1' })
      }));
    });

    // 3. Successful login -> navigates to /dashboard
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true });
    });
  });
});
