const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const { getProjectAccess, hasPermission } = require('../services/workspacePermissionService');
const { SUPPORTED_REPORTS, generateReport } = require('../services/workspaceReportService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || 500;
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

router.get('/catalog', protect, (req, res) => {
  res.json({ success: true, reports: SUPPORTED_REPORTS });
});

router.get('/:projectId/sprints', protect, requireDatabaseReady, async (req, res) => {
  try {
    const access = await getProjectAccess(req.params.projectId, req.user);
    if (!access.allowed) return res.status(access.status).json({ success: false, message: access.message });
    if (!hasPermission(access, 'view_reports')) return res.status(403).json({ success: false, message: 'Not authorized to view reports.' });
    const sprints = await WorkspaceSprint.find({ project: access.project._id })
      .select('name status startDate endDate')
      .sort({ startDate: -1, createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, sprints });
  } catch (err) {
    return sendError(res, err, 'Unable to load sprint options.');
  }
});

router.get('/:projectId/:reportType', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await generateReport(req.params.projectId, req.params.reportType, req.query, req.user);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to generate report.');
  }
});

module.exports = router;

