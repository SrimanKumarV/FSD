const mongoose = require('mongoose');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const User = require('../models/User');
const escapeRegex = require('../utils/escapeRegex');
const { getProjectAccess, hasPermission } = require('./workspacePermissionService');
const { recordActivity } = require('./workspaceProjectService');
const { emitWorkspaceEvent } = require('../utils/workspaceRealtime');

const PRIORITIES = ['lowest', 'low', 'medium', 'high', 'highest'];

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function buildIssueFilter(projectId, query = {}, excludeEpics = true) {
  const filter = { project: projectId };
  if (excludeEpics) {
    filter.issueType = { $ne: 'epic' };
  }

  if (query.issueType && typeof query.issueType === 'string') {
    const list = query.issueType.split(',').map(t => t.trim()).filter(Boolean).slice(0, 20);
    if (list.length > 0) filter.issueType = { $in: list };
  }
  if (query.priority && typeof query.priority === 'string') {
    const list = query.priority.split(',').map(p => p.trim()).filter(p => PRIORITIES.includes(p));
    if (list.length > 0) filter.priority = { $in: list };
  }
  if (query.assignee && typeof query.assignee === 'string') {
    if (query.assignee === 'unassigned') filter.assignee = null;
    else if (mongoose.Types.ObjectId.isValid(query.assignee)) filter.assignee = query.assignee;
  }
  if (query.epic && typeof query.epic === 'string') {
    if (query.epic === 'none') filter.epic = null;
    else if (mongoose.Types.ObjectId.isValid(query.epic)) filter.epic = query.epic;
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ key: rx }, { summary: rx }, { labels: rx }];
  }
  return filter;
}

async function getBoardData(projectIdentifier, query, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const project = access.project;
  const activeSprint = project.template === 'scrum'
    ? await WorkspaceSprint.findOne({ project: project._id, status: 'active' }).lean()
    : null;

  const filter = buildIssueFilter(project._id, query, true);
  if (query.assignee === 'me') {
    filter.assignee = String(user._id || user.id);
  }

  // Scrum boards scope to active sprint unless user explicitly requests 'all'
  let sprintScope = null;
  if (query.sprintId === 'all') {
    sprintScope = 'all';
  } else if (query.sprintId && mongoose.Types.ObjectId.isValid(String(query.sprintId))) {
    filter.sprint = String(query.sprintId);
    sprintScope = String(query.sprintId);
  } else if (activeSprint) {
    filter.sprint = activeSprint._id;
    sprintScope = String(activeSprint._id);
  }

  const [issues, epics, members] = await Promise.all([
    WorkspaceIssue.find(filter)
      .select('key projectKey issueNumber summary issueType status statusCategory priority assignee reporter epic sprint labels storyPoints startDate dueDate rank version timeSpentMinutes')
      .populate('assignee', 'name photo role')
      .populate('epic', 'key summary')
      .populate('sprint', 'name status')
      .sort({ rank: 1, issueNumber: 1 })
      .limit(300)
      .lean(),
    WorkspaceIssue.find({ project: project._id, issueType: 'epic' })
      .select('key summary status statusCategory priority')
      .sort({ issueNumber: 1 })
      .limit(100)
      .lean(),
    require('../models/WorkspaceMember').find({ project: project._id })
      .populate('user', 'name photo role')
      .limit(100)
      .lean()
  ]);

  const sortedColumns = [...(project.boardColumns || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  return {
    project: {
      _id: project._id,
      name: project.name,
      key: project.key,
      template: project.template,
      color: project.color,
      statuses: project.statuses,
      issueTypes: project.issueTypes,
      boardColumns: sortedColumns,
      myRole: access.role,
      permissions: access.permissions
    },
    columns: sortedColumns,
    activeSprint,
    sprintScope,
    issues,
    epics,
    members
  };
}

async function updateBoardConfig(projectIdentifier, payload, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_settings')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can configure board columns.');
  }

  const rawCols = payload?.columns;
  if (!Array.isArray(rawCols) || rawCols.length === 0 || rawCols.length > 12) {
    throw makeHttpError(400, 'Board must contain between 1 and 12 columns.');
  }

  const validStatusIds = new Set((access.project.statuses || []).map(s => s.id));
  const seenColIds = new Set();
  const normalized = rawCols.map((col, idx) => {
    const id = String(col.id || `col_${idx}_${Date.now()}`).trim().slice(0, 40);
    if (seenColIds.has(id)) {
      throw makeHttpError(400, `Duplicate column id "${id}".`);
    }
    seenColIds.add(id);
    const name = String(col.name || '').trim().slice(0, 50);
    if (!name) throw makeHttpError(400, 'Column name is required.');
    const statusIds = Array.isArray(col.statusIds)
      ? col.statusIds.map(s => String(s).trim()).filter(s => validStatusIds.has(s))
      : [];
    if (statusIds.length === 0) {
      throw makeHttpError(400, `Column "${name}" must map to at least one valid status.`);
    }
    let wipLimit = null;
    if (col.wipLimit !== null && col.wipLimit !== undefined && col.wipLimit !== '') {
      const n = Number(col.wipLimit);
      if (!Number.isInteger(n) || n < 1 || n > 500) {
        throw makeHttpError(400, `WIP limit for "${name}" must be an integer between 1 and 500.`);
      }
      wipLimit = n;
    }
    const statusCategory = ['todo', 'in_progress', 'done'].includes(col.statusCategory)
      ? col.statusCategory
      : (access.project.statuses.find(s => s.id === statusIds[0])?.category || 'todo');
    return { id, name, statusIds, statusCategory, wipLimit, order: idx };
  });

  const updated = await WorkspaceProject.findByIdAndUpdate(
    access.project._id,
    { $set: { boardColumns: normalized } },
    { returnDocument: 'after', runValidators: true }
  ).lean();

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'board.configured',
    entityType: 'project',
    entityId: access.project._id,
    summary: `updated board columns (${normalized.map(c => c.name).join(', ')})`
  });

  emitWorkspaceEvent(access.project._id, 'board:updated', { reason: 'columns_configured' });
  return { columns: updated.boardColumns };
}

/**
 * Atomic move/reorder on Kanban/Scrum board or Backlog with workflow RBAC & optimistic locking.
 */
async function moveBoardIssue(projectIdentifier, payload, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const issueId = String(payload?.issueId || '');
  if (!issueId) throw makeHttpError(400, 'issueId is required.');

  const issue = mongoose.Types.ObjectId.isValid(issueId)
    ? await WorkspaceIssue.findOne({ _id: issueId, project: access.project._id })
    : await WorkspaceIssue.findOne({ key: issueId.toUpperCase(), project: access.project._id });

  if (!issue) throw makeHttpError(404, 'Issue not found in this project.');

  const userId = String(user._id || user.id);
  const isReporter = String(issue.reporter) === userId;
  if (!hasPermission(access, 'edit_issue', { isReporter })) {
    throw makeHttpError(403, 'You do not have permission to move this issue.');
  }

  if (payload.expectedVersion !== undefined && Number(payload.expectedVersion) !== issue.version) {
    throw makeHttpError(409, 'This issue was updated concurrently. Board refreshed.');
  }

  const changed = [];
  if (payload.toStatus && payload.toStatus !== issue.status) {
    const targetMeta = (access.project.statuses || []).find(s => s.id === payload.toStatus);
    if (!targetMeta) throw makeHttpError(400, `Status "${payload.toStatus}" does not exist.`);

    const wf = await WorkspaceWorkflow.findOne({ project: access.project._id, isDefault: true }).lean();
    if (wf?.transitions?.length > 0) {
      const rule = wf.transitions.find(t => t.from === issue.status && t.to === payload.toStatus);
      if (!rule) {
        throw makeHttpError(400, `Workflow does not allow moving from "${issue.status}" to "${payload.toStatus}".`);
      }
      if (!access.isPlatformAdmin && Array.isArray(rule.allowedRoles) && !rule.allowedRoles.includes(access.role)) {
        throw makeHttpError(403, `Role "${access.role}" cannot transition from "${issue.status}" to "${payload.toStatus}".`);
      }
      if (rule.requireComment && (!payload.comment || !String(payload.comment).trim())) {
        throw makeHttpError(400, 'A comment is required for this status transition.');
      }
    }

    const fromStatus = issue.status;
    issue.status = targetMeta.id;
    issue.statusCategory = targetMeta.category;
    if (targetMeta.category === 'done') {
      issue.resolution = issue.resolution || 'Done';
      issue.resolvedAt = new Date();
    } else {
      issue.resolution = null;
      issue.resolvedAt = null;
    }
    issue.transitionHistory.push({
      fromStatus,
      toStatus: targetMeta.id,
      changedBy: userId,
      comment: typeof payload.comment === 'string' ? payload.comment.trim().slice(0, 1000) : 'Moved on board',
      changedAt: new Date()
    });
    changed.push(`status:${targetMeta.id}`);
  }

  if (payload.targetSprintId !== undefined) {
    if (payload.targetSprintId === null || payload.targetSprintId === '' || payload.targetSprintId === 'backlog') {
      if (issue.sprint !== null) {
        issue.sprint = null;
        changed.push('sprint:backlog');
      }
    } else {
      if (!mongoose.Types.ObjectId.isValid(String(payload.targetSprintId))) {
        throw makeHttpError(400, 'Invalid targetSprintId.');
      }
      const sp = await WorkspaceSprint.findOne({ _id: String(payload.targetSprintId), project: access.project._id }).select('_id name').lean();
      if (!sp) throw makeHttpError(404, 'Target sprint not found in this project.');
      if (String(issue.sprint || '') !== String(sp._id)) {
        issue.sprint = sp._id;
        changed.push(`sprint:${sp.name}`);
      }
    }
  }

  if (Array.isArray(payload.orderedIssueIds) && payload.orderedIssueIds.length > 0) {
    const validIds = payload.orderedIssueIds
      .map(id => String(id))
      .filter(id => mongoose.Types.ObjectId.isValid(id))
      .slice(0, 200);
    if (validIds.length > 0) {
      const ops = validIds.map((id, idx) => ({
        updateOne: {
          filter: { _id: id, project: access.project._id },
          update: { $set: { rank: idx } }
        }
      }));
      await WorkspaceIssue.bulkWrite(ops);
      const myRank = validIds.indexOf(String(issue._id));
      if (myRank >= 0) issue.rank = myRank;
    }
  } else if (typeof payload.newRank === 'number' && Number.isFinite(payload.newRank)) {
    issue.rank = payload.newRank;
  }

  issue.version = (issue.version || 1) + 1;
  await issue.save();

  if (changed.length > 0) {
    await recordActivity({
      projectId: access.project._id,
      issueId: issue._id,
      actorId: userId,
      action: 'board.issue_moved',
      entityType: 'issue',
      entityId: issue._id,
      summary: `moved ${issue.key} (${changed.join(', ')})`
    });
    emitWorkspaceEvent(access.project._id, 'board:updated', { issueId: String(issue._id), issueKey: issue.key, changed });
    if (changed.some(c => c.startsWith('status:'))) {
      emitWorkspaceEvent(access.project._id, 'issue:statusChanged', { issueId: String(issue._id), issueKey: issue.key, toStatus: issue.status });
    }
  }

  const populated = await WorkspaceIssue.findById(issue._id)
    .select('key projectKey issueNumber summary issueType status statusCategory priority assignee epic sprint labels storyPoints startDate dueDate rank version timeSpentMinutes')
    .populate('assignee', 'name photo role')
    .populate('epic', 'key summary')
    .populate('sprint', 'name status')
    .lean();

  return { issue: populated };
}

async function getBacklogData(projectIdentifier, query, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const project = access.project;
  const filter = buildIssueFilter(project._id, query, true);
  if (query.assignee === 'me') filter.assignee = String(user._id || user.id);

  const [sprints, issues, epics, allEpicStats, members] = await Promise.all([
    WorkspaceSprint.find({ project: project._id, status: { $in: ['active', 'planned'] } })
      .sort({ status: 1, startDate: 1, createdAt: 1 })
      .lean(),
    WorkspaceIssue.find(filter)
      .select('key projectKey issueNumber summary issueType status statusCategory priority assignee epic sprint labels storyPoints startDate dueDate rank version')
      .populate('assignee', 'name photo role')
      .populate('epic', 'key summary')
      .sort({ rank: 1, issueNumber: 1 })
      .limit(500)
      .lean(),
    WorkspaceIssue.find({ project: project._id, issueType: 'epic' })
      .select('key summary status statusCategory priority startDate dueDate assignee')
      .populate('assignee', 'name photo')
      .sort({ issueNumber: 1 })
      .limit(100)
      .lean(),
    WorkspaceIssue.aggregate([
      { $match: { project: project._id, epic: { $ne: null } } },
      {
        $group: {
          _id: '$epic',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
          totalPoints: { $sum: { $ifNull: ['$storyPoints', 0] } }
        }
      }
    ]),
    require('../models/WorkspaceMember').find({ project: project._id })
      .populate('user', 'name photo role')
      .limit(100)
      .lean()
  ]);

  const epicStatMap = new Map(allEpicStats.map(s => [String(s._id), s]));
  const enrichedEpics = epics.map(ep => {
    const st = epicStatMap.get(String(ep._id)) || { total: 0, completed: 0, totalPoints: 0 };
    return {
      ...ep,
      totalIssues: st.total,
      completedIssues: st.completed,
      totalPoints: st.totalPoints,
      progressPercent: st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0
    };
  });

  const sprintIdSet = new Set(sprints.map(s => String(s._id)));
  const sprintBuckets = sprints.map(sp => {
    const spIssues = issues.filter(i => String(i.sprint || '') === String(sp._id));
    const committedPoints = spIssues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
    const completedPoints = spIssues
      .filter(i => i.statusCategory === 'done')
      .reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
    return {
      ...sp,
      issues: spIssues,
      issueCount: spIssues.length,
      committedPoints,
      completedPoints
    };
  });

  const backlogIssues = issues.filter(i => !i.sprint || !sprintIdSet.has(String(i.sprint)));

  return {
    project: {
      _id: project._id,
      name: project.name,
      key: project.key,
      template: project.template,
      color: project.color,
      statuses: project.statuses,
      issueTypes: project.issueTypes,
      myRole: access.role,
      permissions: access.permissions
    },
    sprints: sprintBuckets,
    backlog: backlogIssues,
    epics: enrichedEpics,
    members
  };
}

async function reorderBacklogIssues(projectIdentifier, payload, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'edit_issue')) {
    throw makeHttpError(403, 'You do not have permission to reorder issues.');
  }

  const orderedIds = Array.isArray(payload?.orderedIssueIds)
    ? payload.orderedIssueIds.map(String).filter(id => mongoose.Types.ObjectId.isValid(id)).slice(0, 300)
    : [];

  if (orderedIds.length === 0) {
    throw makeHttpError(400, 'orderedIssueIds must be a non-empty array.');
  }

  let sprintUpdate;
  if (payload.sprintId !== undefined) {
    if (payload.sprintId === null || payload.sprintId === '' || payload.sprintId === 'backlog') {
      sprintUpdate = null;
    } else if (mongoose.Types.ObjectId.isValid(String(payload.sprintId))) {
      const exists = await WorkspaceSprint.exists({ _id: String(payload.sprintId), project: access.project._id });
      if (!exists) throw makeHttpError(404, 'Sprint not found in this project.');
      sprintUpdate = new mongoose.Types.ObjectId(String(payload.sprintId));
    } else {
      throw makeHttpError(400, 'Invalid sprintId.');
    }
  }

  const ops = orderedIds.map((id, idx) => {
    const $set = { rank: idx };
    if (sprintUpdate !== undefined) $set.sprint = sprintUpdate;
    return {
      updateOne: {
        filter: { _id: id, project: access.project._id },
        update: { $set }
      }
    };
  });

  await WorkspaceIssue.bulkWrite(ops);
  return { updated: orderedIds.length };
}

async function bulkUpdateBacklogIssues(projectIdentifier, payload, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'edit_issue')) {
    throw makeHttpError(403, 'You do not have permission to bulk edit issues.');
  }

  const issueIds = Array.isArray(payload?.issueIds)
    ? payload.issueIds.map(String).filter(id => mongoose.Types.ObjectId.isValid(id)).slice(0, 100)
    : [];
  if (issueIds.length === 0) {
    throw makeHttpError(400, 'Select at least one issue to update.');
  }

  const updates = payload?.updates || {};
  const $set = {};

  if (updates.priority !== undefined) {
    if (!PRIORITIES.includes(updates.priority)) throw makeHttpError(400, 'Invalid priority.');
    $set.priority = updates.priority;
  }
  if (updates.assignee !== undefined) {
    if (!hasPermission(access, 'assign_issue')) {
      throw makeHttpError(403, 'You do not have permission to reassign issues.');
    }
    if (updates.assignee === null || updates.assignee === '') {
      $set.assignee = null;
    } else if (mongoose.Types.ObjectId.isValid(String(updates.assignee))) {
      const exists = await User.exists({ _id: String(updates.assignee) });
      if (!exists) throw makeHttpError(400, 'Assignee not found.');
      $set.assignee = updates.assignee;
    } else {
      throw makeHttpError(400, 'Invalid assignee ID.');
    }
  }
  if (updates.sprint !== undefined) {
    if (updates.sprint === null || updates.sprint === '' || updates.sprint === 'backlog') {
      $set.sprint = null;
    } else if (mongoose.Types.ObjectId.isValid(String(updates.sprint))) {
      const exists = await WorkspaceSprint.exists({ _id: String(updates.sprint), project: access.project._id });
      if (!exists) throw makeHttpError(404, 'Sprint not found in this project.');
      $set.sprint = updates.sprint;
    } else {
      throw makeHttpError(400, 'Invalid sprint ID.');
    }
  }
  if (updates.epic !== undefined) {
    if (updates.epic === null || updates.epic === '') {
      $set.epic = null;
    } else if (mongoose.Types.ObjectId.isValid(String(updates.epic))) {
      const epicDoc = await WorkspaceIssue.findOne({ _id: String(updates.epic), project: access.project._id, issueType: 'epic' }).select('_id').lean();
      if (!epicDoc) throw makeHttpError(400, 'Epic not found in this project.');
      $set.epic = epicDoc._id;
    } else {
      throw makeHttpError(400, 'Invalid epic ID.');
    }
  }
  if (updates.status !== undefined) {
    const statusMeta = (access.project.statuses || []).find(s => s.id === updates.status);
    if (!statusMeta) throw makeHttpError(400, 'Invalid status.');
    $set.status = statusMeta.id;
    $set.statusCategory = statusMeta.category;
    $set.resolvedAt = statusMeta.category === 'done' ? new Date() : null;
    $set.resolution = statusMeta.category === 'done' ? 'Done' : null;
  }

  if (Object.keys($set).length === 0) {
    throw makeHttpError(400, 'No valid update fields supplied.');
  }

  const res = await WorkspaceIssue.updateMany(
    { _id: { $in: issueIds }, project: access.project._id },
    { $set, $inc: { version: 1 } }
  );

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'backlog.bulk_updated',
    entityType: 'issue',
    summary: `bulk-updated ${res.modifiedCount} issue(s) (${Object.keys($set).join(', ')})`
  });

  return { modifiedCount: res.modifiedCount };
}

module.exports = {
  getBoardData,
  updateBoardConfig,
  moveBoardIssue,
  getBacklogData,
  reorderBacklogIssues,
  bulkUpdateBacklogIssues
};
