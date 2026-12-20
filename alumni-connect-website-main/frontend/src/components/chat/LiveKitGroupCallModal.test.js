import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Room, RoomEvent } from 'livekit-client';
import LiveKitGroupCallModal from './LiveKitGroupCallModal';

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

describe('LiveKitGroupCallModal Multi-Participant SFU UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
    mockSetMic.mockResolvedValue(undefined);
    mockSetCam.mockResolvedValue(undefined);
    mockSetScreen.mockResolvedValue(undefined);

    Room.mockImplementation(() => {
      const localParticipant = {
        identity: 'u1',
        name: 'Alice Host',
        metadata: JSON.stringify({ isGroupAdmin: true }),
        setMicrophoneEnabled: mockSetMic,
        setCameraEnabled: mockSetCam,
        setScreenShareEnabled: mockSetScreen,
        getTrackPublication: (source) => (source === 'microphone' ? { isMuted: false } : null)
      };

      const remoteParticipants = new Map([
        ['u2', {
          identity: 'u2',
          name: 'Bob Member',
          metadata: JSON.stringify({ isGroupAdmin: false }),
          getTrackPublication: (source) => (source === 'microphone' ? { isMuted: false } : null)
        }],
        ['u3', {
          identity: 'u3',
          name: 'Charlie Member',
          metadata: JSON.stringify({ isGroupAdmin: false }),
          getTrackPublication: (source) => (source === 'microphone' ? { isMuted: true } : null)
        }]
      ]);

      return {
        localParticipant,
        remoteParticipants,
        on: (ev, fn) => {
          eventHandlers[ev] = fn;
        },
        connect: async (url, token) => {
          await mockConnect(url, token);
          eventHandlers[RoomEvent.Connected]?.();
        },
        disconnect: mockDisconnect
      };
    });
  });

  test('connects using SFU token, renders 3 participant tiles, toggles mic/cam/participants drawer, and cleans up on leave', async () => {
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

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalledWith('wss://alumnex.livekit.cloud', 'ephemeral-room-token');
      expect(mockSetMic).toHaveBeenCalledWith(true);
      expect(mockSetCam).toHaveBeenCalledWith(true);
    });

    expect(await screen.findByText(/Alice Host/i)).toBeInTheDocument();
    expect(screen.getByText('Host')).toBeInTheDocument();
    expect(screen.getByText('Bob Member')).toBeInTheDocument();
    expect(screen.getByText('Charlie Member')).toBeInTheDocument();

    // Open participant drawer
    fireEvent.click(screen.getByText('3'));
    expect(screen.getByText('Participants (3)')).toBeInTheDocument();

    // Toggle mic off and cam off
    fireEvent.click(screen.getByTitle('Mute Microphone'));
    await waitFor(() => expect(mockSetMic).toHaveBeenCalledWith(false));

    fireEvent.click(screen.getByTitle('Turn Camera Off'));
    await waitFor(() => expect(mockSetCam).toHaveBeenCalledWith(false));

    // Leave cleanly
    fireEvent.click(screen.getByLabelText('Leave group call'));
    expect(mockDisconnect).toHaveBeenCalledWith(true);
    expect(onLeave).toHaveBeenCalled();
  });
});
