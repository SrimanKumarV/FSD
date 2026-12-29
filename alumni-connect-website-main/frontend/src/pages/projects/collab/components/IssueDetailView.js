import React, { useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import ReactMarkdown from 'react-markdown';
import {
  Eye,
  EyeOff,
  Copy,
  ArrowRightLeft,
  Trash2,
  Paperclip,
  Upload,
  Link2,
  MessageSquare,
  Clock,
  History,
  Plus,
  ExternalLink,
  X,
  Check,
  Send
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { getSafeExternalUrl } from '../../../../utils/safeUrl';
import { workspaceApi } from '../services/workspaceApi';
import {
  ISSUE_TYPE_META,
  PRIORITY_META,
  LINK_TYPE_OPTIONS,
  formatMinutes,
  parseDurationToMinutes
} from '../constants/workspaceConstants';

const IssueDetailView = ({ projectKey, issueKey, currentUser, allProjects = [], onOpenCreateSubtask }) => {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const fileRef = useRef(null);

  const [activityTab, setActivityTab] = useState('comments');
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [commentText, setCommentText] = useState('');
  const [replyParentId, setReplyParentId] = useState(null);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [linkType, setLinkType] = useState('relates_to');
  const [linkTargetKey, setLinkTargetKey] = useState('');
  const [worklogDuration, setWorklogDuration] = useState('');
  const [worklogDesc, setWorklogDesc] = useState('');
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTargetId, setMoveTargetId] = useState('');
  const [uploading, setUploading] = useState(false);

  const issueQuery = useQuery(
    ['workspace-issue', issueKey],
    () => workspaceApi.getIssue(issueKey),
    { staleTime: 5000 }
  );

  const commentsQuery = useQuery(
    ['workspace-issue-comments', issueKey],
    () => workspaceApi.listComments(issueKey),
    { staleTime: 5000 }
  );

  const membersQuery = useQuery(
    ['workspace-members', projectKey],
    () => workspaceApi.getMembers(projectKey),
    { staleTime: 30000 }
  );

  const epicsQuery = useQuery(
    ['workspace-epics-lookup', projectKey],
    () => workspaceApi.listIssues({ projectId: projectKey, issueType: 'epic', limit: 50 }),
    { staleTime: 30000 }
  );

  const refresh = () => {
    queryClient.invalidateQueries(['workspace-issue', issueKey]);
    queryClient.invalidateQueries(['workspace-issue-comments', issueKey]);
    queryClient.invalidateQueries(['workspace-issues', projectKey]);
    queryClient.invalidateQueries(['workspace-overview', projectKey]);
  };

  if (issueQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 h-96 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-96 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (issueQuery.isError || !issueQuery.data?.issue) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300 space-y-3">
        <p className="font-semibold">{issueQuery.error?.response?.data?.message || 'Issue not found.'}</p>
        <Link to={`/project-collaboration/p/${projectKey}/issues`} className="inline-block underline text-xs">
          Back to {projectKey} Issues
        </Link>
      </div>
    );
  }

  const issue = issueQuery.data.issue;
  const project = issueQuery.data.project;
  const permissions = project?.permissions || [];
  const myId = String(currentUser?._id || currentUser?.id || '');
  const isReporter = String(issue.reporter?._id || issue.reporter) === myId;
  const canEdit = permissions.includes('edit_issue') || (permissions.includes('edit_own_issue') && isReporter);
  const canDelete = permissions.includes('delete_issue');
  const canCreate = permissions.includes('create_issue');
  const isWatching = (issue.watchers || []).some(w => String(w._id || w) === myId);
  const comments = commentsQuery.data?.comments || [];
  const members = membersQuery.data?.members || [];
  const epics = epicsQuery.data?.issues || [];
  const statuses = project?.statuses || [];
  const typeMeta = ISSUE_TYPE_META[issue.issueType] || ISSUE_TYPE_META.task;
  const prioMeta = PRIORITY_META[issue.priority] || PRIORITY_META.medium;

  const handleFieldUpdate = async (patch, successMsg = 'Updated.') => {
    try {
      await workspaceApi.updateIssue(issue.key, patch);
      toast.success(successMsg);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed.');
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (newStatus === issue.status) return;
    try {
      await workspaceApi.transitionIssue(issue.key, { status: newStatus });
      toast.success(`Moved ${issue.key} to ${statuses.find(s => s.id === newStatus)?.name || newStatus}.`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Transition not allowed.');
    }
  };

  const handleToggleWatch = async () => {
    try {
      const res = await workspaceApi.toggleWatch(issue.key);
      toast.success(res.watching ? 'Watching this issue.' : 'Stopped watching.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update watch state.');
    }
  };

  const handleClone = async () => {
    try {
      const res = await workspaceApi.cloneIssue(issue.key);
      toast.success(`Cloned as ${res.issue.key}`);
      navigate(`/project-collaboration/p/${project.key}/issues/${res.issue.key}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to clone issue.');
    }
  };

  const handleMove = async () => {
    if (!moveTargetId) return;
    try {
      const res = await workspaceApi.moveIssue(issue.key, moveTargetId);
      setMoveOpen(false);
      toast.success(`Moved to ${res.issue.key}`);
      queryClient.invalidateQueries(['workspace-issues']);
      navigate(`/project-collaboration/p/${res.issue.projectKey}/issues/${res.issue.key}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to move issue.');
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: `Delete ${issue.key}`,
      description: `Permanently delete "${issue.summary}" and all its comments, attachments metadata, and links?`,
      confirmLabel: 'Delete Issue',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteIssue(issue.key);
      toast.success(`Deleted ${issue.key}.`);
      queryClient.invalidateQueries(['workspace-issues', project.key]);
      queryClient.invalidateQueries(['workspace-overview', project.key]);
      navigate(`/project-collaboration/p/${project.key}/issues`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete issue.');
    }
  };

  const handleUploadAttachment = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Maximum attachment size is 10 MB.');
      return;
    }
    setUploading(true);
    try {
      const up = await workspaceApi.uploadFile(file);
      await workspaceApi.addAttachment(issue.key, {
        url: up.url,
        publicId: up.publicId,
        fileName: up.fileName || file.name,
        fileSize: up.fileSize || file.size,
        mimeType: up.mimeType || file.type
      });
      toast.success(`Attached "${file.name}".`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleAddLink = async (e) => {
    e.preventDefault();
    if (!linkTargetKey.trim()) return;
    try {
      await workspaceApi.addLink(issue.key, { type: linkType, targetKey: linkTargetKey.trim().toUpperCase() });
      setLinkTargetKey('');
      toast.success('Issue link added.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to link issue.');
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      await workspaceApi.addComment(issue.key, { body: commentText.trim(), parentComment: replyParentId });
      setCommentText('');
      setReplyParentId(null);
      toast.success('Comment posted.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to post comment.');
    }
  };

  const handleSaveCommentEdit = async (commentId) => {
    try {
      await workspaceApi.updateComment(issue.key, commentId, editingCommentText.trim());
      setEditingCommentId(null);
      setEditingCommentText('');
      toast.success('Comment updated.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update comment.');
    }
  };

  const handleAddWorklog = async (e) => {
    e.preventDefault();
    const mins = parseDurationToMinutes(worklogDuration);
    if (!mins) {
      toast.error('Enter duration like "1h 30m", "2d", or "45".');
      return;
    }
    try {
      await workspaceApi.addWorklog(issue.key, { timeSpentMinutes: mins, description: worklogDesc.trim() });
      setWorklogDuration('');
      setWorklogDesc('');
      toast.success(`Logged ${formatMinutes(mins)}.`);
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to log work.');
    }
  };

  const handleAddLabel = (e) => {
    e.preventDefault();
    const next = labelInput.trim();
    if (!next) return;
    if ((issue.labels || []).includes(next)) { setLabelInput(''); return; }
    handleFieldUpdate({ labels: [...(issue.labels || []), next] }, 'Label added.');
    setLabelInput('');
  };

  const rootComments = comments.filter(c => !c.parentComment);
  const repliesByParent = comments.reduce((acc, c) => {
    if (c.parentComment) {
      const k = String(c.parentComment);
      if (!acc[k]) acc[k] = [];
      acc[k].push(c);
    }
    return acc;
  }, {});

  const totalEst = (issue.timeSpentMinutes || 0) + (issue.remainingEstimateMinutes || 0);
  const spentPct = totalEst > 0 ? Math.min(100, Math.round(((issue.timeSpentMinutes || 0) / totalEst) * 100)) : 0;
  const moveTargets = allProjects.filter(p => String(p._id) !== String(issue.project));

  return (
    <div className="space-y-4">
      {/* Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <nav className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" aria-label="Breadcrumb">
          <Link to="/project-collaboration" className="hover:underline">Projects</Link>
          <span>/</span>
          <Link to={`/project-collaboration/p/${project.key}/overview`} className="hover:underline font-medium">{project.name}</Link>
          <span>/</span>
          <Link to={`/project-collaboration/p/${project.key}/issues`} className="hover:underline">Issues</Link>
          <span>/</span>
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{issue.key}</span>
        </nav>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleWatch}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
              isWatching
                ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {isWatching ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{issue.watchers?.length || 0}</span>
          </button>

          {canCreate && (
            <button type="button" onClick={handleClone} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
              <Copy className="w-3.5 h-3.5" /> Clone
            </button>
          )}

          {canDelete && moveTargets.length > 0 && (
            <button type="button" onClick={() => { setMoveTargetId(moveTargets[0]._id); setMoveOpen(true); }} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
              <ArrowRightLeft className="w-3.5 h-3.5" /> Move
            </button>
          )}

          {canDelete && (
            <button type="button" onClick={handleDelete} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-2 space-y-5">
          {/* Header & Description */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${typeMeta.bg}`}>{typeMeta.label}</span>
              <span className="font-mono text-xs font-semibold text-slate-500">{issue.key}</span>
              {issue.parent && (
                <Link to={`/project-collaboration/p/${project.key}/issues/${issue.parent.key}`} className="text-[11px] text-primary-600 dark:text-primary-400 hover:underline">
                  Parent: {issue.parent.key}
                </Link>
              )}
            </div>

            {editingSummary ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={summaryDraft}
                  onChange={(e) => setSummaryDraft(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-lg border border-primary-400 bg-white dark:bg-slate-800 text-lg font-bold"
                />
                <button type="button" onClick={() => { handleFieldUpdate({ summary: summaryDraft }, 'Summary updated.'); setEditingSummary(false); }} aria-label="Save summary" className="p-2 rounded-lg bg-primary-600 text-white"><Check className="w-4 h-4" /></button>
                <button type="button" onClick={() => setEditingSummary(false)} aria-label="Cancel summary edit" className="p-2 rounded-lg border border-slate-300 dark:border-slate-700"><X className="w-4 h-4" /></button>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">{issue.summary}</h1>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => { setSummaryDraft(issue.summary); setEditingSummary(true); }}
                    className="text-xs font-medium text-primary-600 hover:underline shrink-0"
                  >
                    Edit
                  </button>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Description</h2>
                {canEdit && !editingDesc && (
                  <button type="button" onClick={() => { setDescDraft(issue.description || ''); setEditingDesc(true); }} className="text-xs font-medium text-primary-600 hover:underline">
                    Edit
                  </button>
                )}
              </div>
              {editingDesc ? (
                <div className="space-y-2">
                  <textarea
                    rows={6}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingDesc(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">Cancel</button>
                    <button type="button" onClick={() => { handleFieldUpdate({ description: descDraft }, 'Description saved.'); setEditingDesc(false); }} className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-xs font-semibold">Save</button>
                  </div>
                </div>
              ) : issue.description ? (
                <div className="prose prose-sm dark:prose-invert max-w-none text-slate-700 dark:text-slate-300">
                  <ReactMarkdown>{issue.description}</ReactMarkdown>
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">No description provided.</p>
              )}
            </div>
          </div>

          {/* Sub-tasks / Child Issues */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Sub-tasks & Child Issues ({issue.children?.length || 0})
              </h2>
              {canCreate && onOpenCreateSubtask && (
                <button
                  type="button"
                  onClick={() => onOpenCreateSubtask(project.key, issue._id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add sub-task
                </button>
              )}
            </div>
            {(issue.children || []).length === 0 ? (
              <p className="text-xs text-slate-400">No child issues linked.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {issue.children.map(ch => (
                  <li key={ch._id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <Link to={`/project-collaboration/p/${project.key}/issues/${ch.key}`} className="flex items-center gap-2 min-w-0 hover:underline">
                      <span className="font-mono font-semibold text-primary-600">{ch.key}</span>
                      <span className="truncate text-slate-800 dark:text-slate-200">{ch.summary}</span>
                    </Link>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold uppercase shrink-0">
                      {ch.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Linked Issues */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-slate-500" />
              Linked Issues ({issue.links?.length || 0})
            </h2>
            {(issue.links || []).length > 0 && (
              <ul className="space-y-1.5">
                {issue.links.map(l => (
                  <li key={l._id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-500 font-medium shrink-0">{l.type.replace(/_/g, ' ')}</span>
                      {l.target ? (
                        <Link to={`/project-collaboration/p/${l.target.key.split('-')[0]}/issues/${l.target.key}`} className="font-mono font-semibold text-primary-600 hover:underline truncate">
                          {l.target.key} — {l.target.summary}
                        </Link>
                      ) : (
                        <span className="text-slate-400">Deleted issue</span>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => workspaceApi.removeLink(issue.key, l._id).then(() => { toast.success('Unlinked.'); refresh(); }).catch(() => toast.error('Failed to unlink.'))}
                        aria-label="Remove link"
                        className="text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <form onSubmit={handleAddLink} className="flex flex-wrap gap-2 pt-1">
                <select value={linkType} onChange={(e) => setLinkType(e.target.value)} aria-label="Link relationship type" className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                  {LINK_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <input
                  type="text"
                  value={linkTargetKey}
                  onChange={(e) => setLinkTargetKey(e.target.value)}
                  placeholder={`Target issue key (e.g. ${project?.key || 'PROJ'}-2)`}
                  aria-label="Target issue key"
                  className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono uppercase"
                />
                <button type="submit" className="h-9 px-3 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-medium">
                  Link
                </button>
              </form>
            )}
          </div>

          {/* Attachments */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-slate-500" />
                Attachments ({issue.attachments?.length || 0})
              </h2>
              {canCreate && (
                <>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading...' : 'Upload'}
                  </button>
                  <input ref={fileRef} type="file" onChange={handleUploadAttachment} className="hidden" />
                </>
              )}
            </div>
            {(issue.attachments || []).length === 0 ? (
              <p className="text-xs text-slate-400">No files attached.</p>
            ) : (
              <ul className="space-y-1.5">
                {issue.attachments.map(att => {
                  const safeUrl = getSafeExternalUrl(att.url);
                  return (
                    <li key={att._id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {safeUrl ? (
                          <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-600 hover:underline truncate flex items-center gap-1">
                            {att.fileName} <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="truncate">{att.fileName}</span>
                        )}
                      </div>
                      {(canDelete || String(att.uploadedBy?._id || att.uploadedBy) === myId) && (
                        <button
                          type="button"
                          onClick={() => workspaceApi.removeAttachment(issue.key, att._id).then(() => { toast.success('Attachment removed.'); refresh(); }).catch(() => toast.error('Failed to remove attachment.'))}
                          aria-label={`Remove ${att.fileName}`}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Activity Tabs: Comments / Work Log / History */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800">
              {[
                { id: 'comments', label: `Comments (${comments.length})`, icon: MessageSquare },
                { id: 'worklog', label: `Work Log (${issue.worklogs?.length || 0})`, icon: Clock },
                { id: 'history', label: `History (${issue.transitionHistory?.length || 0})`, icon: History }
              ].map(t => {
                const Ic = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActivityTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                      activityTab === t.id
                        ? 'border-primary-600 text-primary-600 dark:text-primary-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Ic className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {activityTab === 'comments' && (
              <div className="space-y-4">
                {canCreate && (
                  <form onSubmit={handleAddComment} className="space-y-2">
                    {replyParentId && (
                      <div className="text-[11px] text-primary-600 flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 px-2.5 py-1 rounded">
                        <span>Replying to comment</span>
                        <button type="button" onClick={() => setReplyParentId(null)} className="underline">Cancel</button>
                      </div>
                    )}
                    <textarea
                      rows={3}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a comment..."
                      aria-label="Write a comment"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                    />
                    <div className="flex justify-end">
                      <button type="submit" disabled={!commentText.trim()} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold disabled:opacity-50">
                        <Send className="w-3.5 h-3.5" /> Comment
                      </button>
                    </div>
                  </form>
                )}

                {rootComments.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">No comments yet.</p>
                ) : (
                  <div className="space-y-3">
                    {rootComments.map((c) => {
                      const isAuthor = String(c.author?._id || c.author) === myId;
                      const replies = repliesByParent[String(c._id)] || [];
                      return (
                        <div key={c._id} className="space-y-2">
                          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">{c.author?.name || 'User'}</span>
                              <span className="text-[11px] text-slate-400">
                                {new Date(c.createdAt).toLocaleString()} {c.editedAt ? '(edited)' : ''}
                              </span>
                            </div>
                            {editingCommentId === c._id ? (
                              <div className="space-y-1.5">
                                <textarea rows={2} value={editingCommentText} onChange={(e) => setEditingCommentText(e.target.value)} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs" />
                                <div className="flex gap-2 justify-end">
                                  <button type="button" onClick={() => setEditingCommentId(null)} className="px-2 py-1 rounded border text-[11px]">Cancel</button>
                                  <button type="button" onClick={() => handleSaveCommentEdit(c._id)} className="px-2 py-1 rounded bg-primary-600 text-white text-[11px]">Save</button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{c.body}</p>
                            )}
                            <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-500">
                              {canCreate && <button type="button" onClick={() => setReplyParentId(c._id)} className="hover:text-primary-600">Reply</button>}
                              {isAuthor && <button type="button" onClick={() => { setEditingCommentId(c._id); setEditingCommentText(c.body); }} className="hover:text-primary-600">Edit</button>}
                              {(isAuthor || canDelete) && <button type="button" onClick={() => workspaceApi.deleteComment(issue.key, c._id).then(() => { toast.success('Comment deleted.'); refresh(); }).catch(() => toast.error('Delete failed.'))} className="hover:text-red-600">Delete</button>}
                            </div>
                          </div>

                          {replies.length > 0 && (
                            <div className="pl-5 border-l-2 border-slate-200 dark:border-slate-700 space-y-2">
                              {replies.map(r => (
                                <div key={r._id} className="p-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-700/70 text-xs space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">{r.author?.name || 'User'}</span>
                                    <span className="text-[10px] text-slate-400">{new Date(r.createdAt).toLocaleString()}</span>
                                  </div>
                                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{r.body}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activityTab === 'worklog' && (
              <div className="space-y-4">
                {canCreate && (
                  <form onSubmit={handleAddWorklog} className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={worklogDuration}
                      onChange={(e) => setWorklogDuration(e.target.value)}
                      placeholder="Duration (e.g. 1h 30m)"
                      aria-label="Worklog duration"
                      className="w-40 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                    <input
                      type="text"
                      value={worklogDesc}
                      onChange={(e) => setWorklogDesc(e.target.value)}
                      placeholder="Work description (optional)"
                      aria-label="Worklog description"
                      className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                    <button type="submit" className="h-9 px-3 rounded-lg bg-primary-600 text-white text-xs font-semibold">Log Work</button>
                  </form>
                )}
                {(issue.worklogs || []).length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">No work logged yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {issue.worklogs.map(w => (
                      <li key={w._id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{w.author?.name || 'User'}</span>
                          <span className="mx-1.5 font-mono text-primary-600 font-semibold">{formatMinutes(w.timeSpentMinutes)}</span>
                          <span className="text-slate-500">{w.description}</span>
                        </div>
                        {(canDelete || String(w.author?._id || w.author) === myId) && (
                          <button type="button" onClick={() => workspaceApi.deleteWorklog(issue.key, w._id).then(() => { toast.success('Worklog removed.'); refresh(); })} aria-label="Delete worklog" className="text-slate-400 hover:text-red-600">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activityTab === 'history' && (
              <ul className="space-y-2.5 text-xs">
                {(issue.transitionHistory || []).slice().reverse().map((h, i) => (
                  <li key={i} className="flex items-start justify-between gap-2 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{h.changedBy?.name || 'User'}</span>{' '}
                      <span className="text-slate-500">changed status</span>{' '}
                      <span className="font-mono px-1 rounded bg-slate-100 dark:bg-slate-800">{h.fromStatus}</span>
                      {' → '}
                      <span className="font-mono px-1 rounded bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300">{h.toStatus}</span>
                      {h.comment && <p className="text-slate-500 mt-0.5 italic">"{h.comment}"</p>}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">{new Date(h.changedAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* RIGHT DETAILS PANEL */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Details</h2>

          <div>
            <label htmlFor="id-status" className="block text-[11px] font-semibold text-slate-500 mb-1">Status</label>
            <select
              id="id-status"
              disabled={!canEdit}
              value={issue.status}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-60"
            >
              {statuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>

          <div>
            <label htmlFor="id-assignee" className="block text-[11px] font-semibold text-slate-500 mb-1">Assignee</label>
            <select
              id="id-assignee"
              disabled={!permissions.includes('assign_issue') && !isReporter}
              value={issue.assignee?._id || ''}
              onChange={(e) => handleFieldUpdate({ assignee: e.target.value || null }, 'Assignee updated.')}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-60"
            >
              <option value="">Unassigned</option>
              {members.map(m => <option key={m._id} value={m.user?._id || ''}>{m.user?.name}</option>)}
            </select>
          </div>

          <div className="flex justify-between items-center text-xs py-1">
            <span className="text-slate-500 font-semibold">Reporter</span>
            <span className="text-slate-800 dark:text-slate-200">{issue.reporter?.name || '—'}</span>
          </div>

          <div>
            <label htmlFor="id-priority" className="block text-[11px] font-semibold text-slate-500 mb-1">Priority</label>
            <select
              id="id-priority"
              disabled={!canEdit}
              value={issue.priority}
              onChange={(e) => handleFieldUpdate({ priority: e.target.value }, 'Priority updated.')}
              className={`w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-60 ${prioMeta.badge}`}
            >
              {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>

          {issue.issueType !== 'epic' && (
            <div>
              <label htmlFor="id-epic" className="block text-[11px] font-semibold text-slate-500 mb-1">Epic</label>
              <select
                id="id-epic"
                disabled={!canEdit}
                value={issue.epic?._id || ''}
                onChange={(e) => handleFieldUpdate({ epic: e.target.value || null }, 'Epic updated.')}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-60"
              >
                <option value="">None</option>
                {epics.map(ep => <option key={ep._id} value={ep._id}>{ep.key} — {ep.summary}</option>)}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="id-points" className="block text-[11px] font-semibold text-slate-500 mb-1">Story Points</label>
              <input
                id="id-points"
                type="number"
                min="0"
                max="500"
                disabled={!canEdit}
                defaultValue={issue.storyPoints ?? ''}
                onBlur={(e) => {
                  const v = e.target.value === '' ? null : Number(e.target.value);
                  if (v !== issue.storyPoints) handleFieldUpdate({ storyPoints: v }, 'Story points saved.');
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-60"
              />
            </div>
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 mb-1">Resolution</span>
              <div className="h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center text-xs text-slate-700 dark:text-slate-300">
                {issue.resolution || 'Unresolved'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="id-start" className="block text-[11px] font-semibold text-slate-500 mb-1">Start Date</label>
              <input
                id="id-start"
                type="date"
                disabled={!canEdit}
                value={issue.startDate ? new Date(issue.startDate).toISOString().slice(0, 10) : ''}
                onChange={(e) => handleFieldUpdate({ startDate: e.target.value || null }, 'Start date updated.')}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="id-due" className="block text-[11px] font-semibold text-slate-500 mb-1">Due Date</label>
              <input
                id="id-due"
                type="date"
                disabled={!canEdit}
                value={issue.dueDate ? new Date(issue.dueDate).toISOString().slice(0, 10) : ''}
                onChange={(e) => handleFieldUpdate({ dueDate: e.target.value || null }, 'Due date updated.')}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] disabled:opacity-60"
              />
            </div>
          </div>

          {/* Time Tracking */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Logged: <strong className="text-slate-800 dark:text-slate-200">{formatMinutes(issue.timeSpentMinutes)}</strong></span>
              <span>Remaining: <strong className="text-slate-800 dark:text-slate-200">{issue.remainingEstimateMinutes !== null ? formatMinutes(issue.remainingEstimateMinutes) : '—'}</strong></span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-primary-600 rounded-full" style={{ width: `${spentPct}%` }} />
            </div>
            {issue.originalEstimateMinutes !== null && (
              <div className="text-[11px] text-slate-400">Original estimate: {formatMinutes(issue.originalEstimateMinutes)}</div>
            )}
          </div>

          {/* Labels */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <span className="block text-[11px] font-semibold text-slate-500">Labels</span>
            <div className="flex flex-wrap gap-1.5">
              {(issue.labels || []).map(lbl => (
                <span key={lbl} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300">
                  {lbl}
                  {canEdit && (
                    <button type="button" aria-label={`Remove label ${lbl}`} onClick={() => handleFieldUpdate({ labels: issue.labels.filter(x => x !== lbl) }, 'Label removed.')}>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {canEdit && (
              <form onSubmit={handleAddLabel} className="flex gap-1.5">
                <input
                  type="text"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder="Add label..."
                  aria-label="Add label"
                  className="flex-1 h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <button type="submit" className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium">+</button>
              </form>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 space-y-0.5">
            <div>Created: {new Date(issue.createdAt).toLocaleString()}</div>
            <div>Updated: {new Date(issue.updatedAt).toLocaleString()}</div>
            <div>Version: v{issue.version || 1}</div>
          </div>
        </aside>
      </div>

      {/* Move Issue Dialog */}
      {moveOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Move {issue.key}</h3>
            <p className="text-xs text-slate-500">Select the destination project. A new issue key will be assigned automatically.</p>
            <select
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(e.target.value)}
              aria-label="Target project"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              {moveTargets.map(p => <option key={p._id} value={p._id}>{p.name} ({p.key})</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveOpen(false)} className="px-3.5 py-2 rounded-lg border text-xs font-medium">Cancel</button>
              <button type="button" onClick={handleMove} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-semibold">Move Issue</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default IssueDetailView;
