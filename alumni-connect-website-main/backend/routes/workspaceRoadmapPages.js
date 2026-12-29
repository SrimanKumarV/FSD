const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspacePage = require('../models/WorkspacePage');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceRelease = require('../models/WorkspaceRelease');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

// ── Timeline / Gantt Data ─────────────────────────────────────────────────────
router.get('/:projectId/timeline', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const [items, sprints, releases] = await Promise.all([
      WorkspaceIssue.find({
        project: access.project._id,
        $or: [{ issueType: 'epic' }, { startDate: { $ne: null } }, { dueDate: { $ne: null } }]
      })
        .select('key summary issueType status statusCategory priority startDate dueDate epic assignee links')
        .populate('assignee', 'name photo')
        .populate('epic', 'key summary')
        .populate('links.target', 'key')
        .sort({ issueType: 1, startDate: 1, dueDate: 1, issueNumber: 1 })
        .limit(200)
        .lean(),
      WorkspaceSprint.find({ project: access.project._id, startDate: { $ne: null }, endDate: { $ne: null } })
        .select('name status startDate endDate goal')
        .sort({ startDate: 1 })
        .limit(50)
        .lean(),
      WorkspaceRelease.find({ project: access.project._id, releaseDate: { $ne: null } })
        .select('name status releaseDate')
        .sort({ releaseDate: 1 })
        .limit(50)
        .lean()
    ]);

    res.json({
      success: true,
      project: { _id: access.project._id, name: access.project.name, key: access.project.key, permissions: access.permissions },
      items,
      sprints,
      releases
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load project timeline.');
  }
});

// ── Derived Project Calendar (Zero duplicate DB records) ──────────────────────
router.get('/:projectId/calendar', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 35 * 86400000);
    const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 65 * 86400000);
    const rangeStart = Number.isNaN(from.getTime()) ? new Date(Date.now() - 35 * 86400000) : from;
    const rangeEnd = Number.isNaN(to.getTime()) ? new Date(Date.now() + 65 * 86400000) : to;

    const [issues, sprints, releases] = await Promise.all([
      WorkspaceIssue.find({
        project: access.project._id,
        dueDate: { $gte: rangeStart, $lte: rangeEnd }
      })
        .select('key summary issueType status statusCategory priority dueDate startDate')
        .sort({ dueDate: 1 })
        .limit(300)
        .lean(),
      WorkspaceSprint.find({
        project: access.project._id,
        startDate: { $lte: rangeEnd },
        endDate: { $gte: rangeStart }
      })
        .select('name status startDate endDate')
        .sort({ startDate: 1 })
        .limit(50)
        .lean(),
      WorkspaceRelease.find({
        project: access.project._id,
        releaseDate: { $gte: rangeStart, $lte: rangeEnd }
      })
        .select('name status releaseDate')
        .sort({ releaseDate: 1 })
        .limit(50)
        .lean()
    ]);

    const events = [];
    for (const i of issues) {
      events.push({
        id: `issue:${i._id}`,
        kind: 'issue',
        title: `${i.key}: ${i.summary}`,
        issueKey: i.key,
        date: i.dueDate,
        endDate: i.dueDate,
        status: i.status,
        statusCategory: i.statusCategory,
        priority: i.priority,
        color: i.statusCategory === 'done' ? '#16a34a' : (i.priority === 'highest' || i.priority === 'high' ? '#dc2626' : '#2563eb')
      });
    }
    for (const s of sprints) {
      events.push({
        id: `sprint:${s._id}`,
        kind: 'sprint',
        title: `Sprint: ${s.name}`,
        date: s.startDate,
        endDate: s.endDate,
        status: s.status,
        color: '#7c3aed'
      });
    }
    for (const r of releases) {
      events.push({
        id: `release:${r._id}`,
        kind: 'release',
        title: `Release: ${r.name}`,
        date: r.releaseDate,
        endDate: r.releaseDate,
        status: r.status,
        color: '#d97706'
      });
    }
    if (access.project.targetDate && access.project.targetDate >= rangeStart && access.project.targetDate <= rangeEnd) {
      events.push({
        id: `milestone:${access.project._id}`,
        kind: 'milestone',
        title: `${access.project.name} Target Date`,
        date: access.project.targetDate,
        endDate: access.project.targetDate,
        status: 'target',
        color: '#0891b2'
      });
    }

    events.sort((a, b) => new Date(a.date) - new Date(b.date));
    res.json({
      success: true,
      project: { _id: access.project._id, name: access.project.name, key: access.project.key },
      range: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() },
      events
    });
  } catch (err) {
    return sendError(res, err, 'Unable to load project calendar.');
  }
});

// ── Project Pages (Documentation) ─────────────────────────────────────────────
router.get('/:projectId/pages', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    const pages = await WorkspacePage.find({ project: access.project._id })
      .populate('author', 'name photo')
      .populate('lastEditedBy', 'name photo')
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, pages, permissions: access.permissions });
  } catch (err) {
    return sendError(res, err, 'Unable to load project pages.');
  }
});

router.post('/:projectId/pages', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'create_issue')) return res.status(403).json({ success: false, message: 'Viewers cannot create pages.' });

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title || title.length > 160) return res.status(400).json({ success: false, message: 'Page title is required.' });
    const uid = req.user._id || req.user.id;
    const page = await WorkspacePage.create({
      project: access.project._id,
      title,
      content: typeof req.body.content === 'string' ? req.body.content.slice(0, 50000) : '',
      category: ['spec', 'architecture', 'meeting_notes', 'retrospective', 'other'].includes(req.body.category) ? req.body.category : 'other',
      author: uid,
      lastEditedBy: uid
    });
    const populated = await WorkspacePage.findById(page._id).populate('author', 'name photo').populate('lastEditedBy', 'name photo').lean();
    res.status(201).json({ success: true, page: populated });
  } catch (err) {
    return sendError(res, err, 'Unable to create page.');
  }
});

router.put('/:projectId/pages/:pageId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.pageId)) return res.status(400).json({ success: false, message: 'Invalid page ID.' });
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'create_issue')) return res.status(403).json({ success: false, message: 'Viewers cannot edit pages.' });

    const page = await WorkspacePage.findOne({ _id: req.params.pageId, project: access.project._id });
    if (!page) return res.status(404).json({ success: false, message: 'Page not found.' });
    if (typeof req.body?.title === 'string' && req.body.title.trim()) page.title = req.body.title.trim().slice(0, 160);
    if (typeof req.body?.content === 'string') page.content = req.body.content.slice(0, 50000);
    if (['spec', 'architecture', 'meeting_notes', 'retrospective', 'other'].includes(req.body?.category)) page.category = req.body.category;
    page.lastEditedBy = req.user._id || req.user.id;
    await page.save();
    const populated = await WorkspacePage.findById(page._id).populate('author', 'name photo').populate('lastEditedBy', 'name photo').lean();
    res.json({ success: true, page: populated });
  } catch (err) {
    return sendError(res, err, 'Unable to update page.');
  }
});

router.delete('/:projectId/pages/:pageId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.pageId)) return res.status(400).json({ success: false, message: 'Invalid page ID.' });
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    const page = await WorkspacePage.findOne({ _id: req.params.pageId, project: access.project._id });
    if (!page) return res.status(404).json({ success: false, message: 'Page not found.' });
    const uid = String(req.user._id || req.user.id);
    if (String(page.author) !== uid && !hasPermission(access, 'delete_issue')) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this page.' });
    }
    await WorkspacePage.deleteOne({ _id: page._id });
    res.json({ success: true, deleted: true });
  } catch (err) {
    return sendError(res, err, 'Unable to delete page.');
  }
});

module.exports = router;
