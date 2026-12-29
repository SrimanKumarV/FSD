const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceActivity = require('../models/WorkspaceActivity');
const { getProjectAccess, getAccessibleProjectIds } = require('../services/workspacePermissionService');

// @desc    Get paginated activity feed scoped to accessible projects (or one project)
// @route   GET /api/project-activity
// @access  Private
router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const filter = {};

    if (req.query.projectId) {
      const access = await getProjectAccess(String(req.query.projectId), req.user);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, message: access.message });
      }
      filter.project = access.project._id;
    } else {
      const { allIds } = await getAccessibleProjectIds(req.user);
      if (allIds.length === 0) {
        return res.json({ success: true, activity: [], total: 0, page, pages: 1 });
      }
      filter.project = { $in: allIds };
    }

    const [activity, total] = await Promise.all([
      WorkspaceActivity.find(filter)
        .populate('actor', 'name photo role')
        .populate('project', 'name key color icon')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      WorkspaceActivity.countDocuments(filter)
    ]);

    res.json({
      success: true,
      activity,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('Error loading project activity:', err.message);
    res.status(500).json({ success: false, message: 'Unable to load activity feed' });
  }
});

module.exports = router;
