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
    const data = await sprintService.listSprints(String(req.query.projectId), req.query.status, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load sprints.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.createSprint(req.body || {}, req.user);
    res.status(201).json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to create sprint.');
  }
});

router.get('/:sprintId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.getSprintDetail(req.params.sprintId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load sprint.');
  }
});

router.put('/:sprintId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.updateSprint(req.params.sprintId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to update sprint.');
  }
});

router.post('/:sprintId/start', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.startSprint(req.params.sprintId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to start sprint.');
  }
});

router.post('/:sprintId/complete', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.completeSprint(req.params.sprintId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to complete sprint.');
  }
});

router.post('/:sprintId/reopen', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.reopenSprint(req.params.sprintId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to reopen sprint.');
  }
});

router.delete('/:sprintId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await sprintService.deleteSprint(req.params.sprintId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to delete sprint.');
  }
});

module.exports = router;
