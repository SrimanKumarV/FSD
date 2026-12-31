const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const { protect } = require('../middleware/auth');
const { createDatabaseReadyMiddleware } = require('../middleware/dbReady');
const PlatformIntegration = require('../models/PlatformIntegration');
const ActivityEvent = require('../models/ActivityEvent');
const ConnectorRequest = require('../models/ConnectorRequest');
const { resolveCustomPlatform, SsrfBlockedError } = require('../services/resolveCustomPlatform');
const cache = require('../utils/cache');

router.use(protect);
router.use(createDatabaseReadyMiddleware(PlatformIntegration));

async function invalidateUserActivityCaches(userId) {
  const uid = String(userId);
  await Promise.all([
    cache.del(`activity:integrations:${uid}`).catch(() => {}),
    cache.del(`activity:dashboard:${uid}`).catch(() => {})
  ]);
}

// @route   POST /api/integrations/custom
// @desc    Resolve and connect a custom ("Others") platform profile or feed
// @access  Private
router.post('/', [
  body('platformName', 'Platform name is required').isString().trim().isLength({ min: 1, max: 80 }),
  body('profileUrl', 'A valid profile or feed URL is required').isString().trim().isLength({ min: 4, max: 2048 }),
  body('allowManualFallback').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0]?.msg || 'Validation error', errors: errors.array() });
    }

    const platformName = req.body.platformName.trim();
    const rawUrl = req.body.profileUrl.trim();
    const allowManualFallback = req.body.allowManualFallback !== false;

    const resolved = await resolveCustomPlatform(rawUrl, { allowManualFallback });

    const integration = await PlatformIntegration.findOneAndUpdate(
      { userId: req.user._id, profileUrl: resolved.profileUrl },
      {
        $set: {
          platformName,
          domain: resolved.domain,
          connectorType: resolved.connectorType,
          feedUrl: resolved.feedUrl || null,
          metadata: resolved.metadata || {},
          syncStatus: resolved.syncStatus || 'active',
          lastSyncedAt: new Date()
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const initialEvent = await ActivityEvent.create({
      userId: req.user._id,
      integrationId: integration._id,
      surface: 'both',
      kind: 'profile_linked',
      title: `Linked ${platformName}`,
      url: integration.profileUrl,
      sourceType: integration.connectorType === 'manual' ? 'self_reported' : 'auto',
      occurredAt: new Date()
    });

    await ConnectorRequest.findOneAndUpdate(
      { domain: resolved.domain },
      {
        $inc: { requestCount: 1 },
        $setOnInsert: {
          sampleUrl: resolved.profileUrl,
          platformName,
          status: 'pending'
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await invalidateUserActivityCaches(req.user._id);

    return res.status(201).json({
      success: true,
      integration,
      initialEvent,
      ...(resolved.warning ? { warning: resolved.warning } : {})
    });
  } catch (error) {
    if (error instanceof SsrfBlockedError || error.code === 'SSRF_BLOCKED' || error.code === 'INVALID_URL' || error.code === 'DNS_RESOLUTION_FAILED') {
      return res.status(400).json({ message: error.message, code: error.code });
    }
    if (error.status) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error('[CustomIntegrations] Error adding custom platform:', error);
    return res.status(500).json({ message: 'Failed to connect custom platform' });
  }
});

// @route   GET /api/integrations/custom
// @desc    List authenticated user's custom platform integrations
// @access  Private
router.get('/', async (req, res) => {
  try {
    const integrations = await PlatformIntegration.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    const eventCounts = integrations.length > 0
      ? await ActivityEvent.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(req.user._id) } },
        {
          $group: {
            _id: '$integrationId',
            totalEvents: { $sum: 1 },
            selfReportedLogsCount: {
              $sum: { $cond: [{ $eq: ['$sourceType', 'self_reported'] }, 1, 0] }
            }
          }
        }
      ])
      : [];

    const countMap = new Map(eventCounts.map(c => [String(c._id), c]));
    const enriched = integrations.map(integ => {
      const counts = countMap.get(String(integ._id));
      return {
        ...integ,
        totalEvents: counts?.totalEvents || 0,
        selfReportedLogsCount: counts?.selfReportedLogsCount || 0
      };
    });

    return res.json({
      success: true,
      integrations: enriched
    });
  } catch (error) {
    console.error('[CustomIntegrations] Error fetching custom platforms:', error);
    return res.status(500).json({ message: 'Failed to load custom integrations' });
  }
});

// @route   POST /api/integrations/custom/:id/logs
// @desc    Add a manual self-reported activity log for a custom platform
// @access  Private
router.post('/:id/logs', [
  body('title', 'Activity title is required').isString().trim().isLength({ min: 1, max: 240 }),
  body('url').optional({ nullable: true, checkFalsy: true }).isString().trim(),
  body('occurredAt').optional({ nullable: true, checkFalsy: true }).isISO8601()
], async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid integration ID' });
    }

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0]?.msg || 'Validation error', errors: errors.array() });
    }

    const integration = await PlatformIntegration.findById(req.params.id);
    if (!integration) {
      return res.status(404).json({ message: 'Custom platform integration not found' });
    }

    if (String(integration.userId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to log activity for this integration' });
    }

    let safeUrl = null;
    if (req.body.url) {
      try {
        const parsed = new URL(req.body.url.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return res.status(400).json({ message: 'Activity URL must start with http:// or https://' });
        }
        safeUrl = parsed.toString();
      } catch {
        return res.status(400).json({ message: 'Please enter a valid URL' });
      }
    }

    const occurredAt = req.body.occurredAt ? new Date(req.body.occurredAt) : new Date();

    const event = await ActivityEvent.create({
      userId: req.user._id,
      integrationId: integration._id,
      surface: 'both',
      kind: 'manual_log',
      title: req.body.title.trim(),
      url: safeUrl || integration.profileUrl,
      sourceType: 'self_reported',
      occurredAt
    });

    integration.lastSyncedAt = new Date();
    await integration.save();
    await invalidateUserActivityCaches(req.user._id);

    return res.status(201).json({
      success: true,
      event
    });
  } catch (error) {
    console.error('[CustomIntegrations] Error logging manual activity:', error);
    return res.status(500).json({ message: 'Failed to log activity' });
  }
});

// @route   DELETE /api/integrations/custom/:id
// @desc    Delete a custom platform integration and its linked ActivityEvent records
// @access  Private
router.delete('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid integration ID' });
    }

    const integration = await PlatformIntegration.findById(req.params.id);
    if (!integration) {
      return res.status(404).json({ message: 'Custom platform integration not found' });
    }

    if (String(integration.userId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to remove this integration' });
    }

    await ActivityEvent.deleteMany({ integrationId: integration._id, userId: req.user._id });
    await PlatformIntegration.deleteOne({ _id: integration._id, userId: req.user._id });
    await invalidateUserActivityCaches(req.user._id);

    return res.json({
      success: true,
      deletedId: String(integration._id)
    });
  } catch (error) {
    console.error('[CustomIntegrations] Error deleting custom integration:', error);
    return res.status(500).json({ message: 'Failed to delete integration' });
  }
});

module.exports = router;
