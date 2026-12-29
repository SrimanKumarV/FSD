const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const sprintService = require('../services/workspaceSprintService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({ success: false, message: status < 500 ? err.message : fallback });
}

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    if (!req.query.projectId) return res.status(400).json({ success: false, message: 'projectId is required.' });
    const data = await sprintService.listEpics(String(req.query.projectId), req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load epics.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.createEpic(req.body || {}, req.user);
    res.status(201).json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to create epic.');
  }
});

router.post('/:epicId/issues', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.linkIssuesToEpic(req.params.epicId, req.body?.issueIds || req.body?.issueId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to link issue(s) to epic.');
  }
});

router.delete('/:epicId/issues/:issueId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.unlinkIssueFromEpic(req.params.epicId, req.params.issueId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to unlink issue from epic.');
  }
});

module.exports = router;
