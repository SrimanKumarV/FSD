import React from 'react';
import { Search, Calendar, Users, Briefcase, Globe, Code2, X } from 'lucide-react';

export const CalendarToolbar = ({
  search,
  onSearchChange,
  activeFilter,
  onFilterChange,
  eventCount = 0
}) => {
  const filters = [
    { id: 'all', label: 'All', icon: Globe },
    { id: 'contest', label: 'Coding & Contests', icon: Code2 },
    { id: 'alumnex_event', label: 'Community', icon: Calendar },
    { id: 'google', label: 'Google', icon: Calendar },
    { id: 'mentorship', label: 'Mentorship', icon: Users },
    { id: 'career', label: 'Career', icon: Briefcase }
  ];

  return (
    <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      {/* Search Input */}
      <div className="relative flex-1 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search events, coding contests, locations..."
          className="w-full pl-9 pr-8 py-1.5 bg-white dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 rounded-xl text-xs sm:text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-xs"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0 scrollbar-none">
        {filters.map((f) => {
          const isActive = activeFilter === f.id;
          const Icon = f.icon;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onFilterChange(f.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-primary-600 text-white shadow-xs shadow-primary-500/20'
                  : 'bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700/70 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{f.label}</span>
            </button>
          );
        })}
        <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-xl text-[11px] font-bold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200/70 dark:border-gray-700/70 tabular-nums">
          {eventCount} shown
        </span>
      </div>
    </div>
  );
};

export default CalendarToolbar;
