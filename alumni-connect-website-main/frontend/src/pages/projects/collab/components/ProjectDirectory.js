import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from 'react-query';
import {
  Plus,
  Star,
  LayoutGrid,
  List,
  Users,
  Lock,
  Globe,
  Shield,
  FolderKanban,
  ArrowRight
} from 'lucide-react';
import { workspaceApi } from '../services/workspaceApi';
import {
  CATEGORY_OPTIONS,
  ROLE_META,
  getProjectIcon
} from '../constants/workspaceConstants';

const SCOPE_COPY = {
  all: {
    title: 'All Projects',
    subtitle: 'Manage Scrum, Kanban, Bug Tracking, and general projects across your workspace.'
  },
  mine: {
    title: 'Your Work',
    subtitle: 'Projects where you hold an active membership or ownership role.'
  },
  recent: {
    title: 'Recent Projects',
    subtitle: 'Projects you opened most recently, sorted by last visit.'
  },
  starred: {
    title: 'Starred Projects',
    subtitle: 'Quick-access favorites pinned to your personal workspace.'
  },
  people: {
    title: 'People',
    subtitle: 'Collaborators participating across projects you have access to.'
  }
};

const VISIBILITY_ICON = {
  private: Lock,
  team: Shield,
  public: Globe
};

const ProjectDirectory = ({
  scope = 'all',
  globalSearch = '',
  templates = [],
  onOpenCreateProject,
  onToggleStar
}) => {
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState('grid');
  const [templateFilter, setTemplateFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const copy = SCOPE_COPY[scope] || SCOPE_COPY.all;

  const projectsQuery = useQuery(
    ['workspace-projects', scope, globalSearch, templateFilter, categoryFilter],
    () => workspaceApi.listProjects({
      scope: scope === 'all' ? 'all' : scope,
      search: globalSearch.trim(),
      template: templateFilter,
      category: categoryFilter,
      limit: 50
    }),
    { enabled: scope !== 'people', keepPreviousData: true, staleTime: 15000 }
  );

  const peopleQuery = useQuery(
    ['workspace-people', globalSearch],
    () => workspaceApi.getPeople(globalSearch.trim()),
    { enabled: scope === 'people', keepPreviousData: true, staleTime: 30000 }
  );

  if (scope === 'people') {
    const people = peopleQuery.data?.people || [];
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{copy.title}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{copy.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onOpenCreateProject}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Project
          </button>
        </div>

        {peopleQuery.isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : people.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center bg-white dark:bg-slate-900">
            <Users className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">No collaborators yet</h3>
            <p className="text-sm text-slate-500 mt-1">Create a project and invite teammates to see them here.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {people.map((person) => (
              <div
                key={person._id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-3.5"
              >
                {person.photo ? (
                  <img src={person.photo} alt={person.name} className="w-11 h-11 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-bold flex items-center justify-center shrink-0">
                    {person.name?.charAt(0) || 'U'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{person.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {person.department || person.role} · {person.projectCount} project{person.projectCount === 1 ? '' : 's'}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {(person.workspaceRoles || []).map(r => (
                      <span key={r} className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${ROLE_META[r]?.badge || ''}`}>
                        {ROLE_META[r]?.label || r}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const projects = projectsQuery.data?.projects || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{copy.title}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{copy.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateProject}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium shrink-0 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Create Project
        </button>
      </div>

      {/* Filters & View Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
            aria-label="Filter by template"
            className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            <option value="">All templates</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            <option value="">All categories</option>
            {CATEGORY_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Grid view"
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'grid' ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-400'}`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            aria-label="Table view"
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'table' ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-400'}`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      {projectsQuery.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : projectsQuery.isError ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
          {projectsQuery.error?.response?.data?.message || 'Unable to load workspace projects right now.'}
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center">
          <FolderKanban className="w-11 h-11 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {scope === 'starred' ? 'No starred projects yet' : 'No projects found'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            {scope === 'starred'
              ? 'Star any project to pin it here for fast access.'
              : 'Launch your first Scrum, Kanban, Bug Tracking, or Software Development workspace in seconds.'}
          </p>
          {scope !== 'starred' && (
            <button
              type="button"
              onClick={onOpenCreateProject}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              Create your first project
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {projects.map((p) => {
            const Icon = getProjectIcon(p.icon);
            const VisIcon = VISIBILITY_ICON[p.visibility] || Shield;
            const roleInfo = ROLE_META[p.myRole] || ROLE_META.viewer;
            return (
              <div
                key={p._id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/project-collaboration/p/${p.key}/overview`)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/project-collaboration/p/${p.key}/overview`);
                  }
                }}
                className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-primary-400 dark:hover:border-primary-600 transition-all cursor-pointer flex flex-col gap-3 shadow-xs hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: p.color || '#2563eb' }}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                        {p.name}
                      </h3>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span>{p.key}</span>
                        <span>·</span>
                        <span className="capitalize font-sans">{p.template.replace('_', ' ')}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(p.key);
                    }}
                    aria-label={p.starred ? `Unstar ${p.name}` : `Star ${p.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                  >
                    <Star className={`w-4 h-4 ${p.starred ? 'text-amber-500 fill-amber-500' : ''}`} />
                  </button>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 min-h-[2.25rem]">
                  {p.description || 'No description provided yet.'}
                </p>

                {/* Real Issue Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{p.issueStats?.completed || 0} / {p.issueStats?.total || 0} issues done</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{p.issueStats?.completionPercent || 0}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${p.issueStats?.completionPercent || 0}%`,
                        backgroundColor: p.color || '#2563eb'
                      }}
                    />
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded font-medium ${roleInfo.badge}`}>{roleInfo.label}</span>
                    <span className="flex items-center gap-1 text-slate-500">
                      <VisIcon className="w-3 h-3" />
                      <span className="capitalize">{p.visibility}</span>
                    </span>
                  </div>
                  <span className="flex items-center gap-1 text-slate-500 shrink-0">
                    <Users className="w-3 h-3" />
                    {p.memberCount || 0}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Key</th>
                <th className="px-4 py-3">Template</th>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 text-right">Issues</th>
                <th className="px-4 py-3 text-right">Members</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {projects.map((p) => {
                const Icon = getProjectIcon(p.icon);
                const roleInfo = ROLE_META[p.myRole] || ROLE_META.viewer;
                return (
                  <tr
                    key={p._id}
                    onClick={() => navigate(`/project-collaboration/p/${p.key}/overview`)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar(p.key);
                          }}
                          aria-label={p.starred ? 'Unstar' : 'Star'}
                          className="text-slate-300 hover:text-amber-500"
                        >
                          <Star className={`w-4 h-4 ${p.starred ? 'text-amber-500 fill-amber-500' : ''}`} />
                        </button>
                        <span
                          className="w-6 h-6 rounded flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: p.color || '#2563eb' }}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <span className="truncate">{p.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{p.key}</td>
                    <td className="px-4 py-3 text-xs capitalize text-slate-600 dark:text-slate-400">{p.template.replace('_', ' ')}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{p.lead?.name || p.owner?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${roleInfo.badge}`}>{roleInfo.label}</span>
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-600 dark:text-slate-400">
                      {p.issueStats?.completed || 0}/{p.issueStats?.total || 0}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-600 dark:text-slate-400">{p.memberCount || 0}</td>
                    <td className="px-4 py-3 text-right">
                      <ArrowRight className="w-4 h-4 text-slate-400 inline" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ProjectDirectory;
