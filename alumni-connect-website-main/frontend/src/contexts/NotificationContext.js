import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import { api } from '../utils/api';
import toast from 'react-hot-toast';
import { webPushManager } from '../utils/webPushManager';
import { mobilePushManager } from '../utils/mobilePushManager';
import { toPlainTextPreview } from '../utils/messageFormatting';

const NotificationContext = createContext();

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};

export const NotificationProvider = ({ children }) => {
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();
  const queryClient = useQueryClient();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Auto-sync Web Push and Android FCM endpoints on authentication
  useEffect(() => {
    if (!user?._id) return;

    if (webPushManager.isSupported()) {
      webPushManager.syncSubscription().catch(() => {});
    }

    if (mobilePushManager.isSupported()) {
      mobilePushManager.syncRegistration().catch(() => {});
    }
  }, [user?._id]);

  // Fetch notifications (Socket.IO pushes live updates; polling acts as low-frequency reconciliation)
  const { data: notificationsData, isLoading } = useQuery(
    ['notifications'],
    () => api.get('/notifications?limit=100').then(res => res.data),
    { 
      enabled: !!user,
      refetchInterval: isConnected ? 180000 : 60000,
      staleTime: 60000,
      refetchOnWindowFocus: !isConnected,
      onSuccess: (data) => {
        setNotifications(data.notifications || []);
        setUnreadCount(data.notifications?.filter(n => !n.isRead).length || 0);
      }
    }
  );

  // Mark notification as read
  const markAsReadMutation = useMutation(
    (notificationId) => api.put(`/notifications/${notificationId}/read`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['notifications']);
      }
    }
  );

  // Mark all notifications as read
  const markAllAsReadMutation = useMutation(
    () => api.put('/notifications/read-all'),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['notifications']);
      }
    }
  );

  // Delete notification
  const deleteNotificationMutation = useMutation(
    (notificationId) => api.delete(`/notifications/${notificationId}`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['notifications']);
      }
    }
  );

  // Socket event handlers for real-time notifications
  useEffect(() => {
    if (!socket || !isConnected) return;

    const handleIncomingNotification = (notification) => {
      if (!notification) return;
      const incomingId = notification._id ? String(notification._id) : null;
      let wasAdded = false;

      setNotifications(prev => {
        if (incomingId && prev.some(n => String(n._id) === incomingId)) {
          return prev;
        }
        wasAdded = true;
        return [notification, ...prev];
      });

      if (wasAdded || !incomingId) {
        if (!notification.isRead) {
          setUnreadCount(prev => prev + 1);
        }

        const toastText = toPlainTextPreview(
          notification.message || notification.title || notification.content || 'New notification',
          140
        );
        if (toastText) {
          toast(toastText, {
            icon: getNotificationIcon(notification.type),
            duration: 5000,
            position: 'top-right',
          });
        }
      }
    };

    const handleUpdatedNotification = (updatedNotification) => {
      if (!updatedNotification?._id) return;
      setNotifications(prev =>
        prev.map(n =>
          n._id === updatedNotification._id ? updatedNotification : n
        )
      );

      if (updatedNotification.isRead) {
        setUnreadCount(prev => Math.max(0, prev - 1));
      }
    };

    // Listen on both legacy ('new-notification') and service ('notification:received') channels
    socket.on('new-notification', handleIncomingNotification);
    socket.on('notification:received', handleIncomingNotification);
    socket.on('notification-updated', handleUpdatedNotification);

    return () => {
      socket.off('new-notification', handleIncomingNotification);
      socket.off('notification:received', handleIncomingNotification);
      socket.off('notification-updated', handleUpdatedNotification);
    };
  }, [socket, isConnected]);

  // Helper function to get notification icon
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'success':
        return '✅';
      case 'warning':
        return '⚠️';
      case 'error':
        return '❌';
      case 'info':
        return 'ℹ️';
      default:
        return '🔔';
    }
  };

  // Helper function to get notification color
  const getNotificationColor = (type) => {
    switch (type) {
      case 'success':
        return 'text-green-600 bg-green-50 border-green-200';
      case 'warning':
        return 'text-yellow-600 bg-yellow-50 border-yellow-200';
      case 'error':
        return 'text-red-600 bg-red-50 border-red-200';
      case 'info':
        return 'text-blue-600 bg-blue-50 border-blue-200';
      default:
        return 'text-gray-600 bg-gray-50 border-gray-200';
    }
  };

  // Format notification time
  const formatNotificationTime = (timestamp) => {
    const now = new Date();
    const notificationTime = new Date(timestamp);
    const diffInMinutes = Math.floor((now - notificationTime) / (1000 * 60));
    const diffInHours = Math.floor(diffInMinutes / 60);
    const diffInDays = Math.floor(diffInHours / 24);

    if (diffInMinutes < 1) return 'Just now';
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    if (diffInHours < 24) return `${diffInHours}h ago`;
    if (diffInDays < 7) return `${diffInDays}d ago`;
    
    return notificationTime.toLocaleDateString();
  };

  // Group notifications by date
  const groupNotificationsByDate = (notifications) => {
    const groups = {};
    
    notifications.forEach(notification => {
      const date = new Date(notification.createdAt).toDateString();
      if (!groups[date]) {
        groups[date] = [];
      }
      groups[date].push(notification);
    });

    return Object.entries(groups).map(([date, notifications]) => ({
      date,
      notifications: notifications.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    }));
  };

  const groupedNotifications = groupNotificationsByDate(notifications);

  const value = {
    notifications,
    groupedNotifications,
    unreadCount,
    isLoading,
    markAsRead: markAsReadMutation.mutate,
    markAllAsRead: markAllAsReadMutation.mutate,
    deleteNotification: deleteNotificationMutation.mutate,
    getNotificationColor,
    formatNotificationTime,
    isMarkingAsRead: markAsReadMutation.isLoading,
    isMarkingAllAsRead: markAllAsReadMutation.isLoading,
    isDeleting: deleteNotificationMutation.isLoading
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};
