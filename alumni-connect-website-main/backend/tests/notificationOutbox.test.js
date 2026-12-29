const mongoose = require('mongoose');
const dbHandler = require('./setup');
const NotificationOutbox = require('../models/NotificationOutbox');
const {
  computeBackoffMs,
  enqueueOutboxEvent,
  processOutboxBatch,
  getOutboxStats
} = require('../services/notificationOutboxProcessor');

describe('NotificationOutbox & Durable Processor (Phase 6)', () => {
  beforeAll(async () => {
    await dbHandler.connect();
    await NotificationOutbox.syncIndexes();
  });

  afterEach(async () => {
    await dbHandler.clearDatabase();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  test('declares TTL index on expiresAt and unique index on eventKey', () => {
    const indexes = NotificationOutbox.schema.indexes();
    const ttl = indexes.find(([keys]) => keys.expiresAt === 1);
    const uniq = indexes.find(([keys]) => keys.eventKey === 1);
    expect(ttl).toBeDefined();
    expect(ttl[1].expireAfterSeconds).toBe(0);
    expect(uniq).toBeDefined();
    expect(uniq[1].unique).toBe(true);
  });

  test('enqueues idempotently and rejects duplicate eventKey gracefully', async () => {
    const recipient = new mongoose.Types.ObjectId();
    const first = await enqueueOutboxEvent({
      eventKey: 'notif:evt-1',
      recipient,
      type: 'CHAT_MESSAGE',
      payload: { title: 'Hello' }
    });
    const second = await enqueueOutboxEvent({
      eventKey: 'notif:evt-1',
      recipient,
      type: 'CHAT_MESSAGE',
      payload: { title: 'Hello duplicate' }
    });

    expect(first.enqueued).toBe(true);
    expect(first.duplicate).toBe(false);
    expect(second.enqueued).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(await NotificationOutbox.countDocuments()).toBe(1);
  });

  test('processes only a bounded batch size per run', async () => {
    const recipient = new mongoose.Types.ObjectId();
    for (let i = 0; i < 4; i++) {
      await enqueueOutboxEvent({
        eventKey: `batch:${i}`,
        recipient,
        type: 'PROJECT_UPDATE'
      });
    }

    const handled = [];
    const summary = await processOutboxBatch({
      batchSize: 2,
      handler: async (job) => { handled.push(job.eventKey); }
    });

    expect(summary).toEqual({ claimed: 2, sent: 2, retried: 0, dead: 0 });
    expect(handled).toHaveLength(2);
    const stats = await getOutboxStats();
    expect(stats.sent).toBe(2);
    expect(stats.pending).toBe(2);
  });

  test('retries transient failures with exponential backoff and dead-letters at maxAttempts', async () => {
    const recipient = new mongoose.Types.ObjectId();
    const baseNow = new Date('2026-12-29T10:00:00.000Z');
    await enqueueOutboxEvent({
      eventKey: 'retry:1',
      recipient,
      type: 'SECURITY_ALERT',
      maxAttempts: 2,
      nextAttemptAt: baseNow
    });

    expect(computeBackoffMs(1, 5000)).toBe(5000);
    expect(computeBackoffMs(2, 5000)).toBe(10000);

    // Attempt 1 fails -> scheduled for retry with 5s backoff
    const run1 = await processOutboxBatch({
      now: baseNow,
      baseBackoffMs: 5000,
      handler: async () => { throw new Error('Transient push timeout'); }
    });
    expect(run1).toEqual({ claimed: 1, sent: 0, retried: 1, dead: 0 });

    const afterRun1 = await NotificationOutbox.findOne({ eventKey: 'retry:1' }).lean();
    expect(afterRun1.status).toBe('failed');
    expect(afterRun1.attempts).toBe(1);
    expect(afterRun1.nextAttemptAt.getTime()).toBe(baseNow.getTime() + 5000);

    // Before backoff expires -> not claimed
    const runTooEarly = await processOutboxBatch({
      now: new Date(baseNow.getTime() + 2000),
      handler: async () => {}
    });
    expect(runTooEarly.claimed).toBe(0);

    // Attempt 2 fails -> exhausted maxAttempts -> dead
    const run2 = await processOutboxBatch({
      now: new Date(baseNow.getTime() + 6000),
      handler: async () => { throw new Error('Permanent provider failure'); }
    });
    expect(run2).toEqual({ claimed: 1, sent: 0, retried: 0, dead: 1 });

    const afterRun2 = await NotificationOutbox.findOne({ eventKey: 'retry:1' }).lean();
    expect(afterRun2.status).toBe('dead');
    expect(afterRun2.lastError).toContain('Permanent provider failure');
  });

  test('recovers stale processing locks left by a crashed/restarted process', async () => {
    const recipient = new mongoose.Types.ObjectId();
    const now = new Date('2026-12-29T10:10:00.000Z');
    const staleLockTime = new Date(now.getTime() - 10 * 60 * 1000);

    await NotificationOutbox.create({
      eventKey: 'stale:1',
      recipient,
      type: 'MENTORSHIP_REMINDER',
      status: 'processing',
      attempts: 1,
      lockedAt: staleLockTime,
      lockedBy: 'crashed-worker'
    });

    const summary = await processOutboxBatch({
      now,
      staleLockMs: 5 * 60 * 1000,
      workerId: 'recovered-worker',
      handler: async () => {}
    });

    expect(summary).toEqual({ claimed: 1, sent: 1, retried: 0, dead: 0 });
    const recovered = await NotificationOutbox.findOne({ eventKey: 'stale:1' }).lean();
    expect(recovered.status).toBe('sent');
    expect(recovered.attempts).toBe(2);
    expect(recovered.lockedAt).toBeNull();
  });
});
