import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Room, RoomEvent } from 'livekit-client';
import LiveKitGroupCallModal from './LiveKitGroupCallModal';
import notify from '../../utils/notify';
import api from '../../utils/api';

const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockSetMic = jest.fn();
const mockSetCam = jest.fn();
const mockSetScreen = jest.fn();
const eventHandlers = {};

jest.mock('../../utils/api', () => ({
  __esModule: true,
  default: { post: jest.fn(() => Promise.resolve({})) }
}));

jest.mock('../../utils/notify', () => ({
  __esModule: true,
  default: {
    warning: jest.fn(),
    error: jest.fn(),
    info: jest.fn()
  }
}));

jest.mock('livekit-client', () => ({
  Track: {
    Source: {
      Camera: 'camera',
      Microphone: 'microphone',
      ScreenShare: 'screen_share'
    }
  },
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
  Room: jest.fn()
}));

const makeParticipant = (id, name, isAdmin = false, muted = false) => ({
  identity: id,
  name,
  metadata: JSON.stringify({ isGroupAdmin: isAdmin }),
  setMicrophoneEnabled: mockSetMic,
  setCameraEnabled: mockSetCam,
  setScreenShareEnabled: mockSetScreen,
  getTrackPublication: (source) => (source === 'microphone' ? { isMuted: muted } : null)
});

describe('LiveKitGroupCallModal Multi-Participant SFU UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(eventHandlers).forEach(k => delete eventHandlers[k]);
    api.post.mockResolvedValue({});
    mockConnect.mockResolvedValue(undefined);
    mockSetMic.mockResolvedValue(undefined);
    mockSetCam.mockResolvedValue(undefined);
    mockSetScreen.mockResolvedValue(undefined);
  });

  test('renders 2 -> 5 participants with late join, leave, reconnecting, fullscreen & cleanup', async () => {
    let remoteMap;
    Room.mockImplementation(() => {
      const localParticipant = makeParticipant('u1', 'Alice Host', true, false);
      remoteMap = new Map([['u2', makeParticipant('u2', 'Bob Member', false, false)]]);
      return {
        localParticipant,
        remoteParticipants: remoteMap,
        on: (ev, fn) => { eventHandlers[ev] = fn; },
        connect: async (url, token) => {
          await mockConnect(url, token);
          eventHandlers[RoomEvent.Connected]?.();
        },
        disconnect: mockDisconnect
      };
    });

    const onLeave = jest.fn();
    render(
      <LiveKitGroupCallModal
        session={{
          configured: true,
          url: 'wss://alumnex.livekit.cloud',
          token: 'ephemeral-room-token',
          roomName: 'alumnex-group-123',
          groupName: 'Placement Prep Cohort',
          callType: 'video'
        }}
        onLeave={onLeave}
      />
    );

    expect(await screen.findByText(/Alice Host/i)).toBeInTheDocument();
    expect(screen.getByText('Bob Member')).toBeInTheDocument();

    // Expand up to 5 simultaneous participants dynamically (late joins)
    act(() => {
      remoteMap.set('u3', makeParticipant('u3', 'Charlie Three'));
      remoteMap.set('u4', makeParticipant('u4', 'Diana Four'));
      remoteMap.set('u5', makeParticipant('u5', 'Evan Five', false, true));
      eventHandlers[RoomEvent.ParticipantConnected]?.();
    });
    expect(screen.getByText('Charlie Three')).toBeInTheDocument();
    expect(screen.getByText('Diana Four')).toBeInTheDocument();
    expect(screen.getByText('Evan Five')).toBeInTheDocument();

    // Open participant drawer and confirm count 5
    fireEvent.click(screen.getByText('5'));
    expect(screen.getByText('Participants (5)')).toBeInTheDocument();

    // Participant leaves -> count drops to 4
    act(() => {
      remoteMap.delete('u5');
      eventHandlers[RoomEvent.ParticipantDisconnected]?.();
    });
    expect(screen.queryByText('Evan Five')).not.toBeInTheDocument();

    // Reconnecting banner on transient drop
    act(() => { eventHandlers[RoomEvent.Reconnecting]?.(); });
    expect(screen.getByText(/reconnecting to LiveKit SFU room/i)).toBeInTheDocument();
    act(() => { eventHandlers[RoomEvent.Reconnected]?.(); });
    expect(screen.queryByText(/reconnecting to LiveKit SFU room/i)).not.toBeInTheDocument();

    // Fullscreen & screen share toggle
    fireEvent.click(screen.getByTitle('Fullscreen'));
    fireEvent.click(screen.getByTitle('Exit Fullscreen'));
    fireEvent.click(screen.getByTitle('Share Screen'));
    await waitFor(() => expect(mockSetScreen).toHaveBeenCalledWith(true));

    // Leave cleanly
    fireEvent.click(screen.getByLabelText('Leave group call'));
    expect(mockDisconnect).toHaveBeenCalledWith(true);
    expect(onLeave).toHaveBeenCalled();
  });

  test('supports audio-only group calls, camera permission fallback, and error recovery', async () => {
    Room.mockImplementation(() => ({
      localParticipant: makeParticipant('u1', 'Alice Host', true, false),
      remoteParticipants: new Map([
        ['u2', makeParticipant('u2', 'Bob Two')],
        ['u3', makeParticipant('u3', 'Charlie Three')]
      ]),
      on: (ev, fn) => { eventHandlers[ev] = fn; },
      connect: async () => { eventHandlers[RoomEvent.Connected]?.(); },
      disconnect: mockDisconnect
    }));

    const { rerender } = render(
      <LiveKitGroupCallModal
        session={{
          configured: true,
          url: 'wss://alumnex.livekit.cloud',
          token: 'audio-room-token',
          groupName: 'Audio Sync Room',
          callType: 'audio'
        }}
        onLeave={jest.fn()}
      />
    );

    expect(await screen.findByText(/Audio Sync Room — Voice Call/i)).toBeInTheDocument();
    expect(mockSetCam).not.toHaveBeenCalled();

    // Camera denied fallback in video mode
    mockSetCam.mockRejectedValueOnce(new Error('NotAllowedError'));
    rerender(
      <LiveKitGroupCallModal
        session={{
          configured: true,
          url: 'wss://alumnex.livekit.cloud',
          token: 'video-room-token-2',
          groupName: 'Video Denied Room',
          callType: 'video'
        }}
        onLeave={jest.fn()}
      />
    );
    await waitFor(() => expect(notify.warning).toHaveBeenCalledWith(expect.stringMatching(/Camera unavailable/i)));

    // Connection failure displays explicit error screen
    mockConnect.mockRejectedValueOnce(new Error('Expired room token'));
    Room.mockImplementationOnce(() => ({
      localParticipant: null,
      remoteParticipants: new Map(),
      on: (ev, fn) => { eventHandlers[ev] = fn; },
      connect: async () => { throw new Error('Expired room token'); },
      disconnect: mockDisconnect
    }));
    rerender(
      <LiveKitGroupCallModal
        session={{
          configured: true,
          url: 'wss://alumnex.livekit.cloud',
          token: 'expired-token',
          groupName: 'Failed Room',
          callType: 'video'
        }}
        onLeave={jest.fn()}
      />
    );
    expect(await screen.findByText('Group Call Connection Failed')).toBeInTheDocument();
    expect(screen.getByText('Expired room token')).toBeInTheDocument();
  });
});