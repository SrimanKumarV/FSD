import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Search,
  RefreshCw,
  SlidersHorizontal,
  Plus,
  Settings2,
  X,
  AlertTriangle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';
import { PRIORITY_META } from '../constants/workspaceConstants';
import IssueCard from './IssueCard';

const CARD_PREFS_KEY = 'alumnex_collab_card_prefs';

const DEFAULT_CARD_PREFS = {
  showLabels: true,
  showPoints: true,
  showDueDate: true,
  showAssignee: true
};

const BoardView = ({ projectKey, onOpenCreateIssue }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [groupBy, setGroupBy] = useState('none');
  const [sprintScope, setSprintScope] = useState('');
  const [draggedIssue, setDraggedIssue] = useState(null);
  const [dragOverColId, setDragOverColId] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [configCols, setConfigCols] = useState([]);
  const [savingConfig, setSavingConfig] = useState(false);
  const [localIssues, setLocalIssues] = useState(null);

  const [cardPrefs, setCardPrefs] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CARD_PREFS_KEY) || '{}');
      return { ...DEFAULT_CARD_PREFS, ...saved };
    } catch {
      return DEFAULT_CARD_PREFS;
    }
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const boardQuery = useQuery(
    ['workspace-board', projectKey, debouncedSearch, assigneeFilter, priorityFilter, typeFilter, sprintScope],
    () => workspaceApi.getBoard(projectKey, {
      search: debouncedSearch.trim(),
      assignee: assigneeFilter,
      priority: priorityFilter,
      issueType: typeFilter,
      sprintId: sprintScope
    }),
    {
      staleTime: 10000,
      onSuccess: () => setLocalIssues(null)
    }
  );

  const togglePref = (key) => {
    setCardPrefs(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(CARD_PREFS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const boardData = boardQuery.data;
  const project = boardData?.project;
  const columns = useMemo(() => boardData?.columns || [], [boardData]);
  const issues = useMemo(() => localIssues ?? (boardData?.issues || []), [localIssues, boardData]);
  const members = boardData?.members || [];
  const epics = boardData?.epics || [];
  const permissions = project?.permissions || [];
  const canMove = permissions.includes('edit_issue') || permissions.includes('edit_own_issue');
  const canCreate = permissions.includes('create_issue');
  const canConfigure = permissions.includes('manage_settings');

  const swimlanes = useMemo(() => {
    if (groupBy === 'assignee') {
      const map = new Map();
      issues.forEach(i => {
        const key = i.assignee?._id || 'unassigned';
        const label = i.assignee?.name || 'Unassigned';
        if (!map.has(key)) map.set(key, { key, label, items: [] });
        map.get(key).items.push(i);
      });
      return Array.from(map.values());
    }
    if (groupBy === 'epic') {
      const map = new Map();
      issues.forEach(i => {
        const key = i.epic?._id || 'no_epic';
        const label = i.epic ? `${i.epic.key} — ${i.epic.summary}` : 'No Epic';
        if (!map.has(key)) map.set(key, { key, label, items: [] });
        map.get(key).items.push(i);
      });
      return Array.from(map.values());
    }
    return [{ key: 'all', label: null, items: issues }];
  }, [groupBy, issues]);

  const handleMoveToStatus = async (issue, toStatus) => {
    if (!issue || !toStatus || issue.status === toStatus) return;

    const previousIssues = [...issues];
    const targetCol = columns.find(c => c.statusIds.includes(toStatus));
    const optimistic = issues.map(i =>
      i._id === issue._id
        ? { ...i, status: toStatus, statusCategory: targetCol?.statusCategory || i.statusCategory }
        : i
    );
    setLocalIssues(optimistic);

    try {
      const res = await workspaceApi.moveBoardIssue(projectKey, {
        issueId: issue._id,
        toStatus,
        expectedVersion: issue.version
      });
      setLocalIssues(prev => (prev ? prev.map(i => (i._id === issue._id ? res.issue : i)) : null));
      queryClient.invalidateQueries(['workspace-board', projectKey]);
      queryClient.invalidateQueries(['workspace-overview', projectKey]);
      toast.success(`Moved ${issue.key} to ${targetCol?.name || toStatus}`);
    } catch (err) {
      // Automatic rollback on server rejection (403 workflow rule, 409 concurrency conflict, etc.)
      setLocalIssues(previousIssues);
      toast.error(err.response?.data?.message || `Failed to move ${issue.key}. Reverted.`);
      if (err.response?.status === 409) {
        queryClient.invalidateQueries(['workspace-board', projectKey]);
      }
    }
  };

  const handleDropOnColumn = (e, col) => {
    e.preventDefault();
    setDragOverColId(null);
    const id = draggedIssue?._id || e.dataTransfer.getData('text/plain');
    const issue = issues.find(i => i._id === id);
    setDraggedIssue(null);
    if (!issue || !col?.statusIds?.length) return;
    if (col.statusIds.includes(issue.status)) return;
    handleMoveToStatus(issue, col.statusIds[0]);
  };

  const openColumnConfig = () => {
    setConfigCols(columns.map(c => ({
      ...c,
      wipLimit: c.wipLimit ?? ''
    })));
    setConfigOpen(true);
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const payload = configCols.map((c, idx) => ({
        id: c.id,
        name: c.name.trim(),
        statusIds: c.statusIds,
        statusCategory: c.statusCategory,
        wipLimit: c.wipLimit === '' || c.wipLimit === null ? null : Number(c.wipLimit),
        order: idx
      }));
      await workspaceApi.updateBoardConfig(projectKey, payload);
      toast.success('Board columns updated.');
      setConfigOpen(false);
      queryClient.invalidateQueries(['workspace-board', projectKey]);
      queryClient.invalidateQueries(['workspace-project', projectKey]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to save column config.');
    } finally {
      setSavingConfig(false);
    }
  };

  if (boardQuery.isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-80 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ))}
      </div>
    );
  }

  if (boardQuery.isError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
        {boardQuery.error?.response?.data?.message || 'Unable to load project board.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {project?.template === 'scrum' ? 'Scrum Board' : 'Kanban Board'}
            </h1>
            {boardData?.activeSprint && sprintScope !== 'all' && (
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300">
                {boardData.activeSprint.name}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {issues.length} issue{issues.length === 1 ? '' : 's'} · Drag cards or use the move selector for keyboard/mobile updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => boardQuery.refetch()}
            aria-label="Refresh board"
            className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-4 h-4 ${boardQuery.isFetching ? 'animate-spin' : ''}`} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setCustomizeOpen(v => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Cards
            </button>
            {customizeOpen && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-3 z-30 space-y-2 text-xs">
                {[
                  { key: 'showLabels', label: 'Labels' },
                  { key: 'showPoints', label: 'Story Points' },
                  { key: 'showDueDate', label: 'Due Date' },
                  { key: 'showAssignee', label: 'Assignee Avatar' }
                ].map(opt => (
                  <label key={opt.key} className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(cardPrefs[opt.key])}
                      onChange={() => togglePref(opt.key)}
                      className="rounded border-slate-300 text-primary-600"
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            )}
          </div>

          {canConfigure && (
            <button
              type="button"
              onClick={openColumnConfig}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Columns
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={() => onOpenCreateIssue(projectKey, '')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Create
            </button>
          )}
        </div>
      </div>

      {/* Filters & Swimlanes */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Filter board issues..."
            aria-label="Filter board issues"
            className="w-full h-8 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>

        <select aria-label="Filter board by assignee" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All assignees</option>
          <option value="me">Only my issues</option>
          <option value="unassigned">Unassigned</option>
          {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
        </select>

        <select aria-label="Filter board by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All priorities</option>
          {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>

        <select aria-label="Filter board by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All types</option>
          {(project?.issueTypes || []).filter(t => t.id !== 'epic').map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>

        <select aria-label="Group board by" value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="none">Group: None</option>
          <option value="assignee">Group: Assignee</option>
          {epics.length > 0 && <option value="epic">Group: Epic</option>}
        </select>

        {project?.template === 'scrum' && (
          <select aria-label="Sprint scope" value={sprintScope} onChange={(e) => setSprintScope(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
            <option value="">Active sprint</option>
            <option value="all">All issues</option>
          </select>
        )}
      </div>

      {/* Columns Grid */}
      <div className="space-y-6">
        {swimlanes.map((lane) => (
          <div key={lane.key} className="space-y-2">
            {lane.label && (
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 px-1 flex items-center gap-2">
                <span>{lane.label}</span>
                <span className="text-slate-400 font-normal">({lane.items.length})</span>
              </div>
            )}

            <div className="flex gap-3 overflow-x-auto pb-3 snap-x">
              {columns.map((col) => {
                const colIssues = lane.items.filter(i => col.statusIds.includes(i.status));
                const overWip = col.wipLimit && colIssues.length > col.wipLimit;
                const isDragOver = dragOverColId === `${lane.key}-${col.id}`;
                return (
                  <section
                    key={col.id}
                    aria-label={`${col.name} column`}
                    onDragOver={(e) => {
                      if (!canMove) return;
                      e.preventDefault();
                      setDragOverColId(`${lane.key}-${col.id}`);
                    }}
                    onDragLeave={() => setDragOverColId(null)}
                    onDrop={(e) => handleDropOnColumn(e, col)}
                    className={`min-w-[270px] w-[280px] lg:flex-1 shrink-0 snap-start rounded-xl border p-2.5 flex flex-col gap-2.5 transition-colors ${
                      isDragOver
                        ? 'border-primary-500 bg-primary-50/40 dark:bg-primary-900/20'
                        : overWip
                          ? 'border-red-300 dark:border-red-800 bg-red-50/30 dark:bg-red-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between px-1 pt-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                          {col.name}
                        </h2>
                        <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                          overWip
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}>
                          {colIssues.length}{col.wipLimit ? `/${col.wipLimit}` : ''}
                        </span>
                        {overWip && <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0" title="WIP limit exceeded" />}
                      </div>
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => onOpenCreateIssue(projectKey, '')}
                          aria-label={`Quick create in ${col.name}`}
                          className="p-1 rounded text-slate-400 hover:text-primary-600 hover:bg-white dark:hover:bg-slate-800"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 min-h-[120px] flex-1">
                      {colIssues.map((issue) => (
                        <IssueCard
                          key={issue._id}
                          issue={issue}
                          projectKey={projectKey}
                          canMove={canMove}
                          cardPrefs={cardPrefs}
                          availableColumns={columns}
                          onOpen={(k) => navigate(`/project-collaboration/p/${projectKey}/issues/${k}`)}
                          onMoveToStatus={handleMoveToStatus}
                          onDragStart={(it) => setDraggedIssue(it)}
                          onDragEnd={() => { setDraggedIssue(null); setDragOverColId(null); }}
                        />
                      ))}
                      {colIssues.length === 0 && (
                        <div className="h-24 rounded-lg border border-dashed border-slate-300/80 dark:border-slate-700 flex items-center justify-center text-[11px] text-slate-400">
                          Drop issue here
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Column Config Modal */}
      {configOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Configure Board Columns</h3>
              <button type="button" onClick={() => setConfigOpen(false)} aria-label="Close column config" className="p-1 text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {configCols.map((col, idx) => (
                <div key={col.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 grid grid-cols-12 gap-2 items-center text-xs">
                  <div className="col-span-6">
                    <label htmlFor={`col-name-${idx}`} className="block text-[10px] text-slate-400 mb-0.5">Name</label>
                    <input
                      id={`col-name-${idx}`}
                      type="text"
                      value={col.name}
                      onChange={(e) => setConfigCols(prev => prev.map((c, i) => i === idx ? { ...c, name: e.target.value } : c))}
                      className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div className="col-span-3">
                    <label htmlFor={`col-wip-${idx}`} className="block text-[10px] text-slate-400 mb-0.5">WIP Limit</label>
                    <input
                      id={`col-wip-${idx}`}
                      type="number"
                      min="1"
                      max="500"
                      placeholder="∞"
                      value={col.wipLimit}
                      onChange={(e) => setConfigCols(prev => prev.map((c, i) => i === idx ? { ...c, wipLimit: e.target.value } : c))}
                      className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div className="col-span-3 pt-4 text-[10px] text-slate-400 truncate">
                    {col.statusIds.join(', ')}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setConfigOpen(false)} className="px-3.5 py-2 rounded-lg border text-xs font-medium">Cancel</button>
              <button type="button" disabled={savingConfig} onClick={handleSaveConfig} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold disabled:opacity-50">
                {savingConfig ? 'Saving...' : 'Save Columns'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BoardView;
