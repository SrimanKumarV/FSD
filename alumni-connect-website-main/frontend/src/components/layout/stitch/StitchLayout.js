import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { useNotifications } from '../../../contexts/NotificationContext';
import UserAvatar from '../../UserAvatar';
import MobileBottomNav from '../MobileBottomNav';

const StitchLayout = ({ children }) => {
  const { user, logout, isAdmin } = useAuth();
  const { unreadCount } = useNotifications();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);

  const isActive = (path) => {
    if (path === '/events') {
      return location.pathname === '/events' || location.pathname === '/calendar';
    }
    return location.pathname === path;
  };
  const isUserAdmin = isAdmin();

  useEffect(() => {
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia('(min-width: 1024px), (orientation: landscape) and (min-width: 560px)');
    const handleViewportChange = (event) => {
      if (event.matches) setMobileMenuOpen(false);
    };
    if (mediaQuery.matches) setMobileMenuOpen(false);
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleViewportChange);
      return () => mediaQuery.removeEventListener('change', handleViewportChange);
    }
    mediaQuery.addListener(handleViewportChange);
    return () => mediaQuery.removeListener(handleViewportChange);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [userMenuOpen]);

  const handleLogout = () => {
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    logout();
    navigate('/');
  };

  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: 'home' },
    { name: 'Profile', path: '/profile', icon: 'person' },
    { name: 'Network', path: '/network', icon: 'group' },
    { name: 'Mentorship', path: '/mentorship', icon: 'psychology' },
    { name: 'Chat', path: '/chat', icon: 'chat' },
    { name: 'Forum', path: '/forum', icon: 'forum' },
    { name: 'DevPulse', path: '/devpulse', icon: 'insights', highlight: true },
    { name: 'Events', path: '/events', icon: 'calendar_month' },
    { name: 'Jobs', path: '/jobs', icon: 'work' },
    { name: 'AI Mentor', path: '/resume', icon: 'smart_toy' }
  ];

  const supportItems = [
    { name: 'Feedback', path: '/feedback', icon: 'campaign' },
    { name: 'Help Centre', path: '/help-centre', icon: 'help' },
    { name: 'Settings', path: '/settings', icon: 'settings' },
    ...(isUserAdmin ? [
      { name: 'Admin Portal', path: '/admin', icon: 'admin_panel_settings' },
      { name: 'Admin Hub', path: '/admin-dashboard', icon: 'security' }
    ] : [])
  ];

  return (
    <div className="theme-stitch">
      <div className="flex min-h-screen w-full min-w-0 max-w-full overflow-x-clip">
        {/* Desktop, Landscape & Mobile Drawer Left Sidebar */}
        <nav
          className={`alumnex-stitch-sidebar bg-glass-light backdrop-blur-lg text-primary font-body-sm fixed left-0 top-0 h-full w-64 z-50 border-r border-white/50 shadow-primary-500/10 flex flex-col p-4 gap-2 transition-transform duration-300 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:translate-x-0`}
        >
          <div className="mb-4 mt-2 px-3 flex justify-between items-center">
            <h1 className="text-headline-md font-headline-md font-extrabold text-primary truncate">
              Alumnex Connect
            </h1>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="alumnex-mobile-only p-1"
              aria-label="Close menu"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>

          <div className="flex-1 flex flex-col gap-1.5 overflow-y-auto custom-scrollbar">
            {navItems.map(item => (
              <Link
                key={item.name}
                to={item.path}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-200 ${
                  isActive(item.path)
                    ? 'bg-primary-container text-on-primary-container font-body-bold shadow-primary-500/20'
                    : item.highlight
                      ? 'bg-primary/10 text-primary hover:bg-primary-container hover:text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high'
                }`}
              >
                <span className="material-symbols-outlined">{item.icon}</span>
                <span>{item.name}</span>
              </Link>
            ))}

            <div className="pt-3 mt-2 border-t border-white/20">
              <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant/70">
                {isUserAdmin ? 'Support & Admin' : 'Support and Settings'}
              </p>
              {supportItems.map(item => (
                <Link
                  key={item.name}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-200 ${
                    isActive(item.path)
                      ? 'bg-primary-container text-on-primary-container font-body-bold shadow-primary-500/20'
                      : 'text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  <span className="material-symbols-outlined">{item.icon}</span>
                  <span>{item.name}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* Profile Picture & Name last in the left navigation bar */}
          <div ref={userMenuRef} className="relative mt-auto pt-3 border-t border-white/20 flex-shrink-0">
            {userMenuOpen && (
              <div
                role="menu"
                aria-label="Account menu"
                className="absolute bottom-full left-0 right-0 mb-2 z-50 max-h-[min(22rem,60dvh)] overflow-y-auto custom-scrollbar rounded-2xl bg-[#111528]/95 backdrop-blur-xl border border-white/15 py-1.5 shadow-2xl"
              >
                <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center gap-2.5">
                  <UserAvatar src={user?.photo} name={user?.name} className="w-8 h-8 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate notranslate">{user?.name || 'User'}</p>
                    <p className="text-xs text-slate-400 truncate capitalize">{user?.email || user?.role || 'Guest'}</p>
                  </div>
                </div>
                <div className="py-1">
                  <Link
                    to="/profile"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setMobileMenuOpen(false);
                    }}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-slate-200 hover:bg-white/10 rounded-xl mx-1 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]">person</span>
                    <span>View / Edit Profile</span>
                  </Link>
                  <Link
                    to="/settings"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setMobileMenuOpen(false);
                    }}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-slate-200 hover:bg-white/10 rounded-xl mx-1 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]">settings</span>
                    <span>Settings</span>
                  </Link>
                  <Link
                    to="/notifications"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setMobileMenuOpen(false);
                    }}
                    className="flex items-center justify-between px-3.5 py-2.5 text-sm text-slate-200 hover:bg-white/10 rounded-xl mx-1 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[18px]">notifications</span>
                      <span>Notifications</span>
                    </span>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-500 text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </Link>
                </div>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex items-center gap-2.5 w-[calc(100%-0.5rem)] text-left px-3.5 py-2.5 text-sm text-red-400 hover:bg-red-500/15 rounded-xl mx-1 transition-colors font-medium"
                >
                  <span className="material-symbols-outlined text-[18px]">logout</span>
                  <span>Sign out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              onClick={() => setUserMenuOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2.5 px-3 py-2 hover:bg-surface-container-high rounded-xl transition-colors text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar src={user?.photo} name={user?.name} className="w-9 h-9 flex-shrink-0" />
                <div className="flex flex-col min-w-0">
                  <span className="font-body-bold text-on-surface text-sm truncate notranslate">
                    {user?.name || 'User'}
                  </span>
                  <span className="text-caption-xs text-on-surface-variant capitalize truncate">
                    {user?.role || 'Guest'}
                  </span>
                </div>
              </div>
              <span
                className={`material-symbols-outlined text-on-surface-variant text-[18px] transition-transform duration-200 ${
                  userMenuOpen ? 'rotate-180' : ''
                }`}
              >
                expand_less
              </span>
            </button>
          </div>
        </nav>

        {/* Overlay for mobile sidebar */}
        {mobileMenuOpen && (
          <div
            className="alumnex-mobile-only fixed inset-0 bg-black/30 backdrop-blur-sm z-40"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Dashboard-only Top-Right Floating Notification Bell */}
        {location.pathname === '/dashboard' && (
          <Link
            to="/notifications"
            aria-label="Notifications"
            title="Notifications"
            style={{ top: 'max(0.875rem, calc(var(--alumnex-safe-top, 0px) + 0.5rem))' }}
            className="fixed right-4 sm:right-6 z-40 w-11 h-11 rounded-full flex items-center justify-center bg-[#111528]/90 backdrop-blur-xl border border-white/15 text-white shadow-lg hover:scale-105 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-[22px]">notifications</span>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#111528]">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>
        )}

        {/* Main Content Area (no top bar) */}
        <main className="alumnex-main-shell alumnex-main-body flex-1 px-3 sm:px-4 md:px-8 overflow-y-auto overflow-x-clip w-full min-w-0 max-w-full mx-auto min-h-screen">
          {children}
        </main>

        <MobileBottomNav
          onMenuClick={() => setMobileMenuOpen(true)}
          unreadChatCount={0}
          unreadNotificationCount={0}
        />
      </div>
    </div>
  );
};

export default StitchLayout;
