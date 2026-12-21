import React from 'react';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import { CallProvider, useCall } from './CallContext';
import api from '../utils/api';
import notify from '../utils/notify';

const mockSocketOnHandlers = {};
const mockSocket = {
  on: jest.fn((ev, cb) => {
    mockSocketOnHandlers[ev] = cb;
  }),
  off: jest.fn((ev) => {
    delete mockSocketOnHandlers[ev];
  }),
  emit: jest.fn()
};

jest.mock('./SocketContext', () => ({
  useSocket: () => ({ socket: mockSocket, isConnected: true })
}));

jest.mock('./AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', name: 'Alice Student' } })
}));

jest.mock('../utils/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(() => Promise.resolve({ data: { accepted: true } }))
  }
}));

jest.mock('../utils/notify', () => ({
  __esModule: true,
  default: {
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
    success: jest.fn()
  }
}));

function TestHarness({ onReady }) {
  const ctx = useCall();
  React.useEffect(() => {
    onReady(ctx);
  }, [ctx, onReady]);
  return <div data-testid="turn-status">{ctx.turnMeta?.turnStatus || 'none'}</div>;
}

describe('CallContext — Twilio TURN Relay-Only Enforcement & Fail-Closed Behavior', () => {
  let latestCtx;
  let capturedPeerConfigs;
  let originalRTCPeerConnection;
  let originalSessionDescription;
  let originalMediaStream;
  let originalMediaDevices;
  let originalPlay;
  let originalPause;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockSocketOnHandlers).forEach(k => delete mockSocketOnHandlers[k]);
    mockSocket.on.mockImplementation((ev, cb) => {
      mockSocketOnHandlers[ev] = cb;
    });
    mockSocket.off.mockImplementation((ev) => {
      delete mockSocketOnHandlers[ev];
    });
    api.post.mockResolvedValue({ data: { accepted: true } });
    capturedPeerConfigs = [];
    sessionStorage.clear();

    originalRTCPeerConnection = global.RTCPeerConnection;
    originalSessionDescription = global.RTCSessionDescription;
    originalMediaStream = global.MediaStream;
    originalMediaDevices = navigator.mediaDevices;
    originalPlay = HTMLMediaElement.prototype.play;
    originalPause = HTMLMediaElement.prototype.pause;

    HTMLMediaElement.prototype.play = jest.fn(() => Promise.resolve());
    HTMLMediaElement.prototype.pause = jest.fn();

    global.MediaStream = function () {
      return {
        getTracks: () => [],
        addTrack: jest.fn(),
        removeTrack: jest.fn()
      };
    };

    global.RTCSessionDescription = function (sdp) {
      return sdp;
    };

    global.RTCPeerConnection = jest.fn((cfg) => {
      capturedPeerConfigs.push(cfg);
      return {
        signalingState: 'stable',
        iceConnectionState: 'new',
        createOffer: jest.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0' }),
        createAnswer: jest.fn().mockResolvedValue({ type: 'answer', sdp: 'v=0' }),
        setLocalDescription: jest.fn().mockResolvedValue(undefined),
        setRemoteDescription: jest.fn().mockResolvedValue(undefined),
        addTrack: jest.fn(),
        addIceCandidate: jest.fn().mockResolvedValue(undefined),
        close: jest.fn()
      };
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn().mockResolvedValue({
          getTracks: () => [{ stop: jest.fn(), enabled: true }],
          getAudioTracks: () => [{ enabled: true, stop: jest.fn() }],
          getVideoTracks: () => []
        }),
        enumerateDevices: jest.fn().mockResolvedValue([])
      }
    });
  });

  afterEach(() => {
    cleanup();
    global.RTCPeerConnection = originalRTCPeerConnection;
    global.RTCSessionDescription = originalSessionDescription;
    global.MediaStream = originalMediaStream;
    HTMLMediaElement.prototype.play = originalPlay;
    HTMLMediaElement.prototype.pause = originalPause;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices
    });
    sessionStorage.clear();
  });

  test('uses Twilio TURN URLs strictly when forceRelay is enabled', async () => {
    sessionStorage.setItem('alumnex_force_turn_relay', '1');
    api.get.mockResolvedValueOnce({
      data: {
        turnConfigured: true,
        turnProvider: 'twilio',
        turnStatus: 'healthy',
        degraded: false,
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'turn:global.turn.twilio.com:3478?transport=udp', username: 'u1', credential: 'c1' },
          { urls: 'turns:global.turn.twilio.com:443?transport=tcp', username: 'u1', credential: 'c1' }
        ]
      }
    });

    render(
      <CallProvider>
        <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
      </CallProvider>
    );

    await act(async () => {
      await latestCtx.startCall('u2', false, 'Bob Alumni');
    });

    await act(async () => {
      await mockSocketOnHandlers['call:accepted']({ callId: latestCtx.callInfo?.callId || 'call-1' });
    });

    await waitFor(() => expect(capturedPeerConfigs.length).toBe(1));
    const pcCfg = capturedPeerConfigs[0];
    expect(pcCfg.iceTransportPolicy).toBe('relay');
    expect(pcCfg.iceServers.every(s => /^turns?:/i.test(s.urls))).toBe(true);
    expect(pcCfg.iceServers.some(s => s.urls.includes('global.turn.twilio.com'))).toBe(true);
  });

  test('aborts fail-closed without silent STUN fallback when forceRelay is enabled and Twilio TURN is degraded', async () => {
    sessionStorage.setItem('alumnex_force_turn_relay', '1');
    api.get.mockResolvedValueOnce({
      data: {
        turnConfigured: false,
        turnProvider: 'stun-only',
        configuredProvider: 'twilio',
        turnStatus: 'degraded',
        degraded: true,
        turnError: 'Twilio NTS API unreachable or transient failure',
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      }
    });

    render(
      <CallProvider>
        <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
      </CallProvider>
    );

    await act(async () => {
      await latestCtx.startCall('u2', false, 'Bob Alumni');
    });

    await act(async () => {
      await mockSocketOnHandlers['call:accepted']({ callId: latestCtx.callInfo?.callId || 'call-degraded' });
    });

    expect(capturedPeerConfigs.length).toBe(0);
    expect(notify.error).toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith('/calls/telemetry', { event: 'turn_allocation_failed' });
    expect(mockSocket.emit).toHaveBeenCalledWith(
      'call:end',
      expect.objectContaining({ reason: 'network_error' })
    );
  });
});
