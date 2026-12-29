const crypto = require('crypto');
const NotificationOutbox = require('../models/NotificationOutbox');

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 25;
const DEFAULT_BASE_BACKOFF_MS = 5000;
const DEFAULT_MAX_BACKOFF_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_STALE_LOCK_MS = 5 * 60 * 1000; // 5 minutes
const DEFAULT_POLL_INTERVAL_MS = 30 * 1000; // 30 seconds

let activeLoopTimer = null;
let loopRunning = false;

/**
 * Exponential backoff delay for retry attempts (1-indexed).
 */
function computeBackoffMs(attempts, baseMs = DEFAULT_BASE_BACKOFF_MS, maxMs = DEFAULT_MAX_BACKOFF_MS) {
  const safeAttempts = Math.max(1, Number(attempts) || 1);
  return Math.min(maxMs, baseMs * Math.pow(2, safeAttempts - 1));
}

function truncateError(err) {
  const msg = String(err?.message || err || 'Unknown error');
  return msg.slice(0, 500);
}

function clampBatchSize(batchSize) {
  const parsed = Number(batchSize) || DEFAULT_BATCH_SIZE;
  return Math.max(1, Math.min(MAX_BATCH_SIZE, parsed));
}

/**
 * Durably enqueue a notification side-effect event with idempotency protection.
 */
async function enqueueOutboxEvent({
  eventKey,
  notificationId = null,
  recipient,
  type,
  payload = {},
  channels = ['webPush', 'androidPush'],
  maxAttempts = 5,
  nextAttemptAt = new Date()
}) {
  if (!eventKey || !recipient || !type) {
    throw new Error('eventKey, recipient, and type are required to enqueue an outbox event');
  }

  try {
    const record = await NotificationOutbox.create({
      eventKey: String(eventKey).trim(),
      notificationId,
      recipient,
      type: String(type).trim(),
      payload,
      channels,
      maxAttempts,
      nextAttemptAt,
      status: 'pending'
    });
    return { enqueued: true, duplicate: false, record };
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await NotificationOutbox.findOne({ eventKey: String(eventKey).trim() }).lean();
      return { enqueued: false, duplicate: true, record: existing };
    }
    throw err;
  }
}

/**
 * Atomically claim up to `batchSize` due events (or stale locked events for safe restart recovery).
 */
async function claimNextBatch({
  workerId = `worker_${process.pid}_${crypto.randomBytes(4).toString('hex')}`,
  batchSize = DEFAULT_BATCH_SIZE,
  staleLockMs = DEFAULT_STALE_LOCK_MS,
  now = new Date()
} = {}) {
  const limit = clampBatchSize(batchSize);
  const staleBefore = new Date(now.getTime() - staleLockMs);
  const claimed = [];

  for (let i = 0; i < limit; i++) {
    const doc = await NotificationOutbox.findOneAndUpdate(
      {
        $or: [
          { status: { $in: ['pending', 'failed'] }, nextAttemptAt: { $lte: now } },
          { status: 'processing', lockedAt: { $lte: staleBefore } }
        ]
      },
      {
        $set: {
          status: 'processing',
          lockedAt: now,
          lockedBy: workerId
        },
        $inc: { attempts: 1 }
      },
      {
        sort: { nextAttemptAt: 1 },
        returnDocument: 'after'
      }
    );

    if (!doc) break;
    claimed.push(doc);
  }

  return claimed;
}

/**
 * Process a single bounded batch sequentially to protect API request latency/memory.
 */
async function processOutboxBatch({
  handler,
  workerId,
  batchSize = DEFAULT_BATCH_SIZE,
  staleLockMs = DEFAULT_STALE_LOCK_MS,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
  now = new Date()
} = {}) {
  if (typeof handler !== 'function') {
    throw new Error('A handler function is required for processOutboxBatch');
  }

  const batch = await claimNextBatch({ workerId, batchSize, staleLockMs, now });
  const summary = { claimed: batch.length, sent: 0, retried: 0, dead: 0 };

  for (const job of batch) {
    try {
      await handler(job);
      await NotificationOutbox.updateOne(
        { _id: job._id },
        {
          $set: {
            status: 'sent',
            processedAt: new Date(),
            lockedAt: null,
            lockedBy: null,
            lastError: null
          }
        }
      );
      summary.sent += 1;
    } catch (err) {
      const exhausted = job.attempts >= job.maxAttempts;
      if (exhausted) {
        await NotificationOutbox.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'dead',
              lockedAt: null,
              lockedBy: null,
              lastError: truncateError(err)
            }
          }
        );
        summary.dead += 1;
      } else {
        const delayMs = computeBackoffMs(job.attempts, baseBackoffMs, maxBackoffMs);
        await NotificationOutbox.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'failed',
              nextAttemptAt: new Date(now.getTime() + delayMs),
              lockedAt: null,
              lockedBy: null,
              lastError: truncateError(err)
            }
          }
        );
        summary.retried += 1;
      }
    }
  }

  return summary;
}

/**
 * Compact status count summary for health/admin inspection.
 */
async function getOutboxStats() {
  const rows = await NotificationOutbox.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);
  const stats = { pending: 0, processing: 0, sent: 0, failed: 0, dead: 0, total: 0 };
  for (const row of rows) {
    if (row._id in stats) {
      stats[row._id] = row.count;
      stats.total += row.count;
    }
  }
  return stats;
}

/**
 * Start a lightweight, non-overlapping in-process polling loop (unref'd for clean shutdown).
 * Designed to be separable into a dedicated worker process when scaling beyond free tier.
 */
function startOutboxLoop({
  handler,
  intervalMs = DEFAULT_POLL_INTERVAL_MS,
  batchSize = 5,
  workerId
} = {}) {
  if (activeLoopTimer) return activeLoopTimer;

  activeLoopTimer = setInterval(async () => {
    if (loopRunning) return;
    loopRunning = true;
    try {
      await processOutboxBatch({ handler, batchSize, workerId });
    } catch (err) {
      console.warn('[NotificationOutbox] Batch processing error:', truncateError(err));
    } finally {
      loopRunning = false;
    }
  }, Math.max(5000, Number(intervalMs) || DEFAULT_POLL_INTERVAL_MS));

  if (typeof activeLoopTimer.unref === 'function') {
    activeLoopTimer.unref();
  }
  return activeLoopTimer;
}

function stopOutboxLoop() {
  if (activeLoopTimer) {
    clearInterval(activeLoopTimer);
    activeLoopTimer = null;
  }
  loopRunning = false;
}

module.exports = {
  computeBackoffMs,
  enqueueOutboxEvent,
  claimNextBatch,
  processOutboxBatch,
  getOutboxStats,
  startOutboxLoop,
  stopOutboxLoop
};
