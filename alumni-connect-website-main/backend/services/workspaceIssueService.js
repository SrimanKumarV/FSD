const mongoose = require('mongoose');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceComment = require('../models/WorkspaceComment');
const User = require('../models/User');
const escapeRegex = require('../utils/escapeRegex');
const { getProjectAccess, hasPermission, getAccessibleProjectIds } = require('./workspacePermissionService');
const { recordActivity } = require('./workspaceProjectService');
const {
  emitWorkspaceEvent,
  emitWorkspaceUserEvent,
  resolveMentionedMembers,
  safeDispatchWorkspaceNotification
} = require('../utils/workspaceRealtime');

const PRIORITIES = ['lowest', 'low', 'medium', 'high', 'highest'];
const LINK_TYPES = ['blocks', 'is_blocked_by', 'relates_to', 'duplicates', 'is_duplicated_by'];
const INVERSE_LINK_TYPE = {
  blocks: 'is_blocked_by',
  is_blocked_by: 'blocks',
  duplicates: 'is_duplicated_by',
  is_duplicated_by: 'duplicates',
  relates_to: 'relates_to'
};
const SORT_ALLOWLIST = {
  createdAt: { createdAt: -1 },
  createdAt_asc: { createdAt: 1 },
  updatedAt: { updatedAt: -1 },
  dueDate: { dueDate: 1, createdAt: -1 },
  priority: { priority: 1, createdAt: -1 },
  rank: { rank: 1, createdAt: -1 },
  issueNumber: { issueNumber: -1 },
  issueNumber_asc: { issueNumber: 1 }
};

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isSafeAttachmentUrl(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  try {
    const parsed = new URL(val.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function cleanStringArray(arr, maxItems = 20, maxLen = 40) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const k = trimmed.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseOptionalDate(val, label = 'Date') {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) {
    throw makeHttpError(400, `${label} is invalid.`);
  }
  return d;
}

function parseOptionalNumber(val, { min = 0, max = 500000, label = 'Value' } = {}) {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw makeHttpError(400, `${label} must be between ${min} and ${max}.`);
  }
  return num;
}

function safeNotifyAssignee(recipientId, senderUser, issue, project, title, content, dedupeSuffix = '') {
  if (!recipientId) return;
  safeDispatchWorkspaceNotification({
    recipientIds: [recipientId],
    senderUser,
    dedupeKey: `issue:${issue._id}:${dedupeSuffix || title.slice(0, 20)}`,
    title,
    content,
    metadata: { projectId: String(project._id), projectKey: project.key, issueKey: issue.key }
  }).catch(() => {});
}

async function resolveIssueByIdentifier(identifier) {
  if (!identifier || typeof identifier !== 'string') return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (mongoose.Types.ObjectId.isValid(trimmed) && String(new mongoose.Types.ObjectId(trimmed)) === trimmed) {
    return WorkspaceIssue.findById(trimmed);
  }
  const upper = trimmed.toUpperCase();
  if (/^[A-Z][A-Z0-9]{1,9}-\d+$/.test(upper)) {
    return WorkspaceIssue.findOne({ key: upper });
  }
  return null;
}

async function allocateNextIssueNumber(projectId) {
  const updated = await WorkspaceProject.findByIdAndUpdate(
    projectId,
    { $inc: { issueCounter: 1 } },
    { returnDocument: 'after', projection: { issueCounter: 1, key: 1 } }
  ).lean();
  if (!updated) throw makeHttpError(404, 'Project not found.');
  return { issueNumber: updated.issueCounter, key: `${updated.key}-${updated.issueCounter}`, projectKey: updated.key };
}

/**
 * Prevents circular parent/child chains (bounded walk of max 25 ancestors).
 */
async function assertNoParentCycle(issueId, candidateParentId) {
  if (!candidateParentId) return;
  if (String(issueId) === String(candidateParentId)) {
    throw makeHttpError(400, 'An issue cannot be its own parent.');
  }
  let currentId = String(candidateParentId);
  const visited = new Set([String(issueId)]);
  for (let i = 0; i < 25 && currentId; i++) {
    if (visited.has(currentId)) {
      throw makeHttpError(400, 'Circular parent hierarchy detected.');
    }
    visited.add(currentId);
    const parentDoc = await WorkspaceIssue.findById(currentId).select('parent').lean();
    currentId = parentDoc?.parent ? String(parentDoc.parent) : null;
  }
}

/**
 * Prevents circular directional issue links (blocks / duplicates) using bounded BFS.
 */
async function assertNoLinkCycle(sourceIssueId, targetIssueId, linkType) {
  if (!['blocks', 'is_blocked_by', 'duplicates', 'is_duplicated_by'].includes(linkType)) {
    return;
  }
  const edgeType = (linkType === 'blocks' || linkType === 'is_blocked_by') ? 'blocks' : 'duplicates';
  const startId = (linkType === 'blocks' || linkType === 'duplicates') ? String(targetIssueId) : String(sourceIssueId);
  const goalId = (linkType === 'blocks' || linkType === 'duplicates') ? String(sourceIssueId) : String(targetIssueId);

  const visited = new Set();
  const queue = [startId];
  let steps = 0;

  while (queue.length > 0 && steps < 100) {
    const curr = queue.shift();
    if (curr === goalId) {
      throw makeHttpError(400, `Adding this "${linkType}" link would create a circular dependency.`);
    }
    if (visited.has(curr)) continue;
    visited.add(curr);
    steps++;

    const doc = await WorkspaceIssue.findById(curr).select('links').lean();
    for (const l of (doc?.links || [])) {
      if (l.type === edgeType && l.target) {
        const nextId = String(l.target);
        if (!visited.has(nextId)) queue.push(nextId);
      }
    }
  }
}

async function getProjectWorkflow(projectId) {
  return WorkspaceWorkflow.findOne({ project: projectId, isDefault: true }).lean();
}

function findStatusMeta(project, statusId) {
  return (project.statuses || []).find(s => s.id === statusId) || null;
}

async function populateIssueDetail(issueId) {
  const issue = await WorkspaceIssue.findById(issueId)
    .populate('assignee', 'name email photo role department')
    .populate('reporter', 'name email photo role department')
    .populate('epic', 'key summary issueType status statusCategory priority')
    .populate('parent', 'key summary issueType status statusCategory')
    .populate('sprint', 'name status startDate endDate goal')
    .populate('watchers', 'name email photo role')
    .populate('attachments.uploadedBy', 'name photo')
    .populate('links.target', 'key summary issueType status statusCategory priority')
    .populate('worklogs.author', 'name photo')
    .populate('transitionHistory.changedBy', 'name photo')
    .lean();

  if (!issue) return null;

  const [children, commentsCount] = await Promise.all([
    WorkspaceIssue.find({ parent: issue._id })
      .select('key summary issueType status statusCategory priority assignee storyPoints')
      .populate('assignee', 'name photo')
      .sort({ issueNumber: 1 })
      .limit(100)
      .lean(),
    WorkspaceComment.countDocuments({ issue: issue._id })
  ]);

  return { ...issue, children, commentsCount };
}

async function createIssue(payload, user) {
  const projectIdentifier = payload.projectId || payload.project || payload.projectKey;
  if (!projectIdentifier) throw makeHttpError(400, 'Project is required.');

  const access = await getProjectAccess(String(projectIdentifier), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'create_issue')) {
    throw makeHttpError(403, 'You do not have permission to create issues in this project.');
  }

  const project = access.project;
  const userId = String(user._id || user.id);

  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
  if (summary.length < 2 || summary.length > 255) {
    throw makeHttpError(400, 'Summary must be between 2 and 255 characters.');
  }

  const description = typeof payload.description === 'string' ? payload.description.slice(0, 25000) : '';
  const validTypeIds = (project.issueTypes || []).map(t => t.id);
  const issueType = payload.issueType && validTypeIds.includes(payload.issueType)
    ? payload.issueType
    : (validTypeIds.includes(project.defaultIssueType) ? project.defaultIssueType : 'task');

  const defaultStatus = project.statuses?.[0] || { id: 'todo', category: 'todo' };
  let statusMeta = defaultStatus;
  if (payload.status) {
    const found = findStatusMeta(project, payload.status);
    if (!found) throw makeHttpError(400, `Status "${payload.status}" is not valid for this project.`);
    statusMeta = found;
  }

  const priority = PRIORITIES.includes(payload.priority) ? payload.priority : 'medium';
  const startDate = parseOptionalDate(payload.startDate, 'Start date') ?? null;
  const dueDate = parseOptionalDate(payload.dueDate, 'Due date') ?? null;
  if (startDate && dueDate && dueDate < startDate) {
    throw makeHttpError(400, 'Due date cannot be earlier than start date.');
  }

  let assignee = null;
  if (payload.assignee && mongoose.Types.ObjectId.isValid(String(payload.assignee))) {
    const exists = await User.exists({ _id: String(payload.assignee) });
    if (!exists) throw makeHttpError(400, 'Selected assignee does not exist.');
    assignee = String(payload.assignee);
  }

  let epic = null;
  if (payload.epic && mongoose.Types.ObjectId.isValid(String(payload.epic))) {
    const epicDoc = await WorkspaceIssue.findOne({ _id: String(payload.epic), project: project._id }).select('issueType').lean();
    if (!epicDoc) throw makeHttpError(400, 'Selected epic does not belong to this project.');
    if (epicDoc.issueType !== 'epic') throw makeHttpError(400, 'Linked epic issue must have issue type "epic".');
    epic = epicDoc._id;
  }

  let parent = null;
  if (payload.parent && mongoose.Types.ObjectId.isValid(String(payload.parent))) {
    const parentDoc = await WorkspaceIssue.findOne({ _id: String(payload.parent), project: project._id }).select('_id').lean();
    if (!parentDoc) throw makeHttpError(400, 'Selected parent issue does not belong to this project.');
    parent = parentDoc._id;
  }

  let sprint = null;
  if (payload.sprint && mongoose.Types.ObjectId.isValid(String(payload.sprint))) {
    const sprintDoc = await WorkspaceSprint.findOne({ _id: String(payload.sprint), project: project._id }).select('_id').lean();
    if (!sprintDoc) throw makeHttpError(400, 'Selected sprint does not belong to this project.');
    sprint = sprintDoc._id;
  }

  const storyPoints = parseOptionalNumber(payload.storyPoints, { min: 0, max: 500, label: 'Story points' }) ?? null;
  const originalEstimateMinutes = parseOptionalNumber(payload.originalEstimateMinutes, { min: 0, max: 500000, label: 'Original estimate' }) ?? null;
  const remainingEstimateMinutes = originalEstimateMinutes !== null ? originalEstimateMinutes : null;

  const attachments = [];
  if (Array.isArray(payload.attachments)) {
    for (const att of payload.attachments.slice(0, 15)) {
      if (!isSafeAttachmentUrl(att?.url)) continue;
      attachments.push({
        url: att.url.trim(),
        publicId: typeof att.publicId === 'string' ? att.publicId.slice(0, 300) : null,
        fileName: typeof att.fileName === 'string' && att.fileName.trim() ? att.fileName.trim().slice(0, 255) : 'attachment',
        fileSize: Math.max(0, Number(att.fileSize) || 0),
        mimeType: typeof att.mimeType === 'string' ? att.mimeType.slice(0, 120) : '',
        uploadedBy: userId
      });
    }
  }

  const { issueNumber, key, projectKey } = await allocateNextIssueNumber(project._id);
  const resolvedAt = statusMeta.category === 'done' ? new Date() : null;

  const issue = await WorkspaceIssue.create({
    project: project._id,
    projectKey,
    issueNumber,
    key,
    summary,
    description,
    issueType,
    status: statusMeta.id,
    statusCategory: statusMeta.category,
    priority,
    assignee,
    reporter: userId,
    epic,
    parent,
    sprint,
    labels: cleanStringArray(payload.labels, 20, 40),
    components: cleanStringArray(payload.components, 15, 60),
    fixVersions: cleanStringArray(payload.fixVersions, 10, 60),
    affectedVersions: cleanStringArray(payload.affectedVersions, 10, 60),
    storyPoints,
    originalEstimateMinutes,
    remainingEstimateMinutes,
    startDate,
    dueDate,
    resolution: statusMeta.category === 'done' ? 'Done' : null,
    resolvedAt,
    watchers: [userId],
    attachments,
    customFields: (payload.customFields && typeof payload.customFields === 'object' && !Array.isArray(payload.customFields))
      ? payload.customFields
      : {},
    transitionHistory: [{
      fromStatus: 'created',
      toStatus: statusMeta.id,
      changedBy: userId,
      comment: 'Issue created',
      changedAt: new Date()
    }]
  });

  await recordActivity({
    projectId: project._id,
    issueId: issue._id,
    actorId: userId,
    action: 'issue.created',
    entityType: 'issue',
    entityId: issue._id,
    summary: `created ${issue.issueType} ${issue.key}: ${issue.summary}`,
    metadata: { issueKey: issue.key, issueType: issue.issueType, priority: issue.priority }
  });

  if (assignee) {
    emitWorkspaceEvent(project._id, 'issue:assigned', { issueId: String(issue._id), issueKey: issue.key, assigneeId: String(assignee) });
    safeNotifyAssignee(
      assignee,
      user,
      issue,
      project,
      `Assigned: ${issue.key}`,
      `${user.name || 'A teammate'} assigned ${issue.key} ("${issue.summary}") to you.`,
      `assign:${assignee}`
    );
  }

  emitWorkspaceEvent(project._id, 'issue:created', { issueId: String(issue._id), issueKey: issue.key, status: issue.status });
  require('./workspaceAutomationService')
    .evaluateAutomationTrigger({ projectId: project._id, trigger: 'issue_created', issue, actorUser: user, depth: 0 })
    .catch(() => {});
  return populateIssueDetail(issue._id);
}

async function listIssues(query, user) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = {};
  const userId = String(user._id || user.id);

  if (query.projectId) {
    const access = await getProjectAccess(String(query.projectId), user);
    if (!access.allowed) throw makeHttpError(access.status, access.message);
    filter.project = access.project._id;
  } else {
    const { allIds } = await getAccessibleProjectIds(user);
    if (allIds.length === 0) {
      return { issues: [], total: 0, page, limit, pages: 1 };
    }
    filter.project = { $in: allIds };
  }

  if (query.status && typeof query.status === 'string') {
    const list = query.status.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
    if (list.length > 0) filter.status = { $in: list };
  }
  if (query.statusCategory && ['todo', 'in_progress', 'done'].includes(query.statusCategory)) {
    filter.statusCategory = query.statusCategory;
  }
  if (query.priority && typeof query.priority === 'string') {
    const list = query.priority.split(',').map(p => p.trim()).filter(p => PRIORITIES.includes(p));
    if (list.length > 0) filter.priority = { $in: list };
  }
  if (query.issueType && typeof query.issueType === 'string') {
    const list = query.issueType.split(',').map(t => t.trim()).filter(Boolean).slice(0, 20);
    if (list.length > 0) filter.issueType = { $in: list };
  }
  if (query.assignee) {
    if (query.assignee === 'unassigned') filter.assignee = null;
    else if (query.assignee === 'me') filter.assignee = userId;
    else if (mongoose.Types.ObjectId.isValid(String(query.assignee))) filter.assignee = String(query.assignee);
  }
  if (query.reporter) {
    if (query.reporter === 'me') filter.reporter = userId;
    else if (mongoose.Types.ObjectId.isValid(String(query.reporter))) filter.reporter = String(query.reporter);
  }
  if (query.epic && mongoose.Types.ObjectId.isValid(String(query.epic))) {
    filter.epic = String(query.epic);
  }
  if (query.sprint) {
    if (query.sprint === 'backlog') filter.sprint = null;
    else if (mongoose.Types.ObjectId.isValid(String(query.sprint))) filter.sprint = String(query.sprint);
  }
  if (query.label && typeof query.label === 'string' && query.label.trim()) {
    filter.labels = query.label.trim().slice(0, 40);
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ key: rx }, { summary: rx }, { description: rx }, { labels: rx }];
  }

  const sortSpec = SORT_ALLOWLIST[query.sort] || SORT_ALLOWLIST.createdAt;

  const [issues, total] = await Promise.all([
    WorkspaceIssue.find(filter)
      .select('project projectKey issueNumber key summary issueType status statusCategory priority assignee reporter epic parent sprint labels storyPoints startDate dueDate resolution resolvedAt rank attachments worklogs timeSpentMinutes version createdAt updatedAt')
      .populate('assignee', 'name photo role')
      .populate('reporter', 'name photo role')
      .populate('epic', 'key summary')
      .populate('sprint', 'name status')
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WorkspaceIssue.countDocuments(filter)
  ]);

  const enriched = issues.map((i) => ({
    ...i,
    attachmentCount: i.attachments?.length || 0,
    worklogCount: i.worklogs?.length || 0,
    attachments: undefined,
    worklogs: undefined
  }));

  return {
    issues: enriched,
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit))
  };
}

async function getAuthorizedIssue(issueIdentifier, user) {
  const issue = await resolveIssueByIdentifier(issueIdentifier);
  if (!issue) throw makeHttpError(404, 'Issue not found.');
  const access = await getProjectAccess(String(issue.project), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  return { issue, access };
}

async function updateIssue(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  const userId = String(user._id || user.id);
  const isReporter = String(issue.reporter) === userId;

  if (!hasPermission(access, 'edit_issue', { isReporter })) {
    throw makeHttpError(403, 'You do not have permission to edit this issue.');
  }

  if (payload.expectedVersion !== undefined && Number(payload.expectedVersion) !== issue.version) {
    throw makeHttpError(409, 'This issue was modified by another user. Refresh and try again.');
  }

  const project = access.project;
  const changedFields = [];
  const prevAssignee = issue.assignee ? String(issue.assignee) : null;

  if (typeof payload.summary === 'string') {
    const trimmed = payload.summary.trim();
    if (trimmed.length < 2 || trimmed.length > 255) {
      throw makeHttpError(400, 'Summary must be between 2 and 255 characters.');
    }
    if (trimmed !== issue.summary) { issue.summary = trimmed; changedFields.push('summary'); }
  }
  if (typeof payload.description === 'string') {
    const desc = payload.description.slice(0, 25000);
    if (desc !== issue.description) { issue.description = desc; changedFields.push('description'); }
  }
  if (payload.issueType !== undefined) {
    if (!project.issueTypes.some(t => t.id === payload.issueType)) {
      throw makeHttpError(400, 'Invalid issue type for this project.');
    }
    if (payload.issueType !== issue.issueType) { issue.issueType = payload.issueType; changedFields.push('issueType'); }
  }
  if (payload.priority !== undefined) {
    if (!PRIORITIES.includes(payload.priority)) {
      throw makeHttpError(400, 'Invalid priority.');
    }
    if (payload.priority !== issue.priority) { issue.priority = payload.priority; changedFields.push('priority'); }
  }
  if (payload.assignee !== undefined) {
    if (!hasPermission(access, 'assign_issue') && !isReporter) {
      throw makeHttpError(403, 'You do not have permission to reassign this issue.');
    }
    if (payload.assignee === null || payload.assignee === '') {
      issue.assignee = null;
      changedFields.push('assignee');
    } else if (mongoose.Types.ObjectId.isValid(String(payload.assignee))) {
      const exists = await User.exists({ _id: String(payload.assignee) });
      if (!exists) throw makeHttpError(400, 'Selected assignee does not exist.');
      issue.assignee = String(payload.assignee);
      changedFields.push('assignee');
    } else {
      throw makeHttpError(400, 'Invalid assignee ID.');
    }
  }
  if (payload.labels !== undefined) {
    issue.labels = cleanStringArray(payload.labels, 20, 40);
    changedFields.push('labels');
  }
  if (payload.components !== undefined) {
    issue.components = cleanStringArray(payload.components, 15, 60);
    changedFields.push('components');
  }
  if (payload.fixVersions !== undefined) {
    issue.fixVersions = cleanStringArray(payload.fixVersions, 10, 60);
    changedFields.push('fixVersions');
  }
  if (payload.affectedVersions !== undefined) {
    issue.affectedVersions = cleanStringArray(payload.affectedVersions, 10, 60);
    changedFields.push('affectedVersions');
  }
  if (payload.storyPoints !== undefined) {
    issue.storyPoints = parseOptionalNumber(payload.storyPoints, { min: 0, max: 500, label: 'Story points' });
    changedFields.push('storyPoints');
  }
  if (payload.originalEstimateMinutes !== undefined) {
    issue.originalEstimateMinutes = parseOptionalNumber(payload.originalEstimateMinutes, { min: 0, max: 500000, label: 'Original estimate' });
    changedFields.push('originalEstimateMinutes');
  }
  if (payload.remainingEstimateMinutes !== undefined) {
    issue.remainingEstimateMinutes = parseOptionalNumber(payload.remainingEstimateMinutes, { min: 0, max: 500000, label: 'Remaining estimate' });
    changedFields.push('remainingEstimateMinutes');
  }
  if (payload.startDate !== undefined) {
    issue.startDate = parseOptionalDate(payload.startDate, 'Start date');
    changedFields.push('startDate');
  }
  if (payload.dueDate !== undefined) {
    issue.dueDate = parseOptionalDate(payload.dueDate, 'Due date');
    changedFields.push('dueDate');
  }
  if (issue.startDate && issue.dueDate && issue.dueDate < issue.startDate) {
    throw makeHttpError(400, 'Due date cannot be earlier than start date.');
  }
  if (payload.resolution !== undefined) {
    issue.resolution = payload.resolution ? String(payload.resolution).trim().slice(0, 60) : null;
    changedFields.push('resolution');
  }
  if (payload.epic !== undefined) {
    if (!payload.epic) {
      issue.epic = null;
    } else {
      const epicDoc = await WorkspaceIssue.findOne({ _id: String(payload.epic), project: project._id }).select('issueType').lean();
      if (!epicDoc) throw makeHttpError(400, 'Selected epic does not belong to this project.');
      if (epicDoc.issueType !== 'epic') throw makeHttpError(400, 'Target issue must be an Epic.');
      if (String(epicDoc._id) === String(issue._id)) throw makeHttpError(400, 'An epic cannot belong to itself.');
      issue.epic = epicDoc._id;
    }
    changedFields.push('epic');
  }
  if (payload.parent !== undefined) {
    if (!payload.parent) {
      issue.parent = null;
    } else {
      if (!mongoose.Types.ObjectId.isValid(String(payload.parent))) {
        throw makeHttpError(400, 'Invalid parent issue ID.');
      }
      const parentDoc = await WorkspaceIssue.findOne({ _id: String(payload.parent), project: project._id }).select('_id').lean();
      if (!parentDoc) throw makeHttpError(400, 'Parent issue must belong to this project.');
      await assertNoParentCycle(issue._id, parentDoc._id);
      issue.parent = parentDoc._id;
    }
    changedFields.push('parent');
  }
  if (payload.sprint !== undefined) {
    if (!payload.sprint) {
      issue.sprint = null;
    } else {
      const sprintDoc = await WorkspaceSprint.findOne({ _id: String(payload.sprint), project: project._id }).select('_id').lean();
      if (!sprintDoc) throw makeHttpError(400, 'Selected sprint does not belong to this project.');
      issue.sprint = sprintDoc._id;
    }
    changedFields.push('sprint');
  }

  if (changedFields.length > 0) {
    issue.version = (issue.version || 1) + 1;
    await issue.save();

    await recordActivity({
      projectId: project._id,
      issueId: issue._id,
      actorId: userId,
      action: 'issue.updated',
      entityType: 'issue',
      entityId: issue._id,
      summary: `updated ${issue.key} (${changedFields.join(', ')})`,
      metadata: { issueKey: issue.key, fields: changedFields }
    });

    const newAssignee = issue.assignee ? String(issue.assignee) : null;
    if (newAssignee && newAssignee !== prevAssignee) {
      emitWorkspaceEvent(project._id, 'issue:assigned', { issueId: String(issue._id), issueKey: issue.key, assigneeId: newAssignee });
      safeNotifyAssignee(
        newAssignee,
        user,
        issue,
        project,
        `Assigned: ${issue.key}`,
        `${user.name || 'A teammate'} assigned ${issue.key} ("${issue.summary}") to you.`,
        `assign:${newAssignee}`
      );
    }
    emitWorkspaceEvent(project._id, 'issue:updated', { issueId: String(issue._id), issueKey: issue.key, fields: changedFields });
  }

  return populateIssueDetail(issue._id);
}

async function transitionIssue(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  const userId = String(user._id || user.id);
  const isReporter = String(issue.reporter) === userId;

  if (!hasPermission(access, 'edit_issue', { isReporter })) {
    throw makeHttpError(403, 'You do not have permission to change the status of this issue.');
  }

  const toStatus = typeof payload.status === 'string' ? payload.status.trim() : '';
  const targetMeta = findStatusMeta(access.project, toStatus);
  if (!targetMeta) {
    throw makeHttpError(400, `Status "${toStatus}" is not configured in this project.`);
  }
  if (issue.status === toStatus) {
    return populateIssueDetail(issue._id);
  }

  const workflow = await getProjectWorkflow(access.project._id);
  if (workflow && Array.isArray(workflow.transitions) && workflow.transitions.length > 0) {
    const rule = workflow.transitions.find(t => t.from === issue.status && t.to === toStatus);
    if (!rule) {
      throw makeHttpError(400, `Transition from "${issue.status}" to "${toStatus}" is not permitted by this workflow.`);
    }
    if (!access.isPlatformAdmin && Array.isArray(rule.allowedRoles) && !rule.allowedRoles.includes(access.role)) {
      throw makeHttpError(403, `Your project role (${access.role}) cannot transition issues from "${issue.status}" to "${toStatus}".`);
    }
    if (rule.requireComment && (!payload.comment || !String(payload.comment).trim())) {
      throw makeHttpError(400, 'A comment is required for this status transition.');
    }
  }

  const fromStatus = issue.status;
  issue.status = targetMeta.id;
  issue.statusCategory = targetMeta.category;
  if (targetMeta.category === 'done') {
    issue.resolution = payload.resolution ? String(payload.resolution).trim().slice(0, 60) : (issue.resolution || 'Done');
    issue.resolvedAt = new Date();
  } else {
    issue.resolution = null;
    issue.resolvedAt = null;
  }

  const commentText = typeof payload.comment === 'string' ? payload.comment.trim().slice(0, 1000) : '';
  issue.transitionHistory.push({
    fromStatus,
    toStatus: targetMeta.id,
    changedBy: userId,
    comment: commentText,
    changedAt: new Date()
  });
  issue.version = (issue.version || 1) + 1;
  await issue.save();

  await recordActivity({
    projectId: access.project._id,
    issueId: issue._id,
    actorId: userId,
    action: 'issue.status_changed',
    entityType: 'issue',
    entityId: issue._id,
    summary: `moved ${issue.key} from ${fromStatus} to ${targetMeta.name}`,
    metadata: { issueKey: issue.key, fromStatus, toStatus: targetMeta.id }
  });

  emitWorkspaceEvent(access.project._id, 'issue:statusChanged', {
    issueId: String(issue._id),
    issueKey: issue.key,
    fromStatus,
    toStatus: targetMeta.id
  });
  safeDispatchWorkspaceNotification({
    recipientIds: [issue.assignee, ...(issue.watchers || [])].filter(Boolean),
    senderUser: user,
    dedupeKey: `status:${issue._id}:${targetMeta.id}`,
    title: `${issue.key} moved to ${targetMeta.name}`,
    content: `${user.name || 'A teammate'} moved ${issue.key} from ${fromStatus} to ${targetMeta.name}.`,
    metadata: { projectId: String(access.project._id), projectKey: access.project.key, issueKey: issue.key }
  }).catch(() => {});

  const automationSvc = require('./workspaceAutomationService');
  await automationSvc.evaluateAutomationTrigger({
    projectId: access.project._id,
    trigger: 'issue_status_changed',
    issue,
    actorUser: user,
    depth: 0
  }).catch(() => {});
  if (targetMeta.category === 'done' && issue.epic) {
    await automationSvc.checkEpicChildrenCompleted(issue.epic, access.project._id, user).catch(() => {});
  }

  return populateIssueDetail(issue._id);
}

async function deleteIssue(issueIdentifier, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'delete_issue')) {
    throw makeHttpError(403, 'You do not have permission to delete issues in this project.');
  }

  const issueId = issue._id;
  const key = issue.key;

  await Promise.all([
    WorkspaceIssue.updateMany({ parent: issueId }, { $set: { parent: null } }),
    WorkspaceIssue.updateMany({ epic: issueId }, { $set: { epic: null } }),
    WorkspaceIssue.updateMany({ 'links.target': issueId }, { $pull: { links: { target: issueId } } }),
    WorkspaceComment.deleteMany({ issue: issueId }),
    WorkspaceIssue.deleteOne({ _id: issueId })
  ]);

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'issue.deleted',
    entityType: 'issue',
    entityId: issueId,
    summary: `deleted issue ${key}: ${issue.summary}`,
    metadata: { issueKey: key }
  });

  emitWorkspaceEvent(access.project._id, 'issue:deleted', { issueId: String(issueId), issueKey: key });
  return { deleted: true, key };
}

async function cloneIssue(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'create_issue')) {
    throw makeHttpError(403, 'You do not have permission to clone issues in this project.');
  }

  const summary = typeof payload?.summary === 'string' && payload.summary.trim()
    ? payload.summary.trim().slice(0, 255)
    : `Clone of ${issue.summary}`.slice(0, 255);

  const cloned = await createIssue({
    projectId: String(access.project._id),
    summary,
    description: issue.description,
    issueType: issue.issueType,
    priority: issue.priority,
    assignee: issue.assignee ? String(issue.assignee) : null,
    epic: issue.epic ? String(issue.epic) : null,
    sprint: issue.sprint ? String(issue.sprint) : null,
    labels: issue.labels,
    components: issue.components,
    fixVersions: issue.fixVersions,
    affectedVersions: issue.affectedVersions,
    storyPoints: issue.storyPoints,
    originalEstimateMinutes: issue.originalEstimateMinutes,
    dueDate: issue.dueDate
  }, user);

  // Create symmetric relates_to link
  if (payload?.linkToOriginal !== false) {
    await addIssueLink(issue._id.toString(), { type: 'relates_to', targetIssueId: cloned._id.toString() }, user).catch(() => {});
  }

  return populateIssueDetail(cloned._id);
}

async function moveIssue(issueIdentifier, payload, user) {
  const { issue, access: sourceAccess } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(sourceAccess, 'delete_issue')) {
    throw makeHttpError(403, 'Only Project Managers or Administrators can move issues across projects.');
  }

  const targetProjectId = payload?.targetProjectId;
  if (!targetProjectId) throw makeHttpError(400, 'Target project is required.');

  const targetAccess = await getProjectAccess(String(targetProjectId), user);
  if (!targetAccess.allowed) throw makeHttpError(targetAccess.status, targetAccess.message);
  if (!hasPermission(targetAccess, 'create_issue')) {
    throw makeHttpError(403, 'You do not have permission to create issues in the target project.');
  }
  if (String(targetAccess.project._id) === String(sourceAccess.project._id)) {
    return populateIssueDetail(issue._id);
  }

  const oldKey = issue.key;
  const { issueNumber, key, projectKey } = await allocateNextIssueNumber(targetAccess.project._id);
  const validStatus = findStatusMeta(targetAccess.project, issue.status) || targetAccess.project.statuses[0];
  const validType = targetAccess.project.issueTypes.some(t => t.id === issue.issueType)
    ? issue.issueType
    : targetAccess.project.defaultIssueType;

  issue.project = targetAccess.project._id;
  issue.projectKey = projectKey;
  issue.issueNumber = issueNumber;
  issue.key = key;
  issue.status = validStatus.id;
  issue.statusCategory = validStatus.category;
  issue.issueType = validType;
  issue.sprint = null;
  issue.epic = null;
  issue.parent = null;
  issue.version = (issue.version || 1) + 1;
  await issue.save();

  await WorkspaceComment.updateMany({ issue: issue._id }, { $set: { project: targetAccess.project._id } });

  const userId = String(user._id || user.id);
  await Promise.all([
    recordActivity({
      projectId: sourceAccess.project._id,
      actorId: userId,
      action: 'issue.moved_out',
      entityType: 'issue',
      entityId: issue._id,
      summary: `moved ${oldKey} to ${targetAccess.project.key} (now ${key})`
    }),
    recordActivity({
      projectId: targetAccess.project._id,
      issueId: issue._id,
      actorId: userId,
      action: 'issue.moved_in',
      entityType: 'issue',
      entityId: issue._id,
      summary: `moved ${oldKey} into ${targetAccess.project.key} as ${key}`
    })
  ]);

  return populateIssueDetail(issue._id);
}

async function toggleWatch(issueIdentifier, user) {
  const { issue } = await getAuthorizedIssue(issueIdentifier, user);
  const userId = String(user._id || user.id);
  const idx = issue.watchers.findIndex(w => String(w) === userId);
  let watching;
  if (idx >= 0) {
    issue.watchers.splice(idx, 1);
    watching = false;
  } else {
    issue.watchers.push(userId);
    watching = true;
  }
  await issue.save();
  return { watching, watcherCount: issue.watchers.length };
}

async function addAttachment(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'create_issue')) {
    throw makeHttpError(403, 'You do not have permission to attach files to this issue.');
  }
  if (!isSafeAttachmentUrl(payload?.url)) {
    throw makeHttpError(400, 'Attachment URL must use http or https protocol.');
  }
  if (issue.attachments.length >= 25) {
    throw makeHttpError(400, 'Maximum of 25 attachments per issue reached.');
  }

  const attachment = {
    url: payload.url.trim(),
    publicId: typeof payload.publicId === 'string' ? payload.publicId.slice(0, 300) : null,
    fileName: typeof payload.fileName === 'string' && payload.fileName.trim() ? payload.fileName.trim().slice(0, 255) : 'attachment',
    fileSize: Math.max(0, Number(payload.fileSize) || 0),
    mimeType: typeof payload.mimeType === 'string' ? payload.mimeType.slice(0, 120) : '',
    uploadedBy: user._id || user.id,
    uploadedAt: new Date()
  };

  issue.attachments.push(attachment);
  await issue.save();

  await recordActivity({
    projectId: access.project._id,
    issueId: issue._id,
    actorId: user._id || user.id,
    action: 'issue.attachment_added',
    entityType: 'issue',
    entityId: issue._id,
    summary: `attached "${attachment.fileName}" to ${issue.key}`
  });

  return populateIssueDetail(issue._id);
}

async function removeAttachment(issueIdentifier, attachmentId, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  const att = issue.attachments.id(attachmentId);
  if (!att) throw makeHttpError(404, 'Attachment not found.');
  const userId = String(user._id || user.id);
  if (String(att.uploadedBy) !== userId && !hasPermission(access, 'delete_issue')) {
    throw makeHttpError(403, 'You do not have permission to remove this attachment.');
  }
  att.deleteOne();
  await issue.save();
  return populateIssueDetail(issue._id);
}

async function addIssueLink(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'edit_issue', { isReporter: String(issue.reporter) === String(user._id || user.id) })) {
    throw makeHttpError(403, 'You do not have permission to link issues.');
  }

  const linkType = payload?.type;
  if (!LINK_TYPES.includes(linkType)) {
    throw makeHttpError(400, 'Invalid issue link type.');
  }

  const targetIdentifier = payload?.targetIssueId || payload?.targetKey;
  const target = await resolveIssueByIdentifier(String(targetIdentifier || ''));
  if (!target) throw makeHttpError(404, 'Target issue not found.');

  // Verify caller can view the target project
  const targetAccess = await getProjectAccess(String(target.project), user);
  if (!targetAccess.allowed) {
    throw makeHttpError(403, 'You do not have permission to access the target issue.');
  }

  if (String(issue._id) === String(target._id)) {
    throw makeHttpError(400, 'Cannot link an issue to itself.');
  }

  const exists = issue.links.some(l => l.type === linkType && String(l.target) === String(target._id));
  if (exists) {
    throw makeHttpError(409, 'This link already exists.');
  }

  await assertNoLinkCycle(issue._id, target._id, linkType);

  const userId = user._id || user.id;
  issue.links.push({ type: linkType, target: target._id, createdBy: userId });
  await issue.save();

  const inverseType = INVERSE_LINK_TYPE[linkType];
  if (!target.links.some(l => l.type === inverseType && String(l.target) === String(issue._id))) {
    target.links.push({ type: inverseType, target: issue._id, createdBy: userId });
    await target.save();
  }

  await recordActivity({
    projectId: access.project._id,
    issueId: issue._id,
    actorId: userId,
    action: 'issue.linked',
    entityType: 'issue',
    entityId: issue._id,
    summary: `linked ${issue.key} (${linkType.replace(/_/g, ' ')}) ${target.key}`
  });

  return populateIssueDetail(issue._id);
}

async function removeIssueLink(issueIdentifier, linkId, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'edit_issue', { isReporter: String(issue.reporter) === String(user._id || user.id) })) {
    throw makeHttpError(403, 'You do not have permission to unlink issues.');
  }
  const link = issue.links.id(linkId);
  if (!link) throw makeHttpError(404, 'Link not found.');

  const targetId = link.target;
  const inverseType = INVERSE_LINK_TYPE[link.type];
  link.deleteOne();
  await issue.save();

  await WorkspaceIssue.updateOne(
    { _id: targetId },
    { $pull: { links: { type: inverseType, target: issue._id } } }
  );

  return populateIssueDetail(issue._id);
}

async function addWorklog(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'create_issue')) {
    throw makeHttpError(403, 'You do not have permission to log work on this issue.');
  }
  const mins = parseOptionalNumber(payload?.timeSpentMinutes, { min: 1, max: 100000, label: 'Time spent (minutes)' });
  if (!mins) throw makeHttpError(400, 'Time spent in minutes is required.');

  const startedAt = parseOptionalDate(payload?.startedAt, 'Worklog date') || new Date();
  const description = typeof payload?.description === 'string' ? payload.description.trim().slice(0, 1000) : '';

  issue.worklogs.push({
    author: user._id || user.id,
    timeSpentMinutes: mins,
    startedAt,
    description
  });
  issue.timeSpentMinutes = issue.worklogs.reduce((acc, w) => acc + (w.timeSpentMinutes || 0), 0);
  if (issue.remainingEstimateMinutes !== null && issue.remainingEstimateMinutes !== undefined) {
    issue.remainingEstimateMinutes = Math.max(0, issue.remainingEstimateMinutes - mins);
  }
  await issue.save();

  await recordActivity({
    projectId: access.project._id,
    issueId: issue._id,
    actorId: user._id || user.id,
    action: 'issue.work_logged',
    entityType: 'issue',
    entityId: issue._id,
    summary: `logged ${mins}m on ${issue.key}`
  });

  return populateIssueDetail(issue._id);
}

async function deleteWorklog(issueIdentifier, worklogId, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  const wl = issue.worklogs.id(worklogId);
  if (!wl) throw makeHttpError(404, 'Worklog entry not found.');
  const userId = String(user._id || user.id);
  if (String(wl.author) !== userId && !hasPermission(access, 'delete_issue')) {
    throw makeHttpError(403, 'You do not have permission to delete this worklog.');
  }
  wl.deleteOne();
  issue.timeSpentMinutes = issue.worklogs.reduce((acc, w) => acc + (w.timeSpentMinutes || 0), 0);
  await issue.save();
  return populateIssueDetail(issue._id);
}

async function listComments(issueIdentifier, user) {
  const { issue } = await getAuthorizedIssue(issueIdentifier, user);
  const comments = await WorkspaceComment.find({ issue: issue._id })
    .populate('author', 'name email photo role')
    .sort({ createdAt: 1 })
    .limit(200)
    .lean();
  return { comments };
}

async function addComment(issueIdentifier, payload, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  if (!hasPermission(access, 'create_issue')) {
    throw makeHttpError(403, 'Viewers cannot post comments.');
  }
  const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  if (!body || body.length > 10000) {
    throw makeHttpError(400, 'Comment must be between 1 and 10000 characters.');
  }

  let parentComment = null;
  if (payload?.parentComment && mongoose.Types.ObjectId.isValid(String(payload.parentComment))) {
    const exists = await WorkspaceComment.exists({ _id: String(payload.parentComment), issue: issue._id });
    if (exists) parentComment = String(payload.parentComment);
  }

  const actorId = user._id || user.id;
  const mentionedUsers = await resolveMentionedMembers(body, access.project._id, actorId);
  const mentionIds = mentionedUsers.map(u => u._id);

  const comment = await WorkspaceComment.create({
    issue: issue._id,
    project: access.project._id,
    author: actorId,
    body,
    parentComment,
    mentions: mentionIds
  });

  await recordActivity({
    projectId: access.project._id,
    issueId: issue._id,
    actorId,
    action: 'issue.comment_added',
    entityType: 'comment',
    entityId: comment._id,
    summary: `commented on ${issue.key}`
  });

  emitWorkspaceEvent(access.project._id, 'issue:commentAdded', {
    issueId: String(issue._id),
    issueKey: issue.key,
    commentId: String(comment._id)
  });

  for (const mUser of mentionedUsers) {
    emitWorkspaceUserEvent(mUser._id, 'issue:mentioned', {
      projectId: String(access.project._id),
      projectKey: access.project.key,
      issueKey: issue.key,
      commentId: String(comment._id),
      by: user.name || 'A teammate',
      snippet: body.slice(0, 120)
    });
  }

  const notifyTargets = [
    ...mentionIds,
    issue.assignee,
    ...(issue.watchers || [])
  ].filter(Boolean);
  safeDispatchWorkspaceNotification({
    recipientIds: notifyTargets,
    senderUser: user,
    dedupeKey: `comment:${comment._id}`,
    title: mentionIds.length > 0 ? `Mentioned on ${issue.key}` : `New comment on ${issue.key}`,
    content: `${user.name || 'A teammate'} commented on ${issue.key}: ${body.slice(0, 120)}`,
    metadata: { projectId: String(access.project._id), projectKey: access.project.key, issueKey: issue.key }
  }).catch(() => {});

  return WorkspaceComment.findById(comment._id)
    .populate('author', 'name email photo role')
    .populate('mentions', 'name email')
    .lean();
}

async function updateComment(issueIdentifier, commentId, payload, user) {
  const { issue } = await getAuthorizedIssue(issueIdentifier, user);
  const comment = await WorkspaceComment.findOne({ _id: commentId, issue: issue._id });
  if (!comment) throw makeHttpError(404, 'Comment not found.');
  if (String(comment.author) !== String(user._id || user.id)) {
    throw makeHttpError(403, 'You can only edit your own comments.');
  }
  const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
  if (!body || body.length > 10000) {
    throw makeHttpError(400, 'Comment must be between 1 and 10000 characters.');
  }
  comment.body = body;
  comment.editedAt = new Date();
  await comment.save();
  return WorkspaceComment.findById(comment._id).populate('author', 'name email photo role').lean();
}

async function deleteComment(issueIdentifier, commentId, user) {
  const { issue, access } = await getAuthorizedIssue(issueIdentifier, user);
  const comment = await WorkspaceComment.findOne({ _id: commentId, issue: issue._id });
  if (!comment) throw makeHttpError(404, 'Comment not found.');
  if (String(comment.author) !== String(user._id || user.id) && !hasPermission(access, 'delete_issue')) {
    throw makeHttpError(403, 'You do not have permission to delete this comment.');
  }
  await WorkspaceComment.deleteMany({ $or: [{ _id: comment._id }, { parentComment: comment._id }] });
  return { deleted: true };
}

module.exports = {
  PRIORITIES,
  LINK_TYPES,
  createIssue,
  listIssues,
  getAuthorizedIssue,
  populateIssueDetail,
  updateIssue,
  transitionIssue,
  deleteIssue,
  cloneIssue,
  moveIssue,
  toggleWatch,
  addAttachment,
  removeAttachment,
  addIssueLink,
  removeIssueLink,
  addWorklog,
  deleteWorklog,
  listComments,
  addComment,
  updateComment,
  deleteComment
};
