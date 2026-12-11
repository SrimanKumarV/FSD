import React from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Calendar as CalendarIcon, 
  Plus, 
  RefreshCw, 
  Settings as SettingsIcon,
  CheckCircle2,
  Code2,
  Sparkles
} from 'lucide-react';
import { format } from 'date-fns';

export const CalendarHeader = ({
  currentDate,
  view,
  onViewChange,
  onPrevious,
  onNext,
  onToday,
  onCreateEvent,
  onCreateCommunityEvent,
  canCreateCommunityEvent = false,
  onOpenSettings,
  onSync,
  isSyncing,
  isConnected,
  status
}) => {
  const views = [
    { id: 'month', label: 'Month' },
    { id: 'week', label: 'Week' },
    { id: 'day', label: 'Day' },
    { id: 'agenda', label: 'Agenda' },
    { id: 'contests', label: 'Coding & Contests', icon: Code2 },
    { id: 'community', label: 'Community', icon: Sparkles }
  ];

  const isCalendarGridView = view === 'month' || view === 'week' || view === 'day';

  return (
    <div className="w-full flex flex-col gap-3 pb-3 border-b border-gray-200/70 dark:border-gray-800">
      {/* Top Row: Events Title + Date Navigation + Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 pr-2 border-r border-gray-200 dark:border-gray-800">
            <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400">
              <CalendarIcon className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-white tracking-tight">
              Events
            </h1>
          </div>

          {isCalendarGridView && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrevious}
                className="p-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/80 transition-colors shadow-xs"
                aria-label="Previous period"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onToday}
                className="px-2.5 py-1 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/80 transition-colors shadow-xs"
              >
                Today
              </button>
              <button
                type="button"
                onClick={onNext}
                className="p-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/80 transition-colors shadow-xs"
                aria-label="Next period"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <span className="text-base sm:text-lg font-bold text-gray-800 dark:text-gray-100 tracking-tight">
            {view === 'contests'
              ? 'Coding & Contests Hub'
              : view === 'community'
              ? 'Community Events'
              : view === 'agenda'
              ? 'Full Schedule Agenda'
              : view === 'day'
              ? format(currentDate, 'EEEE, MMMM d, yyyy')
              : format(currentDate, 'MMMM yyyy')}
          </span>

          {isConnected && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 className="w-3 h-3" />
              <span>Synced</span>
            </span>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {isConnected && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="p-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shadow-xs disabled:opacity-50"
              title="Sync with Google Calendar"
              aria-label="Sync with Google Calendar"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-primary-500' : ''}`} />
            </button>
          )}

          {isConnected && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shadow-xs"
              title="Calendar Settings"
              aria-label="Calendar Settings"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          )}

          {canCreateCommunityEvent && onCreateCommunityEvent && (
            <button
              type="button"
              onClick={onCreateCommunityEvent}
              aria-label="Create Community Event"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm shadow-indigo-500/20 transition-all active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Community Event</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCreateEvent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-xs font-bold shadow-sm shadow-primary-500/20 transition-all active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Event</span>
          </button>
        </div>
      </div>

      {/* Bottom Row: Section Switcher (Month, Week, Day, Agenda, Coding & Contests, Community) */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto scrollbar-none pb-0.5">
        <div
          role="tablist"
          aria-label="Events sections"
          className="inline-flex p-1 bg-gray-100/90 dark:bg-gray-800/80 rounded-xl border border-gray-200/60 dark:border-gray-700/60"
        >
          {views.map((v) => {
            const isActive = view === v.id;
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onViewChange(v.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                <span>{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default CalendarHeader;
