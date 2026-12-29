import React, { useState } from 'react';
import { useQuery } from 'react-query';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import { BarChart3, RefreshCw } from 'lucide-react';
import { workspaceApi } from '../services/workspaceApi';

const REPORT_DEFS = [
  { id: 'burndown', label: 'Sprint Burndown', needsSprint: true },
  { id: 'burnup', label: 'Sprint Burnup', needsSprint: true },
  { id: 'velocity', label: 'Velocity Chart' },
  { id: 'cumulative_flow', label: 'Cumulative Flow', needsRange: true },
  { id: 'control_chart', label: 'Control Chart', needsRange: true },
  { id: 'created_vs_resolved', label: 'Created vs Resolved', needsRange: true },
  { id: 'resolution_time', label: 'Resolution Time' },
  { id: 'workload', label: 'Team Workload' },
  { id: 'epic_progress', label: 'Epic Progress' },
  { id: 'version_report', label: 'Version / Release' },
  { id: 'project_completion', label: 'Project Completion' }
];

const PIE_COLORS = ['#2563eb', '#7c3aed', '#16a34a', '#d97706', '#dc2626', '#0891b2', '#64748b'];

const ReportsView = ({ projectKey }) => {
  const [reportType, setReportType] = useState('burndown');
  const [sprintId, setSprintId] = useState('');
  const [from, setFrom] = useState(() => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));

  const sprintsQuery = useQuery(
    ['workspace-report-sprints', projectKey],
    () => workspaceApi.getReportSprints(projectKey),
    { staleTime: 30000 }
  );

  const reportQuery = useQuery(
    ['workspace-report', projectKey, reportType, sprintId, from, to],
    () => workspaceApi.getReport(projectKey, reportType, { sprintId, from, to }),
    { staleTime: 15000 }
  );

  const activeDef = REPORT_DEFS.find(r => r.id === reportType) || REPORT_DEFS[0];
  const data = reportQuery.data?.data;
  const series = data?.series || [];
  const summary = data?.summary || {};
  const sprints = sprintsQuery.data?.sprints || [];

  const renderChart = () => {
    if (series.length === 0) {
      return (
        <div className="h-72 flex flex-col items-center justify-center text-xs text-slate-500">
          <BarChart3 className="w-10 h-10 text-slate-300 mb-2" />
          <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">No data yet for {activeDef.label}</p>
          <p className="mt-1">Create and transition issues or sprints in this project to populate live metrics.</p>
        </div>
      );
    }

    if (reportType === 'burndown') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="ideal" name="Ideal Remaining" stroke="#94a3b8" strokeDasharray="4 4" dot={false} />
              <Line type="monotone" dataKey="remaining" name={`Remaining (${data.unit})`} stroke="#2563eb" strokeWidth={2.5} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'burnup') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Area type="monotone" dataKey="scope" name="Total Scope" stroke="#64748b" fill="#64748b22" />
              <Area type="monotone" dataKey="completed" name={`Completed (${data.unit})`} stroke="#16a34a" fill="#16a34a33" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'velocity') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="sprint" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="committed" name="Committed Pts" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" name="Completed Pts" fill="#2563eb" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'cumulative_flow') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Area type="monotone" dataKey="done" stackId="1" name="Done" stroke="#16a34a" fill="#16a34a99" />
              <Area type="monotone" dataKey="in_progress" stackId="1" name="In Progress" stroke="#2563eb" fill="#2563eb99" />
              <Area type="monotone" dataKey="todo" stackId="1" name="To Do" stroke="#64748b" fill="#64748b66" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'control_chart') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="resolvedDate" name="Resolved" tick={{ fontSize: 11 }} />
              <YAxis dataKey="cycleDays" name="Cycle Days" tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ strokeDasharray: '3 3' }} />
              <Scatter name="Resolved Issues" data={series} fill="#7c3aed" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'created_vs_resolved') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="created" name="Created" stroke="#dc2626" strokeWidth={2} />
              <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#16a34a" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'resolution_time') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="count" name="Issues" fill="#0891b2" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'workload') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="assignee" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="todo" stackId="a" name="To Do" fill="#64748b" />
              <Bar dataKey="in_progress" stackId="a" name="In Progress" fill="#2563eb" />
              <Bar dataKey="done" stackId="a" name="Done" fill="#16a34a" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (reportType === 'epic_progress' || reportType === 'version_report') {
      return (
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="completed" stackId="a" name="Completed" fill="#16a34a" />
              <Bar dataKey={reportType === 'epic_progress' ? 'remaining' : 'unresolved'} stackId="a" name="Open" fill="#d97706" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={series} dataKey="count" nameKey="name" cx="50%" cy="50%" outerRadius={95} label>
                {series.map((entry, idx) => (
                  <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="space-y-2 text-xs">
          <h3 className="font-semibold text-slate-700 dark:text-slate-200">Priority Breakdown</h3>
          {(data?.byPriority || []).map(p => (
            <div key={p.name} className="flex justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <span className="capitalize font-medium">{p.name}</span>
              <span className="font-mono font-semibold">{p.count}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Reports & Analytics</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live project progress reports built directly from your tasks, sprints, and releases.
          </p>
        </div>
        <button
          type="button"
          onClick={() => reportQuery.refetch()}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${reportQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Report Selector Pills */}
      <div className="flex flex-wrap gap-1.5">
        {REPORT_DEFS.map(r => (
          <button
            key={r.id}
            type="button"
            onClick={() => setReportType(r.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              reportType === r.id
                ? 'bg-primary-600 text-white border-primary-600'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      {(activeDef.needsSprint || activeDef.needsRange) && (
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs">
          {activeDef.needsSprint && (
            <label className="flex items-center gap-2">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Sprint</span>
              <select
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Latest / Active</option>
                {sprints.map(s => <option key={s._id} value={s._id}>{s.name} ({s.status})</option>)}
              </select>
            </label>
          )}
          {activeDef.needsRange && (
            <>
              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-600 dark:text-slate-300">From</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </label>
              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-600 dark:text-slate-300">To</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </label>
            </>
          )}
        </div>
      )}

      {/* Summary KPIs */}
      {Object.keys(summary).length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Object.entries(summary).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                {k.replace(/([A-Z])/g, ' $1').trim()}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{String(v)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Chart Container */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{activeDef.label}</h2>
          {reportQuery.data?.cached && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">Cached</span>
          )}
        </div>
        {reportQuery.isLoading ? (
          <div className="h-80 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : reportQuery.isError ? (
          <div className="p-6 text-xs text-red-600 dark:text-red-400">
            {reportQuery.error?.response?.data?.message || 'Unable to load report.'}
          </div>
        ) : (
          renderChart()
        )}
      </div>
    </div>
  );
};

export default ReportsView;

