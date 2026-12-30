import { api } from '../../../../utils/api';

/**
 * Thin wrapper around Alumnex Connect's shared Axios failover client.
 * Never creates a duplicate HTTP client or bypasses CSRF/Auth headers.
 */
export const workspaceApi = {
  getTemplates: () => api.get('/projects/workspace/templates').then(res => res.data),

  listProjects: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        query.set(key, String(val));
      }
    });
    const qs = query.toString();
    return api.get(`/projects/workspace${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  getProject: (projectIdOrKey) =>
    api.get(`/projects/workspace/${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),

  createProject: (payload) =>
    api.post('/projects/workspace', payload).then(res => res.data),

  updateProject: (projectIdOrKey, payload) =>
    api.put(`/projects/workspace/${encodeURIComponent(projectIdOrKey)}`, payload).then(res => res.data),

  deleteProject: (projectIdOrKey, hard = false) =>
    api.delete(`/projects/workspace/${encodeURIComponent(projectIdOrKey)}${hard ? '?hard=true' : ''}`).then(res => res.data),

  getOverview: (projectIdOrKey) =>
    api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/overview`).then(res => res.data),

  toggleStar: (projectIdOrKey) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/star`).then(res => res.data),

  recordView: (projectIdOrKey) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/view`).then(res => res.data),

  getMembers: (projectIdOrKey) =>
    api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/members`).then(res => res.data),

  addMember: (projectIdOrKey, payload) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/members`, payload).then(res => res.data),

  updateMemberRole: (projectIdOrKey, userId, role) =>
    api.put(`/projects/${encodeURIComponent(projectIdOrKey)}/members/${encodeURIComponent(userId)}`, { role }).then(res => res.data),

  removeMember: (projectIdOrKey, userId) =>
    api.delete(`/projects/${encodeURIComponent(projectIdOrKey)}/members/${encodeURIComponent(userId)}`).then(res => res.data),

  lookupUsers: (q = '') =>
    api.get(`/projects/workspace/users-lookup${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(res => res.data),

  getPeople: (search = '') =>
    api.get(`/projects/workspace/people${search ? `?search=${encodeURIComponent(search)}` : ''}`).then(res => res.data),

  getActivity: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') query.set(key, String(val));
    });
    const qs = query.toString();
    return api.get(`/project-activity${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  // ── Phase 2: Issue Tracking Engine ──────────────────────────────────────────
  uploadFile: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/upload', fd, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data);
  },

  listIssues: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') query.set(key, String(val));
    });
    const qs = query.toString();
    return api.get(`/issues${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  getIssue: (issueIdOrKey) =>
    api.get(`/issues/${encodeURIComponent(issueIdOrKey)}`).then(res => res.data),

  createIssue: (payload) =>
    api.post('/issues', payload).then(res => res.data),

  updateIssue: (issueIdOrKey, payload) =>
    api.put(`/issues/${encodeURIComponent(issueIdOrKey)}`, payload).then(res => res.data),

  deleteIssue: (issueIdOrKey) =>
    api.delete(`/issues/${encodeURIComponent(issueIdOrKey)}`).then(res => res.data),

  transitionIssue: (issueIdOrKey, payload) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/transitions`, payload).then(res => res.data),

  cloneIssue: (issueIdOrKey, payload = {}) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/clone`, payload).then(res => res.data),

  moveIssue: (issueIdOrKey, targetProjectId) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/move`, { targetProjectId }).then(res => res.data),

  toggleWatch: (issueIdOrKey) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/watch`).then(res => res.data),

  listComments: (issueIdOrKey) =>
    api.get(`/issues/${encodeURIComponent(issueIdOrKey)}/comments`).then(res => res.data),

  addComment: (issueIdOrKey, payload) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/comments`, payload).then(res => res.data),

  updateComment: (issueIdOrKey, commentId, body) =>
    api.put(`/issues/${encodeURIComponent(issueIdOrKey)}/comments/${encodeURIComponent(commentId)}`, { body }).then(res => res.data),

  deleteComment: (issueIdOrKey, commentId) =>
    api.delete(`/issues/${encodeURIComponent(issueIdOrKey)}/comments/${encodeURIComponent(commentId)}`).then(res => res.data),

  addAttachment: (issueIdOrKey, payload) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/attachments`, payload).then(res => res.data),

  removeAttachment: (issueIdOrKey, attachmentId) =>
    api.delete(`/issues/${encodeURIComponent(issueIdOrKey)}/attachments/${encodeURIComponent(attachmentId)}`).then(res => res.data),

  addLink: (issueIdOrKey, payload) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/links`, payload).then(res => res.data),

  removeLink: (issueIdOrKey, linkId) =>
    api.delete(`/issues/${encodeURIComponent(issueIdOrKey)}/links/${encodeURIComponent(linkId)}`).then(res => res.data),

  addWorklog: (issueIdOrKey, payload) =>
    api.post(`/issues/${encodeURIComponent(issueIdOrKey)}/worklogs`, payload).then(res => res.data),

  deleteWorklog: (issueIdOrKey, worklogId) =>
    api.delete(`/issues/${encodeURIComponent(issueIdOrKey)}/worklogs/${encodeURIComponent(worklogId)}`).then(res => res.data),

  // ── Phase 3: Boards & Backlog ───────────────────────────────────────────────
  getBoard: (projectIdOrKey, params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
    });
    const qs = query.toString();
    return api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/boards${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  updateBoardConfig: (projectIdOrKey, columns) =>
    api.put(`/projects/${encodeURIComponent(projectIdOrKey)}/boards/config`, { columns }).then(res => res.data),

  moveBoardIssue: (projectIdOrKey, payload) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/boards/move`, payload).then(res => res.data),

  getBacklog: (projectIdOrKey, params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
    });
    const qs = query.toString();
    return api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/backlog${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  reorderBacklog: (projectIdOrKey, payload) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/backlog/reorder`, payload).then(res => res.data),

  bulkUpdateBacklog: (projectIdOrKey, issueIds, updates) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/backlog/bulk`, { issueIds, updates }).then(res => res.data),

  // ── Phase 4: Sprints & Epics ────────────────────────────────────────────────
  listSprints: (projectIdOrKey, status = '') =>
    api.get(`/sprints?projectId=${encodeURIComponent(projectIdOrKey)}${status ? `&status=${encodeURIComponent(status)}` : ''}`).then(res => res.data),

  createSprint: (payload) =>
    api.post('/sprints', payload).then(res => res.data),

  updateSprint: (sprintId, payload) =>
    api.put(`/sprints/${encodeURIComponent(sprintId)}`, payload).then(res => res.data),

  startSprint: (sprintId, payload) =>
    api.post(`/sprints/${encodeURIComponent(sprintId)}/start`, payload).then(res => res.data),

  completeSprint: (sprintId, moveUnfinishedTo) =>
    api.post(`/sprints/${encodeURIComponent(sprintId)}/complete`, { moveUnfinishedTo }).then(res => res.data),

  reopenSprint: (sprintId, payload = { targetStatus: 'planned', restoreIssues: true }) =>
    api.post(`/sprints/${encodeURIComponent(sprintId)}/reopen`, payload).then(res => res.data),

  deleteSprint: (sprintId) =>
    api.delete(`/sprints/${encodeURIComponent(sprintId)}`).then(res => res.data),

  listEpics: (projectIdOrKey) =>
    api.get(`/epics?projectId=${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),

  createEpic: (payload) =>
    api.post('/epics', payload).then(res => res.data),

  linkIssuesToEpic: (epicId, issueIds) =>
    api.post(`/epics/${encodeURIComponent(epicId)}/issues`, { issueIds }).then(res => res.data),

  unlinkIssueFromEpic: (epicId, issueId) =>
    api.delete(`/epics/${encodeURIComponent(epicId)}/issues/${encodeURIComponent(issueId)}`).then(res => res.data),

  // ── Phase 5: Timeline, Releases, Components & Project Pages ────────────────
  // ── GitHub Integration ──────────────────────────────────────────────────────
  getGitHubStatus: () =>
    api.get('/github/status').then(res => res.data),
  startGitHubOAuth: (projectKey = '') =>
    api.get(`/github/oauth/start${projectKey ? `?projectKey=${encodeURIComponent(projectKey)}` : ''}`).then(res => res.data),
  disconnectGitHub: () =>
    api.post('/github/disconnect').then(res => res.data),
  listGitHubRepos: ({ search = '', owner = '', visibility = 'all', page = 1, perPage = 100 } = {}) => {
    const q = new URLSearchParams({ visibility, page: String(page), perPage: String(perPage) });
    if (search) q.set('search', search);
    if (owner) q.set('owner', owner);
    return api.get(`/github/repos?${q.toString()}`).then(res => res.data);
  },
  listProjectGitHubRepos: (projectIdOrKey) =>
    api.get(`/github/projects/${encodeURIComponent(projectIdOrKey)}/repos`).then(res => res.data),
  connectProjectGitHubRepo: (projectIdOrKey, repo) =>
    api.post(`/github/projects/${encodeURIComponent(projectIdOrKey)}/repos`, repo).then(res => res.data),
  disconnectProjectGitHubRepo: (projectIdOrKey, repoId) =>
    api.delete(`/github/projects/${encodeURIComponent(projectIdOrKey)}/repos/${encodeURIComponent(repoId)}`).then(res => res.data),
  syncProjectGitHubRepo: (projectIdOrKey, repoId) =>
    api.post(`/github/projects/${encodeURIComponent(projectIdOrKey)}/repos/${encodeURIComponent(repoId)}/sync`).then(res => res.data),
  getProjectGitHubActivity: (projectIdOrKey, { objectType = '', repoId = '', search = '', limit = 50 } = {}) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (objectType) q.set('objectType', objectType);
    if (repoId) q.set('repoId', repoId);
    if (search) q.set('search', search);
    return api.get(`/github/projects/${encodeURIComponent(projectIdOrKey)}/activity?${q.toString()}`).then(res => res.data);
  },
  linkIssueToGitHub: (projectIdOrKey, issueId, repoId) =>
    api.post(`/github/projects/${encodeURIComponent(projectIdOrKey)}/issues/${encodeURIComponent(issueId)}/link`, { repoId }).then(res => res.data),

  getTimeline: (projectIdOrKey) =>
    api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/timeline`).then(res => res.data),

  listReleases: (projectIdOrKey) =>
    api.get(`/releases?projectId=${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),
  createRelease: (payload) => api.post('/releases', payload).then(res => res.data),
  updateRelease: (id, payload) => api.put(`/releases/${encodeURIComponent(id)}`, payload).then(res => res.data),
  deleteRelease: (id, force = false) =>
    api.delete(`/releases/${encodeURIComponent(id)}${force ? '?force=true' : ''}`).then(res => res.data),

  listComponents: (projectIdOrKey) =>
    api.get(`/components?projectId=${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),
  createComponent: (payload) => api.post('/components', payload).then(res => res.data),
  updateComponent: (id, payload) => api.put(`/components/${encodeURIComponent(id)}`, payload).then(res => res.data),
  deleteComponent: (id, force = false) =>
    api.delete(`/components/${encodeURIComponent(id)}${force ? '?force=true' : ''}`).then(res => res.data),

  listPages: (projectIdOrKey) =>
    api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/pages`).then(res => res.data),
  createPage: (projectIdOrKey, payload) =>
    api.post(`/projects/${encodeURIComponent(projectIdOrKey)}/pages`, payload).then(res => res.data),
  updatePage: (projectIdOrKey, pageId, payload) =>
    api.put(`/projects/${encodeURIComponent(projectIdOrKey)}/pages/${encodeURIComponent(pageId)}`, payload).then(res => res.data),
  deletePage: (projectIdOrKey, pageId) =>
    api.delete(`/projects/${encodeURIComponent(projectIdOrKey)}/pages/${encodeURIComponent(pageId)}`).then(res => res.data),

  // ── Phase 6: Advanced Search, Saved Filters & Workflow Engine ───────────────
  parseFilterQuery: (jql) =>
    api.post('/filters/parse', { jql }).then(res => res.data),
  searchIssuesAdvanced: (payload) =>
    api.post('/filters/search', payload).then(res => res.data),
  listFilters: (scope = 'all', projectId = '') =>
    api.get(`/filters?scope=${encodeURIComponent(scope)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`).then(res => res.data),
  getFilter: (filterId) =>
    api.get(`/filters/${encodeURIComponent(filterId)}`).then(res => res.data),
  createFilter: (payload) =>
    api.post('/filters', payload).then(res => res.data),
  updateFilter: (filterId, payload) =>
    api.put(`/filters/${encodeURIComponent(filterId)}`, payload).then(res => res.data),
  deleteFilter: (filterId) =>
    api.delete(`/filters/${encodeURIComponent(filterId)}`).then(res => res.data),
  toggleStarFilter: (filterId) =>
    api.post(`/filters/${encodeURIComponent(filterId)}/star`).then(res => res.data),

  getWorkflow: (projectIdOrKey) =>
    api.get(`/workflows/${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),
  updateWorkflow: (projectIdOrKey, payload) =>
    api.put(`/workflows/${encodeURIComponent(projectIdOrKey)}`, payload).then(res => res.data),

  // ── Phase 7: Dashboards, Reports & Derived Calendar ─────────────────────────
  getReportSprints: (projectIdOrKey) =>
    api.get(`/reports/${encodeURIComponent(projectIdOrKey)}/sprints`).then(res => res.data),
  getReport: (projectIdOrKey, reportType, params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
    });
    const qs = query.toString();
    return api.get(`/reports/${encodeURIComponent(projectIdOrKey)}/${encodeURIComponent(reportType)}${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  listDashboards: () => api.get('/dashboards').then(res => res.data),
  getDashboard: (id) => api.get(`/dashboards/${encodeURIComponent(id)}`).then(res => res.data),
  createDashboard: (payload) => api.post('/dashboards', payload).then(res => res.data),
  updateDashboard: (id, payload) => api.put(`/dashboards/${encodeURIComponent(id)}`, payload).then(res => res.data),
  deleteDashboard: (id) => api.delete(`/dashboards/${encodeURIComponent(id)}`).then(res => res.data),

  getCalendar: (projectIdOrKey, params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
    });
    const qs = query.toString();
    return api.get(`/projects/${encodeURIComponent(projectIdOrKey)}/calendar${qs ? `?${qs}` : ''}`).then(res => res.data);
  },

  // ── Phase 9: Automation Engine & Logs ───────────────────────────────────────
  getAutomation: (projectIdOrKey) =>
    api.get(`/automation?projectId=${encodeURIComponent(projectIdOrKey)}`).then(res => res.data),
  createAutomationRule: (payload) =>
    api.post('/automation', payload).then(res => res.data),
  updateAutomationRule: (ruleId, payload) =>
    api.put(`/automation/${encodeURIComponent(ruleId)}`, payload).then(res => res.data),
  deleteAutomationRule: (ruleId) =>
    api.delete(`/automation/${encodeURIComponent(ruleId)}`).then(res => res.data),
  seedStarterAutomations: (projectIdOrKey) =>
    api.post('/automation/seed-defaults', { projectId: projectIdOrKey }).then(res => res.data),
  runOverdueAutomations: (projectIdOrKey) =>
    api.post('/automation/run-overdue', { projectId: projectIdOrKey }).then(res => res.data)
};
