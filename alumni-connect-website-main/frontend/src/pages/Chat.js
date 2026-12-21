import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send,
  Search,
  MoreVertical,
  Phone,
  Video,
  Image,
  Paperclip,
  Smile,
  Mic,
  User,
  Check,
  CheckCheck,
  Clock,
  Edit,
  Trash2,
  X,
  MessageSquare,
  ArrowLeft,
  Ban,
  ShieldOff,
  UserMinus,
  Users,
  Pencil,
  CornerUpLeft,
  Star,
  Pin,
  Forward,
  Info,
  Copy,
  BellOff,
  Bell,
  Archive,
  MapPin,
  Timer,
  AlertCircle,
  RotateCcw,
  Link2,
  CheckSquare
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { getSafeExternalUrl } from '../utils/safeUrl';
import { useSocket } from '../contexts/SocketContext';
import { api } from '../utils/api';
import { resolvePresenceInfo, getPresenceMeta } from '../utils/presence';
import { useCall } from '../contexts/CallContext';
import UserAvatar from '../components/UserAvatar';
import BlockUserModal from '../components/BlockUserModal';
import { VoiceNoteRecorder, VoiceMessagePlayer } from '../components/chat/VoiceNoteRecorder';
import {
  GroupAdminDrawerModal,
  ForwardMessageModal,
  MessageInfoModal,
  CallHistoryModal,
  StarredMessagesModal
} from '../components/chat/ChatModals';

const OFFLINE_QUEUE_KEY = 'alumnex_offline_msg_queue';
const DRAFT_STORAGE_KEY = 'alumnex_chat_drafts';

function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch { /* ignore storage quota errors */ }
}

function safeParseCallLog(content) {
  try {
    const parsed = JSON.parse(content);
    return {
      type: parsed?.type || 'audio',
      status: parsed?.status || 'ended',
      duration: parsed?.duration || '0:00'
    };
  } catch {
    return { type: 'audio', status: 'ended', duration: '0:00' };
  }
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EMOJI_GRID = ['😀', '😂', '🥰', '😎', '😭', '🥺', '😡', '👍', '❤️', '🔥', '✨', '🎉', '💡', '🚀', '👀', '💯'];

const Chat = () => {
  const { user } = useAuth();
  const { socket, isConnected, onlineUsersMap = new Map(), getUserPresence, emitWithAck } = useSocket();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const [selectedChat, setSelectedChat] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [inChatSearch, setInChatSearch] = useState('');
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [message, setMessage] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [remoteActivity, setRemoteActivity] = useState(null); // null | 'typing' | 'recording'
  const [showChatList, setShowChatList] = useState(true);
  const [activeListTab, setActiveListTab] = useState('direct'); // 'direct' | 'group' | 'unread' | 'archived'
  const [newChatMode, setNewChatMode] = useState('dm'); // 'dm' | 'group' | 'join'
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupEmails, setNewGroupEmails] = useState('');
  const [joinInviteCode, setJoinInviteCode] = useState('');
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatEmail, setNewChatEmail] = useState('');

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const [attachment, setAttachment] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);
  const [isMultiSelect, setIsMultiSelect] = useState(false);

  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showCallHistory, setShowCallHistory] = useState(false);
  const [showStarredModal, setShowStarredModal] = useState(false);
  const [forwardTargetMsg, setForwardTargetMsg] = useState(null);
  const [infoTargetMsgId, setInfoTargetMsgId] = useState(null);

  const [historyPage, setHistoryPage] = useState(1);
  const [olderMessages, setOlderMessages] = useState([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);

  const typingTimeoutRef = useRef(null);
  const myId = String(user?._id || user?.id || '');

  useEffect(() => {
    window.scrollTo(0, 0);
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'auto';
      document.documentElement.style.overflow = 'auto';
    };
  }, []);

  const { data: chatsData, isLoading: chatsLoading } = useQuery(
    ['user-chats'],
    () => api.get('/messages/conversations'),
    { enabled: !!user }
  );

  const otherParticipant = selectedChat && !selectedChat.isGroup && !selectedChat.isGlobal
    ? selectedChat.participants?.find(p => String(p._id || p.id) !== myId)
    : null;
  const rawOtherParticipantId = selectedChat?.isGroup ? selectedChat._id : (otherParticipant?._id || otherParticipant?.id);
  const otherParticipantId = rawOtherParticipantId ? String(rawOtherParticipantId) : null;
  const activeConversationId = selectedChat?.isGroup
    ? selectedChat._id
    : (otherParticipantId ? [myId, otherParticipantId].sort().join('_') : null);

  const {
    isCalling,
    callStatus,
    startCall,
    startGroupCall,
    activeGroupCallsById = {},
    refreshGroupCallStatus
  } = useCall();

  useEffect(() => {
    if (selectedChat?.isGroup && otherParticipantId && typeof refreshGroupCallStatus === 'function') {
      refreshGroupCallStatus(otherParticipantId);
    }
  }, [selectedChat?.isGroup, otherParticipantId, refreshGroupCallStatus]);

  // Reset pagination when changing conversations and restore saved draft
  useEffect(() => {
    setHistoryPage(1);
    setOlderMessages([]);
    setSelectedMessageIds([]);
    setIsMultiSelect(false);
    setShowInChatSearch(false);
    setInChatSearch('');
    setRemoteActivity(null);
    if (activeConversationId) {
      const drafts = loadJsonStorage(DRAFT_STORAGE_KEY, {});
      setMessage(drafts[activeConversationId] || '');
    } else {
      setMessage('');
    }
  }, [activeConversationId]);

  const { data: messagesData, isLoading: messagesLoading } = useQuery(
    ['chat-messages', otherParticipantId],
    () => api.get(
      otherParticipantId === 'global'
        ? '/messages/global?page=1&limit=50'
        : `/messages/conversation/${otherParticipantId}?page=1&limit=50`
    ),
    {
      enabled: !!otherParticipantId,
      onSuccess: (res) => {
        setHasMoreHistory(Boolean(res?.data?.hasMore));
      }
    }
  );

  // Mark conversation as read when opened & new messages arrive
  useEffect(() => {
    if (!otherParticipantId || otherParticipantId === 'global') return;
    const msgs = messagesData?.data?.messages || [];
    const hasUnreadFromPeer = msgs.some(m =>
      String(m.sender?._id || m.sender) !== myId &&
      !m.readBy?.some(r => String(r?.user?._id || r?.user) === myId)
    );
    if (hasUnreadFromPeer) {
      api.put(`/messages/conversation/${otherParticipantId}/read`)
        .then(() => queryClient.invalidateQueries(['user-chats']))
        .catch(() => {});
    }
  }, [otherParticipantId, messagesData?.data?.messages?.length, myId, queryClient]);

  // Flush offline queued messages upon Socket.IO reconnect
  useEffect(() => {
    if (!socket || !isConnected || !user) return;
    const queue = loadJsonStorage(OFFLINE_QUEUE_KEY, []);
    if (!Array.isArray(queue) || queue.length === 0) return;

    const flush = async () => {
      const remaining = [];
      for (const item of queue) {
        try {
          await emitWithAck('message:send', item);
        } catch {
          remaining.push(item);
        }
      }
      saveJsonStorage(OFFLINE_QUEUE_KEY, remaining);
      if (remaining.length < queue.length) {
        toast.success('Offline queued messages delivered');
        queryClient.invalidateQueries(['chat-messages']);
        queryClient.invalidateQueries(['user-chats']);
      }
    };
    flush();
  }, [socket, isConnected, user, emitWithAck, queryClient]);

  const { data: searchResultsData } = useQuery(
    ['chat-search', otherParticipantId, inChatSearch],
    () => api.get('/messages/search', {
      params: { q: inChatSearch.trim(), conversationId: activeConversationId }
    }).then(r => r.data),
    { enabled: showInChatSearch && Boolean(inChatSearch.trim()) && Boolean(activeConversationId) }
  );

  const isBlockedByMe = Boolean(messagesData?.data?.blockedByMe ?? selectedChat?.blockedByMe);
  const isBlockedByOther = Boolean(messagesData?.data?.blockedByOther ?? selectedChat?.blockedByOther);
  const isChatBlocked = !selectedChat?.isGroup && !selectedChat?.isGlobal && (isBlockedByMe || isBlockedByOther);

  const activeGroupObj = messagesData?.data?.group || selectedChat?.group;
  const amIGroupAdmin = useMemo(() => {
    if (!selectedChat?.isGroup || !activeGroupObj) return false;
    const primaryAdmin = String(activeGroupObj.admin?._id || activeGroupObj.admin || '');
    const coAdmins = (activeGroupObj.admins || []).map(a => String(a._id || a));
    return primaryAdmin === myId || coAdmins.includes(myId);
  }, [selectedChat?.isGroup, activeGroupObj, myId]);

  const isAnnouncementRestricted = Boolean(selectedChat?.isGroup && activeGroupObj?.announcementMode && !amIGroupAdmin);
  const currentPrefs = messagesData?.data?.preferences || selectedChat || {};

  const blockUserMutation = useMutation(
    (targetId) => api.post(`/users/${targetId}/block`),
    {
      onSuccess: () => {
        toast.success(`Blocked ${otherParticipant?.name || 'user'}`);
        setShowBlockModal(false);
        setShowChatMenu(false);
        queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
        queryClient.invalidateQueries(['user-chats']);
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to block user')
    }
  );

  const unblockUserMutation = useMutation(
    (targetId) => api.post(`/users/${targetId}/unblock`),
    {
      onSuccess: () => {
        toast.success(`Unblocked ${otherParticipant?.name || 'user'}`);
        setShowChatMenu(false);
        queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
        queryClient.invalidateQueries(['user-chats']);
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to unblock user')
    }
  );

  const unfollowUserMutation = useMutation(
    (targetId) => api.post(`/users/${targetId}/unfollow`),
    {
      onSuccess: () => {
        toast.success(`Unfollowed ${otherParticipant?.name || 'user'}`);
        setShowChatMenu(false);
        queryClient.invalidateQueries(['user-connections']);
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to unfollow user')
    }
  );

  const startChatMutation = useMutation(
    (email) => api.post('/messages/start-chat', { email }),
    {
      onSuccess: (res) => {
        const { targetUser } = res.data;
        setSelectedChat({
          _id: `temp_${targetUser._id}`,
          participants: [user, targetUser],
          lastMessage: null,
          unreadCount: 0
        });
        setShowNewChat(false);
        setNewChatEmail('');
        setShowChatList(false);
      },
      onError: (error) => toast.error(error.response?.data?.message || 'Failed to start chat')
    }
  );

  const createGroupMutation = useMutation(
    async (groupData) => {
      const emails = groupData.emails.split(',').map(e => e.trim()).filter(Boolean);
      return api.post('/messages/group', { name: groupData.name, emails });
    },
    {
      onSuccess: () => {
        toast.success('Group created!');
        queryClient.invalidateQueries(['user-chats']);
        setShowNewChat(false);
        setNewGroupName('');
        setNewGroupEmails('');
      },
      onError: (error) => toast.error(error.response?.data?.message || 'Failed to create group')
    }
  );

  const handleJoinByInvite = async (e) => {
    e.preventDefault();
    if (!joinInviteCode.trim()) return;
    try {
      const res = await api.post(`/messages/group/join/${encodeURIComponent(joinInviteCode.trim())}`);
      toast.success(`Joined ${res.data?.group?.name || 'group'}`);
      setJoinInviteCode('');
      setShowNewChat(false);
      queryClient.invalidateQueries(['user-chats']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid or expired invite code');
    }
  };

  const startedChatRef = useRef('');
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const startChatEmail = searchParams.get('startChat');
    if (startChatEmail && startedChatRef.current !== startChatEmail) {
      startedChatRef.current = startChatEmail;
      startChatMutation.mutate(startChatEmail);
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (location.state?.startChatWith && startedChatRef.current !== location.state.startChatWith) {
      startedChatRef.current = location.state.startChatWith;
      startChatMutation.mutate(location.state.startChatWith);
      window.history.replaceState({}, document.title);
    }
  }, [location.state?.startChatWith, location.search]);

  // Real-time Socket listeners (messages, receipts, edits, deletes, reactions, pins, typing/recording, groups)
  useEffect(() => {
    if (!socket || !isConnected) return;

    const patchActiveMessages = (updater) => {
      queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
        if (!oldData || !oldData.data) return oldData;
        return {
          ...oldData,
          data: { ...oldData.data, messages: updater(oldData.data.messages || []) }
        };
      });
    };

    const handleMessageReceived = (data) => {
      const msg = data?.message;
      if (!msg) return;
      const targetKey = msg.isGlobal
        ? 'global'
        : msg.groupId
          ? `group_${msg.groupId}`
          : String(msg.sender?._id || msg.sender);

      if (targetKey === otherParticipantId) {
        patchActiveMessages((messages) => {
          if (messages.some(m => m._id === msg._id)) return messages;
          return [msg, ...messages];
        });
        if (String(msg.sender?._id || msg.sender) !== myId && otherParticipantId !== 'global') {
          socket.emit('message:read', { messageId: msg._id });
        }
      } else if (msg._id) {
        socket.emit('message:delivered', { messageId: msg._id });
      }
      queryClient.invalidateQueries(['user-chats']);
    };

    const handleMessageSent = (data) => {
      const msg = data?.message;
      if (!msg) return;
      const targetKey = msg.isGlobal
        ? 'global'
        : msg.groupId
          ? `group_${msg.groupId}`
          : String(msg.receiver?._id || msg.receiver);

      if (targetKey !== otherParticipantId) return;
      patchActiveMessages((messages) => {
        const clean = messages.filter(m =>
          !(data.clientTempId && m.clientTempId === data.clientTempId) &&
          !String(m._id).startsWith('temp_')
        );
        if (!clean.some(m => m._id === msg._id)) clean.unshift(msg);
        return clean;
      });
      queryClient.invalidateQueries(['user-chats']);
    };

    const handleDelivered = (data) => {
      if (!data?.messageId) return;
      patchActiveMessages((msgs) => msgs.map(m =>
        m._id === data.messageId && m.status === 'sent' ? { ...m, status: 'delivered' } : m
      ));
    };

    const handleBulkDelivered = (data) => {
      const idSet = new Set((data?.items || []).map(i => String(i.messageId)));
      patchActiveMessages((msgs) => msgs.map(m =>
        idSet.has(String(m._id)) && m.status === 'sent' ? { ...m, status: 'delivered' } : m
      ));
    };

    const handleRead = (data) => {
      if (!data?.messageId) return;
      patchActiveMessages((msgs) => msgs.map(m =>
        m._id === data.messageId ? { ...m, status: 'read' } : m
      ));
    };

    const handleBulkRead = (data) => {
      if (data?.conversationId !== activeConversationId) return;
      const idSet = new Set((data?.messageIds || []).map(String));
      patchActiveMessages((msgs) => msgs.map(m =>
        idSet.has(String(m._id)) ? { ...m, status: 'read' } : m
      ));
    };

    const handleReacted = (data) => {
      patchActiveMessages((msgs) => msgs.map(m =>
        m._id === data.messageId ? { ...m, reactions: data.reactions } : m
      ));
    };

    const handleUnsent = (data) => {
      if (data.deletedBy && String(data.deletedBy) !== myId) {
        toast('A message was deleted', { icon: '🗑️' });
      }
      patchActiveMessages((msgs) => msgs.map(m =>
        m._id === data.messageId ? { ...m, metadata: { ...m.metadata, isDeleted: true } } : m
      ));
      queryClient.invalidateQueries(['user-chats']);
    };

    const handleEdited = (data) => {
      if (data.senderId && String(data.senderId) !== myId) {
        toast('A message was edited', { icon: '✏️' });
      }
      patchActiveMessages((msgs) => msgs.map(m =>
        m._id === data.messageId
          ? { ...m, content: data.content, metadata: { ...m.metadata, ...data.metadata, isEdited: true } }
          : m
      ));
      queryClient.invalidateQueries(['user-chats']);
    };

    const handlePinned = () => {
      queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
    };

    const isMatchingPeerOrGroup = (data) => {
      if (!data) return false;
      if (selectedChat?.isGroup) return data.conversationId === otherParticipantId;
      return String(data.userId) === otherParticipantId;
    };

    const handleTypingStart = (data) => { if (isMatchingPeerOrGroup(data)) setRemoteActivity('typing'); };
    const handleTypingStop = (data) => { if (isMatchingPeerOrGroup(data)) setRemoteActivity(prev => (prev === 'typing' ? null : prev)); };
    const handleRecStart = (data) => { if (isMatchingPeerOrGroup(data)) setRemoteActivity('recording'); };
    const handleRecStop = (data) => { if (isMatchingPeerOrGroup(data)) setRemoteActivity(prev => (prev === 'recording' ? null : prev)); };

    const handleGroupUpdated = (data) => {
      if (data?.group && selectedChat?.isGroup && String(selectedChat.group?._id) === String(data.group._id)) {
        setSelectedChat(prev => prev ? { ...prev, group: data.group } : prev);
      }
      queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
      queryClient.invalidateQueries(['user-chats']);
    };

    const handleGroupRemoved = (data) => {
      if (selectedChat?.isGroup && String(selectedChat.group?._id) === String(data?.groupId)) {
        setSelectedChat(null);
        setShowGroupModal(false);
        toast('You were removed from the group');
      }
      queryClient.invalidateQueries(['user-chats']);
    };

    socket.on('message:received', handleMessageReceived);
    socket.on('message:sent', handleMessageSent);
    socket.on('message:delivered', handleDelivered);
    socket.on('messages:delivered:bulk', handleBulkDelivered);
    socket.on('message:read', handleRead);
    socket.on('messages:read:bulk', handleBulkRead);
    socket.on('message:reacted', handleReacted);
    socket.on('message:unsent', handleUnsent);
    socket.on('message:edited', handleEdited);
    socket.on('message:pinned', handlePinned);
    socket.on('typing:start', handleTypingStart);
    socket.on('typing:stop', handleTypingStop);
    socket.on('recording:start', handleRecStart);
    socket.on('recording:stop', handleRecStop);
    socket.on('group:updated', handleGroupUpdated);
    socket.on('group:removed', handleGroupRemoved);

    return () => {
      socket.off('message:received', handleMessageReceived);
      socket.off('message:sent', handleMessageSent);
      socket.off('message:delivered', handleDelivered);
      socket.off('messages:delivered:bulk', handleBulkDelivered);
      socket.off('message:read', handleRead);
      socket.off('messages:read:bulk', handleBulkRead);
      socket.off('message:reacted', handleReacted);
      socket.off('message:unsent', handleUnsent);
      socket.off('message:edited', handleEdited);
      socket.off('message:pinned', handlePinned);
      socket.off('typing:start', handleTypingStart);
      socket.off('typing:stop', handleTypingStop);
      socket.off('recording:start', handleRecStart);
      socket.off('recording:stop', handleRecStop);
      socket.off('group:updated', handleGroupUpdated);
      socket.off('group:removed', handleGroupRemoved);
    };
  }, [socket, isConnected, otherParticipantId, activeConversationId, queryClient, selectedChat, myId]);

  useEffect(() => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 100);
  }, [otherParticipantId]);

  useEffect(() => {
    if (selectedChat?._id?.startsWith('temp_') && chatsData?.data?.chats) {
      const realChat = chatsData.data.chats.find(c => {
        const cOther = c.participants?.find(p => String(p._id || p.id) !== myId);
        return String(cOther?._id || cOther?.id) === otherParticipantId;
      });
      if (realChat && realChat._id !== selectedChat._id) {
        setSelectedChat(realChat);
      }
    }
  }, [chatsData, selectedChat, otherParticipantId, myId]);

  const dispatchMessagePayload = async (payload, existingTempId = null) => {
    const clientTempId = existingTempId || `client_${myId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const fullPayload = { ...payload, clientTempId };

    const optimisticMsg = {
      _id: `temp_${clientTempId}`,
      clientTempId,
      sender: user,
      receiver: payload.receiverId,
      content: payload.content,
      messageType: payload.messageType,
      attachments: payload.attachments || [],
      location: payload.location || undefined,
      replyTo: replyingTo || undefined,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
      if (!oldData || !oldData.data) return oldData;
      const filtered = (oldData.data.messages || []).filter(m => m.clientTempId !== clientTempId);
      return {
        ...oldData,
        data: { ...oldData.data, messages: [optimisticMsg, ...filtered] }
      };
    });

    if (activeConversationId) {
      const drafts = loadJsonStorage(DRAFT_STORAGE_KEY, {});
      delete drafts[activeConversationId];
      saveJsonStorage(DRAFT_STORAGE_KEY, drafts);
    }

    if (socket && isConnected) {
      try {
        const ack = await emitWithAck('message:send', fullPayload, 8000);
        if (ack?.ok && ack.message) {
          queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
            if (!oldData || !oldData.data) return oldData;
            const cleaned = (oldData.data.messages || []).filter(m =>
              m.clientTempId !== clientTempId && m._id !== ack.message._id
            );
            return { ...oldData, data: { ...oldData.data, messages: [ack.message, ...cleaned] } };
          });
          queryClient.invalidateQueries(['user-chats']);
          return;
        }
        throw new Error(ack?.message || 'Server rejected message');
      } catch (err) {
        // Fallback to REST or mark failed/offline queue
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const queue = loadJsonStorage(OFFLINE_QUEUE_KEY, []);
          queue.push(fullPayload);
          saveJsonStorage(OFFLINE_QUEUE_KEY, queue);
          toast('Offline: queued for automatic delivery');
          return;
        }
        try {
          const restRes = await api.post('/messages', {
            ...fullPayload,
            receiver: payload.receiverId,
            idempotencyKey: clientTempId
          });
          if (restRes.data?.message) {
            queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
              if (!oldData || !oldData.data) return oldData;
              const cleaned = (oldData.data.messages || []).filter(m => m.clientTempId !== clientTempId);
              return { ...oldData, data: { ...oldData.data, messages: [restRes.data.message, ...cleaned] } };
            });
            queryClient.invalidateQueries(['user-chats']);
            return;
          }
        } catch (restErr) {
          queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
            if (!oldData || !oldData.data) return oldData;
            return {
              ...oldData,
              data: {
                ...oldData.data,
                messages: (oldData.data.messages || []).map(m =>
                  m.clientTempId === clientTempId ? { ...m, status: 'failed', _retryPayload: fullPayload } : m
                )
              }
            };
          });
          toast.error(restErr.response?.data?.message || err.message || 'Failed to send message');
        }
      }
    } else {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const queue = loadJsonStorage(OFFLINE_QUEUE_KEY, []);
        queue.push(fullPayload);
        saveJsonStorage(OFFLINE_QUEUE_KEY, queue);
        toast('Offline: message queued');
        return;
      }
      try {
        const restRes = await api.post('/messages', {
          ...fullPayload,
          receiver: payload.receiverId,
          idempotencyKey: clientTempId
        });
        queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
          if (!oldData || !oldData.data) return oldData;
          const cleaned = (oldData.data.messages || []).filter(m => m.clientTempId !== clientTempId);
          return { ...oldData, data: { ...oldData.data, messages: [restRes.data.message, ...cleaned] } };
        });
        queryClient.invalidateQueries(['user-chats']);
      } catch (err) {
        queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
          if (!oldData || !oldData.data) return oldData;
          return {
            ...oldData,
            data: {
              ...oldData.data,
              messages: (oldData.data.messages || []).map(m =>
                m.clientTempId === clientTempId ? { ...m, status: 'failed', _retryPayload: fullPayload } : m
              )
            }
          };
        });
        toast.error(err.response?.data?.message || 'Message failed to send');
      }
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (editingMessage) {
      const trimmed = message.trim();
      if (!trimmed) return;
      api.put(`/messages/${editingMessage._id}`, { content: trimmed })
        .then((res) => {
          const updated = res.data?.message;
          queryClient.setQueryData(['chat-messages', otherParticipantId], (oldData) => {
            if (!oldData || !oldData.data) return oldData;
            return {
              ...oldData,
              data: {
                ...oldData.data,
                messages: (oldData.data.messages || []).map(msg =>
                  msg._id === editingMessage._id
                    ? { ...msg, content: updated?.content || trimmed, metadata: { ...msg.metadata, ...(updated?.metadata || {}), isEdited: true } }
                    : msg
                )
              }
            };
          });
          setEditingMessage(null);
          setMessage('');
          toast.success('Message edited');
        })
        .catch((err) => toast.error(err.response?.data?.message || 'Could not edit message'));
      return;
    }

    if ((!message.trim() && !attachment) || !selectedChat || !otherParticipantId) return;

    const payload = {
      receiverId: otherParticipantId,
      content: attachment ? (message.trim() || attachment.fileName || 'Attachment') : message.trim(),
      messageType: attachment?.fileType || 'text',
      attachments: attachment ? [attachment] : [],
      replyTo: replyingTo?._id || null
    };

    setMessage('');
    setAttachment(null);
    setReplyingTo(null);
    if (socket && isConnected) {
      socket.emit('typing:stop', { receiverId: otherParticipantId });
    }
    await dispatchMessagePayload(payload);
  };

  const handleSendLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        await dispatchMessagePayload({
          receiverId: otherParticipantId,
          content: `Shared location: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
          messageType: 'location',
          location: { lat: latitude, lng: longitude, label: 'Current Location' }
        });
      },
      () => toast.error('Unable to retrieve location permission.')
    );
  };

  const handleTyping = (nextText) => {
    if (activeConversationId) {
      const drafts = loadJsonStorage(DRAFT_STORAGE_KEY, {});
      if (nextText) drafts[activeConversationId] = nextText;
      else delete drafts[activeConversationId];
      saveJsonStorage(DRAFT_STORAGE_KEY, drafts);
    }

    if (socket && isConnected && otherParticipantId) {
      socket.emit('typing:start', { receiverId: otherParticipantId });
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing:stop', { receiverId: otherParticipantId });
      }, 2000);
    }
  };

  // Upload attachments via authenticated Cloudinary endpoint with live progress (no base64 socket bloat!)
  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      toast.error('File size must be less than 25MB');
      return;
    }

    setUploadProgress(0);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      });

      const resolvedType = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'file';

      setAttachment({
        fileUrl: res.data.url,
        publicId: res.data.publicId,
        fileName: res.data.fileName || file.name,
        fileType: resolvedType,
        fileSize: res.data.fileSize || file.size,
        mimeType: res.data.mimeType || file.type
      });
      toast.success('Attachment ready to send');
    } catch (err) {
      toast.error(err.response?.data?.message || 'File upload failed validation.');
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleLoadOlderMessages = async () => {
    if (!otherParticipantId || !hasMoreHistory) return;
    const nextPage = historyPage + 1;
    try {
      const endpoint = otherParticipantId === 'global'
        ? `/messages/global?page=${nextPage}&limit=50`
        : `/messages/conversation/${otherParticipantId}?page=${nextPage}&limit=50`;
      const res = await api.get(endpoint);
      const fetched = res.data?.messages || [];
      setOlderMessages(prev => [...prev, ...fetched]);
      setHistoryPage(nextPage);
      setHasMoreHistory(Boolean(res.data?.hasMore));
    } catch {
      toast.error('Failed to load older messages');
    }
  };

  const updatePreference = async (updates) => {
    if (!activeConversationId) return;
    try {
      await api.put(`/messages/conversation/${activeConversationId}/preferences`, updates);
      queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
      queryClient.invalidateQueries(['user-chats']);
      toast.success('Conversation preferences updated');
    } catch {
      toast.error('Failed to update preference');
    }
  };

  const combinedMessages = useMemo(() => {
    const base = messagesData?.data?.messages || [];
    const seen = new Set(base.map(m => String(m._id)));
    const merged = [...base];
    olderMessages.forEach((m) => {
      if (!seen.has(String(m._id))) {
        seen.add(String(m._id));
        merged.push(m);
      }
    });
    return merged;
  }, [messagesData?.data?.messages, olderMessages]);

  const filteredChats = (chatsData?.data?.chats || []).filter(chat => {
    const matchSearch = chat.isGroup
      ? chat.group?.name?.toLowerCase().includes(searchQuery.toLowerCase())
      : chat.participants?.some(p =>
          String(p._id || p.id) !== myId &&
          p.name?.toLowerCase().includes(searchQuery.toLowerCase())
        );

    if (!matchSearch) return false;
    if (activeListTab === 'archived') return Boolean(chat.isArchived);
    if (chat.isArchived) return false;
    if (activeListTab === 'unread') return (chat.unreadCount || 0) > 0;
    if (activeListTab === 'group') return Boolean(chat.isGroup);
    return !chat.isGroup;
  });

  if (chatsLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden bg-white/50 dark:bg-gray-900/50 relative">
      {/* Sidebar - Chat List */}
      <div className={`w-full md:w-80 border-r border-gray-200 dark:border-gray-700/50 flex flex-col bg-white/50 dark:bg-gray-900/50 ${!showChatList ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-4 border-b border-gray-200 dark:border-gray-700/50">
          <div className="flex items-center justify-between mb-3">
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">Messages</h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowStarredModal(true)}
                title="Starred Messages"
                className="p-2 text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-xl transition-all"
              >
                <Star className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowCallHistory(true)}
                title="Call History"
                className="p-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition-all"
              >
                <Clock className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewChat(!showNewChat)}
                title="New Chat or Group"
                className="p-2 bg-primary-50 text-primary-600 hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-400 rounded-xl transition-all"
              >
                <Edit className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showNewChat && (
            <div className="mb-3 bg-gray-50 dark:bg-gray-800 rounded-xl p-3 border border-gray-200 dark:border-gray-700">
              <div className="grid grid-cols-3 gap-1.5 mb-3">
                <button type="button" onClick={() => setNewChatMode('dm')} className={`text-xs font-medium py-1.5 rounded-lg ${newChatMode === 'dm' ? 'bg-primary-600 text-white' : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'}`}>DM</button>
                <button type="button" onClick={() => setNewChatMode('group')} className={`text-xs font-medium py-1.5 rounded-lg ${newChatMode === 'group' ? 'bg-primary-600 text-white' : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'}`}>New Group</button>
                <button type="button" onClick={() => setNewChatMode('join')} className={`text-xs font-medium py-1.5 rounded-lg ${newChatMode === 'join' ? 'bg-primary-600 text-white' : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'}`}>Join Code</button>
              </div>

              {newChatMode === 'dm' ? (
                <form onSubmit={(e) => { e.preventDefault(); if (newChatEmail.trim()) startChatMutation.mutate(newChatEmail.trim()); }} className="flex space-x-2">
                  <input
                    type="email"
                    placeholder="User email..."
                    value={newChatEmail}
                    onChange={(e) => setNewChatEmail(e.target.value)}
                    className="flex-1 px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white"
                    required
                  />
                  <button type="submit" disabled={startChatMutation.isLoading} className="px-3 py-2 bg-primary-600 text-white rounded-xl text-sm font-medium">
                    Start
                  </button>
                </form>
              ) : newChatMode === 'group' ? (
                <form onSubmit={(e) => { e.preventDefault(); if (newGroupName.trim() && newGroupEmails.trim()) createGroupMutation.mutate({ name: newGroupName, emails: newGroupEmails }); }} className="space-y-2">
                  <input
                    type="text"
                    placeholder="Group Name"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Comma separated emails..."
                    value={newGroupEmails}
                    onChange={(e) => setNewGroupEmails(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white"
                    required
                  />
                  <button type="submit" disabled={createGroupMutation.isLoading} className="w-full py-2 bg-primary-600 text-white rounded-xl text-sm font-medium">
                    Create Group
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoinByInvite} className="flex space-x-2">
                  <input
                    type="text"
                    placeholder="Enter invite code..."
                    value={joinInviteCode}
                    onChange={(e) => setJoinInviteCode(e.target.value)}
                    className="flex-1 px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white"
                    required
                  />
                  <button type="submit" className="px-3 py-2 bg-primary-600 text-white rounded-xl text-sm font-medium flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" /> Join
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="flex border-b border-gray-200 dark:border-gray-700 mb-3 overflow-x-auto hide-scrollbar">
            {[
              { id: 'direct', label: 'Direct' },
              { id: 'group', label: 'Groups' },
              { id: 'unread', label: 'Unread' },
              { id: 'archived', label: 'Archived' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveListTab(t.id)}
                className={`flex-1 py-2 px-2 text-xs sm:text-sm font-semibold transition-colors relative whitespace-nowrap ${
                  activeListTab === t.id
                    ? 'text-primary-600 dark:text-primary-400'
                    : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                {t.label}
                {activeListTab === t.id && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary-600 dark:bg-primary-400" />}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 w-4 h-4" />
            <input
              type="text"
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-xl text-sm text-gray-900 dark:text-white"
            />
          </div>
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto">
          {filteredChats.length > 0 ? (
            filteredChats.map((chat) => {
              const otherP = chat.participants?.find(p => String(p._id || p.id) !== myId);
              const otherPresenceMeta = !chat.isGroup
                ? getPresenceMeta(resolvePresenceInfo(otherP, { getUserPresence, onlineUsersMap }))
                : null;
              const lastMsg = chat.lastMessage;
              const isUnread = (chat.unreadCount || 0) > 0;
              const isSelected = selectedChat?._id === chat._id;

              return (
                <div
                  key={chat._id}
                  onClick={() => {
                    setSelectedChat(chat);
                    setShowChatList(false);
                  }}
                  className={`p-4 border-b border-gray-100 dark:border-gray-800/50 cursor-pointer transition-all relative overflow-hidden ${
                    isSelected ? 'bg-gradient-to-r from-primary-50/80 to-transparent dark:from-primary-900/20' : 'hover:bg-gray-50/80 dark:hover:bg-gray-800/50'
                  }`}
                >
                  {isSelected && <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary-500"></div>}
                  <div className="flex items-center space-x-3">
                    <div className="relative flex-shrink-0">
                      {chat.isGroup ? (
                        <div className="w-12 h-12 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center text-white font-medium text-lg shadow-sm">
                          {chat.group?.name?.charAt(0)?.toUpperCase() || 'G'}
                        </div>
                      ) : (
                        <UserAvatar src={otherP?.photo} name={otherP?.name} className="w-12 h-12" />
                      )}
                      {!chat.isGroup && otherPresenceMeta?.isOnline && (
                        <div
                          className={`absolute bottom-0 right-0 w-3.5 h-3.5 ${otherPresenceMeta.dotClass} border-2 border-white dark:border-gray-900 rounded-full`}
                          title={otherPresenceMeta.label}
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate flex items-center gap-1">
                          {chat.isPinned && <Pin className="w-3 h-3 text-primary-500 flex-shrink-0" />}
                          {chat.isMuted && <BellOff className="w-3 h-3 text-gray-400 flex-shrink-0" />}
                          <span className="truncate">{chat.isGroup ? chat.group?.name : otherP?.name}</span>
                        </h3>
                        {lastMsg && (
                          <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                            {new Date(lastMsg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-gray-600 dark:text-gray-400 truncate pr-2">
                          {lastMsg ? (
                            lastMsg.metadata?.isDeleted
                              ? <span className="italic opacity-75">This message was deleted.</span>
                              : lastMsg.messageType === 'call-log'
                                ? `${safeParseCallLog(lastMsg.content).type === 'video' ? '📹' : '📞'} ${safeParseCallLog(lastMsg.content).status}`
                                : lastMsg.messageType === 'audio'
                                  ? '🎤 Voice Note'
                                  : lastMsg.content
                          ) : (
                            'No messages yet'
                          )}
                        </p>
                        {isUnread && (
                          <span className="bg-primary-600 text-white text-xs rounded-full h-5 min-w-[20px] px-1.5 flex items-center justify-center font-medium">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="text-center text-gray-500 dark:text-gray-400 py-8">
              <MessageSquare className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium">No conversations found</p>
            </div>
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className={`flex-1 flex flex-col min-h-0 bg-white dark:bg-gray-900 relative ${showChatList ? 'hidden md:flex' : 'flex'}`}>
        {selectedChat ? (
          <>
            {/* Chat Header */}
            <div className="p-3 sm:p-4 border-b border-gray-200 dark:border-gray-700/50 flex items-center justify-between bg-white/60 dark:bg-gray-900/60 backdrop-blur-sm z-10">
              <div className="flex items-center space-x-3 min-w-0">
                <button
                  onClick={() => setShowChatList(true)}
                  className="md:hidden p-2 -ml-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="relative flex-shrink-0">
                  {selectedChat.isGroup ? (
                    <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center text-white font-medium shadow-sm">
                      {activeGroupObj?.name?.charAt(0)?.toUpperCase() || 'G'}
                    </div>
                  ) : (
                    <UserAvatar src={otherParticipant?.photo} name={otherParticipant?.name} className="w-10 h-10" />
                  )}
                  {!selectedChat.isGroup && (() => {
                    const headerMeta = getPresenceMeta(resolvePresenceInfo(otherParticipant || otherParticipantId, { getUserPresence, onlineUsersMap }));
                    return headerMeta.isOnline ? (
                      <div
                        className={`absolute bottom-0 right-0 w-3 h-3 ${headerMeta.dotClass} border-2 border-white dark:border-gray-900 rounded-full`}
                        title={headerMeta.label}
                      />
                    ) : null;
                  })()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">
                    {selectedChat.isGroup ? activeGroupObj?.name : otherParticipant?.name}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 font-medium truncate">
                    {remoteActivity === 'recording' ? (
                      <span className="text-rose-500 font-semibold animate-pulse">Recording audio...</span>
                    ) : remoteActivity === 'typing' ? (
                      <span className="text-primary-500 font-semibold">Typing...</span>
                    ) : selectedChat.isGroup ? (
                      <span>{activeGroupObj?.members?.length || 0} members</span>
                    ) : (() => {
                      const headerMeta = getPresenceMeta(resolvePresenceInfo(otherParticipant || otherParticipantId, { getUserPresence, onlineUsersMap }));
                      return <span className={headerMeta.textClass}>{headerMeta.label}</span>;
                    })()}
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-1 sm:space-x-2 relative">
                {isMultiSelect && selectedMessageIds.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      for (const id of selectedMessageIds) {
                        await api.delete(`/messages/${id}?scope=me`).catch(() => {});
                      }
                      setSelectedMessageIds([]);
                      setIsMultiSelect(false);
                      queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
                      toast.success('Selected messages removed for you');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-red-500/10 text-red-600 text-xs font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> ({selectedMessageIds.length})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowInChatSearch(prev => !prev)}
                  title="Search in conversation"
                  className="p-2 text-gray-500 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-xl"
                >
                  <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                {!selectedChat.isGlobal && !selectedChat.isGroup && !isChatBlocked && (
                  <>
                    <button
                      onClick={() => startCall(otherParticipantId, false, otherParticipant?.name, otherParticipant?.photo)}
                      disabled={isCalling || callStatus !== 'idle'}
                      className="p-2 text-gray-500 hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-xl transition-all disabled:opacity-50"
                      title="Start Voice Call"
                    >
                      <Phone className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => startCall(otherParticipantId, true, otherParticipant?.name, otherParticipant?.photo)}
                      disabled={isCalling || callStatus !== 'idle'}
                      className="p-2 text-gray-500 hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-xl transition-all disabled:opacity-50"
                      title="Start Video Call"
                    >
                      <Video className="w-5 h-5" />
                    </button>
                  </>
                )}

                {selectedChat.isGroup && activeGroupObj && (
                  <>
                    <button
                      type="button"
                      onClick={() => startGroupCall(activeGroupObj._id, 'audio', activeGroupObj.name)}
                      className="p-2 text-gray-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition-all"
                      title="Start Group Voice Call"
                    >
                      <Phone className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startGroupCall(activeGroupObj._id, 'video', activeGroupObj.name)}
                      className="p-2 text-gray-500 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-xl transition-all"
                      title="Start Group Video Call"
                    >
                      <Video className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGroupModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-800 hover:bg-primary-50 hover:text-primary-600 dark:hover:bg-primary-900/20 rounded-xl transition-all"
                      title="Group Participants & Admin Controls"
                    >
                      <Users className="w-4 h-4" />
                      <span>{activeGroupObj.members?.length || 0}</span>
                    </button>
                  </>
                )}

                {!selectedChat.isGlobal && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowChatMenu(prev => !prev)}
                      aria-label="Conversation options"
                      className="p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl"
                    >
                      <MoreVertical className="w-5 h-5" />
                    </button>
                    {showChatMenu && (
                      <>
                        <div className="fixed inset-0 z-20" onClick={() => setShowChatMenu(false)} />
                        <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl py-1.5 z-30 text-sm">
                          <button
                            type="button"
                            onClick={() => { setIsMultiSelect(!isMultiSelect); setSelectedMessageIds([]); setShowChatMenu(false); }}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                          >
                            <CheckSquare className="w-4 h-4" /> {isMultiSelect ? 'Cancel Select' : 'Select Messages'}
                          </button>
                          <button
                            type="button"
                            onClick={() => { updatePreference({ isPinned: !currentPrefs.isPinned }); setShowChatMenu(false); }}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                          >
                            <Pin className="w-4 h-4" /> {currentPrefs.isPinned ? 'Unpin Chat' : 'Pin Chat'}
                          </button>
                          <button
                            type="button"
                            onClick={() => { updatePreference({ isMuted: !currentPrefs.isMuted }); setShowChatMenu(false); }}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                          >
                            {currentPrefs.isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                            {currentPrefs.isMuted ? 'Unmute Notifications' : 'Mute Notifications'}
                          </button>
                          <button
                            type="button"
                            onClick={() => { updatePreference({ isArchived: !currentPrefs.isArchived }); setShowChatMenu(false); }}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                          >
                            <Archive className="w-4 h-4" /> {currentPrefs.isArchived ? 'Unarchive Chat' : 'Archive Chat'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextSec = currentPrefs.disappearingSeconds ? 0 : 86400;
                              updatePreference({ disappearingSeconds: nextSec });
                              setShowChatMenu(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                          >
                            <Timer className="w-4 h-4" /> Disappearing: {currentPrefs.disappearingSeconds ? '24h (Turn Off)' : 'Off (Set 24h)'}
                          </button>

                          {!selectedChat.isGroup && otherParticipant && (
                            <>
                              <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                              <button
                                type="button"
                                onClick={() => { setShowChatMenu(false); navigate(`/users/${otherParticipant._id || otherParticipant.id}`); }}
                                className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                              >
                                <User className="w-4 h-4" /> View Profile
                              </button>
                              <button
                                type="button"
                                disabled={unfollowUserMutation.isLoading}
                                onClick={() => unfollowUserMutation.mutate(otherParticipant._id || otherParticipant.id)}
                                className="w-full flex items-center gap-2.5 px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                              >
                                <UserMinus className="w-4 h-4" /> Unfollow
                              </button>
                              {isBlockedByMe ? (
                                <button
                                  type="button"
                                  disabled={unblockUserMutation.isLoading}
                                  onClick={() => unblockUserMutation.mutate(otherParticipant._id || otherParticipant.id)}
                                  className="w-full flex items-center gap-2.5 px-4 py-2 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 font-medium"
                                >
                                  <ShieldOff className="w-4 h-4" /> Unblock User
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => { setShowChatMenu(false); setShowBlockModal(true); }}
                                  className="w-full flex items-center gap-2.5 px-4 py-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-medium"
                                >
                                  <Ban className="w-4 h-4" /> Block User
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Active Group Call Join Banner */}
            {selectedChat.isGroup && activeGroupObj && activeGroupCallsById[String(activeGroupObj._id)] && (
              <div className="px-4 py-2.5 bg-emerald-500/15 border-b border-emerald-500/30 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
                  <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">
                    Group {activeGroupCallsById[String(activeGroupObj._id)].callType === 'video' ? 'Video' : 'Voice'} Call in Progress
                    ({activeGroupCallsById[String(activeGroupObj._id)].participantCount || 1} active)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => startGroupCall(
                    activeGroupObj._id,
                    activeGroupCallsById[String(activeGroupObj._id)].callType || 'audio',
                    activeGroupObj.name
                  )}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex-shrink-0"
                >
                  Join Call
                </button>
              </div>
            )}

            {/* In-Conversation Search Bar */}
            {showInChatSearch && (
              <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
                <Search className="w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Search encrypted messages in this chat..."
                  className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white outline-none"
                />
                {searchResultsData && (
                  <span className="text-xs font-semibold text-primary-600">
                    {searchResultsData.length} match(es)
                  </span>
                )}
                <button type="button" onClick={() => { setShowInChatSearch(false); setInChatSearch(''); }} className="p-1 text-gray-400 hover:text-gray-600">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Pinned Message Banner */}
            {messagesData?.data?.pinnedMessages?.length > 0 && (
              <div className="px-4 py-2 bg-indigo-50/80 dark:bg-indigo-950/40 border-b border-indigo-200/60 dark:border-indigo-800/40 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                  <span className="font-bold text-indigo-600 dark:text-indigo-400">Pinned:</span>
                  <span className="truncate text-gray-700 dark:text-gray-300">
                    {messagesData.data.pinnedMessages[0].content}
                  </span>
                </div>
              </div>
            )}

            {/* Messages Timeline */}
            <div id="chat-messages-scroll-container" className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {hasMoreHistory && (
                <div className="flex justify-center mb-3">
                  <button
                    type="button"
                    onClick={handleLoadOlderMessages}
                    className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
                  >
                    Load older messages
                  </button>
                </div>
              )}

              {messagesLoading ? (
                <div className="flex items-center justify-center h-32">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"></div>
                </div>
              ) : combinedMessages.length > 0 ? (
                [...combinedMessages].reverse().map((msg, index, array) => {
                  const isOwn = String(msg.sender?._id || msg.sender) === myId;
                  const prevMsg = index > 0 ? array[index - 1] : null;
                  const showDate = !prevMsg || new Date(msg.createdAt).toDateString() !== new Date(prevMsg.createdAt).toDateString();
                  const dateLabel = new Date(msg.createdAt).toLocaleDateString('en-GB', {
                    day: 'numeric', month: 'short', year: 'numeric', weekday: 'short'
                  }).replace(',', '');

                  return (
                    <React.Fragment key={msg._id}>
                      {showDate && (
                        <div className="flex justify-center my-4">
                          <span className="px-4 py-1 bg-white/60 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 text-xs font-bold rounded-full shadow-sm">
                            {dateLabel}
                          </span>
                        </div>
                      )}
                      <MessageBubble
                        message={msg}
                        isOwn={isOwn}
                        myId={myId}
                        isMultiSelect={isMultiSelect}
                        isSelected={selectedMessageIds.includes(String(msg._id))}
                        onToggleSelect={() => {
                          const sid = String(msg._id);
                          setSelectedMessageIds(prev => prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid]);
                        }}
                        onReply={() => { setEditingMessage(null); setReplyingTo(msg); }}
                        onEdit={() => { setReplyingTo(null); setEditingMessage(msg); setMessage(msg.content || ''); }}
                        onReact={(emoji) => socket?.emit('message:react', { messageId: msg._id, emoji })}
                        onStar={() => api.post(`/messages/${msg._id}/star`).then(() => {
                          queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
                          toast.success('Updated starred status');
                        })}
                        onPin={() => api.post(`/messages/${msg._id}/pin`).then(() => queryClient.invalidateQueries(['chat-messages', otherParticipantId]))}
                        onForward={() => setForwardTargetMsg(msg)}
                        onInfo={() => setInfoTargetMsgId(msg._id)}
                        onCopy={() => {
                          navigator.clipboard?.writeText(msg.content || '');
                          toast.success('Message copied');
                        }}
                        onDeleteForMe={() => {
                          api.delete(`/messages/${msg._id}?scope=me`).then(() => {
                            queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
                            toast.success('Removed from your view');
                          });
                        }}
                        onUnsend={() => {
                          api.delete(`/messages/${msg._id}?scope=everyone`)
                            .then(() => {
                              queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
                              toast.success('Deleted for everyone');
                            })
                            .catch((err) => toast.error(err.response?.data?.message || 'Failed to delete message'));
                        }}
                        onRetry={() => msg._retryPayload && dispatchMessagePayload(msg._retryPayload, msg.clientTempId)}
                      />
                    </React.Fragment>
                  );
                })
              ) : (
                <div className="text-center text-gray-500 dark:text-gray-400 py-8 flex flex-col items-center justify-center h-full">
                  <MessageSquare className="w-12 h-12 mb-4 opacity-20" />
                  <p>No messages yet. Start the conversation!</p>
                </div>
              )}

              {remoteActivity && (
                <div className="flex justify-start mb-4">
                  <div className="bg-white dark:bg-gray-800 px-4 py-2.5 shadow-sm rounded-2xl border border-gray-100 dark:border-gray-700/50 text-xs font-medium text-gray-500">
                    {remoteActivity === 'recording' ? '🎤 Recording voice note...' : '••• Typing...'}
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Composer Footer */}
            <div className="shrink-0 p-3 sm:p-4 border-t border-gray-200 dark:border-gray-700/50 bg-white/60 dark:bg-gray-900/60 backdrop-blur-sm z-10 relative">
              {isChatBlocked ? (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 py-1 px-2 text-center sm:text-left">
                  <div className="flex items-center gap-2.5 text-sm text-gray-600 dark:text-gray-300">
                    <Ban className="w-4 h-4 text-red-500 flex-shrink-0" />
                    <span>
                      {isBlockedByMe
                        ? `You blocked ${otherParticipant?.name || 'this user'}. Unblock them to send messages.`
                        : 'You can no longer send messages to this account.'}
                    </span>
                  </div>
                  {isBlockedByMe && otherParticipant && (
                    <button
                      type="button"
                      onClick={() => unblockUserMutation.mutate(otherParticipant._id || otherParticipant.id)}
                      disabled={unblockUserMutation.isLoading}
                      className="px-4 py-1.5 rounded-xl bg-primary-600 text-white text-xs font-semibold"
                    >
                      {unblockUserMutation.isLoading ? 'Unblocking...' : 'Unblock'}
                    </button>
                  )}
                </div>
              ) : isAnnouncementRestricted ? (
                <div className="text-center text-xs font-medium text-amber-600 dark:text-amber-400 py-2">
                  Announcement Mode enabled: Only group administrators can send messages.
                </div>
              ) : isRecordingVoice ? (
                <VoiceNoteRecorder
                  onCancel={() => setIsRecordingVoice(false)}
                  onRecordingChange={(active) => {
                    if (socket && isConnected && otherParticipantId) {
                      socket.emit(active ? 'recording:start' : 'recording:stop', { receiverId: otherParticipantId });
                    }
                  }}
                  onSendVoiceNote={async (voiceMeta) => {
                    setIsRecordingVoice(false);
                    await dispatchMessagePayload({
                      receiverId: otherParticipantId,
                      content: 'Voice Note',
                      messageType: 'audio',
                      attachments: [voiceMeta],
                      replyTo: replyingTo?._id || null
                    });
                    setReplyingTo(null);
                  }}
                />
              ) : (
                <>
                  {replyingTo && (
                    <div className="mb-2 p-2.5 bg-gray-50 dark:bg-gray-800 rounded-xl border-l-4 border-primary-500 flex justify-between items-center text-sm">
                      <div className="overflow-hidden flex-1 pr-2">
                        <p className="text-xs text-primary-600 dark:text-primary-400 font-bold">
                          Replying to {String(replyingTo.sender?._id || replyingTo.sender) === myId ? 'yourself' : (replyingTo.sender?.name || 'user')}
                        </p>
                        <p className="text-xs text-gray-600 dark:text-gray-300 truncate">{replyingTo.content || 'Attachment'}</p>
                      </div>
                      <button type="button" onClick={() => setReplyingTo(null)} className="p-1 text-gray-500"><X className="w-4 h-4" /></button>
                    </div>
                  )}

                  {editingMessage && (
                    <div className="mb-2 p-2.5 bg-amber-50 dark:bg-amber-900/20 border-l-4 border-amber-500 rounded-lg flex justify-between items-center text-sm">
                      <div className="truncate pr-4">
                        <span className="font-bold text-amber-700 dark:text-amber-400 mr-2">Editing message:</span>
                        <span className="text-gray-700 dark:text-gray-300 truncate">{editingMessage.content}</span>
                      </div>
                      <button type="button" onClick={() => { setEditingMessage(null); setMessage(''); }} className="p-1 text-gray-500"><X className="w-4 h-4" /></button>
                    </div>
                  )}

                  {uploadProgress !== null && (
                    <div className="mb-2 text-xs text-primary-600 font-semibold">
                      Uploading media... {uploadProgress}%
                    </div>
                  )}

                  {attachment && (
                    <div className="mb-2 p-2 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 flex items-center gap-2.5">
                      {attachment.fileType === 'image' ? (
                        <img loading="lazy" src={attachment.fileUrl} alt="attachment" className="h-12 w-12 object-cover rounded-lg" />
                      ) : (
                        <div className="h-12 w-12 bg-gray-100 dark:bg-gray-700 rounded-lg flex items-center justify-center text-xs font-bold uppercase text-gray-500">
                          {attachment.fileType}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">{attachment.fileName}</p>
                        <button type="button" onClick={() => setAttachment(null)} className="text-xs text-red-500 hover:underline">Remove</button>
                      </div>
                    </div>
                  )}

                  {showEmojiPicker && (
                    <div className="absolute bottom-full right-4 mb-2 p-3 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 w-64 z-20">
                      <div className="grid grid-cols-8 gap-2">
                        {EMOJI_GRID.map(emoji => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => { setMessage(prev => prev + emoji); setShowEmojiPicker(false); }}
                            className="hover:bg-gray-100 dark:hover:bg-gray-700 p-1 rounded text-lg"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSendMessage} className="flex items-center space-x-1.5 sm:space-x-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileSelect}
                      className="hidden"
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt"
                    />
                    <button
                      type="button"
                      aria-label="Attach file"
                      title="Attach file, video or PDF"
                      onClick={() => {
                        if (fileInputRef.current) {
                          fileInputRef.current.setAttribute('accept', 'image/*,video/*,audio/*,.pdf,.doc,.docx,.txt');
                          fileInputRef.current.click();
                        }
                      }}
                      className="p-2 text-gray-500 hover:text-primary-600 rounded-xl"
                    >
                      <Paperclip className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Send image"
                      title="Send image"
                      onClick={() => {
                        if (fileInputRef.current) {
                          fileInputRef.current.setAttribute('accept', 'image/*');
                          fileInputRef.current.click();
                        }
                      }}
                      className="hidden sm:inline-flex p-2 text-gray-500 hover:text-primary-600 rounded-xl"
                    >
                      <Image className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Share location"
                      title="Share Location"
                      onClick={handleSendLocation}
                      className="hidden sm:inline-flex p-2 text-gray-500 hover:text-primary-600 rounded-xl"
                    >
                      <MapPin className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle emoji picker"
                      title="Emoji"
                      onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                      className="p-2 text-gray-500 hover:text-primary-600 rounded-xl"
                    >
                      <Smile className="w-5 h-5" />
                    </button>

                    <div className="flex-1 relative">
                      <input
                        type="text"
                        aria-label="Message input"
                        value={message}
                        onChange={(e) => {
                          setMessage(e.target.value);
                          handleTyping(e.target.value);
                        }}
                        placeholder="Type your message..."
                        className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-800 border-none rounded-2xl focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white placeholder-gray-500"
                      />
                    </div>

                    {message.trim() || attachment || editingMessage ? (
                      <button
                        type="submit"
                        aria-label="Send message"
                        className="p-3 bg-primary-600 text-white rounded-xl hover:bg-primary-700 shadow-md transition-all"
                      >
                        <Send className="w-5 h-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label="Record voice note"
                        title="Record Voice Note"
                        onClick={() => setIsRecordingVoice(true)}
                        className="p-3 bg-primary-600 text-white rounded-xl hover:bg-primary-700 shadow-md transition-all"
                      >
                        <Mic className="w-5 h-5" />
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center text-gray-500 dark:text-gray-400">
              <div className="w-20 h-20 bg-gray-50 dark:bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-6 shadow-sm border border-gray-100 dark:border-gray-700">
                <MessageSquare className="w-10 h-10 text-primary-400" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Select a conversation</h3>
              <p className="text-gray-600 dark:text-gray-400">Choose a chat from the sidebar to start messaging or calling</p>
            </div>
          </div>
        )}
      </div>

      <BlockUserModal
        isOpen={showBlockModal}
        targetUser={otherParticipant}
        isLoading={blockUserMutation.isLoading}
        onClose={() => setShowBlockModal(false)}
        onConfirm={() => otherParticipant && blockUserMutation.mutate(otherParticipant._id || otherParticipant.id)}
      />

      <GroupAdminDrawerModal
        isOpen={showGroupModal && Boolean(selectedChat?.isGroup)}
        onClose={() => setShowGroupModal(false)}
        group={activeGroupObj}
        currentUser={user}
        onGroupUpdated={(grp) => {
          setSelectedChat(prev => prev ? { ...prev, group: grp } : prev);
          queryClient.invalidateQueries(['chat-messages', otherParticipantId]);
          queryClient.invalidateQueries(['user-chats']);
        }}
        onStartGroupCall={(gid, type, gName) => {
          setShowGroupModal(false);
          startGroupCall(gid, type, gName);
        }}
      />

      <ForwardMessageModal
        isOpen={Boolean(forwardTargetMsg)}
        onClose={() => setForwardTargetMsg(null)}
        message={forwardTargetMsg}
        chats={chatsData?.data?.chats}
        currentUser={user}
        onForwarded={() => queryClient.invalidateQueries(['user-chats'])}
      />

      <MessageInfoModal
        isOpen={Boolean(infoTargetMsgId)}
        onClose={() => setInfoTargetMsgId(null)}
        messageId={infoTargetMsgId}
      />

      <CallHistoryModal
        isOpen={showCallHistory}
        onClose={() => setShowCallHistory(false)}
        currentUser={user}
        onStartCall={startCall}
      />

      <StarredMessagesModal
        isOpen={showStarredModal}
        onClose={() => setShowStarredModal(false)}
      />
    </div>
  );
};

const MessageBubble = ({
  message, isOwn, myId, isMultiSelect, isSelected, onToggleSelect,
  onReply, onEdit, onReact, onStar, onPin, onForward, onInfo, onCopy, onDeleteForMe, onUnsend, onRetry
}) => {
  const [showOptions, setShowOptions] = useState(false);
  const [lastTap, setLastTap] = useState(0);

  const canEditWithinWindow = isOwn &&
    !message.metadata?.isDeleted &&
    message.messageType !== 'call-log' &&
    (Date.now() - new Date(message.createdAt).getTime() <= 15 * 60 * 1000);

  const isStarred = message.starredBy?.some(u => String(u._id || u) === myId);
  const att = message.attachments?.[0];
  const safeAttUrl = getSafeExternalUrl(att?.fileUrl);

  const handleDoubleTap = (e) => {
    e.preventDefault();
    const now = Date.now();
    if (lastTap && (now - lastTap) < 300) {
      if (!isOwn) onReact('❤️');
    } else {
      setLastTap(now);
    }
  };

  if (message.metadata?.isDeleted) {
    return (
      <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'} mb-3`}>
        <div className="px-4 py-2 rounded-2xl border border-gray-200 dark:border-gray-700 bg-transparent text-gray-500 dark:text-gray-400 italic text-sm">
          This message was deleted.
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 22 }}
      className={`flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'} mb-4 group relative`}
      onMouseEnter={() => setShowOptions(true)}
      onMouseLeave={() => setShowOptions(false)}
    >
      {isMultiSelect && (
        <input
          type="checkbox"
          checked={isSelected}
          onChange={onToggleSelect}
          className="mb-3 w-4 h-4 text-primary-600 rounded"
        />
      )}

      {/* Action Strip */}
      <AnimatePresence>
        {showOptions && !String(message._id).startsWith('temp_') && (
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            className={`z-30 flex items-center gap-1 p-1 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-lg mb-2 ${isOwn ? 'order-1' : 'order-3'}`}
          >
            <button type="button" onClick={onReply} title="Reply" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500"><CornerUpLeft className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => onReact(QUICK_REACTIONS[1])} title="React ❤️" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-xs">❤️</button>
            <button type="button" onClick={onForward} title="Forward" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500"><Forward className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={onStar} title={isStarred ? 'Unstar' : 'Star'} className={`p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full ${isStarred ? 'text-amber-500' : 'text-gray-500'}`}><Star className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={onPin} title={message.isPinned ? 'Unpin' : 'Pin'} className={`p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full ${message.isPinned ? 'text-indigo-500' : 'text-gray-500'}`}><Pin className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={onCopy} title="Copy" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500"><Copy className="w-3.5 h-3.5" /></button>
            {isOwn && <button type="button" onClick={onInfo} title="Message Info" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500"><Info className="w-3.5 h-3.5" /></button>}
            {canEditWithinWindow && <button type="button" onClick={onEdit} title="Edit (within 15 min)" className="p-1.5 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded-full text-amber-600"><Pencil className="w-3.5 h-3.5" /></button>}
            <button type="button" onClick={onDeleteForMe} title="Delete for me" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500"><X className="w-3.5 h-3.5" /></button>
            {isOwn && <button type="button" onClick={onUnsend} title="Delete for everyone" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>}
          </motion.div>
        )}
      </AnimatePresence>

      {!isOwn && (
        <div className="flex-shrink-0 mb-1 hidden md:block">
          <UserAvatar src={message.sender?.photo} name={message.sender?.name} className="w-7 h-7" />
        </div>
      )}

      <div className={`max-w-[78%] lg:max-w-md ${isOwn ? 'order-2' : 'order-2'} relative`}>
        {message.replyTo && (
          <div className={`text-xs p-2 rounded-t-xl opacity-90 mb-[-8px] pb-3 ${isOwn ? 'bg-primary-700 text-gray-200' : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'}`}>
            <span className="font-bold mr-1">Replying to</span>
            <span className="truncate inline-block max-w-[160px] align-bottom">{message.replyTo.content || 'an attachment'}</span>
          </div>
        )}

        <div
          onClick={handleDoubleTap}
          className={`px-3 pt-2 pb-1.5 relative z-10 cursor-pointer select-none ${
            isOwn
              ? 'bg-gradient-to-br from-primary-500 to-primary-600 text-white shadow-md rounded-2xl rounded-tr-sm'
              : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm rounded-2xl rounded-tl-sm border border-gray-100 dark:border-gray-700/50'
          }`}
        >
          {message.forwardedFrom && (
            <div className="text-[10px] italic opacity-75 mb-0.5 flex items-center gap-1">
              <Forward className="w-3 h-3" /> Forwarded
            </div>
          )}

          {!isOwn && (
            <div className="text-[11px] font-bold text-primary-600 dark:text-primary-400 mb-0.5">
              {message.sender?.name || 'User'}
            </div>
          )}

          {att && att.fileType === 'image' && safeAttUrl && (
            <a href={safeAttUrl} target="_blank" rel="noopener noreferrer" className="block mb-1.5">
              <img loading="lazy" src={safeAttUrl} alt={att.fileName || 'attachment'} className="rounded-xl max-w-full h-auto object-cover max-h-56" />
            </a>
          )}

          {att && att.fileType === 'video' && safeAttUrl && (
            <video src={safeAttUrl} controls className="rounded-xl max-w-full max-h-56 mb-1.5" />
          )}

          {att && (att.fileType === 'audio' || message.messageType === 'audio') && safeAttUrl && (
            <div className="mb-1">
              <VoiceMessagePlayer url={safeAttUrl} fileName={att.fileName} durationSeconds={att.durationSeconds} isOwn={isOwn} />
            </div>
          )}

          {att && !['image', 'video', 'audio'].includes(att.fileType) && message.messageType !== 'audio' && (
            <div className={`mb-1 p-2 rounded-xl flex items-center gap-2 ${isOwn ? 'bg-primary-700' : 'bg-gray-100 dark:bg-gray-700/50'}`}>
              <Paperclip className="w-4 h-4 flex-shrink-0" />
              {safeAttUrl ? (
                <a href={safeAttUrl} target="_blank" rel="noopener noreferrer" download={att.fileName} className="text-sm underline truncate max-w-[200px]">
                  {att.fileName || 'Document'}
                </a>
              ) : (
                <span className="text-sm truncate max-w-[200px]">{att.fileName || 'Document'}</span>
              )}
            </div>
          )}

          {message.messageType === 'location' && message.location?.lat && (
            <a
              href={`https://maps.google.com/?q=${message.location.lat},${message.location.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-xs underline font-semibold mb-1"
            >
              <MapPin className="w-4 h-4" /> View Shared Location ({message.location.lat.toFixed(4)}, {message.location.lng.toFixed(4)})
            </a>
          )}

          {message.messageType === 'call-log' ? (() => {
            const callLog = safeParseCallLog(message.content);
            return (
              <div className="flex items-center space-x-3 py-1 pr-12">
                <div className={`p-2 rounded-full ${isOwn ? 'bg-primary-700' : 'bg-gray-200 dark:bg-gray-700'}`}>
                  {callLog.type === 'video' ? <Video className="w-5 h-5" /> : <Phone className="w-5 h-5" />}
                </div>
                <div className="flex flex-col">
                  <span className="font-semibold text-sm capitalize">
                    {callLog.status === 'missed' ? 'Missed Call' : callLog.status === 'rejected' ? 'Call Declined' : callLog.status === 'busy' ? 'User Busy' : 'Call Ended'}
                  </span>
                  {callLog.duration !== '0:00' && (
                    <span className="text-xs opacity-80">Duration: {callLog.duration}</span>
                  )}
                </div>
              </div>
            );
          })() : (
            message.content && message.messageType !== 'audio' && (
              <p className="text-[14.5px] leading-snug whitespace-pre-wrap inline-block mr-16 break-words">
                {message.content.split(/(https?:\/\/[^\s]+)/g).map((part, i) => {
                  const safeLink = part.match(/^https?:\/\//) ? getSafeExternalUrl(part) : null;
                  return safeLink ? (
                    <a key={i} href={safeLink} target="_blank" rel="noopener noreferrer" className={`hover:underline break-all ${isOwn ? 'text-primary-100' : 'text-blue-500'}`}>
                      {part}
                    </a>
                  ) : part;
                })}
              </p>
            )
          )}

          {/* Status & Timestamp */}
          <div className={`float-right -mt-2 -mr-1 ml-2 text-[10px] flex items-center space-x-1 ${isOwn ? 'text-primary-100/85' : 'text-gray-500/85 dark:text-gray-400/85'}`}>
            {isStarred && <Star className="w-2.5 h-2.5 mt-2 fill-current text-amber-300" />}
            {message.metadata?.isEdited && <span className="mt-2 italic">(edited)</span>}
            <span className="mt-2">
              {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            {isOwn && (
              <span className="ml-0.5 mt-2" title={`Status: ${message.status || 'sent'}`}>
                {message.status === 'pending' ? (
                  <Clock className="w-3 h-3 opacity-80" />
                ) : message.status === 'failed' ? (
                  <button type="button" onClick={(e) => { e.stopPropagation(); onRetry?.(); }} className="text-rose-200 hover:text-white flex items-center gap-0.5" title="Retry send">
                    <AlertCircle className="w-3 h-3" /> <RotateCcw className="w-2.5 h-2.5" />
                  </button>
                ) : message.status === 'read' ? (
                  <CheckCheck className="w-[14px] h-[14px] text-cyan-200" />
                ) : message.status === 'delivered' ? (
                  <CheckCheck className="w-[14px] h-[14px] opacity-80" />
                ) : (
                  <Check className="w-[14px] h-[14px] opacity-80" />
                )}
              </span>
            )}
          </div>
          <div className="clear-both"></div>

          {message.reactions?.length > 0 && (
            <div className={`absolute -bottom-3 ${isOwn ? 'left-2' : 'right-2'} bg-white dark:bg-gray-800 shadow-sm border border-gray-100 dark:border-gray-700 rounded-full px-1.5 py-0.5 text-xs z-20 flex items-center gap-0.5`}>
              {Array.from(new Set(message.reactions.map(r => r.emoji))).slice(0, 3).map((em, i) => (
                <span key={i}>{em}</span>
              ))}
              {message.reactions.length > 1 && <span className="text-[10px] text-gray-500 ml-0.5">{message.reactions.length}</span>}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};

export default Chat;
