const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const { parseJql } = require('../utils/workspaceQueryParser');
const filterService = require('../services/workspaceFilterService');

function sendError(res, err, fallback = 'Server error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  const payload = { success: false, message: status < 500 ? err.message : fallback };
  if (typeof err.position === 'number') payload.position = err.position;
  return res.status(status).json(payload);
}

router.post('/parse', protect, (req, res) => {
  try {
    const jql = typeof req.body?.jql === 'string' ? req.body.jql : '';
    const parsed = parseJql(jql);
    return res.json({
      success: true,
      valid: true,
      normalized: parsed.normalized,
      orderBy: parsed.orderBy
    });
  } catch (err) {
    return res.status(400).json({
      success: false,
      valid: false,
      message: err.message,
      position: err.position ?? 0
    });
  }
});

router.post('/search', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await filterService.searchIssuesAdvanced(req.body || {}, req.user);
    return res.json({ success: true, ...result, allowedColumns: filterService.ALLOWED_COLUMNS });
  } catch (err) {
    return sendError(res, err, 'Unable to execute issue search.');
  }
});

router.get('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await filterService.listFilters(req.query, req.user);
    return res.json({ success: true, ...result, allowedColumns: filterService.ALLOWED_COLUMNS });
  } catch (err) {
    return sendError(res, err, 'Unable to load saved filters.');
  }
});

router.post('/', protect, requireDatabaseReady, async (req, res) => {
  try {
    const filter = await filterService.createFilter(req.body || {}, req.user);
    return res.status(201).json({ success: true, filter });
  } catch (err) {
    return sendError(res, err, 'Unable to create saved filter.');
  }
});

router.get('/:filterId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const filter = await filterService.getFilterById(req.params.filterId, req.user);
    return res.json({ success: true, filter });
  } catch (err) {
    return sendError(res, err, 'Unable to load saved filter.');
  }
});

router.put('/:filterId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const filter = await filterService.updateFilter(req.params.filterId, req.body || {}, req.user);
    return res.json({ success: true, filter });
  } catch (err) {
    return sendError(res, err, 'Unable to update saved filter.');
  }
});

router.delete('/:filterId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await filterService.deleteFilter(req.params.filterId, req.user);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to delete saved filter.');
  }
});

router.post('/:filterId/star', protect, requireDatabaseReady, async (req, res) => {
  try {
    const result = await filterService.toggleStarFilter(req.params.filterId, req.user);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to update filter favorite.');
  }
});

module.exports = router;
