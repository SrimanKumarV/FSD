import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from 'react-query';
import {
  CheckCircle2,
  AlertTriangle,
  ListTodo,
  TrendingUp,
  Zap,
  Calendar,
  Activity,
  Users,
  Settings,
  Star,
  Kanban,
  ArrowRight
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { workspaceApi } from '../services/workspaceApi';
import { ROLE_META, getProjectIcon } from '../constants/workspaceConstants';

const formatShortDate = (dateVal) => {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatRelativeTime = (dateVal) => {
  if (!dateVal) return '';
  const diffMs = Date.now() - new Date(dateVal).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return formatShortDate(dateVal);
};

const ProjectOverview = ({ projectKey, onToggleStar, onProjectLoaded }) => {
  const navigate = useNavigate();

  const overviewQuery = useQuery(
    ['workspace-overview', projectKey],
    () => workspaceApi.getOverview(projectKey),
    {
      staleTime: 10000,
      onSuccess: (data) => {
        if (onProjectLoaded && data?.project) onProjectLoaded(data.project);
      }
    }
  );

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (overviewQuery.isError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300 space-y-3">
        <p className="font-semibold">
          {overviewQuery.error?.response?.data?.message || 'Unable to load this project overview.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/project-collaboration')}
          className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-xs font-medium"
        >
          Back to All Projects
        </button>
      </div>
    );
  }

  const project = overviewQuery.data?.project;
  const overview = overviewQuery.data?.overview || {};
  const metrics = overview.metrics || {
    totalIssues: 0,
    openIssues: 0,
    todoIssues: 0,
    inProgressIssues: 0,
    completedIssues: 0,
    overdueIssues: 0,
    completionPercent: 0
  };
  const activeSprint = overview.activeSprint;
  const upcomingDeadlines = overview.upcomingDeadlines || [];
  const workload = (overview.workloadDistribution || []).map(w => ({
    name: w.name || 'Unassigned',
    open: w.open || 0,
    completed: w.completed || 0
  }));
  const recentActivity = overview.recentActivity || [];
  const members = overview.members || [];

  const ProjectIcon = getProjectIcon(project?.icon);
  const roleInfo = ROLE_META[project?.myRole] || ROLE_META.viewer;
  const canManageSettings = (project?.permissions || []).includes('manage_settings');

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <span
            className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
            style={{ backgroundColor: project?.color || '#2563eb' }}
          >
            <ProjectIcon className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 truncate">
                {project?.name}
              </h1>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                {project?.key}
              </span>
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${roleInfo.badge}`}>
                {roleInfo.label}
              </span>
              {project?.status === 'archived' && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                  Archived
                </span>
              )}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
              {project?.description || 'No project description added yet.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Template: <strong className="capitalize text-slate-700 dark:text-slate-300">{project?.template?.replace('_', ' ')}</strong></span>
              <span>Owner: <strong className="text-slate-700 dark:text-slate-300">{project?.owner?.name || '—'}</strong></span>
              <span>Target: <strong className="text-slate-700 dark:text-slate-300">{formatShortDate(project?.targetDate)}</strong></span>
              <span>Visibility: <strong className="capitalize text-slate-700 dark:text-slate-300">{project?.visibility}</strong></span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleStar(project.key)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Star className={`w-4 h-4 ${project?.starred ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`} />
            {project?.starred ? 'Starred' : 'Star'}
          </button>
          <Link
            to={`/project-collaboration/p/${project?.key}/board`}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Kanban className="w-4 h-4" />
            Board
          </Link>
          {canManageSettings && (
            <Link
              to={`/project-collaboration/p/${project?.key}/settings`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium"
            >
              <Settings className="w-4 h-4" />
              Settings
            </Link>
          )}
        </div>
      </div>

      {/* Real MongoDB KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Issues', value: metrics.totalIssues, icon: ListTodo, tone: 'text-slate-700 dark:text-slate-200' },
          { label: 'Open Issues', value: metrics.openIssues, icon: TrendingUp, tone: 'text-blue-600 dark:text-blue-400' },
          { label: 'Completed', value: metrics.completedIssues, icon: CheckCircle2, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Overdue', value: metrics.overdueIssues, icon: AlertTriangle, tone: metrics.overdueIssues > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400' },
          { label: 'Completion', value: `${metrics.completionPercent}%`, icon: CheckCircle2, tone: 'text-primary-600 dark:text-primary-400' }
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{card.label}</span>
                <Icon className={`w-4 h-4 ${card.tone}`} />
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5">
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Middle Row: Active Sprint + Workload Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Zap className="w-4 h-4 text-primary-600" />
              Active Sprint
            </h2>
            <Link
              to={`/project-collaboration/p/${project?.key}/sprints`}
              className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline flex items-center gap-1"
            >
              Manage <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {activeSprint ? (
            <div className="space-y-3">
              <div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100">{activeSprint.name}</div>
                {activeSprint.goal && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{activeSprint.goal}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>{activeSprint.completedIssues}/{activeSprint.totalIssues} issues done</span>
                  <span className="font-semibold">{activeSprint.progressPercent}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary-600 transition-all"
                    style={{ width: `${activeSprint.progressPercent}%` }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Points</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {activeSprint.completedPoints} / {activeSprint.totalPoints}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Ends</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{formatShortDate(activeSprint.endDate)}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p>No active sprint right now.</p>
              <p className="text-[11px] opacity-80">
                Real sprint planning & execution unlock in Phase 4.
              </p>
            </div>
          )}

          {/* Project Completion Bar */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Overall Project Progress</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{metrics.completionPercent}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${metrics.completionPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Workload Distribution Chart (Recharts — Real Data Only) */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Workload Distribution
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Live MongoDB aggregation</span>
          </div>

          {workload.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg px-4">
              <ListTodo className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
              <p className="font-medium text-slate-700 dark:text-slate-300">No issues recorded yet</p>
              <p className="mt-1">Real assignee workload bars appear automatically once issues are created in Phase 2.</p>
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={workload} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="open" stackId="a" fill="#2563eb" name="Open" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="completed" stackId="a" fill="#16a34a" name="Completed" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Deadlines, Activity, Team */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Upcoming Deadlines */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 mb-3">
            <Calendar className="w-4 h-4 text-amber-500" />
            Upcoming Deadlines
          </h2>
          {upcomingDeadlines.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No unresolved issues with due dates yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {upcomingDeadlines.map((issue) => {
                const isOverdue = new Date(issue.dueDate) < new Date();
                return (
                  <li key={issue._id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <Link
                      to={`/project-collaboration/p/${project?.key}/issues/${issue.key}`}
                      className="min-w-0 hover:underline"
                    >
                      <span className="font-mono text-primary-600 dark:text-primary-400 mr-1.5">{issue.key}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{issue.summary}</span>
                    </Link>
                    <span className={`shrink-0 font-medium ${isOverdue ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>
                      {formatShortDate(issue.dueDate)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Recent Activity */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-primary-600" />
            Recent Activity
          </h2>
          {recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No recent activity recorded yet.
            </p>
          ) : (
            <ul className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {recentActivity.map((item) => (
                <li key={item._id} className="flex items-start gap-2.5 text-xs">
                  <div className="w-6 h-6 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-bold flex items-center justify-center shrink-0 mt-0.5 text-[10px]">
                    {item.actor?.name?.charAt(0) || 'U'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-700 dark:text-slate-300 leading-snug">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{item.actor?.name || 'Someone'}</span>{' '}
                      {item.summary}
                    </p>
                    <span className="text-[11px] text-slate-400">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Team Members */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              Team ({members.length})
            </h2>
            {canManageSettings && (
              <Link
                to={`/project-collaboration/p/${project?.key}/settings`}
                className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
              >
                Manage
              </Link>
            )}
          </div>
          {members.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No members added.</p>
          ) : (
            <ul className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {members.map((m) => {
                const ri = ROLE_META[m.role] || ROLE_META.viewer;
                return (
                  <li key={m._id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m.user?.photo ? (
                        <img src={m.user.photo} alt={m.user.name} className="w-7 h-7 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold flex items-center justify-center shrink-0">
                          {m.user?.name?.charAt(0) || 'U'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{m.user?.name || 'User'}</div>
                        <div className="text-[11px] text-slate-500 truncate">{m.user?.department || m.user?.role}</div>
                      </div>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${ri.badge}`}>
                      {ri.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProjectOverview;
