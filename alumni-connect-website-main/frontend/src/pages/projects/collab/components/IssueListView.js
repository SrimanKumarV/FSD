import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from 'react-query';
import { Plus, Search, CheckSquare, ChevronLeft, ChevronRight } from 'lucide-react';
import { workspaceApi } from '../services/workspaceApi';
import { ISSUE_TYPE_META, PRIORITY_META } from '../constants/workspaceConstants';

const IssueListView = ({ project, onOpenCreateIssue }) => {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [sort, setSort] = useState('createdAt');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(searchInput); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const issuesQuery = useQuery(
    ['workspace-issues', project?.key, debouncedSearch, statusFilter, priorityFilter, typeFilter, assigneeFilter, sort, page],
    () => workspaceApi.listIssues({
      projectId: project.key,
      search: debouncedSearch.trim(),
      status: statusFilter,
      priority: priorityFilter,
      issueType: typeFilter,
      assignee: assigneeFilter,
      sort,
      page,
      limit: 20
    }),
    { enabled: Boolean(project?.key), keepPreviousData: true, staleTime: 10000 }
  );

  const membersQuery = useQuery(
    ['workspace-members', project?.key],
    () => workspaceApi.getMembers(project.key),
    { enabled: Boolean(project?.key), staleTime: 30000 }
  );

  const canCreate = (project?.permissions || []).includes('create_issue');
  const issues = issuesQuery.data?.issues || [];
  const total = issuesQuery.data?.total || 0;
  const pages = issuesQuery.data?.pages || 1;
  const statuses = project?.statuses || [];
  const issueTypes = project?.issueTypes || [];
  const members = membersQuery.data?.members || [];

  const getStatusObj = (id) => statuses.find(s => s.id === id) || { name: id, color: '#64748b' };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Issues</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {total} issue{total === 1 ? '' : 's'} in {project?.name} ({project?.key})
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => onOpenCreateIssue(project.key)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create Issue
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search key, summary, description, or label..."
            aria-label="Search issues"
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>

        <select aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All statuses</option>
          {statuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>

        <select aria-label="Filter by type" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All types</option>
          {issueTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>

        <select aria-label="Filter by priority" value={priorityFilter} onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">All priorities</option>
          {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>

        <select aria-label="Filter by assignee" value={assigneeFilter} onChange={(e) => { setAssigneeFilter(e.target.value); setPage(1); }} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="">Any assignee</option>
          <option value="me">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
          {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
        </select>

        <select aria-label="Sort issues" value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
          <option value="createdAt">Newest first</option>
          <option value="updatedAt">Recently updated</option>
          <option value="dueDate">Due date</option>
          <option value="issueNumber">Key (desc)</option>
          <option value="issueNumber_asc">Key (asc)</option>
        </select>
      </div>

      {/* Results */}
      {issuesQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />)}
        </div>
      ) : issues.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center">
          <CheckSquare className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">No matching issues</h3>
          <p className="text-sm text-slate-500 mt-1">Adjust filters or create the first issue in {project?.key}.</p>
          {canCreate && (
            <button
              type="button"
              onClick={() => onOpenCreateIssue(project.key)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              Create Issue
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Key</th>
                  <th className="px-4 py-2.5">Summary</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Priority</th>
                  <th className="px-4 py-2.5">Assignee</th>
                  <th className="px-4 py-2.5 text-right">Pts</th>
                  <th className="px-4 py-2.5">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {issues.map((issue) => {
                  const typeMeta = ISSUE_TYPE_META[issue.issueType] || ISSUE_TYPE_META.task;
                  const prioMeta = PRIORITY_META[issue.priority] || PRIORITY_META.medium;
                  const st = getStatusObj(issue.status);
                  const isOverdue = issue.dueDate && issue.statusCategory !== 'done' && new Date(issue.dueDate) < new Date();
                  return (
                    <tr
                      key={issue._id}
                      onClick={() => navigate(`/project-collaboration/p/${project.key}/issues/${issue.key}`)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-primary-600 dark:text-primary-400 whitespace-nowrap">
                        {issue.key}
                      </td>
                      <td className="px-4 py-3 max-w-md">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{issue.summary}</div>
                        {issue.labels?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {issue.labels.slice(0, 3).map(lbl => (
                              <span key={lbl} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                {lbl}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${typeMeta.bg}`}>{typeMeta.label}</span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: st.color }} />
                          {st.name}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${prioMeta.badge}`}>{prioMeta.label}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {issue.assignee?.name || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="px-4 py-3 text-right text-xs font-mono text-slate-600 dark:text-slate-400">
                        {issue.storyPoints ?? '—'}
                      </td>
                      <td className={`px-4 py-3 text-xs whitespace-nowrap ${isOverdue ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500'}`}>
                        {issue.dueDate ? new Date(issue.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Page {page} of {pages} ({total} total)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => setPage(p => Math.min(pages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default IssueListView;
