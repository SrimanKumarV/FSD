import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Plus,
  Search,
  Zap,
  ChevronDown,
  ChevronRight,
  Layers,
  CheckSquare
} from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';
import { ISSUE_TYPE_META, PRIORITY_META } from '../constants/workspaceConstants';

const BacklogView = ({ projectKey, onOpenCreateIssue }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [epicFilter, setEpicFilter] = useState('');
  const [showEpicsPanel, setShowEpicsPanel] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkPriority, setBulkPriority] = useState('');
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkSprint, setBulkSprint] = useState('');
  const [collapsedSections, setCollapsedSections] = useState({});
  const [dragIssueId, setDragIssueId] = useState(null);

  const backlogQuery = useQuery(
    ['workspace-backlog', projectKey, search, epicFilter],
    () => workspaceApi.getBacklog(projectKey, { search: search.trim(), epic: epicFilter }),
    { staleTime: 10000 }
  );

  const data = backlogQuery.data;
  const project = data?.project;
  const sprints = data?.sprints || [];
  const backlog = data?.backlog || [];
  const epics = data?.epics || [];
  const members = data?.members || [];
  const permissions = project?.permissions || [];
  const canCreate = permissions.includes('create_issue');
  const canEdit = permissions.includes('edit_issue');

  const refresh = () => {
    queryClient.invalidateQueries(['workspace-backlog', projectKey]);
    queryClient.invalidateQueries(['workspace-board', projectKey]);
    queryClient.invalidateQueries(['workspace-overview', projectKey]);
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleDropIntoSprint = async (targetSprintId) => {
    if (!dragIssueId || !canEdit) return;
    try {
      await workspaceApi.moveBoardIssue(projectKey, {
        issueId: dragIssueId,
        targetSprintId: targetSprintId || 'backlog'
      });
      toast.success(targetSprintId ? 'Moved issue into sprint.' : 'Moved issue to backlog.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to move issue.');
    } finally {
      setDragIssueId(null);
    }
  };

  const handleBulkApply = async () => {
    const updates = {};
    if (bulkPriority) updates.priority = bulkPriority;
    if (bulkAssignee) updates.assignee = bulkAssignee === 'unassigned' ? null : bulkAssignee;
    if (bulkSprint) updates.sprint = bulkSprint === 'backlog' ? null : bulkSprint;
    if (Object.keys(updates).length === 0) {
      toast.error('Choose at least one bulk update field.');
      return;
    }
    try {
      const res = await workspaceApi.bulkUpdateBacklog(projectKey, selectedIds, updates);
      toast.success(`Updated ${res.modifiedCount} issue(s).`);
      setSelectedIds([]);
      setBulkPriority('');
      setBulkAssignee('');
      setBulkSprint('');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Bulk update failed.');
    }
  };

  const renderIssueRow = (issue) => {
    const typeMeta = ISSUE_TYPE_META[issue.issueType] || ISSUE_TYPE_META.task;
    const prioMeta = PRIORITY_META[issue.priority] || PRIORITY_META.medium;
    const isChecked = selectedIds.includes(issue._id);

    return (
      <div
        key={issue._id}
        draggable={canEdit}
        onDragStart={(e) => {
          setDragIssueId(issue._id);
          e.dataTransfer.setData('text/plain', issue._id);
        }}
        onDragEnd={() => setDragIssueId(null)}
        className={`flex items-center gap-2.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
          isChecked ? 'bg-primary-50/40 dark:bg-primary-900/20' : 'bg-white dark:bg-slate-900'
        }`}
      >
        {canEdit && (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => toggleSelect(issue._id)}
            aria-label={`Select ${issue.key}`}
            className="rounded border-slate-300 text-primary-600 shrink-0"
          />
        )}
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: typeMeta.color }} title={typeMeta.label} />
        <button
          type="button"
          onClick={() => navigate(`/project-collaboration/p/${projectKey}/issues/${issue.key}`)}
          className="font-mono font-semibold text-primary-600 dark:text-primary-400 hover:underline shrink-0"
        >
          {issue.key}
        </button>
        <button
          type="button"
          onClick={() => navigate(`/project-collaboration/p/${projectKey}/issues/${issue.key}`)}
          className="flex-1 min-w-0 text-left truncate font-medium text-slate-800 dark:text-slate-200 hover:text-primary-600"
        >
          {issue.summary}
        </button>
        {issue.epic && (
          <span className="hidden md:inline px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 text-[10px] font-medium shrink-0">
            {issue.epic.key}
          </span>
        )}
        <span className={`hidden sm:inline px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${prioMeta.badge}`}>
          {prioMeta.label}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300 shrink-0">
          {issue.status}
        </span>
        <span className="hidden sm:flex w-6 h-5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold items-center justify-center shrink-0">
          {issue.storyPoints ?? '–'}
        </span>
        <span className="hidden lg:inline w-24 truncate text-right text-[11px] text-slate-500 shrink-0">
          {issue.assignee?.name || 'Unassigned'}
        </span>
      </div>
    );
  };

  if (backlogQuery.isLoading) {
    return <div className="h-96 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Backlog</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Plan sprints, filter by epic, bulk-edit issues, and drag items between sprints and backlog.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEpicsPanel(v => !v)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Zap className="w-3.5 h-3.5 text-violet-500" />
            Epics ({epics.length})
          </button>
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => onOpenCreateIssue(projectKey, 'epic')}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Epic
              </button>
              <button
                type="button"
                onClick={() => onOpenCreateIssue(projectKey, 'story')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Create Issue
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search backlog issues..."
          aria-label="Search backlog issues"
          className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
        />
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && canEdit && (
        <div className="rounded-xl border border-primary-300 dark:border-primary-700 bg-primary-50/70 dark:bg-primary-900/20 p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-primary-800 dark:text-primary-200 mr-2">
            {selectedIds.length} selected
          </span>
          <select aria-label="Bulk priority" value={bulkPriority} onChange={(e) => setBulkPriority(e.target.value)} className="h-8 px-2 rounded border bg-white dark:bg-slate-900">
            <option value="">Set priority...</option>
            {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select aria-label="Bulk assignee" value={bulkAssignee} onChange={(e) => setBulkAssignee(e.target.value)} className="h-8 px-2 rounded border bg-white dark:bg-slate-900">
            <option value="">Set assignee...</option>
            <option value="unassigned">Unassigned</option>
            {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
          </select>
          <select aria-label="Bulk sprint" value={bulkSprint} onChange={(e) => setBulkSprint(e.target.value)} className="h-8 px-2 rounded border bg-white dark:bg-slate-900">
            <option value="">Move to sprint...</option>
            <option value="backlog">Backlog</option>
            {sprints.map(sp => <option key={sp._id} value={sp._id}>{sp.name}</option>)}
          </select>
          <button type="button" onClick={handleBulkApply} className="h-8 px-3 rounded bg-primary-600 text-white font-semibold">
            Apply
          </button>
          <button type="button" onClick={() => setSelectedIds([])} className="h-8 px-2 text-slate-500 hover:underline">
            Clear
          </button>
        </div>
      )}

      {/* Main Split: Epics Panel + Sprints/Backlog */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {showEpicsPanel && (
          <aside className="w-full lg:w-64 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Epics</h2>
              {epicFilter && (
                <button type="button" onClick={() => setEpicFilter('')} className="text-[11px] text-primary-600 hover:underline">
                  Clear
                </button>
              )}
            </div>
            {epics.length === 0 ? (
              <p className="text-xs text-slate-400 px-1 py-4 text-center">No epics yet.</p>
            ) : (
              <div className="space-y-1.5">
                {epics.map(ep => {
                  const active = epicFilter === ep._id;
                  return (
                    <button
                      key={ep._id}
                      type="button"
                      onClick={() => setEpicFilter(active ? '' : ep._id)}
                      className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-violet-400 bg-violet-50 dark:bg-violet-900/20'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-semibold text-violet-600 dark:text-violet-400">{ep.key}</span>
                        <span className="text-slate-500">{ep.completedIssues}/{ep.totalIssues}</span>
                      </div>
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">{ep.summary}</div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-violet-500 rounded-full" style={{ width: `${ep.progressPercent}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full space-y-4">
          {/* Sprint Buckets */}
          {sprints.map(sp => {
            const isCollapsed = Boolean(collapsedSections[sp._id]);
            return (
              <section
                key={sp._id}
                onDragOver={(e) => { if (canEdit) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); handleDropIntoSprint(sp._id); }}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCollapsedSections(prev => ({ ...prev, [sp._id]: !prev[sp._id] }))}
                    className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100"
                  >
                    {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    <span>{sp.name}</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${
                      sp.status === 'active'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}>
                      {sp.status}
                    </span>
                    <span className="text-xs font-normal text-slate-500">({sp.issueCount} issues · {sp.committedPoints} pts)</span>
                  </button>
                </div>
                {!isCollapsed && (
                  sp.issues.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Drag issues here to plan this sprint.
                    </div>
                  ) : (
                    <div>{sp.issues.map(renderIssueRow)}</div>
                  )
                )}
              </section>
            );
          })}

          {/* Unscheduled Backlog */}
          <section
            onDragOver={(e) => { if (canEdit) e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); handleDropIntoSprint(null); }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Layers className="w-4 h-4 text-slate-500" />
                <span>Backlog</span>
                <span className="text-xs font-normal text-slate-500">({backlog.length} issues)</span>
              </div>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => onOpenCreateIssue(projectKey, 'task')}
                  className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add issue
                </button>
              )}
            </div>
            {backlog.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400 space-y-2">
                <CheckSquare className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p>No unscheduled backlog issues.</p>
              </div>
            ) : (
              <div>{backlog.map(renderIssueRow)}</div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

export default BacklogView;
