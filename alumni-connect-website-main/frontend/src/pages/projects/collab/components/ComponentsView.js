import React, { useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Boxes, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';

const ComponentsView = ({ projectKey }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', lead: '', defaultAssignee: '' });

  const compQuery = useQuery(['workspace-components', projectKey], () => workspaceApi.listComponents(projectKey), { staleTime: 10000 });
  const membersQuery = useQuery(['workspace-members', projectKey], () => workspaceApi.getMembers(projectKey), { staleTime: 30000 });

  const components = compQuery.data?.components || [];
  const members = membersQuery.data?.members || [];
  const canManage = (compQuery.data?.permissions || []).includes('manage_settings');

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await workspaceApi.createComponent({
        projectId: projectKey,
        name: form.name.trim(),
        description: form.description.trim(),
        lead: form.lead || null,
        defaultAssignee: form.defaultAssignee || null
      });
      toast.success('Component created.');
      setForm({ name: '', description: '', lead: '', defaultAssignee: '' });
      setModalOpen(false);
      queryClient.invalidateQueries(['workspace-components', projectKey]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create component.');
    }
  };

  const handleDelete = async (c) => {
    const ok = await confirm({
      title: 'Delete Component',
      description: c.totalIssues > 0
        ? `"${c.name}" is used by ${c.totalIssues} issue(s). Detach it and delete?`
        : `Delete component "${c.name}"?`,
      confirmLabel: 'Delete',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteComponent(c._id, true);
      toast.success('Component deleted.');
      queryClient.invalidateQueries(['workspace-components', projectKey]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete component.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Components</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Organize work into logical subsystems with leads and issue counts.</p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setModalOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Create Component
          </button>
        )}
      </div>

      {components.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
          <Boxes className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          No components defined yet.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Component</th>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Default Assignee</th>
                <th className="px-4 py-3 text-right">Issues</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {components.map(c => (
                <tr key={c._id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                    {c.description && <div className="text-slate-500">{c.description}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{c.lead?.name || '—'}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{c.defaultAssignee?.name || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono">{c.completedIssues}/{c.totalIssues}</td>
                  <td className="px-4 py-3 text-right">
                    {canManage && (
                      <button type="button" onClick={() => handleDelete(c)} aria-label={`Delete ${c.name}`} className="p-1 text-slate-400 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Create Component</h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="cmp-name" className="block text-xs font-semibold mb-1">Name *</label>
              <input id="cmp-name" required value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Backend API" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label htmlFor="cmp-desc" className="block text-xs font-semibold mb-1">Description</label>
              <textarea id="cmp-desc" rows={2} value={form.description} onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cmp-lead" className="block text-xs font-semibold mb-1">Lead</label>
                <select id="cmp-lead" value={form.lead} onChange={(e) => setForm(f => ({ ...f, lead: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">None</option>
                  {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="cmp-def" className="block text-xs font-semibold mb-1">Default Assignee</label>
                <select id="cmp-def" value={form.defaultAssignee} onChange={(e) => setForm(f => ({ ...f, defaultAssignee: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="">Unassigned</option>
                  {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Create</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ComponentsView;
