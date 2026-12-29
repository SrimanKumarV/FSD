import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import {
  Settings,
  Users,
  GitBranch,
  AlertTriangle,
  Search,
  UserPlus,
  Trash2,
  Archive,
  Save,
  Bot,
  History
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../../contexts/ConfirmContext';
import { workspaceApi } from '../services/workspaceApi';
import WorkflowBuilder from './WorkflowBuilder';
import { AutomationPanel, AuditLogPanel } from './AutomationAndAuditView';
import {
  CATEGORY_OPTIONS,
  VISIBILITY_OPTIONS,
  ROLE_META,
  getProjectIcon
} from '../constants/workspaceConstants';

const ProjectSettings = ({ projectKey, meta = null, currentUser = null, onProjectUpdated }) => {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('general');

  const projectQuery = useQuery(
    ['workspace-project', projectKey],
    () => workspaceApi.getProject(projectKey),
    { staleTime: 10000 }
  );

  const membersQuery = useQuery(
    ['workspace-members', projectKey],
    () => workspaceApi.getMembers(projectKey),
    { staleTime: 10000 }
  );

  const project = projectQuery.data?.project;
  const permissions = project?.permissions || [];
  const canManageSettings = permissions.includes('manage_settings');
  const canManageMembers = permissions.includes('manage_members');
  const canDeleteProject = permissions.includes('delete_project');

  const [form, setForm] = useState({
    name: '',
    description: '',
    category: 'software',
    visibility: 'team',
    icon: 'rocket',
    color: '#2563eb',
    startDate: '',
    targetDate: '',
    defaultView: 'overview',
    defaultIssueType: 'task'
  });
  const [saving, setSaving] = useState(false);

  const [memberSearch, setMemberSearch] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [inviteRole, setInviteRole] = useState('developer');
  const [searchingUsers, setSearchingUsers] = useState(false);

  useEffect(() => {
    if (!project) return;
    setForm({
      name: project.name || '',
      description: project.description || '',
      category: project.category || 'software',
      visibility: project.visibility || 'team',
      icon: project.icon || 'rocket',
      color: project.color || '#2563eb',
      startDate: project.startDate ? new Date(project.startDate).toISOString().slice(0, 10) : '',
      targetDate: project.targetDate ? new Date(project.targetDate).toISOString().slice(0, 10) : '',
      defaultView: project.defaultView || 'overview',
      defaultIssueType: project.defaultIssueType || 'task'
    });
  }, [project]);

  useEffect(() => {
    const trimmed = memberSearch.trim();
    if (trimmed.length < 2) {
      setMemberResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await workspaceApi.lookupUsers(trimmed);
        const existingIds = new Set((membersQuery.data?.members || []).map(m => String(m.user?._id || m.user)));
        setMemberResults((res.users || []).filter(u => !existingIds.has(String(u._id))));
      } catch {
        setMemberResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [memberSearch, membersQuery.data]);

  if (projectQuery.isLoading) {
    return <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  if (projectQuery.isError || !project) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
        {projectQuery.error?.response?.data?.message || 'Unable to load project settings.'}
      </div>
    );
  }

  const refreshAll = () => {
    queryClient.invalidateQueries(['workspace-project', projectKey]);
    queryClient.invalidateQueries(['workspace-overview', projectKey]);
    queryClient.invalidateQueries(['workspace-members', projectKey]);
    queryClient.invalidateQueries(['workspace-projects']);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!canManageSettings) return;
    setSaving(true);
    try {
      const res = await workspaceApi.updateProject(project.key, {
        ...form,
        startDate: form.startDate || null,
        targetDate: form.targetDate || null
      });
      toast.success('Project settings saved.');
      if (onProjectUpdated && res.project) onProjectUpdated(res.project);
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMember = async (userId) => {
    try {
      await workspaceApi.addMember(project.key, { userId, role: inviteRole });
      toast.success('Member added to project.');
      setMemberSearch('');
      setMemberResults([]);
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add member.');
    }
  };

  const handleRoleChange = async (memberUserId, newRole) => {
    try {
      await workspaceApi.updateMemberRole(project.key, memberUserId, newRole);
      toast.success('Role updated.');
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update role.');
    }
  };

  const handleRemoveMember = async (memberUserId, name) => {
    const ok = await confirm({
      title: 'Remove Member',
      description: `Remove ${name} from ${project.name}?`,
      confirmLabel: 'Remove',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.removeMember(project.key, memberUserId);
      toast.success(`${name} removed from project.`);
      refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove member.');
    }
  };

  const handleArchive = async () => {
    const ok = await confirm({
      title: 'Archive Project',
      description: `Archive "${project.name}" (${project.key})? You can restore it later from settings.`,
      confirmLabel: 'Archive Project',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteProject(project.key, false);
      toast.success('Project archived.');
      refreshAll();
      navigate('/project-collaboration');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to archive project.');
    }
  };

  const handleHardDelete = async () => {
    const ok = await confirm({
      title: 'Permanently Delete Project',
      description: `This permanently deletes "${project.name}" (${project.key}), its memberships, workflow, issues, sprints, and activity log. This cannot be undone.`,
      confirmLabel: 'Delete Permanently',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await workspaceApi.deleteProject(project.key, true);
      toast.success('Project permanently deleted.');
      queryClient.invalidateQueries(['workspace-projects']);
      navigate('/project-collaboration');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete project.');
    }
  };

  const icons = meta?.icons || ['rocket', 'kanban', 'code', 'bug', 'layers', 'compass'];
  const colors = meta?.colors || ['#2563eb', '#4f46e5', '#7c3aed', '#0ea5e9', '#0891b2', '#059669', '#d97706', '#dc2626'];
  const members = membersQuery.data?.members || [];
  const myUserId = String(currentUser?._id || currentUser?.id || '');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Project Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {project.name} (<span className="font-mono">{project.key}</span>)
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'general', label: 'General', icon: Settings },
          { id: 'members', label: `Members & Access (${members.length})`, icon: Users },
          { id: 'workflow', label: 'Workflow & Types', icon: GitBranch },
          { id: 'automation', label: 'Automation', icon: Bot },
          { id: 'audit', label: 'Audit Log', icon: History },
          ...(canDeleteProject ? [{ id: 'danger', label: 'Danger Zone', icon: AlertTriangle }] : [])
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                active
                  ? 'border-primary-600 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* General Tab */}
      {activeTab === 'general' && (
        <form onSubmit={handleSaveSettings} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-3xl">
          {!canManageSettings && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
              You have read-only access to project settings. Only Project Administrators and Managers can save changes.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="ps-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Project Name</label>
              <input
                id="ps-name"
                type="text"
                disabled={!canManageSettings}
                value={form.name}
                onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="ps-key" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Project Key</label>
              <input
                id="ps-key"
                type="text"
                disabled
                value={project.key}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50 text-sm font-mono text-slate-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ps-desc" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Description</label>
            <textarea
              id="ps-desc"
              rows={3}
              disabled={!canManageSettings}
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ps-cat" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Category</label>
              <select
                id="ps-cat"
                disabled={!canManageSettings}
                value={form.category}
                onChange={(e) => setForm(f => ({ ...f, category: e.target.value }))}
                className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
              >
                {CATEGORY_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ps-vis" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Visibility</label>
              <select
                id="ps-vis"
                disabled={!canManageSettings}
                value={form.visibility}
                onChange={(e) => setForm(f => ({ ...f, visibility: e.target.value }))}
                className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
              >
                {VISIBILITY_OPTIONS.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ps-start" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Start Date</label>
              <input
                id="ps-start"
                type="date"
                disabled={!canManageSettings}
                value={form.startDate}
                onChange={(e) => setForm(f => ({ ...f, startDate: e.target.value }))}
                className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="ps-target" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Target Date</label>
              <input
                id="ps-target"
                type="date"
                disabled={!canManageSettings}
                value={form.targetDate}
                onChange={(e) => setForm(f => ({ ...f, targetDate: e.target.value }))}
                className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Icon</span>
              <div className="flex flex-wrap gap-1.5">
                {icons.map((id) => {
                  const Ic = getProjectIcon(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!canManageSettings}
                      onClick={() => setForm(f => ({ ...f, icon: id }))}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                        form.icon === id ? 'text-white border-primary-500' : 'text-slate-500 border-slate-200 dark:border-slate-700'
                      }`}
                      style={form.icon === id ? { backgroundColor: form.color } : undefined}
                    >
                      <Ic className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Accent Color</span>
              <div className="flex flex-wrap gap-2">
                {colors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    disabled={!canManageSettings}
                    onClick={() => setForm(f => ({ ...f, color: hex }))}
                    className={`w-7 h-7 rounded-full ${form.color === hex ? 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900' : ''}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {canManageSettings && (
            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Members Tab */}
      {activeTab === 'members' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          {canManageMembers && (
            <div className="flex flex-col sm:flex-row gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search Alumnex users by name or email to invite..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
                {(searchingUsers || memberResults.length > 0) && (
                  <div className="absolute left-0 right-0 mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-20 max-h-56 overflow-y-auto">
                    {searchingUsers ? (
                      <div className="p-3 text-xs text-slate-500">Searching...</div>
                    ) : (
                      memberResults.map((u) => (
                        <button
                          key={u._id}
                          type="button"
                          onClick={() => handleAddMember(u._id)}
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
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                aria-label="Default role for invited member"
                className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {Object.entries(ROLE_META)
                  .filter(([id]) => id !== 'admin' || canDeleteProject)
                  .map(([id, ri]) => <option key={id} value={id}>{ri.label}</option>)}
              </select>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-4">Member</th>
                  <th className="py-2.5 pr-4">Platform Role</th>
                  <th className="py-2.5 pr-4">Project Role</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {members.map((m) => {
                  const mUserId = String(m.user?._id || '');
                  const canEditThisMember = canManageMembers && (m.role !== 'admin' || canDeleteProject);
                  const canRemoveThis = (canManageMembers && (m.role !== 'admin' || canDeleteProject)) || mUserId === myUserId;
                  return (
                    <tr key={m._id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2.5">
                          {m.user?.photo ? (
                            <img src={m.user.photo} alt={m.user.name} className="w-8 h-8 rounded-full object-cover" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-semibold flex items-center justify-center text-xs">
                              {m.user?.name?.charAt(0) || 'U'}
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">{m.user?.name}</div>
                            <div className="text-xs text-slate-500">{m.user?.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs capitalize text-slate-500">{m.user?.role}</td>
                      <td className="py-3 pr-4">
                        {canEditThisMember ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(mUserId, e.target.value)}
                            aria-label={`Project role for ${m.user?.name}`}
                            className="h-8 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                          >
                            {Object.entries(ROLE_META)
                              .filter(([id]) => id !== 'admin' || canDeleteProject)
                              .map(([id, ri]) => <option key={id} value={id}>{ri.label}</option>)}
                          </select>
                        ) : (
                          <span className={`text-xs font-medium px-2 py-0.5 rounded ${ROLE_META[m.role]?.badge || ''}`}>
                            {ROLE_META[m.role]?.label || m.role}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {canRemoveThis && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(mUserId, m.user?.name || 'member')}
                            aria-label={`Remove ${m.user?.name}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Workflow Tab */}
      {activeTab === 'workflow' && (
        <WorkflowBuilder projectKey={project.key} issueTypes={project.issueTypes || []} />
      )}

      {/* Automation Tab */}
      {activeTab === 'automation' && (
        <AutomationPanel projectKey={project.key} />
      )}

      {/* Audit Log Tab */}
      {activeTab === 'audit' && (
        <AuditLogPanel projectKey={project.key} />
      )}

      {/* Danger Zone */}
      {activeTab === 'danger' && canDeleteProject && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 space-y-4 max-w-3xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Archive Project</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Hides the project from active lists while keeping all history intact.</p>
            </div>
            <button
              type="button"
              onClick={handleArchive}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 text-xs font-semibold shrink-0"
            >
              <Archive className="w-4 h-4" />
              Archive
            </button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-red-600 dark:text-red-400">Permanently Delete Project</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Deletes the project and every associated issue, sprint, membership, workflow, and activity record.</p>
            </div>
            <button
              type="button"
              onClick={handleHardDelete}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              Delete Forever
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectSettings;
