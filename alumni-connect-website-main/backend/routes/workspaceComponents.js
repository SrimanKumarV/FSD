const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceComponent = require('../models/WorkspaceComponent');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');
const { recordActivity } = require('../services/workspaceProjectService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500);
  const message = err.code === 11000 ? 'A component with that name already exists.' : (status < 500 ? err.message : fallback);
  return res.status(status).json({ success: false, message });
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!req.query.projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(req.query.projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });

    const [components, issueCounts] = await Promise.all([
      WorkspaceComponent.find({ project: access.project._id })
        .populate('lead', 'name photo')
        .populate('defaultAssignee', 'name photo')
        .sort({ name: 1 })
        .limit(100)
        .lean(),
      WorkspaceIssue.aggregate([
        { $match: { project: access.project._id, components: { $exists: true, $ne: [] } } },
        { $unwind: '$components' },
        {
          $group: {
            _id: '$components',
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$statusCategory', 'done'] }, 1, 0] } }
          }
        }
      ])
    ]);

    const statMap = new Map(issueCounts.map(x => [x._id, x]));
    const enriched = components.map(c => {
      const st = statMap.get(c.name) || { total: 0, completed: 0 };
      return { ...c, totalIssues: st.total, completedIssues: st.completed, openIssues: st.total - st.completed };
    });

    res.json({ success: true, components: enriched, permissions: access.permissions });
  } catch (err) {
    return sendError(res, err, 'Unable to load components.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const projectId = req.body?.projectId || req.body?.projectKey;
    if (!projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const access = await getProjectAccess(String(projectId), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_settings')) return res.status(403).json({ success: false, message: 'Not authorized to manage components.' });

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 60) return res.status(400).json({ success: false, message: 'Component name is required (max 60 chars).' });

    const comp = await WorkspaceComponent.create({
      project: access.project._id,
      name,
      description: typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 1000) : '',
      lead: req.body.lead && mongoose.Types.ObjectId.isValid(String(req.body.lead)) ? req.body.lead : null,
      defaultAssignee: req.body.defaultAssignee && mongoose.Types.ObjectId.isValid(String(req.body.defaultAssignee)) ? req.body.defaultAssignee : null,
      createdBy: req.user._id || req.user.id
    });

    await recordActivity({
      projectId: access.project._id,
      actorId: req.user._id || req.user.id,
      action: 'component.created',
      entityType: 'component',
      entityId: comp._id,
      summary: `created component "${comp.name}"`
    });

    const populated = await WorkspaceComponent.findById(comp._id).populate('lead', 'name photo').populate('defaultAssignee', 'name photo').lean();
    res.status(201).json({ success: true, component: { ...populated, totalIssues: 0, completedIssues: 0, openIssues: 0 } });
  } catch (err) {
    return sendError(res, err, 'Unable to create component.');
  }
});

router.put('/:componentId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.componentId)) return res.status(400).json({ success: false, message: 'Invalid component ID.' });
    const comp = await WorkspaceComponent.findById(req.params.componentId);
    if (!comp) return res.status(404).json({ success: false, message: 'Component not found.' });
    const access = await getProjectAccess(String(comp.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_settings')) return res.status(403).json({ success: false, message: 'Not authorized to edit components.' });

    const prevName = comp.name;
    if (typeof req.body.name === 'string' && req.body.name.trim()) comp.name = req.body.name.trim().slice(0, 60);
    if (typeof req.body.description === 'string') comp.description = req.body.description.trim().slice(0, 1000);
    if (req.body.lead !== undefined) comp.lead = req.body.lead && mongoose.Types.ObjectId.isValid(String(req.body.lead)) ? req.body.lead : null;
    if (req.body.defaultAssignee !== undefined) comp.defaultAssignee = req.body.defaultAssignee && mongoose.Types.ObjectId.isValid(String(req.body.defaultAssignee)) ? req.body.defaultAssignee : null;
    await comp.save();

    if (comp.name !== prevName) {
      await WorkspaceIssue.updateMany(
        { project: comp.project, components: prevName },
        { $set: { 'components.$': comp.name } }
      );
    }

    const populated = await WorkspaceComponent.findById(comp._id).populate('lead', 'name photo').populate('defaultAssignee', 'name photo').lean();
    res.json({ success: true, component: populated });
  } catch (err) {
    return sendError(res, err, 'Unable to update component.');
  }
});

router.delete('/:componentId', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.componentId)) return res.status(400).json({ success: false, message: 'Invalid component ID.' });
    const comp = await WorkspaceComponent.findById(req.params.componentId);
    if (!comp) return res.status(404).json({ success: false, message: 'Component not found.' });
    const access = await getProjectAccess(String(comp.project), req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'manage_settings')) return res.status(403).json({ success: false, message: 'Not authorized to delete components.' });

    const usageCount = await WorkspaceIssue.countDocuments({ project: comp.project, components: comp.name });
    if (usageCount > 0 && req.query.force !== 'true') {
      return res.status(400).json({ success: false, message: `Component "${comp.name}" is used by ${usageCount} issue(s). Remove references or pass force=true.` });
    }
    if (usageCount > 0) {
      await WorkspaceIssue.updateMany({ project: comp.project, components: comp.name }, { $pull: { components: comp.name } });
    }
    await WorkspaceComponent.deleteOne({ _id: comp._id });
    res.json({ success: true, deleted: true });
  } catch (err) {
    return sendError(res, err, 'Unable to delete component.');
  }
});

module.exports = router;
