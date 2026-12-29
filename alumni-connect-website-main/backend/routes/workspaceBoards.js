const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const boardService = require('../services/workspaceBoardService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  const message = status < 500 ? err.message : fallback;
  return res.status(status).json({ success: false, message });
}

router.get('/:projectId/boards', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.getBoardData(req.params.projectId, req.query, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load project board.');
  }
});

router.put('/:projectId/boards/config', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.updateBoardConfig(req.params.projectId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to save board configuration.');
  }
});

router.post('/:projectId/boards/move', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.moveBoardIssue(req.params.projectId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to move issue.');
  }
});

router.get('/:projectId/backlog', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.getBacklogData(req.params.projectId, req.query, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load backlog.');
  }
});

router.post('/:projectId/backlog/reorder', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.reorderBacklogIssues(req.params.projectId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to reorder backlog.');
  }
});

router.post('/:projectId/backlog/bulk', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await boardService.bulkUpdateBacklogIssues(req.params.projectId, req.body || {}, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to bulk update issues.');
  }
});

module.exports = router;
