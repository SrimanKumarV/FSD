import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Flame } from 'lucide-react';
import { useNotifications } from '../contexts/NotificationContext';
import { useNavigate } from 'react-router-dom';

const ACTIVITY_NOTIFICATION_TYPES = new Set([
  'activity-reminder',
  'activity-milestone',
  'activity-streak-warning',
  'activity-weekly-summary',
  'streak-at-risk',
  'streak-milestone',
  'goal-reminder',
  'goal-completed',
  'weekly-activity-summary',
  'dev-activity-update'
]);

const ACTIVITY_METADATA_CATEGORIES = new Set([
  'activity',
  'streakAlert',
  'milestoneAlert',
  'dailyReminder',
  'goalCompletion',
  'weeklySummary',
  'platformUpdates'
]);

export const isActivityIntelligenceNotification = (notification) => {
  if (!notification) return false;
  if (ACTIVITY_NOTIFICATION_TYPES.has(notification.type)) return true;
  if (ACTIVITY_METADATA_CATEGORIES.has(notification.metadata?.category)) return true;
  if (typeof notification.actionUrl === 'string' && notification.actionUrl.startsWith('/activity')) return true;
  return false;
};

const Notifications = () => {
  const { 
    notifications, 
    unreadCount, 
    markAsRead, 
    markAllAsRead, 
    formatNotificationTime 
  } = useNotifications();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('all');

  const TABS = [
    { id: 'all', label: 'All' },
    { id: 'activity', label: 'Activity Intelligence' },
    { id: 'social', label: 'Social' },
    { id: 'chat', label: 'Chat' },
    { id: 'system', label: 'System' }
  ];

  const matchesTab = (notification, tabId) => {
    if (tabId === 'all') return true;
    switch (tabId) {
      case 'activity':
        return isActivityIntelligenceNotification(notification);
      case 'social':
        return [
          'forum-reply', 'forum-like', 'forum_reply',
          'follow_request', 'follow_accept', 'follow_decline',
          'connection-request', 'connection-accepted', 'profile-view'
        ].includes(notification.type);
      case 'chat':
        return ['message-received', 'chat-message'].includes(notification.type);
      case 'system':
        return [
          'system-announcement', 'admin-approval', 'admin-rejection',
          'account_approved', 'account_rejected', 'role_changed',
          'account_suspended', 'account_unsuspended'
        ].includes(notification.type);
      default:
        return true;
    }
  };

  const tabCounts = useMemo(() => {
    const counts = { all: 0, activity: 0, social: 0, chat: 0, system: 0 };
    (notifications || []).forEach((n) => {
      counts.all += 1;
      if (isActivityIntelligenceNotification(n)) counts.activity += 1;
      if (matchesTab(n, 'social')) counts.social += 1;
      if (matchesTab(n, 'chat')) counts.chat += 1;
      if (matchesTab(n, 'system')) counts.system += 1;
    });
    return counts;
  }, [notifications]);

  const filteredNotifications = (notifications || []).filter((n) => matchesTab(n, activeTab));

  const handleNotificationClick = (notification) => {
    if (!notification.isRead) markAsRead(notification._id);

    if (isActivityIntelligenceNotification(notification)) {
      navigate(notification.actionUrl || '/activity');
      return;
    }

    // Route based on notification type
    switch (notification.type) {
      case 'follow_request':
      case 'follow_accept':
      case 'follow_decline':
      case 'connection-request':
      case 'connection-accepted':
        navigate('/network');
        break;
      case 'forum-reply':
      case 'forum-like':
      case 'forum_reply':
        navigate('/forum');
        break;
      case 'message-received':
      case 'chat-message':
        navigate('/chat');
        break;
      case 'mentorship-request':
      case 'mentorship-accepted':
      case 'mentorship-rejected':
        navigate('/mentorship');
        break;
      case 'job-posted':
        navigate('/jobs');
        break;
      case 'event-reminder':
      case 'event-registration':
        navigate('/events');
        break;
      case 'contest-reminder':
      case 'contest-result':
        navigate('/contests');
        break;
      default:
        if (notification.actionUrl && notification.actionUrl.startsWith('/')) {
          navigate(notification.actionUrl);
        }
        break;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl overflow-x-clip"
      >
        <div className="p-6 border-b border-gray-200/50 dark:border-gray-700/50 flex items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
            <Bell className="w-6 h-6 mr-3 text-primary-600 dark:text-primary-400" />
            All Notifications
          </h1>
          {unreadCount > 0 && (
            <button
              onClick={() => markAllAsRead()}
              className="px-4 py-2 text-sm font-medium text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 dark:text-primary-400 rounded-xl transition-colors flex items-center"
            >
              <Check className="w-4 h-4 mr-2" />
              Mark all as read
            </button>
          )}
        </div>

        {/* Categories Tab Switcher */}
        <div className="px-3 sm:px-6 py-3 border-b border-gray-200/50 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-800/20 min-w-0">
          <div className="flex flex-nowrap items-center gap-2 w-full min-w-0 overflow-x-auto touch-pan-x pb-1 hide-scrollbar">
            {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap flex-shrink-0 transition-all duration-200 flex items-center gap-2 ${
                  activeTab === tab.id
                    ? 'bg-primary-600 text-white shadow-md'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                {tab.id === 'activity' && <Flame className="w-3.5 h-3.5" />}
                <span>{tab.label}</span>
                {tabCounts[tab.id] > 0 && (
                  <span
                    className={`px-1.5 py-0.5 text-[11px] font-bold rounded-full ${
                      activeTab === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {tabCounts[tab.id]}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="p-0">
          {filteredNotifications.length === 0 ? (
            <div className="py-16 text-center flex flex-col items-center">
              <div className="w-16 h-16 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mb-4">
                <Bell className="w-8 h-8 text-gray-500 dark:text-gray-500" />
              </div>
              <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No Notifications Yet</h3>
              <p className="text-gray-500 dark:text-gray-400">When you get notifications, they'll show up here.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-200/50 dark:divide-gray-700/50">
              {filteredNotifications.map((notification) => (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  key={notification._id}
                  className={`p-6 transition-colors cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 ${
                    !notification.isRead ? 'bg-primary-50/30 dark:bg-primary-900/10' : ''
                  }`}
                  onClick={() => handleNotificationClick(notification)}
                >
                  <div className="flex gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <p className={`text-base text-gray-900 dark:text-white ${!notification.isRead ? 'font-bold' : 'font-medium'}`}>
                          {notification.title}
                        </p>
                        <p className="text-sm text-gray-500 whitespace-nowrap ml-4">
                          {formatNotificationTime(notification.createdAt)}
                        </p>
                      </div>
                      <p className={`text-sm text-gray-600 dark:text-gray-300 mt-1 ${!notification.isRead ? 'font-medium' : ''}`}>
                        {notification.content}
                      </p>
                    </div>
                    {!notification.isRead && (
                      <div className="flex-shrink-0 self-center">
                        <span className="w-3 h-3 bg-primary-500 rounded-full inline-block shadow-sm"></span>
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default Notifications;
