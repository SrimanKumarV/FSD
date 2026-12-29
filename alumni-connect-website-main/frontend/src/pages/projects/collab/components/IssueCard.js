import React from 'react';
import { Calendar, ArrowRightLeft } from 'lucide-react';
import { ISSUE_TYPE_META, PRIORITY_META } from '../constants/workspaceConstants';

const IssueCard = ({
  issue,
  projectKey,
  canMove = false,
  cardPrefs = { showLabels: true, showPoints: true, showDueDate: true, showAssignee: true },
  availableColumns = [],
  onOpen,
  onMoveToStatus,
  onDragStart,
  onDragEnd
}) => {
  const typeMeta = ISSUE_TYPE_META[issue.issueType] || ISSUE_TYPE_META.task;
  const prioMeta = PRIORITY_META[issue.priority] || PRIORITY_META.medium;
  const isOverdue = issue.dueDate && issue.statusCategory !== 'done' && new Date(issue.dueDate) < new Date();

  return (
    <div
      draggable={canMove}
      onDragStart={(e) => {
        if (!canMove) return;
        e.dataTransfer.setData('text/plain', issue._id);
        e.dataTransfer.effectAllowed = 'move';
        if (onDragStart) onDragStart(issue);
      }}
      onDragEnd={onDragEnd}
      className={`group rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-3 shadow-xs hover:border-primary-400 dark:hover:border-primary-500 transition-all space-y-2 ${
        canMove ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      }`}
    >
      {/* Summary click target */}
      <button
        type="button"
        onClick={() => onOpen(issue.key)}
        className="w-full text-left focus:outline-none"
      >
        <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 group-hover:text-primary-600 dark:group-hover:text-primary-400">
          {issue.summary}
        </div>
      </button>

      {/* Labels */}
      {cardPrefs.showLabels && issue.labels?.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {issue.labels.slice(0, 2).map(lbl => (
            <span key={lbl} className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {lbl}
            </span>
          ))}
          {issue.labels.length > 2 && (
            <span className="text-[10px] text-slate-400">+{issue.labels.length - 2}</span>
          )}
        </div>
      )}

      {/* Due Date */}
      {cardPrefs.showDueDate && issue.dueDate && (
        <div className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded ${
          isOverdue
            ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'
            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
        }`}>
          <Calendar className="w-3 h-3" />
          {new Date(issue.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
        </div>
      )}

      {/* Footer Metadata Row */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: typeMeta.color }}
            title={typeMeta.label}
          />
          <button
            type="button"
            onClick={() => onOpen(issue.key)}
            className="font-mono text-[11px] font-semibold text-slate-500 hover:text-primary-600 dark:hover:text-primary-400 truncate"
          >
            {issue.key}
          </button>
          <span className={`w-2 h-2 rounded-full shrink-0 ${prioMeta.dot}`} title={`Priority: ${prioMeta.label}`} />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {cardPrefs.showPoints && issue.storyPoints !== null && issue.storyPoints !== undefined && (
            <span className="min-w-[20px] h-5 px-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center">
              {issue.storyPoints}
            </span>
          )}
          {cardPrefs.showAssignee && (
            issue.assignee?.photo ? (
              <img src={issue.assignee.photo} alt={issue.assignee.name} title={issue.assignee.name} className="w-5 h-5 rounded-full object-cover" />
            ) : (
              <span
                title={issue.assignee?.name || 'Unassigned'}
                className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center"
              >
                {issue.assignee?.name?.charAt(0) || '?'}
              </span>
            )
          )}
        </div>
      </div>

      {/* Keyboard / Mobile-Accessible Status Move Control */}
      {canMove && availableColumns.length > 1 && onMoveToStatus && (
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1">
          <ArrowRightLeft className="w-3 h-3 text-slate-400 shrink-0" />
          <select
            aria-label={`Move ${issue.key} to column`}
            value={availableColumns.find(c => c.statusIds.includes(issue.status))?.statusIds[0] || issue.status}
            onChange={(e) => onMoveToStatus(issue, e.target.value)}
            className="w-full h-6 px-1 rounded bg-transparent text-[11px] text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-primary-500"
          >
            {availableColumns.map(col => (
              <option key={col.id} value={col.statusIds[0]}>
                {col.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};

export default IssueCard;
