import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { Routes, Route, useNavigate, useParams, Navigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import toast from 'react-hot-toast';
import { useAuth } from '../../../contexts/AuthContext';
import { workspaceApi } from './services/workspaceApi';
import { useWorkspaceRealtime } from './hooks/useWorkspaceRealtime';
import WorkspaceTopBar from './components/WorkspaceTopBar';
import WorkspaceSidebar from './components/WorkspaceSidebar';
import CreateProjectModal from './components/CreateProjectModal';
import IssueCreateModal from './components/IssueCreateModal';
import ProjectDirectory from './components/ProjectDirectory';
import ProjectOverview from './components/ProjectOverview';

// Route-level code splitting for heavy modules (Recharts, Markdown, Gantt, Workflow/Automation)
const ProjectSettings = lazy(() => import('./components/ProjectSettings'));
const IssueListView = lazy(() => import('./components/IssueListView'));
const IssueDetailView = lazy(() => import('./components/IssueDetailView'));
const BoardView = lazy(() => import('./components/BoardView'));
const BacklogView = lazy(() => import('./components/BacklogView'));
const SprintsAndEpicsView = lazy(() => import('./components/SprintsAndEpicsView'));
const TimelineView = lazy(() => import('./components/TimelineView'));
const ReleasesView = lazy(() => import('./components/ReleasesView'));
const ComponentsView = lazy(() => import('./components/ComponentsView'));
const ProjectPagesView = lazy(() => import('./components/ProjectPagesView'));
const FiltersView = lazy(() => import('./components/FiltersView'));
const ReportsView = lazy(() => import('./components/ReportsView'));
const DashboardsView = lazy(() => import('./components/DashboardsView'));
const ProjectCalendarView = lazy(() => import('./components/ProjectCalendarView'));
const GitHubIntegrationView = lazy(() => import('./components/GitHubIntegrationView'));

const WorkspaceRouteFallback = () => (
  <div className="space-y-4" role="status" aria-label="Loading workspace view">
    <div className="h-8 w-56 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
    <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
  </div>
);

const SIDEBAR_STORAGE_KEY = 'alumnex_collab_sidebar_collapsed';

const ProjectScopedView = ({
  meta,
  user,
  allProjects,
  onToggleStar,
  onActiveProjectChange,
  onOpenCreateIssue
}) => {
  const { projectKey, section = 'overview', issueKey } = useParams();
  const queryClient = useQueryClient();

  const projectQuery = useQuery(
    ['workspace-project', projectKey],
    () => workspaceApi.getProject(projectKey),
    { staleTime: 10000 }
  );

  useEffect(() => {
    if (projectKey) {
      workspaceApi.recordView(projectKey).catch(() => {});
    }
  }, [projectKey]);

  useEffect(() => {
    if (projectQuery.data?.project) {
      onActiveProjectChange(projectQuery.data.project, section);
    }
  }, [projectQuery.data, section, onActiveProjectChange]);

  const handleProjectUpdated = (updated) => {
    onActiveProjectChange(updated, section);
    queryClient.invalidateQueries(['workspace-projects']);
  };

  if (issueKey) {
    return (
      <IssueDetailView
        projectKey={projectKey}
        issueKey={issueKey}
        currentUser={user}
        allProjects={allProjects}
        onOpenCreateSubtask={(pk, parentId) => onOpenCreateIssue(pk, 'subtask', parentId)}
      />
    );
  }

  if (section === 'overview') {
    return (
      <ProjectOverview
        projectKey={projectKey}
        onToggleStar={onToggleStar}
        onProjectLoaded={(p) => onActiveProjectChange(p, 'overview')}
      />
    );
  }

  if (section === 'board') {
    return (
      <BoardView
        projectKey={projectKey}
        onOpenCreateIssue={(pk, type) => onOpenCreateIssue(pk, type || '')}
      />
    );
  }

  if (section === 'backlog') {
    return (
      <BacklogView
        projectKey={projectKey}
        onOpenCreateIssue={(pk, type) => onOpenCreateIssue(pk, type || '')}
      />
    );
  }

  if (section === 'sprints') {
    return (
      <SprintsAndEpicsView
        projectKey={projectKey}
        onOpenCreateIssue={(pk, type) => onOpenCreateIssue(pk, type || '')}
      />
    );
  }

  if (section === 'timeline') return <TimelineView projectKey={projectKey} />;
  if (section === 'releases') return <ReleasesView projectKey={projectKey} />;
  if (section === 'components') return <ComponentsView projectKey={projectKey} />;
  if (section === 'pages') return <ProjectPagesView projectKey={projectKey} />;
  if (section === 'reports') return <ReportsView projectKey={projectKey} />;
  if (section === 'calendar') return <ProjectCalendarView projectKey={projectKey} />;
  if (section === 'github') return <GitHubIntegrationView projectKey={projectKey} />;

  if (section === 'issues') {
    if (projectQuery.isLoading) {
      return <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
    }
    return (
      <IssueListView
        project={projectQuery.data?.project}
        onOpenCreateIssue={(pk) => onOpenCreateIssue(pk, '')}
      />
    );
  }

  if (section === 'settings') {
    return (
      <ProjectSettings
        projectKey={projectKey}
        meta={meta}
        currentUser={user}
        onProjectUpdated={handleProjectUpdated}
      />
    );
  }

  return (
    <ProjectOverview
      projectKey={projectKey}
      onToggleStar={onToggleStar}
      onProjectLoaded={(p) => onActiveProjectChange(p, 'overview')}
    />
  );
};

const ProjectCollaborationWorkspace = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [issueModalState, setIssueModalState] = useState({
    isOpen: false,
    projectKey: '',
    issueType: '',
    parentId: ''
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeProject, setActiveProject] = useState(null);
  const [activeSection, setActiveSection] = useState('all');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(globalSearch), 250);
    return () => clearTimeout(timer);
  }, [globalSearch]);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const metaQuery = useQuery(
    ['workspace-templates'],
    () => workspaceApi.getTemplates(),
    { staleTime: 5 * 60 * 1000, enabled: Boolean(user) }
  );

  const switcherProjectsQuery = useQuery(
    ['workspace-projects', 'switcher'],
    () => workspaceApi.listProjects({ scope: 'all', limit: 30 }),
    { staleTime: 30000, enabled: Boolean(user) }
  );

  const openCreateIssue = useCallback((projectKey = '', issueType = '', parentId = '') => {
    setIssueModalState({ isOpen: true, projectKey, issueType, parentId });
  }, []);

  const handleToggleStar = async (projectKey) => {
    try {
      const res = await workspaceApi.toggleStar(projectKey);
      toast.success(res.starred ? 'Added to starred projects.' : 'Removed from starred projects.');
      queryClient.invalidateQueries(['workspace-projects']);
      queryClient.invalidateQueries(['workspace-project', projectKey]);
      queryClient.invalidateQueries(['workspace-overview', projectKey]);
      setActiveProject((prev) => (prev && prev.key === projectKey ? { ...prev, starred: res.starred } : prev));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update star state.');
    }
  };

  const handleActiveProjectChange = useCallback((proj, sec) => {
    setActiveProject(proj);
    setActiveSection(sec);
  }, []);

  useWorkspaceRealtime(activeProject);

  const allProjects = switcherProjectsQuery.data?.projects || [];

  const renderDirectory = (scope, sectionId) => (
    <DirectoryWrapper
      scope={scope}
      sectionId={sectionId}
      globalSearch={debouncedSearch}
      templates={metaQuery.data?.templates || []}
      onOpenCreateProject={() => setCreateModalOpen(true)}
      onToggleStar={handleToggleStar}
      onActivate={handleActiveProjectChange}
    />
  );

  return (
    <div className="flex flex-col flex-1 min-h-[calc(100vh-4rem)] w-full bg-slate-50/70 dark:bg-slate-950/60">
      <WorkspaceTopBar
        projects={allProjects}
        activeProject={activeProject}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        onOpenCreateProject={() => setCreateModalOpen(true)}
        onOpenCreateIssue={openCreateIssue}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onToggleStar={handleToggleStar}
      />

      <div className="flex flex-1 min-h-0">
        <WorkspaceSidebar
          activeProject={activeProject}
          activeSection={activeSection}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapse}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-x-hidden">
          <div className="max-w-7xl mx-auto">
            <Suspense fallback={<WorkspaceRouteFallback />}>
              <Routes>
              <Route index element={renderDirectory('all', 'all')} />
              <Route path="your-work" element={renderDirectory('mine', 'your-work')} />
              <Route path="recent" element={renderDirectory('recent', 'recent')} />
              <Route path="starred" element={renderDirectory('starred', 'starred')} />
              <Route path="people" element={renderDirectory('people', 'people')} />
              <Route path="dashboards" element={<DashboardsWrapper projects={allProjects} onActivate={handleActiveProjectChange} />} />
              <Route path="filters" element={<FiltersWrapper projects={allProjects} onActivate={handleActiveProjectChange} />} />
              <Route path="p/:projectKey" element={<Navigate to="overview" replace />} />
              <Route
                path="p/:projectKey/issues/:issueKey"
                element={
                  <ProjectScopedView
                    meta={metaQuery.data}
                    user={user}
                    allProjects={allProjects}
                    onToggleStar={handleToggleStar}
                    onActiveProjectChange={handleActiveProjectChange}
                    onOpenCreateIssue={openCreateIssue}
                  />
                }
              />
              <Route
                path="p/:projectKey/:section"
                element={
                  <ProjectScopedView
                    meta={metaQuery.data}
                    user={user}
                    allProjects={allProjects}
                    onToggleStar={handleToggleStar}
                    onActiveProjectChange={handleActiveProjectChange}
                    onOpenCreateIssue={openCreateIssue}
                  />
                }
              />
              <Route path="*" element={<Navigate to="/project-collaboration" replace />} />
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>

      <CreateProjectModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        meta={metaQuery.data}
        currentUser={user}
        onCreated={(created) => {
          queryClient.invalidateQueries(['workspace-projects']);
          navigate(`/project-collaboration/p/${created.key}/overview`);
        }}
      />

      <IssueCreateModal
        isOpen={issueModalState.isOpen}
        onClose={() => setIssueModalState({ isOpen: false, projectKey: '', issueType: '', parentId: '' })}
        projects={allProjects}
        defaultProjectKey={issueModalState.projectKey || activeProject?.key || ''}
        defaultIssueType={issueModalState.issueType}
        defaultParentId={issueModalState.parentId}
        onCreated={(created) => {
          queryClient.invalidateQueries(['workspace-issues']);
          queryClient.invalidateQueries(['workspace-board']);
          queryClient.invalidateQueries(['workspace-backlog']);
          queryClient.invalidateQueries(['workspace-overview', created.projectKey]);
          queryClient.invalidateQueries(['workspace-projects']);
          if (issueModalState.parentId) {
            queryClient.invalidateQueries(['workspace-issue']);
          }
        }}
      />
    </div>
  );
};

const DirectoryWrapper = ({ scope, sectionId, globalSearch, templates, onOpenCreateProject, onToggleStar, onActivate }) => {
  useEffect(() => {
    onActivate(null, sectionId);
  }, [sectionId, onActivate]);

  return (
    <ProjectDirectory
      scope={scope}
      globalSearch={globalSearch}
      templates={templates}
      onOpenCreateProject={onOpenCreateProject}
      onToggleStar={onToggleStar}
    />
  );
};

const DashboardsWrapper = ({ projects, onActivate }) => {
  useEffect(() => {
    onActivate(null, 'dashboards');
  }, [onActivate]);

  return <DashboardsView projects={projects} />;
};

const FiltersWrapper = ({ projects, onActivate }) => {
  useEffect(() => {
    onActivate(null, 'filters');
  }, [onActivate]);

  return <FiltersView projects={projects} />;
};

export default ProjectCollaborationWorkspace;
