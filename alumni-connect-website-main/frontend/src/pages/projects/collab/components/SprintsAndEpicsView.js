import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Zap,
  Plus,
  Play,
  CheckCircle2,
  Trash2,
  Calendar,
  History,
  X,
  Unlink,
  RotateCcw,
  Pencil
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';
import CompactDateField from './CompactDateField';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

const SprintsAndEpicsView = ({ projectKey, onOpenCreateIssue }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('sprints');

  const [createSprintOpen, setCreateSprintOpen] = useState(false);
  const [sprintForm, setSprintForm] = useState({ name: '', goal: '', startDate: '', endDate: '' });

  const [startTarget, setStartTarget] = useState(null);
  const [startDates, setStartDates] = useState({ startDate: '', endDate: '' });

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', goal: '', startDate: '', endDate: '' });

  const [completeTarget, setCompleteTarget] = useState(null);
  const [moveDestination, setMoveDestination] = useState('backlog');

  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopenStatus, setReopenStatus] = useState('planned');
  const [restoreIssues, setRestoreIssues] = useState(true);

  const [epicForm, setEpicForm] = useState({ summary: '', description: '', startDate: '', dueDate: '' });
  const [createEpicOpen, setCreateEpicOpen] = useState(false);

  const sprintsQuery = useQuery(
    ['workspace-sprints', projectKey],
    () => workspaceApi.listSprints(projectKey),
    { staleTime: 10000 }
  );

  const epicsQuery = useQuery(
    ['workspace-epics', projectKey],
    () => workspaceApi.listEpics(projectKey),
    { staleTime: 10000 }
  );

  const refresh = () => {
    queryClient.invalidateQueries(['workspace-sprints', projectKey]);
    queryClient.invalidateQueries(['workspace-epics', projectKey]);
    queryClient.invalidateQueries(['workspace-backlog', projectKey]);
    queryClient.invalidateQueries(['workspace-board', projectKey]);
    queryClient.invalidateQueries(['workspace-overview', projectKey]);
  };

  const sprints = sprintsQuery.data?.sprints || [];
  const permissions = sprintsQuery.data?.permissions || [];
  const canManageSprint = permissions.includes('manage_sprint');
  const canManageEpic = permissions.includes('manage_epic');

  const activeSprint = sprints.find(s => s.status === 'active');
  const plannedSprints = sprints.filter(s => s.status === 'planned');
  const completedSprints = sprints.filter(s => s.status === 'completed');
  const epics = epicsQuery.data?.epics || [];

  const handleCreateSprint = async (e) => {
    e.preventDefault();
    try {
      await workspaceApi.createSprint({
        projectId: projectKey,
        name: sprintForm.name.trim(),
        goal: sprintForm.goal.trim(),
        startDate: sprintForm.startDate || null,
        endDate: sprintForm.endDate || null
      });
      toast.success(`Created sprint "${sprintForm.name.trim()}"`);
      setSprintForm({ name: '', goal: '', startDate: '', endDate: '' });
      setCreateSprintOpen(false);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create sprint.');
    }
  };

  const handleStartSprint = async (e) => {
    e.preventDefault();
    if (!startTarget) return;
    try {
      await workspaceApi.startSprint(startTarget._id, startDates);
      toast.success(`Started "${startTarget.name}"!`);
      setStartTarget(null);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to start sprint.');
    }
  };

  const openEditSprint = (sp) => {
    setEditTarget(sp);
    setEditForm({
      name: sp.name || '',
      goal: sp.goal || '',
      startDate: sp.startDate ? new Date(sp.startDate).toISOString().slice(0, 10) : '',
      endDate: sp.endDate ? new Date(sp.endDate).toISOString().slice(0, 10) : ''
    });
  };

  const handleUpdateSprint = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await workspaceApi.updateSprint(editTarget._id, {
        name: editForm.name,
        goal: editForm.goal,
        startDate: editForm.startDate || null,
        endDate: editForm.endDate || null
      });
      toast.success(`Updated sprint "${editForm.name}".`);
      setEditTarget(null);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update sprint.');
    }
  };

  const handleCompleteSprint = async (e) => {
    e.preventDefault();
    if (!completeTarget) return;
    try {
      await workspaceApi.completeSprint(completeTarget._id, moveDestination);
      toast.success(`Completed "${completeTarget.name}"!`);
      setCompleteTarget(null);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to complete sprint.');
    }
  };

  const handleReopenSprint = async (e) => {
    e.preventDefault();
    if (!reopenTarget) return;
    try {
      const res = await workspaceApi.reopenSprint(reopenTarget._id, {
        targetStatus: reopenStatus,
        restoreIssues
      });
      toast.success(`Marked "${reopenTarget.name}" as incomplete (${reopenStatus})${res.restoredIssues ? ` · restored ${res.restoredIssues} issue(s)` : ''}.`);
      setReopenTarget(null);
      setTab('sprints');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to reopen sprint.');
    }
  };

  const handleDeleteSprint = async (sp) => {
    const ok = await confirm({
      title: 'Delete Empty Sprint',
      description: `Delete planned sprint "${sp.name}"?`,
      confirmLabel: 'Delete',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteSprint(sp._id);
      toast.success(`Deleted "${sp.name}".`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot delete sprint.');
    }
  };

  const handleCreateEpic = async (e) => {
    e.preventDefault();
    try {
      await workspaceApi.createEpic({
        projectId: projectKey,
        summary: epicForm.summary.trim(),
        description: epicForm.description.trim(),
        startDate: epicForm.startDate || null,
        dueDate: epicForm.dueDate || null
      });
      toast.success('Epic created.');
      setEpicForm({ summary: '', description: '', startDate: '', dueDate: '' });
      setCreateEpicOpen(false);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create epic.');
    }
  };

  const handleUnlink = async (epicId, issueId) => {
    try {
      await workspaceApi.unlinkIssueFromEpic(epicId, issueId);
      toast.success('Story removed from epic.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove story.');
    }
  };

  if (sprintsQuery.isLoading) {
    return <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Sprints & Epics</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Execute timeboxed sprints, preserve sprint history, and track epic completion rollups.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageEpic && (
            <button type="button" onClick={() => setCreateEpicOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium">
              <Plus className="w-3.5 h-3.5" /> New Epic
            </button>
          )}
          {canManageSprint && (
            <button type="button" onClick={() => setCreateSprintOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Create Sprint
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'sprints', label: `Active & Planned (${(activeSprint ? 1 : 0) + plannedSprints.length})`, icon: Zap },
          { id: 'history', label: `Sprint History (${completedSprints.length})`, icon: History },
          { id: 'epics', label: `Epics (${epics.length})`, icon: CheckCircle2 }
        ].map(t => {
          const Ic = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                tab === t.id ? 'border-primary-600 text-primary-600 dark:text-primary-400' : 'border-transparent text-slate-500'
              }`}
            >
              <Ic className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Active & Planned Sprints */}
      {tab === 'sprints' && (
        <div className="space-y-4">
          {activeSprint ? (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{activeSprint.name}</h2>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Active</span>
                  </div>
                  {activeSprint.goal && <p className="text-xs text-slate-500 mt-0.5">{activeSprint.goal}</p>}
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                    <Calendar className="w-3 h-3" /> {fmtDate(activeSprint.startDate)} → {fmtDate(activeSprint.endDate)}
                  </div>
                </div>
                {canManageSprint && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditSprint(activeSprint)}
                      aria-label={`Edit ${activeSprint.name}`}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => { setCompleteTarget(activeSprint); setMoveDestination(plannedSprints[0]?._id || 'backlog'); }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Complete Sprint
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                {[
                  { label: 'Committed Pts', value: activeSprint.metrics.committedPoints },
                  { label: 'Completed Pts', value: activeSprint.metrics.completedPoints },
                  { label: 'Remaining Pts', value: activeSprint.metrics.remainingPoints },
                  { label: 'Added After Start', value: activeSprint.metrics.addedAfterStart },
                  { label: 'Removed', value: activeSprint.metrics.removedAfterStart }
                ].map(st => (
                  <div key={st.label} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500">{st.label}</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">{st.value}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>{activeSprint.metrics.completedIssues} / {activeSprint.metrics.totalIssues} issues done</span>
                  <span className="font-semibold">{activeSprint.metrics.progressPercent}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${activeSprint.metrics.progressPercent}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              No active sprint right now. Start a planned sprint below to begin tracking execution metrics.
            </div>
          )}

          {/* Planned Sprints */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Planned Sprints ({plannedSprints.length})</h3>
            {plannedSprints.length === 0 ? (
              <p className="text-xs text-slate-400">No planned sprints yet.</p>
            ) : (
              plannedSprints.map(sp => (
                <div key={sp._id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{sp.name}</div>
                    {sp.goal && <p className="text-xs text-slate-500">{sp.goal}</p>}
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {sp.metrics.totalIssues} issue{sp.metrics.totalIssues === 1 ? '' : 's'} · {sp.metrics.committedPoints} pts · {fmtDate(sp.startDate)} → {fmtDate(sp.endDate)}
                    </div>
                  </div>
                  {canManageSprint && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setStartTarget(sp);
                          setStartDates({
                            startDate: sp.startDate ? new Date(sp.startDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
                            endDate: sp.endDate ? new Date(sp.endDate).toISOString().slice(0, 10) : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
                          });
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5" /> Start Sprint
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditSprint(sp)}
                        aria-label={`Edit ${sp.name}`}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteSprint(sp)} aria-label={`Delete ${sp.name}`} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* History */}
      {tab === 'history' && (
        <div className="space-y-3">
          {completedSprints.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-xs text-slate-500">
              No completed sprints recorded yet. Completed sprint snapshots are preserved permanently.
            </div>
          ) : (
            completedSprints.map(sp => (
              <div key={sp._id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">{sp.name}</h3>
                    <div className="text-[11px] text-slate-500">Completed {fmtDate(sp.completedAt)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {sp.metrics.completedPoints} / {sp.metrics.committedPoints} pts
                    </span>
                    {canManageSprint && (
                      <button
                        type="button"
                        onClick={() => {
                          setReopenTarget(sp);
                          setReopenStatus(activeSprint ? 'planned' : 'active');
                          setRestoreIssues(true);
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 text-xs font-semibold transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Mark as Incomplete
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {sp.metrics.completedIssues} completed · {sp.metrics.unfinishedIssues} unfinished (moved to <strong>{sp.completedSummary?.movedTo || 'backlog'}</strong>) · +{sp.metrics.addedAfterStart} added after start
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Epics */}
      {tab === 'epics' && (
        <div className="space-y-3">
          {epics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-xs text-slate-500">
              No epics created yet. Use "New Epic" to group related stories and track rollups.
            </div>
          ) : (
            epics.map(ep => (
              <div key={ep._id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-violet-600 dark:text-violet-400">{ep.key}</span>
                      <Link to={`/project-collaboration/p/${projectKey}/issues/${ep.key}`} className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:underline">
                        {ep.summary}
                      </Link>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Owner: {ep.assignee?.name || 'Unassigned'} · {fmtDate(ep.startDate)} → {fmtDate(ep.dueDate)}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {ep.metrics.completedIssues}/{ep.metrics.totalIssues} ({ep.metrics.progressPercent}%)
                  </div>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-violet-500 rounded-full" style={{ width: `${ep.metrics.progressPercent}%` }} />
                </div>
                {ep.children?.length > 0 && (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs pt-1">
                    {ep.children.map(ch => (
                      <li key={ch._id} className="py-1.5 flex items-center justify-between gap-2">
                        <Link to={`/project-collaboration/p/${projectKey}/issues/${ch.key}`} className="hover:underline truncate">
                          <span className="font-mono text-primary-600 mr-1.5">{ch.key}</span>{ch.summary}
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] uppercase">{ch.status}</span>
                          {canManageEpic && (
                            <button type="button" onClick={() => handleUnlink(ep._id, ch._id)} aria-label={`Unlink ${ch.key}`} className="text-slate-400 hover:text-red-600">
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Create Sprint Modal */}
      {createSprintOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSprint} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Create Sprint</h3>
              <button type="button" onClick={() => setCreateSprintOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="sp-name" className="block text-xs font-semibold mb-1">Sprint Name *</label>
              <input id="sp-name" required value={sprintForm.name} onChange={(e) => setSprintForm(f => ({ ...f, name: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" placeholder="e.g. Sprint 1 — Auth" />
            </div>
            <div>
              <label htmlFor="sp-goal" className="block text-xs font-semibold mb-1">Sprint Goal</label>
              <textarea id="sp-goal" rows={2} value={sprintForm.goal} onChange={(e) => setSprintForm(f => ({ ...f, goal: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sp-start" className="block text-xs font-semibold mb-1.5">Start Date</label>
                <CompactDateField id="sp-start" value={sprintForm.startDate} onChange={(val) => setSprintForm(f => ({ ...f, startDate: val }))} placeholder="Pick start" ariaLabel="Sprint start date" />
              </div>
              <div>
                <label htmlFor="sp-end" className="block text-xs font-semibold mb-1.5">End Date</label>
                <CompactDateField id="sp-end" value={sprintForm.endDate} onChange={(val) => setSprintForm(f => ({ ...f, endDate: val }))} placeholder="Pick end" ariaLabel="Sprint end date" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateSprintOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Sprint Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleUpdateSprint} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Edit Sprint</h3>
              <button type="button" onClick={() => setEditTarget(null)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="ed-name" className="block text-xs font-semibold mb-1">Sprint Name *</label>
              <input id="ed-name" required value={editForm.name} onChange={(e) => setEditForm(f => ({ ...f, name: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label htmlFor="ed-goal" className="block text-xs font-semibold mb-1">Sprint Goal</label>
              <textarea id="ed-goal" rows={2} value={editForm.goal} onChange={(e) => setEditForm(f => ({ ...f, goal: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ed-start" className="block text-xs font-semibold mb-1.5">Start Date</label>
                <CompactDateField id="ed-start" value={editForm.startDate} onChange={(val) => setEditForm(f => ({ ...f, startDate: val }))} placeholder="Pick start" ariaLabel="Edit sprint start date" />
              </div>
              <div>
                <label htmlFor="ed-end" className="block text-xs font-semibold mb-1.5">End Date</label>
                <CompactDateField id="ed-end" value={editForm.endDate} onChange={(val) => setEditForm(f => ({ ...f, endDate: val }))} placeholder="Pick end" ariaLabel="Edit sprint end date" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* Start Sprint Modal */}
      {startTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleStartSprint} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h3 className="text-base font-bold">Start "{startTarget.name}"</h3>
            <p className="text-xs text-slate-500">Confirm sprint dates. Current issue points ({startTarget.metrics.committedPoints} pts) will be snapshotted as your commitment.</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="st-start" className="block text-xs font-semibold mb-1.5">Start Date *</label>
                <CompactDateField id="st-start" required allowClear={false} value={startDates.startDate} onChange={(val) => setStartDates(d => ({ ...d, startDate: val }))} placeholder="Pick start" ariaLabel="Sprint start date" />
              </div>
              <div>
                <label htmlFor="st-end" className="block text-xs font-semibold mb-1.5">End Date *</label>
                <CompactDateField id="st-end" required allowClear={false} value={startDates.endDate} onChange={(val) => setStartDates(d => ({ ...d, endDate: val }))} placeholder="Pick end" ariaLabel="Sprint end date" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStartTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Start Sprint</button>
            </div>
          </form>
        </div>
      )}

      {/* Complete Sprint Modal */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCompleteSprint} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h3 className="text-base font-bold">Complete "{completeTarget.name}"</h3>
            <p className="text-xs text-slate-500">
              {completeTarget.metrics.completedIssues} issue(s) completed, <strong>{completeTarget.metrics.unfinishedIssues}</strong> unfinished. Where should unfinished issues go?
            </p>
            <div>
              <label htmlFor="cmp-dest" className="block text-xs font-semibold mb-1">Move unfinished issues to</label>
              <select id="cmp-dest" value={moveDestination} onChange={(e) => setMoveDestination(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                <option value="backlog">Backlog</option>
                {plannedSprints.map(sp => <option key={sp._id} value={sp._id}>{sp.name}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompleteTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Complete Sprint</button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Completed Sprint as Incomplete Modal */}
      {reopenTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleReopenSprint} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h3 className="text-base font-bold">Mark "{reopenTarget.name}" as Incomplete</h3>
            <p className="text-xs text-slate-500">
              Reopen this sprint and clear its completion snapshot. Choose whether to move it back to <strong>Planned</strong> or <strong>Active</strong>.
            </p>
            <div>
              <label htmlFor="reopen-status" className="block text-xs font-semibold mb-1">Reopen status</label>
              <select id="reopen-status" value={reopenStatus} onChange={(e) => setReopenStatus(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                <option value="planned">Planned (safe if another sprint is active)</option>
                <option value="active" disabled={Boolean(activeSprint)}>
                  Active{activeSprint ? ` (unavailable — "${activeSprint.name}" is active)` : ''}
                </option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={restoreIssues} onChange={(e) => setRestoreIssues(e.target.checked)} />
              <span>Roll back all assigned work (completed and unfinished issues with their story points) into this sprint</span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReopenTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">Mark as Incomplete</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Epic Modal */}
      {createEpicOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateEpic} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Create Epic</h3>
              <button type="button" onClick={() => setCreateEpicOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="ep-sum" className="block text-xs font-semibold mb-1">Epic Name *</label>
              <input id="ep-sum" required value={epicForm.summary} onChange={(e) => setEpicForm(f => ({ ...f, summary: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label htmlFor="ep-desc" className="block text-xs font-semibold mb-1">Description</label>
              <textarea id="ep-desc" rows={2} value={epicForm.description} onChange={(e) => setEpicForm(f => ({ ...f, description: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ep-start" className="block text-xs font-semibold mb-1.5">Start Date</label>
                <CompactDateField id="ep-start" value={epicForm.startDate} onChange={(val) => setEpicForm(f => ({ ...f, startDate: val }))} placeholder="Pick start" ariaLabel="Epic start date" />
              </div>
              <div>
                <label htmlFor="ep-due" className="block text-xs font-semibold mb-1.5">Target Date</label>
                <CompactDateField id="ep-due" value={epicForm.dueDate} onChange={(val) => setEpicForm(f => ({ ...f, dueDate: val }))} placeholder="Pick target" ariaLabel="Epic target date" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateEpicOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold">Create Epic</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default SprintsAndEpicsView;
