import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Menu,
  Search,
  Plus,
  ChevronDown,
  FolderPlus,
  CheckSquare,
  Zap,
  Bookmark,
  Bug,
  PieChart,
  Layers,
  HelpCircle,
  ExternalLink,
  Star
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getProjectIcon } from '../constants/workspaceConstants';

const WorkspaceTopBar = ({
  projects = [],
  activeProject = null,
  globalSearch = '',
  onGlobalSearchChange,
  onOpenCreateProject,
  onOpenCreateIssue,
  onOpenMobileSidebar,
  onToggleStar
}) => {
  const navigate = useNavigate();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const switcherRef = useRef(null);
  const createRef = useRef(null);
  const helpRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) setSwitcherOpen(false);
      if (createRef.current && !createRef.current.contains(e.target)) setCreateOpen(false);
      if (helpRef.current && !helpRef.current.contains(e.target)) setHelpOpen(false);
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setCreateOpen(false);
        setHelpOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const ActiveIcon = activeProject ? getProjectIcon(activeProject.icon) : Layers;

  const handleUpcomingQuickAction = (label, targetSegment, phaseLabel) => {
    setCreateOpen(false);
    if (activeProject) {
      navigate(`/project-collaboration/p/${activeProject.key}/${targetSegment}`);
      toast(`${label} editor unlocks in ${phaseLabel}.`, { icon: 'ℹ️' });
    } else {
      navigate(`/project-collaboration/${targetSegment}`);
      toast(`${label} unlocks in ${phaseLabel}. Create or select a project first.`, { icon: 'ℹ️' });
    }
  };

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-3 sm:px-4 flex items-center justify-between gap-2">
      {/* Left: Mobile drawer trigger + Workspace Switcher */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open workspace navigation"
          className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Project Switcher */}
        <div className="relative min-w-0" ref={switcherRef}>
          <button
            type="button"
            onClick={() => setSwitcherOpen(v => !v)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors max-w-[220px] sm:max-w-[280px]"
            aria-expanded={switcherOpen}
            aria-label="Switch project workspace"
          >
            <span
              className="w-6 h-6 rounded-md flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: activeProject?.color || '#2563eb' }}
            >
              <ActiveIcon className="w-3.5 h-3.5" />
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeProject ? `${activeProject.name}` : 'Alumnex Workspace'}
            </span>
            {activeProject && (
              <span className="hidden sm:inline text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
                {activeProject.key}
              </span>
            )}
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          </button>

          {switcherOpen && (
            <div className="absolute left-0 mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-2 z-50">
              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Switch Project
              </div>
              <div className="max-h-64 overflow-y-auto">
                {projects.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-slate-500 text-center">
                    No workspace projects yet.
                  </div>
                ) : (
                  projects.slice(0, 12).map((p) => {
                    const PIcon = getProjectIcon(p.icon);
                    const isCurrent = activeProject?.key === p.key;
                    return (
                      <button
                        key={p._id}
                        type="button"
                        onClick={() => {
                          setSwitcherOpen(false);
                          navigate(`/project-collaboration/p/${p.key}/overview`);
                        }}
                        className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors ${
                          isCurrent
                            ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span
                          className="w-6 h-6 rounded-md flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: p.color || '#2563eb' }}
                        >
                          <PIcon className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {p.key} · {p.template.replace('_', ' ')}
                          </div>
                        </div>
                        {p.starred && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="border-t border-slate-100 dark:border-slate-800 mt-1.5 pt-1.5 px-2 flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    navigate('/project-collaboration');
                  }}
                  className="w-full px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-left"
                >
                  View all projects
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onOpenCreateProject();
                  }}
                  className="w-full px-2 py-1.5 text-xs font-medium text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-md text-left flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create new project
                </button>
              </div>
            </div>
          )}
        </div>

        {activeProject && onToggleStar && (
          <button
            type="button"
            onClick={() => onToggleStar(activeProject.key)}
            aria-label={activeProject.starred ? 'Unstar project' : 'Star project'}
            title={activeProject.starred ? 'Remove from starred' : 'Star this project'}
            className="hidden sm:flex p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-500 transition-colors"
          >
            <Star className={`w-4 h-4 ${activeProject.starred ? 'text-amber-500 fill-amber-500' : ''}`} />
          </button>
        )}
      </div>

      {/* Center: Global Search */}
      <div className="hidden md:flex flex-1 max-w-md mx-2">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={globalSearch}
            onChange={(e) => onGlobalSearchChange(e.target.value)}
            placeholder="Search projects by name, key, or description..."
            aria-label="Search workspace projects"
            className="w-full h-9 pl-9 pr-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition-all"
          />
        </div>
      </div>

      {/* Right: Create button + Showcase link + Help */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="relative" ref={createRef}>
          <button
            type="button"
            onClick={() => setCreateOpen(v => !v)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors shadow-sm"
            aria-expanded={createOpen}
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Create</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-80" />
          </button>

          {createOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-50">
              <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Available Now
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  onOpenCreateProject();
                }}
                className="w-full px-3 py-2 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-primary-50 dark:hover:bg-primary-900/20 flex items-center gap-2.5"
              >
                <FolderPlus className="w-4 h-4 text-primary-600" />
                <div>
                  <div className="font-medium">Project</div>
                  <div className="text-[11px] text-slate-500">Scrum, Kanban, Bug Tracking…</div>
                </div>
              </button>

              {projects.length > 0 && onOpenCreateIssue && [
                { label: 'Issue / Task', type: 'task', icon: CheckSquare, color: 'text-blue-500' },
                { label: 'Story', type: 'story', icon: Bookmark, color: 'text-emerald-500' },
                { label: 'Bug', type: 'bug', icon: Bug, color: 'text-red-500' },
                { label: 'Epic', type: 'epic', icon: Zap, color: 'text-violet-500' }
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setCreateOpen(false);
                      onOpenCreateIssue(activeProject?.key || projects[0]?.key || '', item.type);
                    }}
                    className="w-full px-3 py-1.5 text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-primary-50 dark:hover:bg-primary-900/20 flex items-center gap-2.5"
                  >
                    <Icon className={`w-4 h-4 ${item.color}`} />
                    <span className="font-medium">{item.label}</span>
                  </button>
                );
              })}

              <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
              <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Upcoming Phases
              </div>
              {[
                { label: 'Sprint', icon: Zap, color: 'text-indigo-500', seg: 'sprints', phase: 'Phase 4' },
                { label: 'Dashboard', icon: PieChart, color: 'text-sky-500', seg: 'dashboards', phase: 'Phase 7' }
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleUpcomingQuickAction(item.label, item.seg, item.phase)}
                    className="w-full px-3 py-1.5 text-left text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2">
                      <Icon className={`w-3.5 h-3.5 ${item.color}`} />
                      {item.label}
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {item.phase}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Link
          to="/projects"
          title="Open Student Project Showcase"
          className="hidden xl:inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          Showcase
          <ExternalLink className="w-3 h-3" />
        </Link>

        <div className="relative" ref={helpRef}>
          <button
            type="button"
            onClick={() => setHelpOpen(v => !v)}
            aria-label="Workspace documentation and help"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          {helpOpen && (
            <div className="absolute right-0 mt-1.5 w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-4 z-50 text-xs space-y-2.5">
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                Project Collaboration Guide
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Full Jira-style workspace: Scrum &amp; Kanban boards, Backlog bulk actions, Sprint lifecycle (Edit, Start, Complete &amp; Mark as Incomplete with full issue/story-point rollback), Epics, Timeline, Releases, Components, Project Pages, JQL Filters, Custom Workflows, 11 Reports, Dashboards, Calendar, Automation &amp; RBAC.
              </p>
              <ul className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 list-disc pl-4">
                <li>Use <strong>Edit</strong> on active/planned sprints to update name, goal, or dates.</li>
                <li>Reopen a completed sprint from <strong>Sprint History</strong> to roll back all assigned issues and story points.</li>
                <li>Protect your account with <strong>TOTP 2FA</strong> under Settings &rarr; Security.</li>
              </ul>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <Link
                  to="/help-centre"
                  onClick={() => setHelpOpen(false)}
                  className="text-primary-600 dark:text-primary-400 font-medium hover:underline"
                >
                  Open Help Centre
                </Link>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">All Modules Live</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default WorkspaceTopBar;
