import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Layers, Settings } from 'lucide-react';
import { PHASE_METADATA } from '../constants/workspaceConstants';

/**
 * Honest phase-aware view for upcoming modules (Phases 2–7).
 * Displays real project workflow metadata with zero fake data or placeholder charts.
 */
const WorkspacePhaseView = ({ section, project = null }) => {
  const meta = PHASE_METADATA[section] || {
    title: 'Workspace Module',
    phase: 'Upcoming Phase',
    summary: 'This module will activate in a subsequent phase of the rollout.'
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 max-w-3xl">
      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs font-semibold mb-4">
        <Layers className="w-3.5 h-3.5" />
        Scheduled for {meta.phase}
      </div>

      <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{meta.title}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{meta.summary}</p>

      {project && (
        <div className="mt-6 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Ready Configuration on {project.name} ({project.key})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(project.boardColumns || []).map((col) => (
              <span
                key={col.id}
                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                {col.name}
                {col.wipLimit ? ` (WIP ${col.wipLimit})` : ''}
              </span>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Template: <strong className="capitalize">{project.template?.replace('_', ' ')}</strong> · {project.issueTypes?.length || 0} issue types · {project.statuses?.length || 0} workflow statuses configured in MongoDB.
          </p>
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-2.5">
        <Link
          to={project ? `/project-collaboration/p/${project.key}/overview` : '/project-collaboration'}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium"
        >
          <ArrowLeft className="w-4 h-4" />
          {project ? 'Back to Project Overview' : 'Back to All Projects'}
        </Link>
        {project && (
          <Link
            to={`/project-collaboration/p/${project.key}/settings`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium"
          >
            <Settings className="w-4 h-4" />
            Project Settings
          </Link>
        )}
      </div>
    </div>
  );
};

export default WorkspacePhaseView;
