const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceRelease = require('../models/WorkspaceRelease');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');
const { recordActivity } = require('../services/workspaceProjectService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500);
  const message = err.code === 11000 ? 'A release with that name already exists in this project.' : (status < 500 ? err.message : fallback);
  return res.status(status).json({ success: false, message });
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!req.query.projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(req.query.projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const [releases, issues] = await Promise.all([
      WorkspaceRelease.find({ project: access.project._id }).sort({ releaseDate: 1, createdAt: -1 }).limit(100).lean(),
      WorkspaceIssue.find({ project: access.project._id, fixVersions: { $exists: true, $ne: [] } })
        .select('key summary status statusCategory fixVersions')
        .limit(500)
        .lean()
    ]);

    const enriched = releases.map(rel => {
      const matched = issues.filter(i => (i.fixVersions || []).includes(rel.name));
      const completed = matched.filter(i => i.statusCategory === 'done').length;
      const total = matched.length;
      return {
        ...rel,
        metrics: {
          totalIssues: total,
          completedIssues: completed,
          unresolvedIssues: total - completed,
          progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0
        },
        issues: matched
      };
    });

    res.json({ success: true, releases: enriched, permissions: access.permissions });
  } catch (err) {
    return sendError(res, err, 'Unable to load releases.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const projectId = req.body?.projectId || req.body?.projectKey;
    if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_releases')) {
      return res.status(403).json({ success: false, message: 'Only Project Administrators or Managers can create releases.' });
    }

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80) return res.status(400).json({ success: false, message: 'Release name is required (max 80 chars).' });
    const startDate = req.body.startDate ? new Date(req.body.startDate) : null;
    const releaseDate = req.body.releaseDate ? new Date(req.body.releaseDate) : null;
    if (startDate && releaseDate && releaseDate < startDate) {
      return res.status(400).json({ success: false, message: 'Release date cannot precede start date.' });
    }

    const release = await WorkspaceRelease.create({
      project: access.project._id,
      name,
      version: typeof req.body.version === 'string' ? req.body.version.trim().slice(0, 40) : name,
      description: typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 2000) : '',
      startDate,
      releaseDate,
      status: 'UNRELEASED',
      createdBy: req.user._id || req.user.id
    });

    await recordActivity({
      projectId: access.project._id,
      actorId: req.user._id || req.user.id,
      action: 'release.created',
      entityType: 'release',
      entityId: release._id,
      summary: `created release "${release.name}"`
    });

    res.status(201).json({ success: true, release });
  } catch (err) {
    return sendError(res, err, 'Unable to create release.');
  }
});

router.put('/:releaseId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.releaseId)) return res.status(400).json({ success: false, message: 'Invalid release ID.' });
    const release = await WorkspaceRelease.findById(req.params.releaseId);
    if (!release) return res.status(404).json({ success: false, message: 'Release not found.' });
    const access = await getProjectAccess(String(release.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_releases')) return res.status(403).json({ success: false, message: 'Not authorized to manage releases.' });

    const prevName = release.name;
    if (typeof req.body.name === 'string' && req.body.name.trim()) release.name = req.body.name.trim().slice(0, 80);
    if (typeof req.body.version === 'string') release.version = req.body.version.trim().slice(0, 40);
    if (typeof req.body.description === 'string') release.description = req.body.description.trim().slice(0, 2000);
    if (req.body.startDate !== undefined) release.startDate = req.body.startDate ? new Date(req.body.startDate) : null;
    if (req.body.releaseDate !== undefined) release.releaseDate = req.body.releaseDate ? new Date(req.body.releaseDate) : null;
    if (['UNRELEASED', 'RELEASED', 'ARCHIVED'].includes(req.body.status)) {
      release.status = req.body.status;
      release.releasedAt = req.body.status === 'RELEASED' ? (release.releasedAt || new Date()) : (req.body.status === 'UNRELEASED' ? null : release.releasedAt);
    }

    await release.save();

    // Keep fixVersions refs synchronized on rename
    if (release.name !== prevName) {
      await WorkspaceIssue.updateMany(
        { project: release.project, fixVersions: prevName },
        { $set: { 'fixVersions.$': release.name } }
      );
    }

    await recordActivity({
      projectId: release.project,
      actorId: req.user._id || req.user.id,
      action: 'release.updated',
      entityType: 'release',
      entityId: release._id,
      summary: `updated release "${release.name}" (${release.status})`
    });

    res.json({ success: true, release });
  } catch (err) {
    return sendError(res, err, 'Unable to update release.');
  }
});

router.delete('/:releaseId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.releaseId)) return res.status(400).json({ success: false, message: 'Invalid release ID.' });
    const release = await WorkspaceRelease.findById(req.params.releaseId);
    if (!release) return res.status(404).json({ success: false, message: 'Release not found.' });
    const access = await getProjectAccess(String(release.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_releases')) return res.status(403).json({ success: false, message: 'Not authorized to delete releases.' });

    const attachedCount = await WorkspaceIssue.countDocuments({ project: release.project, fixVersions: release.name });
    if (attachedCount > 0 && req.query.force !== 'true') {
      return res.status(400).json({ success: false, message: `Release "${release.name}" is linked to ${attachedCount} issue(s). Pass force=true to detach and delete.` });
    }
    if (attachedCount > 0) {
      await WorkspaceIssue.updateMany({ project: release.project, fixVersions: release.name }, { $pull: { fixVersions: release.name } });
    }
    await WorkspaceRelease.deleteOne({ _id: release._id });
    res.json({ success: true, deleted: true });
  } catch (err) {
    return sendError(res, err, 'Unable to delete release.');
  }
});

module.exports = router;
