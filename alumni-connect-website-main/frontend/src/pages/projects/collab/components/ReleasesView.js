import React, { useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Tag, Plus, Trash2, CheckCircle2, Archive, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';

const STATUS_BADGE = {
  UNRELEASED: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  RELEASED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  ARCHIVED: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
};

const ReleasesView = ({ projectKey }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ name: '', version: '', description: '', startDate: '', releaseDate: '' });

  const relQuery = useQuery(['workspace-releases', projectKey], () => workspaceApi.listReleases(projectKey), { staleTime: 10000 });
  const releases = relQuery.data?.releases || [];
  const canManage = (relQuery.data?.permissions || []).includes('manage_releases');

  const refresh = () => {
    queryClient.invalidateQueries(['workspace-releases', projectKey]);
    queryClient.invalidateQueries(['workspace-timeline', projectKey]);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await workspaceApi.createRelease({
        projectId: projectKey,
        name: form.name.trim(),
        version: form.version.trim() || form.name.trim(),
        description: form.description.trim(),
        startDate: form.startDate || null,
        releaseDate: form.releaseDate || null
      });
      toast.success('Release created.');
      setForm({ name: '', version: '', description: '', startDate: '', releaseDate: '' });
      setModalOpen(false);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create release.');
    }
  };

  const handleStatus = async (rel, status) => {
    try {
      await workspaceApi.updateRelease(rel._id, { status });
      toast.success(`"${rel.name}" marked ${status}.`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed.');
    }
  };

  const handleDelete = async (rel) => {
    const ok = await confirm({
      title: 'Delete Release',
      description: `Delete "${rel.name}"? Linked issues will be detached if present.`,
      confirmLabel: 'Delete',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteRelease(rel._id, true);
      toast.success('Release deleted.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete release.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Releases & Versions</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Releases remain UNRELEASED until explicitly marked RELEASED by a manager or admin.
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setModalOpen(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Create Release
          </button>
        )}
      </div>

      {releases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-xs text-slate-500">
          <Tag className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          No releases created yet.
        </div>
      ) : (
        <div className="space-y-3">
          {releases.map(rel => (
            <div key={rel._id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{rel.name}</h2>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_BADGE[rel.status]}`}>{rel.status}</span>
                  </div>
                  {rel.description && <p className="text-xs text-slate-500 mt-1">{rel.description}</p>}
                  <div className="text-[11px] text-slate-400 mt-1">
                    Release date: {rel.releaseDate ? new Date(rel.releaseDate).toLocaleDateString() : 'TBD'} · {rel.metrics.completedIssues}/{rel.metrics.totalIssues} issues done
                  </div>
                </div>
                {canManage && (
                  <div className="flex items-center gap-1.5">
                    {rel.status !== 'RELEASED' && (
                      <button type="button" onClick={() => handleStatus(rel, 'RELEASED')} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Release
                      </button>
                    )}
                    {rel.status !== 'ARCHIVED' && (
                      <button type="button" onClick={() => handleStatus(rel, 'ARCHIVED')} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">
                        <Archive className="w-3.5 h-3.5" /> Archive
                      </button>
                    )}
                    <button type="button" onClick={() => handleDelete(rel)} aria-label={`Delete ${rel.name}`} className="p-1.5 text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${rel.metrics.progressPercent}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold">Create Release</h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label htmlFor="rel-name" className="block text-xs font-semibold mb-1">Version / Name *</label>
              <input id="rel-name" required value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} placeholder="v1.0.0" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label htmlFor="rel-desc" className="block text-xs font-semibold mb-1">Description</label>
              <textarea id="rel-desc" rows={2} value={form.description} onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rel-start" className="block text-xs font-semibold mb-1">Start Date</label>
                <input id="rel-start" type="date" value={form.startDate} onChange={(e) => setForm(f => ({ ...f, startDate: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
              </div>
              <div>
                <label htmlFor="rel-date" className="block text-xs font-semibold mb-1">Release Date</label>
                <input id="rel-date" type="date" value={form.releaseDate} onChange={(e) => setForm(f => ({ ...f, releaseDate: e.target.value }))} className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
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

export default ReleasesView;
