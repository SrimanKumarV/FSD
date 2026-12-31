const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const crypto = require('crypto');
const DevProfile = require('../models/DevProfile');
const PlatformIntegration = require('../models/PlatformIntegration');
const ActivityEvent = require('../models/ActivityEvent');
const { protect } = require('../middleware/auth');

async function buildCustomPlatformsSummary(userId) {
  if (!userId) {
    return { count: 0, items: [], selfReportedLogsCount: 0 };
  }
  try {
    const [items, selfReportedLogsCount] = await Promise.all([
      PlatformIntegration.find({ userId }).sort({ createdAt: -1 }).lean(),
      ActivityEvent.countDocuments({
        userId,
        kind: 'manual_log',
        sourceType: 'self_reported',
        surface: { $in: ['devpulse', 'both'] }
      })
    ]);
    return {
      count: Array.isArray(items) ? items.length : 0,
      items: Array.isArray(items) ? items : [],
      selfReportedLogsCount: Number(selfReportedLogsCount || 0)
    };
  } catch {
    return { count: 0, items: [], selfReportedLogsCount: 0 };
  }
}
const {
  cleanUsername,
  fetchGitHubStats,
  fetchLeetCodeStats,
  fetchHackerRankStats,
  fetchGFGStats,
  fetchCodechefStats,
  fetchCodeforcesStats,
  fetchDuolingoStats
} = require('../utils/devStatsFetcher');
const axios = require('axios');
const cheerio = require('cheerio');

// @route   GET /api/dev-activity/public/:userId
// @desc    Get public dev activity stats for any user (by userId)
// @access  Private (must be logged in, but can view any user's stats)
router.get('/public/:userId', protect, async (req, res) => {
  try {
    const User = require('../models/User');
    const { getBlockRelationship } = require('../utils/blockHelper');
    const safeUserId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
    if (!safeUserId) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    const targetUser = await User.findById(safeUserId).select('email name photo blockedUsers isPrivate followers');
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    const { isBlocked } = await getBlockRelationship(req.user, targetUser);
    if (isBlocked) return res.status(404).json({ message: 'User not found' });

    const viewerId = String(req.user._id || req.user.id || '');
    const isOwnerOrAdmin = viewerId === String(targetUser._id) || req.user.role === 'admin';
    const isFollower = (targetUser.followers || []).some(f => String(f) === viewerId);
    if (targetUser.isPrivate && !isOwnerOrAdmin && !isFollower) {
      return res.status(403).json({ message: 'This account is private', isPrivateRestricted: true });
    }

    const profile = await DevProfile.findOne({ email: targetUser.email });
    if (!profile) return res.status(404).json({ message: 'No dev profile found' });

    const customPlatforms = await buildCustomPlatformsSummary(targetUser._id);

    // Return cached stats only (no background refresh for other users' profiles)
    return res.json({
      name: targetUser.name,
      photo: targetUser.photo,
      usernames: profile.usernames,
      stats: profile.stats,
      lastUpdated: profile.lastUpdated,
      alumnexScore: profile.alumnexScore,
      customPlatforms
    });
  } catch (error) {
    if (error && error.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    console.error('Error fetching public dev activity:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/dev-activity/:email
// @desc    Get dev activity stats for a user
// @access  Private
router.get('/:email', protect, async (req, res) => {
  try {
    const { email } = req.params;

    // IDOR / BOLA Authorization: user can only access their own developer profile unless admin
    if (req.user.email !== email && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to access this developer profile' });
    }
    
    // Find or create profile
    let profile = await DevProfile.findOne({ email });
    
    if (!profile) {
      return res.status(404).json({ message: 'Developer profile not found or no usernames linked yet' });
    }

    // Check if we need to fetch new stats (cache for 10 minutes, or 30 seconds if a linked platform failed)
    const CACHE_MINUTES = 10;
    const ERROR_CACHE_MS = 30 * 1000;
    const now = new Date();
    const hasLinkedFetchError = ['github', 'leetcode', 'hackerrank', 'gfg', 'codechef', 'codeforces', 'duolingo']
      .some((key) => profile.usernames?.[key]?.username && profile.stats?.[key]?.fetchError);
    // Refresh legacy caches missing distinct GitHub language colors or detailed LeetCode contest metadata
    const needsLanguageColorUpgrade = Array.isArray(profile.stats?.github?.languages)
      && profile.stats.github.languages.length > 1
      && new Set(profile.stats.github.languages.map(l => l.color)).size <= 1;
    const needsLeetCodeContestUpgrade = Boolean(profile.usernames?.leetcode?.username)
      && profile.stats?.leetcode
      && !profile.stats.leetcode.fetchError
      && profile.stats.leetcode.contestFetched !== true;
    const cacheWindowMs = hasLinkedFetchError ? ERROR_CACHE_MS : (CACHE_MINUTES * 60 * 1000);
    const isCacheValid = profile.lastUpdated
      && (now - profile.lastUpdated) < cacheWindowMs
      && !needsLanguageColorUpgrade
      && !needsLeetCodeContestUpgrade;
    const forceRefresh = req.query.force === 'true';

    if (isCacheValid && !forceRefresh) {
      const customPlatforms = await buildCustomPlatformsSummary(profile.user);
      return res.json({
        usernames: profile.usernames,
        stats: profile.stats,
        lastUpdated: profile.lastUpdated,
        alumnexScore: profile.alumnexScore,
        verificationCode: profile.verificationCode,
        customPlatforms,
        fromCache: true
      });
    }

    // Fetch new stats concurrently only for verified or just-added accounts
    // We assume fetch functions handle empty strings gracefully
    const [githubStats, leetcodeStats, hackerrankStats, gfgStats, codechefStats, codeforcesStats, duolingoStats] = await Promise.all([
      fetchGitHubStats(profile.usernames.github.username),
      fetchLeetCodeStats(profile.usernames.leetcode.username),
      fetchHackerRankStats(profile.usernames.hackerrank.username),
      fetchGFGStats(profile.usernames.gfg.username),
      fetchCodechefStats(profile.usernames.codechef?.username),
      fetchCodeforcesStats(profile.usernames.codeforces?.username),
      fetchDuolingoStats(profile.usernames.duolingo?.username)
    ]);

    // Update profile
    // If fetch returns null (e.g., 404 or scraper error), we save an object with { fetchError: true }
    // so the frontend knows we tried to sync but failed, rather than leaving it undefined.
    if (githubStats) profile.stats.github = githubStats;
    else if (profile.usernames.github?.username) profile.stats.github = { fetchError: true };

    if (leetcodeStats) profile.stats.leetcode = leetcodeStats;
    else if (profile.usernames.leetcode?.username) profile.stats.leetcode = { fetchError: true };

    if (hackerrankStats) profile.stats.hackerrank = hackerrankStats;
    else if (profile.usernames.hackerrank?.username) profile.stats.hackerrank = { fetchError: true };

    if (gfgStats) profile.stats.gfg = gfgStats;
    else if (profile.usernames.gfg?.username) profile.stats.gfg = { fetchError: true };

    if (codechefStats) profile.stats.codechef = codechefStats;
    else if (profile.usernames.codechef?.username) profile.stats.codechef = { fetchError: true };

    if (codeforcesStats) profile.stats.codeforces = codeforcesStats;
    else if (profile.usernames.codeforces?.username) profile.stats.codeforces = { fetchError: true };

    if (duolingoStats) profile.stats.duolingo = duolingoStats;
    else if (profile.usernames.duolingo?.username) profile.stats.duolingo = { fetchError: true };
    
    // Calculate Alumnex Score
    let score = 0;
    
    // GitHub: 1 pt per repo, 2 pts per follower (basic placeholder since REST API lacks total commits easily)
    if (githubStats) {
      score += (githubStats.publicRepos || 0) * 1;
      score += (githubStats.followers || 0) * 2;
    }
    
    // LeetCode: Hard = 10, Medium = 5, Easy = 2
    if (leetcodeStats) {
      score += (leetcodeStats.easySolved || 0) * 2;
      score += (leetcodeStats.mediumSolved || 0) * 5;
      score += (leetcodeStats.hardSolved || 0) * 10;
    }
    
    // HackerRank: 10 pts per badge
    if (hackerrankStats) {
      score += (hackerrankStats.badgesCount || 0) * 10;
    }
    
    // GFG: Coding score directly maps to points (divided by 10 to keep it balanced)
    if (gfgStats && gfgStats.codingScore) {
      score += Math.floor(gfgStats.codingScore / 10);
    }
    
    // Duolingo: 1 pt per 100 XP
    if (duolingoStats && duolingoStats.totalXp) {
      score += Math.floor(duolingoStats.totalXp / 100);
    }

    // Cap score at 1000
    profile.alumnexScore = Math.min(score, 1000);
    
    profile.lastUpdated = now;
    profile.markModified('stats');
    
    await profile.save();

    const customPlatforms = await buildCustomPlatformsSummary(profile.user);

    res.json({
      usernames: profile.usernames,
      stats: profile.stats,
      lastUpdated: profile.lastUpdated,
      alumnexScore: profile.alumnexScore,
      verificationCode: profile.verificationCode,
      customPlatforms,
      fromCache: false
    });

  } catch (error) {
    console.error('Error fetching dev activity:', error);
    res.status(500).json({ message: 'Server error fetching dev activity' });
  }
});

// @route   POST /api/dev-activity/usernames
// @desc    Save developer usernames
// @access  Private
router.post('/usernames', protect, async (req, res) => {
  try {
    const { github, leetcode, hackerrank, gfg, codechef, codeforces, duolingo } = req.body;
    const userEmail = req.user.email;
    const userId = req.user._id;

    // Find or create profile
    let profile = await DevProfile.findOne({ email: userEmail });
    
    if (!profile) {
      profile = new DevProfile({
        user: userId,
        email: userEmail,
        usernames: {},
        stats: {}
      });
    }

    if (!profile.usernames) profile.usernames = {};
    if (!profile.usernames.github) profile.usernames.github = { username: '', isVerified: false };
    if (!profile.usernames.leetcode) profile.usernames.leetcode = { username: '', isVerified: false };
    if (!profile.usernames.hackerrank) profile.usernames.hackerrank = { username: '', isVerified: false };
    if (!profile.usernames.gfg) profile.usernames.gfg = { username: '', isVerified: false };
    if (!profile.usernames.codechef) profile.usernames.codechef = { username: '', isVerified: false };
    if (!profile.usernames.codeforces) profile.usernames.codeforces = { username: '', isVerified: false };
    if (!profile.usernames.duolingo) profile.usernames.duolingo = { username: '', isVerified: false };

    const newGithub = github !== undefined ? cleanUsername(github) : profile.usernames.github.username;
    const newLeetcode = leetcode !== undefined ? cleanUsername(leetcode) : profile.usernames.leetcode.username;
    const newHackerrank = hackerrank !== undefined ? cleanUsername(hackerrank) : profile.usernames.hackerrank.username;
    const newGfg = gfg !== undefined ? cleanUsername(gfg) : profile.usernames.gfg.username;
    const newCodechef = codechef !== undefined ? cleanUsername(codechef) : profile.usernames.codechef.username;
    const newCodeforces = codeforces !== undefined ? cleanUsername(codeforces) : profile.usernames.codeforces.username;
    const newDuolingo = duolingo !== undefined ? cleanUsername(duolingo) : profile.usernames.duolingo.username;

    if (newGithub === '' && profile.usernames.github.username !== '') profile.stats.github = null;
    if (newLeetcode === '' && profile.usernames.leetcode.username !== '') profile.stats.leetcode = null;
    if (newHackerrank === '' && profile.usernames.hackerrank.username !== '') profile.stats.hackerrank = null;
    if (newGfg === '' && profile.usernames.gfg.username !== '') profile.stats.gfg = null;
    if (newCodechef === '' && profile.usernames.codechef?.username) profile.stats.codechef = null;
    if (newCodeforces === '' && profile.usernames.codeforces?.username) profile.stats.codeforces = null;
    if (newDuolingo === '' && profile.usernames.duolingo?.username) profile.stats.duolingo = null;

    if (newGithub !== profile.usernames.github.username) {
      profile.usernames.github.username = newGithub;
      profile.usernames.github.isVerified = true; // Auto-verify (verification disabled)
    }
    if (newLeetcode !== profile.usernames.leetcode.username) {
      profile.usernames.leetcode.username = newLeetcode;
      profile.usernames.leetcode.isVerified = true; // Auto-verify (verification disabled)
    }
    if (newHackerrank !== profile.usernames.hackerrank.username) {
      profile.usernames.hackerrank.username = newHackerrank;
      profile.usernames.hackerrank.isVerified = true; // Auto-verify (verification disabled)
    }
    if (newGfg !== profile.usernames.gfg.username) {
      profile.usernames.gfg.username = newGfg;
      profile.usernames.gfg.isVerified = true; // Auto-verify (verification disabled)
    }
    
    if (!profile.usernames.codechef) profile.usernames.codechef = { username: '', isVerified: false };
    if (!profile.usernames.codeforces) profile.usernames.codeforces = { username: '', isVerified: false };
    
    if (newCodechef !== profile.usernames.codechef.username) {
      profile.usernames.codechef.username = newCodechef;
      profile.usernames.codechef.isVerified = true; // Auto-verify (verification disabled)
    }
    if (newCodeforces !== profile.usernames.codeforces.username) {
      profile.usernames.codeforces.username = newCodeforces;
      profile.usernames.codeforces.isVerified = true; // Auto-verify (verification disabled)
    }
    if (newDuolingo !== profile.usernames.duolingo.username) {
      profile.usernames.duolingo.username = newDuolingo;
      profile.usernames.duolingo.isVerified = true; // Auto-verify (verification disabled)
    }

    // Force refresh next time by clearing lastUpdated
    profile.lastUpdated = null;
    profile.markModified('usernames');
    
    await profile.save();

    res.json({ message: 'Usernames saved successfully', usernames: profile.usernames });
  } catch (error) {
    console.error('Error saving developer usernames:', error);
    res.status(500).json({ message: 'Server error saving usernames' });
  }
});

// @route   POST /api/dev-activity/generate-code
// @desc    Generate a verification code for bio verification
// @access  Private
router.post('/generate-code', protect, async (req, res) => {
  try {
    const userEmail = req.user.email;
    let profile = await DevProfile.findOne({ email: userEmail });
    
    if (!profile) {
      profile = new DevProfile({
        user: req.user._id,
        email: userEmail
      });
    }

    // Generate cryptographically random code
    const code = 'ALUMNEX_VERIFY_' + crypto.randomBytes(6).toString('hex').toUpperCase();
    
    profile.verificationCode = code;
    profile.verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    
    await profile.save();
    
    res.json({ verificationCode: code });
  } catch (error) {
    console.error('Error generating code:', error);
    res.status(500).json({ message: 'Server error generating code' });
  }
});

// @route   POST /api/dev-activity/verify-platform
// @desc    Verify a platform by scraping the public profile for the code
// @access  Private
router.post('/verify-platform', protect, async (req, res) => {
  try {
    const { platform, username } = req.body;
    const userEmail = req.user.email;
    
    const profile = await DevProfile.findOne({ email: userEmail });
    if (!profile) {
      return res.status(400).json({ message: 'Profile not found.' });
    }

    if (!username) {
      return res.status(400).json({ message: `No username provided for ${platform}` });
    }

    const finalUsername = cleanUsername(username);

    let isVerified = false;
    const code = profile.verificationCode;

    if (!code) {
      return res.status(400).json({ message: 'No verification code generated. Please generate one first.' });
    }

    const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

    try {
      if (platform === 'github') {
        const res = await axios.get(`https://github.com/${finalUsername}`, { headers: { 'User-Agent': BROWSER_UA }});
        isVerified = res.data.includes(code);
      } else if (platform === 'leetcode') {
        const query = `query getUserProfile($username: String!) { matchedUser(username: $username) { profile { aboutMe } } }`;
        const res = await axios.post('https://leetcode.com/graphql', { query, variables: { username: finalUsername } }, { headers: { 'Content-Type': 'application/json' }});
        const aboutMe = res.data?.data?.matchedUser?.profile?.aboutMe || '';
        isVerified = aboutMe.includes(code);
      } else if (platform === 'hackerrank') {
        const res = await axios.get(`https://www.hackerrank.com/rest/contests/master/hackers/${finalUsername}/profile`, { headers: { 'User-Agent': BROWSER_UA }});
        const bio = res.data?.model?.short_bio || res.data?.model?.about || '';
        isVerified = bio.includes(code);
      } else if (platform === 'gfg') {
        const res = await axios.get(`https://www.geeksforgeeks.org/user/${finalUsername}/`, { headers: { 'User-Agent': BROWSER_UA }});
        isVerified = res.data.includes(code);
      } else if (platform === 'codechef') {
        const res = await axios.get(`https://www.codechef.com/users/${finalUsername}`, { headers: { 'User-Agent': BROWSER_UA }});
        isVerified = res.data.includes(code);
      } else if (platform === 'codeforces') {
        const res = await axios.get(`https://codeforces.com/profile/${finalUsername}`, { headers: { 'User-Agent': BROWSER_UA }});
        isVerified = res.data.includes(code);
      } else if (platform === 'duolingo') {
        const res = await axios.get(`https://www.duolingo.com/2017-06-30/users?username=${finalUsername}`, { headers: { 'User-Agent': BROWSER_UA }});
        const bio = res.data?.users?.[0]?.bio || '';
        isVerified = bio.includes(code);
      }
    } catch (e) {
      console.warn(`Verification scrape failed for ${platform}: ${e.message}`);
    }

    if (isVerified) {
      if (!profile.usernames) profile.usernames = {};
      profile.usernames[platform] = { username: finalUsername, isVerified: true };
      profile.markModified(`usernames.${platform}`);
      profile.lastUpdated = null; // force refresh
      await profile.save();
      return res.json({ message: `${platform} verified successfully!`, usernames: profile.usernames });
    } else {
      return res.status(400).json({ message: `Verification code not found on your ${platform} profile.` });
    }

  } catch (error) {
    console.error('Error verifying platform:', error);
    res.status(500).json({ message: 'Error accessing your public profile. Ensure it is public and try again.' });
  }
});

module.exports = router;
