const mongoose = require('mongoose');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceSavedFilter = require('../models/WorkspaceSavedFilter');
const WorkspaceMember = require('../models/WorkspaceMember');
const User = require('../models/User');
const escapeRegex = require('../utils/escapeRegex');
const { getAccessibleProjectIds, getProjectAccess } = require('./workspacePermissionService');
const {
  parseJql,
  translateAstToMongo,
  parseSortSpec,
  PRIORITIES
} = require('../utils/workspaceQueryParser');

const ALLOWED_COLUMNS = WorkspaceSavedFilter.ALLOWED_COLUMNS;
const FILTER_VISIBILITIES = WorkspaceSavedFilter.FILTER_VISIBILITIES;

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function collectLiterals(node, target = []) {
  if (!node) return target;
  if (node.type === 'logical') {
    collectLiterals(node.left, target);
    collectLiterals(node.right, target);
    return target;
  }
  const vals = node.values || (node.value ? [node.value] : []);
  for (const v of vals) {
    if (v?.kind === 'literal' && v.value) {
      target.push({ fieldType: node.fieldType, value: String(v.value).trim() });
    }
  }
  return target;
}

async function buildResolutionContext(accessibleProjectIds, ast, user) {
  const userId = String(user._id || user.id);
  const literals = collectLiterals(ast);

  const [projects, sprints, epics] = await Promise.all([
    WorkspaceProject.find({ _id: { $in: accessibleProjectIds } })
      .select('_id key name statuses')
      .lean(),
    literals.some(l => l.fieldType === 'sprint')
      ? WorkspaceSprint.find({ project: { $in: accessibleProjectIds } }).select('_id name').limit(200).lean()
      : Promise.resolve([]),
    literals.some(l => l.fieldType === 'epic')
      ? WorkspaceIssue.find({ project: { $in: accessibleProjectIds }, issueType: 'epic' }).select('_id key summary').limit(200).lean()
      : Promise.resolve([])
  ]);

  const userTerms = literals.filter(l => l.fieldType === 'user').map(l => l.value).filter(v => v.toLowerCase() !== 'unassigned');
  let matchedUsers = [];
  if (userTerms.length > 0) {
    const objectIds = userTerms.filter(t => mongoose.Types.ObjectId.isValid(t));
    const textTerms = userTerms.filter(t => !mongoose.Types.ObjectId.isValid(t));
    const orClauses = [];
    if (objectIds.length > 0) orClauses.push({ _id: { $in: objectIds } });
    for (const term of textTerms.slice(0, 15)) {
      const rx = new RegExp(`^${escapeRegex(term)}$`, 'i');
      orClauses.push({ name: rx }, { email: rx });
    }
    if (orClauses.length > 0) {
      matchedUsers = await User.find({ $or: orClauses }).select('_id name email').limit(50).lean();
    }
  }

  return {
    userId,
    resolveProjects(val) {
      const v = val.toLowerCase();
      return projects
        .filter(p => p.key.toLowerCase() === v || p.name.toLowerCase() === v || String(p._id) === val)
        .map(p => p._id);
    },
    resolveStatuses(val) {
      const v = val.toLowerCase();
      const ids = new Set();
      for (const p of projects) {
        for (const s of (p.statuses || [])) {
          if (s.id.toLowerCase() === v || s.name.toLowerCase() === v) {
            ids.add(s.id);
          }
        }
      }
      if (ids.size === 0) ids.add(val.toLowerCase().replace(/\s+/g, '_'));
      return Array.from(ids);
    },
    resolveUsers(val) {
      const v = val.toLowerCase();
      return matchedUsers
        .filter(u => String(u._id) === val || (u.name && u.name.toLowerCase() === v) || (u.email && u.email.toLowerCase() === v))
        .map(u => u._id);
    },
    resolveSprints(val) {
      const v = val.toLowerCase();
      return sprints
        .filter(s => String(s._id) === val || (s.name && s.name.toLowerCase() === v))
        .map(s => s._id);
    },
    resolveEpics(val) {
      const v = val.toLowerCase();
      return epics
        .filter(e => String(e._id) === val || e.key.toLowerCase() === v || e.summary.toLowerCase() === v)
        .map(e => e._id);
    }
  };
}

function buildBasicMongoFilter(basic = {}, userId, accessibleProjects = []) {
  const clause = {};
  if (!basic || typeof basic !== 'object') return clause;

  if (basic.project && typeof basic.project === 'string') {
    const target = accessibleProjects.find(p => p.key.toLowerCase() === basic.project.toLowerCase() || String(p._id) === basic.project);
    clause.project = target ? target._id : { $in: [] };
  }
  if (basic.status && typeof basic.status === 'string') {
    clause.status = { $in: basic.status.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20) };
  }
  if (basic.priority && typeof basic.priority === 'string') {
    const list = basic.priority.split(',').map(p => p.trim()).filter(p => PRIORITIES.includes(p));
    if (list.length > 0) clause.priority = { $in: list };
  }
  if (basic.issueType && typeof basic.issueType === 'string') {
    clause.issueType = { $in: basic.issueType.split(',').map(t => t.trim()).filter(Boolean).slice(0, 20) };
  }
  if (basic.assignee) {
    if (basic.assignee === 'me') clause.assignee = new mongoose.Types.ObjectId(userId);
    else if (basic.assignee === 'unassigned') clause.assignee = null;
    else if (mongoose.Types.ObjectId.isValid(String(basic.assignee))) clause.assignee = new mongoose.Types.ObjectId(String(basic.assignee));
  }
  if (basic.label && typeof basic.label === 'string' && basic.label.trim()) {
    clause.labels = basic.label.trim().slice(0, 40);
  }
  if (basic.search && typeof basic.search === 'string' && basic.search.trim()) {
    const rx = new RegExp(escapeRegex(basic.search.trim().slice(0, 80)), 'i');
    clause.$or = [{ key: rx }, { summary: rx }, { description: rx }, { labels: rx }];
  }
  return clause;
}

async function searchIssuesAdvanced(payload, user) {
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(payload.limit, 10) || 25));
  const userId = String(user._id || user.id);

  const { allIds } = await getAccessibleProjectIds(user);
  if (allIds.length === 0) {
    return { issues: [], total: 0, page, limit, pages: 1, parsedOrderBy: [] };
  }

  const accessibleObjectIds = allIds.map(id => new mongoose.Types.ObjectId(String(id)));
  const andClauses = [{ project: { $in: accessibleObjectIds } }];

  let parsedOrderBy = [];
  if (payload.jql && typeof payload.jql === 'string' && payload.jql.trim()) {
    const parsed = parseJql(payload.jql);
    parsedOrderBy = parsed.orderBy || [];
    if (parsed.ast) {
      const ctx = await buildResolutionContext(accessibleObjectIds, parsed.ast, user);
      // Convert any string ObjectIds inside ctx results to real ObjectIds for aggregate compatibility
      const origProjects = ctx.resolveProjects;
      const origUsers = ctx.resolveUsers;
      const origSprints = ctx.resolveSprints;
      const origEpics = ctx.resolveEpics;
      ctx.resolveProjects = (v) => origProjects(v).map(id => new mongoose.Types.ObjectId(String(id)));
      ctx.resolveUsers = (v) => origUsers(v).map(id => new mongoose.Types.ObjectId(String(id)));
      ctx.resolveSprints = (v) => origSprints(v).map(id => new mongoose.Types.ObjectId(String(id)));
      ctx.resolveEpics = (v) => origEpics(v).map(id => new mongoose.Types.ObjectId(String(id)));
      ctx.userId = new mongoose.Types.ObjectId(userId);
      const translated = translateAstToMongo(parsed.ast, ctx);
      if (translated && Object.keys(translated).length > 0) {
        andClauses.push(translated);
      }
    }
  } else if (payload.basicFilters && typeof payload.basicFilters === 'object') {
    const accessibleProjects = await WorkspaceProject.find({ _id: { $in: accessibleObjectIds } }).select('_id key').lean();
    const basicClause = buildBasicMongoFilter(payload.basicFilters, userId, accessibleProjects);
    if (Object.keys(basicClause).length > 0) {
      andClauses.push(basicClause);
    }
  }

  const finalMatch = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };
  const effectiveSort = parsedOrderBy.length > 0
    ? parsedOrderBy
    : parseSortSpec(payload.sort || 'updated DESC');
  const usesPrioritySort = effectiveSort.some(s => s.field === 'priority');

  const sortDoc = {};
  for (const s of effectiveSort) {
    const key = s.field === 'priority' ? '_priorityRank' : s.field;
    sortDoc[key] = s.dir === 'ASC' ? 1 : -1;
  }
  if (!sortDoc.createdAt && !sortDoc.issueNumber) {
    sortDoc.createdAt = -1;
  }

  let issues = [];
  let total = 0;

  if (usesPrioritySort) {
    const aggResult = await WorkspaceIssue.aggregate([
      { $match: finalMatch },
      {
        $addFields: {
          _priorityRank: {
            $switch: {
              branches: [
                { case: { $eq: ['$priority', 'lowest'] }, then: 1 },
                { case: { $eq: ['$priority', 'low'] }, then: 2 },
                { case: { $eq: ['$priority', 'medium'] }, then: 3 },
                { case: { $eq: ['$priority', 'high'] }, then: 4 },
                { case: { $eq: ['$priority', 'highest'] }, then: 5 }
              ],
              default: 3
            }
          }
        }
      },
      { $sort: sortDoc },
      {
        $facet: {
          rows: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                project: 1, projectKey: 1, issueNumber: 1, key: 1, summary: 1,
                issueType: 1, status: 1, statusCategory: 1, priority: 1,
                assignee: 1, reporter: 1, epic: 1, sprint: 1, labels: 1,
                storyPoints: 1, dueDate: 1, createdAt: 1, updatedAt: 1
              }
            }
          ],
          count: [{ $count: 'total' }]
        }
      }
    ]);
    const rows = aggResult[0]?.rows || [];
    total = aggResult[0]?.count?.[0]?.total || 0;
    issues = await WorkspaceIssue.populate(rows, [
      { path: 'assignee', select: 'name photo role' },
      { path: 'reporter', select: 'name photo role' },
      { path: 'epic', select: 'key summary' },
      { path: 'sprint', select: 'name status' }
    ]);
  } else {
    [issues, total] = await Promise.all([
      WorkspaceIssue.find(finalMatch)
        .select('project projectKey issueNumber key summary issueType status statusCategory priority assignee reporter epic sprint labels storyPoints dueDate createdAt updatedAt')
        .populate('assignee', 'name photo role')
        .populate('reporter', 'name photo role')
        .populate('epic', 'key summary')
        .populate('sprint', 'name status')
        .sort(sortDoc)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      WorkspaceIssue.countDocuments(finalMatch)
    ]);
  }

  return {
    issues,
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
    parsedOrderBy: effectiveSort
  };
}

function canViewFilter(filterDoc, user, memberProjectIdSet = new Set()) {
  const userId = String(user._id || user.id);
  if (user.role === 'admin') return true;
  if (String(filterDoc.owner?._id || filterDoc.owner) === userId) return true;
  if (filterDoc.visibility === 'shared') return true;
  if (filterDoc.visibility === 'project' && filterDoc.project) {
    const pid = String(filterDoc.project?._id || filterDoc.project);
    return memberProjectIdSet.has(pid);
  }
  return false;
}

function cleanBasicFilters(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  const allow = ['search', 'project', 'status', 'priority', 'issueType', 'assignee', 'label'];
  for (const k of allow) {
    if (typeof raw[k] === 'string' && raw[k].trim()) {
      out[k] = raw[k].trim().slice(0, 120);
    }
  }
  return out;
}

function cleanColumns(arr) {
  if (!Array.isArray(arr) || arr.length === 0) {
    return ['key', 'summary', 'issueType', 'status', 'priority', 'assignee', 'storyPoints', 'dueDate'];
  }
  const filtered = Array.from(new Set(arr.filter(c => ALLOWED_COLUMNS.includes(c))));
  return filtered.length > 0 ? filtered : ['key', 'summary', 'status'];
}

async function listFilters(query, user) {
  const userId = String(user._id || user.id);
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const memberships = await WorkspaceMember.find({ user: userObjectId }).select('project').lean();
  const memberProjectIds = memberships.map(m => m.project);

  const scope = query.scope || 'all';
  const visibilityOr = [
    { owner: userObjectId },
    { visibility: 'shared' }
  ];
  if (memberProjectIds.length > 0) {
    visibilityOr.push({ visibility: 'project', project: { $in: memberProjectIds } });
  }

  let dbFilter = { $or: visibilityOr };
  let sortSpec = { updatedAt: -1 };

  if (scope === 'mine') {
    dbFilter = { owner: userObjectId };
  } else if (scope === 'starred') {
    dbFilter = { $and: [{ $or: visibilityOr }, { starredBy: userObjectId }] };
  } else if (scope === 'shared') {
    dbFilter = {
      $or: [
        { visibility: 'shared' },
        ...(memberProjectIds.length > 0 ? [{ visibility: 'project', project: { $in: memberProjectIds } }] : [])
      ]
    };
  } else if (scope === 'recent') {
    dbFilter = { owner: userObjectId };
    sortSpec = { lastUsedAt: -1 };
  }

  if (query.projectId) {
    const access = await getProjectAccess(String(query.projectId), user);
    if (!access.allowed) throw makeHttpError(access.status, access.message);
    dbFilter = { $and: [dbFilter, { project: access.project._id }] };
  }

  const docs = await WorkspaceSavedFilter.find(dbFilter)
    .populate('owner', 'name photo')
    .populate('project', 'key name color')
    .sort(sortSpec)
    .limit(100)
    .lean();

  const filters = docs.map(f => ({
    ...f,
    isStarred: (f.starredBy || []).some(id => String(id) === userId),
    isOwner: String(f.owner?._id || f.owner) === userId,
    starredCount: (f.starredBy || []).length,
    starredBy: undefined
  }));

  return { filters };
}

async function createFilter(payload, user) {
  const userId = String(user._id || user.id);
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw makeHttpError(400, 'Filter name must be between 2 and 100 characters.');
  }

  const jql = typeof payload.jql === 'string' ? payload.jql.trim() : '';
  if (jql) {
    parseJql(jql); // throws QuerySyntaxError (400) if invalid
  }

  const visibility = FILTER_VISIBILITIES.includes(payload.visibility) ? payload.visibility : 'private';
  let projectId = null;
  if (payload.projectId) {
    const access = await getProjectAccess(String(payload.projectId), user);
    if (!access.allowed) throw makeHttpError(access.status, access.message);
    projectId = access.project._id;
  } else if (visibility === 'project') {
    throw makeHttpError(400, 'Project visibility requires selecting a project.');
  }

  const doc = await WorkspaceSavedFilter.create({
    name,
    description: typeof payload.description === 'string' ? payload.description.trim().slice(0, 500) : '',
    owner: userId,
    project: projectId,
    jql,
    basicFilters: cleanBasicFilters(payload.basicFilters),
    columns: cleanColumns(payload.columns),
    sort: typeof payload.sort === 'string' ? payload.sort.trim().slice(0, 80) : 'updated DESC',
    visibility,
    lastUsedAt: new Date()
  });

  const populated = await WorkspaceSavedFilter.findById(doc._id)
    .populate('owner', 'name photo')
    .populate('project', 'key name color')
    .lean();

  return { ...populated, isStarred: false, isOwner: true, starredCount: 0 };
}

async function getFilterById(filterId, user) {
  if (!mongoose.Types.ObjectId.isValid(filterId)) {
    throw makeHttpError(400, 'Invalid filter ID.');
  }
  const doc = await WorkspaceSavedFilter.findById(filterId)
    .populate('owner', 'name photo')
    .populate('project', 'key name color');
  if (!doc) throw makeHttpError(404, 'Saved filter not found.');

  const userId = String(user._id || user.id);
  const memberships = await WorkspaceMember.find({ user: userId }).select('project').lean();
  const memberSet = new Set(memberships.map(m => String(m.project)));

  if (!canViewFilter(doc, user, memberSet)) {
    throw makeHttpError(403, 'You do not have access to this filter.');
  }

  if (String(doc.owner?._id || doc.owner) === userId) {
    doc.lastUsedAt = new Date();
    await doc.save();
  }

  const obj = doc.toObject();
  return {
    ...obj,
    isStarred: (obj.starredBy || []).some(id => String(id) === userId),
    isOwner: String(obj.owner?._id || obj.owner) === userId,
    starredCount: (obj.starredBy || []).length,
    starredBy: undefined
  };
}

async function updateFilter(filterId, payload, user) {
  if (!mongoose.Types.ObjectId.isValid(filterId)) throw makeHttpError(400, 'Invalid filter ID.');
  const doc = await WorkspaceSavedFilter.findById(filterId);
  if (!doc) throw makeHttpError(404, 'Saved filter not found.');
  const userId = String(user._id || user.id);
  if (String(doc.owner) !== userId && user.role !== 'admin') {
    throw makeHttpError(403, 'Only the filter owner can edit this filter.');
  }

  if (typeof payload.name === 'string') {
    const trimmed = payload.name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) throw makeHttpError(400, 'Filter name must be 2–100 characters.');
    doc.name = trimmed;
  }
  if (typeof payload.description === 'string') doc.description = payload.description.trim().slice(0, 500);
  if (typeof payload.jql === 'string') {
    const trimmed = payload.jql.trim();
    if (trimmed) parseJql(trimmed);
    doc.jql = trimmed;
  }
  if (payload.basicFilters !== undefined) doc.basicFilters = cleanBasicFilters(payload.basicFilters);
  if (payload.columns !== undefined) doc.columns = cleanColumns(payload.columns);
  if (typeof payload.sort === 'string') doc.sort = payload.sort.trim().slice(0, 80);
  if (payload.visibility !== undefined && FILTER_VISIBILITIES.includes(payload.visibility)) {
    if (payload.visibility === 'project' && !doc.project && !payload.projectId) {
      throw makeHttpError(400, 'Project visibility requires a project.');
    }
    doc.visibility = payload.visibility;
  }
  if (payload.projectId !== undefined) {
    if (!payload.projectId) {
      doc.project = null;
    } else {
      const access = await getProjectAccess(String(payload.projectId), user);
      if (!access.allowed) throw makeHttpError(access.status, access.message);
      doc.project = access.project._id;
    }
  }

  await doc.save();
  const populated = await WorkspaceSavedFilter.findById(doc._id)
    .populate('owner', 'name photo')
    .populate('project', 'key name color')
    .lean();

  return {
    ...populated,
    isStarred: (populated.starredBy || []).some(id => String(id) === userId),
    isOwner: String(populated.owner?._id || populated.owner) === userId,
    starredCount: (populated.starredBy || []).length,
    starredBy: undefined
  };
}

async function deleteFilter(filterId, user) {
  if (!mongoose.Types.ObjectId.isValid(filterId)) throw makeHttpError(400, 'Invalid filter ID.');
  const doc = await WorkspaceSavedFilter.findById(filterId);
  if (!doc) throw makeHttpError(404, 'Saved filter not found.');
  const userId = String(user._id || user.id);
  if (String(doc.owner) !== userId && user.role !== 'admin') {
    throw makeHttpError(403, 'Only the filter owner can delete this filter.');
  }
  await WorkspaceSavedFilter.deleteOne({ _id: doc._id });
  return { deleted: true };
}

async function toggleStarFilter(filterId, user) {
  if (!mongoose.Types.ObjectId.isValid(filterId)) throw makeHttpError(400, 'Invalid filter ID.');
  const doc = await WorkspaceSavedFilter.findById(filterId);
  if (!doc) throw makeHttpError(404, 'Saved filter not found.');
  const userId = String(user._id || user.id);
  const memberships = await WorkspaceMember.find({ user: userId }).select('project').lean();
  const memberSet = new Set(memberships.map(m => String(m.project)));
  if (!canViewFilter(doc, user, memberSet)) {
    throw makeHttpError(403, 'You do not have access to this filter.');
  }

  const already = (doc.starredBy || []).some(id => String(id) === userId);
  if (already) {
    doc.starredBy = doc.starredBy.filter(id => String(id) !== userId);
  } else {
    doc.starredBy.push(userId);
  }
  await doc.save();
  return { starred: !already, starredCount: doc.starredBy.length };
}

module.exports = {
  searchIssuesAdvanced,
  listFilters,
  createFilter,
  getFilterById,
  updateFilter,
  deleteFilter,
  toggleStarFilter,
  ALLOWED_COLUMNS
};
