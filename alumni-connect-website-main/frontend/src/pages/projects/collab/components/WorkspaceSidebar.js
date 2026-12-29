import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import {
  WORKSPACE_NAV_ITEMS,
  PROJECT_NAV_ITEMS,
  getProjectIcon
} from '../constants/workspaceConstants';

const WorkspaceSidebar = ({
  activeProject = null,
  activeSection = 'all',
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile
}) => {
  const navigate = useNavigate();

  const handleNavigate = (path) => {
    navigate(path);
    if (onCloseMobile) onCloseMobile();
  };

  const renderNavButton = ({ id, label, icon: Icon, path, phase, isActive }) => (
    <button
      key={id}
      type="button"
      onClick={() => handleNavigate(path)}
      title={collapsed ? label : undefined}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors ${
        collapsed ? 'justify-center' : ''
      } ${
        isActive
          ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-semibold'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
      }`}
    >
      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-primary-600 dark:text-primary-400' : 'text-slate-400 dark:text-slate-500'}`} />
      {!collapsed && (
        <>
          <span className="truncate flex-1 text-left">{label}</span>
          {phase && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500">
              P{phase}
            </span>
          )}
        </>
      )}
    </button>
  );

  const ActiveProjectIcon = activeProject ? getProjectIcon(activeProject.icon) : null;

  const sidebarBody = (
    <div className="flex flex-col h-full">
      {/* Header / Active Project Identity */}
      <div className={`px-3 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2'}`}>
        {!collapsed ? (
          <div className="flex items-center gap-2.5 min-w-0">
            {activeProject && ActiveProjectIcon ? (
              <>
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: activeProject.color || '#2563eb' }}
                >
                  <ActiveProjectIcon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {activeProject.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase truncate">
                    {activeProject.key} · {activeProject.template?.replace('_', ' ')}
                  </div>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Collaboration
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Projects Workspace
                </div>
              </div>
            )}
          </div>
        ) : (
          activeProject && ActiveProjectIcon && (
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white"
              style={{ backgroundColor: activeProject.color || '#2563eb' }}
              title={`${activeProject.name} (${activeProject.key})`}
            >
              <ActiveProjectIcon className="w-4 h-4" />
            </span>
          )
        )}

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close workspace navigation"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-5" aria-label="Project collaboration navigation">
        {activeProject && (
          <div>
            {!collapsed && (
              <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Project
              </div>
            )}
            <div className="space-y-0.5">
              {PROJECT_NAV_ITEMS.map((item) =>
                renderNavButton({
                  id: item.id,
                  label: item.label,
                  icon: item.icon,
                  phase: item.phase,
                  path: `/project-collaboration/p/${activeProject.key}/${item.segment}`,
                  isActive: activeSection === item.segment
                })
              )}
            </div>
          </div>
        )}

        <div>
          {!collapsed && (
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Workspace
            </div>
          )}
          <div className="space-y-0.5">
            {WORKSPACE_NAV_ITEMS.map((item) =>
              renderNavButton({
                id: item.id,
                label: item.label,
                icon: item.icon,
                phase: item.phase,
                path: item.path,
                isActive: !activeProject && activeSection === item.id
              })
            )}
          </div>
        </div>
      </nav>

      {/* Collapse Toggle (Desktop) */}
      <div className="hidden lg:flex border-t border-slate-200 dark:border-slate-800 p-2">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          {!collapsed && <span>Collapse sidebar</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {sidebarBody}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full shadow-2xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
};

export default WorkspaceSidebar;
