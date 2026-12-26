const escapeRegex = require('../utils/escapeRegex');
const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { protect, admin } = require('../middleware/auth');
const User = require('../models/User');
const Job = require('../models/Job');
const Event = require('../models/Event');
const ForumPost = require('../models/ForumPost');
const Contest = require('../models/Contest');
const Notification = require('../models/Notification');
const sendEmail = require('../utils/sendEmail');

const ADMIN_CACHE_TTL_MS = Math.max(5000, Number(process.env.ADMIN_STATS_CACHE_TTL_MS || 30000));
const MAX_ADMIN_QUERY_CONCURRENCY = Math.max(1, Math.min(5, Number(process.env.MAX_ADMIN_QUERY_CONCURRENCY || 3)));
const adminStatsCache = new Map();
const inFlightAdminQueries = new Map();

function getAdminCached(key, req) {
  if (process.env.NODE_ENV === 'test' || req?.query?.fresh === '1') return null;
  const entry = adminStatsCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value;
  }
  if (entry) adminStatsCache.delete(key);
  return null;
}

function setAdminCached(key, value) {
  if (process.env.NODE_ENV === 'test') return;
  if (adminStatsCache.size >= 20) {
    const oldest = adminStatsCache.keys().next().value;
    if (oldest !== undefined) adminStatsCache.delete(oldest);
  }
  adminStatsCache.set(key, { value, expiresAt: Date.now() + ADMIN_CACHE_TTL_MS });
}

async function runBounded(taskFns, concurrency = MAX_ADMIN_QUERY_CONCURRENCY) {
  const results = new Array(taskFns.length);
  let cursor = 0;

  async function worker() {
    while (cursor < taskFns.length) {
      const idx = cursor++;
      results[idx] = await taskFns[idx]();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, taskFns.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function coalesceAdminQuery(key, req, factory) {
  if (req?.query?.fresh !== '1' && inFlightAdminQueries.has(key)) {
    return inFlightAdminQueries.get(key);
  }
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      inFlightAdminQueries.delete(key);
    });
  inFlightAdminQueries.set(key, promise);
  return promise;
}

// @desc    Get admin dashboard statistics
// @route   GET /api/admin/dashboard
// @access  Private (Admin only)
router.get('/dashboard', [protect, admin], async (req, res) => {
  try {
    const cached = getAdminCached('admin:dashboard', req);
    if (cached) return res.json(cached);

    const payload = await coalesceAdminQuery('admin:dashboard', req, async () => {
      const nowDate = new Date();
      const [
        totalUsers,
        totalAlumni,
        totalStudents,
        pendingApprovals,
        totalJobs,
        activeJobs,
        totalEvents,
        upcomingEvents,
        totalForumPosts,
        totalContests,
        activeContests,
        recentUsers,
        recentJobs,
        recentEvents
      ] = await runBounded([
        () => User.countDocuments(),
        () => User.countDocuments({ role: 'alumni' }),
        () => User.countDocuments({ role: 'student' }),
        () => User.countDocuments({ isApproved: false, role: 'alumni' }),
        () => Job.countDocuments(),
        () => Job.countDocuments({ status: 'active' }),
        () => Event.countDocuments(),
        () => Event.countDocuments({ status: 'published', startDate: { $gt: nowDate } }),
        () => ForumPost.countDocuments(),
        () => Contest.countDocuments(),
        () => Contest.countDocuments({ status: 'ongoing' }),
        () => User.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .select('name email role createdAt isApproved')
          .lean(),
        () => Job.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .select('title company status createdAt')
          .lean(),
        () => Event.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .select('title eventType status startDate')
          .lean()
      ]);

      const built = {
        stats: {
          totalUsers,
          totalAlumni,
          totalStudents,
          pendingApprovals,
          totalJobs,
          activeJobs,
          totalEvents,
          upcomingEvents,
          totalForumPosts,
          totalContests,
          activeContests
        },
        recentActivities: {
          users: recentUsers,
          jobs: recentJobs,
          events: recentEvents
        }
      };

      setAdminCached('admin:dashboard', built);
      return built;
    });

    res.json(payload);
  } catch (error) {
    console.error('Error fetching admin dashboard:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get all users with filters
// @route   GET /api/admin/users
// @access  Private (Admin only)
router.get('/users', [protect, admin], async (req, res) => {
  try {
    const {
      role, status, isApproved, isVerified, q, search, page = 1, limit = 'all', sort = 'newest'
    } = req.query;

    let query = {};
    const rawLimit = String(limit || 'all').trim().toLowerCase();
    const fetchAll = rawLimit === 'all';
    const parsedPage = fetchAll ? 1 : Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = fetchAll ? 0 : Math.min(Math.max(1, parseInt(limit, 10) || 100), 1000);
    const skip = fetchAll ? 0 : (parsedPage - 1) * parsedLimit;

    // Filters
    const ALLOWED_ROLES = ['alumni', 'student', 'faculty', 'college', 'admin'];
    if (role && typeof role === 'string' && ALLOWED_ROLES.includes(role)) {
      query.role = role;
    }

    if (status && typeof status === 'string') {
      if (status === 'suspended') {
        query.isSuspended = true;
      } else if (status === 'pending') {
        query.isApproved = false;
      } else if (status === 'active') {
        query.isSuspended = { $ne: true };
        query.isActive = { $ne: false };
      } else if (['online', 'offline', 'away'].includes(status)) {
        query.status = status;
      }
    }

    if (isApproved !== undefined) query.isApproved = isApproved === 'true';
    if (isVerified !== undefined) query.isVerified = isVerified === 'true';

    // Search query (accept both q and search parameters)
    const searchQuery = typeof q === 'string' && q.trim() ? q : (typeof search === 'string' ? search : '');
    if (searchQuery.trim()) {
      const safeQ = escapeRegex(searchQuery.trim());
      query.$or = [
        { name: { $regex: safeQ, $options: 'i' } },
        { email: { $regex: safeQ, $options: 'i' } },
        { college: { $regex: safeQ, $options: 'i' } },
        { 'alumniInfo.company': { $regex: safeQ, $options: 'i' } },
        { 'alumniInfo.industry': { $regex: safeQ, $options: 'i' } }
      ];
    }

    // Sorting
    let sortOption = {};
    switch (sort) {
      case 'newest':
        sortOption = { createdAt: -1 };
        break;
      case 'oldest':
        sortOption = { createdAt: 1 };
        break;
      case 'name':
        sortOption = { name: 1 };
        break;
      case 'email':
        sortOption = { email: 1 };
        break;
      default:
        sortOption = { createdAt: -1 };
    }

    let usersQuery = User.find(query)
      .select('-password -resetPasswordOtp -resetPasswordExpires -resetPasswordOtpAttempts -verificationOtp -verificationOtpExpires -verificationOtpAttempts -twoFactorOtp -twoFactorOtpExpires -twoFactorOtpAttempts -deleteAccountOtp -deleteAccountExpires -deleteAccountOtpAttempts -mfa.totpSecretEncrypted -mfa.pendingTotpSecretEncrypted -mfa.pendingTotpExpiresAt -mfa.recoveryCodes -mfa.lastUsedTimeStep -mfa.failedAttempts -mfa.lockedUntil')
      .sort(sortOption);

    if (!fetchAll && parsedLimit > 0) {
      usersQuery = usersQuery.skip(skip).limit(parsedLimit);
    }

    const [users, total] = await Promise.all([
      usersQuery.lean(),
      User.countDocuments(query)
    ]);

    res.json({
      users,
      pagination: {
        current: parsedPage,
        pages: fetchAll || parsedLimit === 0 ? 1 : Math.ceil(total / parsedLimit),
        total,
        hasNext: !fetchAll && parsedLimit > 0 ? parsedPage * parsedLimit < total : false,
        hasPrev: parsedPage > 1
      }
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Approve/reject alumni account
// @route   PUT /api/admin/users/:id/approval
// @access  Private (Admin only)
router.put('/users/:id/approval', [protect, admin], [
  body('isApproved').isBoolean().withMessage('Approval status is required'),
  body('reason').optional().trim().isLength({ max: 500 }).withMessage('Reason must be under 500 characters')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { isApproved, reason } = req.body;
    const user = await User.findById(String(req.params.id));

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.role !== 'alumni') {
      return res.status(400).json({ message: 'Can only approve alumni accounts' });
    }

    user.isApproved = isApproved;
    user.approvedAt = isApproved ? new Date() : undefined;
    user.approvedBy = isApproved ? req.user.id : undefined;

    if (reason) {
      user.approvalNotes = reason;
    }

    await user.save();

    // Create notification for user
    await Notification.createNotification({
      recipient: user._id,
      sender: req.user.id,
      type: isApproved ? 'account_approved' : 'account_rejected',
      title: isApproved ? 'Account Approved' : 'Account Rejected',
      content: isApproved 
        ? 'Your alumni account has been approved. You can now access all features.'
        : `Your alumni account has been rejected: ${reason}`,
      relatedData: { userId: user._id }
    });

    res.json({ 
      message: `User ${isApproved ? 'approved' : 'rejected'} successfully`,
      user: user.toObject()
    });
  } catch (error) {
    console.error('Error updating user approval:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Verify alumni as mentor
// @route   PUT /api/admin/users/:id/mentor-verify
// @access  Private (Admin only)
router.put('/users/:id/mentor-verify', [protect, admin], [
  body('adminVerifiedMentor').isBoolean().withMessage('Verification status is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { adminVerifiedMentor } = req.body;
    const user = await User.findById(String(req.params.id));

    if (!user || user.role !== 'alumni') {
      return res.status(404).json({ message: 'Alumni not found' });
    }

    user.alumniInfo.adminVerifiedMentor = adminVerifiedMentor;
    await user.save();

    res.json({
      message: `Mentor status ${adminVerifiedMentor ? 'verified' : 'revoked'} successfully`,
      user: user.toObject()
    });
  } catch (error) {
    console.error('Error verifying mentor:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update user role
// @route   PUT /api/admin/users/:id/role
// @access  Private (Admin only)
router.put('/users/:id/role', [protect, admin], [
  body('role').isIn(['student', 'alumni', 'admin']).withMessage('Invalid role'),
  body('reason').optional().trim().isLength({ max: 500 }).withMessage('Reason must be under 500 characters')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { role, reason } = req.body;
    const user = await User.findById(String(req.params.id));

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.role === 'admin' && req.user.id !== user._id.toString()) {
      return res.status(400).json({ message: 'Cannot change admin role' });
    }

    const oldRole = user.role;
    user.role = role;

    // Reset role-specific fields when changing roles
    if (oldRole !== role) {
      if (role === 'alumni') {
        user.isApproved = false; // Require re-approval
        user.approvedAt = undefined;
        user.approvedBy = undefined;
      }
      user.studentInfo = {};
      user.alumniInfo = {};
    }

    if (reason) {
      user.roleChangeNotes = reason;
    }

    await user.save();

    // Create notification for user
    await Notification.createNotification({
      recipient: user._id,
      sender: req.user.id,
      type: 'role_changed',
      title: 'Role Changed',
      content: `Your role has been changed to ${role}`,
      relatedData: { userId: user._id }
    });

    res.json({ 
      message: 'User role updated successfully',
      user: user.toObject()
    });
  } catch (error) {
    console.error('Error updating user role:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Suspend/unsuspend user
// @route   PUT /api/admin/users/:id/suspend
// @access  Private (Admin only)
router.put('/users/:id/suspend', [protect, admin], [
  body('isSuspended').isBoolean().withMessage('Suspension status is required'),
  body('reason').optional().trim().isLength({ max: 500 }).withMessage('Reason must be under 500 characters'),
  body('duration').optional().isIn(['1_day', '3_days', '1_week', '1_month', 'permanent']).withMessage('Invalid suspension duration')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { isSuspended, reason, duration } = req.body;
    const user = await User.findById(String(req.params.id));

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.role === 'admin') {
      return res.status(400).json({ message: 'Cannot suspend admin users' });
    }

    user.isSuspended = isSuspended;
    user.suspendedAt = isSuspended ? new Date() : undefined;
    user.suspendedBy = isSuspended ? req.user.id : undefined;
    user.suspensionReason = reason;
    user.suspensionDuration = duration;

    if (duration && duration !== 'permanent') {
      const durationMap = {
        '1_day': 24 * 60 * 60 * 1000,
        '3_days': 3 * 24 * 60 * 60 * 1000,
        '1_week': 7 * 24 * 60 * 60 * 1000,
        '1_month': 30 * 24 * 60 * 60 * 1000
      };
      user.suspensionEndsAt = new Date(Date.now() + durationMap[duration]);
    } else if (duration === 'permanent') {
      user.suspensionEndsAt = undefined;
    }

    await user.save();

    // Create notification for user
    await Notification.createNotification({
      recipient: user._id,
      sender: req.user.id,
      type: isSuspended ? 'account_suspended' : 'account_unsuspended',
      title: isSuspended ? 'Account Suspended' : 'Account Unsuspended',
      content: isSuspended 
        ? `Your account has been suspended: ${reason}`
        : 'Your account has been unsuspended. You can now access all features.',
      relatedData: { userId: user._id }
    });

    res.json({ 
      message: `User ${isSuspended ? 'suspended' : 'unsuspended'} successfully`,
      user: user.toObject()
    });
  } catch (error) {
    console.error('Error updating user suspension:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get content moderation queue
// @route   GET /api/admin/moderation
// @access  Private (Admin only)
router.get('/moderation', [protect, admin], async (req, res) => {
  try {
    const { type, status, page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    let query = {};
    if (type) query.type = type;
    if (status) query.status = status;

    // Get flagged content
    const flaggedJobs = await Job.find({ isFlagged: true })
      .populate('postedBy', 'name email role')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ flaggedAt: -1 });

    const flaggedEvents = await Event.find({ isFlagged: true })
      .populate('organizer', 'name email role')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ flaggedAt: -1 });

    const flaggedPosts = await ForumPost.find({ isFlagged: true })
      .populate('author', 'name email role')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ flaggedAt: -1 });

    const flaggedContests = await Contest.find({ isFlagged: true })
      .populate('organizer', 'name email role')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ flaggedAt: -1 });

    const total = await Job.countDocuments({ isFlagged: true }) +
                  await Event.countDocuments({ isFlagged: true }) +
                  await ForumPost.countDocuments({ isFlagged: true }) +
                  await Contest.countDocuments({ isFlagged: true });

    res.json({
      flaggedContent: {
        jobs: flaggedJobs,
        events: flaggedEvents,
        posts: flaggedPosts,
        contests: flaggedContests
      },
      pagination: {
        current: parseInt(page),
        pages: Math.ceil(total / parseInt(limit)),
        total,
        hasNext: parseInt(page) * parseInt(limit) < total,
        hasPrev: parseInt(page) > 1
      }
    });
  } catch (error) {
    console.error('Error fetching moderation queue:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Moderate content
// @route   PUT /api/admin/moderate/:type/:id
// @access  Private (Admin only)
router.put('/moderate/:type/:id', [protect, admin], [
  body('action').isIn(['approve', 'reject', 'warn']).withMessage('Invalid moderation action'),
  body('reason').optional().trim().isLength({ max: 500 }).withMessage('Reason must be under 500 characters')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { type, id } = req.params;
    const { action, reason } = req.body;

    let content;
    let contentType;

    switch (type) {
      case 'job':
        content = await Job.findById(id);
        contentType = 'Job';
        break;
      case 'event':
        content = await Event.findById(id);
        contentType = 'Event';
        break;
      case 'post':
        content = await ForumPost.findById(id);
        contentType = 'Forum Post';
        break;
      case 'contest':
        content = await Contest.findById(id);
        contentType = 'Contest';
        break;
      default:
        return res.status(400).json({ message: 'Invalid content type' });
    }

    if (!content) {
      return res.status(404).json({ message: `${contentType} not found` });
    }

    // Apply moderation action
    switch (action) {
      case 'approve':
        content.isFlagged = false;
        content.moderatedBy = req.user.id;
        content.moderatedAt = new Date();
        content.moderationStatus = 'approved';
        break;
      case 'reject':
        content.isFlagged = false;
        content.moderatedBy = req.user.id;
        content.moderatedAt = new Date();
        content.moderationStatus = 'rejected';
        content.status = 'removed';
        break;
      case 'warn':
        content.isFlagged = false;
        content.moderatedBy = req.user.id;
        content.moderatedAt = new Date();
        content.moderationStatus = 'warned';
        break;
    }

    if (reason) {
      content.moderationReason = reason;
    }

    await content.save();

    // Create notification for content creator
    await Notification.createNotification({
      recipient: content.postedBy || content.organizer || content.author,
      sender: req.user.id,
      type: 'content_moderated',
      title: `${contentType} Moderated`,
      content: `Your ${contentType.toLowerCase()} has been ${action}${reason ? `: ${reason}` : ''}`,
      relatedData: {
        contentType: type,
        contentId: content._id
      }
    });

    res.json({ 
      message: `${contentType} ${action} successfully`,
      content
    });
  } catch (error) {
    console.error('Error moderating content:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get system analytics
// @route   GET /api/admin/analytics
// @access  Private (Admin only)
router.get('/analytics', [protect, admin], async (req, res) => {
  try {
    const { period = '30_days' } = req.query;
    const cacheKey = `admin:analytics:${period}`;
    const cached = getAdminCached(cacheKey, req);
    if (cached) return res.json(cached);

    const payload = await coalesceAdminQuery(cacheKey, req, async () => {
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
        case '1_year':
          startDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
          break;
        default:
          startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      }

      // Calculate real user growth series (cumulative for last 4 weeks)
      const now = Date.now();
      const oneWeek = 7 * 24 * 60 * 60 * 1000;

      const week1Date = new Date(now - 3 * oneWeek);
      const week2Date = new Date(now - 2 * oneWeek);
      const week3Date = new Date(now - 1 * oneWeek);
      const week4Date = new Date(now);

      const Mentorship = require('../models/Mentorship');
      const Message = require('../models/Message');

      const [
        week1Users,
        week2Users,
        week3Users,
        week4Users,
        newUsersCount,
        activeUsersCount,
        jobsCount,
        eventsCount,
        postsCount,
        contestsCount,
        connectionsAgg,
        totalMentorships,
        totalMessages
      ] = await runBounded([
        () => User.countDocuments({ createdAt: { $lte: week1Date } }),
        () => User.countDocuments({ createdAt: { $lte: week2Date } }),
        () => User.countDocuments({ createdAt: { $lte: week3Date } }),
        () => User.countDocuments({ createdAt: { $lte: week4Date } }),
        () => User.countDocuments({ createdAt: { $gte: startDate } }),
        () => User.countDocuments({ lastActive: { $gte: startDate } }),
        () => Job.countDocuments({ createdAt: { $gte: startDate } }),
        () => Event.countDocuments({ createdAt: { $gte: startDate } }),
        () => ForumPost.countDocuments({ createdAt: { $gte: startDate } }),
        () => Contest.countDocuments({ createdAt: { $gte: startDate } }),
        () => User.aggregate([
          { $group: { _id: null, total: { $sum: { $cond: [{ $isArray: '$connections' }, { $size: '$connections' }, 0] } } } }
        ]).then(result => result[0]?.total || 0),
        () => Mentorship.countDocuments(),
        () => Message.countDocuments()
      ]);

      const userGrowthSeries = [
        { name: 'Week 1', Users: week1Users },
        { name: 'Week 2', Users: week2Users },
        { name: 'Week 3', Users: week3Users },
        { name: 'Week 4', Users: week4Users }
      ];

      const analytics = {
        userGrowth: {
          total: week4Users,
          new: newUsersCount,
          active: activeUsersCount
        },
        contentGrowth: {
          jobs: jobsCount,
          events: eventsCount,
          posts: postsCount,
          contests: contestsCount
        },
        engagement: {
          totalConnections: connectionsAgg,
          totalMentorships,
          totalMessages
        },
        userGrowthSeries
      };

      const built = { analytics };
      setAdminCached(cacheKey, built);
      return built;
    });

    res.json(payload);
  } catch (error) {
    console.error('Error fetching analytics:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Send system notification & broadcast
// @route   POST /api/admin/notifications
// @access  Private (Admin only)
router.post('/notifications', [protect, admin], [
  body('title').trim().isLength({ min: 5, max: 100 }).withMessage('Title must be 5-100 characters'),
  body('content').trim().isLength({ min: 10, max: 2000 }).withMessage('Content must be 10-2000 characters'),
  body('type').isIn(['announcement', 'maintenance', 'update', 'warning']).withMessage('Invalid notification type'),
  body('recipients').isIn(['all', 'alumni', 'students', 'specific']).withMessage('Invalid recipient type'),
  body('specificUsers').optional().isArray().withMessage('Specific users must be an array'),
  body('priority').optional().isIn(['low', 'normal', 'high', 'urgent']).withMessage('Invalid priority level'),
  body('scheduledFor').optional({ nullable: true, checkFalsy: true }).isISO8601().withMessage('Invalid schedule date')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: errors.array().map(e => e.msg).join(', '),
        errors: errors.array() 
      });
    }

    const {
      title, content, type, recipients, specificUsers, priority = 'normal', scheduledFor, sendEmailBroadcast = true
    } = req.body;

    let targetUsers = [];
    const Message = require('../models/Message');

    const activeQuery = { isActive: { $ne: false } };

    switch (recipients) {
      case 'all':
        targetUsers = await User.find(activeQuery).select('_id email name');
        break;
      case 'alumni':
        targetUsers = await User.find({ ...activeQuery, role: 'alumni' }).select('_id email name');
        break;
      case 'students':
        targetUsers = await User.find({ ...activeQuery, role: 'student' }).select('_id email name');
        break;
      case 'specific':
        if (!specificUsers || specificUsers.length === 0) {
          return res.status(400).json({ message: 'Specific users required when recipient type is specific' });
        }
        targetUsers = await User.find({ _id: { $in: specificUsers }, ...activeQuery }).select('_id email name');
        break;
    }

    if (targetUsers.length === 0) {
      return res.status(400).json({ message: 'No target users found for the selected audience' });
    }

    // Helper to send emails asynchronously in background chunks so HTTP request is never blocked
    const dispatchBroadcastEmails = async (users, emailTitle, emailContent) => {
      const validRecipients = users.filter(u => u.email && u.email.includes('@'));
      console.log(`[Broadcast] Dispatching background emails to ${validRecipients.length} recipients...`);

      const portalUrl = (process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',')[0].trim() : 'https://alumnex-connect.onrender.com');
      const CHUNK_SIZE = 3;

      for (let i = 0; i < validRecipients.length; i += CHUNK_SIZE) {
        const chunk = validRecipients.slice(i, i + CHUNK_SIZE);
        await Promise.allSettled(chunk.map(async (user) => {
          try {
            await sendEmail({
              email: user.email,
              subject: emailTitle,
              message: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937;">
                  <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
                    <h2 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 700;">Alumnex Connect Notification</h2>
                  </div>
                  <div style="background-color: #ffffff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
                    <p style="font-size: 16px; margin-top: 0;">Hello <strong>${user.name || 'Alumnex Member'}</strong>,</p>
                    <p style="color: #4b5563; font-size: 14px;">We have an important announcement for you:</p>
                    <div style="background-color: #f8fafc; border-left: 4px solid #4f46e5; padding: 16px; border-radius: 6px; margin: 20px 0;">
                      <h3 style="margin-top: 0; color: #1e1b4b; font-size: 18px;">${emailTitle}</h3>
                      <p style="color: #334155; margin-bottom: 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap;">${emailContent}</p>
                    </div>
                    <p style="margin-top: 24px; text-align: center;">
                      <a href="${portalUrl}" 
                         style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">
                        Open Alumnex Portal
                      </a>
                    </p>
                    <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
                    <p style="font-size: 12px; color: #94a3b8; text-align: center; margin: 0;">This is an automated system announcement from Alumnex Connect. Please do not reply directly to this email.</p>
                  </div>
                </div>
              `
            });
          } catch (emailErr) {
            console.error(`[Broadcast] Failed to email ${user.email}:`, emailErr.message);
          }
        }));

        // Gentle delay between batches to respect SMTP/API rate limits
        if (i + CHUNK_SIZE < validRecipients.length) {
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
      console.log(`[Broadcast] Finished sending background emails.`);
    };

    const executeBroadcast = async () => {
      // 1. Create bulk in-app notifications
      const notifications = targetUsers.map(user => ({
        recipient: user._id,
        sender: req.user.id,
        type: 'system-announcement',
        title,
        content,
        priority,
        relatedData: { data: { notificationType: type } }
      }));

      const BATCH_SIZE = 100;
      for (let i = 0; i < notifications.length; i += BATCH_SIZE) {
        const batch = notifications.slice(i, i + BATCH_SIZE);
        try {
          await Notification.insertMany(batch, { ordered: false });
        } catch (batchErr) {
          console.warn('[Broadcast] In-app notification batch warning:', batchErr.message);
        }
      }

      // 2. Also send as an Inbox Message to every user (exclude admin themselves)
      const adminId = req.user.id.toString();
      const messageRecipients = targetUsers.filter(u => u._id.toString() !== adminId);

      if (messageRecipients.length > 0) {
        const messages = messageRecipients.map(user => {
          const conversationId = Message.generateConversationId(req.user.id, user._id);
          return {
            sender: req.user.id,
            receiver: user._id,
            content: `**${title}**\n\n${content}`,
            messageType: 'text',
            conversationId
          };
        });

        for (let i = 0; i < messages.length; i += BATCH_SIZE) {
          const batch = messages.slice(i, i + BATCH_SIZE);
          try {
            await Message.insertMany(batch, { ordered: false });
          } catch (batchErr) {
            console.warn('[Broadcast] Inbox message batch warning:', batchErr.message);
          }
        }
      }

      // 3. Dispatch emails asynchronously in background if requested or announcement/update
      const shouldEmail = sendEmailBroadcast !== false && (type === 'announcement' || type === 'update' || sendEmailBroadcast === true);
      if (shouldEmail) {
        setImmediate(() => {
          dispatchBroadcastEmails(targetUsers, title, content).catch(err => {
            console.error('[Broadcast] Background email dispatch error:', err);
          });
        });
      }
    };

    if (scheduledFor) {
      const delay = new Date(scheduledFor).getTime() - Date.now();
      if (delay > 0) {
        setTimeout(() => {
          executeBroadcast().catch(err => console.error('Error executing scheduled broadcast:', err));
        }, delay);
        return res.json({ 
          success: true,
          message: `System notification scheduled for ${new Date(scheduledFor).toLocaleString()}`,
          sentCount: targetUsers.length
        });
      }
    }

    await executeBroadcast();

    const emailNote = (sendEmailBroadcast !== false && (type === 'announcement' || type === 'update' || sendEmailBroadcast === true))
      ? ' and emails queued for delivery'
      : '';

    res.json({ 
      success: true,
      message: `System notification sent to ${targetUsers.length} users${emailNote}!`,
      sentCount: targetUsers.length
    });
  } catch (error) {
    console.error('Error sending system notification:', error);
    res.status(500).json({ message: error.message || 'Server error while sending broadcast' });
  }
});

// @desc    Get engagement digest stats
// @route   GET /api/admin/engagement-stats
// @access  Private (Admin only)
router.get('/engagement-stats', [protect, admin], async (req, res) => {
  try {
    const now = Date.now();
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const totalUsers = await User.countDocuments({ isActive: true });
    const inactiveUsers = await User.countDocuments({ 
      isActive: true, 
      $or: [
        { lastActive: { $lt: sevenDaysAgo } },
        { lastActive: { $exists: false } }
      ] 
    });
    const digestSubscribers = await User.countDocuments({
      isActive: true,
      'emailPreferences.weeklyDigest': { $ne: false }
    });
    const recentlySent = await User.countDocuments({
      lastEngagementEmailSent: { $gte: sevenDaysAgo }
    });

    res.json({
      success: true,
      stats: {
        totalUsers,
        inactiveUsers,
        digestSubscribers,
        recentlySent,
        cronSchedule: process.env.WEEKLY_DIGEST_CRON || '0 10 * * 1 (Every Monday at 10:00 AM)',
        emailProvider: process.env.BREVO_SMTP_KEY ? 'Brevo SMTP Relay' : process.env.BREVO_API_KEY ? 'Brevo HTTPS API' : 'Fallback SMTP',
        smtpKeyConfigured: !!(process.env.BREVO_SMTP_KEY || (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.startsWith('xsmtpsib-')))
      }
    });
  } catch (error) {
    console.error('Error fetching engagement stats:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Trigger weekly engagement digest email
// @route   POST /api/admin/trigger-weekly-engagement
// @access  Private (Admin only)
router.post('/trigger-weekly-engagement', [protect, admin], async (req, res) => {
  try {
    const { testEmail, dryRun, forceAll } = req.body;
    const { runWeeklyEngagementJob } = require('../jobs/engagementCron');

    const result = await runWeeklyEngagementJob({
      testEmail: testEmail ? testEmail.trim() : null,
      dryRun: Boolean(dryRun),
      forceAll: Boolean(forceAll),
      delayMs: testEmail ? 0 : 250
    });

    res.json({
      success: result.success,
      message: testEmail 
        ? `Test engagement email dispatched to ${testEmail}`
        : `Weekly engagement run completed. Sent: ${result.sentCount}, Inactive: ${result.inactiveUsersCount}, Skipped: ${result.skippedCount}`,
      result
    });
  } catch (error) {
    console.error('Error triggering weekly engagement:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SYSTEM HEALTH & ERROR INCIDENTS (ADMIN ONLY)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const incidentService = require('../services/incidentService');
const fleetMonitorService = require('../services/fleetMonitorService');
const AdminIncident = require('../models/AdminIncident');
const { redactSensitiveData } = require('../utils/errorClassification');

/**
 * @desc    Probe and monitor all 3 backend servers, Redis caches, and frontend server
 * @route   GET /api/admin/fleet-health
 * @access  Private (Admin only)
 */
router.get('/fleet-health', [protect, admin], async (req, res) => {
  try {
    const fleet = await fleetMonitorService.getFleetHealth({
      currentHost: req.get('host'),
      protocol: req.headers['x-forwarded-proto'] || req.protocol || 'https'
    });
    res.json({ success: true, ...fleet });
  } catch (error) {
    console.error('[Admin] Error probing fleet health:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve fleet monitoring telemetry' });
  }
});

/**
 * @desc    Run an immediate on-demand probe across the infrastructure fleet
 * @route   POST /api/admin/fleet-health/probe
 * @access  Private (Admin only)
 */
router.post('/fleet-health/probe', [protect, admin], async (req, res) => {
  try {
    const fleet = await fleetMonitorService.getFleetHealth({
      currentHost: req.get('host'),
      protocol: req.headers['x-forwarded-proto'] || req.protocol || 'https',
      forceRefresh: true
    });
    res.json({
      success: true,
      message: `Live fleet probe complete (${fleet.summary.backendsHealthy}/${fleet.summary.backendsTotal} backends healthy)`,
      ...fleet
    });
  } catch (error) {
    console.error('[Admin] Error during manual fleet probe:', error);
    res.status(500).json({ success: false, message: 'Failed to execute live fleet probe' });
  }
});

/**
 * @desc    Get live communication, calling, presence, TURN & LiveKit diagnostics
 * @route   GET /api/admin/communication-diagnostics
 * @access  Private (Admin only)
 */
router.get('/communication-diagnostics', [protect, admin], async (req, res) => {
  try {
    const coordinationRedis = require('../utils/coordinationRedis');
    const callsModule = require('./calls');
    const os = require('os');

    const [coordDiag, activeUsers] = await Promise.all([
      coordinationRedis.getDiagnostics().catch(err => ({ status: 'failing', lastError: err.message })),
      coordinationRedis.getActiveUsers().catch(() => [])
    ]);

    const webrtc = typeof callsModule.getWebRtcReadiness === 'function'
      ? callsModule.getWebRtcReadiness()
      : null;
    const io = req.app.get('io');
    const commStats = typeof io?._getCommunicationStats === 'function' ? io._getCommunicationStats() : null;

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
      coordinationRedis: coordDiag,
      presence: {
        activeUsersCount: activeUsers.length,
        statuses: activeUsers.reduce((acc, u) => {
          const st = u.status || u.availability || 'online';
          acc[st] = (acc[st] || 0) + 1;
          return acc;
        }, {})
      },
      webrtc,
      callFlowTelemetry: commStats
    });
  } catch (error) {
    console.error('[Admin] Error fetching communication diagnostics:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve communication diagnostics' });
  }
});

/**
 * @desc    Get overall System Health and status across all external integrations
 * @route   GET /api/admin/system-health
 * @access  Private (Admin only)
 */
router.get('/system-health', [protect, admin], async (req, res) => {
  try {
    const health = await incidentService.getIntegrationHealth();
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...health
    });
  } catch (error) {
    console.error('[Admin] Error fetching system health:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve system health diagnostics' });
  }
});

/**
 * @desc    Query and filter error incidents
 * @route   GET /api/admin/incidents
 * @access  Private (Admin only)
 */
router.get('/incidents', [protect, admin], async (req, res) => {
  try {
    const data = await incidentService.listIncidents(req.query);
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('[Admin] Error listing incidents:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve error incidents' });
  }
});

/**
 * @desc    Get single incident details with full masked technical diagnostic context
 * @route   GET /api/admin/incidents/:id
 * @access  Private (Admin only)
 */
router.get('/incidents/:id', [protect, admin], async (req, res) => {
  try {
    const incident = await AdminIncident.findById(String(req.params.id))
      .populate('affectedUsers', 'name email role photo')
      .populate('resolvedBy', 'name email');

    if (!incident) {
      return res.status(404).json({ success: false, message: 'Incident not found' });
    }

    res.json({
      success: true,
      incident: redactSensitiveData(incident.toObject())
    });
  } catch (error) {
    console.error('[Admin] Error fetching incident details:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve incident details' });
  }
});

/**
 * @desc    Update incident status (open, acknowledged, investigating, resolved, etc.)
 * @route   PATCH /api/admin/incidents/:id/status
 * @access  Private (Admin only)
 */
router.patch('/incidents/:id/status', [protect, admin], async (req, res) => {
  try {
    const { status, note, resolutionNotes } = req.body;
    const validStatuses = ['open', 'acknowledged', 'investigating', 'mitigated', 'resolved', 'ignored'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid incident status' });
    }

    const updated = await incidentService.updateIncidentStatus(req.params.id, status, {
      adminUser: req.user,
      note,
      resolutionNotes
    });

    console.log(`[Admin Audit] Admin ${req.user.email} changed incident ${req.params.id} to '${status}'.`);

    res.json({
      success: true,
      message: `Incident status updated to ${status}`,
      incident: updated
    });
  } catch (error) {
    console.error('[Admin] Error updating incident status:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to update incident status' });
  }
});

/**
 * @desc    Perform live test/ping check on a specific integration
 * @route   POST /api/admin/system-health/test-integration
 * @access  Private (Admin only)
 */
router.post('/system-health/test-integration', [protect, admin], async (req, res) => {
  try {
    const { provider } = req.body;
    let result = { provider, healthy: true, message: 'Provider check passed' };

    if (provider === 'google-calendar') {
      const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
      result = {
        provider,
        healthy: Boolean(clientId && clientSecret),
        clientIdConfigured: Boolean(clientId),
        clientSecretConfigured: Boolean(clientSecret),
        message: Boolean(clientId && clientSecret)
          ? 'Google Calendar OAuth credentials are configured'
          : 'Google Calendar OAuth credentials missing in environment variables'
      };
    } else if (provider === 'firebase-fcm') {
      const fbConfigured = Boolean(process.env.FIREBASE_PROJECT_ID || process.env.FIREBASE_SERVICE_ACCOUNT);
      result = {
        provider,
        healthy: fbConfigured,
        message: fbConfigured ? 'Firebase credentials configured' : 'Firebase credentials not found'
      };
    } else if (provider === 'mongodb') {
      const mongoose = require('mongoose');
      const isConnected = mongoose.connection.readyState === 1;
      result = {
        provider,
        healthy: isConnected,
        readyState: mongoose.connection.readyState,
        message: isConnected ? 'MongoDB connected and operational' : 'MongoDB connection not ready'
      };
    } else if (provider === 'redis') {
      const cache = require('../utils/cache');
      const diag = typeof cache.getDiagnostics === 'function' ? await cache.getDiagnostics() : { status: 'unknown' };
      result = {
        provider,
        healthy: diag.status === 'healthy',
        ...diag,
        message: diag.mode === 'redis'
          ? (diag.connected ? `Redis PING succeeded (${diag.latencyMs}ms)` : 'Redis configured but disconnected')
          : 'Running in local in-memory fallback cache mode'
      };
    } else if (provider === 'ai') {
      const configured = ['GROQ_API_KEY', 'GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'OPENROUTER_API_KEY']
        .filter((k) => Boolean(process.env[k]?.trim()))
        .map((k) => k.replace('_API_KEY', '').toLowerCase());
      result = {
        provider,
        healthy: configured.length > 0,
        configuredProviders: configured,
        message: configured.length > 0
          ? `Configured AI providers: ${configured.join(', ')}`
          : 'No live AI provider keys configured (offline fallback active)'
      };
    } else if (provider === 'turn' || provider === 'livekit') {
      const callsModule = require('./calls');
      const webrtc = typeof callsModule.getWebRtcReadiness === 'function' ? callsModule.getWebRtcReadiness() : null;
      const target = provider === 'turn' ? webrtc?.turn : webrtc?.livekit;
      result = {
        provider,
        healthy: Boolean(target?.configured && target?.status === 'healthy'),
        status: target?.status || 'unknown',
        message: target?.configured
          ? `${provider.toUpperCase()} configured (${target.status || 'unknown'})`
          : `${provider.toUpperCase()} credentials are not configured`
      };
    } else if (provider === 'cloudinary') {
      const configured = Boolean(
        process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET
      );
      if (!configured) {
        result = { provider, healthy: false, message: 'Cloudinary credentials not configured' };
      } else {
        const cloudinary = require('cloudinary').v2;
        const t0 = Date.now();
        await cloudinary.api.ping();
        result = { provider, healthy: true, latencyMs: Date.now() - t0, message: `Cloudinary ping ok (${Date.now() - t0}ms)` };
      }
    } else if (provider === 'email') {
      const configured = Boolean(process.env.BREVO_API_KEY || process.env.BREVO_SMTP_KEY || process.env.EMAIL_HOST);
      result = {
        provider,
        healthy: configured,
        message: configured ? 'Email delivery provider is configured' : 'No email provider configured'
      };
    }

    res.json({ success: true, testResult: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @desc    Get MFA adoption & administrator compliance overview (no secrets)
// @route   GET /api/admin/mfa/overview
// @access  Private (Admin only)
router.get('/mfa/overview', [protect, admin], async (req, res) => {
  try {
    const MfaRecoveryRequest = require('../models/MfaRecoveryRequest');
    const [totalUsers, mfaEnabledUsers, totalAdmins, adminsWithMfa, pendingRecoveries] = await Promise.all([
      User.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: true, 'mfa.enabled': true }),
      User.countDocuments({ isActive: true, role: 'admin' }),
      User.countDocuments({ isActive: true, role: 'admin', 'mfa.enabled': true }),
      MfaRecoveryRequest.countDocuments({ status: 'pending_review', expiresAt: { $gt: new Date() } })
    ]);
    res.json({
      success: true,
      totalUsers,
      mfaEnabledUsers,
      totalAdmins,
      adminsWithMfa,
      pendingRecoveries
    });
  } catch (error) {
    console.error('Admin MFA overview error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    List MFA account recovery requests for security review
// @route   GET /api/admin/mfa/recovery-requests
// @access  Private (Admin only)
router.get('/mfa/recovery-requests', [protect, admin], async (req, res) => {
  try {
    const MfaRecoveryRequest = require('../models/MfaRecoveryRequest');
    const allowedStatuses = ['pending_email', 'pending_review', 'approved', 'denied', 'completed', 'expired'];
    const query = {};
    if (req.query.status && allowedStatuses.includes(String(req.query.status))) {
      query.status = String(req.query.status);
    }
    const requests = await MfaRecoveryRequest.find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('userId', 'name email role')
      .populate('reviewedBy', 'name email');
    res.json({ success: true, requests });
  } catch (error) {
    console.error('Admin list MFA recovery requests error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Approve or deny a verified lost-authenticator recovery request (cannot self-approve)
// @route   POST /api/admin/mfa/recovery-requests/:id/review
// @access  Private (Admin only)
router.post('/mfa/recovery-requests/:id/review', [
  protect,
  admin,
  body('decision').isIn(['approve', 'deny']),
  body('reviewNote').optional().isString().trim().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const mfaService = require('../services/mfaService');
    const result = await mfaService.reviewRecoveryRequest({
      requestId: req.params.id,
      reviewerUser: req.user,
      decision: req.body.decision,
      reviewNote: req.body.reviewNote || '',
      req
    });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Admin MFA recovery review error:', error.message);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

module.exports = router;
