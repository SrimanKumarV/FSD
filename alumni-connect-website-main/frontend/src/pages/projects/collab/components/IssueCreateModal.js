import React, { useState, useEffect, useRef } from 'react';
import { useQuery } from 'react-query';
import { X, Upload, Paperclip, Trash2, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';
import { PRIORITY_META, parseDurationToMinutes } from '../constants/workspaceConstants';

const IssueCreateModal = ({
  isOpen,
  onClose,
  onCreated,
  projects = [],
  defaultProjectKey = '',
  defaultIssueType = '',
  defaultParentId = '',
  defaultEpicId = ''
}) => {
  const fileRef = useRef(null);
  const [projectKey, setProjectKey] = useState(defaultProjectKey || projects[0]?.key || '');
  const [issueType, setIssueType] = useState(defaultIssueType || 'task');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [status, setStatus] = useState('');
  const [assignee, setAssignee] = useState('');
  const [epic, setEpic] = useState(defaultEpicId || '');
  const [labelsInput, setLabelsInput] = useState('');
  const [storyPoints, setStoryPoints] = useState('');
  const [estimateInput, setEstimateInput] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setProjectKey(defaultProjectKey || projects[0]?.key || '');
    if (defaultIssueType) setIssueType(defaultIssueType);
    setEpic(defaultEpicId || '');
    setError('');
  }, [isOpen, defaultProjectKey, defaultIssueType, defaultEpicId, projects]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEsc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const projectQuery = useQuery(
    ['workspace-project', projectKey],
    () => workspaceApi.getProject(projectKey),
    { enabled: isOpen && Boolean(projectKey), staleTime: 15000 }
  );

  const membersQuery = useQuery(
    ['workspace-members', projectKey],
    () => workspaceApi.getMembers(projectKey),
    { enabled: isOpen && Boolean(projectKey), staleTime: 15000 }
  );

  const epicsQuery = useQuery(
    ['workspace-epics-lookup', projectKey],
    () => workspaceApi.listIssues({ projectId: projectKey, issueType: 'epic', limit: 50 }),
    { enabled: isOpen && Boolean(projectKey), staleTime: 15000 }
  );

  const activeProj = projectQuery.data?.project;
  const issueTypes = activeProj?.issueTypes || [
    { id: 'task', name: 'Task' },
    { id: 'story', name: 'Story' },
    { id: 'bug', name: 'Bug' },
    { id: 'epic', name: 'Epic' },
    { id: 'subtask', name: 'Sub-task' }
  ];
  const statuses = activeProj?.statuses || [];
  const members = membersQuery.data?.members || [];
  const epics = epicsQuery.data?.issues || [];

  useEffect(() => {
    if (!activeProj) return;
    if (!status && statuses.length > 0) setStatus(statuses[0].id);
    if (defaultIssueType && issueTypes.some(t => t.id === defaultIssueType)) {
      setIssueType(defaultIssueType);
    } else if (!issueTypes.some(t => t.id === issueType)) {
      setIssueType(activeProj.defaultIssueType || issueTypes[0]?.id || 'task');
    }
  }, [activeProj]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  const handleFilePick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Maximum attachment size is 10 MB.');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await workspaceApi.uploadFile(file);
      setAttachments(prev => [...prev, {
        url: uploaded.url,
        publicId: uploaded.publicId,
        fileName: uploaded.fileName || file.name,
        fileSize: uploaded.fileSize || file.size,
        mimeType: uploaded.mimeType || file.type
      }]);
      toast.success(`Attached "${file.name}".`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'File upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!projectKey) {
      setError('Select a project first.');
      return;
    }
    if (summary.trim().length < 2) {
      setError('Summary must be at least 2 characters.');
      return;
    }
    const estMins = parseDurationToMinutes(estimateInput);
    if (estimateInput.trim() && estMins === null) {
      setError('Estimate format invalid. Use e.g. "2h 30m", "1d", or minutes like "90".');
      return;
    }
    if (startDate && dueDate && dueDate < startDate) {
      setError('Due date cannot precede start date.');
      return;
    }

    setSubmitting(true);
    try {
      const labels = labelsInput.split(',').map(l => l.trim()).filter(Boolean);
      const res = await workspaceApi.createIssue({
        projectId: projectKey,
        issueType,
        summary: summary.trim(),
        description,
        priority,
        status: status || undefined,
        assignee: assignee || null,
        epic: issueType === 'epic' ? null : (epic || null),
        parent: defaultParentId || null,
        labels,
        storyPoints: storyPoints === '' ? null : Number(storyPoints),
        originalEstimateMinutes: estMins,
        startDate: startDate || null,
        dueDate: dueDate || null,
        attachments
      });
      toast.success(`Created ${res.issue.key}!`);
      setSummary('');
      setDescription('');
      setLabelsInput('');
      setStoryPoints('');
      setEstimateInput('');
      setStartDate('');
      setDueDate('');
      setAttachments([]);
      if (onCreated) onCreated(res.issue);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create issue.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-issue-title"
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 id="create-issue-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Create Issue
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Fields marked with * are required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create issue dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="create-issue-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ci-project" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Project *
              </label>
              <select
                id="ci-project"
                required
                value={projectKey}
                onChange={(e) => { setProjectKey(e.target.value); setStatus(''); setEpic(''); }}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {projects.length === 0 && <option value="">No projects available</option>}
                {projects.map(p => (
                  <option key={p._id} value={p.key}>{p.name} ({p.key})</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ci-type" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Issue Type *
              </label>
              <select
                id="ci-type"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {issueTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ci-summary" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Summary *
            </label>
            <input
              id="ci-summary"
              type="text"
              required
              maxLength={255}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Concise title describing what needs to be done..."
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ci-desc" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Description (rich formatting supported)
            </label>
            <textarea
              id="ci-desc"
              rows={4}
              maxLength={25000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add acceptance criteria, steps to reproduce, or technical notes..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ci-status" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Status
              </label>
              <select
                id="ci-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {statuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ci-priority" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Priority
              </label>
              <select
                id="ci-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ci-assignee" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Assignee
              </label>
              <select
                id="ci-assignee"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                <option value="">Unassigned</option>
                {members.map(m => (
                  <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="ci-points" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Story Points
              </label>
              <input
                id="ci-points"
                type="number"
                min="0"
                max="500"
                step="0.5"
                value={storyPoints}
                onChange={(e) => setStoryPoints(e.target.value)}
                placeholder="e.g. 3"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ci-est" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Original Estimate
              </label>
              <input
                id="ci-est"
                type="text"
                value={estimateInput}
                onChange={(e) => setEstimateInput(e.target.value)}
                placeholder="e.g. 2h 30m"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ci-start" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Start Date
              </label>
              <input
                id="ci-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div>
              <label htmlFor="ci-due" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Due Date
              </label>
              <input
                id="ci-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ci-labels" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Labels (comma separated)
              </label>
              <input
                id="ci-labels"
                type="text"
                value={labelsInput}
                onChange={(e) => setLabelsInput(e.target.value)}
                placeholder="backend, security, ui"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            {issueType !== 'epic' && (
              <div>
                <label htmlFor="ci-epic" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Epic
                </label>
                <select
                  id="ci-epic"
                  value={epic}
                  onChange={(e) => setEpic(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                >
                  <option value="">None</option>
                  {epics.map(ep => <option key={ep._id} value={ep._id}>{ep.key} — {ep.summary}</option>)}
                </select>
              </div>
            )}
          </div>

          {/* Attachments */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Attachments</span>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Attach file'}
              </button>
              <input ref={fileRef} type="file" onChange={handleFilePick} className="hidden" />
            </div>
            {attachments.length > 0 && (
              <ul className="space-y-1">
                {attachments.map((att, idx) => (
                  <li key={`${att.url}-${idx}`} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                    <span className="flex items-center gap-2 truncate">
                      <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{att.fileName}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachments(prev => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${att.fileName}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-issue-form"
            disabled={submitting || uploading || !projectKey}
            className="px-5 py-2 rounded-lg text-sm font-semibold bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50"
          >
            {submitting ? 'Creating...' : 'Create Issue'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default IssueCreateModal;
