const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceDashboard = require('../models/WorkspaceDashboard');
const WorkspaceMember = require('../models/WorkspaceMember');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceRelease = require('../models/WorkspaceRelease');
const WorkspaceActivity = require('../models/WorkspaceActivity');
const WorkspaceProject = require('../models/WorkspaceProject');
const { getAccessibleProjectIds, getProjectAccess } = require('../services/workspacePermissionService');

const WIDGET_TYPES = WorkspaceDashboard.WIDGET_TYPES;
const WIDGET_SIZES = WorkspaceDashboard.WIDGET_SIZES;
const DASHBOARD_VISIBILITIES = WorkspaceDashboard.DASHBOARD_VISIBILITIES;

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

function canViewDashboard(doc, user, memberSet) {
  const uid = String(user._id || user.id);
  if (user.role === 'admin') return true;
  if (String(doc.owner?._id || doc.owner) === uid) return true;
  if (doc.visibility === 'shared') return true;
  if (doc.visibility === 'project' && doc.project) {
    return memberSet.has(String(doc.project?._id || doc.project));
  }
  return false;
}

function normalizeWidgets(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 16).map((w, idx) => ({
    id: String(w.id || `w_${Date.now()}_${idx}`).trim().slice(0, 60),
    type: WIDGET_TYPES.includes(w.type) ? w.type : 'issue_statistics',
    title: typeof w.title === 'string' ? w.title.trim().slice(0, 80) : '',
    size: WIDGET_SIZES.includes(w.size) ? w.size : 'md',
    order: idx,
    config: (w.config && typeof w.config === 'object' && !Array.isArray(w.config)) ? w.config : {}
  }));
}

async function hydrateWidgets(dashboard, user) {
  const uid = new mongoose.Types.ObjectId(String(user._id || user.id));
  const { allIds } = await getAccessibleProjectIds(user);
  let scopeIds = allIds.map(id => new mongoose.Types.ObjectId(String(id)));
  if (dashboard.project) {
    const pid = String(dashboard.project._id || dashboard.project);
    scopeIds = scopeIds.filter(x => String(x) === pid);
  }
  if (scopeIds.length === 0) {
    return {};
  }

  const needed = new Set((dashboard.widgets || []).map(w => w.type));
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 86400000);
  const results = {};

  const jobs = [];
  if (needed.has('assigned_to_me')) {
    jobs.push(
      WorkspaceIssue.find({ project: { $in: scopeIds }, assignee: uid, statusCategory: { $ne: 'done' } })
        .select('key projectKey summary priority status dueDate')
        .sort({ dueDate: 1, updatedAt: -1 }).limit(8).lean()
        .then(items => { results.assigned_to_me = items; })
    );
  }
  if (needed.has('created_by_me')) {
    jobs.push(
      WorkspaceIssue.find({ project: { $in: scopeIds }, reporter: uid })
        .select('key projectKey summary priority status statusCategory')
        .sort({ createdAt: -1 }).limit(8).lean()
        .then(items => { results.created_by_me = items; })
    );
  }
  if (needed.has('recently_viewed')) {
    jobs.push(
      WorkspaceMember.find({ user: uid, project: { $in: scopeIds } })
        .populate('project', 'key name color icon')
        .sort({ lastViewedAt: -1 }).limit(6).lean()
        .then(rows => { results.recently_viewed = rows.map(r => r.project).filter(Boolean); })
    );
  }
  if (needed.has('sprint_progress')) {
    jobs.push(
      (async () => {
        const sprints = await WorkspaceSprint.find({ project: { $in: scopeIds }, status: 'active' }).limit(5).lean();
        const sprintIds = sprints.map(s => s._id);
        const issues = sprintIds.length > 0
          ? await WorkspaceIssue.find({ sprint: { $in: sprintIds } }).select('sprint statusCategory storyPoints').lean()
          : [];
        results.sprint_progress = sprints.map(sp => {
          const list = issues.filter(i => String(i.sprint) === String(sp._id));
          const done = list.filter(i => i.statusCategory === 'done').length;
          return {
            _id: sp._id,
            name: sp.name,
            endDate: sp.endDate,
            total: list.length,
            done,
            percent: list.length > 0 ? Math.round((done / list.length) * 100) : 0
          };
        });
      })()
    );
  }
  if (needed.has('project_progress')) {
    jobs.push(
      (async () => {
        const [projects, agg] = await Promise.all([
          WorkspaceProject.find({ _id: { $in: scopeIds } }).select('_id key name color').limit(10).lean(),
          WorkspaceIssue.aggregate([
            { $match: { project: { $in: scopeIds } } },
            { $group: { _id: '$project', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } } } }
          ])
        ]);
        const m = new Map(agg.map(a => [String(a._id), a]));
        results.project_progress = projects.map(p => {
          const st = m.get(String(p._id)) || { total: 0, done: 0 };
          return { ...p, total: st.total, done: st.done, percent: st.total > 0 ? Math.round((st.done / st.total) * 100) : 0 };
        });
      })()
    );
  }
  if (needed.has('issue_statistics')) {
    jobs.push(
      WorkspaceIssue.aggregate([
        { $match: { project: { $in: scopeIds } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            todo: { $sum: { $cond: [{ $eq: ['$statusCategory', 'todo'] }, 1, 0] } },
            in_progress: { $sum: { $cond: [{ $eq: ['$statusCategory', 'in_progress'] }, 1, 0] } },
            done: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
            highPriority: { $sum: { $cond: [{ $in: ['$priority', ['high', 'highest']] }, 1, 0] } }
          }
        }
      ]).then(rows => { results.issue_statistics = rows[0] || { total: 0, todo: 0, in_progress: 0, done: 0, highPriority: 0 }; })
    );
  }
  if (needed.has('activity_stream')) {
    jobs.push(
      WorkspaceActivity.find({ project: { $in: scopeIds } })
        .populate('actor', 'name photo')
        .populate('project', 'key')
        .sort({ createdAt: -1 }).limit(10).lean()
        .then(items => { results.activity_stream = items; })
    );
  }
  if (needed.has('team_workload')) {
    jobs.push(
      WorkspaceIssue.aggregate([
        { $match: { project: { $in: scopeIds }, statusCategory: { $ne: 'done' } } },
        { $group: { _id: '$assignee', open: { $sum: 1 } } },
        { $sort: { open: -1 } },
        { $limit: 8 },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, name: { $ifNull: ['$user.name', 'Unassigned'] }, open: 1 } }
      ]).then(rows => { results.team_workload = rows; })
    );
  }
  if (needed.has('upcoming_deadlines')) {
    jobs.push(
      WorkspaceIssue.find({ project: { $in: scopeIds }, statusCategory: { $ne: 'done' }, dueDate: { $gte: now, $lte: nextWeek } })
        .select('key projectKey summary dueDate priority')
        .sort({ dueDate: 1 }).limit(8).lean()
        .then(items => { results.upcoming_deadlines = items; })
    );
  }
  if (needed.has('overdue_issues')) {
    jobs.push(
      WorkspaceIssue.find({ project: { $in: scopeIds }, statusCategory: { $ne: 'done' }, dueDate: { $lt: now, $ne: null } })
        .select('key projectKey summary dueDate priority')
        .sort({ dueDate: 1 }).limit(8).lean()
        .then(items => { results.overdue_issues = items; })
    );
  }
  if (needed.has('epic_progress')) {
    jobs.push(
      (async () => {
        const epics = await WorkspaceIssue.find({ project: { $in: scopeIds }, issueType: 'epic' }).select('key projectKey summary').limit(6).lean();
        const agg = epics.length > 0
          ? await WorkspaceIssue.aggregate([
            { $match: { epic: { $in: epics.map(e => e._id) } } },
            { $group: { _id: '$epic', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } } } }
          ])
          : [];
        const m = new Map(agg.map(a => [String(a._id), a]));
        results.epic_progress = epics.map(ep => {
          const st = m.get(String(ep._id)) || { total: 0, done: 0 };
          return { ...ep, total: st.total, done: st.done, percent: st.total > 0 ? Math.round((st.done / st.total) * 100) : 0 };
        });
      })()
    );
  }
  if (needed.has('release_progress')) {
    jobs.push(
      (async () => {
        const rels = await WorkspaceRelease.find({ project: { $in: scopeIds } }).sort({ releaseDate: 1 }).limit(6).lean();
        const agg = rels.length > 0
          ? await WorkspaceIssue.aggregate([
            { $match: { project: { $in: scopeIds }, fixVersions: { $exists: true, $ne: [] } } },
            { $unwind: '$fixVersions' },
            { $group: { _id: { p: '$project', v: '$fixVersions' }, total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } } } }
          ])
          : [];
        const m = new Map(agg.map(a => [`${a._id.p}:${a._id.v}`, a]));
        results.release_progress = rels.map(r => {
          const st = m.get(`${r.project}:${r.name}`) || { total: 0, done: 0 };
          return { _id: r._id, name: r.name, status: r.status, total: st.total, done: st.done, percent: st.total > 0 ? Math.round((st.done / st.total) * 100) : 0 };
        });
      })()
    );
  }

  await Promise.all(jobs);
  return results;
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const uid = new mongoose.Types.ObjectId(String(req.user._id || req.user.id));
    const memberships = await WorkspaceMember.find({ user: uid }).select('project').lean();
    const memberProjectIds = memberships.map(m => m.project);

    const visibilityOr = [{ owner: uid }, { visibility: 'shared' }];
    if (memberProjectIds.length > 0) visibilityOr.push({ visibility: 'project', project: { $in: memberProjectIds } });

    const docs = await WorkspaceDashboard.find({ $or: visibilityOr })
      .populate('owner', 'name photo')
      .populate('project', 'key name color')
      .sort({ isDefault: -1, updatedAt: -1 })
      .limit(50)
      .lean();

    const dashboards = docs.map(d => ({
      ...d,
      isOwner: String(d.owner?._id || d.owner) === String(uid)
    }));

    return res.json({ success: true, dashboards, widgetTypes: WIDGET_TYPES });
  } catch (err) {
    return sendError(res, err, 'Unable to load dashboards.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const uid = String(req.user._id || req.user.id);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ success: false, message: 'Dashboard name must be 2–100 characters.' });
    }
    const visibility = DASHBOARD_VISIBILITIES.includes(req.body?.visibility) ? req.body.visibility : 'private';
    let projectId = null;
    if (req.body?.projectId) {
      const access = await getProjectAccess(String(req.body.projectId), req.user);
      if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
      projectId = access.project._id;
    } else if (visibility === 'project') {
      return res.status(400).json({ success: false, message: 'Project visibility requires selecting a project.' });
    }

    const defaultWidgets = [
      { id: 'w_stats', type: 'issue_statistics', title: 'Issue Statistics', size: 'full', order: 0 },
      { id: 'w_assigned', type: 'assigned_to_me', title: 'Assigned to Me', size: 'md', order: 1 },
      { id: 'w_sprint', type: 'sprint_progress', title: 'Active Sprint Progress', size: 'md', order: 2 },
      { id: 'w_workload', type: 'team_workload', title: 'Team Workload', size: 'md', order: 3 },
      { id: 'w_activity', type: 'activity_stream', title: 'Recent Activity', size: 'md', order: 4 }
    ];

    if (req.body?.isDefault) {
      await WorkspaceDashboard.updateMany({ owner: uid }, { $set: { isDefault: false } });
    }

    const created = await WorkspaceDashboard.create({
      name,
      description: typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '',
      owner: uid,
      project: projectId,
      visibility,
      isDefault: Boolean(req.body?.isDefault),
      widgets: Array.isArray(req.body?.widgets) && req.body.widgets.length > 0 ? normalizeWidgets(req.body.widgets) : defaultWidgets
    });

    const populated = await WorkspaceDashboard.findById(created._id)
      .populate('owner', 'name photo')
      .populate('project', 'key name color')
      .lean();

    return res.status(201).json({ success: true, dashboard: { ...populated, isOwner: true } });
  } catch (err) {
    return sendError(res, err, 'Unable to create dashboard.');
  }
});

router.get('/:dashboardId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.dashboardId)) {
      return res.status(400).json({ success: false, message: 'Invalid dashboard ID.' });
    }
    const doc = await WorkspaceDashboard.findById(req.params.dashboardId)
      .populate('owner', 'name photo')
      .populate('project', 'key name color')
      .lean();
    if (!doc) return res.status(404).json({ success: false, message: 'Dashboard not found.' });

    const uid = String(req.user._id || req.user.id);
    const memberships = await WorkspaceMember.find({ user: uid }).select('project').lean();
    const memberSet = new Set(memberships.map(m => String(m.project)));
    if (!canViewDashboard(doc, req.user, memberSet)) {
      return res.status(403).json({ success: false, message: 'You do not have access to this dashboard.' });
    }

    const widgetData = await hydrateWidgets(doc, req.user);
    return res.json({
      success: true,
      dashboard: { ...doc, isOwner: String(doc.owner?._id || doc.owner) === uid },
      widgetData
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load dashboard.');
  }
});

router.put('/:dashboardId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.dashboardId)) {
      return res.status(400).json({ success: false, message: 'Invalid dashboard ID.' });
    }
    const doc = await WorkspaceDashboard.findById(req.params.dashboardId);
    if (!doc) return res.status(404).json({ success: false, message: 'Dashboard not found.' });
    const uid = String(req.user._id || req.user.id);
    if (String(doc.owner) !== uid && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only the dashboard owner can edit it.' });
    }

    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) doc.name = req.body.name.trim().slice(0, 100);
    if (typeof req.body?.description === 'string') doc.description = req.body.description.trim().slice(0, 500);
    if (req.body?.visibility && DASHBOARD_VISIBILITIES.includes(req.body.visibility)) {
      if (req.body.visibility === 'project' && !doc.project) {
        return res.status(400).json({ success: false, message: 'Project visibility requires a linked project.' });
      }
      doc.visibility = req.body.visibility;
    }
    if (req.body?.isDefault === true) {
      await WorkspaceDashboard.updateMany({ owner: doc.owner, _id: { $ne: doc._id } }, { $set: { isDefault: false } });
      doc.isDefault = true;
    } else if (req.body?.isDefault === false) {
      doc.isDefault = false;
    }
    if (Array.isArray(req.body?.widgets)) {
      doc.widgets = normalizeWidgets(req.body.widgets);
    }

    await doc.save();
    const populated = await WorkspaceDashboard.findById(doc._id)
      .populate('owner', 'name photo')
      .populate('project', 'key name color')
      .lean();
    return res.json({ success: true, dashboard: { ...populated, isOwner: String(doc.owner) === uid } });
  } catch (err) {
    return sendError(res, err, 'Unable to update dashboard.');
  }
});

router.delete('/:dashboardId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.dashboardId)) {
      return res.status(400).json({ success: false, message: 'Invalid dashboard ID.' });
    }
    const doc = await WorkspaceDashboard.findById(req.params.dashboardId);
    if (!doc) return res.status(404).json({ success: false, message: 'Dashboard not found.' });
    const uid = String(req.user._id || req.user.id);
    if (String(doc.owner) !== uid && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only the dashboard owner can delete it.' });
    }
    await WorkspaceDashboard.deleteOne({ _id: doc._id });
    return res.json({ success: true, deleted: true });
  } catch (err) {
    return sendError(res, err, 'Unable to delete dashboard.');
  }
});

module.exports = router;

