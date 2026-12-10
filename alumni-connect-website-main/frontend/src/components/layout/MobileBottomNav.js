import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Globe, Users, MessageSquare, MessageCircle, Menu } from 'lucide-react';
import { motion } from 'framer-motion';

const MobileBottomNav = ({ onMenuClick, unreadChatCount = 0, unreadNotificationCount = 0 }) => {
  const location = useLocation();

  const navItems = [
    { name: 'Home', href: '/dashboard', icon: Home },
    { name: 'Network', href: '/network', icon: Globe },
    { name: 'Mentors', href: '/mentorship', icon: Users },
    { name: 'Forum', href: '/forum', icon: MessageSquare },
    { name: 'Chat', href: '/chat', icon: MessageCircle, badge: unreadChatCount },
  ];

  const isActiveRoute = (href) => {
    return location.pathname === href;
  };

  return (
    <nav
      aria-label="Mobile Navigation"
      className="alumnex-mobile-only fixed bottom-0 left-0 right-0 z-40 pointer-events-none"
      style={{ paddingBottom: 'var(--alumnex-safe-bottom)' }}
    >
      {/* Floating Pill Container rescaled for portrait mobile */}
      <div className="mx-2.5 sm:mx-4 mb-2.5 sm:mb-3 pointer-events-auto">
        <div className="flex items-center justify-between h-16 px-1.5 sm:px-2.5 rounded-2xl sm:rounded-3xl bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border border-gray-200/70 dark:border-gray-800/70 shadow-[0_8px_32px_rgba(0,0,0,0.12)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.45)] relative">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isActiveRoute(item.href);

            return (
              <Link
                key={item.name}
                to={item.href}
                className={`relative flex flex-col items-center justify-center flex-1 min-w-0 h-full gap-0.5 px-1 transition-colors duration-200 z-10 ${
                  isActive
                    ? 'text-primary-600 dark:text-primary-400'
                    : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="active-pill"
                    className="absolute inset-x-1 inset-y-1.5 bg-primary-50 dark:bg-primary-900/30 rounded-xl -z-10"
                    initial={false}
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                  />
                )}
                <div className="relative flex items-center justify-center">
                  <Icon
                    className={`w-5 h-5 transition-transform duration-200 ${
                      isActive ? 'stroke-[2.4px] scale-105' : 'stroke-2'
                    }`}
                  />
                  {item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 flex h-4 min-w-[1rem] px-1 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white ring-2 ring-white dark:ring-gray-900 shadow-sm">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] leading-tight truncate max-w-full ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.name}
                </span>
              </Link>
            );
          })}

          {/* Menu Button opening the full left drawer */}
          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Open navigation menu"
            className="relative flex flex-col items-center justify-center flex-1 min-w-0 h-full gap-0.5 px-1 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200 transition-colors duration-200 z-10 group"
          >
            <div className="relative flex items-center justify-center">
              <Menu className="w-5 h-5 stroke-2 transition-transform duration-200 group-hover:scale-105" />
              {unreadNotificationCount > 0 && (
                <span className="absolute -top-1.5 -right-2 flex h-4 min-w-[1rem] px-1 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white ring-2 ring-white dark:ring-gray-900 shadow-sm">
                  {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                </span>
              )}
            </div>
            <span className="text-[10px] leading-tight font-medium">Menu</span>
          </button>
        </div>
      </div>
    </nav>
  );
};

export default MobileBottomNav;
