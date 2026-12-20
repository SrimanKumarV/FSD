import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import Chat from './Chat';
import VideoCallOverlay from '../components/chat/VideoCallOverlay';
import { VoiceMessagePlayer } from '../components/chat/VoiceNoteRecorder';
import { GroupAdminDrawerModal, ForwardMessageModal, CallHistoryModal } from '../components/chat/ChatModals';
import { api } from '../utils/api';

const mockEmitWithAck = jest.fn();
const mockSocket = {
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn()
};
const mockStartCall = jest.fn();
const mockStartGroupCall = jest.fn();
const mockAcceptCall = jest.fn();
const mockRejectCall = jest.fn();
const mockEndCall = jest.fn();
const mockUseCall = jest.fn();

jest.mock('../utils/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn()
  },
  api: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn()
  }
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', id: 'u1', name: 'Alice Student', email: 'alice@alumnex.test', role: 'student' }
  })
}));

jest.mock('../contexts/SocketContext', () => ({
  useSocket: () => ({
    socket: mockSocket,
    isConnected: true,
    onlineUsersMap: new Map([['u2', true]]),
    isUserOnline: () => true,
    emitWithAck: mockEmitWithAck
  })
}));

jest.mock('../contexts/CallContext', () => ({
  useCall: () => mockUseCall()
}));

jest.mock('../components/BlockUserModal', () => () => null);

describe('Frontend Chat & WebRTC Calling Components', () => {
  beforeAll(() => {
    window.scrollTo = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
    global.MediaStream = global.MediaStream || class MockMediaStream {
      addTrack() {}
      getTracks() { return []; }
    };
  });

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });

    mockUseCall.mockReturnValue({
      callState: 'idle',
      callStatus: 'idle',
      iceState: 'new',
      networkQuality: 'good',
      turnMeta: { turnConfigured: false, turnProvider: 'stun-only' },
      isCalling: false,
      incomingCall: null,
      callInfo: null,
      localStream: null,
      remoteStream: null,
      isScreenSharing: false,
      audioOutputs: [],
      selectedAudioOutputId: 'default',
      setSelectedAudioOutputId: jest.fn(),
      startCall: mockStartCall,
      startGroupCall: mockStartGroupCall,
      acceptCall: mockAcceptCall,
      rejectCall: mockRejectCall,
      endCall: mockEndCall,
      toggleVideo: jest.fn(),
      toggleAudio: jest.fn(),
      switchCamera: jest.fn(),
      toggleScreenShare: jest.fn(),
      groupCallSession: null,
      leaveGroupCall: jest.fn()
    });
  });

  const makeWrapper = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return ({ children }) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };

  test('renders conversations, loads history, and dispatches message with Socket.IO ACK', async () => {
    const sampleChats = [
      {
        _id: 'u1_u2',
        isGroup: false,
        isPinned: true,
        unreadCount: 0,
        participants: [
          { _id: 'u1', name: 'Alice Student', email: 'alice@alumnex.test' },
          { _id: 'u2', name: 'Bob Alumni', email: 'bob@alumnex.test', role: 'alumni' }
        ],
        lastMessage: {
          _id: 'm0',
          content: 'Hello Alice!',
          sender: { _id: 'u2', name: 'Bob Alumni' },
          createdAt: new Date().toISOString()
        }
      }
    ];

    api.get.mockImplementation((url) => {
      if (url.includes('/messages/conversations')) {
        return Promise.resolve({ data: { chats: sampleChats } });
      }
      if (url.includes('/messages/conversation/u2')) {
        return Promise.resolve({
          data: {
            messages: [
              {
                _id: 'm0',
                sender: { _id: 'u2', name: 'Bob Alumni' },
                receiver: 'u1',
                content: 'Hello Alice!',
                messageType: 'text',
                status: 'read',
                readBy: [{ user: 'u1', readAt: new Date().toISOString() }],
                createdAt: new Date().toISOString()
              }
            ],
            hasMore: false
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    mockEmitWithAck.mockResolvedValueOnce({
      ok: true,
      message: {
        _id: 'm1',
        sender: { _id: 'u1', name: 'Alice Student' },
        receiver: 'u2',
        content: 'Hi Bob, ready for call!',
        messageType: 'text',
        status: 'sent',
        createdAt: new Date().toISOString()
      }
    });

    const Wrapper = makeWrapper();
    render(<Chat />, { wrapper: Wrapper });

    const bobChat = await screen.findByText('Bob Alumni');
    fireEvent.click(bobChat);

    expect(await screen.findByText('Hello Alice!')).toBeInTheDocument();

    const input = await screen.findByLabelText('Message input');
    fireEvent.change(input, { target: { value: 'Hi Bob, ready for call!' } });
    fireEvent.click(screen.getByLabelText('Send message'));

    await waitFor(() => {
      expect(mockEmitWithAck).toHaveBeenCalledWith(
        'message:send',
        expect.objectContaining({
          receiverId: 'u2',
          content: 'Hi Bob, ready for call!',
          messageType: 'text'
        }),
        8000
      );
    });
  });

  test('queues unsent message in localStorage when offline and ACK rejects', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    api.get.mockImplementation((url) => {
      if (url.includes('/messages/conversations')) {
        return Promise.resolve({
          data: {
            chats: [{
              _id: 'u1_u2',
              isGroup: false,
              participants: [{ _id: 'u1', name: 'Alice' }, { _id: 'u2', name: 'Offline Peer' }],
              lastMessage: null,
              unreadCount: 0
            }]
          }
        });
      }
      if (url.includes('/messages/conversation/u2')) {
        return Promise.resolve({ data: { messages: [], hasMore: false } });
      }
      return Promise.resolve({ data: {} });
    });
    mockEmitWithAck.mockRejectedValueOnce(new Error('Network offline'));

    const Wrapper = makeWrapper();
    render(<Chat />, { wrapper: Wrapper });

    fireEvent.click(await screen.findByText('Offline Peer'));
    const input = await screen.findByLabelText('Message input');
    fireEvent.change(input, { target: { value: 'Offline buffered note' } });
    fireEvent.click(screen.getByLabelText('Send message'));

    await waitFor(() => {
      const queued = JSON.parse(localStorage.getItem('alumnex_offline_msg_queue') || '[]');
      expect(queued.length).toBe(1);
      expect(queued[0].content).toBe('Offline buffered note');
    });
  });

  test('VoiceMessagePlayer cycles playback speed and exposes download link', () => {
    render(
      <VoiceMessagePlayer
        url="https://res.cloudinary.com/demo/video/upload/v1/note.webm"
        fileName="note.webm"
        durationSeconds={15}
        isOwn={false}
      />
    );

    expect(screen.getByText('0:15')).toBeInTheDocument();
    const speedBtn = screen.getByTitle('Playback speed');
    expect(speedBtn).toHaveTextContent('1x');
    fireEvent.click(speedBtn);
    expect(speedBtn).toHaveTextContent('1.5x');
    fireEvent.click(speedBtn);
    expect(speedBtn).toHaveTextContent('2x');
    expect(screen.getByTitle('Download voice note')).toHaveAttribute('download', 'note.webm');
  });

  test('GroupAdminDrawerModal renders admins/owner, toggles announcement mode & triggers SFU group call', async () => {
    const onGroupUpdated = jest.fn();
    const onStartGroupCall = jest.fn();
    const group = {
      _id: 'grp1',
      name: 'Placement Cell',
      description: 'Official announcements',
      admin: { _id: 'u1', name: 'Alice Student' },
      admins: [{ _id: 'u1', name: 'Alice Student' }],
      members: [
        { _id: 'u1', name: 'Alice Student', role: 'student' },
        { _id: 'u2', name: 'Bob Alumni', role: 'alumni' }
      ],
      inviteCode: 'abc12345',
      announcementMode: false
    };

    api.put.mockResolvedValueOnce({ data: { group: { ...group, announcementMode: true } } });

    const Wrapper = makeWrapper();
    render(
      <GroupAdminDrawerModal
        isOpen
        onClose={jest.fn()}
        group={group}
        currentUser={{ _id: 'u1', name: 'Alice Student' }}
        onGroupUpdated={onGroupUpdated}
        onStartGroupCall={onStartGroupCall}
      />,
      { wrapper: Wrapper }
    );

    expect(screen.getByText('Placement Cell')).toBeInTheDocument();
    expect(screen.getByText('Owner')).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Group Video Call \(SFU\)/i));
    expect(onStartGroupCall).toHaveBeenCalledWith('grp1', 'video', 'Placement Cell');

    fireEvent.click(screen.getByText('Settings & Invite'));
    const toggle = screen.getByRole('checkbox');
    fireEvent.click(toggle);
    fireEvent.click(screen.getByText('Save Group Settings'));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/messages/group/grp1', expect.objectContaining({
        announcementMode: true
      }));
      expect(onGroupUpdated).toHaveBeenCalled();
    });
  });

  test('ForwardMessageModal forwards selected message and CallHistoryModal dials back', async () => {
    api.post.mockResolvedValueOnce({ data: { forwardedMessages: 1 } });
    api.get.mockResolvedValueOnce({
      data: {
        calls: [{
          _id: 'calldoc1',
          caller: { _id: 'u2', name: 'Bob Alumni' },
          callee: { _id: 'u1', name: 'Alice Student' },
          status: 'missed',
          durationSeconds: 0
        }]
      }
    });

    const onForwarded = jest.fn();
    const Wrapper = makeWrapper();
    const { unmount } = render(
      <ForwardMessageModal
        isOpen
        onClose={jest.fn()}
        message={{ _id: 'msg9', content: 'Important notice' }}
        chats={[{
          _id: 'u1_u2',
          isGroup: false,
          participants: [{ _id: 'u1', name: 'Alice' }, { _id: 'u2', name: 'Bob Alumni' }]
        }]}
        currentUser={{ _id: 'u1' }}
        onForwarded={onForwarded}
      />,
      { wrapper: Wrapper }
    );

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByText(/Forward \(1\)/));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/messages/msg9/forward', { receivers: ['u2'] });
      expect(onForwarded).toHaveBeenCalled();
    });

    unmount();

    const onStartCall = jest.fn();
    render(
      <CallHistoryModal
        isOpen
        onClose={jest.fn()}
        currentUser={{ _id: 'u1' }}
        onStartCall={onStartCall}
      />,
      { wrapper: Wrapper }
    );

    expect(await screen.findByText('Bob Alumni')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Voice Call'));
    expect(onStartCall).toHaveBeenCalledWith('u2', false, 'Bob Alumni');
  });

  test('VideoCallOverlay handles incoming call actions and renders active DTLS-SRTP + TURN voice call controls', () => {
    mockUseCall.mockReturnValueOnce({
      callState: 'ringing',
      callStatus: 'ringing',
      iceState: 'new',
      networkQuality: 'good',
      turnMeta: { turnConfigured: false, turnProvider: 'stun-only' },
      incomingCall: { callerId: 'u2', callerName: 'Bob Alumni', isVideo: true, callId: 'c-inc-1' },
      callInfo: { targetName: 'Bob Alumni', isVideo: true },
      acceptCall: mockAcceptCall,
      rejectCall: mockRejectCall,
      endCall: mockEndCall,
      audioOutputs: []
    });

    const { rerender } = render(<VideoCallOverlay />);
    expect(screen.getByText('Bob Alumni')).toBeInTheDocument();
    expect(screen.getByText('Incoming Video Call...')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Accept call'));
    expect(mockAcceptCall).toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Decline call'));
    expect(mockRejectCall).toHaveBeenCalled();

    // Active connected voice call with TURN & DTLS-SRTP state
    mockUseCall.mockReturnValue({
      callState: 'connected',
      callStatus: 'connected',
      iceState: 'connected',
      networkQuality: 'excellent',
      turnMeta: { turnConfigured: true, turnProvider: 'coturn-hmac-ephemeral' },
      incomingCall: null,
      callInfo: { targetId: 'u2', targetName: 'Bob Alumni', isVideo: false, callId: 'c-inc-1' },
      localStream: null,
      remoteStream: null,
      audioOutputs: [{ deviceId: 'default', label: 'Speakerphone' }],
      selectedAudioOutputId: 'default',
      setSelectedAudioOutputId: jest.fn(),
      endCall: mockEndCall,
      toggleAudio: jest.fn(() => true),
      toggleVideo: jest.fn(),
      switchCamera: jest.fn(),
      toggleScreenShare: jest.fn()
    });

    rerender(<VideoCallOverlay />);
    expect(screen.getByText('Voice Call Connected (DTLS-SRTP)')).toBeInTheDocument();
    expect(screen.getByText('TURN')).toBeInTheDocument();
    expect(screen.getByText('excellent')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('End call'));
    expect(mockEndCall).toHaveBeenCalledWith('ended');
  });
});
