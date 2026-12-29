import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import ProjectCollaborationWorkspace from './ProjectCollaborationWorkspace';
import { workspaceApi } from './services/workspaceApi';

jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', id: 'u1', name: 'Alice Owner', email: 'alice@example.com', role: 'student' }
  })
}));

jest.mock('../../../contexts/ConfirmContext', () => ({
  useConfirm: () => jest.fn().mockResolvedValue(true)
}));

jest.mock('react-markdown', () => ({ children }) => <div>{children}</div>);

jest.mock('recharts', () => {
  const React = require('react');
  const Box = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Box,
    LineChart: Box,
    Line: () => null,
    AreaChart: Box,
    Area: () => null,
    BarChart: Box,
    Bar: () => null,
    ScatterChart: Box,
    Scatter: () => null,
    PieChart: Box,
    Pie: Box,
    Cell: () => null,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
    Legend: () => null
  };
});

jest.mock('./services/workspaceApi', () => ({
  workspaceApi: {
    getTemplates: jest.fn(),
    listProjects: jest.fn(),
    getProject: jest.fn(),
    createProject: jest.fn(),
    getOverview: jest.fn(),
    toggleStar: jest.fn(),
    recordView: jest.fn().mockResolvedValue({ success: true }),
    getMembers: jest.fn(),
    lookupUsers: jest.fn(),
    getPeople: jest.fn(),
    listIssues: jest.fn(),
    getIssue: jest.fn(),
    createIssue: jest.fn(),
    updateIssue: jest.fn(),
    transitionIssue: jest.fn(),
    toggleWatch: jest.fn(),
    listComments: jest.fn(),
    addComment: jest.fn(),
    uploadFile: jest.fn(),
    getBoard: jest.fn(),
    updateBoardConfig: jest.fn(),
    moveBoardIssue: jest.fn(),
    getBacklog: jest.fn(),
    reorderBacklog: jest.fn(),
    bulkUpdateBacklog: jest.fn(),
    listSprints: jest.fn(),
    createSprint: jest.fn(),
    startSprint: jest.fn(),
    completeSprint: jest.fn(),
    reopenSprint: jest.fn(),
    deleteSprint: jest.fn(),
    listEpics: jest.fn(),
    createEpic: jest.fn(),
    linkIssuesToEpic: jest.fn(),
    unlinkIssueFromEpic: jest.fn(),
    getTimeline: jest.fn(),
    listReleases: jest.fn(),
    createRelease: jest.fn(),
    updateRelease: jest.fn(),
    deleteRelease: jest.fn(),
    listComponents: jest.fn(),
    createComponent: jest.fn(),
    updateComponent: jest.fn(),
    deleteComponent: jest.fn(),
    listPages: jest.fn(),
    createPage: jest.fn(),
    updatePage: jest.fn(),
    deletePage: jest.fn(),
    parseFilterQuery: jest.fn(),
    searchIssuesAdvanced: jest.fn(),
    listFilters: jest.fn(),
    getFilter: jest.fn(),
    createFilter: jest.fn(),
    updateFilter: jest.fn(),
    deleteFilter: jest.fn(),
    toggleStarFilter: jest.fn(),
    getWorkflow: jest.fn(),
    updateWorkflow: jest.fn(),
    getReportSprints: jest.fn(),
    getReport: jest.fn(),
    listDashboards: jest.fn(),
    getDashboard: jest.fn(),
    createDashboard: jest.fn(),
    updateDashboard: jest.fn(),
    deleteDashboard: jest.fn(),
    getCalendar: jest.fn(),
    getAutomation: jest.fn(),
    createAutomationRule: jest.fn(),
    updateAutomationRule: jest.fn(),
    deleteAutomationRule: jest.fn(),
    seedStarterAutomations: jest.fn(),
    runOverdueAutomations: jest.fn(),
    getActivity: jest.fn()
  }
}));

const renderWorkspace = (initialEntry = '/project-collaboration') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/project-collaboration/*" element={<ProjectCollaborationWorkspace />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('ProjectCollaborationWorkspace — Phases 1 & 2', () => {
  const sampleProject = {
    _id: 'p1',
    name: 'Alumnex Core',
    key: 'ALUM',
    description: 'Core mentorship delivery',
    template: 'scrum',
    visibility: 'team',
    icon: 'rocket',
    color: '#2563eb',
    myRole: 'admin',
    permissions: ['view_project', 'create_issue', 'edit_issue', 'delete_issue', 'assign_issue', 'manage_sprint', 'manage_epic', 'manage_settings', 'manage_members', 'delete_project'],
    starred: false,
    memberCount: 3,
    statuses: [
      { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b' },
      { id: 'in_progress', name: 'IN PROGRESS', category: 'in_progress', color: '#2563eb' },
      { id: 'done', name: 'DONE', category: 'done', color: '#16a34a' }
    ],
    issueTypes: [
      { id: 'epic', name: 'Epic', color: '#7c3aed' },
      { id: 'story', name: 'Story', color: '#16a34a' },
      { id: 'task', name: 'Task', color: '#2563eb' },
      { id: 'bug', name: 'Bug', color: '#dc2626' }
    ],
    issueStats: { total: 4, completed: 2, open: 2, completionPercent: 50 }
  };

  beforeEach(() => {
    jest.clearAllMocks();
    workspaceApi.recordView.mockResolvedValue({ success: true });
    workspaceApi.getTemplates.mockResolvedValue({
      templates: [
        { id: 'scrum', name: 'Scrum', tagline: 'Sprint-driven delivery', icon: 'rocket', color: '#2563eb', statuses: sampleProject.statuses },
        { id: 'kanban', name: 'Kanban', tagline: 'Continuous flow board', icon: 'kanban', color: '#0891b2', statuses: sampleProject.statuses }
      ],
      icons: ['rocket', 'kanban'],
      colors: ['#2563eb', '#0891b2']
    });
    workspaceApi.listProjects.mockResolvedValue({ projects: [sampleProject] });
    workspaceApi.getProject.mockResolvedValue({ project: sampleProject });
    workspaceApi.getMembers.mockResolvedValue({
      members: [{ _id: 'm1', user: { _id: 'u1', name: 'Alice Owner', email: 'alice@example.com' }, role: 'admin' }]
    });
    workspaceApi.listIssues.mockResolvedValue({
      issues: [
        {
          _id: 'i1',
          key: 'ALUM-1',
          summary: 'Implement issue tracking',
          issueType: 'story',
          status: 'todo',
          statusCategory: 'todo',
          priority: 'high',
          assignee: { _id: 'u1', name: 'Alice Owner' },
          storyPoints: 5,
          labels: ['phase2']
        }
      ],
      total: 1,
      page: 1,
      pages: 1
    });
  });

  test('renders workspace directory with real project card and sidebar links', async () => {
    renderWorkspace('/project-collaboration');
    expect(await screen.findByText('Alumnex Core')).toBeInTheDocument();
    expect(screen.getByText('ALUM')).toBeInTheDocument();
    expect(screen.getByText('2 / 4 issues done')).toBeInTheDocument();
    expect(screen.getByText('Your Work')).toBeInTheDocument();
    expect(screen.getByText('Starred Projects')).toBeInTheDocument();
  });

  test('opens Create Project modal and submits valid project', async () => {
    workspaceApi.createProject.mockResolvedValue({
      project: { _id: 'p2', name: 'Sprint Lab', key: 'SL', template: 'kanban', permissions: ['manage_settings'] }
    });
    renderWorkspace('/project-collaboration');
    await screen.findByText('Alumnex Core');

    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Project\s+Scrum/i }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Project Name/i), { target: { value: 'Sprint Lab' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Create Project$/i }));

    await waitFor(() => {
      expect(workspaceApi.createProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sprint Lab', key: 'SL' }));
    });
  });

  test('toggles star state on project card', async () => {
    workspaceApi.toggleStar.mockResolvedValue({ success: true, starred: true });
    renderWorkspace('/project-collaboration');
    await screen.findByText('Alumnex Core');

    fireEvent.click(screen.getByRole('button', { name: /Star Alumnex Core/i }));
    await waitFor(() => expect(workspaceApi.toggleStar).toHaveBeenCalledWith('ALUM'));
  });

  test('renders Issues list view and opens Create Issue modal', async () => {
    workspaceApi.createIssue.mockResolvedValue({
      issue: { _id: 'i2', key: 'ALUM-2', projectKey: 'ALUM', summary: 'Fix login bug' }
    });
    renderWorkspace('/project-collaboration/p/ALUM/issues');

    expect(await screen.findByText('ALUM-1')).toBeInTheDocument();
    expect(screen.getByText('Implement issue tracking')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Issue/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Summary/i), { target: { value: 'Fix login bug' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Create Issue$/i }));

    await waitFor(() => {
      expect(workspaceApi.createIssue).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: 'ALUM', summary: 'Fix login bug' })
      );
    });
  });

  test('renders Issue Detail view and handles status transition and comment creation', async () => {
    const sampleIssue = {
      _id: 'i1',
      project: 'p1',
      key: 'ALUM-1',
      summary: 'Implement issue tracking',
      description: 'Full Jira-style issue detail view',
      issueType: 'story',
      status: 'todo',
      statusCategory: 'todo',
      priority: 'high',
      reporter: { _id: 'u1', name: 'Alice Owner' },
      assignee: { _id: 'u1', name: 'Alice Owner' },
      watchers: ['u1'],
      attachments: [],
      links: [],
      worklogs: [],
      children: [],
      transitionHistory: [{ fromStatus: 'created', toStatus: 'todo', changedBy: { name: 'Alice Owner' }, changedAt: new Date().toISOString() }],
      labels: ['phase2'],
      timeSpentMinutes: 0,
      remainingEstimateMinutes: 120,
      originalEstimateMinutes: 120,
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    workspaceApi.getIssue.mockResolvedValue({ issue: sampleIssue, project: sampleProject });
    workspaceApi.listComments.mockResolvedValue({ comments: [] });
    workspaceApi.transitionIssue.mockResolvedValue({ issue: { ...sampleIssue, status: 'in_progress' } });
    workspaceApi.addComment.mockResolvedValue({
      comment: { _id: 'c1', body: 'Ready for review', author: { _id: 'u1', name: 'Alice Owner' }, createdAt: new Date().toISOString() }
    });

    renderWorkspace('/project-collaboration/p/ALUM/issues/ALUM-1');

    expect(await screen.findByText('Implement issue tracking')).toBeInTheDocument();
    expect(screen.getByText('Full Jira-style issue detail view')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Status/i), { target: { value: 'in_progress' } });
    await waitFor(() => expect(workspaceApi.transitionIssue).toHaveBeenCalledWith('ALUM-1', { status: 'in_progress' }));

    fireEvent.change(screen.getByLabelText(/Write a comment/i), { target: { value: 'Ready for review' } });
    fireEvent.click(screen.getByRole('button', { name: /^Comment$/i }));
    await waitFor(() => expect(workspaceApi.addComment).toHaveBeenCalledWith('ALUM-1', { body: 'Ready for review', parentComment: null }));
  });

  test('renders Kanban Board, moves card via accessible selector, and rolls back on failure', async () => {
    const boardIssue = {
      _id: 'i1',
      key: 'ALUM-1',
      summary: 'Build board UI',
      issueType: 'task',
      status: 'todo',
      statusCategory: 'todo',
      priority: 'high',
      assignee: { _id: 'u1', name: 'Alice Owner' },
      storyPoints: 3,
      labels: ['ui'],
      version: 1
    };
    const cols = [
      { id: 'c1', name: 'TO DO', statusIds: ['todo'], statusCategory: 'todo', wipLimit: null },
      { id: 'c2', name: 'IN PROGRESS', statusIds: ['in_progress'], statusCategory: 'in_progress', wipLimit: 2 },
      { id: 'c3', name: 'DONE', statusIds: ['done'], statusCategory: 'done', wipLimit: null }
    ];
    workspaceApi.getBoard.mockResolvedValue({
      project: { ...sampleProject, boardColumns: cols },
      columns: cols,
      issues: [boardIssue],
      epics: [],
      members: [{ _id: 'm1', user: { _id: 'u1', name: 'Alice Owner' } }]
    });
    workspaceApi.moveBoardIssue.mockRejectedValueOnce({ response: { status: 403, data: { message: 'Forbidden transition' } } });

    renderWorkspace('/project-collaboration/p/ALUM/board');
    expect(await screen.findByText('Build board UI')).toBeInTheDocument();

    const moveSel = screen.getByLabelText(/Move ALUM-1 to column/i);
    fireEvent.change(moveSel, { target: { value: 'done' } });

    await waitFor(() => {
      expect(workspaceApi.moveBoardIssue).toHaveBeenCalledWith('ALUM', {
        issueId: 'i1',
        toStatus: 'done',
        expectedVersion: 1
      });
    });
    // Rolled back to original column status
    await waitFor(() => expect(screen.getByLabelText(/Move ALUM-1 to column/i).value).toBe('todo'));
  });

  test('renders Backlog with epics panel and executes bulk update', async () => {
    workspaceApi.getBacklog.mockResolvedValue({
      project: sampleProject,
      sprints: [{ _id: 's1', name: 'Sprint 1', status: 'planned', issueCount: 0, committedPoints: 0, issues: [] }],
      backlog: [{
        _id: 'i1',
        key: 'ALUM-1',
        summary: 'Backlog item',
        issueType: 'story',
        status: 'todo',
        statusCategory: 'todo',
        priority: 'medium',
        storyPoints: 5,
        assignee: null
      }],
      epics: [{ _id: 'e1', key: 'ALUM-9', summary: 'Core Epic', completedIssues: 1, totalIssues: 2, progressPercent: 50 }],
      members: [{ _id: 'm1', user: { _id: 'u1', name: 'Alice Owner' } }]
    });
    workspaceApi.bulkUpdateBacklog.mockResolvedValue({ modifiedCount: 1 });

    renderWorkspace('/project-collaboration/p/ALUM/backlog');
    expect(await screen.findByText('Backlog item')).toBeInTheDocument();
    expect(screen.getByText('Core Epic')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Select ALUM-1/i));
    fireEvent.change(screen.getByLabelText(/Bulk priority/i), { target: { value: 'highest' } });
    fireEvent.click(screen.getByRole('button', { name: /^Apply$/i }));

    await waitFor(() => {
      expect(workspaceApi.bulkUpdateBacklog).toHaveBeenCalledWith('ALUM', ['i1'], { priority: 'highest' });
    });
  });

  test('renders Sprints & Epics view and completes active sprint with destination prompt', async () => {
    workspaceApi.listSprints.mockResolvedValue({
      sprints: [
        {
          _id: 's1',
          name: 'Sprint 1',
          goal: 'Ship MVP',
          status: 'active',
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 86400000 * 7).toISOString(),
          metrics: { totalIssues: 3, completedIssues: 2, unfinishedIssues: 1, committedPoints: 8, completedPoints: 5, remainingPoints: 3, addedAfterStart: 1, removedAfterStart: 0, progressPercent: 67 }
        },
        {
          _id: 's2',
          name: 'Sprint 2',
          goal: 'Follow up',
          status: 'planned',
          metrics: { totalIssues: 0, completedIssues: 0, unfinishedIssues: 0, committedPoints: 0, completedPoints: 0, remainingPoints: 0, addedAfterStart: 0, removedAfterStart: 0, progressPercent: 0 }
        }
      ],
      permissions: [...sampleProject.permissions, 'manage_sprint', 'manage_epic']
    });
    workspaceApi.listEpics.mockResolvedValue({
      epics: [{ _id: 'e1', key: 'ALUM-9', summary: 'Auth Epic', children: [], metrics: { totalIssues: 2, completedIssues: 1, progressPercent: 50 } }]
    });
    workspaceApi.completeSprint.mockResolvedValue({ sprint: { _id: 's1', status: 'completed' } });

    renderWorkspace('/project-collaboration/p/ALUM/sprints');
    expect(await screen.findByText('Sprint 1')).toBeInTheDocument();
    expect(screen.getByText('Added After Start')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Complete Sprint/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Complete Sprint$/i }));

    await waitFor(() => {
      expect(workspaceApi.completeSprint).toHaveBeenCalledWith('s1', 's2');
    });
  });

  test('renders Timeline roadmap with milestone and persists inline due date update', async () => {
    const startIso = new Date().toISOString();
    const dueIso = new Date(Date.now() + 86400000 * 5).toISOString();
    workspaceApi.getTimeline.mockResolvedValue({
      project: { ...sampleProject, permissions: [...sampleProject.permissions, 'edit_issue'] },
      items: [
        {
          _id: 'i10',
          key: 'ALUM-10',
          summary: 'Roadmap auth epic',
          issueType: 'epic',
          status: 'in_progress',
          statusCategory: 'in_progress',
          startDate: startIso,
          dueDate: dueIso,
          links: [{ type: 'is_blocked_by', target: { key: 'ALUM-2' } }]
        }
      ],
      sprints: [],
      releases: [{ _id: 'r1', name: 'v1.0.0', status: 'UNRELEASED', releaseDate: dueIso }]
    });
    workspaceApi.updateIssue.mockResolvedValue({ issue: { key: 'ALUM-10' } });

    renderWorkspace('/project-collaboration/p/ALUM/timeline');
    expect(await screen.findByText('Roadmap auth epic')).toBeInTheDocument();
    expect(screen.getByText(/v1\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText(/Blocked by: ALUM-2/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('ALUM-10 due date'), { target: { value: '2027-01-15' } });
    await waitFor(() => {
      expect(workspaceApi.updateIssue).toHaveBeenCalledWith('ALUM-10', { dueDate: '2027-01-15' });
    });
  });

  test('renders Releases view and requires explicit release transition', async () => {
    workspaceApi.listReleases.mockResolvedValue({
      releases: [
        {
          _id: 'r1',
          name: 'v1.0.0',
          description: 'Initial launch',
          status: 'UNRELEASED',
          releaseDate: new Date(Date.now() - 86400000).toISOString(),
          metrics: { totalIssues: 4, completedIssues: 4, unresolvedIssues: 0, progressPercent: 100 }
        }
      ],
      permissions: [...sampleProject.permissions, 'manage_releases']
    });
    workspaceApi.updateRelease.mockResolvedValue({ release: { _id: 'r1', status: 'RELEASED' } });

    renderWorkspace('/project-collaboration/p/ALUM/releases');
    expect(await screen.findByText('v1.0.0')).toBeInTheDocument();
    expect(screen.getByText('UNRELEASED')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Release$/i }));
    await waitFor(() => {
      expect(workspaceApi.updateRelease).toHaveBeenCalledWith('r1', { status: 'RELEASED' });
    });
  });

  test('renders Components view and creates a new component', async () => {
    workspaceApi.listComponents.mockResolvedValue({
      components: [
        {
          _id: 'cmp1',
          name: 'Backend API',
          description: 'Express REST services',
          lead: { _id: 'u1', name: 'Alice Owner' },
          defaultAssignee: null,
          totalIssues: 5,
          completedIssues: 3
        }
      ],
      permissions: [...sampleProject.permissions, 'manage_settings']
    });
    workspaceApi.createComponent.mockResolvedValue({ component: { _id: 'cmp2', name: 'Frontend UI' } });

    renderWorkspace('/project-collaboration/p/ALUM/components');
    expect(await screen.findByText('Backend API')).toBeInTheDocument();
    expect(screen.getByText('3/5')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Component/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Name \*/i), { target: { value: 'Frontend UI' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Create$/i }));

    await waitFor(() => {
      expect(workspaceApi.createComponent).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'ALUM', name: 'Frontend UI' }));
    });
  });

  test('renders Project Pages view and creates a markdown document', async () => {
    workspaceApi.listPages.mockResolvedValue({
      pages: [
        {
          _id: 'pg1',
          title: 'Architecture Spec',
          category: 'architecture',
          content: 'Service topology overview',
          updatedAt: new Date().toISOString()
        }
      ],
      permissions: [...sampleProject.permissions, 'create_issue']
    });
    workspaceApi.createPage.mockResolvedValue({
      page: { _id: 'pg2', title: 'Sprint Retro', category: 'retrospective', content: 'Went well', updatedAt: new Date().toISOString() }
    });

    renderWorkspace('/project-collaboration/p/ALUM/pages');
    expect(await screen.findByText('Service topology overview')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /New Page/i }));
    fireEvent.change(screen.getByLabelText(/Page title/i), { target: { value: 'Sprint Retro' } });
    fireEvent.change(screen.getByLabelText(/Page category/i), { target: { value: 'retrospective' } });
    fireEvent.change(screen.getByLabelText(/Page content/i), { target: { value: 'Went well' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Page/i }));

    await waitFor(() => {
      expect(workspaceApi.createPage).toHaveBeenCalledWith('ALUM', {
        title: 'Sprint Retro',
        category: 'retrospective',
        content: 'Went well'
      });
    });
  });

  test('renders Filters & Advanced Search, runs JQL query, and saves a filter', async () => {
    workspaceApi.listFilters.mockResolvedValue({
      filters: [
        { _id: 'f1', name: 'My Criticals', visibility: 'private', isStarred: true, isOwner: true, jql: 'priority = highest', columns: ['key', 'summary', 'priority'] }
      ]
    });
    workspaceApi.searchIssuesAdvanced.mockResolvedValue({
      issues: [
        { _id: 'i9', key: 'ALUM-9', projectKey: 'ALUM', summary: 'Critical search hit', issueType: 'bug', status: 'in_progress', priority: 'highest', assignee: { name: 'Alice Owner' }, storyPoints: 3 }
      ],
      total: 1,
      page: 1,
      pages: 1
    });
    workspaceApi.parseFilterQuery.mockResolvedValue({ valid: true, orderBy: [{ field: 'priority', dir: 'DESC' }] });
    workspaceApi.createFilter.mockResolvedValue({ filter: { _id: 'f2', name: 'Urgent Bugs' } });

    renderWorkspace('/project-collaboration/filters');
    expect(await screen.findByText('Critical search hit')).toBeInTheDocument();
    expect(screen.getByText('My Criticals')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Advanced Search/i }));
    fireEvent.change(screen.getByLabelText(/Search query/i), { target: { value: 'priority = highest ORDER BY priority DESC' } });
    fireEvent.click(screen.getByRole('button', { name: /Run Query/i }));

    await waitFor(() => {
      expect(workspaceApi.searchIssuesAdvanced).toHaveBeenCalledWith(
        expect.objectContaining({ jql: 'priority = highest ORDER BY priority DESC' })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Filter/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Filter Name/i), { target: { value: 'Urgent Bugs' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(workspaceApi.createFilter).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Urgent Bugs', jql: 'priority = highest ORDER BY priority DESC' })
      );
    });
  });

  test('renders custom WorkflowBuilder inside Project Settings and saves workflow changes', async () => {
    workspaceApi.getWorkflow.mockResolvedValue({
      workflow: {
        name: 'Core Workflow',
        statuses: [
          { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b' },
          { id: 'done', name: 'DONE', category: 'done', color: '#16a34a' }
        ],
        transitions: [
          { from: 'todo', to: 'done', allowedRoles: ['admin', 'manager'], requireComment: false }
        ]
      },
      statusCounts: { todo: 2, done: 1 },
      roles: ['admin', 'manager', 'developer', 'contributor', 'viewer'],
      canManage: true
    });
    workspaceApi.updateWorkflow.mockResolvedValue({ success: true });

    renderWorkspace('/project-collaboration/p/ALUM/settings');
    fireEvent.click(await screen.findByRole('button', { name: /Workflow & Types/i }, { timeout: 4000 }));
    expect(await screen.findByText(/Custom Workflow Engine/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/New status name/i), { target: { value: 'QA Review' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Status/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Workflow/i }));

    await waitFor(() => {
      expect(workspaceApi.updateWorkflow).toHaveBeenCalledWith(
        'ALUM',
        expect.objectContaining({
          name: 'Core Workflow',
          statuses: expect.arrayContaining([
            expect.objectContaining({ id: 'qa_review', name: 'QA REVIEW' })
          ])
        })
      );
    });
  });

  test('renders Reports view across 11 report types and switches to Velocity', async () => {
    workspaceApi.getReportSprints.mockResolvedValue({
      sprints: [{ _id: 's1', name: 'Sprint 1', status: 'active' }]
    });
    workspaceApi.getReport.mockImplementation((pk, rType) => Promise.resolve({
      reportType: rType,
      cached: false,
      data: {
        unit: 'points',
        series: rType === 'velocity'
          ? [{ sprint: 'Sprint 1', committed: 8, completed: 5 }]
          : [{ date: '2026-12-20', ideal: 8, remaining: 5 }],
        summary: rType === 'velocity' ? { sprintCount: 1, averageVelocity: 5 } : { totalScope: 8, completed: 3, remaining: 5 }
      }
    }));

    renderWorkspace('/project-collaboration/p/ALUM/reports');
    expect(await screen.findByRole('heading', { name: 'Sprint Burndown' })).toBeInTheDocument();
    expect(await screen.findByText(/total Scope/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Velocity Chart/i }));
    await waitFor(() => {
      expect(workspaceApi.getReport).toHaveBeenCalledWith('ALUM', 'velocity', expect.any(Object));
    });
  });

  test('renders customizable Dashboards view and adds a widget', async () => {
    workspaceApi.listDashboards.mockResolvedValue({
      dashboards: [{ _id: 'd1', name: 'Exec Board', visibility: 'private', isDefault: true, isOwner: true }]
    });
    workspaceApi.getDashboard.mockResolvedValue({
      dashboard: {
        _id: 'd1',
        name: 'Exec Board',
        visibility: 'private',
        isOwner: true,
        widgets: [{ id: 'w1', type: 'issue_statistics', title: 'Issue Statistics', size: 'full', order: 0 }]
      },
      widgetData: { issue_statistics: { total: 7, todo: 2, in_progress: 3, done: 2, highPriority: 1 } }
    });
    workspaceApi.updateDashboard.mockResolvedValue({ success: true });

    renderWorkspace('/project-collaboration/dashboards');
    expect(await screen.findByText('Exec Board')).toBeInTheDocument();
    expect(await screen.findByText('7')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Add Widget/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Widget Type/i), { target: { value: 'epic_progress' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Add$/i }));

    await waitFor(() => {
      expect(workspaceApi.updateDashboard).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({
          widgets: expect.arrayContaining([expect.objectContaining({ type: 'epic_progress' })])
        })
      );
    });
  });

  test('renders derived Project Calendar across Month and Agenda views', async () => {
    workspaceApi.getCalendar.mockResolvedValue({
      events: [
        { id: 'issue:1', kind: 'issue', title: 'ALUM-1: Launch checklist', issueKey: 'ALUM-1', date: new Date().toISOString(), color: '#2563eb' },
        { id: 'release:1', kind: 'release', title: 'Release: v1.0', date: new Date().toISOString(), color: '#d97706' }
      ]
    });

    renderWorkspace('/project-collaboration/p/ALUM/calendar');
    expect(await screen.findByText('ALUM-1: Launch checklist')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^agenda$/i }));
    expect(await screen.findByText('Release: v1.0')).toBeInTheDocument();
  });

  test('renders Automation and Audit Log tabs inside Project Settings', async () => {
    workspaceApi.getAutomation.mockResolvedValue({
      rules: [{ _id: 'ar1', name: 'Notify lead on HIGH priority issue', trigger: 'issue_created', action: 'notify_lead', enabled: true, runCount: 2 }],
      logs: [{ _id: 'al1', ruleName: 'Notify lead on HIGH priority issue', entityKey: 'ALUM-1', status: 'success', message: 'Notified lead', executedAt: new Date().toISOString() }],
      canManage: true
    });
    workspaceApi.seedStarterAutomations.mockResolvedValue({ created: 4, total: 5 });
    workspaceApi.getActivity.mockResolvedValue({
      activities: [{ _id: 'act1', actor: { name: 'Alice Owner' }, action: 'workflow.updated', summary: 'updated workflow', createdAt: new Date().toISOString() }]
    });

    renderWorkspace('/project-collaboration/p/ALUM/settings');
    fireEvent.click(await screen.findByRole('button', { name: /^Automation$/i }));
    expect(await screen.findByText('Project Automation Rules')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Load 5 Starter Rules/i }));
    await waitFor(() => expect(workspaceApi.seedStarterAutomations).toHaveBeenCalledWith('ALUM'));

    fireEvent.click(screen.getByRole('button', { name: /^Audit Log$/i }));
    expect(await screen.findByText('Project Audit Log')).toBeInTheDocument();
    expect(await screen.findByText(/updated workflow/i)).toBeInTheDocument();
  });

  test('allows marking a completed sprint as incomplete from Sprint History', async () => {
    workspaceApi.listSprints.mockResolvedValue({
      sprints: [
        {
          _id: 'sc1',
          name: 'Sprint Done',
          status: 'completed',
          completedAt: new Date().toISOString(),
          completedSummary: { movedTo: 'backlog' },
          metrics: { totalIssues: 2, completedIssues: 2, unfinishedIssues: 0, committedPoints: 5, completedPoints: 5, remainingPoints: 0, addedAfterStart: 0, removedAfterStart: 0, progressPercent: 100 }
        }
      ],
      permissions: [...sampleProject.permissions, 'manage_sprint', 'manage_epic']
    });
    workspaceApi.listEpics.mockResolvedValue({ epics: [] });
    workspaceApi.reopenSprint.mockResolvedValue({ sprint: { _id: 'sc1', status: 'active' }, restoredIssues: 1 });

    renderWorkspace('/project-collaboration/p/ALUM/sprints');
    fireEvent.click(await screen.findByRole('button', { name: /Sprint History/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Mark as Incomplete/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Mark as Incomplete$/i }));

    await waitFor(() => {
      expect(workspaceApi.reopenSprint).toHaveBeenCalledWith('sc1', { targetStatus: 'active', restoreIssues: true });
    });
  });
});
