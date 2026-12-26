const cron = require('node-cron');
const User = require('../models/User');
const Project = require('../models/Project');
const Job = require('../models/Job');
const Event = require('../models/Event');
const Notification = require('../models/Notification');
const Message = require('../models/Message');
const ReminderPreference = require('../models/ReminderPreference');
const activityService = require('../services/activityService');
const sendEmail = require('../utils/sendEmail');
const { getWeeklyEngagementTemplate } = require('../utils/emailTemplates');
const coordinationRedis = require('../utils/coordinationRedis');

/**
 * Build live per-user telemetry for weekly & inactivity digest emails
 */
async function buildLivePersonalDigest(user, sinceDate, dynamicData, preloadedTimezone = null) {
  if (!user?._id) {
    return {
      isLiveUser: false,
      unreadNotifications: 0,
      unreadMessages: 0,
      pendingFollowRequests: 0,
      newJobsSinceVisit: dynamicData.newJobsThisWeekCount || dynamicData.recentJobs?.length || 0,
      newProjectsSinceVisit: dynamicData.newProjectsThisWeekCount || dynamicData.recentProjects?.length || 0,
      upcomingEventsCount: dynamicData.upcomingEvents?.length || 0,
      newCollegePeers: 0,
      weeklySummary: null,
      missingProfileFields: []
    };
  }

  let tz = preloadedTimezone;
  if (!tz) {
    const prefs = await ReminderPreference.findOne({ userId: user._id }).select('timezone').lean();
    tz = prefs?.timezone || 'Asia/Kolkata';
  }

  const [
    unreadNotifications,
    unreadMessages,
    newJobsSinceVisit,
    newProjectsSinceVisit,
    newCollegePeers,
    weeklySummary
  ] = await Promise.all([
    Notification.countDocuments({ recipient: user._id, isRead: false }),
    Message.countDocuments({
      receiver: user._id,
      isGlobal: { $ne: true },
      'readBy.user': { $ne: user._id },
      isDeleted: { $ne: true }
    }),
    Job.countDocuments({ status: 'active', createdAt: { $gte: sinceDate } }),
    Project.countDocuments({ createdAt: { $gte: sinceDate } }),
    user.college
      ? User.countDocuments({
          _id: { $ne: user._id },
          college: user.college,
          isActive: true,
          createdAt: { $gte: sinceDate }
        })
      : Promise.resolve(0),
    activityService.getWeeklySummary(user._id, tz).catch(() => null)
  ]);

  const missingProfileFields = [];
  if (!user.department) missingProfileFields.push('department');
  if (!Array.isArray(user.skills) || user.skills.length === 0) missingProfileFields.push('skills');
  if (!user.bio || !user.bio.trim()) missingProfileFields.push('bio');

  return {
    isLiveUser: true,
    lastActiveAt: user.lastActive || null,
    unreadNotifications,
    unreadMessages,
    pendingFollowRequests: Array.isArray(user.followRequests) ? user.followRequests.length : 0,
    connectionsCount: Array.isArray(user.connections) ? user.connections.length : 0,
    followersCount: Array.isArray(user.followers) ? user.followers.length : 0,
    newJobsSinceVisit,
    newProjectsSinceVisit,
    upcomingEventsCount: dynamicData.upcomingEvents?.length || 0,
    newCollegePeers,
    weeklySummary,
    missingProfileFields
  };
}

/**
 * Run the weekly engagement & inactivity digest job
 * Can be called by cron schedule, admin route, or CLI script
 * 
 * @param {Object} options
 * @param {boolean} [options.forceAll=false] - Ignore lastEngagementEmailSent check
 * @param {string} [options.testEmail=null] - Only send to a specific test email
 * @param {boolean} [options.dryRun=false] - Simulate run without sending emails
 * @param {number} [options.delayMs=250] - Throttling delay between emails
 * @returns {Promise<Object>} Summary of run results
 */
const runWeeklyEngagementJob = async ({ 
  forceAll = false, 
  testEmail = null, 
  dryRun = false,
  delayMs = 250 
} = {}) => {
  const startTime = Date.now();
  console.log(`[Weekly Digest] Starting job (dryRun: ${dryRun}, forceAll: ${forceAll}, testEmail: ${testEmail || 'none'})...`);

  const results = {
    success: true,
    totalEligible: 0,
    sentCount: 0,
    skippedCount: 0,
    failedCount: 0,
    inactiveUsersCount: 0,
    errors: [],
    durationMs: 0
  };

  try {
    const now = Date.now();
    const oneWeekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const sixDaysAgo = new Date(now - 6 * 24 * 60 * 60 * 1000);

    // 1. Fetch live platform highlights
    let [recentJobs, newJobsThisWeekCount, recentProjects, newProjectsThisWeekCount, upcomingEvents, featuredMentors] = await Promise.all([
      Job.find({ status: 'active', createdAt: { $gte: oneWeekAgo } }).sort({ createdAt: -1 }).limit(3).lean(),
      Job.countDocuments({ status: 'active', createdAt: { $gte: oneWeekAgo } }),
      Project.find({ createdAt: { $gte: oneWeekAgo } }).populate('user', 'name').sort({ createdAt: -1 }).limit(3).lean(),
      Project.countDocuments({ createdAt: { $gte: oneWeekAgo } }),
      Event.find({ status: 'published', startDate: { $gte: new Date() } }).sort({ startDate: 1 }).limit(3).lean(),
      User.find({ role: 'alumni', 'alumniInfo.availableForMentorship': true }).select('name department alumniInfo').limit(3).lean()
    ]);

    if (recentJobs.length === 0) {
      recentJobs = await Job.find({ status: 'active' }).sort({ createdAt: -1 }).limit(3).lean();
    }
    if (recentProjects.length === 0) {
      recentProjects = await Project.find().populate('user', 'name').sort({ createdAt: -1 }).limit(3).lean();
    }

    const envUrl = process.env.PORTAL_URL || process.env.FRONTEND_URL;
    let portalUrl = 'https://alumnex-connect.onrender.com';
    if (envUrl) {
      const urls = envUrl.split(',').map(u => u.trim().replace(/\/+$/, ''));
      const prod = urls.find(u => u.startsWith('https://'));
      portalUrl = prod || (urls[0] && !urls[0].includes('localhost') ? urls[0] : 'https://alumnex-connect.onrender.com');
    }

    const dynamicData = {
      recentJobs,
      newJobsThisWeekCount,
      recentProjects,
      newProjectsThisWeekCount,
      upcomingEvents,
      featuredMentors,
      portalUrl
    };

    // 2. Fetch target users
    let query = { isActive: true };

    if (testEmail) {
      query.email = testEmail.toLowerCase().trim();
    } else {
      query['emailPreferences.weeklyDigest'] = { $ne: false };
    }

    let users = await User.find(query)
      .select('name email role lastActive lastEngagementEmailSent emailPreferences college department skills bio followRequests connections followers createdAt')
      .lean();

    // If testEmail doesn't match an existing user record, create preview recipient with live platform metrics
    if (testEmail && users.length === 0) {
      users = [{
        name: 'Preview Member',
        email: testEmail.toLowerCase().trim(),
        role: 'student',
        lastActive: new Date(now - 8 * 24 * 60 * 60 * 1000),
        emailPreferences: { weeklyDigest: true }
      }];
    }

    results.totalEligible = users.length;
    console.log(`[Weekly Digest] Found ${users.length} eligible recipients.`);

    const userIds = users.map(u => u._id).filter(Boolean);
    const prefsList = userIds.length > 0
      ? await ReminderPreference.find({ userId: { $in: userIds } }).select('userId timezone').lean()
      : [];
    const timezoneByUser = new Map(prefsList.map(p => [String(p.userId), p.timezone || 'Asia/Kolkata']));

    // 3. Process each user with live per-user metrics and safe throttling
    for (let i = 0; i < users.length; i++) {
      const user = users[i];

      const lastActiveTime = user.lastActive ? new Date(user.lastActive).getTime() : 0;
      const isInactive = !user.lastActive || (now - lastActiveTime) >= 7 * 24 * 60 * 60 * 1000;
      const daysInactive = user.lastActive
        ? Math.max(0, Math.floor((now - lastActiveTime) / (24 * 60 * 60 * 1000)))
        : (user.createdAt ? Math.max(1, Math.floor((now - new Date(user.createdAt).getTime()) / (24 * 60 * 60 * 1000))) : 7);

      if (isInactive) {
        results.inactiveUsersCount++;
      }

      if (!forceAll && !testEmail && user.lastEngagementEmailSent) {
        const lastSentTime = new Date(user.lastEngagementEmailSent).getTime();
        if (lastSentTime >= sixDaysAgo.getTime()) {
          results.skippedCount++;
          continue;
        }
      }

      const sinceDate = user.lastActive && lastActiveTime > 0 ? new Date(lastActiveTime) : oneWeekAgo;
      const userTz = user._id ? (timezoneByUser.get(String(user._id)) || 'Asia/Kolkata') : 'Asia/Kolkata';
      const personalDigest = await buildLivePersonalDigest(user, sinceDate, dynamicData, userTz);

      const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const activeDays = personalDigest.weeklySummary?.activeDaysCount ?? 0;
      const subject = isInactive
        ? `👋 ${daysInactive} days away — ${personalDigest.newJobsSinceVisit} new opportunities & ${personalDigest.unreadNotifications} updates waiting`
        : `⚡ Your Live Weekly Pulse (${activeDays}/7 Active Days, ${personalDigest.newJobsSinceVisit} New Openings) • ${dateStr}`;

      const htmlMessage = getWeeklyEngagementTemplate(
        user,
        { ...dynamicData, personalDigest },
        isInactive,
        daysInactive
      );

      if (dryRun) {
        console.log(`[Weekly Digest Dry-Run] Would send to ${user.email} (Inactive: ${isInactive}, Days: ${daysInactive})`);
        results.sentCount++;
      } else {
        try {
          const sendRes = await sendEmail({
            email: user.email,
            subject: subject,
            message: htmlMessage
          });

          if (sendRes && sendRes.success !== false) {
            results.sentCount++;
            console.log(`[Weekly Digest] [${results.sentCount}/${users.length}] Successfully dispatched to ${user.email} (${isInactive ? 'Inactive' : 'Active'})`);

            // Update user's lastEngagementEmailSent if user exists in DB
            if (user._id && !testEmail) {
              await User.findByIdAndUpdate(user._id, { 
                lastEngagementEmailSent: new Date() 
              }).catch(e => console.warn('Failed to update lastEngagementEmailSent:', e.message));
            }
          } else {
            results.failedCount++;
            results.errors.push({ email: user.email, error: sendRes?.error || 'Send returned false' });
          }
        } catch (err) {
          results.failedCount++;
          results.errors.push({ email: user.email, error: err.message });
          console.error(`[Weekly Digest] Error sending to ${user.email}:`, err.message);
        }

        // Delay between emails to respect provider rate limits
        if (delayMs > 0 && i < users.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      }
    }

    results.durationMs = Date.now() - startTime;
    console.log(`[Weekly Digest] Job completed in ${results.durationMs}ms. Sent: ${results.sentCount}, Inactive: ${results.inactiveUsersCount}, Failed: ${results.failedCount}, Skipped: ${results.skippedCount}`);
    return results;
  } catch (error) {
    console.error('[Weekly Digest] Critical job error:', error);
    results.success = false;
    results.error = error.message;
    results.durationMs = Date.now() - startTime;
    return results;
  }
};

/**
 * Initialize the cron schedule
 * Production: Every Monday at 10:00 AM (0 10 * * 1)
 */
const initEngagementCron = () => {
  // Cron schedule: "0 10 * * 1" is Every Monday at 10:00 AM
  const scheduleStr = process.env.WEEKLY_DIGEST_CRON || '0 10 * * 1';
  
  cron.schedule(scheduleStr, async () => {
    const { acquired, lockValue } = await coordinationRedis.acquireLock('cron:lock:weekly-engagement', 600);
    if (!acquired) {
      console.log('[CRON] Weekly engagement digest skipped (another instance holds coordination lock).');
      return;
    }
    try {
      console.log(`[CRON] Triggering scheduled weekly engagement job (${scheduleStr})...`);
      await runWeeklyEngagementJob();
    } finally {
      await coordinationRedis.releaseLock('cron:lock:weekly-engagement', lockValue).catch(() => {});
    }
  });

  console.log(`[CRON] Weekly engagement digest scheduled: "${scheduleStr}" (Mondays 10:00 AM)`);
};

module.exports = initEngagementCron;
module.exports.runWeeklyEngagementJob = runWeeklyEngagementJob;
