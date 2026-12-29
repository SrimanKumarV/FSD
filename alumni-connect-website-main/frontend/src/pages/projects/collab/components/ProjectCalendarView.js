import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from 'react-query';
import { ChevronLeft, ChevronRight, Calendar as CalIcon } from 'lucide-react';
import { workspaceApi } from '../services/workspaceApi';

const KIND_LABELS = {
  issue: 'Issues',
  sprint: 'Sprints',
  release: 'Releases',
  milestone: 'Milestones'
};

const dateKey = (d) => new Date(d).toISOString().slice(0, 10);

const ProjectCalendarView = ({ projectKey }) => {
  const navigate = useNavigate();
  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [kindFilter, setKindFilter] = useState('all');

  const range = useMemo(() => {
    const start = new Date(cursor);
    const end = new Date(cursor);
    if (view === 'month') {
      start.setDate(1);
      start.setDate(start.getDate() - start.getDay());
      end.setMonth(cursor.getMonth() + 1, 0);
      end.setDate(end.getDate() + (6 - end.getDay()));
    } else if (view === 'week') {
      start.setDate(cursor.getDate() - cursor.getDay());
      end.setDate(start.getDate() + 6);
    } else {
      start.setDate(cursor.getDate() - 7);
      end.setDate(cursor.getDate() + 45);
    }
    return { from: start.toISOString(), to: end.toISOString(), start, end };
  }, [cursor, view]);

  const calQuery = useQuery(
    ['workspace-calendar', projectKey, range.from.slice(0, 10), range.to.slice(0, 10)],
    () => workspaceApi.getCalendar(projectKey, { from: range.from, to: range.to }),
    { staleTime: 10000 }
  );

  const events = useMemo(() => {
    const raw = calQuery.data?.events || [];
    if (kindFilter === 'all') return raw;
    return raw.filter(e => e.kind === kindFilter);
  }, [calQuery.data, kindFilter]);

  const shiftCursor = (dir) => {
    setCursor(prev => {
      const next = new Date(prev);
      if (view === 'month') next.setMonth(next.getMonth() + dir);
      else next.setDate(next.getDate() + dir * 7);
      return next;
    });
  };

  const days = useMemo(() => {
    const list = [];
    const d = new Date(range.start);
    const limit = view === 'week' ? 7 : 42;
    while (d <= range.end && list.length < limit) {
      list.push(new Date(d));
      d.setDate(d.getDate() + 1);
    }
    return list;
  }, [range, view]);

  const handleEventClick = (ev) => {
    if (ev.kind === 'issue' && ev.issueKey) {
      navigate(`/project-collaboration/p/${projectKey}/issues/${ev.issueKey}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Project Calendar</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Derived directly from issue due dates, sprints, releases, and project milestones.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            {['month', 'week', 'agenda'].map(v => (
              <button key={v} type="button" onClick={() => setView(v)} className={`px-2.5 py-1 rounded-md capitalize font-medium ${view === v ? 'bg-primary-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                {v}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1">
            <button type="button" onClick={() => shiftCursor(-1)} aria-label="Previous" className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={() => setCursor(new Date())} className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium">Today</button>
            <button type="button" onClick={() => shiftCursor(1)} aria-label="Next" className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <button type="button" onClick={() => setKindFilter('all')} className={`px-2.5 py-1 rounded-full border ${kindFilter === 'all' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border-slate-200 dark:border-slate-700'}`}>All</button>
          {Object.entries(KIND_LABELS).map(([k, lbl]) => (
            <button key={k} type="button" onClick={() => setKindFilter(k)} className={`px-2.5 py-1 rounded-full border ${kindFilter === k ? 'bg-primary-600 text-white border-primary-600' : 'border-slate-200 dark:border-slate-700'}`}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {calQuery.isLoading ? (
        <div className="h-80 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
      ) : view === 'agenda' ? (
        events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
            <CalIcon className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            No scheduled items in this window.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {events.map(ev => (
              <button
                key={ev.id}
                type="button"
                onClick={() => handleEventClick(ev)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.color }} />
                  <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{ev.title}</span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">{ev.kind}</span>
                </div>
                <span className="font-mono text-slate-500 shrink-0">{new Date(ev.date).toLocaleDateString()}</span>
              </button>
            ))}
          </div>
        )
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="grid grid-cols-7 min-w-[700px] border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <div key={day} className="px-2.5 py-2 text-center">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 min-w-[700px] divide-x divide-y divide-slate-100 dark:divide-slate-800">
            {days.map(d => {
              const dk = dateKey(d);
              const dayEvents = events.filter(e => {
                const startK = dateKey(e.date);
                const endK = dateKey(e.endDate || e.date);
                return dk >= startK && dk <= endK;
              });
              const isCurrentMonth = d.getMonth() === cursor.getMonth();
              const isToday = dk === dateKey(new Date());
              return (
                <div key={dk} className={`min-h-[96px] p-1.5 space-y-1 ${!isCurrentMonth && view === 'month' ? 'bg-slate-50/70 dark:bg-slate-900/40 opacity-60' : ''}`}>
                  <div className={`text-[11px] font-semibold inline-flex items-center justify-center w-6 h-6 rounded-full ${isToday ? 'bg-primary-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}>
                    {d.getDate()}
                  </div>
                  {dayEvents.slice(0, 3).map(ev => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => handleEventClick(ev)}
                      className="w-full text-left px-1.5 py-0.5 rounded text-[10px] font-medium text-white truncate block"
                      style={{ backgroundColor: ev.color }}
                      title={ev.title}
                    >
                      {ev.title}
                    </button>
                  ))}
                  {dayEvents.length > 3 && (
                    <div className="text-[10px] text-slate-400 px-1">+{dayEvents.length - 3} more</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectCalendarView;

