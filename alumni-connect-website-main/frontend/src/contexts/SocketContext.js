import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import io from 'socket.io-client';
import { useAuth } from './AuthContext';
import api, { getActiveBackendUrl, triggerFailover, mobileTokenStore } from '../utils/api';

const SocketContext = createContext();

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};

export const useOptionalSocket = () => useContext(SocketContext) || {};

const normalizeUserId = (id) => {
  if (!id) return '';
  if (typeof id === 'object') {
    return String(id._id || id.id || id.userId || '').trim();
  }
  return String(id).trim();
};

const buildPresenceEntry = (entry = {}) => {
  const status = entry.status || (entry.isOnline === false ? 'offline' : 'online');
  return {
    userId: normalizeUserId(entry.userId || entry._id || entry.id),
    userName: entry.userName || entry.name || null,
    status,
    isOnline: status === 'online' || status === 'away' || status === 'in_call',
    lastSeen: entry.lastSeen || entry.lastActive || null,
    activeSessions: Number(entry.activeSessions ?? (status === 'offline' ? 0 : 1)),
    updatedAt: entry.updatedAt || Date.now(),
  };
};

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUsersMap, setOnlineUsersMap] = useState(new Map());
  const [presenceMap, setPresenceMap] = useState(new Map());
  const [socketDiagnostics, setSocketDiagnostics] = useState({
    status: 'disconnected',
    backendUrl: null,
    transport: null,
    lastConnectedAt: null,
    lastError: null,
    lastErrorAt: null,
    reconnectAttempts: 0,
    presenceCount: 0,
  });
  const { user, token } = useAuth();
  const socketRef = useRef(null);
  const refreshingAuthRef = useRef(false);

  const syncLegacyOnlineMap = useCallback((nextPresenceMap) => {
    const legacy = new Map();
    nextPresenceMap.forEach((entry, uid) => {
      if (entry && entry.status !== 'offline') {
        legacy.set(uid, true);
      }
    });
    setOnlineUsersMap(legacy);
  }, []);

  const applyPresenceUpdate = useCallback((payload) => {
    const uid = normalizeUserId(payload?.userId || payload?._id || payload?.id);
    if (!uid) return;
    setPresenceMap((prev) => {
      const next = new Map(prev);
      const existing = next.get(uid) || {};
      const entry = buildPresenceEntry({
        ...existing,
        ...payload,
        userId: uid,
      });
      next.set(uid, entry);
      syncLegacyOnlineMap(next);
      return next;
    });
  }, [syncLegacyOnlineMap]);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
      setOnlineUsersMap(new Map());
      setPresenceMap(new Map());
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: 'disconnected',
        transport: null,
        presenceCount: 0,
      }));
      return;
    }

    const activeToken = token || mobileTokenStore.get();
    const apiUrl = getActiveBackendUrl();
    let currentSocketUrl = process.env.REACT_APP_SOCKET_URL || apiUrl.replace(/\/api$/, '');

    const newSocket = io(currentSocketUrl, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      auth: {
        token: activeToken
      }
    });

    socketRef.current = newSocket;
    setSocketDiagnostics((prev) => ({
      ...prev,
      status: 'connecting',
      backendUrl: currentSocketUrl,
    }));

    let secondarySyncTimer = null;
    let failoverTimer = null;
    let consecutiveConnectErrors = 0;

    const requestOnlineUsers = () => {
      newSocket.emit('get:users:online');
    };

    const handleReconnectAttempt = (attempt) => {
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: 'reconnecting',
        reconnectAttempts: attempt || (prev.reconnectAttempts || 0) + 1,
      }));
    };

    const handleReconnectFailed = () => {
      setIsConnected(false);
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: 'error',
        lastError: prev.lastError || 'Reconnection failed',
      }));
    };

    newSocket.io?.on?.('reconnect_attempt', handleReconnectAttempt);
    newSocket.io?.on?.('reconnect_failed', handleReconnectFailed);

    newSocket.on('connect', () => {
      consecutiveConnectErrors = 0;
      setIsConnected(true);
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: 'connected',
        backendUrl: currentSocketUrl,
        transport: newSocket.io?.engine?.transport?.name || 'unknown',
        lastConnectedAt: new Date().toISOString(),
        lastError: null,
        reconnectAttempts: 0,
      }));
      requestOnlineUsers();
      // Issue a secondary presence sync slightly after connection so async Redis/session setup completes cleanly
      if (secondarySyncTimer) clearTimeout(secondarySyncTimer);
      secondarySyncTimer = setTimeout(() => {
        if (socketRef.current === newSocket && newSocket.connected) {
          requestOnlineUsers();
        }
      }, 400);
    });

    newSocket.on('disconnect', (reason) => {
      setIsConnected(false);
      // Distinguish transient reconnectable disconnects from intentional client/server closes
      const nextStatus = (reason === 'io client disconnect' || reason === 'io server disconnect')
        ? 'disconnected'
        : 'reconnecting';
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: nextStatus,
        lastError: reason || prev.lastError,
      }));
    });

    newSocket.on('connect_error', async (error) => {
      const errMsg = error?.message || 'Socket connection error';
      console.error('Socket connection error:', errMsg);
      setIsConnected(false);
      consecutiveConnectErrors += 1;
      setSocketDiagnostics((prev) => ({
        ...prev,
        status: 'reconnecting',
        lastError: errMsg,
        lastErrorAt: new Date().toISOString(),
        reconnectAttempts: (prev.reconnectAttempts || 0) + 1,
      }));

      // If handshake rejected due to expired JWT, attempt silent token refresh and update socket.auth
      if (/auth|token|jwt|expired|unauthorized/i.test(errMsg) && !refreshingAuthRef.current) {
        refreshingAuthRef.current = true;
        try {
          const refreshRes = await api.post('/auth/refresh', {});
          const refreshedToken = refreshRes?.data?.token;
          if (refreshedToken) {
            mobileTokenStore.set(refreshedToken);
            consecutiveConnectErrors = 0;
            try {
              window.dispatchEvent(
                new CustomEvent('auth:token-refreshed', {
                  detail: { token: refreshedToken, user: refreshRes.data?.user || null },
                })
              );
            } catch (e) {}
            if (socketRef.current === newSocket) {
              newSocket.auth = { token: refreshedToken };
              newSocket.connect();
              return;
            }
          }
        } catch (refreshErr) {
          // Allow failover below if backend remains unreachable
        } finally {
          refreshingAuthRef.current = false;
        }
      }

      // Avoid bouncing active sessions across Render backends on a single transient blip
      if (consecutiveConnectErrors < 2) {
        return;
      }

      const failedApiUrl = currentSocketUrl + '/api';
      const nextApiUrl = triggerFailover(failedApiUrl);

      if (nextApiUrl !== failedApiUrl) {
        consecutiveConnectErrors = 0;
        const nextSocketUrl = nextApiUrl.replace(/\/api$/, '');
        currentSocketUrl = nextSocketUrl;
        newSocket.io.uri = nextSocketUrl;
        setSocketDiagnostics((prev) => ({
          ...prev,
          backendUrl: nextSocketUrl,
        }));
        if (failoverTimer) clearTimeout(failoverTimer);
        failoverTimer = setTimeout(() => {
          if (socketRef.current === newSocket) newSocket.connect();
        }, 1000);
      }
    });

    const handleFailoverEvent = (e) => {
      const newApiUrl = e.detail;
      const newSocketUrl = newApiUrl.replace(/\/api$/, '');
      if (newSocketUrl !== currentSocketUrl && newSocket) {
        currentSocketUrl = newSocketUrl;
        newSocket.io.uri = newSocketUrl;
        newSocket.disconnect();
        if (failoverTimer) clearTimeout(failoverTimer);
        failoverTimer = setTimeout(() => {
          if (socketRef.current === newSocket) newSocket.connect();
        }, 1000);
      }
    };
    window.addEventListener('backend-failover', handleFailoverEvent);

    newSocket.on('users:online', (users) => {
      const nextPresence = new Map();
      const nextLegacy = new Map();
      if (Array.isArray(users)) {
        users.forEach((u) => {
          const entry = buildPresenceEntry(u);
          if (!entry.userId) return;
          nextPresence.set(entry.userId, entry);
          if (entry.status !== 'offline') {
            nextLegacy.set(entry.userId, true);
          }
        });
      }
      setPresenceMap(nextPresence);
      setOnlineUsersMap(nextLegacy);
      setSocketDiagnostics((prev) => ({ ...prev, presenceCount: nextPresence.size }));
    });

    newSocket.on('user:presence', (data) => {
      applyPresenceUpdate(data);
    });

    newSocket.on('user:online', (data) => {
      applyPresenceUpdate({ ...(data || {}), status: data?.status || 'online' });
    });

    newSocket.on('user:away', (data) => {
      applyPresenceUpdate({ ...(data || {}), status: 'away' });
    });

    newSocket.on('user:back', (data) => {
      applyPresenceUpdate({ ...(data || {}), status: 'online' });
    });

    newSocket.on('user:offline', (data) => {
      const uid = normalizeUserId(data?.userId);
      if (!uid) return;
      setPresenceMap((prev) => {
        const next = new Map(prev);
        const existing = next.get(uid) || {};
        next.set(
          uid,
          buildPresenceEntry({
            ...existing,
            userId: uid,
            status: 'offline',
            lastSeen: data?.lastSeen || new Date().toISOString(),
            activeSessions: 0,
          })
        );
        syncLegacyOnlineMap(next);
        return next;
      });
    });

    setSocket(newSocket);

    return () => {
      if (secondarySyncTimer) clearTimeout(secondarySyncTimer);
      if (failoverTimer) clearTimeout(failoverTimer);
      newSocket.io?.off?.('reconnect_attempt', handleReconnectAttempt);
      newSocket.io?.off?.('reconnect_failed', handleReconnectFailed);
      window.removeEventListener('backend-failover', handleFailoverEvent);
      newSocket.disconnect();
      if (socketRef.current === newSocket) socketRef.current = null;
    };
  }, [user?._id || user?.id, applyPresenceUpdate, syncLegacyOnlineMap]);

  // Synchronize refreshed JWT with live Socket.IO session without dropping active calls
  useEffect(() => {
    const activeToken = token || mobileTokenStore.get();
    if (socketRef.current && activeToken) {
      socketRef.current.auth = { token: activeToken };
      if (socketRef.current.connected) {
        socketRef.current.emit('auth:refresh', { token: activeToken });
      }
    }
  }, [token]);

  // Visibility tracking + periodic presence heartbeat
  useEffect(() => {
    if (socket && user) {
      if (isConnected) socket.emit(document.hidden ? 'user:away' : 'user:back');

      let visibilityTimer = null;
      let lastHiddenAt = document.hidden ? Date.now() : 0;

      const handleVisibilityChange = () => {
        if (!socket.connected) return;
        const hiddenNow = Boolean(document.hidden);
        if (hiddenNow) {
          lastHiddenAt = Date.now();
        }
        if (visibilityTimer) clearTimeout(visibilityTimer);
        visibilityTimer = setTimeout(() => {
          if (!socket.connected) return;
          const isHidden = Boolean(document.hidden);
          socket.emit(isHidden ? 'user:away' : 'user:back');
          if (!isHidden && lastHiddenAt && (Date.now() - lastHiddenAt) > 15000) {
            socket.emit('get:users:online');
          }
        }, 1500);
      };

      const heartbeatInterval = setInterval(() => {
        if (socket.connected) {
          socket.emit('user:heartbeat', { away: Boolean(document.hidden) });
        }
      }, 60000);

      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
        if (visibilityTimer) clearTimeout(visibilityTimer);
        clearInterval(heartbeatInterval);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    }
  }, [socket, user, isConnected]);

  const emitWithAck = useCallback((event, data, timeoutMs = 8000) => {
    return new Promise((resolve, reject) => {
      const s = socketRef.current;
      if (!s || !s.connected) {
        reject(new Error('Socket disconnected'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Acknowledgement timeout'));
        }
      }, timeoutMs);

      s.emit(event, data, (response) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(response);
        }
      });
    });
  }, []);

  const getUserPresence = useCallback((userId, fallbackUser = null) => {
    const uid = normalizeUserId(userId || fallbackUser?._id || fallbackUser?.id);
    const live = uid ? presenceMap.get(uid) : null;
    if (live) return live;
    // Never infer 'online' solely from a stale database timestamp
    if (fallbackUser) {
      return {
        userId: uid,
        userName: fallbackUser.name || null,
        status: 'offline',
        isOnline: false,
        lastSeen: fallbackUser.lastActive || fallbackUser.lastSeen || null,
        activeSessions: 0,
      };
    }
    return {
      userId: uid,
      status: 'offline',
      isOnline: false,
      lastSeen: null,
      activeSessions: 0,
    };
  }, [presenceMap]);

  const value = {
    socket,
    isConnected,
    onlineUsersMap,
    presenceMap,
    getUserPresence,
    socketDiagnostics,
    emitWithAck,
    emit: (event, data) => {
      if (socketRef.current && socketRef.current.connected) {
        socketRef.current.emit(event, data);
      }
    },
    on: (event, callback) => {
      if (socketRef.current) {
        socketRef.current.on(event, callback);
      }
    },
    off: (event, callback) => {
      if (socketRef.current) {
        socketRef.current.off(event, callback);
      }
    }
  };

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  );
};
