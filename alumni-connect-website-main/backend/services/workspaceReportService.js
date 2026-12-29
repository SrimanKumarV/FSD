const mongoose = require('mongoose');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceRelease = require('../models/WorkspaceRelease');
const cache = require('../utils/cache');
const { getProjectAccess, hasPermission } = require('./workspacePermissionService');

const REPORT_CACHE_TTL_SECONDS = 60;
const DAY_MS = 86400000;

const SUPPORTED_REPORTS = [
  'burndown',
  'burnup',
  'velocity',
  'cumulative_flow',
  'control_chart',
  'created_vs_resolved',
  'resolution_time',
  'workload',
  'epic_progress',
  'version_report',
  'project_completion'
];

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function dayKey(d) {
  return new Date(d).toISOString().slice(0, 10);
}

function enumerateDays(startDate, endDate, maxDays = 90) {
  const start = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
  const end = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));
  const totalSpan = Math.max(0, Math.floor((end - start) / DAY_MS));
  const step = totalSpan >= maxDays ? Math.ceil((totalSpan + 1) / maxDays) : 1;
  const days = [];
  for (let i = 0; i <= totalSpan; i += step) {
    days.push(new Date(start.getTime() + i * DAY_MS));
  }
  const lastKey = dayKey(end);
  if (days.length === 0 || dayKey(days[days.length - 1]) !== lastKey) {
    days.push(end);
  }
  return days;
}

function parseDateRange(query) {
  const now = new Date();
  let to = query.to ? new Date(query.to) : now;
  if (Number.isNaN(to.getTime())) to = now;
  let from = query.from ? new Date(query.from) : new Date(to.getTime() - 29 * DAY_MS);
  if (Number.isNaN(from.getTime())) from = new Date(to.getTime() - 29 * DAY_MS);
  if (from > to) {
    const tmp = from;
    from = to;
    to = tmp;
  }
  if (to - from > 365 * DAY_MS) {
    from = new Date(to.getTime() - 365 * DAY_MS);
  }
  return { from, to };
}

async function safeCacheGet(key) {
  try {
    return await cache.get(key);
  } catch {
    return undefined;
  }
}

async function safeCacheSet(key, value, ttl) {
  try {
    await cache.set(key, value, ttl);
  } catch {
    // Cache unavailability must never break report endpoints
  }
}

async function pickTargetSprint(projectId, sprintId) {
  if (sprintId && mongoose.Types.ObjectId.isValid(String(sprintId))) {
    const found = await WorkspaceSprint.findOne({ _id: sprintId, project: projectId }).lean();
    if (found) return found;
  }
  const active = await WorkspaceSprint.findOne({ project: projectId, status: 'active' }).lean();
  if (active) return active;
  return WorkspaceSprint.findOne({ project: projectId }).sort({ startDate: -1, createdAt: -1 }).lean();
}

async function buildSprintCurve(projectId, sprintId) {
  const sprint = await pickTargetSprint(projectId, sprintId);
  if (!sprint) {
    return { sprint: null, unit: 'points', points: [], summary: { totalScope: 0, completed: 0, remaining: 0 } };
  }

  const issues = await WorkspaceIssue.find({ project: projectId, sprint: sprint._id })
    .select('storyPoints statusCategory createdAt resolvedAt')
    .limit(500)
    .lean();

  const totalPoints = issues.reduce((sum, i) => sum + (Number(i.storyPoints) || 0), 0);
  const usePoints = totalPoints > 0;
  const weight = (i) => (usePoints ? (Number(i.storyPoints) || 0) : 1);

  const start = sprint.startDate ? new Date(sprint.startDate) : (sprint.startedAt ? new Date(sprint.startedAt) : new Date(sprint.createdAt));
  const end = sprint.endDate ? new Date(sprint.endDate) : new Date(start.getTime() + 13 * DAY_MS);
  const days = enumerateDays(start, end, 45);
  const totalScope = issues.reduce((sum, i) => sum + weight(i), 0);

  const series = days.map((d, idx) => {
    const endOfDay = new Date(d.getTime() + DAY_MS - 1);
    const scopeAtDay = issues
      .filter(i => new Date(i.createdAt) <= endOfDay)
      .reduce((s, i) => s + weight(i), 0);
    const completedAtDay = issues
      .filter(i => i.statusCategory === 'done' && i.resolvedAt && new Date(i.resolvedAt) <= endOfDay)
      .reduce((s, i) => s + weight(i), 0);
    const remaining = Math.max(0, totalScope - completedAtDay);
    const ideal = days.length > 1
      ? Number((totalScope * (1 - idx / (days.length - 1))).toFixed(1))
      : 0;
    return {
      date: dayKey(d),
      ideal,
      remaining: Number(remaining.toFixed(1)),
      scope: Number(Math.max(scopeAtDay, completedAtDay).toFixed(1)),
      completed: Number(completedAtDay.toFixed(1))
    };
  });

  const doneTotal = issues
    .filter(i => i.statusCategory === 'done')
    .reduce((s, i) => s + weight(i), 0);

  return {
    sprint: {
      _id: sprint._id,
      name: sprint.name,
      status: sprint.status,
      startDate: sprint.startDate,
      endDate: sprint.endDate
    },
    unit: usePoints ? 'points' : 'issues',
    series,
    summary: {
      totalScope: Number(totalScope.toFixed(1)),
      completed: Number(doneTotal.toFixed(1)),
      remaining: Number(Math.max(0, totalScope - doneTotal).toFixed(1))
    }
  };
}

async function generateReport(projectIdentifier, reportType, query, user) {
  if (!SUPPORTED_REPORTS.includes(reportType)) {
    throw makeHttpError(400, `Unsupported report type "${reportType}".`);
  }

  const access = await getProjectAccess(String(projectIdentifier), user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'view_reports')) {
    throw makeHttpError(403, 'You do not have permission to view reports for this project.');
  }

  const project = access.project;
  const { from, to } = parseDateRange(query);
  const sprintKey = query.sprintId ? String(query.sprintId) : 'auto';
  const cacheKey = `ws:report:${project._id}:${reportType}:${sprintKey}:${dayKey(from)}:${dayKey(to)}`;

  if (query.fresh !== 'true' && process.env.NODE_ENV !== 'test') {
    const cached = await safeCacheGet(cacheKey);
    if (cached) return { ...cached, cached: true };
  }

  let data = null;

  if (reportType === 'burndown' || reportType === 'burnup') {
    data = await buildSprintCurve(project._id, query.sprintId);
  } else if (reportType === 'velocity') {
    const sprints = await WorkspaceSprint.find({
      project: project._id,
      status: { $in: ['completed', 'active'] }
    })
      .sort({ completedAt: -1, startDate: -1, createdAt: -1 })
      .limit(10)
      .lean();
    const reversed = sprints.reverse();
    const liveIds = reversed.filter(s => s.status !== 'completed').map(s => s._id);
    const liveIssues = liveIds.length > 0
      ? await WorkspaceIssue.find({ project: project._id, sprint: { $in: liveIds } })
        .select('sprint storyPoints statusCategory')
        .lean()
      : [];

    const series = reversed.map(sp => {
      if (sp.status === 'completed' && sp.completedSummary) {
        return {
          sprint: sp.name,
          status: sp.status,
          committed: sp.completedSummary.committedPoints || sp.committedPoints || 0,
          completed: sp.completedSummary.completedPoints || sp.completedPoints || 0,
          committedIssues: sp.completedSummary.totalIssues || 0,
          completedIssues: sp.completedSummary.completedIssues || 0
        };
      }
      const matched = liveIssues.filter(i => String(i.sprint) === String(sp._id));
      return {
        sprint: sp.name,
        status: sp.status,
        committed: matched.reduce((s, i) => s + (Number(i.storyPoints) || 0), 0),
        completed: matched.filter(i => i.statusCategory === 'done').reduce((s, i) => s + (Number(i.storyPoints) || 0), 0),
        committedIssues: matched.length,
        completedIssues: matched.filter(i => i.statusCategory === 'done').length
      };
    });
    const avgVelocity = series.length > 0
      ? Number((series.reduce((s, x) => s + x.completed, 0) / series.length).toFixed(1))
      : 0;
    data = { series, summary: { sprintCount: series.length, averageVelocity: avgVelocity } };
  } else if (reportType === 'cumulative_flow') {
    const statusCatMap = new Map((project.statuses || []).map(s => [s.id, s.category]));
    const issues = await WorkspaceIssue.find({ project: project._id, createdAt: { $lte: to } })
      .select('createdAt statusCategory transitionHistory')
      .limit(1000)
      .lean();
    const days = enumerateDays(from, to, 45);
    const series = days.map(d => {
      const eod = d.getTime() + DAY_MS - 1;
      let todo = 0;
      let inProgress = 0;
      let done = 0;
      for (const issue of issues) {
        if (new Date(issue.createdAt).getTime() > eod) continue;
        let cat = null;
        const hist = (issue.transitionHistory || [])
          .filter(h => h.changedAt && new Date(h.changedAt).getTime() <= eod)
          .sort((a, b) => new Date(b.changedAt) - new Date(a.changedAt));
        if (hist.length > 0) {
          cat = statusCatMap.get(hist[0].toStatus) || null;
        }
        if (!cat) cat = issue.statusCategory || 'todo';
        if (cat === 'done') done++;
        else if (cat === 'in_progress') inProgress++;
        else todo++;
      }
      return { date: dayKey(d), todo, in_progress: inProgress, done };
    });
    data = { series, summary: { totalIssuesTracked: issues.length } };
  } else if (reportType === 'control_chart') {
    const resolved = await WorkspaceIssue.find({
      project: project._id,
      resolvedAt: { $gte: from, $lte: to }
    })
      .select('key issueType priority createdAt resolvedAt')
      .sort({ resolvedAt: 1 })
      .limit(300)
      .lean();
    const points = resolved.map(i => {
      const cycleDays = Math.max(0.1, Number(((new Date(i.resolvedAt) - new Date(i.createdAt)) / DAY_MS).toFixed(2)));
      return {
        key: i.key,
        issueType: i.issueType,
        resolvedDate: dayKey(i.resolvedAt),
        cycleDays
      };
    });
    const avg = points.length > 0
      ? Number((points.reduce((s, p) => s + p.cycleDays, 0) / points.length).toFixed(2))
      : 0;
    data = { series: points, summary: { resolvedCount: points.length, averageCycleDays: avg } };
  } else if (reportType === 'created_vs_resolved') {
    const [createdAgg, resolvedAgg] = await Promise.all([
      WorkspaceIssue.aggregate([
        { $match: { project: project._id, createdAt: { $gte: from, $lte: to } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } }
      ]),
      WorkspaceIssue.aggregate([
        { $match: { project: project._id, resolvedAt: { $gte: from, $lte: to } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$resolvedAt' } }, count: { $sum: 1 } } }
      ])
    ]);
    const cMap = new Map(createdAgg.map(x => [x._id, x.count]));
    const rMap = new Map(resolvedAgg.map(x => [x._id, x.count]));
    const days = enumerateDays(from, to, 45);
    let cumCreated = 0;
    let cumResolved = 0;
    const series = days.map(d => {
      const k = dayKey(d);
      const created = cMap.get(k) || 0;
      const resolved = rMap.get(k) || 0;
      cumCreated += created;
      cumResolved += resolved;
      return { date: k, created, resolved, net: cumCreated - cumResolved };
    });
    data = {
      series,
      summary: {
        totalCreated: createdAgg.reduce((s, x) => s + x.count, 0),
        totalResolved: resolvedAgg.reduce((s, x) => s + x.count, 0)
      }
    };
  } else if (reportType === 'resolution_time') {
    const resolved = await WorkspaceIssue.find({
      project: project._id,
      resolvedAt: { $ne: null }
    })
      .select('createdAt resolvedAt')
      .limit(1000)
      .lean();
    const durations = resolved.map(i => Math.max(0, (new Date(i.resolvedAt) - new Date(i.createdAt)) / DAY_MS)).sort((a, b) => a - b);
    const buckets = [
      { bucket: '< 1 day', count: 0 },
      { bucket: '1–3 days', count: 0 },
      { bucket: '3–7 days', count: 0 },
      { bucket: '7–14 days', count: 0 },
      { bucket: '> 14 days', count: 0 }
    ];
    for (const days of durations) {
      if (days < 1) buckets[0].count++;
      else if (days < 3) buckets[1].count++;
      else if (days < 7) buckets[2].count++;
      else if (days < 14) buckets[3].count++;
      else buckets[4].count++;
    }
    const avg = durations.length > 0 ? Number((durations.reduce((s, x) => s + x, 0) / durations.length).toFixed(2)) : 0;
    const mid = Math.floor(durations.length / 2);
    const median = durations.length === 0 ? 0 : (durations.length % 2 === 0 ? Number(((durations[mid - 1] + durations[mid]) / 2).toFixed(2)) : Number(durations[mid].toFixed(2)));
    data = { series: buckets, summary: { resolvedCount: durations.length, averageDays: avg, medianDays: median } };
  } else if (reportType === 'workload') {
    const rows = await WorkspaceIssue.aggregate([
      { $match: { project: project._id } },
      {
        $group: {
          _id: '$assignee',
          total: { $sum: 1 },
          todo: { $sum: { $cond: [{ $eq: ['$statusCategory', 'todo'] }, 1, 0] } },
          in_progress: { $sum: { $cond: [{ $eq: ['$statusCategory', 'in_progress'] }, 1, 0] } },
          done: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
          storyPoints: { $sum: { $ifNull: ['$storyPoints', 0] } }
        }
      },
      { $sort: { total: -1 } },
      { $limit: 50 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          assigneeId: '$_id',
          assignee: { $ifNull: ['$user.name', 'Unassigned'] },
          total: 1,
          todo: 1,
          in_progress: 1,
          done: 1,
          storyPoints: 1
        }
      }
    ]);
    data = { series: rows, summary: { memberBuckets: rows.length } };
  } else if (reportType === 'epic_progress') {
    const epics = await WorkspaceIssue.find({ project: project._id, issueType: 'epic' })
      .select('key summary status')
      .sort({ issueNumber: 1 })
      .limit(100)
      .lean();
    const counts = await WorkspaceIssue.aggregate([
      { $match: { project: project._id, epic: { $ne: null } } },
      {
        $group: {
          _id: '$epic',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
          storyPoints: { $sum: { $ifNull: ['$storyPoints', 0] } }
        }
      }
    ]);
    const cMap = new Map(counts.map(c => [String(c._id), c]));
    const series = epics.map(ep => {
      const c = cMap.get(String(ep._id)) || { total: 0, completed: 0, storyPoints: 0 };
      return {
        key: ep.key,
        name: `${ep.key}: ${ep.summary.slice(0, 30)}`,
        summary: ep.summary,
        total: c.total,
        completed: c.completed,
        remaining: c.total - c.completed,
        storyPoints: c.storyPoints,
        percent: c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0
      };
    });
    data = { series, summary: { epicCount: series.length } };
  } else if (reportType === 'version_report') {
    const [releases, issueStats] = await Promise.all([
      WorkspaceRelease.find({ project: project._id }).sort({ releaseDate: 1, createdAt: -1 }).limit(100).lean(),
      WorkspaceIssue.aggregate([
        { $match: { project: project._id, fixVersions: { $exists: true, $ne: [] } } },
        { $unwind: '$fixVersions' },
        {
          $group: {
            _id: '$fixVersions',
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } }
          }
        }
      ])
    ]);
    const rMap = new Map(issueStats.map(s => [s._id, s]));
    const series = releases.map(rel => {
      const st = rMap.get(rel.name) || { total: 0, completed: 0 };
      return {
        name: rel.name,
        status: rel.status,
        releaseDate: rel.releaseDate,
        total: st.total,
        completed: st.completed,
        unresolved: st.total - st.completed,
        percent: st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0
      };
    });
    data = { series, summary: { releaseCount: series.length } };
  } else if (reportType === 'project_completion') {
    const [byStatus, byPriority, byType, totals] = await Promise.all([
      WorkspaceIssue.aggregate([
        { $match: { project: project._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      WorkspaceIssue.aggregate([
        { $match: { project: project._id } },
        { $group: { _id: '$priority', count: { $sum: 1 } } }
      ]),
      WorkspaceIssue.aggregate([
        { $match: { project: project._id } },
        { $group: { _id: '$issueType', count: { $sum: 1 } } }
      ]),
      WorkspaceIssue.aggregate([
        { $match: { project: project._id } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } },
            overdue: {
              $sum: {
                $cond: [
                  { $and: [{ $ne: ['$dueDate', null] }, { $ne: ['$statusCategory', 'done'] }, { $lt: ['$dueDate', new Date()] }] },
                  1,
                  0
                ]
              }
            }
          }
        }
      ])
    ]);
    const t = totals[0] || { total: 0, completed: 0, overdue: 0 };
    data = {
      series: byStatus.map(s => ({ name: s._id, count: s.count })),
      byPriority: byPriority.map(p => ({ name: p._id, count: p.count })),
      byType: byType.map(x => ({ name: x._id, count: x.count })),
      summary: {
        totalIssues: t.total,
        completedIssues: t.completed,
        openIssues: t.total - t.completed,
        overdueIssues: t.overdue,
        completionPercent: t.total > 0 ? Math.round((t.completed / t.total) * 100) : 0
      }
    };
  }

  const response = {
    reportType,
    project: { _id: project._id, name: project.name, key: project.key },
    dateRange: { from: dayKey(from), to: dayKey(to) },
    data,
    cached: false
  };

  if (process.env.NODE_ENV !== 'test') {
    await safeCacheSet(cacheKey, response, REPORT_CACHE_TTL_SECONDS);
  }

  return response;
}

module.exports = {
  SUPPORTED_REPORTS,
  generateReport
};

