import React, { useState, useEffect, useRef } from 'react';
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
import { getNotificationPresentation } from '../notifications/NotificationCard';
import { toPlainTextPreview } from '../../utils/messageFormatting';

import StitchLayout from './stitch/StitchLayout';

const Layout = ({ children }) => {
  const { theme } = useTheme();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const desktopUserMenuRef = useRef(null);
  const floatingNotifRef = useRef(null);

  const location = useLocation();
  const isDashboard = location.pathname === '/dashboard';
  const navigate = useNavigate();
  const { user, logout, isAdmin } = useAuth();
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    formatNotificationTime
  } = useNotifications();

  // Close menus cleanly on navigation
  useEffect(() => {
    setUserMenuOpen(false);
    setNotificationsOpen(false);
    setSidebarOpen(false);
  }, [location.pathname]);

  // Close popovers and mobile drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
        setNotificationsOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Ensure mobile drawer closes automatically when switching to desktop or landscape shell
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia('(min-width: 1024px), (orientation: landscape) and (min-width: 560px)');
    const handleViewportChange = (event) => {
      if (event.matches) {
        setSidebarOpen(false);
      }
    };
    if (mediaQuery.matches) {
      setSidebarOpen(false);
    }
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleViewportChange);
      return () => mediaQuery.removeEventListener('change', handleViewportChange);
    }
    mediaQuery.addListener(handleViewportChange);
    return () => mediaQuery.removeListener(handleViewportChange);
  }, []);

  // Close popovers when clicking anywhere outside their container/trigger
  useEffect(() => {
    if (!userMenuOpen && !notificationsOpen) return undefined;
    const handleOutsideClick = (event) => {
      const target = event.target;
      if (userMenuOpen && !sidebarOpen && desktopUserMenuRef.current && !desktopUserMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (notificationsOpen && floatingNotifRef.current && !floatingNotifRef.current.contains(target)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [userMenuOpen, notificationsOpen, sidebarOpen]);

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
      group.items.some(item =>
        item.href === location.pathname ||
        (item.href === '/events' && location.pathname === '/calendar')
      )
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
    if (href === '/events') {
      return location.pathname === '/events' || location.pathname === '/calendar';
    }
    if (href === '/project-collaboration') {
      return location.pathname === '/project-collaboration' || location.pathname.startsWith('/project-collaboration/');
    }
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
                        className={`relative flex items-center transition-all duration-200`}
                      >
                        {active && (
                          <motion.div
                            layoutId={collapsed ? 'desktop-nav-active-bar-collapsed' : 'desktop-nav-active-bar'}
                            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                            className="absolute -left-3 top-1 bottom-1 w-1 bg-primary-500 rounded-r-md"
                          />
                        )}
                      </div>
                      <Icon className={`${collapsed ? '' : 'mr-3'} h-[18px] w-[18px] flex-shrink-0 relative z-10 transition-transform duration-200 group-hover:translate-x-0.5`} />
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
            {notifications.map((notification) => {
              const meta = getNotificationPresentation(notification);
              const TypeIcon = meta.Icon;
              const previewText = toPlainTextPreview(notification.content || notification.message || '', 160);
              const safeTitle = toPlainTextPreview(notification.title || meta.label, 90);
              return (
                <div
                  key={notification._id}
                  className={`px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors cursor-pointer ${
                    !notification.isRead ? 'bg-primary-50/50 dark:bg-primary-900/10' : ''
                  }`}
                  onClick={() => handleNotificationClick(notification)}
                >
                  <div className="flex gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${meta.iconBg}`}>
                      <TypeIcon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-gray-400 ml-auto whitespace-nowrap">
                          {formatNotificationTime(notification.createdAt)}
                        </span>
                      </div>
                      <p
                        className={`text-sm text-gray-900 dark:text-white truncate ${
                          !notification.isRead ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {safeTitle}
                      </p>
                      {previewText && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mt-0.5 break-words">
                          {previewText}
                        </p>
                      )}
                    </div>
                    {!notification.isRead && (
                      <div className="flex-shrink-0 self-center">
                        <span className="w-2 h-2 bg-primary-500 rounded-full inline-block" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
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

  const renderUserMenuLinks = (onClose, mobile = false) => {
    const itemPadding = mobile ? 'px-3.5 py-2.5 min-h-[42px]' : 'px-3.5 py-2';
    return (
      <>
        <div className="px-3.5 py-2.5 border-b border-gray-100 dark:border-gray-800 flex items-center gap-2.5">
          <UserAvatar src={user?.photo} name={user?.name} className="w-8 h-8 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-900 dark:text-white truncate notranslate">
              {user?.name || 'User'}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate capitalize">
              {user?.email || user?.role || 'Member'}
            </p>
          </div>
        </div>
        <div className="py-1">
          <Link
            to="/profile"
            role="menuitem"
            className={`flex items-center gap-2.5 ${itemPadding} text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/80 active:scale-[0.99] transition-colors rounded-xl mx-1`}
            onClick={onClose}
          >
            <User className="w-4 h-4 flex-shrink-0" />
            <span>View / Edit Profile</span>
          </Link>
          <Link
            to="/settings"
            role="menuitem"
            className={`flex items-center gap-2.5 ${itemPadding} text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/80 active:scale-[0.99] transition-colors rounded-xl mx-1`}
            onClick={onClose}
          >
            <Settings className="w-4 h-4 flex-shrink-0" />
            <span>Settings</span>
          </Link>
          <Link
            to="/notifications"
            role="menuitem"
            className={`flex items-center justify-between ${itemPadding} text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/80 active:scale-[0.99] transition-colors rounded-xl mx-1`}
            onClick={onClose}
          >
            <span className="flex items-center gap-2.5">
              <Bell className="w-4 h-4 flex-shrink-0" />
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
            role="menuitem"
            className={`flex items-center gap-2.5 ${itemPadding} text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/80 active:scale-[0.99] transition-colors rounded-xl mx-1`}
            onClick={onClose}
          >
            <Megaphone className="w-4 h-4 flex-shrink-0" />
            <span>Feedback</span>
          </Link>
          <Link
            to="/help-centre"
            role="menuitem"
            className={`flex items-center gap-2.5 ${itemPadding} text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100/80 dark:hover:bg-gray-800/80 active:scale-[0.99] transition-colors rounded-xl mx-1`}
            onClick={onClose}
          >
            <LifeBuoy className="w-4 h-4 flex-shrink-0" />
            <span>Help Centre</span>
          </Link>
        </div>
        <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
        <button
          type="button"
          role="menuitem"
          onClick={handleLogout}
          className={`flex items-center gap-2.5 w-[calc(100%-0.5rem)] text-left ${itemPadding} text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 active:scale-[0.99] transition-colors font-medium rounded-xl mx-1`}
        >
          <LogOut className="w-4 h-4 flex-shrink-0" />
          <span>Sign out</span>
        </button>
      </>
    );
  };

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
            <div className="flex items-center justify-between h-16 px-3 border-b border-gray-200/30 dark:border-gray-700/30 flex-shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <img loading="lazy" src="/logo.png" alt="Logo" className="w-8 h-8 rounded-full shadow-sm flex-shrink-0" />
                <h1 className="text-[18px] font-extrabold tracking-tight bg-gradient-to-r from-primary-600 to-alumni-600 bg-clip-text text-transparent whitespace-nowrap alumnex-brand-wordmark">
                  Alumnex Connect
                </h1>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setSidebarOpen(false)}
                className="p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 rounded-xl transition-colors flex-shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mobile Scrollable Nav Groups */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <nav className="flex-1 min-h-0 px-3 py-4 overflow-y-auto custom-scrollbar">
                {renderNavGroups(false, () => {
                  setSidebarOpen(false);
                  setUserMenuOpen(false);
                  setNotificationsOpen(false);
                })}
              </nav>
              {userMenuOpen && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 z-10 bg-gray-900/20 dark:bg-black/40 backdrop-blur-[1px]"
                  onClick={() => setUserMenuOpen(false)}
                />
              )}
            </div>

            {/* Mobile Drawer Footer — Profile Picture & Name LAST after Support and Settings */}
            <div className="relative z-20 border-t border-gray-200/40 dark:border-gray-700/40 p-3 flex-shrink-0">
              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Account menu"
                    initial={{ opacity: 0, y: 10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute bottom-full left-3 right-3 mb-2 z-30 max-h-[min(24rem,62dvh)] overflow-y-auto custom-scrollbar rounded-2xl bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border border-gray-200/80 dark:border-gray-700/80 py-1.5 shadow-2xl"
                  >
                    {renderUserMenuLinks(() => {
                      setUserMenuOpen(false);
                      setSidebarOpen(false);
                    }, true)}
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => {
                  setUserMenuOpen(prev => !prev);
                  setNotificationsOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2.5 p-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/5 active:bg-black/10 dark:active:bg-white/10 transition-colors text-left"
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
        className={`alumnex-sidebar-desktop ${isSidebarCollapsed ? 'is-collapsed' : ''} ${
          userMenuOpen && !sidebarOpen ? '!z-50' : ''
        }`}
      >
        <div className="relative flex flex-col flex-grow min-h-0">
          <div className="relative flex flex-col flex-grow min-h-0 glass-card border-none rounded-3xl shadow-xl overflow-hidden">
            {/* Subtle Ambient Header Glow */}
            <div
              aria-hidden="true"
              className="alumnex-ambient-orb pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full blur-2xl opacity-30"
              style={{ background: 'var(--accent-secondary, rgba(59,130,246,0.22))' }}
            />
            {/* Sidebar Brand Header */}
            <div
              className={`alumnex-sidebar-header flex items-center h-16 flex-shrink-0 ${
                isSidebarCollapsed ? 'justify-center px-2' : 'justify-start px-3'
              } border-b border-gray-200/30 dark:border-gray-700/30`}
            >
              <div
                className="flex items-center gap-2 cursor-pointer select-none min-w-0 w-full"
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                title="Toggle Sidebar"
              >
                <img loading="lazy" src="/logo.png" alt="Logo" className="w-8 h-8 rounded-full shadow-sm flex-shrink-0" />
                {!isSidebarCollapsed && (
                  <h1 className="text-[17px] xl:text-[18px] font-extrabold tracking-tight bg-gradient-to-r from-primary-600 to-alumni-600 bg-clip-text text-transparent whitespace-nowrap alumnex-brand-wordmark">
                    Alumnex Connect
                  </h1>
                )}
              </div>
            </div>

            {/* Scrollable All-Navigations List */}
            <nav className="alumnex-sidebar-nav flex-1 min-h-0 px-2.5 py-3 overflow-y-auto custom-scrollbar overflow-x-hidden">
              {renderNavGroups(isSidebarCollapsed)}
            </nav>

            {/* Left Sidebar Footer — Profile Picture & Name LAST after Support and Settings */}
            <div ref={desktopUserMenuRef} className="alumnex-sidebar-footer relative border-t border-gray-200/30 dark:border-gray-700/30 p-2.5 flex-shrink-0">
              <AnimatePresence>
                {userMenuOpen && !sidebarOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Account menu"
                    initial={isSidebarCollapsed ? { opacity: 0, x: -8, scale: 0.96 } : { opacity: 0, y: 8, scale: 0.97 }}
                    animate={isSidebarCollapsed ? { opacity: 1, x: 0, scale: 1 } : { opacity: 1, y: 0, scale: 1 }}
                    exit={isSidebarCollapsed ? { opacity: 0, x: -8, scale: 0.96 } : { opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.15, ease: 'easeOut' }}
                    className={`absolute z-50 bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl shadow-2xl border border-gray-200/80 dark:border-gray-700/80 py-1.5 rounded-2xl max-h-[calc(100dvh-6rem)] overflow-y-auto custom-scrollbar ${
                      isSidebarCollapsed
                        ? 'bottom-0 left-[calc(100%+0.75rem)] w-64 max-w-[calc(100vw-6.5rem)]'
                        : 'bottom-full left-1.5 right-1.5 mb-2'
                    }`}
                  >
                    {renderUserMenuLinks(() => setUserMenuOpen(false), false)}
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen && !sidebarOpen}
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
        </div>
      </aside>

      {/* Dashboard-only Top-Right Floating Notification Bell */}
      {isDashboard && (
        <div
          ref={floatingNotifRef}
          style={{ top: 'max(0.875rem, calc(var(--alumnex-safe-top, 0px) + 0.5rem))' }}
          className="fixed right-4 sm:right-6 z-40"
        >
          <button
            type="button"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            aria-haspopup="dialog"
            onClick={() => {
              setNotificationsOpen(prev => !prev);
              setUserMenuOpen(false);
            }}
            title="Notifications"
            className="relative w-11 h-11 rounded-full flex items-center justify-center bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border border-gray-200/80 dark:border-gray-700/80 text-gray-700 dark:text-gray-200 hover:text-primary-600 dark:hover:text-primary-400 shadow-lg hover:shadow-xl hover:scale-105 active:scale-95 transition-all"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-gray-900 shadow-sm">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <AnimatePresence>
            {notificationsOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                className="absolute top-full right-0 mt-2.5 w-[min(22rem,calc(100vw-2rem))] max-h-[min(28rem,72dvh)] overflow-y-auto custom-scrollbar bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl shadow-2xl border border-gray-200/80 dark:border-gray-700/80 py-2 rounded-2xl"
              >
                {renderNotificationsList()}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Main Content Shell (no top navigation bar) */}
      <div className={`alumnex-main-shell flex-1 flex flex-col w-full min-w-0 max-w-full min-h-0 ${isSidebarCollapsed ? 'is-collapsed' : ''}`}>
        <main
          className={
            location.pathname === '/chat'
              ? 'alumnex-chat-body overflow-hidden flex flex-col flex-1 w-full min-w-0 max-w-full min-h-0'
              : 'alumnex-main-body flex flex-col flex-1 w-full min-w-0 max-w-full overflow-x-clip'
          }
        >
          <div
            className={
              location.pathname === '/chat'
                ? 'alumnex-chat-card w-full glass-card border-none overflow-hidden flex-1 flex flex-col min-h-0 min-w-0 max-w-full'
                : 'w-full min-w-0 max-w-full flex-1 flex flex-col'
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
        unreadNotificationCount={0}
      />
    </div>
  );
};

export default Layout;
