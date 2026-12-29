import {
  Layers,
  Rocket,
  Code2,
  Bug,
  Compass,
  Cpu,
  Database,
  Globe,
  Sparkles,
  Shield,
  Terminal,
  Kanban,
  LayoutDashboard,
  ListTodo,
  CalendarRange,
  CheckSquare,
  Zap,
  Tag,
  BarChart3,
  Calendar,
  Boxes,
  FileText,
  Settings,
  Briefcase,
  Clock,
  Star,
  FolderKanban,
  PieChart,
  Filter,
  Users,
  GitBranch
} from 'lucide-react';

export const PROJECT_ICON_MAP = {
  layers: Layers,
  rocket: Rocket,
  code: Code2,
  bug: Bug,
  compass: Compass,
  cpu: Cpu,
  database: Database,
  globe: Globe,
  sparkles: Sparkles,
  shield: Shield,
  terminal: Terminal,
  kanban: Kanban
};

export const getProjectIcon = (iconName) => PROJECT_ICON_MAP[iconName] || Rocket;

export const ROLE_META = {
  admin: { label: 'Administrator', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300' },
  manager: { label: 'Manager', badge: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' },
  developer: { label: 'Developer', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' },
  contributor: { label: 'Contributor', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  viewer: { label: 'Viewer', badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' }
};

export const CATEGORY_OPTIONS = [
  { value: 'software', label: 'Software Engineering' },
  { value: 'product', label: 'Product & Design' },
  { value: 'research', label: 'Research & AI' },
  { value: 'campus', label: 'Campus & Clubs' },
  { value: 'hackathon', label: 'Hackathon / Capstone' },
  { value: 'operations', label: 'Operations' },
  { value: 'other', label: 'Other' }
];

export const VISIBILITY_OPTIONS = [
  { value: 'private', label: 'Private', description: 'Only invited project members can view or edit.' },
  { value: 'team', label: 'Team', description: 'Managed membership workspace for your project squad.' },
  { value: 'public', label: 'Public', description: 'Any signed-in Alumnex user can view as a Viewer.' }
];

export const WORKSPACE_NAV_ITEMS = [
  { id: 'your-work', label: 'Your Work', path: '/project-collaboration/your-work', icon: Briefcase },
  { id: 'recent', label: 'Recent Projects', path: '/project-collaboration/recent', icon: Clock },
  { id: 'starred', label: 'Starred Projects', path: '/project-collaboration/starred', icon: Star },
  { id: 'all', label: 'All Projects', path: '/project-collaboration', icon: FolderKanban },
  { id: 'dashboards', label: 'Dashboards', path: '/project-collaboration/dashboards', icon: PieChart },
  { id: 'filters', label: 'Filters', path: '/project-collaboration/filters', icon: Filter },
  { id: 'people', label: 'People', path: '/project-collaboration/people', icon: Users }
];

export const PROJECT_NAV_ITEMS = [
  { id: 'overview', label: 'Overview', segment: 'overview', icon: LayoutDashboard },
  { id: 'board', label: 'Board', segment: 'board', icon: Kanban },
  { id: 'backlog', label: 'Backlog', segment: 'backlog', icon: ListTodo },
  { id: 'timeline', label: 'Timeline', segment: 'timeline', icon: CalendarRange },
  { id: 'issues', label: 'Issues', segment: 'issues', icon: CheckSquare },
  { id: 'sprints', label: 'Active Sprints', segment: 'sprints', icon: Zap },
  { id: 'releases', label: 'Releases', segment: 'releases', icon: Tag },
  { id: 'reports', label: 'Reports', segment: 'reports', icon: BarChart3 },
  { id: 'calendar', label: 'Calendar', segment: 'calendar', icon: Calendar },
  { id: 'components', label: 'Components', segment: 'components', icon: Boxes },
  { id: 'pages', label: 'Project Pages', segment: 'pages', icon: FileText },
  { id: 'github', label: 'GitHub', segment: 'github', icon: GitBranch },
  { id: 'settings', label: 'Project Settings', segment: 'settings', icon: Settings }
];

export const PHASE_METADATA = {
  board: {
    title: 'Interactive Board',
    phase: 'Phase 3',
    summary: 'Kanban and Scrum boards with drag-and-drop transitions, WIP limits, swimlanes, quick issue create, and optimistic rollback.'
  },
  backlog: {
    title: 'Scrum Backlog & Planning',
    phase: 'Phase 3',
    summary: 'Organized backlog, epics panel, drag-to-sprint scheduling, bulk editing, story point estimation, and sprint planning.'
  },
  issues: {
    title: 'Issue Tracking Engine',
    phase: 'Phase 2',
    summary: 'Full issue CRUD for Epics, Stories, Tasks, Sub-tasks, Bugs, Improvements, rich details, comments, attachments, links, and work logs.'
  },
  sprints: {
    title: 'Active Sprints',
    phase: 'Phase 4',
    summary: 'Sprint execution tracking with committed vs. completed points, scope changes, sprint start/complete controls, and epic rollups.'
  },
  timeline: {
    title: 'Timeline & Roadmap',
    phase: 'Phase 5',
    summary: 'Gantt-style roadmap for epics, milestones, start/due dates, dependencies, zoom levels, and overdue visualization.'
  },
  releases: {
    title: 'Releases & Versions',
    phase: 'Phase 5',
    summary: 'Track UNRELEASED, RELEASED, and ARCHIVED versions with associated issues and real completion progress.'
  },
  components: {
    title: 'Project Components',
    phase: 'Phase 5',
    summary: 'Modular sub-areas with component leads, default assignees, dependency-safe deletion, and issue counts.'
  },
  pages: {
    title: 'Project Pages',
    phase: 'Phase 5',
    summary: 'Structured documentation, specs, decisions, and sprint notes linked directly to this project.'
  },
  reports: {
    title: 'Reports & Analytics',
    phase: 'Phase 7',
    summary: '11 real MongoDB aggregation reports: burndown, burnup, velocity, cumulative flow, control chart, created vs. resolved, workload, and more.'
  },
  calendar: {
    title: 'Project Calendar',
    phase: 'Phase 7',
    summary: 'Month, week, and agenda views unified directly from issue due dates, sprint schedules, milestones, and releases.'
  },
  dashboards: {
    title: 'Customizable Dashboards',
    phase: 'Phase 7',
    summary: 'Private and shared widget dashboards for sprint progress, assigned work, team workload, deadlines, and activity.'
  },
  filters: {
    title: 'Advanced Search & Filters',
    phase: 'Phase 6',
    summary: 'Validated Jira-style query language, saved/starred/shared filters, sorting, column customization, and pagination.'
  }
};

export const suggestProjectKey = (name = '') => {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].replace(/[^A-Z]/g, '').slice(0, 4);
  return words.map(w => w[0]).join('').replace(/[^A-Z0-9]/g, '').slice(0, 6);
};

export const ISSUE_TYPE_META = {
  epic: { label: 'Epic', color: '#7c3aed', bg: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' },
  story: { label: 'Story', color: '#16a34a', bg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  task: { label: 'Task', color: '#2563eb', bg: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' },
  subtask: { label: 'Sub-task', color: '#0ea5e9', bg: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300' },
  bug: { label: 'Bug', color: '#dc2626', bg: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  improvement: { label: 'Improvement', color: '#d97706', bg: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  technical_task: { label: 'Technical Task', color: '#475569', bg: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' }
};

export const PRIORITY_META = {
  highest: { label: 'Highest', dot: 'bg-red-600', badge: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  high: { label: 'High', dot: 'bg-orange-500', badge: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' },
  medium: { label: 'Medium', dot: 'bg-amber-500', badge: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  low: { label: 'Low', dot: 'bg-blue-500', badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' },
  lowest: { label: 'Lowest', dot: 'bg-slate-400', badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' }
};

export const LINK_TYPE_OPTIONS = [
  { value: 'blocks', label: 'blocks' },
  { value: 'is_blocked_by', label: 'is blocked by' },
  { value: 'relates_to', label: 'relates to' },
  { value: 'duplicates', label: 'duplicates' },
  { value: 'is_duplicated_by', label: 'is duplicated by' }
];

export const formatMinutes = (minutes) => {
  const m = Number(minutes) || 0;
  if (m <= 0) return '0m';
  const d = Math.floor(m / 480);
  const h = Math.floor((m % 480) / 60);
  const rem = m % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (rem) parts.push(`${rem}m`);
  return parts.join(' ');
};

export const parseDurationToMinutes = (raw) => {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim().toLowerCase();
  if (!str) return null;
  if (/^\d+$/.test(str)) return parseInt(str, 10);
  let total = 0;
  let matched = false;
  const regex = /(\d+(?:\.\d+)?)\s*([dhm])/g;
  let m;
  while ((m = regex.exec(str)) !== null) {
    matched = true;
    const val = parseFloat(m[1]);
    if (m[2] === 'd') total += val * 480;
    else if (m[2] === 'h') total += val * 60;
    else total += val;
  }
  return matched ? Math.round(total) : null;
};
