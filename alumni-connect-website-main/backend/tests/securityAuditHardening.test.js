process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_super_secure_jwt_secret_with_32_characters_minimum!';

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
        .send({ token: 'victim-device-push-token-1234567890' });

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
});
