const mongoose = require('mongoose');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { getProjectAccess, hasPermission } = require('./workspacePermissionService');
const { recordActivity } = require('./workspaceProjectService');
const { emitWorkspaceEvent } = require('../utils/workspaceRealtime');
const issueService = require('./workspaceIssueService');

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function parseDateOrNull(val, label = 'Date') {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) throw makeHttpError(400, `${label} is invalid.`);
  return d;
}

async function computeSprintView(sprintDoc) {
  const sp = typeof sprintDoc.toObject === 'function' ? sprintDoc.toObject() : sprintDoc;
  if (sp.status === 'completed' && sp.completedSummary) {
    const cs = sp.completedSummary;
    const total = cs.totalIssues || 0;
    return {
      ...sp,
      issues: [],
      metrics: {
        totalIssues: total,
        completedIssues: cs.completedIssues || 0,
        unfinishedIssues: cs.unfinishedIssues || 0,
        addedAfterStart: cs.addedAfterStart || 0,
        removedAfterStart: cs.removedAfterStart || 0,
        committedPoints: cs.committedPoints ?? sp.committedPoints ?? 0,
        completedPoints: cs.completedPoints ?? sp.completedPoints ?? 0,
        remainingPoints: Math.max(0, (cs.committedPoints || 0) - (cs.completedPoints || 0)),
        progressPercent: total > 0 ? Math.round(((cs.completedIssues || 0) / total) * 100) : 0
      }
    };
  }

  const issues = await WorkspaceIssue.find({ project: sp.project, sprint: sp._id })
    .select('key summary issueType status statusCategory priority assignee storyPoints dueDate rank version')
    .populate('assignee', 'name photo')
    .sort({ rank: 1, issueNumber: 1 })
    .lean();

  const totalIssues = issues.length;
  const completedIssues = issues.filter(i => i.statusCategory === 'done').length;
  const unfinishedIssues = totalIssues - completedIssues;
  const currentPoints = issues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
  const completedPoints = issues.filter(i => i.statusCategory === 'done').reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
  const committedPoints = sp.status === 'active' ? (sp.committedPoints || currentPoints) : currentPoints;
  const initialSet = new Set((sp.initialIssueIds || []).map(String));
  const currentSet = new Set(issues.map(i => String(i._id)));

  const addedAfterStart = sp.status === 'active'
    ? issues.filter(i => !initialSet.has(String(i._id))).length
    : 0;
  const removedAfterStart = sp.status === 'active'
    ? [...initialSet].filter(id => !currentSet.has(id)).length
    : 0;

  return {
    ...sp,
    issues,
    metrics: {
      totalIssues,
      completedIssues,
      unfinishedIssues,
      addedAfterStart,
      removedAfterStart,
      committedPoints,
      completedPoints,
      remainingPoints: Math.max(0, currentPoints - completedPoints),
      progressPercent: totalIssues > 0 ? Math.round((completedIssues / totalIssues) * 100) : 0
    }
  };
}

async function listSprints(projectIdentifier, statusFilter, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const filter = { project: access.project._id };
  if (statusFilter && ['planned', 'active', 'completed'].includes(statusFilter)) {
    filter.status = statusFilter;
  }

  const sprints = await WorkspaceSprint.find(filter)
    .populate('createdBy', 'name photo')
    .sort({ status: 1, startDate: -1, createdAt: -1 })
    .limit(100)
    .lean();

  const enriched = await Promise.all(sprints.map(computeSprintView));
  return { sprints: enriched, permissions: access.permissions, project: { _id: access.project._id, key: access.project.key, name: access.project.name } };
}

async function getSprintDetail(sprintId, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId).populate('createdBy', 'name photo').lean();
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  return { sprint: await computeSprintView(sprint), permissions: access.permissions };
}

async function createSprint(payload, user) {
  const projectIdentifier = payload?.projectId || payload?.projectKey;
  if (!projectIdentifier) throw makeHttpError(400, 'Project is required.');
  const access = await getProjectAccess(String(projectIdentifier), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can create sprints.');
  }

  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (name.length < 2 || name.length > 120) {
    throw makeHttpError(400, 'Sprint name must be between 2 and 120 characters.');
  }
  const goal = typeof payload.goal === 'string' ? payload.goal.trim().slice(0, 1000) : '';
  const startDate = parseDateOrNull(payload.startDate, 'Start date') ?? null;
  const endDate = parseDateOrNull(payload.endDate, 'End date') ?? null;
  if (startDate && endDate && endDate <= startDate) {
    throw makeHttpError(400, 'Sprint end date must be after start date.');
  }

  const sprint = await WorkspaceSprint.create({
    project: access.project._id,
    name,
    goal,
    status: 'planned',
    startDate,
    endDate,
    createdBy: user._id || user.id
  });

  if (Array.isArray(payload.plannedIssueIds) && payload.plannedIssueIds.length > 0) {
    const validIds = payload.plannedIssueIds
      .map(String)
      .filter(id => mongoose.Types.ObjectId.isValid(id))
      .slice(0, 100);
    if (validIds.length > 0) {
      await WorkspaceIssue.updateMany(
        { _id: { $in: validIds }, project: access.project._id, issueType: { $ne: 'epic' } },
        { $set: { sprint: sprint._id } }
      );
    }
  }

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'sprint.created',
    entityType: 'sprint',
    entityId: sprint._id,
    summary: `created sprint "${sprint.name}"`
  });

  emitWorkspaceEvent(access.project._id, 'sprint:created', { sprintId: String(sprint._id), name: sprint.name });
  return { sprint: await computeSprintView(sprint) };
}

async function updateSprint(sprintId, payload, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId);
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'You do not have permission to edit sprints.');
  }
  if (sprint.status === 'completed') {
    throw makeHttpError(400, 'Completed sprints are archived history and cannot be modified.');
  }

  if (typeof payload.name === 'string') {
    const t = payload.name.trim();
    if (t.length < 2 || t.length > 120) throw makeHttpError(400, 'Sprint name must be between 2 and 120 characters.');
    sprint.name = t;
  }
  if (typeof payload.goal === 'string') {
    sprint.goal = payload.goal.trim().slice(0, 1000);
  }
  if (payload.startDate !== undefined) sprint.startDate = parseDateOrNull(payload.startDate, 'Start date');
  if (payload.endDate !== undefined) sprint.endDate = parseDateOrNull(payload.endDate, 'End date');
  if (sprint.startDate && sprint.endDate && sprint.endDate <= sprint.startDate) {
    throw makeHttpError(400, 'Sprint end date must be after start date.');
  }

  await sprint.save();
  await recordActivity({
    projectId: sprint.project,
    actorId: user._id || user.id,
    action: 'sprint.updated',
    entityType: 'sprint',
    entityId: sprint._id,
    summary: `updated sprint "${sprint.name}"`
  });

  return { sprint: await computeSprintView(sprint) };
}

async function startSprint(sprintId, payload, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId);
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can start sprints.');
  }
  if (sprint.status !== 'planned') {
    throw makeHttpError(400, `Only a planned sprint can be started (current status: ${sprint.status}).`);
  }

  const existingActive = await WorkspaceSprint.findOne({ project: sprint.project, status: 'active' }).select('name').lean();
  if (existingActive) {
    throw makeHttpError(409, `Another sprint ("${existingActive.name}") is already active. Complete it before starting a new sprint.`);
  }

  if (payload?.startDate !== undefined) sprint.startDate = parseDateOrNull(payload.startDate, 'Start date');
  if (payload?.endDate !== undefined) sprint.endDate = parseDateOrNull(payload.endDate, 'End date');
  if (typeof payload?.goal === 'string') sprint.goal = payload.goal.trim().slice(0, 1000);
  if (typeof payload?.name === 'string' && payload.name.trim().length >= 2) sprint.name = payload.name.trim().slice(0, 120);

  if (!sprint.startDate || !sprint.endDate) {
    throw makeHttpError(400, 'Start date and end date are required to start a sprint.');
  }
  if (sprint.endDate <= sprint.startDate) {
    throw makeHttpError(400, 'Sprint end date must be after start date.');
  }

  const plannedIssues = await WorkspaceIssue.find({ project: sprint.project, sprint: sprint._id }).select('_id storyPoints').lean();
  sprint.initialIssueIds = plannedIssues.map(i => i._id);
  sprint.committedPoints = plannedIssues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
  sprint.status = 'active';
  sprint.startedAt = new Date();
  await sprint.save();

  await recordActivity({
    projectId: sprint.project,
    actorId: user._id || user.id,
    action: 'sprint.started',
    entityType: 'sprint',
    entityId: sprint._id,
    summary: `started sprint "${sprint.name}" (${plannedIssues.length} issues, ${sprint.committedPoints} pts)`
  });

  emitWorkspaceEvent(sprint.project, 'sprint:started', { sprintId: String(sprint._id), name: sprint.name });
  return { sprint: await computeSprintView(sprint) };
}

async function completeSprint(sprintId, payload, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId);
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can complete sprints.');
  }
  if (sprint.status !== 'active') {
    throw makeHttpError(400, 'Only an active sprint can be completed.');
  }

  const moveTarget = payload?.moveUnfinishedTo || 'backlog';
  let destinationSprint = null;
  if (moveTarget !== 'backlog') {
    if (!mongoose.Types.ObjectId.isValid(String(moveTarget))) {
      throw makeHttpError(400, 'Invalid destination sprint for unfinished issues.');
    }
    destinationSprint = await WorkspaceSprint.findOne({
      _id: String(moveTarget),
      project: sprint.project,
      status: 'planned'
    });
    if (!destinationSprint) {
      throw makeHttpError(400, 'Destination must be a planned sprint in the same project.');
    }
  }

  const issues = await WorkspaceIssue.find({ project: sprint.project, sprint: sprint._id })
    .select('_id key statusCategory storyPoints')
    .lean();

  const completed = issues.filter(i => i.statusCategory === 'done');
  const unfinished = issues.filter(i => i.statusCategory !== 'done');
  const initialSet = new Set((sprint.initialIssueIds || []).map(String));
  const currentSet = new Set(issues.map(i => String(i._id)));

  const completedPoints = completed.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
  const committedPoints = sprint.committedPoints || issues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);

  if (unfinished.length > 0) {
    await WorkspaceIssue.updateMany(
      { _id: { $in: unfinished.map(u => u._id) }, project: sprint.project },
      { $set: { sprint: destinationSprint ? destinationSprint._id : null }, $inc: { version: 1 } }
    );
  }

  sprint.status = 'completed';
  sprint.completedAt = new Date();
  sprint.completedPoints = completedPoints;
  sprint.completedSummary = {
    totalIssues: issues.length,
    completedIssues: completed.length,
    unfinishedIssues: unfinished.length,
    addedAfterStart: issues.filter(i => !initialSet.has(String(i._id))).length,
    removedAfterStart: [...initialSet].filter(id => !currentSet.has(id)).length,
    committedPoints,
    completedPoints,
    movedTo: destinationSprint ? destinationSprint.name : 'backlog',
    movedToSprintId: destinationSprint ? destinationSprint._id : null,
    allIssueIds: issues.map(i => i._id),
    completedIssueKeys: completed.map(i => i.key),
    unfinishedIssueKeys: unfinished.map(i => i.key)
  };
  await sprint.save();

  await recordActivity({
    projectId: sprint.project,
    actorId: user._id || user.id,
    action: 'sprint.completed',
    entityType: 'sprint',
    entityId: sprint._id,
    summary: `completed sprint "${sprint.name}" (${completed.length}/${issues.length} done; ${unfinished.length} moved to ${sprint.completedSummary.movedTo})`
  });

  emitWorkspaceEvent(sprint.project, 'sprint:completed', { sprintId: String(sprint._id), name: sprint.name });
  await require('./workspaceAutomationService').evaluateAutomationTrigger({
    projectId: sprint.project,
    trigger: 'sprint_completed',
    sprint,
    actorUser: user,
    depth: 0
  }).catch(() => {});
  return { sprint: await computeSprintView(sprint) };
}

async function reopenSprint(sprintId, payload, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId);
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can reopen completed sprints.');
  }
  if (sprint.status !== 'completed') {
    throw makeHttpError(400, `Only a completed sprint can be marked as incomplete (current status: ${sprint.status}).`);
  }

  const targetStatus = payload?.targetStatus === 'active' ? 'active' : 'planned';
  if (targetStatus === 'active') {
    const existingActive = await WorkspaceSprint.findOne({ project: sprint.project, status: 'active' }).select('name').lean();
    if (existingActive) {
      throw makeHttpError(409, `Another sprint ("${existingActive.name}") is already active. Reopen as Planned instead or complete the active sprint first.`);
    }
    if (!sprint.startDate || !sprint.endDate) {
      throw makeHttpError(400, 'Sprint needs valid start and end dates to reopen as Active. Reopen as Planned to set dates first.');
    }
  }

  const restoreIssues = payload?.restoreIssues !== false;
  const summary = sprint.completedSummary || null;
  const allKeys = [
    ...new Set([
      ...(summary?.completedIssueKeys || []),
      ...(summary?.unfinishedIssueKeys || [])
    ])
  ];
  const allIds = [
    ...new Set([
      ...(summary?.allIssueIds || []).map(String),
      ...(sprint.initialIssueIds || []).map(String)
    ])
  ].filter(id => mongoose.Types.ObjectId.isValid(id));

  let destinationSprintId = summary?.movedToSprintId || null;
  // Backward-compatibility for sprints completed before movedToSprintId was stored
  if (!destinationSprintId && summary?.movedTo && summary.movedTo !== 'backlog') {
    const legacyDest = await WorkspaceSprint.findOne({
      project: sprint.project,
      name: summary.movedTo,
      status: 'planned',
      _id: { $ne: sprint._id }
    }).select('_id').lean();
    if (legacyDest) destinationSprintId = legacyDest._id;
  }

  let restoredCount = 0;
  if (restoreIssues && (allKeys.length > 0 || allIds.length > 0)) {
    const allowedSources = [null];
    if (destinationSprintId) {
      allowedSources.push(destinationSprintId);
    }

    const matchClauses = [];
    if (allKeys.length > 0) matchClauses.push({ key: { $in: allKeys } });
    if (allIds.length > 0) matchClauses.push({ _id: { $in: allIds } });

    const res = await WorkspaceIssue.updateMany(
      {
        project: sprint.project,
        sprint: { $in: allowedSources },
        $or: matchClauses
      },
      { $set: { sprint: sprint._id }, $inc: { version: 1 } }
    );
    restoredCount = res.modifiedCount || 0;

    // Keep destination planned sprint metrics accurate after rolling back unfinished work
    if (destinationSprintId && restoredCount > 0) {
      const destIssues = await WorkspaceIssue.find({ project: sprint.project, sprint: destinationSprintId })
        .select('storyPoints')
        .lean();
      const destPoints = destIssues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
      await WorkspaceSprint.updateOne(
        { _id: destinationSprintId },
        { $set: { committedPoints: destPoints } }
      );
    }
  }

  // Recompute sprint totals & story points from actual issues now attached to this sprint
  const currentIssues = await WorkspaceIssue.find({ project: sprint.project, sprint: sprint._id })
    .select('_id statusCategory storyPoints')
    .lean();
  const recomputedCommittedPoints = currentIssues.reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);
  const recomputedCompletedPoints = currentIssues
    .filter(i => i.statusCategory === 'done')
    .reduce((acc, i) => acc + (Number(i.storyPoints) || 0), 0);

  sprint.status = targetStatus;
  sprint.completedAt = null;
  sprint.completedSummary = null;
  sprint.committedPoints = recomputedCommittedPoints;
  sprint.completedPoints = recomputedCompletedPoints;
  if ((!sprint.initialIssueIds || sprint.initialIssueIds.length === 0) && currentIssues.length > 0) {
    sprint.initialIssueIds = currentIssues.map(i => i._id);
  }
  if (targetStatus === 'planned') {
    sprint.startedAt = null;
  }
  await sprint.save();

  await recordActivity({
    projectId: sprint.project,
    actorId: user._id || user.id,
    action: 'sprint.reopened',
    entityType: 'sprint',
    entityId: sprint._id,
    summary: `marked sprint "${sprint.name}" as incomplete (reopened as ${targetStatus}${restoredCount > 0 ? `, restored ${restoredCount} issue(s)` : ''})`
  });

  emitWorkspaceEvent(
    sprint.project,
    targetStatus === 'active' ? 'sprint:started' : 'sprint:created',
    { sprintId: String(sprint._id), name: sprint.name, reopened: true }
  );

  return { sprint: await computeSprintView(sprint), restoredIssues: restoredCount };
}

async function deleteSprint(sprintId, user) {
  if (!mongoose.Types.ObjectId.isValid(String(sprintId))) throw makeHttpError(400, 'Invalid sprint ID.');
  const sprint = await WorkspaceSprint.findById(sprintId);
  if (!sprint) throw makeHttpError(404, 'Sprint not found.');
  const access = await getProjectAccess(String(sprint.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_sprint')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can delete sprints.');
  }
  if (sprint.status !== 'planned') {
    throw makeHttpError(400, 'Only empty planned sprints can be deleted. Active or completed sprints must be preserved.');
  }

  const issueCount = await WorkspaceIssue.countDocuments({ project: sprint.project, sprint: sprint._id });
  if (issueCount > 0) {
    throw makeHttpError(400, `Cannot delete sprint "${sprint.name}" because it contains ${issueCount} issue(s). Move them to the backlog first.`);
  }

  await WorkspaceSprint.deleteOne({ _id: sprint._id });
  await recordActivity({
    projectId: sprint.project,
    actorId: user._id || user.id,
    action: 'sprint.deleted',
    entityType: 'sprint',
    summary: `deleted empty sprint "${sprint.name}"`
  });

  return { deleted: true };
}

// ── Epics Service ─────────────────────────────────────────────────────────────
async function listEpics(projectIdentifier, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const [epics, childIssues] = await Promise.all([
    WorkspaceIssue.find({ project: access.project._id, issueType: 'epic' })
      .select('key summary description status statusCategory priority assignee reporter startDate dueDate labels storyPoints createdAt updatedAt')
      .populate('assignee', 'name photo')
      .populate('reporter', 'name photo')
      .sort({ issueNumber: -1 })
      .limit(100)
      .lean(),
    WorkspaceIssue.find({ project: access.project._id, epic: { $ne: null } })
      .select('key summary issueType status statusCategory priority assignee epic storyPoints dueDate')
      .populate('assignee', 'name photo')
      .sort({ issueNumber: 1 })
      .limit(500)
      .lean()
  ]);

  const byEpic = new Map();
  for (const ch of childIssues) {
    const k = String(ch.epic);
    if (!byEpic.has(k)) byEpic.set(k, []);
    byEpic.get(k).push(ch);
  }

  const enriched = epics.map(ep => {
    const children = byEpic.get(String(ep._id)) || [];
    const total = children.length;
    const completed = children.filter(c => c.statusCategory === 'done').length;
    const inProgress = children.filter(c => c.statusCategory === 'in_progress').length;
    const todo = total - completed - inProgress;
    const totalPoints = children.reduce((acc, c) => acc + (Number(c.storyPoints) || 0), 0);
    const completedPoints = children.filter(c => c.statusCategory === 'done').reduce((acc, c) => acc + (Number(c.storyPoints) || 0), 0);
    return {
      ...ep,
      children,
      metrics: {
        totalIssues: total,
        completedIssues: completed,
        inProgressIssues: inProgress,
        todoIssues: todo,
        remainingIssues: total - completed,
        totalPoints,
        completedPoints,
        progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0
      }
    };
  });

  return { epics: enriched, permissions: access.permissions };
}

async function createEpic(payload, user) {
  const projectIdentifier = payload?.projectId || payload?.projectKey;
  if (!projectIdentifier) throw makeHttpError(400, 'Project is required.');
  const access = await getProjectAccess(String(projectIdentifier), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_epic')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can create epics.');
  }
  const epic = await issueService.createIssue({ ...payload, projectId: String(access.project._id), issueType: 'epic' }, user);
  return { epic };
}

async function linkIssuesToEpic(epicIdentifier, issueIds, user) {
  const { issue: epic, access } = await issueService.getAuthorizedIssue(epicIdentifier, user);
  if (epic.issueType !== 'epic') throw makeHttpError(400, 'Target issue is not an Epic.');
  if (!hasPermission(access, 'manage_epic')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can manage epic stories.');
  }

  const ids = (Array.isArray(issueIds) ? issueIds : [issueIds])
    .map(String)
    .filter(id => mongoose.Types.ObjectId.isValid(id))
    .slice(0, 100);
  if (ids.length === 0) throw makeHttpError(400, 'Select at least one issue to link.');

  const res = await WorkspaceIssue.updateMany(
    { _id: { $in: ids }, project: access.project._id, issueType: { $ne: 'epic' } },
    { $set: { epic: epic._id }, $inc: { version: 1 } }
  );

  await recordActivity({
    projectId: access.project._id,
    issueId: epic._id,
    actorId: user._id || user.id,
    action: 'epic.issues_linked',
    entityType: 'epic',
    entityId: epic._id,
    summary: `linked ${res.modifiedCount} issue(s) to epic ${epic.key}`
  });

  return { modifiedCount: res.modifiedCount };
}

async function unlinkIssueFromEpic(epicIdentifier, childIssueId, user) {
  const { issue: epic, access } = await issueService.getAuthorizedIssue(epicIdentifier, user);
  if (!hasPermission(access, 'manage_epic')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can manage epic stories.');
  }
  if (!mongoose.Types.ObjectId.isValid(String(childIssueId))) {
    throw makeHttpError(400, 'Invalid issue ID.');
  }
  await WorkspaceIssue.updateOne(
    { _id: String(childIssueId), project: access.project._id, epic: epic._id },
    { $set: { epic: null }, $inc: { version: 1 } }
  );
  return { unlinked: true };
}

module.exports = {
  listSprints,
  getSprintDetail,
  createSprint,
  updateSprint,
  startSprint,
  completeSprint,
  reopenSprint,
  deleteSprint,
  listEpics,
  createEpic,
  linkIssuesToEpic,
  unlinkIssueFromEpic
};
