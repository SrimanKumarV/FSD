import React, { useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Bot, Plus, Trash2, Sparkles, Clock, CheckCircle2, AlertCircle, History } from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';

const TRIGGER_LABELS = {
  issue_created: 'Issue Created',
  issue_status_changed: 'Issue Status Changed',
  due_date_overdue: 'Due Date Overdue',
  epic_children_completed: 'All Epic Children Completed',
  sprint_completed: 'Sprint Completed'
};

const ACTION_LABELS = {
  notify_lead: 'Notify Project Lead',
  notify_assignee: 'Notify Assignee',
  set_resolution: 'Record Resolution',
  flag_epic_ready_for_review: 'Flag Epic Ready for Review',
  generate_sprint_summary: 'Generate Sprint Summary',
  add_label: 'Add Label'
};

export const AutomationPanel = ({ projectKey }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: '',
    trigger: 'issue_created',
    priority: '',
    statusCategory: '',
    action: 'notify_lead',
    label: 'ready-for-review',
    resolution: 'Done',
    message: ''
  });

  const autoQuery = useQuery(
    ['workspace-automation', projectKey],
    () => workspaceApi.getAutomation(projectKey),
    { staleTime: 10000 }
  );

  const rules = autoQuery.data?.rules || [];
  const logs = autoQuery.data?.logs || [];
  const canManage = Boolean(autoQuery.data?.canManage);

  const refresh = () => queryClient.invalidateQueries(['workspace-automation', projectKey]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await workspaceApi.createAutomationRule({
        projectId: projectKey,
        name: form.name.trim(),
        trigger: form.trigger,
        conditions: {
          priorityIn: form.priority ? [form.priority] : [],
          statusCategory: form.statusCategory || null
        },
        action: form.action,
        actionParams: {
          label: form.label.trim() || 'ready-for-review',
          resolution: form.resolution.trim() || 'Done',
          message: form.message.trim()
        }
      });
      toast.success('Automation rule created.');
      setForm(f => ({ ...f, name: '', message: '' }));
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create rule.');
    }
  };

  const handleSeed = async () => {
    try {
      const res = await workspaceApi.seedStarterAutomations(projectKey);
      toast.success(`Added ${res.created} starter rule${res.created === 1 ? '' : 's'}.`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to seed rules.');
    }
  };

  const handleOverdueCheck = async () => {
    try {
      const res = await workspaceApi.runOverdueAutomations(projectKey);
      toast.success(`Checked ${res.overdueCount} overdue issue(s); ran ${res.rulesExecuted} rule(s).`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to run overdue check.');
    }
  };

  const handleToggle = async (rule) => {
    try {
      await workspaceApi.updateAutomationRule(rule._id, { enabled: !rule.enabled });
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update rule.');
    }
  };

  const handleDelete = async (rule) => {
    try {
      await workspaceApi.deleteAutomationRule(rule._id);
      toast.success('Rule deleted.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete rule.');
    }
  };

  if (autoQuery.isLoading) {
    return <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bot className="w-4 h-4 text-primary-600" />
              Project Automation Rules
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Declarative, loop-bounded, idempotent rules — no arbitrary scripts allowed.
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleSeed} className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5" /> Load 5 Starter Rules
              </button>
              <button type="button" onClick={handleOverdueCheck} className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
                <Clock className="w-3.5 h-3.5" /> Run Overdue Check
              </button>
            </div>
          )}
        </div>

        {canManage && (
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs">
            <input required aria-label="Rule name" value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Rule name..." className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 lg:col-span-2" />
            <select aria-label="Rule trigger" value={form.trigger} onChange={(e) => setForm(f => ({ ...f, trigger: e.target.value }))} className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              {Object.entries(TRIGGER_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </select>
            <select aria-label="Rule action" value={form.action} onChange={(e) => setForm(f => ({ ...f, action: e.target.value }))} className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              {Object.entries(ACTION_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </select>
            <select aria-label="Priority condition" value={form.priority} onChange={(e) => setForm(f => ({ ...f, priority: e.target.value }))} className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="">Any priority</option>
              <option value="high">High</option>
              <option value="highest">Highest</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select aria-label="Status category condition" value={form.statusCategory} onChange={(e) => setForm(f => ({ ...f, statusCategory: e.target.value }))} className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="">Any status category</option>
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="done">Done</option>
            </select>
            <input aria-label="Action message or label" value={form.message} onChange={(e) => setForm(f => ({ ...f, message: e.target.value }))} placeholder="Optional message..." className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <button type="submit" className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-lg bg-primary-600 text-white font-semibold">
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </form>
        )}

        {rules.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No automation rules configured yet.</p>
        ) : (
          <div className="space-y-2">
            {rules.map(r => (
              <div key={r._id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
                  <div className="text-[11px] text-slate-500">
                    When <strong>{TRIGGER_LABELS[r.trigger] || r.trigger}</strong> → <strong>{ACTION_LABELS[r.action] || r.action}</strong> · Runs: {r.runCount || 0}
                  </div>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(r.enabled)} onChange={() => handleToggle(r)} />
                      <span>{r.enabled ? 'Enabled' : 'Paused'}</span>
                    </label>
                    <button type="button" onClick={() => handleDelete(r)} aria-label={`Delete ${r.name}`} className="p-1 text-slate-400 hover:text-red-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Execution History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Execution History ({logs.length})</h3>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-400">No rule executions recorded yet.</p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto text-xs">
            {logs.map(l => (
              <div key={l._id} className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <div className="flex items-start gap-2 min-w-0">
                  {l.status === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200">{l.ruleName} <span className="font-mono text-slate-400">({l.entityKey})</span></div>
                    <div className="text-[11px] text-slate-500">{l.status === 'failed' ? l.error : l.message}</div>
                  </div>
                </div>
                <span className="text-[10px] text-slate-400 shrink-0">{new Date(l.executedAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const AuditLogPanel = ({ projectKey }) => {
  const actQuery = useQuery(
    ['workspace-activity', projectKey],
    () => workspaceApi.getActivity({ projectId: projectKey, limit: 50 }),
    { staleTime: 10000 }
  );
  const items = actQuery.data?.activity || actQuery.data?.activities || [];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <History className="w-4 h-4 text-primary-600" />
          Project Audit Log
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Immutable trail of membership, workflow, issue, sprint, release, and automation actions.
        </p>
      </div>
      {actQuery.isLoading ? (
        <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-400 py-4 text-center">No audit events recorded yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-96 overflow-y-auto">
          {items.map(a => (
            <div key={a._id} className="py-2.5 flex items-start justify-between gap-3">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{a.actor?.name || 'System'}</span>{' '}
                <span className="text-slate-600 dark:text-slate-300">{a.summary}</span>
                <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">{a.action}</span>
              </div>
              <span className="text-[10px] text-slate-400 shrink-0">{new Date(a.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
