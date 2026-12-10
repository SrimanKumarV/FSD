import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { useNotifications } from '../../../contexts/NotificationContext';
import UserAvatar from '../../UserAvatar';
import MobileBottomNav from '../MobileBottomNav';

const StitchLayout = ({ children }) => {
  const { user, logout, isAdmin } = useAuth();
  const { unreadCount } = useNotifications();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isActive = (path) => location.pathname === path;
  const isUserAdmin = isAdmin();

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
      <div className="flex min-h-screen">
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
            <div className="flex items-center gap-1">
              <Link
                to="/notifications"
                onClick={() => setMobileMenuOpen(false)}
                className="relative p-1.5 rounded-full hover:bg-surface-container-high transition-colors"
                title="Notifications"
              >
                <span className="material-symbols-outlined text-on-surface-variant">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500" />
                )}
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="alumnex-mobile-only p-1"
                aria-label="Close menu"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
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
          <div className="mt-auto flex flex-col gap-2 pt-3 border-t border-white/30">
            <Link
              to="/profile"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-container-high rounded-xl transition-colors"
            >
              <UserAvatar src={user?.photo} name={user?.name} className="w-9 h-9 flex-shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="font-body-bold text-on-surface text-sm truncate notranslate">
                  {user?.name || 'User'}
                </span>
                <span className="text-caption-xs text-on-surface-variant capitalize truncate">
                  {user?.role || 'Guest'}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-3 text-on-surface-variant hover:bg-error-container hover:text-error transition-all duration-200 px-4 py-2 rounded-xl text-left"
            >
              <span className="material-symbols-outlined">logout</span>
              <span>Log out</span>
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

        {/* Main Content Area (no top bar) */}
        <main className="alumnex-main-shell alumnex-main-body flex-1 px-4 md:px-8 overflow-y-auto w-full mx-auto min-h-screen">
          {children}
        </main>

        <MobileBottomNav
          onMenuClick={() => setMobileMenuOpen(true)}
          unreadChatCount={0}
          unreadNotificationCount={unreadCount}
        />
      </div>
    </div>
  );
};

export default StitchLayout;
