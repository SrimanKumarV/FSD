const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const Notification = require('../models/Notification');
const ReminderPreference = require('../models/ReminderPreference');
const NotificationDevice = require('../models/NotificationDevice');
const webPushService = require('../services/webPushService');
const fcmService = require('../services/fcmService');
const firebaseAdmin = require('../services/firebaseAdmin');
const { notificationDispatcher, NOTIFICATION_TYPES } = require('../services/notificationDispatcher');

// @desc    Get all notifications for current user
// @route   GET /api/notifications
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { type, category, isRead, priority, page = 1, limit = 50, sort = 'latest' } = req.query;
    const parsedLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const skip = (parsedPage - 1) * parsedLimit;

    let query = { recipient: req.user.id };

    // Filters
    if (type) query.type = String(type);
    if (category === 'activity') {
      query.$or = [
        {
          type: {
            $in: [
              'activity-reminder',
              'activity-milestone',
              'activity-streak-warning',
              'activity-weekly-summary',
              'streak-at-risk',
              'streak-milestone',
              'goal-reminder',
              'goal-completed',
              'weekly-activity-summary',
              'dev-activity-update'
            ]
          }
        },
        { 'metadata.category': { $in: ['activity', 'streakAlert', 'milestoneAlert', 'dailyReminder', 'goalCompletion', 'weeklySummary', 'platformUpdates'] } },
        { actionUrl: { $regex: '^/activity' } }
      ];
    }
    if (isRead !== undefined) query.isRead = isRead === 'true';
    if (priority) query.priority = String(priority);

    // Sorting
    let sortOption = {};
    switch (sort) {
      case 'latest':
        sortOption = { createdAt: -1 };
        break;
      case 'oldest':
        sortOption = { createdAt: 1 };
        break;
      case 'priority':
        sortOption = { priority: -1, createdAt: -1 };
        break;
      case 'unread_first':
        sortOption = { isRead: 1, createdAt: -1 };
        break;
      default:
        sortOption = { createdAt: -1 };
    }

    const notifications = await Notification.find(query)
      .populate('sender', 'name photo role')
      .skip(skip)
      .limit(parsedLimit)
      .sort(sortOption);

    const total = await Notification.countDocuments(query);

    res.json({
      notifications,
      pagination: {
        current: parsedPage,
        pages: Math.ceil(total / parsedLimit),
        total,
        hasNext: parsedPage * parsedLimit < total,
        hasPrev: parsedPage > 1
      }
    });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get unread notification count
// @route   GET /api/notifications/unread-count
// @access  Private
router.get('/unread-count', protect, async (req, res) => {
  try {
    const unreadCount = await Notification.getUnreadCount(req.user.id);
    res.json({ unreadCount });
  } catch (error) {
    console.error('Error fetching unread count:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
router.put('/:id/read', protect, async (req, res) => {
  try {
    const notification = await Notification.findById(String(req.params.id));
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    if (notification.recipient.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await notification.markAsRead();
    res.json({ message: 'Notification marked as read' });
  } catch (error) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark all notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
router.put('/read-all', protect, async (req, res) => {
  try {
    await Notification.markAllAsRead(req.user.id);
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark notifications by type as read
// @route   PUT /api/notifications/read-by-type
// @access  Private
router.put('/read-by-type', protect, async (req, res) => {
  try {
    const { type } = req.body;
    if (!type) {
      return res.status(400).json({ message: 'Notification type is required' });
    }

    await Notification.updateMany(
      {
        recipient: req.user.id,
        type,
        isRead: false
      },
      {
        isRead: true,
        readAt: new Date()
      }
    );

    res.json({ message: `All ${type} notifications marked as read` });
  } catch (error) {
    console.error('Error marking notifications by type as read:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete all read notifications
// @route   DELETE /api/notifications/delete-read
// @access  Private
router.delete('/delete-read', protect, async (req, res) => {
  try {
    const { type } = req.query;
    let query = { recipient: req.user.id, isRead: true };

    if (type && typeof type === 'string') {
      query.type = type.trim();
    }

    const result = await Notification.deleteMany(query);
    res.json({
      message: `${result.deletedCount} notifications deleted successfully`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    console.error('Error deleting read notifications:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete notification
// @route   DELETE /api/notifications/:id
// @access  Private
router.delete('/:id', protect, async (req, res) => {
  try {
    const notification = await Notification.findById(String(req.params.id));
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    if (notification.recipient.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await notification.deleteOne();
    res.json({ message: 'Notification deleted successfully' });
  } catch (error) {
    console.error('Error deleting notification:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// WEB PUSH & DEVICE REGISTRATION ENDPOINTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// @desc    Get VAPID public key for Web Push subscription
// @route   GET /api/notifications/vapid-public-key
// @access  Public
router.get('/vapid-public-key', (req, res) => {
  const key = webPushService.getPublicKey();
  res.json({
    success: Boolean(key),
    configured: Boolean(key),
    publicKey: key
  });
});

// @desc    Register or update a Web Push subscription
// @route   POST /api/notifications/web-push/subscribe
// @access  Private
router.post('/web-push/subscribe', protect, async (req, res) => {
  try {
    const { subscription, deviceId, deviceName, browser } = req.body;

    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ message: 'Valid push subscription object is required' });
    }

    const effectiveDeviceId = deviceId || require('crypto').createHash('sha256').update(subscription.endpoint).digest('hex').substring(0, 32);

    // Unbind endpoint from any other user (account safety / rebinding)
    await NotificationDevice.deleteMany({
      'subscription.endpoint': subscription.endpoint,
      userId: { $ne: req.user._id }
    }).catch(() => {});

    // Deduplicate existing web devices for this user with the same endpoint
    await NotificationDevice.deleteMany({
      userId: req.user._id,
      platform: 'web',
      'subscription.endpoint': subscription.endpoint,
      deviceId: { $ne: effectiveDeviceId }
    }).catch(() => {});

    const device = await NotificationDevice.findOneAndUpdate(
      {
        userId: req.user._id,
        deviceId: effectiveDeviceId,
        platform: 'web'
      },
      {
        $set: {
          pushProvider: 'web-push',
          subscription,
          deviceName: deviceName || 'Web Browser',
          browser: browser || 'Unknown Browser',
          enabled: true,
          tokenUpdatedAt: new Date(),
          lastSeenAt: new Date()
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Also update ReminderPreference webPushEnabled flag
    await ReminderPreference.findOneAndUpdate(
      { userId: req.user._id },
      { $set: { webPushEnabled: true } },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: 'Web push subscription registered successfully',
      deviceId: device.deviceId
    });
  } catch (error) {
    console.error('[Notifications] Web push subscribe error:', error.message);
    res.status(500).json({ message: 'Failed to save web push subscription' });
  }
});

// @desc    Unsubscribe a Web Push device
// @route   POST /api/notifications/web-push/unsubscribe
// @access  Private
router.post('/web-push/unsubscribe', protect, async (req, res) => {
  try {
    const { endpoint, deviceId } = req.body;

    const filter = { userId: req.user._id, platform: 'web' };
    if (deviceId) filter.deviceId = deviceId;
    else if (endpoint) filter['subscription.endpoint'] = endpoint;

    await NotificationDevice.deleteMany(filter);

    res.json({ success: true, message: 'Unsubscribed successfully' });
  } catch (error) {
    console.error('[Notifications] Web push unsubscribe error:', error.message);
    res.status(500).json({ message: 'Failed to remove web push subscription' });
  }
});

// @desc    Register a mobile device (Android FCM or Capacitor APK)
// @route   POST /api/notifications/devices/register
// @access  Private
router.post('/devices/register', protect, async (req, res) => {
  try {
    const {
      platform = 'android',
      pushProvider = 'fcm',
      pushToken,
      deviceId,
      deviceName,
      appVersion
    } = req.body;

    if (!deviceId) {
      return res.status(400).json({ success: false, message: 'deviceId is required' });
    }

    if (platform === 'android') {
      if (!pushToken || typeof pushToken !== 'string' || !pushToken.trim()) {
        return res.status(400).json({
          success: false,
          message: 'FCM registration failed: A valid native push registration token is required.'
        });
      }

      const trimmedToken = pushToken.trim();
      if (trimmedToken.startsWith('fcm_dev_') || trimmedToken.length < 20) {
        return res.status(400).json({
          success: false,
          message: 'FCM registration failed: Fake or mock development tokens (fcm_dev_*) are rejected.'
        });
      }
    }

    const trimmedToken = platform === 'android' ? pushToken?.trim() : undefined;

    if (platform === 'android') {
      // 1. Account rebinding safety: Token can only belong to this authenticated user (Phase 11 & 31)
      await NotificationDevice.deleteMany({
        platform: 'android',
        pushToken: trimmedToken,
        userId: { $ne: req.user._id }
      }).catch(e => console.warn('[Notifications] Account rebinding cleanup warning:', e.message));

      // 2. Installation deduplication: Find if a device record already exists with this token or deviceId
      const existingMatch = await NotificationDevice.findOne({
        userId: req.user._id,
        platform: 'android',
        $or: [
          { pushToken: trimmedToken },
          { deviceId }
        ]
      });

      const targetDeviceId = existingMatch ? existingMatch.deviceId : deviceId;

      const device = await NotificationDevice.findOneAndUpdate(
        {
          userId: req.user._id,
          deviceId: targetDeviceId,
          platform: 'android'
        },
        {
          $set: {
            pushProvider: 'fcm',
            pushToken: trimmedToken,
            deviceId: targetDeviceId,
            deviceName: deviceName || 'Samsung Galaxy (Alumnex APK)',
            appVersion: appVersion || '1.0.0',
            enabled: true,
            permission: 'granted',
            tokenUpdatedAt: new Date(),
            lastSeenAt: new Date(),
            lastRegistrationError: null,
            firebaseProjectId: firebaseAdmin.getProjectId() || undefined
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      // Clean up any remaining duplicate rows for this user with the same pushToken
      await NotificationDevice.deleteMany({
        userId: req.user._id,
        platform: 'android',
        pushToken: trimmedToken,
        _id: { $ne: device._id }
      }).catch(() => {});

      // Also update ReminderPreference mobileAppEnabled flag
      await ReminderPreference.findOneAndUpdate(
        { userId: req.user._id },
        { $set: { mobileAppEnabled: true } },
        { upsert: true, new: true }
      );

      return res.json({
        success: true,
        message: 'Native Android FCM device registered successfully',
        deviceId: device.deviceId
      });
    }

    const device = await NotificationDevice.findOneAndUpdate(
      {
        userId: req.user._id,
        deviceId,
        platform
      },
      {
        $set: {
          pushProvider,
          pushToken: pushToken ? pushToken.trim() : undefined,
          deviceName: deviceName || 'Device',
          appVersion: appVersion || '1.0.0',
          enabled: true,
          permission: 'granted',
          tokenUpdatedAt: new Date(),
          lastSeenAt: new Date(),
          lastRegistrationError: null
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.json({
      success: true,
      message: 'Device registered successfully',
      deviceId: device.deviceId
    });
  } catch (error) {
    console.error('[Notifications] Device register error:', error.message);
    res.status(500).json({ message: 'Failed to register device' });
  }
});

// @desc    Unregister a device
// @route   POST /api/notifications/devices/unregister
// @access  Private
router.post('/devices/unregister', protect, async (req, res) => {
  try {
    const { deviceId, platform } = req.body;
    const filter = { userId: req.user._id };
    if (deviceId) filter.deviceId = deviceId;
    if (platform) filter.platform = platform;

    await NotificationDevice.deleteMany(filter);
    res.json({ success: true, message: 'Device unregistered successfully' });
  } catch (error) {
    console.error('[Notifications] Device unregister error:', error.message);
    res.status(500).json({ message: 'Failed to unregister device' });
  }
});

// @desc    List all active notification devices for current user
// @route   GET /api/notifications/devices
// @access  Private
router.get('/devices', protect, async (req, res) => {
  try {
    const devices = await NotificationDevice.find({
      userId: req.user._id,
      enabled: true
    }).select('platform pushProvider deviceId deviceName browser appVersion lastSeenAt lastDeliveryAt lastDeliveryStatus lastError permission enabled createdAt').lean();

    res.json({
      success: true,
      count: devices.length,
      devices
    });
  } catch (error) {
    console.error('[Notifications] Fetch devices error:', error.message);
    res.status(500).json({ message: 'Failed to load registered devices' });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// UNIFIED NOTIFICATION PREFERENCES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// @desc    Get user's complete notification preferences
// @route   GET /api/notifications/preferences
// @access  Private
router.get('/preferences', protect, async (req, res) => {
  try {
    let prefs = await ReminderPreference.findOne({ userId: req.user._id });
    if (!prefs) {
      prefs = await ReminderPreference.create({ userId: req.user._id });
    }

    res.json({
      success: true,
      preferences: prefs
    });
  } catch (error) {
    console.error('Error fetching notification preferences:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update notification preferences
// @route   PUT /api/notifications/preferences
// @access  Private
router.put('/preferences', protect, async (req, res) => {
  try {
    const allowedFields = [
      'emailEnabled', 'inAppEnabled', 'webPushEnabled', 'mobileAppEnabled',
      'emailMode', 'dailyReminder', 'streakAlert', 'milestoneAlert',
      'goalCompletion', 'weeklySummary', 'platformUpdates', 'interviewReminder',
      'mentorshipReminder', 'jobAlerts', 'chatMessages', 'connectionRequests',
      'socialReactions', 'securityAlerts', 'systemAnnouncements', 'reminderTime',
      'quietHoursEnabled', 'quietHoursStart', 'quietHoursEnd', 'timezone', 'reminderDays'
    ];

    const updateData = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updateData[field] = req.body[field];
      }
    }

    const updated = await ReminderPreference.findOneAndUpdate(
      { userId: req.user._id },
      { $set: updateData },
      { new: true, upsert: true, runValidators: true }
    );

    res.json({
      success: true,
      message: 'Notification preferences updated successfully',
      preferences: updated
    });
  } catch (error) {
    console.error('Error updating notification preferences:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TEST NOTIFICATION SUITE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// @desc    Send a real test notification to specified channel
// @route   POST /api/notifications/test
// @access  Private
router.post('/test', protect, async (req, res) => {
  try {
    const { channel = 'web', type = 'STREAK_AT_RISK' } = req.body;
    const io = req.app.get('io');

    const testEvent = {
      type: NOTIFICATION_TYPES[type] || NOTIFICATION_TYPES.STREAK_AT_RISK,
      userId: req.user._id,
      title: '🔥 Alumnex Notification Test',
      body: `Testing ${channel.toUpperCase()} delivery! Your unified multi-channel notifications are working smoothly.`,
      priority: 'high',
      deepLink: '/activity?tab=today',
      data: { test: true, channel, timestamp: new Date().toISOString() },
      io
    };

    // If channel specific test is requested, dispatch directly
    if (channel === 'web') {
      const webResult = await webPushService.sendToUser(req.user._id, {
        title: testEvent.title,
        body: testEvent.body,
        deepLink: testEvent.deepLink,
        type: testEvent.type,
        data: testEvent.data
      });

      return res.json({
        success: webResult.sent > 0,
        channel: 'web',
        deliveredCount: webResult.sent,
        totalDevices: webResult.total,
        details: webResult,
        message: webResult.sent > 0
          ? `Web push sent to ${webResult.sent} active browser(s)!`
          : (webResult.total === 0
              ? 'No active web push subscriptions found. Please enable web notifications in settings first.'
              : 'Failed to deliver web push notification.')
      });
    }

    if (channel === 'android') {
      const fcmResult = await fcmService.sendToUser(req.user._id, {
        title: testEvent.title || 'Alumnex Connect Test',
        body: testEvent.body || 'This is a test notification from Alumnex Connect.',
        deepLink: testEvent.deepLink || '/activity',
        type: testEvent.type || 'SYSTEM_ANNOUNCEMENT',
        data: testEvent.data || {}
      });

      let diagnosticMessage = '';
      if (fcmResult.sent > 0) {
        diagnosticMessage = `Dispatched to ${fcmResult.sent} registered Android device(s)!`;
      } else if (fcmResult.total === 0) {
        diagnosticMessage = 'No registered Android devices found. Open the Alumnex APK on your Android device to register with FCM.';
      } else {
        const firstFailed = fcmResult.details?.find(d => !d.success) || {};
        const deviceName = firstFailed.deviceName || 'Android Device';
        if (firstFailed.status === 'unregistered') {
          diagnosticMessage = `Android notification delivery failed.\nDevice: ${deviceName}\nStatus: Unregistered\nReason: FCM registration token is expired or no longer registered.\nAction: Invalid registration removed. Reopen the Alumnex APK to register again.`;
        } else if (firstFailed.status === 'temporary-failure') {
          diagnosticMessage = `Android notification delivery temporarily unavailable.\nDevice: ${deviceName}\nStatus: Temporary Failure\nReason: Firebase service or network error.\nAction: The device registration was retained.`;
        } else if (firstFailed.status === 'invalid-token') {
          diagnosticMessage = `Android notification delivery failed.\nDevice: ${deviceName}\nStatus: Invalid Token\nReason: Registered token is invalid or a development mock token.\nAction: Invalid token removed. Open the native APK to register a real FCM token.`;
        } else {
          diagnosticMessage = `Android notification delivery failed.\nDevice: ${deviceName}\nStatus: Failed\nReason: ${firstFailed.error || 'Failed to deliver FCM push notification.'}`;
        }
      }

      return res.json({
        success: fcmResult.sent > 0,
        channel: 'android',
        deliveredCount: fcmResult.sent,
        totalDevices: fcmResult.total,
        details: fcmResult,
        message: diagnosticMessage
      });
    }

    if (channel === 'in-app') {
      const notifDoc = await Notification.create({
        recipient: req.user._id,
        type: 'test-notification',
        title: testEvent.title,
        content: testEvent.body,
        priority: 'high',
        actionUrl: '/activity',
        metadata: { source: 'system', category: 'test' }
      });

      if (io) {
        io.to(req.user._id.toString()).emit('new-notification', {
          _id: notifDoc._id,
          title: notifDoc.title,
          content: notifDoc.content,
          type: notifDoc.type,
          actionUrl: notifDoc.actionUrl,
          createdAt: notifDoc.createdAt
        });
      }

      return res.json({
        success: true,
        channel: 'in-app',
        notificationId: notifDoc._id,
        message: 'In-app notification created and broadcast via Socket.IO!'
      });
    }

    // Default: Unified dispatch through all eligible channels
    const dispatchResult = await notificationDispatcher.dispatch(testEvent);
    res.json({
      success: true,
      channel: 'unified',
      result: dispatchResult,
      message: 'Test notification processed by Unified Notification Dispatcher.'
    });
  } catch (error) {
    console.error('[Notifications] Test notification error:', error.message);
    res.status(500).json({ success: false, message: error.message || 'Test failed' });
  }
});


// @desc    Get notification statistics
// @route   GET /api/notifications/stats
// @access  Private
router.get('/stats', protect, async (req, res) => {
  try {
    const { period = '30_days' } = req.query;
    
    let startDate;
    switch (period) {
      case '7_days':
        startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        break;
      case '30_days':
        startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        break;
      case '90_days':
        startDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        break;
      default:
        startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    }

    const stats = {
      total: await Notification.countDocuments({ recipient: req.user.id }),
      unread: await Notification.countDocuments({ recipient: req.user.id, isRead: false }),
      recent: await Notification.countDocuments({ 
        recipient: req.user.id, 
        createdAt: { $gte: startDate } 
      }),
      byType: await Notification.aggregate([
        { $match: { recipient: req.user.id } },
        { $group: { _id: '$type', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      byPriority: await Notification.aggregate([
        { $match: { recipient: req.user.id } },
        { $group: { _id: '$priority', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ])
    };

    res.json({ stats });
  } catch (error) {
    console.error('Error fetching notification stats:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark notification as actionable
// @route   PUT /api/notifications/:id/action
// @access  Private
router.put('/:id/action', protect, async (req, res) => {
  try {
    const notification = await Notification.findById(String(req.params.id));
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    if (notification.recipient.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (!notification.requiresAction) {
      return res.status(400).json({ message: 'Notification does not require action' });
    }

    // Mark as action taken
    notification.actionTaken = true;
    notification.actionTakenAt = new Date();
    await notification.save();

    res.json({ message: 'Action marked as taken' });
  } catch (error) {
    console.error('Error marking notification action:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get actionable notifications
// @route   GET /api/notifications/actionable
// @access  Private
router.get('/actionable', protect, async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const actionableNotifications = await Notification.findActionable(req.user.id, {
      skip,
      limit: parseInt(limit)
    });

    const total = await Notification.countDocuments({
      recipient: req.user.id,
      requiresAction: true,
      actionTaken: { $ne: true }
    });

    res.json({
      notifications: actionableNotifications,
      pagination: {
        current: parseInt(page),
        pages: Math.ceil(total / parseInt(limit)),
        total,
        hasNext: parseInt(page) * parseInt(limit) < total,
        hasPrev: parseInt(page) > 1
      }
    });
  } catch (error) {
    console.error('Error fetching actionable notifications:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get FCM configuration diagnostics (No sensitive secrets exposed)
// @route   GET /api/notifications/fcm-status
// @access  Private
router.get('/fcm-status', protect, async (req, res) => {
  try {
    const diagnostic = firebaseAdmin.getDiagnosticInfo();
    const registeredDevicesCount = await NotificationDevice.countDocuments({
      userId: req.user._id,
      platform: 'android',
      enabled: true
    });

    res.json({
      success: true,
      ...diagnostic,
      userRegisteredDevices: registeredDevicesCount
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @desc    Direct test FCM send to a specific device or user's registered devices
// @route   POST /api/notifications/test-fcm
// @access  Private
router.post('/test-fcm', protect, async (req, res) => {
  try {
    const { deviceId, token, title, body, deepLink } = req.body;

    let targetToken = token;
    let targetDevice = null;

    if (deviceId) {
      targetDevice = await NotificationDevice.findOne({
        userId: req.user._id,
        deviceId,
        platform: 'android'
      });
      if (!targetDevice) {
        return res.status(404).json({
          success: false,
          message: `Registered Android device with ID "${deviceId}" not found for this user.`
        });
      }
      targetToken = targetDevice.pushToken;
    }

    if (targetToken && !deviceId) {
      // Ensure explicit push token belongs to the authenticated user (prevents arbitrary-device spam)
      targetDevice = await NotificationDevice.findOne({
        userId: req.user._id,
        pushToken: String(targetToken).trim(),
        platform: 'android'
      });
      if (!targetDevice) {
        return res.status(403).json({
          success: false,
          message: 'Not authorized to send test push to an unregistered device token.'
        });
      }
      targetToken = targetDevice.pushToken;
    }

    if (!targetToken && !deviceId) {
      // Send to all user's registered Android devices
      const summary = await fcmService.sendToUser(req.user._id, {
        title: title || 'Alumnex FCM Diagnostic Test',
        body: body || 'Real-time FCM delivery verification test.',
        deepLink: deepLink || '/activity',
        type: 'SYSTEM_ANNOUNCEMENT'
      });
      return res.json({
        success: summary.sent > 0,
        summary
      });
    }

    const result = await fcmService.sendToDevice(targetToken, {
      title: title || 'Alumnex FCM Diagnostic Test',
      body: body || 'Real-time FCM delivery verification test.',
      deepLink: deepLink || '/activity',
      type: 'SYSTEM_ANNOUNCEMENT'
    }, { deviceDoc: targetDevice });

    res.json({
      success: result.success,
      result
    });
  } catch (error) {
    console.error('[Notifications] Direct FCM test error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
