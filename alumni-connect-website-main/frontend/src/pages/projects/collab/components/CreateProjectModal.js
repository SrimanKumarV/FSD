import React, { useState, useEffect } from 'react';
import { X, Search, UserPlus, Check, AlertCircle, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { workspaceApi } from '../services/workspaceApi';
import {
  CATEGORY_OPTIONS,
  VISIBILITY_OPTIONS,
  ROLE_META,
  getProjectIcon,
  suggestProjectKey
} from '../constants/workspaceConstants';

const FALLBACK_TEMPLATES = [
  {
    id: 'scrum',
    name: 'Scrum',
    tagline: 'Sprint-driven delivery with backlog, epics, velocity, and burndown.',
    icon: 'rocket',
    color: '#2563eb',
    features: ['Backlog', 'Sprints', 'Epics', 'Story Points'],
    statuses: [
      { id: 'todo', name: 'TO DO', color: '#64748b' },
      { id: 'in_progress', name: 'IN PROGRESS', color: '#2563eb' },
      { id: 'in_review', name: 'IN REVIEW', color: '#7c3aed' },
      { id: 'done', name: 'DONE', color: '#16a34a' }
    ]
  },
  {
    id: 'kanban',
    name: 'Kanban',
    tagline: 'Continuous flow board with WIP limits and cycle time.',
    icon: 'kanban',
    color: '#0891b2',
    features: ['Continuous Board', 'WIP Limits', 'Swimlanes'],
    statuses: [
      { id: 'todo', name: 'TO DO', color: '#64748b' },
      { id: 'in_progress', name: 'IN PROGRESS', color: '#2563eb' },
      { id: 'in_review', name: 'IN REVIEW', color: '#7c3aed' },
      { id: 'done', name: 'DONE', color: '#16a34a' }
    ]
  }
];

const FALLBACK_ICONS = ['rocket', 'kanban', 'code', 'bug', 'layers', 'compass', 'cpu', 'database', 'globe', 'sparkles', 'shield', 'terminal'];
const FALLBACK_COLORS = ['#2563eb', '#4f46e5', '#7c3aed', '#0ea5e9', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777', '#475569'];

const CreateProjectModal = ({ isOpen, onClose, onCreated, meta = null, currentUser = null }) => {
  const templates = meta?.templates?.length ? meta.templates : FALLBACK_TEMPLATES;
  const iconOptions = meta?.icons?.length ? meta.icons : FALLBACK_ICONS;
  const colorOptions = meta?.colors?.length ? meta.colors : FALLBACK_COLORS;

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState('scrum');
  const [category, setCategory] = useState('software');
  const [visibility, setVisibility] = useState('team');
  const [icon, setIcon] = useState('rocket');
  const [color, setColor] = useState('#2563eb');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);

  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const t = templates.find(x => x.id === template);
    if (t) {
      setIcon(t.icon || 'rocket');
      setColor(t.color || '#2563eb');
    }
  }, [template, isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen) return undefined;
    const trimmed = memberQuery.trim();
    if (trimmed.length < 2) {
      setMemberResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await workspaceApi.lookupUsers(trimmed);
        const myId = String(currentUser?._id || currentUser?.id || '');
        setMemberResults((res.users || []).filter(u => String(u._id) !== myId));
      } catch {
        setMemberResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [memberQuery, isOpen, currentUser]);

  if (!isOpen) return null;

  const selectedTemplate = templates.find(t => t.id === template) || templates[0];

  const handleNameChange = (value) => {
    setName(value);
    if (!keyEdited) {
      setKey(suggestProjectKey(value));
    }
  };

  const handleAddMember = (userDoc) => {
    if (selectedMembers.some(m => m.userId === userDoc._id)) return;
    setSelectedMembers(prev => [...prev, {
      userId: userDoc._id,
      name: userDoc.name,
      email: userDoc.email,
      role: 'developer'
    }]);
    setMemberQuery('');
    setMemberResults([]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanName = name.trim();
    const cleanKey = key.trim().toUpperCase();
    if (cleanName.length < 2) {
      setError('Project name must be at least 2 characters.');
      return;
    }
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(cleanKey)) {
      setError('Project key must be 2–10 uppercase letters/digits starting with a letter.');
      return;
    }
    if (startDate && targetDate && targetDate < startDate) {
      setError('Target completion date cannot precede start date.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await workspaceApi.createProject({
        name: cleanName,
        key: cleanKey,
        description: description.trim(),
        template,
        category,
        visibility,
        icon,
        color,
        startDate: startDate || null,
        targetDate: targetDate || null,
        defaultIssueType: selectedTemplate?.defaultIssueType,
        members: selectedMembers.map(m => ({ userId: m.userId, role: m.role }))
      });
      toast.success(`Project "${res.project.name}" (${res.project.key}) created!`);
      onCreated(res.project);
      // Reset fields for next open
      setName('');
      setKey('');
      setKeyEdited(false);
      setDescription('');
      setStartDate('');
      setTargetDate('');
      setSelectedMembers([]);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
        className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 id="create-project-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Create Workspace Project
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose a template to auto-configure workflow statuses, board columns, and issue types.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create project dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="create-workspace-project-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Template Selection */}
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Project Template
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {templates.map((tpl) => {
                const TIcon = getProjectIcon(tpl.icon);
                const selected = template === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplate(tpl.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1.5 ${
                      selected
                        ? 'border-primary-500 ring-2 ring-primary-500/20 bg-primary-50/60 dark:bg-primary-900/20'
                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-white"
                        style={{ backgroundColor: tpl.color || '#2563eb' }}
                      >
                        <TIcon className="w-4 h-4" />
                      </span>
                      {selected && <Check className="w-4 h-4 text-primary-600 dark:text-primary-400" />}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{tpl.tagline}</div>
                  </button>
                );
              })}
            </div>
            {selectedTemplate?.statuses?.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium">Default workflow:</span>
                {selectedTemplate.statuses.map((s, idx) => (
                  <React.Fragment key={s.id}>
                    <span className="px-1.5 py-0.5 rounded font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {s.name}
                    </span>
                    {idx < selectedTemplate.statuses.length - 1 && <span>→</span>}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>

          {/* Name & Key */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="cp-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
                Project Name <span className="text-red-500">*</span>
              </label>
              <input
                id="cp-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Alumnex Mentorship Platform"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cp-key" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
                Project Key <span className="text-red-500">*</span>
              </label>
              <input
                id="cp-key"
                type="text"
                required
                maxLength={10}
                value={key}
                onChange={(e) => {
                  setKeyEdited(true);
                  setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                }}
                placeholder="ALUM"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="cp-desc" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              Description
            </label>
            <textarea
              id="cp-desc"
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Outline project goals, deliverables, and team scope..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 focus:outline-none resize-y"
            />
          </div>

          {/* Category, Visibility, Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="cp-cat" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Category
              </label>
              <select
                id="cp-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {CATEGORY_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cp-vis" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Visibility
              </label>
              <select
                id="cp-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {VISIBILITY_OPTIONS.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cp-start" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Start Date
              </label>
              <input
                id="cp-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cp-target" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Target Date
              </label>
              <input
                id="cp-target"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Icon & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Icon</span>
              <div className="flex flex-wrap gap-1.5">
                {iconOptions.map((iconId) => {
                  const IconComp = getProjectIcon(iconId);
                  return (
                    <button
                      key={iconId}
                      type="button"
                      onClick={() => setIcon(iconId)}
                      aria-label={`Select ${iconId} icon`}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center border transition-all ${
                        icon === iconId
                          ? 'border-primary-500 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      style={icon === iconId ? { backgroundColor: color } : undefined}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Accent Color</span>
              <div className="flex flex-wrap gap-2">
                {colorOptions.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={`w-7 h-7 rounded-full transition-transform ${color === hex ? 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900 scale-110' : 'hover:scale-105'}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Member Invitations */}
          <div>
            <label htmlFor="cp-members" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Invite Initial Team Members (Optional)
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="cp-members"
                type="text"
                value={memberQuery}
                onChange={(e) => setMemberQuery(e.target.value)}
                placeholder="Search Alumnex members by name, email, or department..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
              {(searchingUsers || memberResults.length > 0) && (
                <div className="absolute left-0 right-0 mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-20 max-h-48 overflow-y-auto">
                  {searchingUsers ? (
                    <div className="px-3 py-2 text-xs text-slate-500">Searching users...</div>
                  ) : (
                    memberResults.map((u) => (
                      <button
                        key={u._id}
                        type="button"
                        onClick={() => handleAddMember(u)}
                        className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{u.name}</div>
                          <div className="text-xs text-slate-500 truncate">{u.email} · {u.role}</div>
                        </div>
                        <UserPlus className="w-4 h-4 text-primary-600 shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {selectedMembers.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                {selectedMembers.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{m.name}</span>
                      <span className="text-slate-500 ml-1.5 hidden sm:inline">{m.email}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={m.role}
                        onChange={(e) => setSelectedMembers(prev => prev.map(x => x.userId === m.userId ? { ...x, role: e.target.value } : x))}
                        aria-label={`Role for ${m.name}`}
                        className="h-7 px-1.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                      >
                        {Object.entries(ROLE_META).map(([id, metaRole]) => (
                          <option key={id} value={id}>{metaRole.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setSelectedMembers(prev => prev.filter(x => x.userId !== m.userId))}
                        aria-label={`Remove ${m.name}`}
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-workspace-project-form"
            disabled={submitting}
            className="px-5 py-2 rounded-lg text-sm font-semibold bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Creating...' : 'Create Project'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CreateProjectModal;
