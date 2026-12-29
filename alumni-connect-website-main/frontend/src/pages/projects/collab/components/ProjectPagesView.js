import React, { useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import ReactMarkdown from 'react-markdown';
import { FileText, Plus, Trash2, Edit2, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';

const ProjectPagesView = ({ projectKey }) => {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', category: 'spec', content: '' });

  const pagesQuery = useQuery(['workspace-pages', projectKey], () => workspaceApi.listPages(projectKey), { staleTime: 10000 });
  const pages = pagesQuery.data?.pages || [];
  const canCreate = (pagesQuery.data?.permissions || []).includes('create_issue');
  const activePage = pages.find(p => p._id === selectedId) || pages[0] || null;

  const refresh = () => queryClient.invalidateQueries(['workspace-pages', projectKey]);

  const startNew = () => {
    setSelectedId('__new__');
    setDraft({ title: '', category: 'spec', content: '' });
    setEditing(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (selectedId === '__new__' || !activePage) {
        const res = await workspaceApi.createPage(projectKey, draft);
        setSelectedId(res.page._id);
        toast.success('Page created.');
      } else {
        await workspaceApi.updatePage(projectKey, activePage._id, draft);
        toast.success('Page saved.');
      }
      setEditing(false);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save page.');
    }
  };

  const handleDelete = async (pg) => {
    const ok = await confirm({ title: 'Delete Page', description: `Delete "${pg.title}"?`, confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    try {
      await workspaceApi.deletePage(projectKey, pg._id);
      setSelectedId(null);
      setEditing(false);
      toast.success('Page deleted.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete page.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Project Pages</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Specs, architecture docs, meeting notes, and sprint retrospectives.</p>
        </div>
        {canCreate && (
          <button type="button" onClick={startNew} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Page
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 space-y-1">
          {pages.length === 0 ? (
            <p className="text-xs text-slate-400 p-4 text-center">No pages yet.</p>
          ) : pages.map(pg => (
            <button
              key={pg._id}
              type="button"
              onClick={() => { setSelectedId(pg._id); setEditing(false); }}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${
                activePage?._id === pg._id && selectedId !== '__new__'
                  ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-semibold'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="truncate">{pg.title}</div>
              <div className="text-[10px] text-slate-400 capitalize">{pg.category.replace('_', ' ')}</div>
            </button>
          ))}
        </aside>

        <section className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 min-h-[320px]">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  value={draft.title}
                  onChange={(e) => setDraft(d => ({ ...d, title: e.target.value }))}
                  placeholder="Page title"
                  aria-label="Page title"
                  className="sm:col-span-2 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold"
                />
                <select aria-label="Page category" value={draft.category} onChange={(e) => setDraft(d => ({ ...d, category: e.target.value }))} className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  <option value="spec">Specification</option>
                  <option value="architecture">Architecture</option>
                  <option value="meeting_notes">Meeting Notes</option>
                  <option value="retrospective">Retrospective</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <textarea
                rows={12}
                value={draft.content}
                onChange={(e) => setDraft(d => ({ ...d, content: e.target.value }))}
                placeholder="Write your project notes, plans, or meeting summary..."
                aria-label="Page content"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(false)} className="px-3.5 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">
                  <Save className="w-3.5 h-3.5" /> Save Page
                </button>
              </div>
            </form>
          ) : activePage ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{activePage.title}</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5 capitalize">
                    {activePage.category.replace('_', ' ')} · Updated {new Date(activePage.updatedAt).toLocaleString()}
                  </p>
                </div>
                {canCreate && (
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => { setDraft({ title: activePage.title, category: activePage.category, content: activePage.content }); setEditing(true); }} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-xs">
                      <Edit2 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button type="button" onClick={() => handleDelete(activePage)} aria-label="Delete page" className="p-1.5 rounded-lg text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <ReactMarkdown>{activePage.content || '*Empty page.*'}</ReactMarkdown>
              </div>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-slate-400">
              <FileText className="w-10 h-10 text-slate-300 mb-2" />
              Select a page or create your first project document.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default ProjectPagesView;
