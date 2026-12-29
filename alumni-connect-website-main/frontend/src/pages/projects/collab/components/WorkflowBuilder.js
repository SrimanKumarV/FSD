import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Plus, Trash2, Save, ArrowRight, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';

const STATUS_CATEGORIES = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'done', label: 'Done' }
];

const WorkflowBuilder = ({ projectKey, issueTypes = [] }) => {
  const queryClient = useQueryClient();
  const wfQuery = useQuery(
    ['workspace-workflow', projectKey],
    () => workspaceApi.getWorkflow(projectKey),
    { staleTime: 10000 }
  );

  const [name, setName] = useState('');
  const [statuses, setStatuses] = useState([]);
  const [transitions, setTransitions] = useState([]);
  const [statusRemap, setStatusRemap] = useState({});
  const [saving, setSaving] = useState(false);

  const [newStatus, setNewStatus] = useState({ id: '', name: '', category: 'in_progress', color: '#7c3aed' });
  const [newTransition, setNewTransition] = useState({ from: '', to: '', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false });

  useEffect(() => {
    const wf = wfQuery.data?.workflow;
    if (!wf) return;
    setName(wf.name || `${projectKey} Workflow`);
    setStatuses((wf.statuses || []).map(s => ({ ...s })));
    setTransitions((wf.transitions || []).map(t => ({ ...t, allowedRoles: [...(t.allowedRoles || [])] })));
    setStatusRemap({});
  }, [wfQuery.data, projectKey]);

  const canManage = Boolean(wfQuery.data?.canManage);
  const roles = wfQuery.data?.roles || ['admin', 'manager', 'developer', 'contributor', 'viewer'];
  const statusCounts = wfQuery.data?.statusCounts || {};
  const activeStatusIds = new Set(statuses.map(s => s.id));
  const removedStatusesWithIssues = Object.entries(statusCounts).filter(
    ([sid, count]) => count > 0 && !activeStatusIds.has(sid)
  );

  const handleAddStatus = () => {
    const cleanId = (newStatus.id || newStatus.name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const cleanName = newStatus.name.trim();
    if (!cleanId || !/^[a-z][a-z0-9_]{1,39}$/.test(cleanId)) {
      toast.error('Status ID must be 2–40 lowercase letters, numbers, or underscores starting with a letter.');
      return;
    }
    if (!cleanName) {
      toast.error('Status display name is required.');
      return;
    }
    if (statuses.some(s => s.id === cleanId)) {
      toast.error(`Status "${cleanId}" already exists.`);
      return;
    }
    setStatuses(prev => [...prev, { id: cleanId, name: cleanName.toUpperCase(), category: newStatus.category, color: newStatus.color }]);
    setNewStatus({ id: '', name: '', category: 'in_progress', color: '#7c3aed' });
  };

  const handleRemoveStatus = (sid) => {
    if (statuses.length <= 2) {
      toast.error('Workflow must keep at least 2 statuses.');
      return;
    }
    const nextStatuses = statuses.filter(s => s.id !== sid);
    setStatuses(nextStatuses);
    setTransitions(prev => prev.filter(t => t.from !== sid && t.to !== sid));
    if (statusCounts[sid] > 0 && nextStatuses.length > 0) {
      setStatusRemap(prev => ({ ...prev, [sid]: nextStatuses[0].id }));
    }
  };

  const handleAddTransition = () => {
    const from = newTransition.from || statuses[0]?.id;
    const to = newTransition.to || statuses[1]?.id;
    if (!from || !to || from === to) {
      toast.error('Choose two distinct statuses for the transition.');
      return;
    }
    if (transitions.some(t => t.from === from && t.to === to)) {
      toast.error('That transition already exists.');
      return;
    }
    if (newTransition.allowedRoles.length === 0) {
      toast.error('Select at least one role allowed to perform this transition.');
      return;
    }
    setTransitions(prev => [...prev, { from, to, allowedRoles: [...newTransition.allowedRoles], requireComment: newTransition.requireComment }]);
  };

  const toggleTransitionRole = (idx, role) => {
    setTransitions(prev => prev.map((t, i) => {
      if (i !== idx) return t;
      const has = t.allowedRoles.includes(role);
      const nextRoles = has ? t.allowedRoles.filter(r => r !== role) : [...t.allowedRoles, role];
      return { ...t, allowedRoles: nextRoles };
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await workspaceApi.updateWorkflow(projectKey, {
        name: name.trim(),
        statuses,
        transitions,
        statusRemap
      });
      toast.success('Workflow saved and synchronized with board columns.');
      queryClient.invalidateQueries(['workspace-workflow', projectKey]);
      queryClient.invalidateQueries(['workspace-project', projectKey]);
      queryClient.invalidateQueries(['workspace-board', projectKey]);
      queryClient.invalidateQueries(['workspace-backlog', projectKey]);
      queryClient.invalidateQueries(['workspace-issues']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save workflow.');
    } finally {
      setSaving(false);
    }
  };

  if (wfQuery.isLoading) {
    return <div className="h-56 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary-600" />
            Custom Workflow Engine
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {canManage
              ? 'Configure statuses, transition rules, role permissions, and required transition comments.'
              : 'Read-only view. Only Project Administrators can modify workflow rules.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold disabled:opacity-50 shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Workflow'}
          </button>
        )}
      </div>

      <div className="max-w-md">
        <label htmlFor="wf-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Workflow Name</label>
        <input
          id="wf-name"
          disabled={!canManage}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
        />
      </div>

      {/* Remap warning when removing a status that has issues */}
      {removedStatusesWithIssues.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4 space-y-2">
          <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
            Removed statuses still contain issues — choose where to move them before saving:
          </div>
          {removedStatusesWithIssues.map(([sid, count]) => (
            <div key={sid} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-semibold">{sid}</span> ({count} issue{count === 1 ? '' : 's'})
              <ArrowRight className="w-3.5 h-3.5" />
              <select
                aria-label={`Remap ${sid} issues to`}
                value={statusRemap[sid] || ''}
                onChange={(e) => setStatusRemap(prev => ({ ...prev, [sid]: e.target.value }))}
                className="h-8 px-2 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-xs"
              >
                {statuses.map(s => <option key={s.id} value={s.id}>{s.name} ({s.id})</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {/* Statuses Editor */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Statuses ({statuses.length})</h3>
        <div className="space-y-2">
          {statuses.map((st, idx) => (
            <div key={st.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs">
              <input
                type="color"
                disabled={!canManage}
                aria-label={`Color for ${st.id}`}
                value={st.color || '#64748b'}
                onChange={(e) => setStatuses(prev => prev.map((x, i) => i === idx ? { ...x, color: e.target.value } : x))}
                className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
              />
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                {st.id}
              </span>
              <input
                type="text"
                disabled={!canManage}
                aria-label={`Display name for ${st.id}`}
                value={st.name}
                onChange={(e) => setStatuses(prev => prev.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))}
                className="h-8 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold text-xs w-36 disabled:opacity-60"
              />
              <select
                disabled={!canManage}
                aria-label={`Category for ${st.id}`}
                value={st.category}
                onChange={(e) => setStatuses(prev => prev.map((x, i) => i === idx ? { ...x, category: e.target.value } : x))}
                className="h-8 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs disabled:opacity-60"
              >
                {STATUS_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <span className="text-[11px] text-slate-400 ml-auto">
                {statusCounts[st.id] || 0} issue{(statusCounts[st.id] || 0) === 1 ? '' : 's'}
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={() => handleRemoveStatus(st.id)}
                  aria-label={`Remove status ${st.id}`}
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              aria-label="New status name"
              value={newStatus.name}
              onChange={(e) => setNewStatus(s => ({ ...s, name: e.target.value }))}
              placeholder="New status name (e.g. QA Check)"
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <input
              type="text"
              aria-label="New status slug"
              value={newStatus.id}
              onChange={(e) => setNewStatus(s => ({ ...s, id: e.target.value }))}
              placeholder="short code (optional)"
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono w-32"
            />
            <select
              aria-label="New status category"
              value={newStatus.category}
              onChange={(e) => setNewStatus(s => ({ ...s, category: e.target.value }))}
              className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            >
              {STATUS_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <input
              type="color"
              aria-label="New status color"
              value={newStatus.color}
              onChange={(e) => setNewStatus(s => ({ ...s, color: e.target.value }))}
              className="w-8 h-8 rounded border-0 bg-transparent cursor-pointer"
            />
            <button
              type="button"
              onClick={handleAddStatus}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300 text-xs font-semibold hover:bg-primary-50 dark:hover:bg-primary-900/20"
            >
              <Plus className="w-3.5 h-3.5" /> Add Status
            </button>
          </div>
        )}
      </div>

      {/* Transitions Editor */}
      <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Allowed Transitions ({transitions.length})</h3>
        <div className="space-y-2">
          {transitions.map((tr, idx) => (
            <div key={`${tr.from}-${tr.to}`} className="flex flex-wrap items-center gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs">
              <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 min-w-[170px] flex items-center gap-1.5">
                <span>{tr.from}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                <span>{tr.to}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {roles.map(role => (
                  <label key={role} className="inline-flex items-center gap-1 capitalize text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={tr.allowedRoles.includes(role)}
                      onChange={() => toggleTransitionRole(idx, role)}
                    />
                    {role}
                  </label>
                ))}
              </div>
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 ml-auto cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={Boolean(tr.requireComment)}
                  onChange={(e) => setTransitions(prev => prev.map((x, i) => i === idx ? { ...x, requireComment: e.target.checked } : x))}
                />
                Require comment
              </label>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setTransitions(prev => prev.filter((_, i) => i !== idx))}
                  aria-label={`Remove transition ${tr.from} to ${tr.to}`}
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {canManage && statuses.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select
              aria-label="Transition from status"
              value={newTransition.from || statuses[0]?.id || ''}
              onChange={(e) => setNewTransition(t => ({ ...t, from: e.target.value }))}
              className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
            >
              {statuses.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}
            </select>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Transition to status"
              value={newTransition.to || statuses[1]?.id || ''}
              onChange={(e) => setNewTransition(t => ({ ...t, to: e.target.value }))}
              className="h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
            >
              {statuses.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}
            </select>
            <label className="inline-flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={newTransition.requireComment}
                onChange={(e) => setNewTransition(t => ({ ...t, requireComment: e.target.checked }))}
              />
              Require comment
            </label>
            <button
              type="button"
              onClick={handleAddTransition}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300 text-xs font-semibold hover:bg-primary-50 dark:hover:bg-primary-900/20"
            >
              <Plus className="w-3.5 h-3.5" /> Add Transition
            </button>
          </div>
        )}
      </div>

      {/* Issue Types Summary */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Issue Types</h3>
        <div className="flex flex-wrap gap-2">
          {issueTypes.map((t) => (
            <span
              key={t.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
              {t.name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export default WorkflowBuilder;
