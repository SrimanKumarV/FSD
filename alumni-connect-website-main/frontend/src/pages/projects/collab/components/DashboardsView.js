import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Plus,
  Trash2,
  ArrowLeft,
  ArrowRight,
  PieChart,
  X,
  Star
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';

const WIDGET_LABELS = {
  assigned_to_me: 'Assigned to Me',
  created_by_me: 'Created by Me',
  recently_viewed: 'Recently Viewed Projects',
  sprint_progress: 'Active Sprint Progress',
  project_progress: 'Project Progress',
  issue_statistics: 'Issue Statistics',
  activity_stream: 'Recent Activity',
  team_workload: 'Team Workload',
  upcoming_deadlines: 'Upcoming Deadlines (7d)',
  overdue_issues: 'Overdue Issues',
  epic_progress: 'Epic Progress',
  release_progress: 'Release Progress'
};

const SIZE_CLASSES = {
  sm: 'lg:col-span-4',
  md: 'lg:col-span-6',
  lg: 'lg:col-span-8',
  full: 'lg:col-span-12'
};

const DashboardsView = ({ projects = [] }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);
  const [newDash, setNewDash] = useState({ name: '', description: '', visibility: 'private', projectId: '', isDefault: false });
  const [newWidgetType, setNewWidgetType] = useState('overdue_issues');
  const [newWidgetSize, setNewWidgetSize] = useState('md');

  const listQuery = useQuery(['workspace-dashboards'], () => workspaceApi.listDashboards(), { staleTime: 10000 });
  const dashboards = useMemo(() => listQuery.data?.dashboards || [], [listQuery.data]);

  useEffect(() => {
    if (!selectedId && dashboards.length > 0) {
      setSelectedId(dashboards[0]._id);
    }
  }, [dashboards, selectedId]);

  const activeId = dashboards.some(d => d._id === selectedId) ? selectedId : (dashboards[0]?._id || null);

  const detailQuery = useQuery(
    ['workspace-dashboard', activeId],
    () => workspaceApi.getDashboard(activeId),
    { enabled: Boolean(activeId), staleTime: 10000 }
  );

  const activeDash = detailQuery.data?.dashboard || null;
  const widgetData = detailQuery.data?.widgetData || {};
  const isOwner = Boolean(activeDash?.isOwner);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      const res = await workspaceApi.createDashboard({
        name: newDash.name.trim(),
        description: newDash.description.trim(),
        visibility: newDash.visibility,
        projectId: newDash.projectId || undefined,
        isDefault: newDash.isDefault
      });
      toast.success('Dashboard created.');
      setSelectedId(res.dashboard._id);
      setCreateOpen(false);
      setNewDash({ name: '', description: '', visibility: 'private', projectId: '', isDefault: false });
      queryClient.invalidateQueries(['workspace-dashboards']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create dashboard.');
    }
  };

  const persistWidgets = async (nextWidgets) => {
    if (!activeDash) return;
    try {
      await workspaceApi.updateDashboard(activeDash._id, { widgets: nextWidgets });
      queryClient.invalidateQueries(['workspace-dashboard', activeDash._id]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update layout.');
    }
  };

  const handleAddWidget = async () => {
    if (!activeDash) return;
    const next = [
      ...(activeDash.widgets || []),
      {
        id: `w_${Date.now()}`,
        type: newWidgetType,
        title: WIDGET_LABELS[newWidgetType] || newWidgetType,
        size: newWidgetSize
      }
    ];
    await persistWidgets(next);
    setAddWidgetOpen(false);
    toast.success('Widget added.');
  };

  const handleMove = (idx, delta) => {
    const next = [...(activeDash?.widgets || [])];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    persistWidgets(next);
  };

  const handleResize = (idx, size) => {
    const next = (activeDash?.widgets || []).map((w, i) => (i === idx ? { ...w, size } : w));
    persistWidgets(next);
  };

  const handleRemoveWidget = (idx) => {
    const next = (activeDash?.widgets || []).filter((_, i) => i !== idx);
    persistWidgets(next);
  };

  const handleDeleteDashboard = async (d) => {
    const ok = await confirm({ title: 'Delete Dashboard', description: `Delete "${d.name}"?`, confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    try {
      await workspaceApi.deleteDashboard(d._id);
      toast.success('Dashboard deleted.');
      setSelectedId(null);
      queryClient.invalidateQueries(['workspace-dashboards']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete dashboard.');
    }
  };

  const renderWidgetBody = (type) => {
    const val = widgetData[type];
    if (type === 'issue_statistics') {
      const s = val || { total: 0, todo: 0, in_progress: 0, done: 0, highPriority: 0 };
      return (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
          {[
            ['Total', s.total, 'text-slate-900 dark:text-slate-100'],
            ['To Do', s.todo, 'text-slate-600 dark:text-slate-300'],
            ['In Progress', s.in_progress, 'text-blue-600 dark:text-blue-400'],
            ['Done', s.done, 'text-emerald-600 dark:text-emerald-400'],
            ['High/Highest', s.highPriority, 'text-red-600 dark:text-red-400']
          ].map(([label, num, cls]) => (
            <div key={label} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
              <div className={`text-xl font-bold ${cls}`}>{num}</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
            </div>
          ))}
        </div>
      );
    }
    if (['assigned_to_me', 'created_by_me', 'upcoming_deadlines', 'overdue_issues'].includes(type)) {
      const items = val || [];
      return items.length === 0 ? (
        <p className="text-xs text-slate-400 py-3">Nothing to show right now.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map(i => (
            <Link key={i._id} to={`/project-collaboration/p/${i.projectKey}/issues/${i.key}`} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs">
              <span className="truncate"><strong className="font-mono text-primary-600 mr-1.5">{i.key}</strong>{i.summary}</span>
              <span className="text-[10px] text-slate-400 shrink-0">{i.dueDate ? new Date(i.dueDate).toLocaleDateString() : i.priority}</span>
            </Link>
          ))}
        </div>
      );
    }
    if (type === 'recently_viewed') {
      const items = val || [];
      return items.length === 0 ? <p className="text-xs text-slate-400 py-3">No recently viewed projects.</p> : (
        <div className="space-y-1.5">
          {items.map(p => (
            <Link key={p._id} to={`/project-collaboration/p/${p.key}/overview`} className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs">
              <span className="font-medium">{p.name}</span>
              <span className="font-mono text-slate-400">{p.key}</span>
            </Link>
          ))}
        </div>
      );
    }
    if (['sprint_progress', 'project_progress', 'epic_progress', 'release_progress'].includes(type)) {
      const items = val || [];
      return items.length === 0 ? <p className="text-xs text-slate-400 py-3">No active entries yet.</p> : (
        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div key={item._id || item.key || idx} className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="font-medium truncate">{item.name || `${item.key}: ${item.summary}`}</span>
                <span className="font-mono text-slate-500">{item.done}/{item.total} ({item.percent}%)</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-primary-600 rounded-full" style={{ width: `${item.percent}%` }} />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (type === 'team_workload') {
      const items = val || [];
      return items.length === 0 ? <p className="text-xs text-slate-400 py-3">No open assignments.</p> : (
        <div className="space-y-1.5 text-xs">
          {items.map(row => (
            <div key={row.name} className="flex justify-between px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/60">
              <span>{row.name}</span>
              <span className="font-mono font-semibold">{row.open} open</span>
            </div>
          ))}
        </div>
      );
    }
    const acts = val || [];
    return acts.length === 0 ? <p className="text-xs text-slate-400 py-3">No recent activity.</p> : (
      <div className="space-y-1.5 text-xs">
        {acts.map(a => (
          <div key={a._id} className="py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
            <strong className="text-slate-800 dark:text-slate-200">{a.actor?.name || 'User'}</strong>{' '}
            <span className="text-slate-500">{a.summary}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Dashboards</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Customizable private, project, and shared dashboards powered by live data.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeDash && isOwner && (
            <button type="button" onClick={() => setAddWidgetOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium">
              <Plus className="w-3.5 h-3.5" /> Add Widget
            </button>
          )}
          <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Dashboard
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 items-start">
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
          {dashboards.length === 0 ? (
            <p className="text-xs text-slate-400 p-4 text-center">Create your first dashboard.</p>
          ) : dashboards.map(d => (
            <div key={d._id} className={`flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs ${activeId === d._id ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
              <button type="button" onClick={() => setSelectedId(d._id)} className="flex-1 text-left truncate">
                <div className="flex items-center gap-1 truncate">
                  {d.isDefault && <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />}
                  <span className="truncate">{d.name}</span>
                </div>
                <div className="text-[10px] font-normal text-slate-400 capitalize">{d.visibility}</div>
              </button>
              {d.isOwner && (
                <button type="button" onClick={() => handleDeleteDashboard(d)} aria-label={`Delete ${d.name}`} className="p-1 text-slate-400 hover:text-red-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </aside>

        <section className="xl:col-span-4">
          {!activeDash ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
              <PieChart className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">No dashboard selected</p>
              <p className="mt-1">Create a custom dashboard to arrange widgets across your projects.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {(activeDash.widgets || []).map((w, idx) => (
                <div key={w.id} className={`${SIZE_CLASSES[w.size] || 'lg:col-span-6'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {w.title || WIDGET_LABELS[w.type] || w.type}
                    </h2>
                    {isOwner && (
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => handleMove(idx, -1)} disabled={idx === 0} aria-label="Move widget left" className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowLeft className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => handleMove(idx, 1)} disabled={idx === activeDash.widgets.length - 1} aria-label="Move widget right" className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowRight className="w-3.5 h-3.5" /></button>
                        <select aria-label={`Resize ${w.title || w.type}`} value={w.size} onChange={(e) => handleResize(idx, e.target.value)} className="h-6 px-1 text-[10px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                          <option value="sm">1/3</option>
                          <option value="md">1/2</option>
                          <option value="lg">2/3</option>
                          <option value="full">Full</option>
                        </select>
                        <button type="button" onClick={() => handleRemoveWidget(idx)} aria-label={`Remove ${w.title || w.type}`} className="p-1 text-slate-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </div>
                  {renderWidgetBody(w.type)}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">New Dashboard</h3>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="db-name" className="block text-xs font-semibold mb-1">Name *</label>
              <input id="db-name" required value={newDash.name} onChange={(e) => setNewDash(d => ({ ...d, name: e.target.value }))} placeholder="Sprint Command Center" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="db-vis" className="block text-xs font-semibold mb-1">Visibility</label>
                <select id="db-vis" value={newDash.visibility} onChange={(e) => setNewDash(d => ({ ...d, visibility: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="private">Private</option>
                  <option value="project">Project</option>
                  <option value="shared">Shared</option>
                </select>
              </div>
              <div>
                <label htmlFor="db-proj" className="block text-xs font-semibold mb-1">Scope Project</label>
                <select id="db-proj" required={newDash.visibility === 'project'} value={newDash.projectId} onChange={(e) => setNewDash(d => ({ ...d, projectId: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">All accessible</option>
                  {projects.map(p => <option key={p.key} value={p.key}>{p.key}</option>)}
                </select>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs">
              <input type="checkbox" checked={newDash.isDefault} onChange={(e) => setNewDash(d => ({ ...d, isDefault: e.target.checked }))} />
              Set as default dashboard
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Create</button>
            </div>
          </form>
        </div>
      )}

      {addWidgetOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Add Widget</h3>
              <button type="button" onClick={() => setAddWidgetOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="wg-type" className="block text-xs font-semibold mb-1">Widget Type</label>
              <select id="wg-type" value={newWidgetType} onChange={(e) => setNewWidgetType(e.target.value)} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                {Object.entries(WIDGET_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="wg-size" className="block text-xs font-semibold mb-1">Width</label>
              <select id="wg-size" value={newWidgetSize} onChange={(e) => setNewWidgetSize(e.target.value)} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                <option value="sm">1/3 width</option>
                <option value="md">1/2 width</option>
                <option value="lg">2/3 width</option>
                <option value="full">Full width</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAddWidgetOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="button" onClick={handleAddWidget} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Add</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardsView;

