import React, { useState, useMemo } from 'react';
import { Calendar, MapPin, Video, Code2, Sparkles, Clock } from 'lucide-react';
import { format, isToday, isTomorrow } from 'date-fns';
import PlatformIcon from '../PlatformIcon';

export const UpcomingEvents = ({
  events = [],
  onSelectEvent,
  maxItems = 25
}) => {
  const [section, setSection] = useState('all'); // 'all' | 'events' | 'contests'

  const { allUpcoming, eventsOnly, contestsOnly, todayCount } = useMemo(() => {
    const now = new Date();
    const sorted = events
      .filter((e) => new Date(e.end || e.start) >= now)
      .sort((a, b) => new Date(a.start) - new Date(b.start));

    const contests = sorted.filter((e) => e.eventType === 'contest' || e.isContest);
    const regularEvents = sorted.filter((e) => e.eventType !== 'contest' && !e.isContest);
    const today = sorted.filter((e) => {
      try {
        return isToday(new Date(e.start));
      } catch {
        return false;
      }
    }).length;

    return {
      allUpcoming: sorted,
      eventsOnly: regularEvents,
      contestsOnly: contests,
      todayCount: today
    };
  }, [events]);

  const activeList = useMemo(() => {
    const base =
      section === 'contests'
        ? contestsOnly
        : section === 'events'
        ? eventsOnly
        : allUpcoming;
    return base.slice(0, maxItems);
  }, [section, allUpcoming, eventsOnly, contestsOnly, maxItems]);

  const formatEventDate = (dateVal) => {
    try {
      const d = new Date(dateVal);
      if (isToday(d)) return 'Today';
      if (isTomorrow(d)) return 'Tomorrow';
      return format(d, 'EEE, MMM d');
    } catch (e) {
      return '';
    }
  };

  const formatEventTime = (dateVal) => {
    try {
      return format(new Date(dateVal), 'h:mm a');
    } catch (e) {
      return '';
    }
  };

  const sections = [
    { id: 'all', label: 'All', count: allUpcoming.length },
    { id: 'events', label: 'Events', count: eventsOnly.length },
    { id: 'contests', label: 'Coding & Contests', count: contestsOnly.length }
  ];

  return (
    <div className="w-full h-full flex flex-col rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm p-4 overflow-hidden min-h-0">
      {/* Header + Redesigned Total Count Badge */}
      <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 flex-shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
          <h3 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white uppercase tracking-wider truncate">
            Upcoming Schedule
          </h3>
        </div>

        {/* Redesigned Total Count Pill */}
        <div
          aria-label={`Upcoming total count ${allUpcoming.length}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-gradient-to-r from-primary-50 to-indigo-50 dark:from-primary-950/70 dark:to-indigo-950/70 border border-primary-200/80 dark:border-primary-800/70 shadow-xs shrink-0"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse" />
          <span className="text-xs font-extrabold text-primary-700 dark:text-primary-300 tabular-nums">
            {allUpcoming.length}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary-600/80 dark:text-primary-400/80">
            Total
          </span>
        </div>
      </div>

      {/* Redesigned Events Count Summary Strip */}
      <div className="grid grid-cols-3 gap-1.5 mb-3 shrink-0">
        <div className="rounded-xl px-2.5 py-1.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 flex flex-col">
          <span className="text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80 uppercase tracking-wider">
            Today
          </span>
          <span className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums leading-tight">
            {todayCount}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setSection('events')}
          className={`rounded-xl px-2.5 py-1.5 text-left border transition-all flex flex-col ${
            section === 'events'
              ? 'bg-indigo-100/80 dark:bg-indigo-900/50 border-indigo-400 dark:border-indigo-600'
              : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200/70 dark:border-indigo-800/50 hover:border-indigo-300 dark:hover:border-indigo-700'
          }`}
        >
          <span className="text-[10px] font-semibold text-indigo-700/80 dark:text-indigo-300/80 uppercase tracking-wider flex items-center gap-1">
            <Sparkles className="w-2.5 h-2.5" />
            <span>Events</span>
          </span>
          <span className="text-base font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums leading-tight">
            {eventsOnly.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSection('contests')}
          className={`rounded-xl px-2.5 py-1.5 text-left border transition-all flex flex-col ${
            section === 'contests'
              ? 'bg-amber-100/80 dark:bg-amber-900/50 border-amber-400 dark:border-amber-600'
              : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-800/50 hover:border-amber-300 dark:hover:border-amber-700'
          }`}
        >
          <span className="text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80 uppercase tracking-wider flex items-center gap-1">
            <Code2 className="w-2.5 h-2.5" />
            <span>Contests</span>
          </span>
          <span className="text-base font-extrabold text-amber-700 dark:text-amber-300 tabular-nums leading-tight">
            {contestsOnly.length}
          </span>
        </button>
      </div>

      {/* Section Toggle Switcher */}
      <div
        role="tablist"
        aria-label="Upcoming schedule sections"
        className="flex p-1 mb-3 bg-gray-100 dark:bg-gray-800/80 rounded-xl border border-gray-200/60 dark:border-gray-700/60 shrink-0 gap-1"
      >
        {sections.map((s) => {
          const isActive = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSection(s.id)}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <span className="truncate">{s.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                  isActive
                    ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/60 dark:text-primary-300'
                    : 'bg-gray-200/80 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                }`}
              >
                {s.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Items Container */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1">
        {activeList.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400 dark:text-gray-500">
            {section === 'contests'
              ? 'No upcoming coding contests.'
              : section === 'events'
              ? 'No upcoming events scheduled.'
              : 'No upcoming schedule items.'}
          </div>
        ) : (
          <div className="space-y-2">
            {activeList.map((evt) => {
              const hasMeet = Boolean(evt.conferenceData?.meetUrl || evt.meetUrl);
              const isContest = evt.eventType === 'contest' || evt.isContest;

              return (
                <div
                  key={evt._id || evt.googleEventId || evt.id}
                  onClick={() => onSelectEvent(evt)}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer group ${
                    isContest
                      ? 'border-amber-200/70 dark:border-amber-900/60 hover:border-amber-400 dark:hover:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20'
                      : 'border-gray-100 dark:border-gray-800 hover:border-primary-200 dark:hover:border-primary-800 bg-gray-50/60 dark:bg-gray-800/40 hover:bg-primary-50/20 dark:hover:bg-primary-950/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5 mb-0.5">
                        <div className={`flex items-center gap-1 text-[11px] font-semibold ${
                          isContest ? 'text-amber-700 dark:text-amber-400' : 'text-primary-600 dark:text-primary-400'
                        }`}>
                          <Clock className="w-3 h-3 flex-shrink-0" />
                          <span>{formatEventDate(evt.start)}</span>
                          <span>•</span>
                          <span>{evt.allDay ? 'All Day' : formatEventTime(evt.start)}</span>
                        </div>
                        {isContest && evt.platform && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-white dark:bg-gray-800 border border-amber-200/80 dark:border-amber-800 text-amber-700 dark:text-amber-300 shrink-0">
                            <PlatformIcon platform={evt.platform} className="w-2.5 h-2.5" />
                            <span>{evt.platform}</span>
                          </span>
                        )}
                      </div>

                      <h4 className="text-xs font-bold text-gray-900 dark:text-white truncate group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                        {evt.summary || '(No title)'}
                      </h4>

                      {evt.location && (
                        <div className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                          <MapPin className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">{evt.location}</span>
                        </div>
                      )}
                    </div>

                    {hasMeet && (
                      <span className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex-shrink-0" title="Google Meet attached">
                        <Video className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default UpcomingEvents;
