import React from 'react';
import { render, act, waitFor, cleanup, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Room } from 'livekit-client';
import { CallProvider, useCall } from './CallContext';
import VideoCallOverlay from '../components/chat/VideoCallOverlay';
import api from '../utils/api';
import notify from '../utils/notify';

jest.mock('livekit-client', () => ({
  Track: { Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share' } },
  RoomEvent: {
    Connected: 'connected',
    Reconnecting: 'reconnecting',
    Reconnected: 'reconnected',
    Disconnected: 'disconnected',
    ParticipantConnected: 'participantConnected',
    ParticipantDisconnected: 'participantDisconnected',
    TrackSubscribed: 'trackSubscribed',
    TrackUnsubscribed: 'trackUnsubscribed',
    LocalTrackPublished: 'localTrackPublished',
    LocalTrackUnpublished: 'localTrackUnpublished',
    TrackMuted: 'trackMuted',
    TrackUnmuted: 'trackUnmuted',
    ActiveSpeakersChanged: 'activeSpeakersChanged'
  },
  Room: jest.fn(() => ({
    localParticipant: { setMicrophoneEnabled: jest.fn(), setCameraEnabled: jest.fn(), getTrackPublication: () => null },
    remoteParticipants: new Map(),
    on: jest.fn(),
    connect: jest.fn(() => Promise.resolve()),
    disconnect: jest.fn()
  }))
}));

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
    Room.mockImplementation(() => ({
      localParticipant: { setMicrophoneEnabled: jest.fn(), setCameraEnabled: jest.fn(), getTrackPublication: () => null },
      remoteParticipants: new Map(),
      on: jest.fn(),
      connect: jest.fn(() => Promise.resolve()),
      disconnect: jest.fn()
    }));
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

  test('renders incoming group call UI with Join/Decline actions, updates live count, and closes when removed', async () => {
    api.post.mockResolvedValue({
      data: {
        configured: true,
        url: 'wss://alumnex.livekit.cloud',
        token: 'group-tok-1',
        callId: 'grp-call-1',
        groupId: 'g1',
        callType: 'video',
        participantCount: 2
      }
    });

    render(
      <CallProvider>
        <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
        <VideoCallOverlay />
      </CallProvider>
    );

    act(() => {
      mockSocketOnHandlers['group:call:started']({
        groupId: 'g1',
        groupName: 'Design Architecture Team',
        callId: 'grp-call-1',
        callType: 'video',
        participantCount: 2,
        startedBy: { _id: 'u2', name: 'Bob Lead' }
      });
    });

    expect(await screen.findByText('Design Architecture Team')).toBeInTheDocument();
    expect(screen.getByText(/Bob Lead/i)).toBeInTheDocument();
    expect(screen.getByText(/2 active participants/i)).toBeInTheDocument();

    // Real-time participant count increment
    act(() => {
      mockSocketOnHandlers['group:call:participants']({ groupId: 'g1', callId: 'grp-call-1', participantCount: 3 });
    });
    expect(screen.getByText(/3 active participants/i)).toBeInTheDocument();

    // Decline emits socket decline event and closes prompt
    fireEvent.click(screen.getByLabelText('Decline group call'));
    expect(mockSocket.emit).toHaveBeenCalledWith('group:call:decline', { groupId: 'g1', callId: 'grp-call-1' });
    expect(screen.queryByText('Design Architecture Team')).not.toBeInTheDocument();

    // Re-trigger ring and click Join -> opens LiveKit modal & ends cleanly on group:removed
    act(() => {
      mockSocketOnHandlers['group:call:started']({
        groupId: 'g1',
        groupName: 'Design Architecture Team',
        callId: 'grp-call-1',
        callType: 'video',
        participantCount: 3,
        startedBy: { _id: 'u2', name: 'Bob Lead' }
      });
    });
    fireEvent.click(await screen.findByLabelText('Join group call'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/calls/sfu-token', { groupId: 'g1', callType: 'video' }));
    await waitFor(() => expect(latestCtx.groupCallSession?.callId).toBe('grp-call-1'));

    // Removed from group forces active SFU modal closed immediately
    act(() => {
      mockSocketOnHandlers['group:removed']({ groupId: 'g1' });
    });
    expect(latestCtx.groupCallSession).toBeNull();
    expect(notify.error).toHaveBeenCalledWith(expect.stringMatching(/removed from the group call/i));
  });

  test('deduplicates same callId incoming rings and accepts/ends 1:1 call cleanly', async () => {
    render(
      <CallProvider>
        <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
      </CallProvider>
    );

    act(() => {
      mockSocketOnHandlers['call:incoming']({ callId: 'c-dup-1', callerId: 'u2', callerName: 'Bob', isVideo: false });
      mockSocketOnHandlers['call:incoming']({ callId: 'c-dup-1', callerId: 'u2', callerName: 'Bob', isVideo: false });
    });

    // Should remain ringing without wrongly sending busy for identical callId
    expect(latestCtx.callState).toBe('ringing');
    expect(mockSocket.emit).not.toHaveBeenCalledWith('call:end', expect.objectContaining({ reason: 'busy' }));

    await act(async () => {
      await latestCtx.acceptCall();
    });
    expect(latestCtx.callState).toBe('connecting');
    expect(mockSocket.emit).toHaveBeenCalledWith('call:answer', { callId: 'c-dup-1', callerId: 'u2' });

    act(() => {
      latestCtx.endCall('ended');
    });
    expect(mockSocket.emit).toHaveBeenCalledWith('call:end', { callId: 'c-dup-1', targetId: 'u2', reason: 'ended' });
  });

  test('cleans up media/ringtone and resets callState immediately when call:request ACK returns structured error', async () => {
    mockSocket.emit.mockImplementation((event, payload, ack) => {
      if (event === 'call:request' && typeof ack === 'function') {
        ack({
          ok: false,
          code: 'CALL_RECIPIENT_OFFLINE',
          reason: 'offline',
          message: 'Recipient is currently offline.',
        });
      }
    });

    render(
      <CallProvider>
        <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
      </CallProvider>
    );

    await act(async () => {
      await latestCtx.startCall('u2', false, 'Bob');
    });

    expect(notify.error).toHaveBeenCalledWith('Recipient is currently offline.');
    expect(latestCtx.callDiagnostics?.lastErrorCode).toBe('CALL_RECIPIENT_OFFLINE');
    expect(latestCtx.localStream).toBeNull();
    expect(latestCtx.callState).toBe('failed');
  });

  test('triggers 10s ACK timeout on stalled call:request, emits call:end, and resets call cleanly', async () => {
    jest.useFakeTimers();
    try {
      mockSocket.emit.mockImplementation(() => {});

      render(
        <CallProvider>
          <TestHarness onReady={(ctx) => { latestCtx = ctx; }} />
        </CallProvider>
      );

      await act(async () => {
        await latestCtx.startCall('u2', false, 'Bob');
      });
      expect(latestCtx.callState).toBe('initiating');

      act(() => {
        jest.advanceTimersByTime(10050);
      });

      expect(notify.error).toHaveBeenCalledWith(expect.stringMatching(/did not respond in time/i));
      expect(latestCtx.callDiagnostics?.lastErrorCode).toBe('CALL_ACK_TIMEOUT');
      expect(latestCtx.callDiagnostics?.ackTimeoutCount).toBe(1);
      expect(mockSocket.emit).toHaveBeenCalledWith(
        'call:end',
        expect.objectContaining({ targetId: 'u2', reason: 'network_error' })
      );
      expect(latestCtx.localStream).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
