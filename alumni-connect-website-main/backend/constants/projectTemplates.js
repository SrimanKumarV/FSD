/**
 * Server-authoritative project templates, workflow defaults, and RBAC permission matrix
 * for Alumnex Connect's Jira-inspired Project Collaboration workspace.
 */

const WORKSPACE_ROLES = ['admin', 'manager', 'developer', 'contributor', 'viewer'];

const ROLE_LABELS = {
  admin: 'Project Administrator',
  manager: 'Project Manager',
  developer: 'Developer',
  contributor: 'Contributor',
  viewer: 'Viewer'
};

const ROLE_PERMISSIONS = {
  admin: [
    'view_project',
    'create_issue',
    'edit_issue',
    'delete_issue',
    'assign_issue',
    'manage_sprint',
    'manage_epic',
    'manage_workflow',
    'manage_members',
    'manage_releases',
    'manage_automation',
    'view_reports',
    'manage_settings',
    'delete_project'
  ],
  manager: [
    'view_project',
    'create_issue',
    'edit_issue',
    'delete_issue',
    'assign_issue',
    'manage_sprint',
    'manage_epic',
    'manage_members',
    'manage_releases',
    'view_reports',
    'manage_settings'
  ],
  developer: [
    'view_project',
    'create_issue',
    'edit_issue',
    'assign_issue',
    'view_reports'
  ],
  contributor: [
    'view_project',
    'create_issue',
    'edit_own_issue',
    'view_reports'
  ],
  viewer: [
    'view_project',
    'view_reports'
  ]
};

const PROJECT_CATEGORIES = [
  'software',
  'product',
  'research',
  'campus',
  'hackathon',
  'operations',
  'other'
];

const PROJECT_VISIBILITIES = ['private', 'team', 'public'];

const PROJECT_ICON_OPTIONS = [
  'layers',
  'rocket',
  'code',
  'bug',
  'compass',
  'cpu',
  'database',
  'globe',
  'sparkles',
  'shield',
  'terminal',
  'kanban'
];

const PROJECT_COLOR_OPTIONS = [
  '#2563eb',
  '#4f46e5',
  '#7c3aed',
  '#0ea5e9',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#db2777',
  '#475569'
];

const DEFAULT_STATUSES = [
  { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b', order: 0 },
  { id: 'in_progress', name: 'IN PROGRESS', category: 'in_progress', color: '#2563eb', order: 1 },
  { id: 'in_review', name: 'IN REVIEW', category: 'in_progress', color: '#7c3aed', order: 2 },
  { id: 'done', name: 'DONE', category: 'done', color: '#16a34a', order: 3 }
];

const DEFAULT_COLUMNS = [
  { id: 'col_todo', name: 'TO DO', statusIds: ['todo'], statusCategory: 'todo', wipLimit: null, order: 0 },
  { id: 'col_in_progress', name: 'IN PROGRESS', statusIds: ['in_progress'], statusCategory: 'in_progress', wipLimit: null, order: 1 },
  { id: 'col_in_review', name: 'IN REVIEW', statusIds: ['in_review'], statusCategory: 'in_progress', wipLimit: null, order: 2 },
  { id: 'col_done', name: 'DONE', statusIds: ['done'], statusCategory: 'done', wipLimit: null, order: 3 }
];

const DEFAULT_TRANSITIONS = [
  { from: 'todo', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
  { from: 'todo', to: 'in_review', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
  { from: 'todo', to: 'done', allowedRoles: ['admin', 'manager'], requireComment: false },
  { from: 'in_progress', to: 'todo', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
  { from: 'in_progress', to: 'in_review', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
  { from: 'in_progress', to: 'done', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
  { from: 'in_review', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
  { from: 'in_review', to: 'done', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
  { from: 'done', to: 'in_progress', allowedRoles: ['admin', 'manager'], requireComment: false },
  { from: 'done', to: 'todo', allowedRoles: ['admin', 'manager'], requireComment: false }
];

const BASE_ISSUE_TYPES = [
  { id: 'epic', name: 'Epic', color: '#7c3aed', icon: 'zap', isSubtask: false },
  { id: 'story', name: 'Story', color: '#16a34a', icon: 'bookmark', isSubtask: false },
  { id: 'task', name: 'Task', color: '#2563eb', icon: 'check-square', isSubtask: false },
  { id: 'bug', name: 'Bug', color: '#dc2626', icon: 'bug', isSubtask: false },
  { id: 'subtask', name: 'Sub-task', color: '#0ea5e9', icon: 'git-branch', isSubtask: true },
  { id: 'improvement', name: 'Improvement', color: '#d97706', icon: 'trending-up', isSubtask: false },
  { id: 'technical_task', name: 'Technical Task', color: '#475569', icon: 'wrench', isSubtask: false }
];

const PROJECT_TEMPLATES = {
  scrum: {
    id: 'scrum',
    name: 'Scrum',
    tagline: 'Sprint-driven delivery with backlog, epics, velocity, and burndown.',
    defaultView: 'backlog',
    defaultIssueType: 'story',
    icon: 'rocket',
    color: '#2563eb',
    features: ['Backlog', 'Sprints', 'Epics', 'Burndown & Velocity', 'Story Points'],
    statuses: DEFAULT_STATUSES,
    boardColumns: DEFAULT_COLUMNS,
    transitions: DEFAULT_TRANSITIONS,
    issueTypes: BASE_ISSUE_TYPES
  },
  kanban: {
    id: 'kanban',
    name: 'Kanban',
    tagline: 'Continuous flow board with WIP limits, cumulative flow, and cycle time.',
    defaultView: 'board',
    defaultIssueType: 'task',
    icon: 'kanban',
    color: '#0891b2',
    features: ['Continuous Board', 'WIP Limits', 'Swimlanes', 'Cumulative Flow'],
    statuses: DEFAULT_STATUSES,
    boardColumns: [
      { id: 'col_todo', name: 'TO DO', statusIds: ['todo'], statusCategory: 'todo', wipLimit: null, order: 0 },
      { id: 'col_in_progress', name: 'IN PROGRESS', statusIds: ['in_progress'], statusCategory: 'in_progress', wipLimit: 5, order: 1 },
      { id: 'col_in_review', name: 'IN REVIEW', statusIds: ['in_review'], statusCategory: 'in_progress', wipLimit: 3, order: 2 },
      { id: 'col_done', name: 'DONE', statusIds: ['done'], statusCategory: 'done', wipLimit: null, order: 3 }
    ],
    transitions: DEFAULT_TRANSITIONS,
    issueTypes: BASE_ISSUE_TYPES
  },
  bug_tracking: {
    id: 'bug_tracking',
    name: 'Bug Tracking',
    tagline: 'Triage, reproduce, prioritize, and resolve defects cleanly.',
    defaultView: 'issues',
    defaultIssueType: 'bug',
    icon: 'bug',
    color: '#dc2626',
    features: ['Defect Triage', 'Severity & Priority', 'Affected Versions', 'Resolution Log'],
    statuses: [
      { id: 'reported', name: 'REPORTED', category: 'todo', color: '#64748b', order: 0 },
      { id: 'triaged', name: 'TRIAGED', category: 'todo', color: '#d97706', order: 1 },
      { id: 'in_progress', name: 'IN PROGRESS', category: 'in_progress', color: '#2563eb', order: 2 },
      { id: 'in_review', name: 'VERIFICATION', category: 'in_progress', color: '#7c3aed', order: 3 },
      { id: 'done', name: 'RESOLVED', category: 'done', color: '#16a34a', order: 4 }
    ],
    boardColumns: [
      { id: 'col_reported', name: 'REPORTED', statusIds: ['reported', 'triaged'], statusCategory: 'todo', wipLimit: null, order: 0 },
      { id: 'col_in_progress', name: 'IN PROGRESS', statusIds: ['in_progress'], statusCategory: 'in_progress', wipLimit: null, order: 1 },
      { id: 'col_verification', name: 'VERIFICATION', statusIds: ['in_review'], statusCategory: 'in_progress', wipLimit: null, order: 2 },
      { id: 'col_resolved', name: 'RESOLVED', statusIds: ['done'], statusCategory: 'done', wipLimit: null, order: 3 }
    ],
    transitions: [
      { from: 'reported', to: 'triaged', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'reported', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'triaged', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'in_progress', to: 'in_review', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'in_review', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'in_review', to: 'done', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
      { from: 'done', to: 'in_progress', allowedRoles: ['admin', 'manager'], requireComment: false }
    ],
    issueTypes: BASE_ISSUE_TYPES
  },
  software_dev: {
    id: 'software_dev',
    name: 'Software Development',
    tagline: 'Full engineering lifecycle combining sprints, releases, components, and reviews.',
    defaultView: 'board',
    defaultIssueType: 'task',
    icon: 'code',
    color: '#4f46e5',
    features: ['Sprints & Board', 'Releases', 'Components', 'Technical Tasks', 'Roadmap'],
    statuses: DEFAULT_STATUSES,
    boardColumns: DEFAULT_COLUMNS,
    transitions: DEFAULT_TRANSITIONS,
    issueTypes: BASE_ISSUE_TYPES
  },
  general: {
    id: 'general',
    name: 'General Project Management',
    tagline: 'Flexible task tracking, milestones, calendar, and team coordination.',
    defaultView: 'overview',
    defaultIssueType: 'task',
    icon: 'layers',
    color: '#059669',
    features: ['Overview', 'Tasks', 'Timeline', 'Calendar', 'Team Activity'],
    statuses: [
      { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b', order: 0 },
      { id: 'in_progress', name: 'IN PROGRESS', category: 'in_progress', color: '#2563eb', order: 1 },
      { id: 'done', name: 'DONE', category: 'done', color: '#16a34a', order: 2 }
    ],
    boardColumns: [
      { id: 'col_todo', name: 'TO DO', statusIds: ['todo'], statusCategory: 'todo', wipLimit: null, order: 0 },
      { id: 'col_in_progress', name: 'IN PROGRESS', statusIds: ['in_progress'], statusCategory: 'in_progress', wipLimit: null, order: 1 },
      { id: 'col_done', name: 'DONE', statusIds: ['done'], statusCategory: 'done', wipLimit: null, order: 2 }
    ],
    transitions: [
      { from: 'todo', to: 'in_progress', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
      { from: 'in_progress', to: 'todo', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
      { from: 'in_progress', to: 'done', allowedRoles: ['admin', 'manager', 'developer', 'contributor'], requireComment: false },
      { from: 'done', to: 'in_progress', allowedRoles: ['admin', 'manager'], requireComment: false }
    ],
    issueTypes: BASE_ISSUE_TYPES.filter(t => ['epic', 'task', 'subtask', 'improvement'].includes(t.id))
  }
};

const TEMPLATE_IDS = Object.keys(PROJECT_TEMPLATES);

function getTemplateConfig(templateId) {
  return PROJECT_TEMPLATES[templateId] || PROJECT_TEMPLATES.scrum;
}

function listTemplates() {
  return TEMPLATE_IDS.map((id) => {
    const t = PROJECT_TEMPLATES[id];
    return {
      id: t.id,
      name: t.name,
      tagline: t.tagline,
      defaultView: t.defaultView,
      defaultIssueType: t.defaultIssueType,
      icon: t.icon,
      color: t.color,
      features: t.features,
      statuses: t.statuses,
      boardColumns: t.boardColumns,
      issueTypes: t.issueTypes
    };
  });
}

module.exports = {
  WORKSPACE_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  PROJECT_CATEGORIES,
  PROJECT_VISIBILITIES,
  PROJECT_ICON_OPTIONS,
  PROJECT_COLOR_OPTIONS,
  PROJECT_TEMPLATES,
  TEMPLATE_IDS,
  getTemplateConfig,
  listTemplates
};
