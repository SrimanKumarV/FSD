import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import io from 'socket.io-client';
import { useAuth } from './AuthContext';
import { getActiveBackendUrl, triggerFailover, mobileTokenStore } from '../utils/api';

const SocketContext = createContext();

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUsersMap, setOnlineUsersMap] = useState(new Map());
  const { user, token } = useAuth();
  const socketRef = useRef(null);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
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

    newSocket.on('connect', () => {
      setIsConnected(true);
      newSocket.emit('get:users:online');
    });

    newSocket.on('disconnect', () => {
      setIsConnected(false);
    });

    newSocket.on('connect_error', (error) => {
      console.error('Socket connection error:', error.message);
      setIsConnected(false);

      const failedApiUrl = currentSocketUrl + '/api';
      const nextApiUrl = triggerFailover(failedApiUrl);

      if (nextApiUrl !== failedApiUrl) {
        const nextSocketUrl = nextApiUrl.replace(/\/api$/, '');
        currentSocketUrl = nextSocketUrl;
        newSocket.io.uri = nextSocketUrl;
        setTimeout(() => {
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
        setTimeout(() => {
          if (socketRef.current === newSocket) newSocket.connect();
        }, 1000);
      }
    };
    window.addEventListener('backend-failover', handleFailoverEvent);

    newSocket.on('users:online', (users) => {
      const map = new Map();
      if (Array.isArray(users)) {
        users.forEach(u => map.set(u.userId, true));
      }
      setOnlineUsersMap(map);
    });

    newSocket.on('user:online', (data) => {
      if (data?.userId) {
        setOnlineUsersMap(prev => new Map(prev).set(data.userId, true));
      }
    });

    newSocket.on('user:offline', (data) => {
      if (data?.userId) {
        setOnlineUsersMap(prev => {
          const next = new Map(prev);
          next.delete(data.userId);
          return next;
        });
      }
    });

    setSocket(newSocket);

    return () => {
      window.removeEventListener('backend-failover', handleFailoverEvent);
      newSocket.disconnect();
      if (socketRef.current === newSocket) socketRef.current = null;
    };
  }, [user?._id || user?.id]);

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

  // Visibility tracking
  useEffect(() => {
    if (socket && user) {
      if (isConnected) socket.emit('user:back');

      const handleVisibilityChange = () => {
        if (!socket.connected) return;
        socket.emit(document.hidden ? 'user:away' : 'user:back');
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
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

  const value = {
    socket,
    isConnected,
    onlineUsersMap,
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
