const mongoose = require('mongoose');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceMember = require('../models/WorkspaceMember');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceActivity = require('../models/WorkspaceActivity');
const User = require('../models/User');
const escapeRegex = require('../utils/escapeRegex');
const {
  WORKSPACE_ROLES,
  PROJECT_CATEGORIES,
  PROJECT_VISIBILITIES,
  TEMPLATE_IDS,
  getTemplateConfig
} = require('../constants/projectTemplates');
const { getPermissionsForRole, getAccessibleProjectIds } = require('./workspacePermissionService');
const { emitWorkspaceEvent, safeDispatchWorkspaceNotification } = require('../utils/workspaceRealtime');

function safeNotifyProjectInvite(recipientId, senderUser, project) {
  if (!recipientId || !project) return;
  safeDispatchWorkspaceNotification({
    recipientIds: [recipientId],
    senderUser,
    dedupeKey: `proj_invite:${project._id}`,
    title: `Added to project ${project.key}`,
    content: `${senderUser?.name || 'A teammate'} added you to "${project.name}" (${project.key}).`,
    metadata: { projectId: String(project._id), projectKey: project.key }
  }).catch(() => {});
}

async function recordActivity({ projectId, actorId, action, entityType = 'project', entityId = null, issueId = null, summary, metadata = null }) {
  try {
    const entry = await WorkspaceActivity.create({
      project: projectId,
      issue: issueId,
      actor: actorId,
      action,
      entityType,
      entityId: entityId || projectId,
      summary: String(summary || action).slice(0, 500),
      metadata
    });
    emitWorkspaceEvent(projectId, 'project:activityUpdated', {
      activityId: String(entry._id),
      action,
      entityType,
      summary: entry.summary,
      issueId: issueId ? String(issueId) : null
    });
  } catch (err) {
    console.warn('[WorkspaceActivity] Record warning:', err.message);
  }
}

function normalizeProjectKey(rawKey, fallbackName = '') {
  if (typeof rawKey === 'string' && rawKey.trim()) {
    return rawKey.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  }
  const letters = String(fallbackName || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (letters.length === 0) return '';
  if (letters.length === 1) return letters[0].replace(/[^A-Z]/g, '').slice(0, 4) || 'PRJ';
  return letters.map(w => w[0]).join('').replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function parseOptionalDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function createWorkspaceProject(payload, actor) {
  const actorId = String(actor._id || actor.id);
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim().slice(0, 5000) : '';
  const key = normalizeProjectKey(payload.key, name);

  if (name.length < 2 || name.length > 100) {
    const err = new Error('Project name must be between 2 and 100 characters.');
    err.statusCode = 400;
    throw err;
  }
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) {
    const err = new Error('Project key must be 2–10 uppercase letters or digits starting with a letter.');
    err.statusCode = 400;
    throw err;
  }

  const templateId = TEMPLATE_IDS.includes(payload.template) ? payload.template : 'scrum';
  const template = getTemplateConfig(templateId);
  const category = PROJECT_CATEGORIES.includes(payload.category) ? payload.category : 'software';
  const visibility = PROJECT_VISIBILITIES.includes(payload.visibility) ? payload.visibility : 'team';

  const startDate = parseOptionalDate(payload.startDate);
  const targetDate = parseOptionalDate(payload.targetDate);
  if (startDate && targetDate && targetDate < startDate) {
    const err = new Error('Target completion date cannot be earlier than start date.');
    err.statusCode = 400;
    throw err;
  }

  const existingKey = await WorkspaceProject.exists({ key });
  if (existingKey) {
    const err = new Error(`Project key "${key}" is already in use. Choose a unique key.`);
    err.statusCode = 409;
    throw err;
  }

  let leadId = actorId;
  if (payload.lead && mongoose.Types.ObjectId.isValid(String(payload.lead))) {
    const leadUser = await User.findById(String(payload.lead)).select('_id').lean();
    if (leadUser) leadId = String(leadUser._id);
  }

  const defaultIssueType = template.issueTypes.some(t => t.id === payload.defaultIssueType)
    ? payload.defaultIssueType
    : template.defaultIssueType;

  const project = await WorkspaceProject.create({
    name,
    key,
    description,
    owner: actorId,
    lead: leadId,
    category,
    visibility,
    template: templateId,
    defaultView: template.defaultView,
    icon: typeof payload.icon === 'string' && payload.icon.trim() ? payload.icon.trim().slice(0, 40) : template.icon,
    color: typeof payload.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(payload.color.trim())
      ? payload.color.trim()
      : template.color,
    startDate,
    targetDate,
    status: 'active',
    issueCounter: 0,
    defaultIssueType,
    statuses: template.statuses,
    boardColumns: template.boardColumns,
    issueTypes: template.issueTypes
  });

  try {
    // Seed default workflow for the project
    await WorkspaceWorkflow.create({
      project: project._id,
      name: `${template.name} Default Workflow`,
      isDefault: true,
      statuses: template.statuses,
      transitions: template.transitions
    });

    // Seed owner as Project Administrator
    const memberDocs = [{
      project: project._id,
      user: actorId,
      role: 'admin',
      invitedBy: actorId,
      joinedAt: new Date(),
      lastViewedAt: new Date()
    }];

    const seenUserIds = new Set([actorId]);

    // Ensure distinct lead is added as manager if not already owner
    if (!seenUserIds.has(leadId)) {
      memberDocs.push({
        project: project._id,
        user: leadId,
        role: 'manager',
        invitedBy: actorId,
        joinedAt: new Date()
      });
      seenUserIds.add(leadId);
    }

    // Add initial members (capped at 50 per creation request)
    if (Array.isArray(payload.members)) {
      const candidateIds = payload.members
        .map(m => typeof m === 'string' ? m : m?.userId)
        .filter(id => id && mongoose.Types.ObjectId.isValid(String(id)))
        .slice(0, 50);

      if (candidateIds.length > 0) {
        const validUsers = await User.find({ _id: { $in: candidateIds }, isActive: { $ne: false } })
          .select('_id')
          .lean();
        const validSet = new Set(validUsers.map(u => String(u._id)));

        for (const item of payload.members.slice(0, 50)) {
          const uid = String(typeof item === 'string' ? item : item?.userId || '');
          if (!uid || seenUserIds.has(uid) || !validSet.has(uid)) continue;
          const role = WORKSPACE_ROLES.includes(item?.role) ? item.role : 'developer';
          memberDocs.push({
            project: project._id,
            user: uid,
            role,
            invitedBy: actorId,
            joinedAt: new Date()
          });
          seenUserIds.add(uid);
        }
      }
    }

    await WorkspaceMember.insertMany(memberDocs);

    for (const doc of memberDocs) {
      if (String(doc.user) !== actorId) {
        safeNotifyProjectInvite(doc.user, actor, project);
      }
    }

    await recordActivity({
      projectId: project._id,
      actorId,
      action: 'project.created',
      entityType: 'project',
      entityId: project._id,
      summary: `created project ${project.name} (${project.key}) using the ${template.name} template`,
      metadata: { template: templateId, visibility, memberCount: memberDocs.length }
    });
  } catch (err) {
    // Compensating rollback so standalone MongoDB never leaves half-created projects
    await WorkspaceWorkflow.deleteMany({ project: project._id }).catch(() => {});
    await WorkspaceMember.deleteMany({ project: project._id }).catch(() => {});
    await WorkspaceActivity.deleteMany({ project: project._id }).catch(() => {});
    await WorkspaceProject.deleteOne({ _id: project._id }).catch(() => {});
    throw err;
  }

  return getProjectDetail(project, actor);
}

async function listWorkspaceProjects(query, user) {
  const userId = String(user._id || user.id);
  const scope = String(query.scope || 'all').toLowerCase();
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 20));
  const includeArchived = query.includeArchived === 'true';

  const memberships = await WorkspaceMember.find({ user: userId }).lean();
  const membershipMap = new Map(memberships.map(m => [String(m.project), m]));
  const memberProjectIds = memberships.map(m => m.project);

  let filter = {};
  if (!includeArchived) {
    filter.status = 'active';
  }

  if (scope === 'mine') {
    filter._id = { $in: memberProjectIds };
  } else if (scope === 'starred') {
    const starredIds = memberships.filter(m => m.starred).map(m => m.project);
    filter._id = { $in: starredIds };
  } else if (scope === 'recent') {
    const recentIds = memberships
      .filter(m => m.lastViewedAt)
      .sort((a, b) => new Date(b.lastViewedAt) - new Date(a.lastViewedAt))
      .map(m => m.project);
    filter._id = { $in: recentIds };
  } else if (user.role !== 'admin') {
    filter.$or = [
      { _id: { $in: memberProjectIds } },
      { visibility: 'public', status: 'active' }
    ];
  }

  if (query.category && PROJECT_CATEGORIES.includes(query.category)) {
    filter.category = query.category;
  }
  if (query.template && TEMPLATE_IDS.includes(query.template)) {
    filter.template = query.template;
  }
  if (query.visibility && PROJECT_VISIBILITIES.includes(query.visibility)) {
    filter.visibility = query.visibility;
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    const searchCond = { $or: [{ name: rx }, { key: rx }, { description: rx }] };
    filter = Object.keys(filter).length > 0 ? { $and: [filter, searchCond] } : searchCond;
  }

  const [projects, total] = await Promise.all([
    WorkspaceProject.find(filter)
      .populate('owner', 'name email photo role')
      .populate('lead', 'name email photo role')
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WorkspaceProject.countDocuments(filter)
  ]);

  const projectIds = projects.map(p => p._id);

  // Batch aggregate member counts and open/total issue counts (zero N+1 queries)
  const [memberCounts, issueStats] = projectIds.length > 0
    ? await Promise.all([
      WorkspaceMember.aggregate([
        { $match: { project: { $in: projectIds } } },
        { $group: { _id: '$project', count: { $sum: 1 } } }
      ]),
      WorkspaceIssue.aggregate([
        { $match: { project: { $in: projectIds } } },
        {
          $group: {
            _id: '$project',
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } }
          }
        }
      ])
    ])
    : [[], []];

  const memberCountMap = new Map(memberCounts.map(x => [String(x._id), x.count]));
  const issueStatMap = new Map(issueStats.map(x => [String(x._id), x]));

  let enriched = projects.map(p => {
    const pid = String(p._id);
    const mem = membershipMap.get(pid);
    const stats = issueStatMap.get(pid) || { total: 0, completed: 0 };
    const effectiveRole = mem
      ? (user.role === 'admin' ? 'admin' : mem.role)
      : (user.role === 'admin' ? 'admin' : 'viewer');
    return {
      ...p,
      myRole: effectiveRole,
      starred: Boolean(mem?.starred),
      lastViewedAt: mem?.lastViewedAt || null,
      memberCount: memberCountMap.get(pid) || 0,
      issueStats: {
        total: stats.total,
        completed: stats.completed,
        open: Math.max(0, stats.total - stats.completed),
        completionPercent: stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0
      }
    };
  });

  if (scope === 'recent') {
    enriched.sort((a, b) => new Date(b.lastViewedAt || 0) - new Date(a.lastViewedAt || 0));
  }

  return {
    projects: enriched,
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit))
  };
}

async function getProjectDetail(projectDoc, user) {
  const userId = String(user._id || user.id);
  const project = await WorkspaceProject.findById(projectDoc._id)
    .populate('owner', 'name email photo role department')
    .populate('lead', 'name email photo role department')
    .lean();

  if (!project) return null;

  const [membership, workflow, memberCount] = await Promise.all([
    WorkspaceMember.findOne({ project: project._id, user: userId }).lean(),
    WorkspaceWorkflow.findOne({ project: project._id, isDefault: true }).lean(),
    WorkspaceMember.countDocuments({ project: project._id })
  ]);

  const effectiveRole = membership
    ? (user.role === 'admin' ? 'admin' : membership.role)
    : (user.role === 'admin' ? 'admin' : 'viewer');

  return {
    project: {
      ...project,
      myRole: effectiveRole,
      permissions: getPermissionsForRole(effectiveRole),
      starred: Boolean(membership?.starred),
      lastViewedAt: membership?.lastViewedAt || null,
      memberCount,
      workflow: workflow || null
    }
  };
}

async function getProjectOverview(projectId) {
  const now = new Date();

  const [
    issueAgg,
    activeSprint,
    upcomingDeadlines,
    workloadAgg,
    recentActivity,
    members
  ] = await Promise.all([
    WorkspaceIssue.aggregate([
      { $match: { project: projectId } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $eq: ['$statusCategory', 'in_progress'] }, 1, 0] } },
          todo: { $sum: { $cond: [{ $eq: ['$statusCategory', 'todo'] }, 1, 0] } },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$statusCategory', 'done'] },
                    { $ne: ['$dueDate', null] },
                    { $lt: ['$dueDate', now] }
                  ]
                },
                1,
                0
              ]
            }
          }
        }
      }
    ]),
    WorkspaceSprint.findOne({ project: projectId, status: 'active' }).lean(),
    WorkspaceIssue.find({
      project: projectId,
      statusCategory: { $ne: 'done' },
      dueDate: { $ne: null }
    })
      .select('key summary issueType priority status dueDate assignee')
      .populate('assignee', 'name photo')
      .sort({ dueDate: 1 })
      .limit(8)
      .lean(),
    WorkspaceIssue.aggregate([
      { $match: { project: projectId } },
      {
        $group: {
          _id: '$assignee',
          total: { $sum: 1 },
          open: { $sum: { $cond: [{ $ne: ['$statusCategory', 'done'] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } }
        }
      },
      { $sort: { total: -1 } },
      { $limit: 12 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'userInfo'
        }
      },
      {
        $project: {
          assigneeId: '$_id',
          total: 1,
          open: 1,
          completed: 1,
          name: { $ifNull: [{ $arrayElemAt: ['$userInfo.name', 0] }, 'Unassigned'] },
          photo: { $arrayElemAt: ['$userInfo.photo', 0] }
        }
      }
    ]),
    WorkspaceActivity.find({ project: projectId })
      .populate('actor', 'name photo role')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    WorkspaceMember.find({ project: projectId })
      .populate('user', 'name email photo role department')
      .sort({ role: 1, joinedAt: 1 })
      .limit(50)
      .lean()
  ]);

  const raw = issueAgg[0] || { total: 0, completed: 0, inProgress: 0, todo: 0, overdue: 0 };
  const open = Math.max(0, raw.total - raw.completed);
  const completionPercent = raw.total > 0 ? Math.round((raw.completed / raw.total) * 100) : 0;

  let sprintSummary = null;
  if (activeSprint) {
    const sprintStats = await WorkspaceIssue.aggregate([
      { $match: { project: projectId, sprint: activeSprint._id } },
      {
        $group: {
          _id: null,
          totalIssues: { $sum: 1 },
          completedIssues: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
          totalPoints: { $sum: { $ifNull: ['$storyPoints', 0] } },
          completedPoints: {
            $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, { $ifNull: ['$storyPoints', 0] }, 0] }
          }
        }
      }
    ]);
    const ss = sprintStats[0] || { totalIssues: 0, completedIssues: 0, totalPoints: 0, completedPoints: 0 };
    sprintSummary = {
      ...activeSprint,
      ...ss,
      progressPercent: ss.totalIssues > 0 ? Math.round((ss.completedIssues / ss.totalIssues) * 100) : 0
    };
  }

  return {
    metrics: {
      totalIssues: raw.total,
      openIssues: open,
      todoIssues: raw.todo,
      inProgressIssues: raw.inProgress,
      completedIssues: raw.completed,
      overdueIssues: raw.overdue,
      completionPercent
    },
    activeSprint: sprintSummary,
    upcomingDeadlines,
    workloadDistribution: workloadAgg,
    recentActivity,
    members
  };
}

async function listPeopleDirectory(user, search = '') {
  const { allIds } = await getAccessibleProjectIds(user);
  if (allIds.length === 0) return { people: [] };

  const pipeline = [
    { $match: { project: { $in: allIds } } },
    {
      $group: {
        _id: '$user',
        projectCount: { $sum: 1 },
        roles: { $addToSet: '$role' },
        projects: { $addToSet: '$project' }
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'userDoc'
      }
    },
    { $unwind: '$userDoc' },
    {
      $project: {
        _id: '$userDoc._id',
        name: '$userDoc.name',
        email: '$userDoc.email',
        photo: '$userDoc.photo',
        role: '$userDoc.role',
        department: '$userDoc.department',
        projectCount: 1,
        workspaceRoles: '$roles'
      }
    }
  ];

  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    pipeline.push({ $match: { $or: [{ name: rx }, { email: rx }, { department: rx }] } });
  }

  pipeline.push({ $sort: { projectCount: -1, name: 1 } }, { $limit: 100 });

  const people = await WorkspaceMember.aggregate(pipeline);
  return { people };
}

module.exports = {
  createWorkspaceProject,
  listWorkspaceProjects,
  getProjectDetail,
  getProjectOverview,
  listPeopleDirectory,
  recordActivity,
  normalizeProjectKey,
  safeNotifyProjectInvite
};
