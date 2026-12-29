import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import { ChevronLeft, ChevronRight, Flag, AlertTriangle, CalendarRange } from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';
import { ISSUE_TYPE_META } from '../constants/workspaceConstants';

const DAY_MS = 86400000;
const ZOOM_DAYS = { week: 14, month: 42, quarter: 90 };

const TimelineView = ({ projectKey }) => {
  const queryClient = useQueryClient();
  const [zoom, setZoom] = useState('month');
  const [anchorDate, setAnchorDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const tlQuery = useQuery(
    ['workspace-timeline', projectKey],
    () => workspaceApi.getTimeline(projectKey),
    { staleTime: 10000 }
  );

  const items = tlQuery.data?.items || [];
  const releases = tlQuery.data?.releases || [];
  const canEdit = (tlQuery.data?.project?.permissions || []).includes('edit_issue');
  const spanDays = ZOOM_DAYS[zoom] || 42;
  const windowStart = anchorDate.getTime();
  const windowEnd = windowStart + spanDays * DAY_MS;

  const shiftWindow = (factor) => {
    setAnchorDate(prev => new Date(prev.getTime() + Math.round(spanDays * factor) * DAY_MS));
  };

  const resetToday = () => {
    const d = new Date();
    d.setDate(d.getDate() - Math.floor(spanDays / 4));
    d.setHours(0, 0, 0, 0);
    setAnchorDate(d);
  };

  const todayPct = useMemo(() => {
    const pct = ((Date.now() - windowStart) / (windowEnd - windowStart)) * 100;
    return pct >= 0 && pct <= 100 ? pct : null;
  }, [windowStart, windowEnd]);

  const handleDateChange = async (issueKey, field, val) => {
    try {
      await workspaceApi.updateIssue(issueKey, { [field]: val || null });
      toast.success(`Updated ${issueKey} ${field === 'startDate' ? 'start date' : 'due date'}.`);
      queryClient.invalidateQueries(['workspace-timeline', projectKey]);
      queryClient.invalidateQueries(['workspace-overview', projectKey]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Date update failed.');
    }
  };

  if (tlQuery.isLoading) {
    return <div className="h-80 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Timeline & Roadmap</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track epics, dated issues, dependencies, and release milestones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            {Object.keys(ZOOM_DAYS).map(z => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`px-2.5 py-1 rounded-md capitalize font-medium ${zoom === z ? 'bg-primary-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
              >
                {z}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1">
            <button type="button" onClick={() => shiftWindow(-0.5)} aria-label="Previous period" className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={resetToday} className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium">Today</button>
            <button type="button" onClick={() => shiftWindow(0.5)} aria-label="Next period" className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {/* Release Milestones Strip */}
      {releases.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {releases.map(r => (
            <span key={r._id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-medium">
              <Flag className="w-3 h-3" /> {r.name} · {new Date(r.releaseDate).toLocaleDateString()} ({r.status})
            </span>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
          <CalendarRange className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="font-semibold text-slate-700 dark:text-slate-300 text-sm">No dated issues or epics yet</p>
          <p className="mt-1">Add a start date or due date to any issue or create an epic to plot your roadmap here.</p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Timeline header */}
            <div className="grid grid-cols-12 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 px-4 py-2.5">
              <div className="col-span-5">Work Item & Dates</div>
              <div className="col-span-7 flex justify-between">
                <span>{new Date(windowStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                <span>{new Date(windowStart + (windowEnd - windowStart) / 2).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                <span>{new Date(windowEnd).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 relative">
              {items.map((item) => {
                const startMs = item.startDate ? new Date(item.startDate).getTime() : (item.dueDate ? new Date(item.dueDate).getTime() - 3 * DAY_MS : windowStart);
                const endMs = item.dueDate ? new Date(item.dueDate).getTime() : startMs + 7 * DAY_MS;
                const rawLeft = ((startMs - windowStart) / (windowEnd - windowStart)) * 100;
                const rawRight = ((endMs - windowStart) / (windowEnd - windowStart)) * 100;
                const clampedLeft = Math.max(0, Math.min(100, rawLeft));
                const clampedRight = Math.max(clampedLeft + 2, Math.min(100, rawRight));
                const isOverdue = item.dueDate && item.statusCategory !== 'done' && new Date(item.dueDate) < new Date();
                const typeMeta = ISSUE_TYPE_META[item.issueType] || ISSUE_TYPE_META.task;
                const blockers = (item.links || []).filter(l => l.type === 'is_blocked_by' && l.target);

                return (
                  <div key={item._id} className="grid grid-cols-12 items-center px-4 py-3 gap-3 text-xs">
                    <div className="col-span-5 space-y-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: typeMeta.color }} />
                        <Link to={`/project-collaboration/p/${projectKey}/issues/${item.key}`} className="font-mono font-semibold text-primary-600 shrink-0 hover:underline">
                          {item.key}
                        </Link>
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">{item.summary}</span>
                        {isOverdue && <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0" title="Overdue" />}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <input
                          type="date"
                          disabled={!canEdit}
                          aria-label={`${item.key} start date`}
                          value={item.startDate ? new Date(item.startDate).toISOString().slice(0, 10) : ''}
                          onChange={(e) => handleDateChange(item.key, 'startDate', e.target.value)}
                          className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                        />
                        <span className="text-slate-400">→</span>
                        <input
                          type="date"
                          disabled={!canEdit}
                          aria-label={`${item.key} due date`}
                          value={item.dueDate ? new Date(item.dueDate).toISOString().slice(0, 10) : ''}
                          onChange={(e) => handleDateChange(item.key, 'dueDate', e.target.value)}
                          className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                        />
                        {blockers.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300">
                            Blocked by: {blockers.map(b => b.target.key).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="col-span-7 relative h-7 rounded bg-slate-100/70 dark:bg-slate-800/50">
                      {todayPct !== null && (
                        <div className="absolute top-0 bottom-0 w-0.5 bg-red-500/70 z-10" style={{ left: `${todayPct}%` }} title="Today" />
                      )}
                      <div
                        className="absolute top-1 bottom-1 rounded-md flex items-center px-2 text-[10px] font-semibold text-white truncate shadow-xs"
                        style={{
                          left: `${clampedLeft}%`,
                          width: `${Math.max(4, clampedRight - clampedLeft)}%`,
                          backgroundColor: isOverdue ? '#dc2626' : (item.statusCategory === 'done' ? '#16a34a' : typeMeta.color)
                        }}
                        title={`${item.key}: ${item.summary}`}
                      >
                        {item.key}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimelineView;
