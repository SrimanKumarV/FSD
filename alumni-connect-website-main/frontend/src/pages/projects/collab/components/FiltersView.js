import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Filter,
  Search,
  Star,
  Plus,
  Trash2,
  Share2,
  Columns,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
  Code2,
  SlidersHorizontal
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';
import { ISSUE_TYPE_META, PRIORITY_META } from '../constants/workspaceConstants';

const RECENT_SEARCH_KEY = 'alumnex_collab_recent_searches';

const COLUMN_DEFS = [
  { id: 'key', label: 'Key' },
  { id: 'summary', label: 'Summary' },
  { id: 'issueType', label: 'Type' },
  { id: 'status', label: 'Status' },
  { id: 'priority', label: 'Priority' },
  { id: 'assignee', label: 'Assignee' },
  { id: 'reporter', label: 'Reporter' },
  { id: 'storyPoints', label: 'Pts' },
  { id: 'labels', label: 'Labels' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'epic', label: 'Epic' },
  { id: 'dueDate', label: 'Due Date' },
  { id: 'updatedAt', label: 'Updated' }
];

const DEFAULT_COLUMNS = ['key', 'summary', 'issueType', 'status', 'priority', 'assignee', 'storyPoints', 'dueDate'];

const JQL_SNIPPETS = [
  'status = "In Progress"',
  'assignee = currentUser()',
  'priority IN (high, highest)',
  'sprint IS EMPTY',
  'duedate >= startOfDay()',
  'ORDER BY priority DESC'
];

const loadRecentSearches = () => {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
};

const pushRecentSearch = (entry) => {
  if (!entry || !entry.trim()) return loadRecentSearches();
  const next = [entry.trim(), ...loadRecentSearches().filter(x => x !== entry.trim())].slice(0, 8);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
};

const FiltersView = ({ projects = [] }) => {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mode, setMode] = useState(() => (searchParams.get('jql') ? 'jql' : 'basic'));
  const [jqlInput, setJqlInput] = useState(() => searchParams.get('jql') || '');
  const [executedJql, setExecutedJql] = useState(() => searchParams.get('jql') || '');
  const [basicFilters, setBasicFilters] = useState({
    search: '',
    project: '',
    status: '',
    priority: '',
    issueType: '',
    assignee: '',
    label: ''
  });
  const [sort, setSort] = useState('updated DESC');
  const [page, setPage] = useState(1);
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);

  const [filterScope, setFilterScope] = useState('all');
  const [activeFilterId, setActiveFilterId] = useState(() => searchParams.get('filterId') || null);
  const [recentSearches, setRecentSearches] = useState(loadRecentSearches);

  const [syntaxState, setSyntaxState] = useState({ valid: true, message: '' });
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveForm, setSaveForm] = useState({ name: '', description: '', visibility: 'private', projectId: '' });

  const filtersQuery = useQuery(
    ['workspace-filters', filterScope],
    () => workspaceApi.listFilters(filterScope),
    { staleTime: 10000 }
  );

  // Hydrate filter from URL ?filterId=... on mount
  const urlFilterId = searchParams.get('filterId');
  useEffect(() => {
    if (!urlFilterId) return;
    let active = true;
    workspaceApi.getFilter(urlFilterId)
      .then((res) => {
        if (!active || !res.filter) return;
        const f = res.filter;
        setActiveFilterId(f._id);
        if (f.jql) {
          setMode('jql');
          setJqlInput(f.jql);
          setExecutedJql(f.jql);
        } else {
          setMode('basic');
          setBasicFilters({
            search: f.basicFilters?.search || '',
            project: f.basicFilters?.project || '',
            status: f.basicFilters?.status || '',
            priority: f.basicFilters?.priority || '',
            issueType: f.basicFilters?.issueType || '',
            assignee: f.basicFilters?.assignee || '',
            label: f.basicFilters?.label || ''
          });
        }
        if (Array.isArray(f.columns) && f.columns.length > 0) setColumns(f.columns);
        if (f.sort) setSort(f.sort);
      })
      .catch(() => {
        toast.error('Saved filter not found or access denied.');
      });
    return () => { active = false; };
  }, [urlFilterId]);

  // Debounced live JQL syntax validation
  useEffect(() => {
    if (mode !== 'jql' || !jqlInput.trim()) {
      setSyntaxState({ valid: true, message: '' });
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        await workspaceApi.parseFilterQuery(jqlInput);
        setSyntaxState({ valid: true, message: 'Valid query' });
      } catch (err) {
        setSyntaxState({
          valid: false,
          message: err.response?.data?.message || 'Invalid query syntax'
        });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [mode, jqlInput]);

  const searchQuery = useQuery(
    ['workspace-filter-search', mode, executedJql, basicFilters, sort, page],
    () => workspaceApi.searchIssuesAdvanced({
      jql: mode === 'jql' ? executedJql : '',
      basicFilters: mode === 'basic' ? basicFilters : {},
      sort,
      page,
      limit: 20
    }),
    { keepPreviousData: true, staleTime: 5000 }
  );

  const handleRunSearch = useCallback((e) => {
    if (e) e.preventDefault();
    setPage(1);
    if (mode === 'jql') {
      if (!syntaxState.valid && jqlInput.trim()) {
        toast.error(syntaxState.message || 'Fix query syntax before searching.');
        return;
      }
      setExecutedJql(jqlInput.trim());
      if (jqlInput.trim()) {
        setRecentSearches(pushRecentSearch(jqlInput.trim()));
      }
    } else if (basicFilters.search.trim()) {
      setRecentSearches(pushRecentSearch(basicFilters.search.trim()));
    }
  }, [mode, jqlInput, syntaxState, basicFilters.search]);

  const applySavedFilter = (f) => {
    setActiveFilterId(f._id);
    setPage(1);
    if (f.jql) {
      setMode('jql');
      setJqlInput(f.jql);
      setExecutedJql(f.jql);
    } else {
      setMode('basic');
      setBasicFilters({
        search: f.basicFilters?.search || '',
        project: f.basicFilters?.project || '',
        status: f.basicFilters?.status || '',
        priority: f.basicFilters?.priority || '',
        issueType: f.basicFilters?.issueType || '',
        assignee: f.basicFilters?.assignee || '',
        label: f.basicFilters?.label || ''
      });
    }
    if (Array.isArray(f.columns) && f.columns.length > 0) setColumns(f.columns);
    if (f.sort) setSort(f.sort);
    setSearchParams({ filterId: f._id });
  };

  const handleToggleStar = async (f) => {
    try {
      const res = await workspaceApi.toggleStarFilter(f._id);
      toast.success(res.starred ? 'Filter starred.' : 'Filter unstarred.');
      queryClient.invalidateQueries(['workspace-filters']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update favorite.');
    }
  };

  const handleDeleteFilter = async (f) => {
    const ok = await confirm({
      title: 'Delete Saved Filter',
      description: `Delete filter "${f.name}"?`,
      confirmLabel: 'Delete',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteFilter(f._id);
      if (activeFilterId === f._id) setActiveFilterId(null);
      toast.success('Filter deleted.');
      queryClient.invalidateQueries(['workspace-filters']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete filter.');
    }
  };

  const handleCopyShareLink = async (filterObj = null) => {
    const base = `${window.location.origin}/project-collaboration/filters`;
    const url = filterObj?._id
      ? `${base}?filterId=${encodeURIComponent(filterObj._id)}`
      : (mode === 'jql' && jqlInput.trim() ? `${base}?jql=${encodeURIComponent(jqlInput.trim())}` : base);
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Shareable filter link copied.');
    } catch {
      toast.success(`Link ready: ${url}`);
    }
  };

  const handleSaveFilter = async (e) => {
    e.preventDefault();
    if (!saveForm.name.trim()) return;
    try {
      const payload = {
        name: saveForm.name.trim(),
        description: saveForm.description.trim(),
        visibility: saveForm.visibility,
        projectId: saveForm.projectId || undefined,
        jql: mode === 'jql' ? jqlInput.trim() : '',
        basicFilters: mode === 'basic' ? basicFilters : {},
        columns,
        sort
      };
      const res = await workspaceApi.createFilter(payload);
      toast.success(`Saved filter "${res.filter.name}".`);
      setActiveFilterId(res.filter._id);
      setSaveModalOpen(false);
      setSaveForm({ name: '', description: '', visibility: 'private', projectId: '' });
      queryClient.invalidateQueries(['workspace-filters']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save filter.');
    }
  };

  const toggleColumn = (colId) => {
    setColumns((prev) => {
      if (prev.includes(colId)) {
        if (prev.length <= 2) return prev;
        return prev.filter(c => c !== colId);
      }
      return COLUMN_DEFS.map(d => d.id).filter(id => prev.includes(id) || id === colId);
    });
  };

  const renderCell = (issue, colId) => {
    if (colId === 'key') {
      return <span className="font-mono text-xs font-semibold text-primary-600 dark:text-primary-400 whitespace-nowrap">{issue.key}</span>;
    }
    if (colId === 'summary') {
      return <span className="font-medium text-slate-900 dark:text-slate-100 block max-w-xs truncate">{issue.summary}</span>;
    }
    if (colId === 'issueType') {
      const m = ISSUE_TYPE_META[issue.issueType] || ISSUE_TYPE_META.task;
      return <span className={`text-[11px] font-medium px-2 py-0.5 rounded whitespace-nowrap ${m.bg}`}>{m.label}</span>;
    }
    if (colId === 'status') {
      return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap uppercase">{issue.status?.replace(/_/g, ' ')}</span>;
    }
    if (colId === 'priority') {
      const p = PRIORITY_META[issue.priority] || PRIORITY_META.medium;
      return <span className={`text-[11px] font-medium px-2 py-0.5 rounded whitespace-nowrap ${p.badge}`}>{p.label}</span>;
    }
    if (colId === 'assignee') return <span className="text-xs whitespace-nowrap">{issue.assignee?.name || 'Unassigned'}</span>;
    if (colId === 'reporter') return <span className="text-xs whitespace-nowrap">{issue.reporter?.name || '—'}</span>;
    if (colId === 'storyPoints') return <span className="text-xs font-mono">{issue.storyPoints ?? '—'}</span>;
    if (colId === 'labels') return <span className="text-[10px] text-slate-500">{(issue.labels || []).slice(0, 2).join(', ') || '—'}</span>;
    if (colId === 'sprint') return <span className="text-xs whitespace-nowrap">{issue.sprint?.name || 'Backlog'}</span>;
    if (colId === 'epic') return <span className="text-xs font-mono whitespace-nowrap">{issue.epic?.key || '—'}</span>;
    if (colId === 'dueDate') {
      return <span className="text-xs whitespace-nowrap">{issue.dueDate ? new Date(issue.dueDate).toLocaleDateString() : '—'}</span>;
    }
    if (colId === 'updatedAt') {
      return <span className="text-xs whitespace-nowrap">{issue.updatedAt ? new Date(issue.updatedAt).toLocaleDateString() : '—'}</span>;
    }
    return '—';
  };

  const savedFilters = filtersQuery.data?.filters || [];
  const issues = searchQuery.data?.issues || [];
  const total = searchQuery.data?.total || 0;
  const pages = searchQuery.data?.pages || 1;
  const visibleColumns = COLUMN_DEFS.filter(c => columns.includes(c.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Filters & Issue Search</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Search across accessible projects using structured filters or validated JQL-style queries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopyShareLink(null)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Share2 className="w-3.5 h-3.5" /> Share Link
          </button>
          <button
            type="button"
            onClick={() => setSaveModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> Save Filter
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 items-start">
        {/* Saved Filters Sidebar */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3">
          <div className="flex flex-wrap gap-1">
            {[
              { id: 'all', label: 'All' },
              { id: 'mine', label: 'Mine' },
              { id: 'starred', label: 'Starred' },
              { id: 'shared', label: 'Shared' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterScope(tab.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                  filterScope === tab.id
                    ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="space-y-1 max-h-64 overflow-y-auto">
            {savedFilters.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No saved filters yet.</p>
            ) : savedFilters.map(f => (
              <div
                key={f._id}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                  activeFilterId === f._id
                    ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-semibold'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applySavedFilter(f)}
                  className="flex-1 min-w-0 text-left truncate"
                >
                  <div>{f.name}</div>
                  <div className="text-[10px] font-normal text-slate-400 capitalize truncate">
                    {f.visibility}{f.project?.key ? ` · ${f.project.key}` : ''}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleStar(f)}
                  aria-label={f.isStarred ? `Unstar ${f.name}` : `Star ${f.name}`}
                  className="p-1 text-slate-400 hover:text-amber-500"
                >
                  <Star className={`w-3.5 h-3.5 ${f.isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                </button>
                {f.isOwner && (
                  <button
                    type="button"
                    onClick={() => handleDeleteFilter(f)}
                    aria-label={`Delete ${f.name}`}
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {recentSearches.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Clock className="w-3 h-3" /> Recent Searches
              </div>
              {recentSearches.map((q, idx) => (
                <button
                  key={`${q}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (q.includes('=') || q.includes('~') || q.toUpperCase().includes('ORDER BY')) {
                      setMode('jql');
                      setJqlInput(q);
                      setExecutedJql(q);
                    } else {
                      setMode('basic');
                      setBasicFilters(bf => ({ ...bf, search: q }));
                    }
                    setPage(1);
                  }}
                  className="w-full text-left px-2 py-1 rounded text-[11px] font-mono text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 truncate"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Search & Results Panel */}
        <section className="xl:col-span-3 space-y-3 min-w-0">
          <form onSubmit={handleRunSearch} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMode('basic')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium ${
                    mode === 'basic' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> Basic
                </button>
                <button
                  type="button"
                  onClick={() => setMode('jql')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium ${
                    mode === 'jql' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" /> Advanced JQL
                </button>
              </div>

              <div className="flex items-center gap-2 relative">
                <select
                  aria-label="Sort results"
                  value={sort}
                  onChange={(e) => { setSort(e.target.value); setPage(1); }}
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="updated DESC">Updated (newest)</option>
                  <option value="created DESC">Created (newest)</option>
                  <option value="priority DESC">Priority (highest first)</option>
                  <option value="dueDate ASC">Due date (soonest)</option>
                  <option value="issueNumber DESC">Key (desc)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowColumnsMenu(v => !v)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <Columns className="w-3.5 h-3.5" /> Columns
                </button>
                {showColumnsMenu && (
                  <div className="absolute right-0 top-9 z-20 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 space-y-1">
                    {COLUMN_DEFS.map(col => (
                      <label key={col.id} className="flex items-center gap-2 text-xs px-1.5 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={columns.includes(col.id)}
                          onChange={() => toggleColumn(col.id)}
                        />
                        {col.label}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {mode === 'basic' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="relative sm:col-span-2">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    aria-label="Search text"
                    value={basicFilters.search}
                    onChange={(e) => setBasicFilters(bf => ({ ...bf, search: e.target.value }))}
                    placeholder="Key, summary, description, label..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <select aria-label="Filter project" value={basicFilters.project} onChange={(e) => { setBasicFilters(bf => ({ ...bf, project: e.target.value })); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">All projects</option>
                  {projects.map(p => <option key={p.key} value={p.key}>{p.key} — {p.name}</option>)}
                </select>
                <select aria-label="Filter priority" value={basicFilters.priority} onChange={(e) => { setBasicFilters(bf => ({ ...bf, priority: e.target.value })); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">All priorities</option>
                  {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
                <select aria-label="Filter type" value={basicFilters.issueType} onChange={(e) => { setBasicFilters(bf => ({ ...bf, issueType: e.target.value })); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">All types</option>
                  {Object.entries(ISSUE_TYPE_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
                <select aria-label="Filter assignee" value={basicFilters.assignee} onChange={(e) => { setBasicFilters(bf => ({ ...bf, assignee: e.target.value })); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">Any assignee</option>
                  <option value="me">Assigned to me</option>
                  <option value="unassigned">Unassigned</option>
                </select>
                <input
                  type="text"
                  aria-label="Filter label"
                  value={basicFilters.label}
                  onChange={(e) => setBasicFilters(bf => ({ ...bf, label: e.target.value }))}
                  placeholder="Label exact match..."
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <button type="submit" className="h-9 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
                  Search Issues
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="JQL query"
                    value={jqlInput}
                    onChange={(e) => setJqlInput(e.target.value)}
                    placeholder='project = ALUM AND status = "In Progress" AND assignee = currentUser() ORDER BY priority DESC'
                    className={`flex-1 h-10 px-3 rounded-lg border font-mono text-xs bg-slate-50 dark:bg-slate-800 ${
                      jqlInput.trim() && !syntaxState.valid
                        ? 'border-red-400 dark:border-red-600'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  />
                  <button type="submit" className="h-10 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shrink-0">
                    Run Query
                  </button>
                </div>

                {jqlInput.trim() && (
                  <div className={`flex items-center gap-1.5 text-[11px] ${syntaxState.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {syntaxState.valid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                    <span>{syntaxState.message}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {JQL_SNIPPETS.map(sn => (
                    <button
                      key={sn}
                      type="button"
                      onClick={() => setJqlInput(prev => (prev.trim() ? `${prev.trim()} AND ${sn}` : sn))}
                      className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-primary-100 dark:hover:bg-primary-900/40"
                    >
                      + {sn}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>

          {/* Search Error */}
          {searchQuery.isError && (
            <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-xs text-red-700 dark:text-red-300">
              {searchQuery.error?.response?.data?.message || 'Search failed.'}
            </div>
          )}

          {/* Results Table */}
          {searchQuery.isLoading ? (
            <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : issues.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
              <Filter className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">No matching issues</p>
              <p className="mt-1">Try broadening your query or switching to Basic search.</p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      {visibleColumns.map(col => (
                        <th key={col.id} className="px-3.5 py-2.5 whitespace-nowrap">{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {issues.map(issue => (
                      <tr
                        key={issue._id}
                        onClick={() => navigate(`/project-collaboration/p/${issue.projectKey}/issues/${issue.key}`)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        {visibleColumns.map(col => (
                          <td key={col.id} className="px-3.5 py-2.5">{renderCell(issue, col.id)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{total} result{total === 1 ? '' : 's'} · Page {page} of {pages}</span>
                {pages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">
                      <ChevronLeft className="w-3.5 h-3.5" /> Prev
                    </button>
                    <button type="button" disabled={page >= pages} onClick={() => setPage(p => Math.min(pages, p + 1))} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">
                      Next <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Save Filter Modal */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveFilter} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Save Filter</h3>
              <button type="button" onClick={() => setSaveModalOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="sf-name" className="block text-xs font-semibold mb-1">Filter Name *</label>
              <input id="sf-name" required value={saveForm.name} onChange={(e) => setSaveForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. My High Priority Bugs" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label htmlFor="sf-desc" className="block text-xs font-semibold mb-1">Description</label>
              <textarea id="sf-desc" rows={2} value={saveForm.description} onChange={(e) => setSaveForm(f => ({ ...f, description: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sf-vis" className="block text-xs font-semibold mb-1">Visibility</label>
                <select id="sf-vis" value={saveForm.visibility} onChange={(e) => setSaveForm(f => ({ ...f, visibility: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="private">Private (only me)</option>
                  <option value="project">Project members</option>
                  <option value="shared">Shared (all users)</option>
                </select>
              </div>
              <div>
                <label htmlFor="sf-proj" className="block text-xs font-semibold mb-1">Project (optional)</label>
                <select id="sf-proj" required={saveForm.visibility === 'project'} value={saveForm.projectId} onChange={(e) => setSaveForm(f => ({ ...f, projectId: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">Any project</option>
                  {projects.map(p => <option key={p.key} value={p.key}>{p.key}</option>)}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSaveModalOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default FiltersView;
