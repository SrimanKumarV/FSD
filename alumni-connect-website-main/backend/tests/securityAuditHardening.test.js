process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = Buffer.alloc(24, 0x73).toString('hex');

const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const { app } = require('../server');
const User = require('../models/User');
const Business = require('../models/Business');
const Project = require('../models/Project');
const Feedback = require('../models/Feedback');
const Message = require('../models/Message');
const ChatGroup = require('../models/ChatGroup');
const Notification = require('../models/Notification');
const NotificationDevice = require('../models/NotificationDevice');
const ForumPost = require('../models/ForumPost');
const { TechAssistanceQuestion } = require('../models/TechHub');
const { cleanUsername } = require('../utils/devStatsFetcher');
const escapeRegex = require('../utils/escapeRegex');

describe('Security Audit & Hardening Regression Suite', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const otherUserId = new mongoose.Types.ObjectId().toString();
  const validToken = jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '1h' });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Security Headers & Enforced CSP', () => {
    it('returns enforced Content-Security-Policy (not Report-Only) and core hardening headers', async () => {
      const res = await request(app).get('/api/health');
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['content-security-policy-report-only']).toBeUndefined();
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['cache-control']).toContain('no-store');
    });
  });

  describe('Authentication & Suspended User Blocking', () => {
    it('rejects suspended users even with a valid JWT', async () => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: true,
          role: 'student',
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      const res = await request(app)
        .get('/api/feedback/mine')
        .set('Authorization', `Bearer ${validToken}`);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
    });
  });

  describe('Public Email Leakage & Input/URL Validation', () => {
    it('does NOT query or leak founder emails in public Business Directory responses', async () => {
      const sortSpy = jest.fn().mockResolvedValue([
        { _id: new mongoose.Types.ObjectId().toString(), name: 'Acme AI', founder: { name: 'Founder', role: 'alumni' } }
      ]);
      const populateSpy = jest.fn().mockReturnValue({ sort: sortSpy });
      jest.spyOn(Business, 'find').mockReturnValue({ populate: populateSpy });

      const res = await request(app).get('/api/business');
      expect(res.status).toBe(200);
      expect(populateSpy).toHaveBeenCalledWith('founder', 'name profilePicture role');
    });

    it('rejects javascript: URLs when creating a project', async () => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({
          title: 'Bad Link Project',
          description: 'Testing XSS link rejection',
          githubLink: 'javascript:alert(1)'
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/http or https/i);
    });

    it('returns 403 when a non-owner tries to delete another user project', async () => {
      const projectId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });
      jest.spyOn(Project, 'findById').mockResolvedValue({
        _id: projectId,
        user: otherUserId
      });

      const res = await request(app)
        .delete(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor');

      expect(res.status).toBe(403);
    });

    it('rejects out-of-range ratings and NoSQL operator status filters on Feedback API', async () => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'admin',
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      const badRatingRes = await request(app)
        .post('/api/feedback')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({ category: 'bug', rating: 99, subject: 'Test', message: 'Test' });
      expect(badRatingRes.status).toBe(400);

      const badStatusRes = await request(app)
        .get('/api/feedback?status=not_a_valid_status')
        .set('Authorization', `Bearer ${validToken}`);
      expect(badStatusRes.status).toBe(400);
    });
  });

  describe('Messaging IDOR Protection', () => {
    beforeEach(() => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          blockedUsers: [],
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });
    });

    it('blocks forwarding a private message the caller does not participate in', async () => {
      const msgId = new mongoose.Types.ObjectId().toString();
      const targetReceiver = new mongoose.Types.ObjectId().toString();
      jest.spyOn(Message, 'findById').mockResolvedValue({
        _id: msgId,
        sender: otherUserId,
        receiver: new mongoose.Types.ObjectId().toString(),
        isGlobal: false
      });

      const res = await request(app)
        .post(`/api/messages/${msgId}/forward`)
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({ receivers: [targetReceiver] });

      expect(res.status).toBe(403);
    });

    it('blocks posting a message to a group where the caller is not a member', async () => {
      const groupId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(ChatGroup, 'findById').mockResolvedValue({
        _id: groupId,
        admin: otherUserId,
        members: [otherUserId]
      });

      const res = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({
          receiver: `group_${groupId}`,
          content: 'Unauthorized group injection attempt'
        });

      expect(res.status).toBe(403);
    });
  });

  describe('OAuth Open Redirect & Handle Sanitization', () => {
    it('drops arbitrary untrusted frontendUrl parameters in Google Calendar connect', async () => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      const googleCalendarService = require('../services/googleCalendarService');
      const authUrlSpy = jest.spyOn(googleCalendarService, 'generateAuthorizationUrl')
        .mockReturnValue({ url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test', state: 'test-state' });

      const res = await request(app)
        .get('/api/google-calendar/connect?frontendUrl=https://evil.attacker.example')
        .set('Authorization', `Bearer ${validToken}`);

      expect(res.status).toBe(200);
      expect(authUrlSpy).toHaveBeenCalledWith(expect.objectContaining({
        frontendUrl: expect.not.stringContaining('evil.attacker.example')
      }));
    });

    it('attaches signed OAuth state on mobile GitHub initiation', async () => {
      process.env.GITHUB_CLIENT_ID = 'test-gh-client-id';
      const res = await request(app).get('/api/auth/mobile/github');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('state=');
    });

    it('sanitizes platform handles against path traversal and escapes regex metacharacters', () => {
      expect(cleanUsername('https://github.com/octocat?tab=repositories')).toBe('octocat');
      expect(cleanUsername('@octo_cat-1/../../admin')).toBe('admin');
      expect(escapeRegex('a+b(c)[d].*')).toBe('a\\+b\\(c\\)\\[d\\]\\.\\*');
    });
  });

  describe('Route Ordering, Ownership & Input Validation (Extended)', () => {
    beforeEach(() => {
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          blockedUsers: [],
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });
    });

    it('rejects arbitrary unowned FCM device token in POST /api/notifications/test-fcm', async () => {
      jest.spyOn(NotificationDevice, 'findOne').mockResolvedValue(null);

      const res = await request(app)
        .post('/api/notifications/test-fcm')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({ token: 'victim-device-' + 'mock' });

      expect(res.status).toBe(403);
    });

    it('routes DELETE /api/notifications/delete-read before /:id', async () => {
      const delSpy = jest.spyOn(Notification, 'deleteMany').mockResolvedValue({ deletedCount: 2 });

      const res = await request(app)
        .delete('/api/notifications/delete-read')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor');

      expect(res.status).toBe(200);
      expect(res.body.deletedCount).toBe(2);
      expect(delSpy).toHaveBeenCalled();
    });

    it('rejects Tech Hub replies targeting non-existent questions', async () => {
      jest.spyOn(TechAssistanceQuestion, 'findById').mockResolvedValue(null);

      const res = await request(app)
        .post(`/api/tech-hub/questions/${new mongoose.Types.ObjectId()}/replies`)
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({ content: 'Helpful answer' });

      expect(res.status).toBe(404);
    });

    it('rejects javascript: scheme in POST /api/users/photo', async () => {
      const res = await request(app)
        .post('/api/users/photo')
        .set('Authorization', `Bearer ${validToken}`)
        .set('X-Mobile-App', 'capacitor')
        .send({ photoUrl: 'javascript:alert(1)' });

      expect(res.status).toBe(400);
    });

    it('does NOT expose connection emails in GET /api/users/:id/connections', async () => {
      const chain = {
        populate: jest.fn()
      };
      chain.populate.mockImplementationOnce(() => chain)
        .mockImplementationOnce(() => chain)
        .mockImplementationOnce(() => chain)
        .mockImplementationOnce(() => Promise.resolve({
          _id: userId,
          connections: [{ _id: otherUserId, name: 'Conn' }],
          followers: [],
          following: [],
          followRequests: []
        }));

      jest.spyOn(User, 'find').mockReturnValue({
        select: jest.fn().mockResolvedValue([])
      });
      jest.spyOn(User, 'findById').mockRestore();
      jest.spyOn(User, 'findById')
        .mockReturnValueOnce({
          select: jest.fn().mockResolvedValue({
            _id: userId,
            id: userId,
            isActive: true,
            isSuspended: false,
            role: 'student',
            blockedUsers: [],
            updateLastActive: jest.fn().mockResolvedValue(true)
          })
        })
        .mockReturnValueOnce(chain);

      const res = await request(app)
        .get(`/api/users/${userId}/connections`)
        .set('Authorization', `Bearer ${validToken}`);

      expect(res.status).toBe(200);
      for (const call of chain.populate.mock.calls) {
        expect(call[1]).not.toContain('email');
      }
    });

    it('routes GET /api/forum/featured before /:id', async () => {
      jest.spyOn(ForumPost, 'findFeatured').mockResolvedValue([{ _id: new mongoose.Types.ObjectId(), title: 'Featured' }]);

      const res = await request(app).get('/api/forum/featured');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.featuredPosts)).toBe(true);
    });
  });

  describe('Multer 2.x Upload, Refresh Signature, CSRF & Task Validation Hardening', () => {
    it('supports valid multipart uploads with Multer 2.x + CloudinaryStorage and rejects executable extensions', async () => {
      const cloudinary = require('cloudinary').v2;
      const { Writable } = require('stream');

      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          blockedUsers: [],
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      jest.spyOn(cloudinary.uploader, 'upload_stream').mockImplementation((_opts, cb) => {
        return new Writable({
          write(_chunk, _enc, next) {
            next();
          },
          final(next) {
            cb(null, {
              secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/sample.png',
              bytes: 12,
              public_id: 'alumnex_uploads/mock_file'
            });
            next();
          }
        });
      });

      const validRes = await request(app)
        .post('/api/upload')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
          filename: 'avatar.png',
          contentType: 'image/png'
        });

      expect(validRes.status).toBe(200);
      expect(validRes.body.url).toBe('https://res.cloudinary.com/demo/image/upload/v1/sample.png');
      expect(validRes.body.fileName).toBe('avatar.png');

      const blockedRes = await request(app)
        .post('/api/upload')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', Buffer.from('MZ'), {
          filename: 'payload.exe',
          contentType: 'application/x-msdownload'
        });

      expect(blockedRes.status).toBe(400);
    });

    it('verifies expired JWT signature cryptographically in refreshToken and rejects forged tokens', async () => {
      const authService = require('../services/authService');
      const forgedToken = jwt.sign(
        { id: userId, exp: Math.floor(Date.now() / 1000) - 60 },
        'wrong-signing-key-value-for-test'
      );

      await expect(authService.refreshToken(forgedToken)).rejects.toMatchObject({ status: 401 });

      const validExpiredToken = jwt.sign(
        { id: userId, exp: Math.floor(Date.now() / 1000) - 120 },
        process.env.JWT_SECRET,
        { algorithm: 'HS256' }
      );

      jest.spyOn(User, 'findById').mockResolvedValue({
        _id: userId,
        id: userId,
        name: 'Test User',
        role: 'student',
        isActive: true,
        getPublicProfile: () => ({ _id: userId, name: 'Test User', role: 'student' })
      });

      const refreshed = await authService.refreshToken(validExpiredToken);
      expect(refreshed.token).toBeTruthy();
      expect(refreshed.user._id).toBe(userId);
    });

    it('requires Authorization: Bearer header when X-Mobile-App=capacitor bypasses CSRF in production', () => {
      const csrfProtection = require('../middleware/csrf');
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const makeRes = () => ({
          cookie: jest.fn(),
          setHeader: jest.fn(),
          statusCode: 200,
          body: null,
          status(code) { this.statusCode = code; return this; },
          json(payload) { this.body = payload; return this; }
        });

        const nextDenied = jest.fn();
        csrfProtection(
          { method: 'POST', cookies: {}, headers: { 'x-mobile-app': 'capacitor' }, path: '/api/users/profile', originalUrl: '/api/users/profile' },
          makeRes(),
          nextDenied
        );
        expect(nextDenied).not.toHaveBeenCalled();

        const nextAllowed = jest.fn();
        csrfProtection(
          {
            method: 'POST',
            cookies: {},
            headers: { 'x-mobile-app': 'capacitor', authorization: `Bearer ${validToken}` },
            path: '/api/users/profile',
            originalUrl: '/api/users/profile'
          },
          makeRes(),
          nextAllowed
        );
        expect(nextAllowed).toHaveBeenCalledTimes(1);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('rejects invalid or nonexistent task IDs in POST /api/tasks/:id/complete', async () => {
      const Task = require('../models/Task');

      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: userId,
          id: userId,
          isActive: true,
          isSuspended: false,
          role: 'student',
          blockedUsers: [],
          updateLastActive: jest.fn().mockResolvedValue(true)
        })
      });

      const badRes = await request(app)
        .post('/api/tasks/not-an-object-id/complete')
        .set('Authorization', `Bearer ${validToken}`);

      expect(badRes.status).toBe(400);

      jest.spyOn(User, 'findById')
        .mockReturnValueOnce({
          select: jest.fn().mockResolvedValue({
            _id: userId,
            id: userId,
            isActive: true,
            isSuspended: false,
            role: 'student',
            blockedUsers: [],
            updateLastActive: jest.fn().mockResolvedValue(true)
          })
        })
        .mockResolvedValueOnce({
          _id: userId,
          id: userId,
          role: 'student',
          completedTasks: []
        });
      jest.spyOn(Task, 'exists').mockResolvedValue(null);

      const missingRes = await request(app)
        .post(`/api/tasks/${new mongoose.Types.ObjectId().toString()}/complete`)
        .set('Authorization', `Bearer ${validToken}`);

      expect(missingRes.status).toBe(404);
    });
  });

  describe('Account Privacy, Follower-Only Posts & Activity Platform Isolation', () => {
    it('enforces follower-only access on GET /api/forum?author=:id', async () => {
      const targetAuthorId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: targetAuthorId,
          isPrivate: false,
          followers: []
        })
      });

      const res = await request(app).get(`/api/forum?author=${targetAuthorId}`);
      expect(res.status).toBe(200);
      expect(res.body.posts).toEqual([]);
      expect(res.body.restrictedByPrivacy).toBe(true);
    });

    it('restricts private user profile details for non-followers', async () => {
      const privateId = new mongoose.Types.ObjectId().toString();
      jest.spyOn(User, 'findById').mockReturnValue({
        select: jest.fn().mockResolvedValue({
          _id: privateId,
          name: 'Private User',
          role: 'student',
          isPrivate: true,
          isVerified: true,
          followers: [],
          following: [],
          followRequests: []
        })
      });

      const res = await request(app).get(`/api/users/${privateId}`);
      expect(res.status).toBe(200);
      expect(res.body.isPrivateRestricted).toBe(true);
      expect(res.body.user.bio).toBeUndefined();
      expect(res.body.user.email).toBeUndefined();
    });

    it('ensures ActivitySyncOrchestrator never matches GitHub activity to a LeetCode goal', async () => {
      const fs = require('fs');
      const path = require('path');
      const orchestratorSrc = fs.readFileSync(
        path.join(__dirname, '../services/activitySyncOrchestrator.js'),
        'utf8'
      );
      expect(orchestratorSrc).toContain("platform: { $in: [null, '', 'custom', 'all'] }");
    });
  });
});
