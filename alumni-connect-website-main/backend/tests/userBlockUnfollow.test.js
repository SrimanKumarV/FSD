const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../server');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const ForumPost = require('../models/ForumPost');

describe('Instagram-Style Unfollow & Block Users API', () => {
  let userA;
  let userB;
  let userC;
  let tokenA;
  let tokenB;

  beforeAll(async () => {
    await connect();
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-12345678901234567890';
  }, 20000);

  beforeEach(async () => {
    await clearDatabase();

    userA = await User.create({
      name: 'Alice Student',
      email: 'alice@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true,
    });

    userB = await User.create({
      name: 'Bob Alumni',
      email: 'bob@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'alumni',
      isVerified: true,
      isActive: true,
    });

    userC = await User.create({
      name: 'Charlie Member',
      email: 'charlie@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true,
    });

    tokenA = jwt.sign({ id: userA._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenB = jwt.sign({ id: userB._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('supports follow request, cancel-follow, accept-follow, unfollow, and remove-follower', async () => {
    // Set Bob to private so follow creates a follow request
    userB.isPrivate = true;
    await userB.save();

    // 1. Alice sends follow request to Bob
    const followRes = await request(app)
      .post(`/api/users/${userB._id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(followRes.statusCode).toBe(200);
    expect(followRes.body.status).toBe('requested');

    // 2. Alice cancels her follow request
    const cancelRes = await request(app)
      .post(`/api/users/${userB._id}/cancel-follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(cancelRes.statusCode).toBe(200);

    let bobFresh = await User.findById(userB._id);
    expect(bobFresh.followRequests).toHaveLength(0);

    // 3. Alice sends again and Bob accepts
    await request(app)
      .post(`/api/users/${userB._id}/follow`)
      .set('Authorization', `Bearer ${tokenA}`);
    const acceptRes = await request(app)
      .post(`/api/users/${userA._id}/accept-follow`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(acceptRes.statusCode).toBe(200);

    bobFresh = await User.findById(userB._id);
    let aliceFresh = await User.findById(userA._id);
    expect(bobFresh.followers.map(String)).toContain(String(userA._id));
    expect(aliceFresh.following.map(String)).toContain(String(userB._id));

    // 4. Alice unfollows Bob
    const unfollowRes = await request(app)
      .post(`/api/users/${userB._id}/unfollow`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(unfollowRes.statusCode).toBe(200);

    bobFresh = await User.findById(userB._id);
    aliceFresh = await User.findById(userA._id);
    expect(bobFresh.followers.map(String)).not.toContain(String(userA._id));
    expect(aliceFresh.following.map(String)).not.toContain(String(userB._id));

    // 5. Mutual setup then Bob removes Alice as follower
    await User.updateOne({ _id: userB._id }, { $addToSet: { followers: userA._id } });
    await User.updateOne({ _id: userA._id }, { $addToSet: { following: userB._id } });

    const removeRes = await request(app)
      .post(`/api/users/${userA._id}/remove-follower`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(removeRes.statusCode).toBe(200);

    bobFresh = await User.findById(userB._id);
    aliceFresh = await User.findById(userA._id);
    expect(bobFresh.followers.map(String)).not.toContain(String(userA._id));
    expect(aliceFresh.following.map(String)).not.toContain(String(userB._id));
  });

  it('severs mutual follow/connection ties on block, enforces search/profile/messaging/forum isolation, and restores access cleanly on unblock', async () => {
    // Establish mutual follow and connection
    await User.updateOne(
      { _id: userA._id },
      { $addToSet: { followers: userB._id, following: userB._id, connections: userB._id } }
    );
    await User.updateOne(
      { _id: userB._id },
      { $addToSet: { followers: userA._id, following: userA._id, connections: userA._id } }
    );

    await ForumPost.create({
      title: 'Bob Post',
      content: 'Content written by Bob',
      author: userB._id,
      category: 'general',
      postType: 'discussion',
    });

    await ForumPost.create({
      title: 'Charlie Post',
      content: 'Content written by Charlie',
      author: userC._id,
      category: 'general',
      postType: 'discussion',
    });

    // Alice blocks Bob
    const blockRes = await request(app)
      .post(`/api/users/${userB._id}/block`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(blockRes.statusCode).toBe(200);
    expect(blockRes.body.isBlocked).toBe(true);

    // Relationships are severed both ways
    const [aliceAfter, bobAfter] = await Promise.all([
      User.findById(userA._id),
      User.findById(userB._id),
    ]);
    expect(aliceAfter.blockedUsers.map(String)).toContain(String(userB._id));
    expect(aliceAfter.following).toHaveLength(0);
    expect(aliceAfter.followers).toHaveLength(0);
    expect(aliceAfter.connections).toHaveLength(0);
    expect(bobAfter.following).toHaveLength(0);
    expect(bobAfter.followers).toHaveLength(0);
    expect(bobAfter.connections).toHaveLength(0);

    // Blocked list endpoint returns Bob for Alice (and stays before /:id route)
    const blockedListRes = await request(app)
      .get('/api/users/blocked')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(blockedListRes.statusCode).toBe(200);
    expect(blockedListRes.body.blockedUsers.map((u) => String(u._id))).toEqual([String(userB._id)]);

    // Neither Alice nor Bob sees the other in search
    const searchFromA = await request(app)
      .get('/api/users/search?role=alumni')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(searchFromA.body.users.map((u) => String(u._id))).not.toContain(String(userB._id));

    const searchFromB = await request(app)
      .get('/api/users/search?role=student')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(searchFromB.body.users.map((u) => String(u._id))).not.toContain(String(userA._id));

    // Bob cannot view Alice's profile (404)
    const bobViewsAlice = await request(app)
      .get(`/api/users/${userA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobViewsAlice.statusCode).toBe(404);

    // Alice sees minimal blocked stub with isBlockedByMe: true so she can unblock
    const aliceViewsBob = await request(app)
      .get(`/api/users/${userB._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(aliceViewsBob.statusCode).toBe(200);
    expect(aliceViewsBob.body.isBlockedByMe).toBe(true);

    // Bob cannot follow or message Alice while blocked
    const followBlocked = await request(app)
      .post(`/api/users/${userA._id}/follow`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(followBlocked.statusCode).toBe(403);

    const dmBlocked = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ receiver: String(userA._id), content: 'Hello' });
    expect(dmBlocked.statusCode).toBe(403);

    // Alice's forum feed/posts exclude Bob's posts
    const forumRes = await request(app)
      .get('/api/forum')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(forumRes.statusCode).toBe(200);
    const authorIds = forumRes.body.posts.map((p) => String(p.author?._id || p.author));
    expect(authorIds).not.toContain(String(userB._id));
    expect(authorIds).toContain(String(userC._id));

    // Alice unblocks Bob
    const unblockRes = await request(app)
      .post(`/api/users/${userB._id}/unblock`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(unblockRes.statusCode).toBe(200);
    expect(unblockRes.body.isBlocked).toBe(false);

    // Search and profile view are restored (without auto-restoring old follows)
    const searchAfterUnblock = await request(app)
      .get('/api/users/search?role=alumni')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(searchAfterUnblock.body.users.map((u) => String(u._id))).toContain(String(userB._id));

    const bobViewsAliceAfter = await request(app)
      .get(`/api/users/${userA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bobViewsAliceAfter.statusCode).toBe(200);
  });
});
