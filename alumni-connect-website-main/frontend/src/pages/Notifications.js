import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Flame } from 'lucide-react';
import { useNotifications } from '../contexts/NotificationContext';
import { useNavigate } from 'react-router-dom';

import NotificationCard, { getNotificationPresentation } from '../components/notifications/NotificationCard';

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

const formatCountBadge = (count) => (count > 99 ? '99+' : String(count));

const Notifications = () => {
  const { 
    notifications, 
    unreadCount, 
    isLoading = false,
    markAsRead, 
    markAllAsRead, 
    formatNotificationTime 
  } = useNotifications();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('all');
  const tablistRef = useRef(null);
  const [tabScrollState, setTabScrollState] = useState({ canLeft: false, canRight: false });

  const updateTabScrollState = useCallback(() => {
    const el = tablistRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setTabScrollState((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }
    );
  }, []);

  useEffect(() => {
    updateTabScrollState();
    const el = tablistRef.current;
    if (!el) return undefined;
    el.addEventListener('scroll', updateTabScrollState, { passive: true });
    window.addEventListener('resize', updateTabScrollState);
    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateTabScrollState);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', updateTabScrollState);
      window.removeEventListener('resize', updateTabScrollState);
      if (ro) ro.disconnect();
    };
  }, [updateTabScrollState, notifications]);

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
          'connection-request', 'connection-accepted', 'profile-view',
          'mentorship-request', 'mentorship-accepted', 'mentorship-rejected'
        ].includes(notification.type);
      case 'chat':
        return ['message-received', 'chat-message'].includes(notification.type)
          || Boolean(notification.relatedData?.callId || notification.relatedData?.data?.callId);
      case 'system':
        return [
          'system-announcement', 'admin-approval', 'admin-rejection',
          'account_approved', 'account_rejected', 'role_changed',
          'account_suspended', 'account_unsuspended', 'security-alert'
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
  const activeTabLabel = TABS.find((t) => t.id === activeTab)?.label || 'All';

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
      case 'job-referral':
      case 'job-alert':
        navigate(notification.actionUrl && notification.actionUrl.startsWith('/') ? notification.actionUrl : '/jobs');
        break;
      case 'event-reminder':
      case 'event-registration':
        navigate(notification.actionUrl && notification.actionUrl.startsWith('/') ? notification.actionUrl : '/events');
        break;
      case 'contest-reminder':
      case 'contest-result':
        navigate(notification.actionUrl && notification.actionUrl.startsWith('/') ? notification.actionUrl : '/contests');
        break;
      default: {
        if (notification.actionUrl && notification.actionUrl.startsWith('/')) {
          navigate(notification.actionUrl);
        } else {
          const meta = getNotificationPresentation(notification);
          if (meta.defaultRoute && meta.defaultRoute.startsWith('/')) {
            navigate(meta.defaultRoute);
          }
        }
        break;
      }
    }
  };

  const tabFadeMask = tabScrollState.canLeft && tabScrollState.canRight
    ? 'linear-gradient(to right, transparent, black 22px, black calc(100% - 22px), transparent)'
    : tabScrollState.canRight
      ? 'linear-gradient(to right, black 0%, black calc(100% - 28px), transparent)'
      : tabScrollState.canLeft
        ? 'linear-gradient(to right, transparent, black 28px, black 100%)'
        : 'none';

  return (
    <div className="alumnex-notifications-page w-full max-w-4xl min-w-0 mx-auto space-y-4 sm:space-y-6 px-2.5 sm:px-6 lg:px-8 pb-6 sm:pb-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="alumnex-notifications-card glass-card rounded-2xl w-full max-w-full min-w-0 overflow-hidden"
      >
        <div className="px-3.5 py-3.5 sm:p-6 border-b border-gray-200/50 dark:border-gray-700/50 flex flex-wrap items-center justify-between gap-2 min-w-0">
          <h1 className="text-[17px] leading-tight sm:text-xl font-bold text-gray-900 dark:text-white flex items-center min-w-0">
            <Bell className="w-5 h-5 sm:w-6 sm:h-6 mr-2 sm:mr-3 flex-shrink-0 text-primary-600 dark:text-primary-400" />
            <span className="truncate">All Notifications</span>
          </h1>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markAllAsRead()}
              className="min-h-[36px] px-2.5 py-1.5 sm:px-4 sm:py-2 text-[12px] sm:text-sm font-semibold text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 dark:text-primary-400 rounded-xl transition-colors inline-flex items-center flex-shrink-0 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 mr-1 sm:mr-2 flex-shrink-0" />
              Mark all as read
            </button>
          )}
        </div>

        {/* Categories Tab Switcher (horizontally scrollable with adaptive scroll fades on mobile) */}
        <div className="w-full max-w-full min-w-0 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-gray-200/50 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-800/20 overflow-hidden">
          <div
            ref={tablistRef}
            role="tablist"
            aria-label="Notification categories"
            style={{
              WebkitMaskImage: tabFadeMask,
              maskImage: tabFadeMask
            }}
            className="alumnex-horizontal-tabs flex flex-nowrap items-center gap-1.5 sm:gap-2 w-full max-w-full min-w-0 pb-1.5"
          >
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={(e) => {
                  setActiveTab(tab.id);
                  e.currentTarget?.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }}
                className={`min-h-[36px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[12.5px] sm:text-sm font-medium whitespace-nowrap flex-shrink-0 transition-all duration-200 inline-flex items-center gap-1.5 sm:gap-2 ${
                  activeTab === tab.id
                    ? 'bg-primary-600 text-white shadow-md'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                {tab.id === 'activity' && <Flame className="w-3.5 h-3.5 flex-shrink-0" />}
                <span>{tab.label}</span>
                {tabCounts[tab.id] > 0 && (
                  <span
                    className={`px-1.5 py-0.5 text-[10.5px] sm:text-[11px] leading-none font-bold rounded-full ${
                      activeTab === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {formatCountBadge(tabCounts[tab.id])}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="p-0 w-full max-w-full min-w-0">
          {isLoading && (!notifications || notifications.length === 0) ? (
            <div className="divide-y divide-gray-200/50 dark:divide-gray-700/50 w-full max-w-full min-w-0" aria-busy="true" aria-label="Loading notifications">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="p-3.5 sm:p-5 flex items-start gap-3 sm:gap-4 animate-pulse">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gray-200/80 dark:bg-gray-700/60 flex-shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-4 w-20 rounded-full bg-gray-200/80 dark:bg-gray-700/60" />
                      <div className="h-3 w-12 rounded bg-gray-200/80 dark:bg-gray-700/60" />
                    </div>
                    <div className="h-4 w-3/4 rounded bg-gray-200/80 dark:bg-gray-700/60" />
                    <div className="h-3.5 w-full rounded bg-gray-200/70 dark:bg-gray-700/50" />
                    <div className="h-3.5 w-2/3 rounded bg-gray-200/70 dark:bg-gray-700/50" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredNotifications.length === 0 ? (
            <div className="py-12 sm:py-16 px-4 text-center flex flex-col items-center">
              <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mb-4">
                <Bell className="w-7 h-7 sm:w-8 sm:h-8 text-gray-500 dark:text-gray-400" />
              </div>
              <h3 className="text-[16px] sm:text-lg font-semibold text-gray-900 dark:text-white mb-1.5">
                {activeTab === 'all' ? 'No Notifications Yet' : `No ${activeTabLabel} Notifications`}
              </h3>
              <p className="text-[13px] sm:text-sm text-gray-500 dark:text-gray-400 max-w-xs">
                {activeTab === 'all'
                  ? "When you get notifications, they'll show up here."
                  : `You don't have any notifications in ${activeTabLabel} right now.`}
              </p>
              {activeTab !== 'all' && tabCounts.all > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className="mt-4 min-h-[38px] px-4 py-2 rounded-xl text-[13px] sm:text-sm font-semibold text-primary-700 dark:text-primary-300 bg-primary-500/10 hover:bg-primary-500/20 transition-colors"
                >
                  View all notifications
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-gray-200/50 dark:divide-gray-700/50 w-full max-w-full min-w-0">
              {filteredNotifications.map((notification) => (
                <NotificationCard
                  key={notification._id}
                  notification={notification}
                  formattedTime={formatNotificationTime(notification.createdAt)}
                  onClick={handleNotificationClick}
                  onActionClick={handleNotificationClick}
                />
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default Notifications;
