const request = require('supertest');
const jwt = require('jsonwebtoken');

const { connect, closeDatabase, clearDatabase } = require('./setup');
const { app } = require('../server');
const User = require('../models/User');
const DevProfile = require('../models/DevProfile');
const PlatformIntegration = require('../models/PlatformIntegration');
const ActivityEvent = require('../models/ActivityEvent');
const ConnectorRequest = require('../models/ConnectorRequest');
const {
  resolveCustomPlatform,
  validateSafeUrl,
  isBlockedIpAddress,
  SsrfBlockedError
} = require('../services/resolveCustomPlatform');

describe('Custom Platforms ("Others") — SSRF Security, 4-Tier Discovery, API & Hub Integration', () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_for_custom_platforms_123456';
    await connect();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await clearDatabase();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('1. SSRF Protection & IP Blocklist', () => {
    it('blocks non-http/https schemes, localhost, metadata, private IPv4, and reserved IPv6 ranges', async () => {
      await expect(validateSafeUrl('file:///etc/passwd')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('ftp://example.com/feed')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('http://localhost:5000/api')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('http://127.0.0.1/admin')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('http://[::1]/')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('http://[::ffff:127.0.0.1]/')).rejects.toThrow(SsrfBlockedError);
      await expect(validateSafeUrl('https://user:pass@example.com/profile')).rejects.toThrow(SsrfBlockedError);

      expect(isBlockedIpAddress('10.0.0.1')).toBe(true);
      expect(isBlockedIpAddress('172.16.0.1')).toBe(true);
      expect(isBlockedIpAddress('192.168.1.5')).toBe(true);
      expect(isBlockedIpAddress('fc00::1')).toBe(true);
      expect(isBlockedIpAddress('fe80::1')).toBe(true);
      expect(isBlockedIpAddress('8.8.8.8')).toBe(false);
    });

    it('blocks domains whose DNS resolves to private IPs', async () => {
      const mockLookup = jest.fn(async () => [{ address: '10.20.30.40', family: 4 }]);
      await expect(validateSafeUrl('https://evil-internal.example.com/user', { lookupFn: mockLookup }))
        .rejects.toThrow(SsrfBlockedError);
    });

    it('re-validates redirect hops and blocks redirects to loopback/metadata IPs', async () => {
      const mockLookup = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
      const mockFetch = jest.fn(async () => ({
        status: 302,
        ok: false,
        headers: new Map([['location', 'http://169.254.169.254/latest/meta-data/']])
      }));

      await expect(
        resolveCustomPlatform('https://public.example.com/redirect', {
          allowManualFallback: true,
          lookupFn: mockLookup,
          fetchFn: mockFetch
        })
      ).rejects.toThrow(SsrfBlockedError);
    });
  });

  describe('2. 4-Tier Safe Discovery Pipeline', () => {
    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

    it('discovers RSS feed from <link rel="alternate"> -> connectorType: rss', async () => {
      const mockFetch = jest.fn(async () => ({
        status: 200,
        ok: true,
        headers: new Map([['content-type', 'text/html; charset=utf-8']]),
        text: async () => `
          <html>
            <head>
              <title>Aarav Blog</title>
              <meta property="og:title" content="Aarav Engineering Notes" />
              <meta property="og:description" content="Systems and fullstack notes" />
              <link rel="alternate" type="application/rss+xml" href="/feed.xml" />
            </head>
            <body></body>
          </html>
        `
      }));

      const result = await resolveCustomPlatform('https://aarav.substack.com/@aarav', {
        lookupFn: publicLookup,
        fetchFn: mockFetch
      });

      expect(result.connectorType).toBe('rss');
      expect(result.feedUrl).toBe('https://aarav.substack.com/feed.xml');
      expect(result.syncStatus).toBe('active');
      expect(result.metadata.title).toBe('Aarav Engineering Notes');
      expect(result.metadata.handle).toBe('aarav');
    });

    it('falls back to OpenGraph profile extraction when no RSS feed exists -> og_profile', async () => {
      const mockFetch = jest.fn(async (url) => {
        if (String(url).endsWith('/feed') || String(url).endsWith('/rss.xml') || String(url).endsWith('/atom.xml')) {
          return { status: 404, ok: false, headers: new Map() };
        }
        return {
          status: 200,
          ok: true,
          headers: new Map([['content-type', 'text/html']]),
          text: async () => `
            <html>
              <head>
                <meta property="og:title" content="Codeberg - aarav_dev" />
                <meta property="og:image" content="https://codeberg.org/avatars/1.png" />
                <meta property="og:description" content="Open source repositories" />
              </head>
            </html>
          `
        };
      });

      const result = await resolveCustomPlatform('https://codeberg.org/aarav_dev', {
        lookupFn: publicLookup,
        fetchFn: mockFetch
      });

      expect(result.connectorType).toBe('og_profile');
      expect(result.feedUrl).toBeNull();
      expect(result.syncStatus).toBe('active');
      expect(result.metadata.title).toBe('Codeberg - aarav_dev');
      expect(result.metadata.avatar).toBe('https://codeberg.org/avatars/1.png');
    });

    it('falls back to manual_only when remote site blocks fetch and allowManualFallback is true', async () => {
      const mockFetch = jest.fn(async () => ({
        status: 403,
        ok: false,
        headers: new Map()
      }));

      const result = await resolveCustomPlatform('https://www.kaggle.com/aarav_ml', {
        allowManualFallback: true,
        lookupFn: publicLookup,
        fetchFn: mockFetch
      });

      expect(result.connectorType).toBe('manual');
      expect(result.syncStatus).toBe('manual_only');
      expect(result.domain).toBe('kaggle.com');
    });
  });

  describe('3. API Endpoints, Ownership, Activity Hub & DevPulse Integration', () => {
    it('supports full lifecycle: connect -> list -> log activity -> timeline & DevPulse -> delete', async () => {
      const user1 = await User.create({
        name: 'Custom User One',
        email: 'custom1@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: true,
        isActive: true,
        isApproved: true
      });
      const user2 = await User.create({
        name: 'Custom User Two',
        email: 'custom2@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: true,
        isActive: true,
        isApproved: true
      });

      await DevProfile.create({
        user: user1._id,
        email: user1.email,
        usernames: { github: { username: 'octocat', isVerified: false } },
        stats: { github: { publicRepos: 5, followers: 2 } },
        lastUpdated: new Date()
      });

      const token1 = jwt.sign({ id: user1._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
      const token2 = jwt.sign({ id: user2._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

      // Reject SSRF URL via route
      const ssrfRes = await request(app)
        .post('/api/integrations/custom')
        .set('Authorization', `Bearer ${token1}`)
        .send({ platformName: 'Internal', profileUrl: 'http://127.0.0.1:8080/secret' });
      expect(ssrfRes.status).toBe(400);
      expect(ssrfRes.body.code).toBe('SSRF_BLOCKED');

      // Mock DNS & fetch for external safe domain
      const dns = require('node:dns/promises');
      jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
      const origFetch = globalThis.fetch;
      globalThis.fetch = jest.fn(async () => ({
        status: 403,
        ok: false,
        headers: new Map()
      }));

      let integrationId;
      try {
        // 1. Connect custom platform
        const createRes = await request(app)
          .post('/api/integrations/custom')
          .set('Authorization', `Bearer ${token1}`)
          .send({
            platformName: 'Kaggle',
            profileUrl: 'https://www.kaggle.com/aarav_ds',
            allowManualFallback: true
          });

        expect(createRes.status).toBe(201);
        expect(createRes.body.integration.platformName).toBe('Kaggle');
        expect(createRes.body.integration.connectorType).toBe('manual');
        expect(createRes.body.integration.syncStatus).toBe('manual_only');
        expect(createRes.body.initialEvent.kind).toBe('profile_linked');
        integrationId = createRes.body.integration._id;
      } finally {
        globalThis.fetch = origFetch;
      }

      // ConnectorRequest incremented
      const reqDoc = await ConnectorRequest.findOne({ domain: 'kaggle.com' });
      expect(reqDoc).toBeTruthy();
      expect(reqDoc.requestCount).toBe(1);

      // 2. List custom platforms (isolated per user)
      const listRes1 = await request(app)
        .get('/api/integrations/custom')
        .set('Authorization', `Bearer ${token1}`);
      expect(listRes1.status).toBe(200);
      expect(listRes1.body.integrations).toHaveLength(1);

      const listRes2 = await request(app)
        .get('/api/integrations/custom')
        .set('Authorization', `Bearer ${token2}`);
      expect(listRes2.status).toBe(200);
      expect(listRes2.body.integrations).toHaveLength(0);

      // 3. Ownership check on manual log & delete
      const forbidLogRes = await request(app)
        .post(`/api/integrations/custom/${integrationId}/logs`)
        .set('Authorization', `Bearer ${token2}`)
        .send({ title: 'Unauthorized log' });
      expect(forbidLogRes.status).toBe(403);

      const logRes = await request(app)
        .post(`/api/integrations/custom/${integrationId}/logs`)
        .set('Authorization', `Bearer ${token1}`)
        .send({
          title: 'Published Titanic EDA Notebook',
          url: 'https://www.kaggle.com/code/aarav_ds/titanic-eda'
        });
      expect(logRes.status).toBe(201);
      expect(logRes.body.event.kind).toBe('manual_log');
      expect(logRes.body.event.sourceType).toBe('self_reported');

      // 4. Activity Hub Timeline merges custom ActivityEvents with sourceType
      const timelineRes = await request(app)
        .get('/api/activity/timeline')
        .set('Authorization', `Bearer ${token1}`);
      expect(timelineRes.status).toBe(200);
      expect(timelineRes.body.items.length).toBeGreaterThanOrEqual(2);
      const manualItem = timelineRes.body.items.find(i => i.title === 'Published Titanic EDA Notebook');
      expect(manualItem).toBeDefined();
      expect(manualItem.sourceType).toBe('self_reported');
      expect(manualItem.platform).toBe('Kaggle');

      // 5. DevPulse endpoint includes customPlatforms summary alongside existing metrics
      const devPulseRes = await request(app)
        .get(`/api/dev-activity/${user1.email}`)
        .set('Authorization', `Bearer ${token1}`);
      expect(devPulseRes.status).toBe(200);
      expect(devPulseRes.body.usernames.github.username).toBe('octocat');
      expect(devPulseRes.body.customPlatforms).toBeDefined();
      expect(devPulseRes.body.customPlatforms.count).toBe(1);
      expect(devPulseRes.body.customPlatforms.selfReportedLogsCount).toBe(1);

      // 6. Delete cleans up integration and linked ActivityEvent records
      const delRes = await request(app)
        .delete(`/api/integrations/custom/${integrationId}`)
        .set('Authorization', `Bearer ${token1}`);
      expect(delRes.status).toBe(200);

      expect(await PlatformIntegration.countDocuments({ userId: user1._id })).toBe(0);
      expect(await ActivityEvent.countDocuments({ integrationId })).toBe(0);
    });
  });
});
