const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { protect, optionalAuth, verified, approved, canAccessResource } = require('../middleware/auth');
const { otpSendLimiter, otpVerifyLimiter, searchLimiter } = require('../middleware/rateLimiters');
const escapeRegex = require('../utils/escapeRegex');
const { safeFetchHtml } = require('../utils/ssrfValidator');
const { getBlockRelationship, getMutuallyBlockedUserIds } = require('../utils/blockHelper');
const User = require('../models/User');
const Notification = require('../models/Notification');
const Mentorship = require('../models/Mentorship');
const Job = require('../models/Job');
const Event = require('../models/Event');
const GoogleCalendarEvent = require('../models/GoogleCalendarEvent');
const Contest = require('../models/Contest');
const cache = require('../utils/cache');
const ForumPost = require('../models/ForumPost');
const Message = require('../models/Message');
const Report = require('../models/Report');
const sendEmail = require('../utils/sendEmail');

// @desc    Get dashboard stats and activities
// @route   GET /api/users/dashboard
// @access  Private
router.get('/dashboard', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const role = req.user.role;

    // 1. Fetch Stats + Recent Notifications in parallel
    let stats = [];
    const notificationsPromise = Notification.find({ recipient: userId })
      .sort({ createdAt: -1 })
      .limit(4)
      .select('type title content createdAt isRead')
      .lean();

    if (role === 'student') {
      const [mentorshipCount, jobsAppliedCount, eventsCount, forumPostsCount, notifications] = await Promise.all([
        Mentorship.countDocuments({ student: userId }),
        Job.countDocuments({ 'applications.applicant': userId }),
        Event.countDocuments({ attendees: userId }),
        ForumPost.countDocuments({ author: userId }),
        notificationsPromise
      ]);

      stats = [
        { name: 'Mentorship Requests', value: mentorshipCount, change: '+1', changeType: 'increase', iconName: 'Users', color: 'alumni' },
        { name: 'Job Applications', value: jobsAppliedCount, change: '+2', changeType: 'increase', iconName: 'Briefcase', color: 'student' },
        { name: 'Events Registered', value: eventsCount, change: '+1', changeType: 'increase', iconName: 'Calendar', color: 'primary' },
        { name: 'Forum Posts', value: forumPostsCount, change: '+3', changeType: 'increase', iconName: 'MessageSquare', color: 'success' }
      ];
      var recentNotifications = notifications;
    } else {
      // Alumni stats
      const [mentorshipsCount, jobsPostedCount, eventsCount, forumPostsCount, notifications] = await Promise.all([
        Mentorship.countDocuments({ mentor: userId }),
        Job.countDocuments({ postedBy: userId }),
        Event.countDocuments({ attendees: userId }),
        ForumPost.countDocuments({ author: userId }),
        notificationsPromise
      ]);

      stats = [
        { name: 'Mentorship Requests', value: mentorshipsCount, change: '+2', changeType: 'increase', iconName: 'Users', color: 'alumni' },
        { name: 'Jobs Posted', value: jobsPostedCount, change: '+1', changeType: 'increase', iconName: 'Briefcase', color: 'student' },
        { name: 'Events Registered', value: eventsCount, change: '+1', changeType: 'increase', iconName: 'Calendar', color: 'primary' },
        { name: 'Forum Posts', value: forumPostsCount, change: '+2', changeType: 'increase', iconName: 'MessageSquare', color: 'success' }
      ];
      var recentNotifications = notifications;
    }

    // 2. Format Recent Activities
    const notifications = recentNotifications;

    const recentActivities = notifications.map(notif => {
      let iconName = 'Info';
      if (notif.type.includes('mentorship')) iconName = 'Users';
      if (notif.type.includes('job')) iconName = 'Briefcase';
      if (notif.type.includes('event')) iconName = 'Calendar';
      if (notif.type.includes('forum')) iconName = 'MessageSquare';

      return {
        id: notif._id,
        type: notif.type,
        title: notif.title,
        description: notif.content,
        time: new Date(notif.createdAt).toLocaleDateString(),
        status: notif.isRead ? 'read' : 'unread',
        iconName: iconName
      };
    });

    // 3. Fetch Upcoming Events strictly within less than a week (< 7 days)
    const now = new Date();
    const oneWeekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      alumnexWeekEvents,
      calendarWeekEvents,
      localContestsWeek,
      cachedExtPrimary,
      cachedExtStale
    ] = await Promise.all([
      Event.find({
        status: 'published',
        startDate: { $gte: now, $lt: oneWeekFromNow }
      })
        .populate('organizer', 'name')
        .sort({ startDate: 1 })
        .limit(10)
        .lean(),
      GoogleCalendarEvent.find({
        userId,
        status: { $ne: 'cancelled' },
        start: { $gte: now, $lt: oneWeekFromNow }
      })
        .sort({ start: 1 })
        .limit(10)
        .lean(),
      Contest.find({
        isPublic: true,
        startDate: { $gte: now, $lt: oneWeekFromNow }
      })
        .sort({ startDate: 1 })
        .limit(10)
        .lean(),
      cache.get('external_contests').catch(() => null),
      cache.get('external_contests_stale').catch(() => null)
    ]);

    const extContestsSource = Array.isArray(cachedExtPrimary) && cachedExtPrimary.length > 0
      ? cachedExtPrimary
      : (Array.isArray(cachedExtStale) ? cachedExtStale : []);

    const combinedWeekEvents = [
      ...alumnexWeekEvents.map((ev) => ({
        id: String(ev._id),
        title: ev.title,
        start: new Date(ev.startDate),
        host: ev.organizer?.name || ev.location || 'Community Event',
        type: ev.eventType || 'event',
        source: 'event'
      })),
      ...calendarWeekEvents.map((ev) => ({
        id: String(ev._id || ev.googleEventId),
        title: ev.summary || '(No title)',
        start: new Date(ev.start),
        host: ev.location || (ev.source === 'google' ? 'Google Calendar' : 'Calendar'),
        type: ev.eventType || 'google',
        source: ev.source || 'google'
      })),
      ...localContestsWeek.map((c) => ({
        id: String(c._id),
        title: c.title,
        start: new Date(c.startDate),
        host: c.platform || 'Coding Contest',
        type: 'contest',
        source: 'contest'
      })),
      ...extContestsSource
        .filter((c) => {
          const d = new Date(c.startDate);
          return !Number.isNaN(d.getTime()) && d >= now && d < oneWeekFromNow;
        })
        .map((c) => ({
          id: String(c._id),
          title: c.title,
          start: new Date(c.startDate),
          host: c.platform || 'Coding Contest',
          type: 'contest',
          source: 'contest'
        }))
    ];

    const seenKeys = new Set();
    const upcomingEvents = combinedWeekEvents
      .filter((item) => !Number.isNaN(item.start.getTime()) && item.start >= now && item.start < oneWeekFromNow)
      .sort((a, b) => a.start - b.start)
      .filter((item) => {
        const key = `${(item.title || '').trim().toLowerCase()}_${item.start.toISOString().split('T')[0]}`;
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      })
      .slice(0, 6)
      .map((item) => ({
        id: item.id,
        title: item.title,
        date: item.start.toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        }),
        startDate: item.start.toISOString(),
        host: item.host,
        type: item.type,
        source: item.source
      }));

    let activity = null;
    try {
      const ReminderPreference = require('../models/ReminderPreference');
      const activityService = require('../services/activityService');
      const prefs = await ReminderPreference.findOne({ userId });
      const timezone = prefs?.timezone || 'Asia/Kolkata';
      activity = await activityService.getDashboardSummary(userId, timezone);
    } catch (actErr) {
      console.warn('[Users] Error attaching activity to dashboard:', actErr.message);
    }

    res.json({ stats, recentActivities, upcomingEvents, activity });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Search users
// @route   GET /api/users/search
// @access  Private
router.get('/search', protect, searchLimiter, async (req, res) => {
  try {
    const { q, role, industry, location, skills, company, country, college } = req.query;
    const rawLimit = String(req.query.limit || '').trim().toLowerCase();
    const fetchAll = rawLimit === 'all';
    const page = fetchAll ? 1 : Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = fetchAll ? 0 : Math.min(Math.max(1, parseInt(req.query.limit, 10) || 100), 1000);
    const skip = fetchAll ? 0 : (page - 1) * limit;

    const blockedIds = await getMutuallyBlockedUserIds(req.user);
    const excludedIds = [req.user.id, ...blockedIds];

    let query = { 
      _id: { $nin: excludedIds },
      isVerified: true,
      isActive: { $ne: false },
      isSuspended: { $ne: true }
    }; // Exclude current user, blocked, inactive, suspended, and unverified accounts

    const ALLOWED_ROLES = ['alumni', 'student', 'faculty', 'college', 'admin'];
    if (role && typeof role === 'string' && role !== 'all' && ALLOWED_ROLES.includes(role)) {
      query.role = role;
    }

    if (industry && typeof industry === 'string') {
      query['alumniInfo.industry'] = { $regex: escapeRegex(industry.trim()), $options: 'i' };
    }
    if (location && typeof location === 'string') {
      query.location = { $regex: escapeRegex(location.trim()), $options: 'i' };
    }
    if (company && typeof company === 'string') {
      query['alumniInfo.company'] = { $regex: escapeRegex(company.trim()), $options: 'i' };
    }
    if (country && typeof country === 'string') {
      query.country = { $regex: escapeRegex(country.trim()), $options: 'i' };
    }
    if (college && typeof college === 'string') {
      query.college = { $regex: escapeRegex(college.trim()), $options: 'i' };
    }

    if (q && typeof q === 'string') {
      const safeQ = escapeRegex(q.trim());
      query.$or = [
        { name: { $regex: safeQ, $options: 'i' } },
        { email: { $regex: safeQ, $options: 'i' } },
        { bio: { $regex: safeQ, $options: 'i' } },
        { skills: { $in: [new RegExp(safeQ, 'i')] } },
        { country: { $regex: safeQ, $options: 'i' } },
        { college: { $regex: safeQ, $options: 'i' } }
      ];
    }

    if (skills && typeof skills === 'string') {
      const skillArray = skills
        .split(',')
        .map(skill => escapeRegex(skill.trim()))
        .filter(Boolean)
        .slice(0, 20);
      if (skillArray.length > 0) {
        if (query.$or) {
          query.$and = [
            { $or: query.$or },
            { $or: [{ skills: { $in: skillArray } }, { interests: { $in: skillArray } }] }
          ];
          delete query.$or;
        } else {
          query.$or = [
            { skills: { $in: skillArray } },
            { interests: { $in: skillArray } }
          ];
        }
      }
    }

    let usersQuery = User.find(query)
      .select('-password')
      .sort({ name: 1 });

    if (!fetchAll && limit > 0) {
      usersQuery = usersQuery.skip(skip).limit(limit);
    }

    const [users, total] = await Promise.all([
      usersQuery,
      User.countDocuments(query)
    ]);
    const sanitizedUsers = users.map(u => (typeof u.getPublicProfile === 'function' ? u.getPublicProfile() : u));

    res.json({
      users: sanitizedUsers,
      pagination: {
        current: page,
        pages: fetchAll || limit === 0 ? 1 : Math.ceil(total / limit),
        total,
        hasNext: !fetchAll && limit > 0 ? page * limit < total : false,
        hasPrev: page > 1
      }
    });
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get users blocked by the current user
// @route   GET /api/users/blocked
// @access  Private
router.get('/blocked', protect, async (req, res) => {
  try {
    const currentUser = await User.findById(req.user.id)
      .populate('blockedUsers', 'name photo role location college bio');

    if (!currentUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({ blockedUsers: currentUser.blockedUsers || [] });
  } catch (error) {
    console.error('Error fetching blocked users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get user profile by ID
// @route   GET /api/users/:id
// @access  Public (for basic info), Private (for detailed info)
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const user = await User.findById(String(req.params.id)).select('-password');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // If requesting user is the profile owner or admin, return private profile
    const isOwnProfile = req.user && (
      req.user.id === req.params.id ||
      req.user._id?.toString() === req.params.id ||
      req.user.role === 'admin'
    );

    if (isOwnProfile) {
      return res.json({ user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.toObject() });
    }

    if (req.user) {
      const { blockedByViewer, blockedByTarget } = await getBlockRelationship(req.user, user);
      if (blockedByTarget) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (blockedByViewer) {
        return res.json({
          user: {
            _id: user._id,
            name: user.name,
            photo: user.photo,
            role: user.role
          },
          isBlockedByMe: true
        });
      }
    }

    // Return explicit allowlist public profile for all other users
    const isFollower = req.user && (user.followers || []).some(f => String(f) === String(req.user._id || req.user.id));
    if (user.isPrivate && !isFollower) {
      const isRequestedByMe = Boolean(
        req.user && (user.followRequests || []).some(r => String(r) === String(req.user._id || req.user.id))
      );
      return res.json({
        user: {
          _id: user._id,
          name: user.name,
          photo: user.photo,
          role: user.role,
          isPrivate: true,
          isVerified: user.isVerified,
          followersCount: (user.followers || []).length,
          followingCount: (user.following || []).length
        },
        isBlockedByMe: false,
        isPrivateRestricted: true,
        isRequestedByMe
      });
    }

    const publicProfile = typeof user.getPublicProfile === 'function' ? user.getPublicProfile() : user.toObject();
    res.json({ user: publicProfile, isBlockedByMe: false, isPrivateRestricted: false });
  } catch (error) {
    console.error('Error fetching user profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
router.put('/profile', protect, [
  body('name').optional().trim().isLength({ min: 2, max: 50 }),
  body('bio').optional().trim().isLength({ max: 500 }),
  body('skills').optional().isArray(),
  body('location').optional().trim().isLength({ max: 100 }),
  body('country').optional().trim().isLength({ max: 100 }),
  body('college').optional().trim().isLength({ max: 200 }),
  body('department').optional().trim().isLength({ max: 200 }),
  body('socialLinks.linkedin').optional({ checkFalsy: true }).isURL(),
  body('socialLinks.github').optional({ checkFalsy: true }).isURL(),
  body('socialLinks.twitter').optional({ checkFalsy: true }).isURL(),
  body('socialLinks.website').optional({ checkFalsy: true }).isURL()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Update allowed fields
    const isSafeLink = (val) => {
      if (val === undefined || val === null || val === '') return true;
      if (typeof val !== 'string') return false;
      const trimmed = val.trim();
      if (!trimmed) return true;
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    };

    const allowedFields = ['name', 'bio', 'skills', 'location', 'country', 'college', 'department', 'socialLinks', 'photo', 'phoneNumber', 'smsNotifications', 'isPrivate', 'appearancePreferences'];
    const updateData = {};
    let phoneChanged = false;
    
    for (const field of allowedFields) {
      if (req.body[field] === undefined) continue;
      if (field === 'phoneNumber') {
        if (req.body[field] !== user.phoneNumber) phoneChanged = true;
        updateData.phoneNumber = String(req.body[field] || '').trim().slice(0, 30);
      } else if (field === 'socialLinks') {
        if (typeof req.body.socialLinks === 'object' && req.body.socialLinks !== null && !Array.isArray(req.body.socialLinks)) {
          const allowedSocialKeys = ['linkedin', 'github', 'twitter', 'website', 'portfolio'];
          const cleanedLinks = { ...(user.socialLinks?.toObject ? user.socialLinks.toObject() : (user.socialLinks || {})) };
          for (const key of allowedSocialKeys) {
            if (req.body.socialLinks[key] !== undefined) {
              const rawLink = String(req.body.socialLinks[key] || '').trim();
              if (!isSafeLink(rawLink)) {
                return res.status(400).json({ message: `Invalid URL protocol for ${key}` });
              }
              cleanedLinks[key] = rawLink.slice(0, 500);
            }
          }
          updateData.socialLinks = cleanedLinks;
        }
      } else if (field === 'photo') {
        if (!isSafeLink(req.body.photo) && !String(req.body.photo).startsWith('/')) {
          return res.status(400).json({ message: 'Invalid photo URL protocol' });
        }
        updateData.photo = String(req.body.photo || '').trim().slice(0, 1000);
      } else if (field === 'smsNotifications') {
        updateData.smsNotifications = Boolean(req.body.smsNotifications);
      } else if (field === 'isPrivate') {
        updateData.isPrivate = Boolean(req.body.isPrivate);
      } else if (field === 'appearancePreferences') {
        if (typeof req.body.appearancePreferences === 'object' && req.body.appearancePreferences !== null && !Array.isArray(req.body.appearancePreferences)) {
          const allowedThemes = [
            'designcode-light',
            'designcode-dark',
            'stitch',
            'smoky-lavender',
            'warm-mocha',
            'forest-olive',
            'midnight-slate',
            'burgundy-rose'
          ];
          const allowedMotion = ['reduced', 'standard', 'enhanced'];
          const allowedDensity = ['comfortable', 'compact'];
          const existingPrefs = user.appearancePreferences?.toObject
            ? user.appearancePreferences.toObject()
            : (user.appearancePreferences || {});
          const nextPrefs = {
            theme: existingPrefs.theme || 'designcode-light',
            animationIntensity: existingPrefs.animationIntensity || 'standard',
            interfaceDensity: existingPrefs.interfaceDensity || 'comfortable',
            ambientEffects: existingPrefs.ambientEffects !== undefined ? Boolean(existingPrefs.ambientEffects) : true
          };
          if (allowedThemes.includes(req.body.appearancePreferences.theme)) {
            nextPrefs.theme = req.body.appearancePreferences.theme;
          }
          if (allowedMotion.includes(req.body.appearancePreferences.animationIntensity)) {
            nextPrefs.animationIntensity = req.body.appearancePreferences.animationIntensity;
          }
          if (allowedDensity.includes(req.body.appearancePreferences.interfaceDensity)) {
            nextPrefs.interfaceDensity = req.body.appearancePreferences.interfaceDensity;
          }
          if (req.body.appearancePreferences.ambientEffects !== undefined) {
            nextPrefs.ambientEffects = Boolean(req.body.appearancePreferences.ambientEffects);
          }
          updateData.appearancePreferences = nextPrefs;
        }
      } else {
        updateData[field] = req.body[field];
      }
    }
    
    if (phoneChanged || !user.phoneVerified) {
      if (phoneChanged) {
        updateData.phoneVerified = false;
      }
      if (updateData.smsNotifications === true) {
        updateData.smsNotifications = false;
      }
    }

    await User.updateOne({ _id: user._id }, { $set: updateData });
    const updatedUser = await User.findById(req.user.id);
    res.json({ user: typeof updatedUser.getPrivateProfile === 'function' ? updatedUser.getPrivateProfile() : updatedUser.toObject() });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update role-specific profile information
// @route   PUT /api/users/profile/:role
// @access  Private
router.put('/profile/:role', protect, async (req, res) => {
  try {
    const { role } = req.params;
    const user = await User.findById(req.user.id);
    const axios = require('axios');
    const cheerio = require('cheerio');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.role !== role) {
      return res.status(400).json({ message: 'Invalid role specified' });
    }

    if (role === 'alumni') {
      const { graduationYear, course, company, position, industry, experience } = req.body;
      
      if (graduationYear !== undefined) user.alumniInfo.graduationYear = Number(graduationYear) || user.alumniInfo.graduationYear;
      if (typeof course === 'string') user.alumniInfo.course = course.trim().slice(0, 120);
      if (typeof company === 'string') user.alumniInfo.company = company.trim().slice(0, 120);
      if (typeof position === 'string') user.alumniInfo.position = position.trim().slice(0, 120);
      if (typeof industry === 'string') user.alumniInfo.industry = industry.trim().slice(0, 100);
      if (typeof experience === 'string') user.alumniInfo.experience = experience.trim().slice(0, 500);
    } else if (role === 'student') {
      const { course, year, expectedGraduation, interests } = req.body;
      
      if (typeof course === 'string') user.studentInfo.course = course.trim().slice(0, 120);
      if (year !== undefined) user.studentInfo.year = Number(year) || user.studentInfo.year;
      if (expectedGraduation !== undefined) user.studentInfo.expectedGraduation = Number(expectedGraduation) || user.studentInfo.expectedGraduation;
      if (Array.isArray(interests)) {
        user.studentInfo.interests = interests.filter(i => typeof i === 'string').map(i => i.trim().slice(0, 60)).filter(Boolean).slice(0, 20);
      }
    } else if (role === 'college') {
      const { establishedYear, accreditation, officialUrl } = req.body;
      
      if (establishedYear !== undefined) user.collegeInfo.establishedYear = Number(establishedYear) || user.collegeInfo.establishedYear;
      if (typeof accreditation === 'string') user.collegeInfo.accreditation = accreditation.trim().slice(0, 120);
      
      if (typeof officialUrl === 'string' && officialUrl.trim() && officialUrl.trim() !== user.collegeInfo.officialUrl) {
        const cleanOfficialUrl = officialUrl.trim().slice(0, 500);
        try {
          const parsedUrl = new URL(cleanOfficialUrl);
          if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            return res.status(400).json({ message: 'Official URL must use http or https protocol' });
          }
        } catch {
          return res.status(400).json({ message: 'Invalid official URL format' });
        }
        user.collegeInfo.officialUrl = cleanOfficialUrl;
        
        // Fetch metadata securely via safeFetchHtml (SSRF protected)
        try {
          const response = await safeFetchHtml(cleanOfficialUrl, { timeoutMs: 5000, maxBytes: 1024 * 1024 });
          const html = response.html || response.data || '';
          const $ = cheerio.load(html);
          
          const title = $('meta[property="og:title"]').attr('content') || $('title').text() || '';
          const description = $('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '';
          const image = $('meta[property="og:image"]').attr('content') || '';
          
          user.collegeInfo.websiteMetadata = { title, description, image };
        } catch (fetchErr) {
          console.warn('Failed to fetch website metadata:', fetchErr);
          // Don't fail the request, just leave metadata empty or use what we have
          user.collegeInfo.websiteMetadata = { title: cleanOfficialUrl, description: '', image: '' };
        }
      }
    }

    await user.save();
    res.json({ user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.toObject() });
  } catch (error) {
    console.error('Error updating role profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Upload profile photo
// @route   POST /api/users/photo
// @access  Private
router.post('/photo', protect, async (req, res) => {
  try {
    const { photoUrl } = req.body;
    const rawPhotoUrl = typeof photoUrl === 'string' ? photoUrl.trim() : '';
    
    if (!rawPhotoUrl) {
      return res.status(400).json({ message: 'Photo URL is required' });
    }
    const isRelative = rawPhotoUrl.startsWith('/') && !rawPhotoUrl.startsWith('//');
    if (!isRelative) {
      try {
        const parsed = new URL(rawPhotoUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return res.status(400).json({ message: 'Photo URL must use http or https protocol' });
        }
      } catch {
        return res.status(400).json({ message: 'Invalid photo URL format' });
      }
    }

    const user = await User.findById(req.user.id);
    user.photo = rawPhotoUrl.slice(0, 1000);
    await user.save();

    res.json({ user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.toObject() });
  } catch (error) {
    console.error('Error uploading photo:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Send Phone Verification OTP
// @route   POST /api/users/profile/phone/send-otp
// @access  Private
router.post('/profile/phone/send-otp', protect, otpSendLimiter, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user.phoneNumber) {
      return res.status(400).json({ message: 'No phone number associated with this account' });
    }
    
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expires = new Date(Date.now() + 15 * 60 * 1000);
    await User.updateOne(
      { _id: user._id }, 
      { $set: { twoFactorOtp: otp, twoFactorOtpExpires: expires, twoFactorOtpAttempts: 0 } }
    );
    
    // Safe logging without exposing OTP in cleartext
    console.log(`[SMS VERIFICATION] Dispatched phone verification code to user ${user._id}`);
    
    const sendSMS = require('../utils/sendSMS');
    const smsSent = await sendSMS(user.phoneNumber, `Your Alumnex Connect verification OTP is ${otp}. Valid for 15 mins.`);
    
    const sendEmail = require('../utils/sendEmail');
    try {
      await sendEmail({
        email: user.email,
        subject: 'Alumnex Connect - Phone Verification OTP (SMS SIMULATION)',
        message: `
          <h3>SMS OTP Simulation</h3>
          <p>We are simulating an SMS sent to <strong>${user.phoneNumber}</strong>.</p>
          <p>Your 6-digit phone verification code is: <strong style="font-size: 24px;">${otp}</strong></p>
          <hr/>
          <p><small>Note: If you have configured FAST2SMS_API_KEY, an actual SMS was also dispatched. Status: ${smsSent ? 'SENT' : 'FAILED/SKIPPED'}</small></p>
        `
      });
    } catch (emailErr) {
      console.error('Failed to send fallback email for SMS simulation', emailErr);
    }
    
    res.json({ message: 'OTP processed (check your phone or email fallback)' });
  } catch (error) {
    console.error('Error sending SMS OTP:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Verify Phone OTP
// @route   POST /api/users/profile/phone/verify-otp
// @access  Private
router.post('/profile/phone/verify-otp', protect, otpVerifyLimiter, [
  body('otp', 'OTP is required').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { otp } = req.body;
    const user = await User.findById(req.user.id).select('+twoFactorOtp +twoFactorOtpExpires +twoFactorOtpAttempts');

    if (!user || !user.twoFactorOtp || !user.twoFactorOtpExpires || new Date(user.twoFactorOtpExpires).getTime() < Date.now()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    if ((user.twoFactorOtpAttempts || 0) >= 5) {
      user.twoFactorOtp = undefined;
      user.twoFactorOtpExpires = undefined;
      user.twoFactorOtpAttempts = 0;
      await user.save();
      return res.status(400).json({ message: 'Maximum failed verification attempts exceeded. Please request a new OTP.' });
    }

    if (String(user.twoFactorOtp).trim() !== String(otp).trim()) {
      user.twoFactorOtpAttempts = (user.twoFactorOtpAttempts || 0) + 1;
      await user.save();
      const remaining = 5 - user.twoFactorOtpAttempts;
      return res.status(400).json({ message: `Invalid OTP. ${remaining} attempt(s) remaining.` });
    }

    await User.updateOne(
      { _id: user._id },
      { 
        $set: { phoneVerified: true, smsNotifications: true },
        $unset: { twoFactorOtp: "", twoFactorOtpExpires: "", twoFactorOtpAttempts: "" }
      }
    );

    const updatedUser = await User.findById(req.user.id);
    res.json({ message: 'Phone number verified successfully', user: typeof updatedUser.getPrivateProfile === 'function' ? updatedUser.getPrivateProfile() : updatedUser.toObject() });
  } catch (error) {
    console.error('Error verifying phone:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


// @desc    Send connection request
// @route   POST /api/users/:id/connect
// @access  Private
router.post('/:id/connect', protect, async (req, res) => {
  try {
    const targetUser = await User.findById(String(req.params.id));
    if (!targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (targetUser._id.toString() === req.user.id) {
      return res.status(400).json({ message: 'Cannot connect with yourself' });
    }

    const { isBlocked } = await getBlockRelationship(req.user, targetUser);
    if (isBlocked) {
      return res.status(403).json({ message: 'Cannot connect with this user' });
    }

    if (targetUser.connections.includes(req.user.id)) {
      return res.status(400).json({ message: 'Already connected' });
    }

    // Add to connections (mutual connection)
    targetUser.connections.push(req.user.id);
    await targetUser.save();

    const currentUser = await User.findById(req.user.id);
    currentUser.connections.push(targetUser._id);
    await currentUser.save();

    // Create notification
    await Notification.createNotification({
      recipient: targetUser._id,
      sender: req.user.id,
      type: 'connection_request',
      title: 'New Connection',
      content: `${currentUser.name} has connected with you`,
      relatedData: { connectionUserId: req.user.id }
    });

    res.json({ message: 'Connection established successfully' });
  } catch (error) {
    console.error('Error establishing connection:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Remove connection
// @route   DELETE /api/users/:id/connect
// @access  Private
router.delete('/:id/connect', protect, async (req, res) => {
  try {
    const targetUser = await User.findById(String(req.params.id));
    if (!targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Remove from both users' connections
    targetUser.connections = targetUser.connections.filter(
      id => id.toString() !== req.user.id
    );
    await targetUser.save();

    const currentUser = await User.findById(req.user.id);
    currentUser.connections = currentUser.connections.filter(
      id => id.toString() !== req.params.id
    );
    await currentUser.save();

    res.json({ message: 'Connection removed successfully' });
  } catch (error) {
    console.error('Error removing connection:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get user connections, followers, and following
// @route   GET /api/users/:id/connections
// @access  Private
router.get('/:id/connections', protect, async (req, res) => {
  try {
    const user = await User.findById(String(req.params.id))
      .populate('connections', 'name photo role location studentInfo alumniInfo')
      .populate('followers', 'name photo role location studentInfo alumniInfo')
      .populate('following', 'name photo role location studentInfo alumniInfo')
      .populate('followRequests', 'name photo role location studentInfo alumniInfo');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isOwnerOrAdmin = req.user.id === req.params.id || req.user._id?.toString() === req.params.id || req.user.role === 'admin';
    const isFollowerOfUser = (user.followers || []).some(f => String(f._id || f) === String(req.user._id || req.user.id));
    if (!isOwnerOrAdmin) {
      const { blockedByViewer, blockedByTarget } = await getBlockRelationship(req.user, user);
      if (blockedByTarget) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (blockedByViewer) {
        return res.json({
          connections: [],
          followers: [],
          following: [],
          followRequests: [],
          isBlockedByMe: true
        });
      }
      if (user.isPrivate && !isFollowerOfUser) {
        return res.json({
          connections: [],
          followers: [],
          following: [],
          followRequests: [],
          isPrivateRestricted: true,
          followersCount: (user.followers || []).length,
          followingCount: (user.following || []).length
        });
      }
    }

    const blockedSet = new Set(await getMutuallyBlockedUserIds(req.user));
    const filterBlocked = (arr) => (arr || []).filter(u => u && !blockedSet.has((u._id || u).toString()));

    res.json({ 
      connections: filterBlocked(user.connections),
      followers: filterBlocked(user.followers),
      following: filterBlocked(user.following),
      followRequests: isOwnerOrAdmin ? filterBlocked(user.followRequests) : []
    });
  } catch (error) {
    console.error('Error fetching connections:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Follow a user
// @route   POST /api/users/:id/follow
// @access  Private
router.post('/:id/follow', protect, async (req, res) => {
  try {
    const targetUser = await User.findById(String(req.params.id));
    if (!targetUser) return res.status(404).json({ message: 'User not found' });
    if (targetUser._id.toString() === req.user.id) return res.status(400).json({ message: 'Cannot follow yourself' });

    if (!targetUser.followers) targetUser.followers = [];
    if (!targetUser.followRequests) targetUser.followRequests = [];

    if (targetUser.followers.some(id => id.toString() === req.user.id)) {
      return res.status(400).json({ message: 'Already following' });
    }
    
    if (targetUser.followRequests.some(id => id.toString() === req.user.id)) {
      return res.status(400).json({ message: 'Follow request already sent' });
    }

    const currentUser = await User.findById(req.user.id);
    const { isBlocked } = await getBlockRelationship(currentUser, targetUser);
    if (isBlocked) {
      return res.status(403).json({ message: 'Cannot follow this user' });
    }
    
    // Check if this is a public account or a mutual follow-back
    const isFollowBack = currentUser.followers && currentUser.followers.some(id => id.toString() === targetUser._id.toString());

    if (!targetUser.isPrivate || isFollowBack) {
      // Public account or follow-back: follow immediately (Instagram-style)
      if (!targetUser.followers.some(id => id.toString() === req.user.id)) {
        targetUser.followers.push(req.user.id);
      }
      if (!currentUser.following) currentUser.following = [];
      if (!currentUser.following.some(id => id.toString() === targetUser._id.toString())) {
        currentUser.following.push(targetUser._id);
      }
      
      await targetUser.save();
      await currentUser.save();

      await Notification.createNotification({
        recipient: targetUser._id,
        sender: req.user.id,
        type: isFollowBack ? 'follow_accept' : 'new_follower',
        title: isFollowBack ? 'Followed Back' : 'New Follower',
        content: isFollowBack ? `${req.user.name} followed you back!` : `${req.user.name} started following you`,
        relatedData: { userId: req.user.id }
      });

      return res.json({
        message: isFollowBack ? 'Followed back successfully (Auto-synced)' : `Now following ${targetUser.name}`,
        status: 'following'
      });
    }

    // Private account: send a follow request
    targetUser.followRequests.push(req.user.id);
    await targetUser.save();

    // Create notification
    await Notification.createNotification({
      recipient: targetUser._id,
      sender: req.user.id,
      type: 'follow_request',
      title: 'New Follow Request',
      content: `${req.user.name} wants to follow you`,
      relatedData: { userId: req.user.id }
    });

    res.json({ message: 'Follow request sent successfully', status: 'requested' });
  } catch (error) {
    console.error('Follow error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Accept follow request
// @route   POST /api/users/:id/accept-follow
// @access  Private
router.post('/:id/accept-follow', protect, async (req, res) => {
  try {
    const requesterId = String(req.params.id);
    const currentUser = await User.findById(req.user.id);
    
    if (!currentUser.followRequests) currentUser.followRequests = [];
    if (!currentUser.followers) currentUser.followers = [];

    const hasRequest = currentUser.followRequests.some(id => id.toString() === requesterId);
    if (!hasRequest) {
      return res.status(400).json({ message: 'No follow request found' });
    }

    const { isBlocked } = await getBlockRelationship(currentUser, requesterId);
    if (isBlocked) {
      currentUser.followRequests = currentUser.followRequests.filter(id => id.toString() !== requesterId);
      await currentUser.save();
      return res.status(403).json({ message: 'Cannot accept follow request from a blocked user' });
    }

    currentUser.followRequests = currentUser.followRequests.filter(id => id.toString() !== requesterId);
    if (!currentUser.followers.some(id => id.toString() === requesterId)) {
      currentUser.followers.push(requesterId);
    }
    await currentUser.save();

    const requesterUser = await User.findById(requesterId);
    if (requesterUser) {
      if (!requesterUser.following) requesterUser.following = [];
      if (!requesterUser.following.some(id => id.toString() === currentUser._id.toString())) {
        requesterUser.following.push(currentUser._id);
        await requesterUser.save();
      }
      
      await Notification.createNotification({
        recipient: requesterId,
        sender: currentUser._id,
        type: 'follow_accept',
        title: 'Follow Request Accepted',
        content: `${currentUser.name} accepted your follow request`,
        relatedData: { connectionUserId: currentUser._id }
      });
    }

    res.json({ message: 'Follow request accepted' });
  } catch (error) {
    console.error('Accept follow error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Decline follow request
// @route   POST /api/users/:id/decline-follow
// @access  Private
router.post('/:id/decline-follow', protect, async (req, res) => {
  try {
    const requesterId = req.params.id;
    const currentUser = await User.findById(req.user.id);
    
    if (currentUser.followRequests) {
      currentUser.followRequests = currentUser.followRequests.filter(id => id.toString() !== requesterId);
      await currentUser.save();
      
      await Notification.createNotification({
        recipient: requesterId,
        sender: currentUser._id,
        type: 'follow_decline',
        title: 'Follow Request Declined',
        content: `${currentUser.name} declined your follow request`,
        relatedData: { connectionUserId: currentUser._id }
      });
    }

    res.json({ message: 'Follow request declined' });
  } catch (error) {
    console.error('Decline follow error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Cancel a pending follow request
// @route   POST /api/users/:id/cancel-follow
// @access  Private
router.post('/:id/cancel-follow', protect, async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const targetUser = await User.findById(targetId);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    await User.updateOne({ _id: targetId }, { $pull: { followRequests: req.user._id || req.user.id } });
    res.json({ message: 'Follow request cancelled' });
  } catch (error) {
    console.error('Cancel follow error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Unfollow a user
// @route   POST /api/users/:id/unfollow
// @access  Private
router.post('/:id/unfollow', protect, async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const targetUser = await User.findById(targetId);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    const currentUserId = req.user._id || req.user.id;
    await Promise.all([
      User.updateOne({ _id: targetId }, { $pull: { followers: currentUserId, followRequests: currentUserId } }),
      User.updateOne({ _id: currentUserId }, { $pull: { following: targetUser._id } })
    ]);

    res.json({ message: 'Unfollowed successfully' });
  } catch (error) {
    console.error('Unfollow error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Remove a follower (Instagram-style "Remove" in Followers list)
// @route   POST /api/users/:id/remove-follower
// @access  Private
router.post('/:id/remove-follower', protect, async (req, res) => {
  try {
    const followerId = String(req.params.id);
    const followerUser = await User.findById(followerId);
    if (!followerUser) return res.status(404).json({ message: 'User not found' });

    const currentUserId = req.user._id || req.user.id;
    await Promise.all([
      User.updateOne({ _id: currentUserId }, { $pull: { followers: followerUser._id, followRequests: followerUser._id } }),
      User.updateOne({ _id: followerUser._id }, { $pull: { following: currentUserId } })
    ]);

    res.json({ message: 'Follower removed successfully' });
  } catch (error) {
    console.error('Remove follower error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Block a user (Instagram-style: adds to blockedUsers and severs follow/connection ties both ways)
// @route   POST /api/users/:id/block
// @access  Private
router.post('/:id/block', protect, async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const currentUserId = req.user._id || req.user.id;

    if (targetId === currentUserId.toString()) {
      return res.status(400).json({ message: 'Cannot block yourself' });
    }

    const targetUser = await User.findById(targetId);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    await Promise.all([
      User.updateOne(
        { _id: currentUserId },
        {
          $addToSet: { blockedUsers: targetUser._id },
          $pull: {
            followers: targetUser._id,
            following: targetUser._id,
            followRequests: targetUser._id,
            connections: targetUser._id
          }
        }
      ),
      User.updateOne(
        { _id: targetUser._id },
        {
          $pull: {
            followers: currentUserId,
            following: currentUserId,
            followRequests: currentUserId,
            connections: currentUserId
          }
        }
      )
    ]);

    res.json({ success: true, message: 'User blocked successfully', isBlocked: true });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Unblock a user
// @route   POST /api/users/:id/unblock  (also DELETE /api/users/:id/block)
// @access  Private
async function handleUnblockUser(req, res) {
  try {
    const targetId = String(req.params.id);
    const currentUserId = req.user._id || req.user.id;

    const targetUser = await User.findById(targetId);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    await User.updateOne(
      { _id: currentUserId },
      { $pull: { blockedUsers: targetUser._id } }
    );

    res.json({ success: true, message: 'User unblocked successfully', isBlocked: false });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
}

router.post('/:id/unblock', protect, handleUnblockUser);
router.delete('/:id/block', protect, handleUnblockUser);

// @desc    Report a user
// @route   POST /api/users/:id/report
// @access  Private
router.post('/:id/report', protect, [
  body('reason', 'Reason is required').notEmpty()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const reportedUser = await User.findById(String(req.params.id));
    if (!reportedUser) return res.status(404).json({ message: 'User not found' });

    if (reportedUser._id.toString() === req.user.id) {
      return res.status(400).json({ message: 'Cannot report yourself' });
    }

    const report = new Report({
      reporter: req.user.id,
      reportedUser: reportedUser._id,
      reason: req.body.reason,
      details: req.body.details
    });

    await report.save();

    res.json({ message: 'Report submitted successfully' });
  } catch (error) {
    console.error('Error reporting user:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get online users
// @route   GET /api/users/online
// @access  Private
router.get('/online', protect, async (req, res) => {
  try {
    // This would typically be handled by Socket.IO
    // For now, return users who were active in the last 5 minutes
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    
    const onlineUsers = await User.find({
      lastActive: { $gte: fiveMinutesAgo },
      _id: { $ne: req.user.id },
      isVerified: true
    }).select('name photo role lastActive').limit(200);

    res.json({ onlineUsers });
  } catch (error) {
    console.error('Error fetching online users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update user status
// @route   PUT /api/users/status
// @access  Private
router.put('/status', protect, async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['available', 'busy', 'away', 'offline'];
    
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const user = await User.findById(req.user.id);
    user.status = status;
    user.lastActive = new Date();
    await user.save();

    res.json({ message: 'Status updated successfully' });
  } catch (error) {
    console.error('Error updating status:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Request account deletion (Sends OTP)
// @route   POST /api/users/delete-request
// @access  Private
router.post('/delete-request', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Generate 6-digit cryptographic OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    user.deleteAccountOtp = otp;
    user.deleteAccountExpires = Date.now() + 15 * 60 * 1000; // 15 mins
    user.deleteAccountOtpAttempts = 0;
    await user.save();

    const message = `
      <h1>Account Deletion Request</h1>
      <p>You requested to delete your Alumnex Connect account.</p>
      <p>Your 6-digit verification code is: <strong style="color:red">${otp}</strong></p>
      <p>This code is valid for 15 minutes.</p>
      <p>If you did not request this, please change your password immediately.</p>
    `;

    await sendEmail({
      email: user.email,
      subject: 'Alumnex Connect - Account Deletion OTP',
      message
    });

    res.json({ message: 'OTP sent to your email.' });
  } catch (error) {
    console.error('Delete request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete account permanently
// @route   DELETE /api/users/me
// @access  Private
router.delete('/me', [
  protect,
  body('otp', 'OTP is required').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { otp } = req.body;
    const user = await User.findById(req.user.id).select('+deleteAccountOtp +deleteAccountExpires +deleteAccountOtpAttempts');

    if (!user) return res.status(404).json({ message: 'User not found' });

    if (!user.deleteAccountOtp || !user.deleteAccountExpires || user.deleteAccountExpires < Date.now()) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    if ((user.deleteAccountOtpAttempts || 0) >= 5) {
      user.deleteAccountOtp = undefined;
      user.deleteAccountExpires = undefined;
      user.deleteAccountOtpAttempts = 0;
      await user.save();
      return res.status(400).json({ message: 'Maximum failed verification attempts exceeded. This OTP has been invalidated.' });
    }

    if (String(user.deleteAccountOtp).trim() !== String(otp).trim()) {
      user.deleteAccountOtpAttempts = (user.deleteAccountOtpAttempts || 0) + 1;
      await user.save();
      const remaining = 5 - user.deleteAccountOtpAttempts;
      return res.status(400).json({ message: `Invalid OTP. ${remaining} attempt(s) remaining.` });
    }

    const userId = user._id;

    // 1. Delete all forum posts authored by user
    await ForumPost.deleteMany({ author: userId });

    // 2. Remove user from likes and comments in other posts
    await ForumPost.updateMany({}, { 
      $pull: { 
        likes: userId, 
        dislikes: userId,
        comments: { author: userId } 
      } 
    });

    // 3. Delete messages
    await Message.deleteMany({ $or: [{ sender: userId }, { receiver: userId }] });

    // 4. Delete mentorships
    await Mentorship.deleteMany({ $or: [{ mentor: userId }, { student: userId }] });

    // 5. Delete notifications
    await Notification.deleteMany({ $or: [{ sender: userId }, { recipient: userId }] });

    // 6. Remove user from all connections/followers/blocked arrays across all other users
    await User.updateMany({}, {
      $pull: {
        connections: userId,
        followers: userId,
        following: userId,
        followRequests: userId,
        blockedUsers: userId
      }
    });

    // Finally delete user
    await user.deleteOne();

    res.json({ message: 'Account permanently deleted' });
  } catch (error) {
    console.error('Account deletion error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
