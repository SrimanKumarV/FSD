import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import SystemHealthAdminTab from './SystemHealthAdminTab';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn()
  }
}));

jest.mock('react-hot-toast', () => {
  const fn = jest.fn();
  fn.success = jest.fn();
  fn.error = jest.fn();
  return fn;
});

function renderWithClient(ui) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('SystemHealthAdminTab observability dashboard', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.post.mockReset();
    api.patch.mockReset();
  });

  test('renders honest degraded, unconfigured, unknown states and expandable service details', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/fleet-health') {
        return Promise.resolve({
          data: {
            timestamp: new Date().toISOString(),
            lastSuccessfulCheck: new Date().toISOString(),
            stale: false,
            summary: { overallStatus: 'degraded', backendsHealthy: 2, backendsDegraded: 1, backendsDown: 0, backendsTotal: 3, fleetAvgLatencyMs: 140 },
            backends: [
              { id: 'b1', name: 'Primary Backend', url: 'https://b1.example.com', status: 'healthy', httpStatus: 200, latencyMs: 90, uptimeSeconds: 7200, memory: { rssMb: 180, heapUsedMb: 100 }, deploymentVersion: null, checkedAt: new Date().toISOString() },
              { id: 'b2', name: 'Replica 2', url: 'https://b2.example.com', status: 'down', httpStatus: null, latencyMs: null, checkedAt: new Date().toISOString(), error: 'Timeout' }
            ],
            redis: {
              localNode: { status: 'degraded', mode: 'memory-fallback', latencyMs: 1, hitRatePercent: 40 },
              coordinationNode: { status: 'healthy', crossInstanceCoordinated: true, errors: 0 }
            },
            externals: {
              mongodb: { status: 'healthy', latencyMs: 12, readyStateLabel: 'connected', collections: 20, objects: 500, dataSizeMb: 10.5, storageSizeMb: 16 },
              brevo: { status: 'unconfigured', configured: false },
              firebase: { status: 'healthy', configured: true, registeredAndroidDevices: 12 },
              cloudinary: { status: 'healthy', configured: true, latencyMs: 95 },
              aiProviders: { status: 'healthy', configuredCount: 1, providers: { groq: { configured: true, models: [{ model: 'openai/gpt-oss-120b', avgLatencyMs: 320, failures: 1, circuitOpen: true }] } } },
              webrtcTurn: { status: 'unconfigured', configured: false },
              livekitSfu: { status: 'unconfigured', configured: false }
            }
          }
        });
      }
      if (url === '/admin/communication-diagnostics') {
        return Promise.resolve({
          data: {
            timestamp: new Date().toISOString(),
            presence: { activeUsersCount: 5 },
            callFlowTelemetry: { timeWindow: 'Since process start', activeSockets: 8, callsInitiated: 10, callsConnected: 8, callsFailed: 1 }
          }
        });
      }
      if (url === '/admin/incidents') {
        return Promise.resolve({
          data: {
            incidents: [
              { _id: 'i1', title: 'Replica 2 unreachable', provider: 'redis', severity: 'critical', status: 'open', message: 'Timed out', troubleshooting: 'Check Render logs', createdAt: new Date().toISOString() }
            ]
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    renderWithClient(<SystemHealthAdminTab />);

    await waitFor(() => {
      expect(screen.getByText('System Health & Observability')).toBeInTheDocument();
    });

    expect(screen.getByText('Backend Fleet')).toBeInTheDocument();
    expect(screen.getAllByText('MongoDB Atlas').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('LiveKit SFU').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('TURN / STUN')).toBeInTheDocument();
    expect(screen.getByText('Circuit Open')).toBeInTheDocument();
    expect(screen.getByText(/80% \(8\/10\)/)).toBeInTheDocument();
    expect(screen.getByText(/Check Render logs/)).toBeInTheDocument();
    // Never fabricates CPU or missing version
    expect(screen.getAllByText('Not exposed').length).toBeGreaterThanOrEqual(2);

    // Expand MongoDB details card
    const detailsButtons = screen.getAllByRole('button', { name: /Details/i });
    fireEvent.click(detailsButtons[1]);
    expect(screen.getByRole('button', { name: /Run Test Check/i })).toBeInTheDocument();
  });

  test('handles monitoring API failure gracefully without crashing', async () => {
    api.get.mockRejectedValue(new Error('Network down'));

    renderWithClient(<SystemHealthAdminTab />);

    await waitFor(() => {
      expect(screen.getByText(/Could not reach the monitoring endpoint/i)).toBeInTheDocument();
    }, { timeout: 4000 });
    expect(screen.getAllByText('Unknown').length).toBeGreaterThanOrEqual(1);
  });
});
