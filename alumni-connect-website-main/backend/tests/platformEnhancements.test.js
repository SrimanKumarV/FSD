const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(30000);

process.env.JWT_SECRET = 'test-platform-enhancements-secret-key-at-least-32-chars';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';
process.env.NODE_ENV = 'test';

const User = require('../models/User');
const Notification = require('../models/Notification');
const ActivityGoal = require('../models/ActivityGoal');
const ActivityRecord = require('../models/ActivityRecord');
const activityService = require('../services/activityService');
const { getWeeklyActivitySummaryTemplate } = require('../utils/activityEmailTemplates');
const { getWeeklyEngagementTemplate } = require('../utils/emailTemplates');
const axios = require('axios');

jest.mock('axios');

const notificationsRouter = require('../routes/notifications');
const usersRouter = require('../routes/users');
const adminRouter = require('../routes/admin');
const activityRouter = require('../routes/activity');

const app = express();
app.use(express.json());
app.use('/api/notifications', notificationsRouter);
app.use('/api/users', usersRouter);
app.use('/api/admin', adminRouter);
app.use('/api/activity', activityRouter);

describe('Platform Enhancements Verification', () => {
  let mongoServer;
  let adminUser;
  let studentUsers = [];
  let adminToken;
  let studentToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Notification.deleteMany({}),
      ActivityGoal.deleteMany({}),
      ActivityRecord.deleteMany({})
    ]);

    const hashedPassword = await bcrypt.hash('Password123!', 4);

    adminUser = await User.create({
      name: 'Admin User',
      email: 'admin@test.edu',
      password: hashedPassword,
      role: 'admin',
      isVerified: true,
      isApproved: true,
      isActive: true
    });

    const bulkStudents = [];
    for (let i = 1; i <= 15; i++) {
      bulkStudents.push({
        name: `Student Member ${String(i).padStart(2, '0')}`,
        email: `student${i}@test.edu`,
        password: hashedPassword,
        role: 'student',
        isVerified: true,
        isApproved: true,
        isActive: true
      });
    }
    studentUsers = await User.insertMany(bulkStudents);

    // Add 1 pending alumni and 1 suspended alumni for admin filtering tests
    await User.insertMany([
      {
        name: 'Pending Alumni',
        email: 'pending.alum@test.edu',
        password: hashedPassword,
        role: 'alumni',
        isVerified: true,
        isApproved: false,
        isActive: true
      },
      {
        name: 'Suspended Alumni',
        email: 'suspended.alum@test.edu',
        password: hashedPassword,
        role: 'alumni',
        isVerified: true,
        isApproved: true,
        isActive: true,
        isSuspended: true
      }
    ]);

    adminToken = jwt.sign({ id: adminUser._id }, process.env.JWT_SECRET, { algorithm: 'HS256' });
    studentToken = jwt.sign({ id: studentUsers[0]._id }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  });

  test('Notifications API supports category=activity filtering for Activity Intelligence messages', async () => {
    await Notification.create([
      {
        recipient: studentUsers[0]._id,
        type: 'activity-streak-warning',
        title: 'Streak Warning',
        content: 'Complete today goal',
        actionUrl: '/activity',
        metadata: { category: 'streakAlert' }
      },
      {
        recipient: studentUsers[0]._id,
        type: 'activity-weekly-summary',
        title: 'Weekly Summary',
        content: '5/7 active days',
        actionUrl: '/activity'
      },
      {
        recipient: studentUsers[0]._id,
        type: 'message-received',
        title: 'New Chat',
        content: 'Hello!'
      }
    ]);

    const res = await request(app)
      .get('/api/notifications?category=activity')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.notifications).toHaveLength(2);
    expect(res.body.notifications.map(n => n.type).sort()).toEqual([
      'activity-streak-warning',
      'activity-weekly-summary'
    ]);
  });

  test('Live weekly activity summary and email templates compute real coding, learning, streak, and digest values', async () => {
    const today = activityService.getTodayInTimezone('Asia/Kolkata');
    const codingGoal = await ActivityGoal.create({
      userId: studentUsers[0]._id,
      title: 'Solve LeetCode Daily',
      category: 'coding',
      platform: 'leetcode',
      enabled: true
    });
    const learningGoal = await ActivityGoal.create({
      userId: studentUsers[0]._id,
      title: 'Practice Spanish',
      category: 'learning',
      platform: 'duolingo',
      enabled: true
    });

    await ActivityRecord.create([
      {
        userId: studentUsers[0]._id,
        goalId: codingGoal._id,
        platform: 'leetcode',
        category: 'coding',
        title: 'Solve LeetCode Daily',
        date: today,
        completed: true
      },
      {
        userId: studentUsers[0]._id,
        goalId: learningGoal._id,
        platform: 'duolingo',
        category: 'learning',
        title: 'Practice Spanish',
        date: today,
        completed: true
      }
    ]);

    const res = await request(app)
      .get('/api/activity/weekly-summary')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.summary.goalsCompleted).toBe(2);
    expect(res.body.summary.coding.activeDays).toBe(1);
    expect(res.body.summary.learning.activeDays).toBe(1);
    expect(res.body.summary.activeDaysCount).toBe(1);
    expect(res.body.summary.currentStreak).toBeGreaterThanOrEqual(1);

    const summaryHtml = getWeeklyActivitySummaryTemplate(studentUsers[0], res.body.summary);
    expect(summaryHtml).toContain('Solve LeetCode Daily');
    expect(summaryHtml).toContain('1/7');

    const engagementHtml = getWeeklyEngagementTemplate(
      studentUsers[0],
      {
        personalDigest: {
          unreadNotifications: 4,
          unreadMessages: 2,
          pendingFollowRequests: 1,
          newJobsSinceVisit: 3,
          weeklySummary: res.body.summary,
          missingProfileFields: []
        }
      },
      true,
      9
    );
    expect(engagementHtml).toContain('9 days');
    expect(engagementHtml).toContain('4</strong> unread notification');
    expect(engagementHtml).toContain('2</strong> unread message');
  });

  test('Network search with limit=all returns every user in category beyond the previous 10-user cap', async () => {
    const res = await request(app)
      .get('/api/users/search?role=student&limit=all')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.statusCode).toBe(200);
    // 15 students minus current requesting user = 14
    expect(res.body.users).toHaveLength(14);
    expect(res.body.pagination.total).toBe(14);
  });

  test('Admin users endpoint returns all users, supports search param, and filters pending/suspended accurately', async () => {
    const allRes = await request(app)
      .get('/api/admin/users?limit=all')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(allRes.statusCode).toBe(200);
    expect(allRes.body.users).toHaveLength(18); // 1 admin + 15 students + 2 alumni
    expect(allRes.body.users[0].password).toBeUndefined();

    const searchRes = await request(app)
      .get('/api/admin/users?search=Student%20Member%2015')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.body.users).toHaveLength(1);
    expect(searchRes.body.users[0].email).toBe('student15@test.edu');

    const pendingRes = await request(app)
      .get('/api/admin/users?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(pendingRes.statusCode).toBe(200);
    expect(pendingRes.body.users.some(u => u.email === 'pending.alum@test.edu')).toBe(true);

    const suspendedRes = await request(app)
      .get('/api/admin/users?status=suspended')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(suspendedRes.statusCode).toBe(200);
    expect(suspendedRes.body.users).toHaveLength(1);
    expect(suspendedRes.body.users[0].email).toBe('suspended.alum@test.edu');
  });

  test('Admin fleet-health endpoint monitors all 3 backend servers, Redis caches, and frontend server and blocks non-admins', async () => {
    const forbidden = await request(app)
      .get('/api/admin/fleet-health')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(forbidden.statusCode).toBe(403);

    axios.get.mockImplementation(async (url) => {
      if (url.includes('/api/health')) {
        return {
          status: 200,
          data: {
            status: 'ok',
            uptimeSeconds: 1200,
            nodeVersion: 'v22.0.0',
            memory: { rssMb: 95, heapUsedMb: 42, heapTotalMb: 64 },
            dependencies: {
              mongodb: { status: 'healthy', readyState: 1 },
              redis: { mode: 'redis', connected: true, status: 'healthy', latencyMs: 4, keysCount: 18 }
            }
          }
        };
      }
      if (url.includes('/version.json')) {
        return { status: 200, data: { version: '2.4.0' } };
      }
      return {
        status: 200,
        headers: { 'strict-transport-security': 'max-age=31536000', 'content-type': 'text/html' },
        data: '<html></html>'
      };
    });

    const fleetRes = await request(app)
      .get('/api/admin/fleet-health')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(fleetRes.statusCode).toBe(200);
    expect(fleetRes.body.success).toBe(true);
    expect(fleetRes.body.backends).toHaveLength(3);
    expect(fleetRes.body.redis.nodes).toHaveLength(3);
    expect(fleetRes.body.frontend.status).toBe('healthy');
    expect(fleetRes.body.frontend.version).toBe('2.4.0');
    expect(fleetRes.body.summary.backendsHealthy).toBe(3);
    expect(fleetRes.body.summary.overallStatus).toBe('operational');
  });

  test('Dashboard upcomingEvents returns only events strictly within less than a week (< 7 days)', async () => {
    const Event = require('../models/Event');
    const GoogleCalendarEvent = require('../models/GoogleCalendarEvent');
    const cache = require('../utils/cache');

    await Event.deleteMany({});
    await GoogleCalendarEvent.deleteMany({});
    await cache.del('external_contests');
    await cache.del('external_contests_stale');

    const now = Date.now();
    const inTwoDays = new Date(now + 2 * 24 * 60 * 60 * 1000);
    const inThreeDays = new Date(now + 3 * 24 * 60 * 60 * 1000);
    const inFiveDays = new Date(now + 5 * 24 * 60 * 60 * 1000);
    const inTenDays = new Date(now + 10 * 24 * 60 * 60 * 1000);
    const yesterday = new Date(now - 24 * 60 * 60 * 1000);

    await Event.create([
      {
        title: 'Near Term Alumni Meetup',
        description: 'Community networking session within this week',
        eventType: 'meetup',
        category: 'networking',
        location: 'Campus Auditorium',
        startDate: inTwoDays,
        endDate: new Date(inTwoDays.getTime() + 3600000),
        organizer: adminUser._id,
        status: 'published'
      },
      {
        title: 'Far Future Conference',
        description: 'More than a week away and should be excluded',
        eventType: 'conference',
        category: 'technology',
        location: 'Main Hall',
        startDate: inTenDays,
        endDate: new Date(inTenDays.getTime() + 3600000),
        organizer: adminUser._id,
        status: 'published'
      },
      {
        title: 'Past Event Ignored',
        description: 'Already finished yesterday',
        eventType: 'webinar',
        category: 'technology',
        location: 'Online',
        startDate: yesterday,
        endDate: new Date(yesterday.getTime() + 3600000),
        organizer: adminUser._id,
        status: 'completed'
      }
    ]);

    await GoogleCalendarEvent.create({
      userId: studentUsers[0]._id,
      googleCalendarId: 'primary',
      googleEventId: 'gcal_week_evt_1',
      summary: 'Mentor Check-in Call',
      start: inThreeDays,
      end: new Date(inThreeDays.getTime() + 3600000),
      status: 'confirmed',
      source: 'google',
      eventType: 'google'
    });

    await cache.set('external_contests', [
      {
        _id: 'lc-week-1',
        title: 'LeetCode Biweekly Soon',
        platform: 'LeetCode',
        startDate: inFiveDays.toISOString(),
        endDate: new Date(inFiveDays.getTime() + 5400000).toISOString()
      },
      {
        _id: 'cf-later-1',
        title: 'Codeforces Next Month',
        platform: 'Codeforces',
        startDate: inTenDays.toISOString(),
        endDate: new Date(inTenDays.getTime() + 7200000).toISOString()
      }
    ], 300);

    const dashRes = await request(app)
      .get('/api/users/dashboard')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(dashRes.statusCode).toBe(200);
    const titles = (dashRes.body.upcomingEvents || []).map((e) => e.title);
    expect(titles).toEqual([
      'Near Term Alumni Meetup',
      'Mentor Check-in Call',
      'LeetCode Biweekly Soon'
    ]);
    expect(titles).not.toContain('Far Future Conference');
    expect(titles).not.toContain('Past Event Ignored');
    expect(titles).not.toContain('Codeforces Next Month');
  });
});
