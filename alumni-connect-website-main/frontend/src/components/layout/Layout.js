import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Home,
  User,
  Users,
  Briefcase,
  Calendar,
  LogOut,
  Bell,
  ChevronDown,
  ChevronUp,
  Globe,
  Activity,
  Trophy,
  Settings,
  Check,
  LifeBuoy,
  MessageSquare,
  MessageCircle,
  Megaphone,
  FileSearch,
  Building2,
  Sparkles,
  Terminal,
  Compass,
  Layers,
  GitMerge,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useNotifications } from '../../contexts/NotificationContext';
import MobileBottomNav from './MobileBottomNav';
import UserAvatar from '../UserAvatar';
import CommandPalette from './CommandPalette';
import PageWrapper from './PageWrapper';

import StitchLayout from './stitch/StitchLayout';

const Layout = ({ children }) => {
  const { theme } = useTheme();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, isAdmin } = useAuth();
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    formatNotificationTime
  } = useNotifications();

  const isUserAdmin = isAdmin();
  const supportGroupTitle = isUserAdmin ? 'Support & Admin' : 'Support and Settings';

  const [expandedGroups, setExpandedGroups] = useState({
    'Main': true,
    'Connect': true,
    'Career': false,
    'Build': false,
    'Develop': false,
    'Support & Admin': true,
    'Support and Settings': true
  });

  const toggleGroup = (title) => {
    if (isSidebarCollapsed) setIsSidebarCollapsed(false);
    setExpandedGroups(prev => ({
      ...prev,
      [title]: !prev[title]
    }));
  };

  const isProfileIncomplete = user && (user.role === 'student' || user.role === 'alumni') && !user.department;

  useEffect(() => {
    if (isProfileIncomplete && location.pathname !== '/profile') {
      navigate('/profile', { replace: true });
    }
  }, [isProfileIncomplete, location.pathname, navigate]);

  const navigationGroups = [
    {
      title: 'Main',
      items: [
        { name: 'Dashboard', href: '/dashboard', icon: Home },
        { name: 'Profile', href: '/profile', icon: User },
      ]
    },
    {
      title: 'Connect',
      items: [
        { name: 'Network', href: '/network', icon: Globe },
        { name: 'Mentorship', href: '/mentorship', icon: Users },
        { name: 'Chat', href: '/chat', icon: MessageCircle },
        { name: 'Forum', href: '/forum', icon: MessageSquare },
        { name: 'Startups & Businesses', href: '/businesses', icon: Building2 },
      ]
    },
    {
      title: 'Career',
      items: [
        { name: 'Jobs', href: '/jobs', icon: Briefcase },
        { name: 'Career Board', href: '/career-board', icon: Compass },
        { name: 'AI Resume Analyzer', href: '/resume', icon: FileSearch },
        { name: 'Events', href: '/events', icon: Calendar },
        { name: 'Calendar', href: '/calendar', icon: Calendar },
      ]
    },
    {
      title: 'Build',
      items: [
        { name: 'Projects', href: '/projects', icon: Layers },
        { name: 'Collaboration', href: '/project-collaboration', icon: GitMerge },
        { name: 'Tech Hub', href: '/tech-hub', icon: Terminal },
      ]
    },
    {
      title: 'Develop',
      items: [
        { name: 'DevPulse', href: '/devpulse', icon: Activity },
        { name: 'Activity Hub', href: '/activity', icon: Sparkles },
        { name: 'Leaderboard', href: '/leaderboard', icon: Trophy },
      ]
    },
    {
      title: supportGroupTitle,
      items: [
        { name: 'Feedback', href: '/feedback', icon: Megaphone },
        { name: 'Help Centre', href: '/help-centre', icon: LifeBuoy },
        { name: 'Settings', href: '/settings', icon: Settings },
        ...(isUserAdmin ? [
          { name: 'Admin Portal', href: '/admin', icon: ShieldCheck },
          { name: 'Admin Hub', href: '/admin-dashboard', icon: ShieldAlert }
        ] : [])
      ]
    }
  ];

  // Auto-expand the navigation group containing the active route
  useEffect(() => {
    const activeGroup = navigationGroups.find(group =>
      group.items.some(item => item.href === location.pathname)
    );
    if (activeGroup) {
      setExpandedGroups(prev => (
        prev[activeGroup.title] ? prev : { ...prev, [activeGroup.title]: true }
      ));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, isUserAdmin]);

  const handleLogout = () => {
    setUserMenuOpen(false);
    setSidebarOpen(false);
    logout();
    navigate('/');
  };

  const isActiveRoute = (href) => {
    return location.pathname === href;
  };

  const handleNotificationClick = (notification) => {
    if (!notification.isRead) markAsRead(notification._id);

    setNotificationsOpen(false);
    setSidebarOpen(false);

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
      case 'activity-reminder':
      case 'activity-milestone':
      case 'activity-streak-warning':
      case 'activity-weekly-summary':
        navigate('/activity');
        break;
      default:
        break;
    }
  };

  if (theme === 'stitch') {
    return <StitchLayout>{children}</StitchLayout>;
  }

  const renderNavGroups = (collapsed = false, onItemNavigate = null) => (
    <div className="space-y-4">
      {navigationGroups.map((group) => (
        <div key={group.title} className="mb-1">
          {!collapsed ? (
            <button
              type="button"
              onClick={() => toggleGroup(group.title)}
              className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider hover:text-primary-500 transition-colors"
            >
              <span className="truncate text-left">{group.title}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${
                  expandedGroups[group.title] ? 'rotate-180' : ''
                }`}
              />
            </button>
          ) : (
            <div
              className="h-5 flex items-center justify-center cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md mb-1"
              onClick={() => toggleGroup(group.title)}
              title={group.title}
            >
              <div className="w-1.5 h-1.5 bg-gray-400/70 rounded-full" />
            </div>
          )}
          <AnimatePresence>
            {(expandedGroups[group.title] || collapsed) && (
              <motion.div
                initial={!collapsed ? { height: 0, opacity: 0 } : false}
                animate={!collapsed ? { height: 'auto', opacity: 1 } : false}
                exit={!collapsed ? { height: 0, opacity: 0 } : false}
                className="overflow-hidden space-y-0.5 mt-1"
              >
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActiveRoute(item.href);
                  return (
                    <Link
                      key={item.name}
                      to={item.href}
                      onClick={() => {
                        if (onItemNavigate) onItemNavigate();
                      }}
                      title={collapsed ? item.name : ''}
                      className={`relative group flex items-center py-2 text-sm font-medium rounded-xl transition-all duration-200 overflow-hidden ${
                        active
                          ? 'bg-primary-100/80 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 shadow-sm'
                          : 'text-gray-700 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-primary-600 dark:hover:text-primary-400'
                      } ${collapsed ? 'justify-center px-0 mx-1.5' : 'px-3'}`}
                    >
                      <div
                        className={`absolute left-0 top-1.5 bottom-1.5 w-1 bg-primary-500 rounded-r-md transition-all duration-300 ${
                          active
                            ? 'opacity-100 translate-x-0'
                            : 'opacity-0 -translate-x-full group-hover:opacity-100 group-hover:translate-x-0'
                        }`}
                      />
                      <Icon className={`${collapsed ? '' : 'mr-3'} h-[18px] w-[18px] flex-shrink-0 relative z-10`} />
                      {!collapsed && <span className="truncate relative z-10">{item.name}</span>}
                    </Link>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );

  const renderNotificationsList = () => (
    <>
      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Notifications</h3>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllAsRead()}
            className="text-xs text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 flex items-center"
          >
            <Check className="w-3 h-3 mr-1" />
            Mark all read
          </button>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto custom-scrollbar">
        {!notifications || notifications.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-gray-500 dark:text-gray-400 flex flex-col items-center">
            <Bell className="w-7 h-7 mb-2 text-gray-300 dark:text-gray-600" />
            No new notifications
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700/60">
            {notifications.map((notification) => (
              <div
                key={notification._id}
                className={`px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors cursor-pointer ${
                  !notification.isRead ? 'bg-primary-50/50 dark:bg-primary-900/10' : ''
                }`}
                onClick={() => handleNotificationClick(notification)}
              >
                <div className="flex gap-3">
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm text-gray-900 dark:text-white ${
                        !notification.isRead ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {notification.title}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mt-1">
                      {notification.content}
                    </p>
                    <p className="text-[11px] text-gray-400 mt-1">
                      {formatNotificationTime(notification.createdAt)}
                    </p>
                  </div>
                  {!notification.isRead && (
                    <div className="flex-shrink-0 self-center">
                      <span className="w-2 h-2 bg-primary-500 rounded-full inline-block" />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-700 text-center">
        <button
          type="button"
          className="text-xs text-primary-600 hover:text-primary-700 dark:text-primary-400 font-medium"
          onClick={() => {
            setNotificationsOpen(false);
            setSidebarOpen(false);
            navigate('/notifications');
          }}
        >
          View all notifications
        </button>
      </div>
    </>
  );

  const renderUserMenuLinks = (onClose) => (
    <>
      <Link
        to="/profile"
        className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-700/50 transition-colors"
        onClick={onClose}
      >
        <User className="w-4 h-4" />
        <span>View / Edit Profile</span>
      </Link>
      <Link
        to="/settings"
        className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-700/50 transition-colors"
        onClick={onClose}
      >
        <Settings className="w-4 h-4" />
        <span>Settings</span>
      </Link>
      <Link
        to="/notifications"
        className="flex items-center justify-between px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-700/50 transition-colors"
        onClick={onClose}
      >
        <span className="flex items-center gap-2.5">
          <Bell className="w-4 h-4" />
          <span>Notifications</span>
        </span>
        {unreadCount > 0 && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-500 text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </Link>
      <Link
        to="/feedback"
        className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-700/50 transition-colors"
        onClick={onClose}
      >
        <Megaphone className="w-4 h-4" />
        <span>Feedback</span>
      </Link>
      <Link
        to="/help-centre"
        className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-700/50 transition-colors"
        onClick={onClose}
      >
        <LifeBuoy className="w-4 h-4" />
        <span>Help Centre</span>
      </Link>
      <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
      <button
        type="button"
        onClick={handleLogout}
        className="flex items-center gap-2.5 w-full text-left px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors font-medium"
      >
        <LogOut className="w-4 h-4" />
        <span>Sign out</span>
      </button>
    </>
  );

  return (
    <div className={location.pathname === '/chat' ? 'h-dvh overflow-hidden flex flex-col min-w-0' : 'min-h-screen flex flex-col w-full'}>
      <CommandPalette />

      {/* Mobile portrait sidebar overlay */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="alumnex-mobile-only fixed inset-0 z-40"
            onClick={() => {
              setSidebarOpen(false);
              setUserMenuOpen(false);
              setNotificationsOpen(false);
            }}
          >
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-xs" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile portrait slide-out navigation drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'tween', duration: 0.25 }}
            style={{
              paddingTop: 'var(--alumnex-safe-top, 0px)',
              paddingBottom: 'var(--alumnex-safe-bottom, 0px)'
            }}
            className="alumnex-mobile-only fixed inset-y-0 left-0 z-50 w-[min(18rem,84vw)] glass-card shadow-2xl border-r-0 rounded-none rounded-r-3xl flex flex-col overflow-hidden"
          >
            {/* Mobile Drawer Header */}
            <div className="flex items-center justify-between h-16 px-4 border-b border-gray-200/30 dark:border-gray-700/30 flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img loading="lazy" src="/logo.png" alt="Logo" className="w-8 h-8 rounded-full shadow-sm flex-shrink-0" />
                <h1 className="text-lg font-bold bg-gradient-to-r from-primary-600 to-alumni-600 bg-clip-text text-transparent truncate">
                  Alumnex Connect
                </h1>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={() => {
                    setNotificationsOpen(prev => !prev);
                    setUserMenuOpen(false);
                  }}
                  className="relative p-2 text-gray-500 hover:text-primary-500 hover:bg-gray-100/60 dark:hover:bg-gray-800/60 rounded-xl transition-colors"
                >
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 block h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setSidebarOpen(false)}
                  className="p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 rounded-xl transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Mobile Inline Notifications Panel (when Bell tapped) */}
            <AnimatePresence>
              {notificationsOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-gray-200/40 dark:border-gray-700/40 bg-white/95 dark:bg-gray-800/95 flex-shrink-0"
                >
                  {renderNotificationsList()}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Mobile Scrollable Nav Groups */}
            <nav className="flex-1 px-3 py-4 overflow-y-auto custom-scrollbar">
              {renderNavGroups(false, () => {
                setSidebarOpen(false);
                setUserMenuOpen(false);
                setNotificationsOpen(false);
              })}
            </nav>

            {/* Mobile Drawer Footer — Profile Picture & Name LAST after Support and Settings */}
            <div className="border-t border-gray-200/40 dark:border-gray-700/40 p-3 flex-shrink-0">
              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden mb-2 rounded-2xl bg-white/95 dark:bg-gray-800/95 border border-gray-200/70 dark:border-gray-700/70 py-1.5 shadow-lg"
                  >
                    {renderUserMenuLinks(() => {
                      setUserMenuOpen(false);
                      setSidebarOpen(false);
                    })}
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(prev => !prev);
                  setNotificationsOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2.5 p-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar src={user?.photo} name={user?.name} className="w-9 h-9 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate notranslate">
                      {user?.name || 'User'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 capitalize truncate font-medium">
                      {user?.role || 'Member'}
                    </p>
                  </div>
                </div>
                <ChevronUp
                  className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform duration-200 ${
                    userMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Desktop & Landscape Left Navigation Sidebar (no top navigation bar) */}
      <aside
        aria-label="Primary Navigation"
        className={`alumnex-sidebar-desktop ${isSidebarCollapsed ? 'is-collapsed' : ''}`}
      >
        <div className="flex flex-col flex-grow min-h-0 glass-card border-none rounded-3xl shadow-xl overflow-hidden">
          {/* Sidebar Brand Header + Notifications Bell */}
          <div
            className={`alumnex-sidebar-header flex items-center h-16 flex-shrink-0 ${
              isSidebarCollapsed ? 'justify-center px-2 flex-col gap-1 py-2 h-auto' : 'justify-between px-4'
            } border-b border-gray-200/30 dark:border-gray-700/30`}
          >
            <div
              className="flex items-center gap-2.5 cursor-pointer select-none min-w-0"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              title="Toggle Sidebar"
            >
              <img loading="lazy" src="/logo.png" alt="Logo" className="w-8 h-8 rounded-full shadow-sm flex-shrink-0" />
              {!isSidebarCollapsed && (
                <h1 className="text-base xl:text-lg font-bold bg-gradient-to-r from-primary-600 to-alumni-600 bg-clip-text text-transparent whitespace-nowrap overflow-hidden text-ellipsis">
                  Alumnex Connect
                </h1>
              )}
            </div>

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => {
                setNotificationsOpen(prev => !prev);
                setUserMenuOpen(false);
              }}
              title="Notifications"
              className="relative p-1.5 text-gray-500 hover:text-primary-500 dark:text-gray-400 dark:hover:text-primary-400 hover:bg-gray-100/60 dark:hover:bg-gray-800/60 rounded-xl transition-colors flex-shrink-0"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 block h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
              )}
            </button>
          </div>

          {/* Scrollable All-Navigations List */}
          <nav className="alumnex-sidebar-nav flex-1 px-2.5 py-3 overflow-y-auto custom-scrollbar overflow-x-hidden">
            {renderNavGroups(isSidebarCollapsed)}
          </nav>

          {/* Left Sidebar Footer — Profile Picture & Name LAST after Support and Settings */}
          <div className="alumnex-sidebar-footer border-t border-gray-200/30 dark:border-gray-700/30 p-2.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(prev => !prev);
                setNotificationsOpen(false);
              }}
              title={isSidebarCollapsed ? `${user?.name || 'Profile'} (${user?.role || 'Member'})` : 'Account Menu'}
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'justify-center p-1.5' : 'justify-between gap-2.5 p-2'
              } rounded-2xl hover:bg-black/5 dark:hover:bg-white/5 transition-all duration-200 text-left`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar src={user?.photo} name={user?.name} className="w-9 h-9 flex-shrink-0" />
                {!isSidebarCollapsed && (
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate notranslate">
                      {user?.name || 'User'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 capitalize truncate font-medium">
                      {user?.role || 'Member'}
                    </p>
                  </div>
                )}
              </div>
              {!isSidebarCollapsed && (
                <ChevronUp
                  className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform duration-200 ${
                    userMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Desktop & Landscape Fixed Popovers (rendered outside sidebar overflow-hidden) */}
      <AnimatePresence>
        {notificationsOpen && !sidebarOpen && (
          <motion.div
            initial={{ opacity: 0, x: -8, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -8, scale: 0.96 }}
            className={`fixed top-4 z-50 w-80 sm:w-96 max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-gray-800 shadow-2xl border border-gray-200 dark:border-gray-700 py-2 rounded-2xl ${
              isSidebarCollapsed ? 'left-24' : 'left-60 lg:left-[16.5rem]'
            }`}
          >
            {renderNotificationsList()}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {userMenuOpen && !sidebarOpen && (
          <motion.div
            initial={{ opacity: 0, x: -8, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -8, scale: 0.96 }}
            className={`fixed bottom-4 z-50 w-56 bg-white dark:bg-gray-800 shadow-2xl border border-gray-200 dark:border-gray-700 py-2 rounded-2xl ${
              isSidebarCollapsed ? 'left-24' : 'left-60 lg:left-[16.5rem]'
            }`}
          >
            {renderUserMenuLinks(() => setTimeout(() => setUserMenuOpen(false), 120))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell (no top navigation bar) */}
      <div className={`alumnex-main-shell flex-1 flex flex-col min-h-0 ${isSidebarCollapsed ? 'is-collapsed' : ''}`}>
        <main
          className={
            location.pathname === '/chat'
              ? 'alumnex-chat-body overflow-hidden flex flex-col flex-1 min-h-0 min-w-0'
              : 'alumnex-main-body flex flex-col flex-1 w-full overflow-x-hidden'
          }
        >
          <div
            className={
              location.pathname === '/chat'
                ? 'alumnex-chat-card w-full glass-card border-none overflow-hidden flex-1 flex flex-col min-h-0 min-w-0'
                : 'w-full flex-1 flex flex-col'
            }
          >
            {isProfileIncomplete && location.pathname === '/profile' && (
              <div className="bg-amber-100 border-l-4 border-amber-500 text-amber-700 p-4 mb-4 rounded-r shadow-sm flex items-center">
                <ShieldAlert className="w-6 h-6 mr-3 shrink-0" />
                <p className="font-medium text-sm sm:text-base">
                  Action Required: Please update your profile by selecting your Department to access other features of the platform.
                </p>
              </div>
            )}
            <AnimatePresence mode="wait">
              <PageWrapper key={location.pathname} className="flex-1 flex flex-col min-h-0 min-w-0">
                {children}
              </PageWrapper>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Rescaled Mobile Portrait Bottom Pill Nav */}
      <MobileBottomNav
        onMenuClick={() => setSidebarOpen(true)}
        unreadChatCount={0}
        unreadNotificationCount={unreadCount}
      />

      {/* Click outside to close desktop popovers */}
      {(userMenuOpen || notificationsOpen) && !sidebarOpen && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setUserMenuOpen(false);
            setNotificationsOpen(false);
          }}
        />
      )}
    </div>
  );
};

export default Layout;
