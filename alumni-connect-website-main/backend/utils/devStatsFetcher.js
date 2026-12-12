const axios = require('axios');
const cheerio = require('cheerio');

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const GITHUB_LANGUAGE_COLORS = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Python: '#3572A5',
  Java: '#b07219',
  'C++': '#f34b7d',
  C: '#555555',
  'C#': '#178600',
  Go: '#00ADD8',
  Rust: '#dea584',
  HTML: '#e34c26',
  CSS: '#563d7c',
  SCSS: '#c6538c',
  Kotlin: '#A97BFF',
  Swift: '#F05138',
  Dart: '#00B4AB',
  PHP: '#4F5D95',
  Ruby: '#701516',
  Shell: '#89e051',
  PowerShell: '#012456',
  'Jupyter Notebook': '#DA5B0B',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  SQL: '#e38c00',
  PLpgSQL: '#336790',
  R: '#198CE7',
  Scala: '#c22d40',
  Dockerfile: '#384d54',
  Makefile: '#427819',
  Solidity: '#AA6746',
};

const DISTINCT_LANGUAGE_PALETTE = [
  '#f1e05a',
  '#3178c6',
  '#10b981',
  '#f97316',
  '#f34b7d',
  '#8b5cf6',
  '#06b6d4',
  '#e34c26',
  '#22c55e',
  '#ec4899',
];

const pickLanguageColor = (name, preferredColor, usedColors) => {
  const candidate = preferredColor || GITHUB_LANGUAGE_COLORS[name];
  if (candidate && !usedColors.has(candidate.toLowerCase())) {
    usedColors.add(candidate.toLowerCase());
    return candidate;
  }
  const unused = DISTINCT_LANGUAGE_PALETTE.find(c => !usedColors.has(c.toLowerCase()));
  const chosen = unused || DISTINCT_LANGUAGE_PALETTE[usedColors.size % DISTINCT_LANGUAGE_PALETTE.length];
  usedColors.add(chosen.toLowerCase());
  return chosen;
};

const cleanUsername = (input) => {
  if (!input) return '';
  let str = String(input).trim();
  if (str.startsWith('@')) str = str.substring(1);
  // Strip URL query strings and fragments before extracting the path segment
  str = str.split('?')[0].split('#')[0].replace(/\/+$/, '');
  if (str.includes('/')) {
    const parts = str.split('/').filter(Boolean);
    str = parts[parts.length - 1] || '';
  }
  return str.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64).trim();
};

const parseCompactCount = (rawText) => {
  if (!rawText) return 0;
  const cleaned = String(rawText).replace(/,/g, '').trim().toLowerCase();
  const match = cleaned.match(/([\d.]+)\s*([km]?)/);
  if (!match) return 0;
  const num = parseFloat(match[1]);
  if (Number.isNaN(num)) return 0;
  if (match[2] === 'k') return Math.round(num * 1000);
  if (match[2] === 'm') return Math.round(num * 1000000);
  return Math.round(num);
};

const computeHeatmapStreaks = (points) => {
  const today = new Date().toISOString().split('T')[0];
  let maxStreak = 0;
  let currentStreak = 0;
  let tempStreak = 0;
  const countMap = new Map(points.map(p => [p.date, p.count]));

  // Walk sorted dates to compute longest streak and active current streak
  const sortedDates = Array.from(countMap.keys()).sort();
  let prevDate = null;
  for (const d of sortedDates) {
    if ((countMap.get(d) || 0) > 0) {
      if (prevDate) {
        const diffDays = Math.round((new Date(d) - new Date(prevDate)) / 86400000);
        tempStreak = diffDays === 1 ? tempStreak + 1 : 1;
      } else {
        tempStreak = 1;
      }
      maxStreak = Math.max(maxStreak, tempStreak);
      prevDate = d;
    }
  }

  // Current streak from today or yesterday backward
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  let cursor = countMap.get(today) > 0 ? new Date(today) : (countMap.get(yesterday) > 0 ? new Date(yesterday) : null);
  while (cursor) {
    const key = cursor.toISOString().split('T')[0];
    if ((countMap.get(key) || 0) > 0) {
      currentStreak++;
      cursor = new Date(cursor.getTime() - 86400000);
    } else {
      break;
    }
  }

  return { maxStreak, currentStreak };
};

const extractGitHubProfileHtml = (html, username) => {
  const $ = cheerio.load(html);
  const realBadges = [];
  $('[data-hovercard-type="achievement"] img').each((_, el) => {
    const src = $(el).attr('src') || '';
    const alt = ($(el).attr('alt') || 'Achievement').replace(/^Achievement: /, '');
    if (src && !realBadges.find(b => b.imageUrl === src)) {
      realBadges.push({
        id: alt.toLowerCase().replace(/[^a-z0-9]/g, '-'),
        name: alt,
        imageUrl: src,
        icon: '🏅',
        color: '#238636',
        type: 'achievement'
      });
    }
  });

  const pinnedRepos = [];
  $('.pinned-item-list-item').each((_, el) => {
    const name = $(el).find('span.repo').first().text().trim();
    const href = $(el).find('a[href]').first().attr('href') || '';
    const desc = $(el).find('.pinned-item-desc').first().text().trim();
    const langName = $(el).find('[itemprop="programmingLanguage"]').first().text().trim();
    const langColor = $(el).find('.repo-language-color').first().attr('style')?.match(/background-color:\s*([^;]+)/i)?.[1]?.trim() || '#64748b';
    const starText = $(el).find(`a[href*="/stargazers"]`).first().text().trim();
    if (name) {
      pinnedRepos.push({
        name,
        description: desc,
        url: href.startsWith('http') ? href : `https://github.com${href}`,
        stargazerCount: parseCompactCount(starText),
        primaryLanguage: langName ? { name: langName, color: langColor } : null
      });
    }
  });

  const publicRepos = parseCompactCount(
    $('a[href*="tab=repositories"] .Counter, [data-tab-item="repositories"] .Counter').first().text()
  );
  const followers = parseCompactCount(
    $('a[href*="tab=followers"] span, a[href$="/followers"] span').first().text()
  );
  const following = parseCompactCount(
    $('a[href*="tab=following"] span, a[href$="/following"] span').first().text()
  );
  const starsCounter = parseCompactCount(
    $('a[href*="tab=stars"] .Counter').first().text()
  );
  const orgs = [];
  $('[data-hovercard-type="organization"] img').each((_, el) => {
    const login = ($(el).attr('alt') || '').replace(/^@/, '').trim();
    const avatarUrl = $(el).attr('src') || '';
    if (login && !orgs.find(o => o.login === login)) {
      orgs.push({ login, avatarUrl });
    }
  });

  return {
    publicRepos,
    followers,
    following,
    stars: starsCounter,
    realBadges,
    pinnedRepos,
    organizations: orgs,
    url: `https://github.com/${username}`
  };
};

const fetchGitHubContributionsHtml = async (username) => {
  try {
    const res = await axios.get(`https://github.com/users/${encodeURIComponent(username)}/contributions`, {
      headers: { 'User-Agent': BROWSER_UA },
      timeout: 10000
    });
    const $ = cheerio.load(res.data);
    const headingText = $('#js-contribution-activity-description, h2.f4, h2').first().text().replace(/\s+/g, ' ').trim();
    const headingMatch = headingText.match(/([\d,]+)\s+contribution/i);
    let totalContributions = headingMatch ? parseCompactCount(headingMatch[1]) : 0;

    const LEVEL_ESTIMATE = { 0: 0, 1: 1, 2: 4, 3: 8, 4: 12 };
    const points = [];
    let countedTotal = 0;

    $('td.ContributionCalendar-day, [data-date][data-level]').each((_, el) => {
      const date = $(el).attr('data-date');
      const level = parseInt($(el).attr('data-level') || '0', 10);
      if (!date || level <= 0) return;

      const id = $(el).attr('id');
      const tipText = id ? $(`tool-tip[for="${id}"]`).text().trim() : '';
      const tipMatch = tipText.match(/([\d,]+)\s+contribution/i);
      const count = tipMatch ? parseCompactCount(tipMatch[1]) : (LEVEL_ESTIMATE[level] || 1);

      if (count > 0) {
        points.push({ date, count });
        countedTotal += count;
      }
    });

    if (!totalContributions && countedTotal > 0) {
      totalContributions = countedTotal;
    }

    const { maxStreak, currentStreak } = computeHeatmapStreaks(points);
    return { totalContributions, heatmap: { points, maxStreak, currentStreak } };
  } catch (err) {
    return { totalContributions: 0, heatmap: { points: [], maxStreak: 0, currentStreak: 0 } };
  }
};

const fetchGitHubStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const token = process.env.GITHUB_TOKEN ? process.env.GITHUB_TOKEN.replace(/\s+/g, '') : '';
    const graphqlHeaders = { 'User-Agent': BROWSER_UA };
    if (token) {
      graphqlHeaders['Authorization'] = `bearer ${token}`;
    }

    const query = `
      query($login: String!) {
        user(login: $login) {
          createdAt
          url
          repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
            nodes {
              stargazerCount
              languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
                edges { size node { name color } }
              }
            }
          }
          pinnedItems(first: 6, types: REPOSITORY) {
            nodes {
              ... on Repository {
                name
                description
                url
                stargazerCount
                primaryLanguage { name color }
              }
            }
          }
          organizations(first: 10) {
            nodes { login avatarUrl }
          }
          gists { totalCount }
          sponsorshipsAsMaintainer(first: 1) { totalCount }
          pullRequests(first: 1) { totalCount }
          issues(first: 1) { totalCount }
          contributionsCollection {
            contributionCalendar {
              totalContributions
              weeks { contributionDays { date contributionCount color } }
            }
          }
          followers { totalCount }
          following { totalCount }
        }
      }
    `;

    const [graphqlRes, htmlRes] = await Promise.allSettled([
      token
        ? axios.post('https://api.github.com/graphql', { query, variables: { login: username } }, { headers: graphqlHeaders, timeout: 10000 })
        : Promise.reject(new Error('No GITHUB_TOKEN configured')),
      axios.get(`https://github.com/${encodeURIComponent(username)}`, { headers: { 'User-Agent': BROWSER_UA }, timeout: 10000 })
    ]);

    const htmlParsed = htmlRes.status === 'fulfilled'
      ? extractGitHubProfileHtml(htmlRes.value.data, username)
      : { publicRepos: 0, followers: 0, following: 0, stars: 0, realBadges: [], pinnedRepos: [], organizations: [], url: `https://github.com/${username}` };

    const graphqlUser = graphqlRes.status === 'fulfilled' ? graphqlRes.value?.data?.data?.user : null;

    if (!graphqlUser) {
      // Fallback Tier 2: GitHub REST API (retrying without token if a stale GITHUB_TOKEN causes 401)
      let restUser = null;
      let restRepos = [];
      const fetchRestProfile = async (useToken) => {
        const restHeaders = { 'User-Agent': BROWSER_UA };
        if (useToken && token) {
          restHeaders['Authorization'] = `token ${token}`;
        }
        const userRes = await axios.get(`https://api.github.com/users/${encodeURIComponent(username)}`, {
          headers: restHeaders,
          timeout: 10000
        });
        const reposRes = await axios.get(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed`, {
          headers: restHeaders,
          timeout: 10000
        }).catch(() => ({ data: [] }));
        return { user: userRes.data, repos: Array.isArray(reposRes.data) ? reposRes.data : [] };
      };

      try {
        const restData = await fetchRestProfile(Boolean(token));
        restUser = restData.user;
        restRepos = restData.repos;
      } catch (restErr) {
        if (restErr.response?.status === 401 && token) {
          try {
            const unauthData = await fetchRestProfile(false);
            restUser = unauthData.user;
            restRepos = unauthData.repos;
          } catch (unauthErr) {
            // Fall through to HTML fallback unless genuine 404
            if (unauthErr.response?.status === 404 && htmlRes.status !== 'fulfilled') {
              return null;
            }
          }
        } else if (restErr.response?.status === 404 && htmlRes.status !== 'fulfilled') {
          return null;
        }
      }

      // If neither REST nor HTML succeeded, the user does not exist or GitHub is unreachable
      if (!restUser && htmlRes.status !== 'fulfilled') {
        return null;
      }

      const contribFallback = await fetchGitHubContributionsHtml(username);

      const repoStars = restRepos
        .filter(r => !r.fork)
        .reduce((acc, r) => acc + (r.stargazers_count || 0), 0);

      const langCounts = {};
      restRepos.filter(r => !r.fork && r.language).forEach(r => {
        langCounts[r.language] = (langCounts[r.language] || 0) + 1;
      });
      if (Object.keys(langCounts).length === 0 && Array.isArray(htmlParsed.pinnedRepos)) {
        htmlParsed.pinnedRepos.forEach(repo => {
          if (repo.primaryLanguage?.name) {
            langCounts[repo.primaryLanguage.name] = (langCounts[repo.primaryLanguage.name] || 0) + 1;
          }
        });
      }
      const totalLangRepos = Object.values(langCounts).reduce((a, b) => a + b, 0);
      const usedLangColors = new Set();
      const pinnedLangColorMap = new Map(
        (htmlParsed.pinnedRepos || [])
          .filter(r => r.primaryLanguage?.name && r.primaryLanguage?.color)
          .map(r => [r.primaryLanguage.name, r.primaryLanguage.color])
      );
      const restLanguages = Object.entries(langCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, size]) => ({
          name,
          size,
          color: pickLanguageColor(name, pinnedLangColorMap.get(name), usedLangColors),
          percentage: totalLangRepos > 0 ? ((size / totalLangRepos) * 100).toFixed(1) : '0.0'
        }));

      return {
        publicRepos: restUser?.public_repos ?? htmlParsed.publicRepos ?? 0,
        followers: restUser?.followers ?? htmlParsed.followers ?? 0,
        following: restUser?.following ?? htmlParsed.following ?? 0,
        stars: repoStars || htmlParsed.stars || 0,
        pullRequests: 0,
        issues: 0,
        totalContributions: contribFallback.totalContributions || 0,
        languages: restLanguages,
        heatmap: contribFallback.heatmap,
        createdAt: restUser?.created_at || null,
        url: restUser?.html_url || htmlParsed.url,
        badges: htmlParsed.realBadges,
        pinnedRepos: htmlParsed.pinnedRepos,
        organizations: htmlParsed.organizations,
        gists: restUser?.public_gists || 0,
        sponsorships: 0
      };
    }

    const data = graphqlUser;

    // Process languages
    const langSize = {};
    const langColor = {};
    let totalSize = 0;

    data.repositories.nodes.forEach(repo => {
      repo.languages.edges.forEach(edge => {
        langSize[edge.node.name] = (langSize[edge.node.name] || 0) + edge.size;
        langColor[edge.node.name] = edge.node.color;
        totalSize += edge.size;
      });
    });

    const usedGraphqlColors = new Set();
    const languages = Object.entries(langSize)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, size]) => ({
        name,
        size,
        color: pickLanguageColor(name, langColor[name], usedGraphqlColors),
        percentage: totalSize > 0 ? ((size / totalSize) * 100).toFixed(1) : '0.0'
      }));

    const stars = data.repositories.nodes.reduce((acc, r) => acc + r.stargazerCount, 0);
    const heatmapPoints = [];
    let maxStreak = 0, currentStreak = 0, tempStreak = 0;
    const today = new Date().toISOString().split('T')[0];

    data.contributionsCollection.contributionCalendar.weeks.forEach(w => {
      w.contributionDays.forEach(d => {
        if (d.contributionCount > 0) {
          heatmapPoints.push({ date: d.date, count: d.contributionCount });
          tempStreak++;
          maxStreak = Math.max(maxStreak, tempStreak);
          if (d.date === today) currentStreak = tempStreak;
        } else {
          if (d.date !== today || tempStreak > 0) {
            if (d.date < today) currentStreak = tempStreak; // Last known streak before today
            tempStreak = 0;
          }
        }
      });
    });

    return {
      followers: data.followers.totalCount,
      following: data.following.totalCount,
      publicRepos: data.repositories.nodes.length,
      stars,
      pullRequests: data.pullRequests.totalCount,
      issues: data.issues.totalCount,
      totalContributions: data.contributionsCollection.contributionCalendar.totalContributions,
      languages,
      heatmap: { points: heatmapPoints, maxStreak, currentStreak },
      createdAt: data.createdAt,
      url: data.url,
      badges: htmlParsed.realBadges,
      pinnedRepos: data.pinnedItems?.nodes || htmlParsed.pinnedRepos || [],
      organizations: data.organizations?.nodes || htmlParsed.organizations || [],
      gists: data.gists?.totalCount || 0,
      sponsorships: data.sponsorshipsAsMaintainer?.totalCount || 0
    };
  } catch (error) {
    console.error(`GitHub fetch failed for ${username}:`, error.message);
    return null;
  }
};

const fetchLeetCodeStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const lcHeaders = {
      'Content-Type': 'application/json',
      Origin: 'https://leetcode.com',
      Referer: 'https://leetcode.com/',
      'User-Agent': BROWSER_UA,
    };

    const profileQuery = `
      query getUserProfile($username: String!) {
        matchedUser(username: $username) {
          submitStats: submitStatsGlobal { acSubmissionNum { difficulty count submissions } }
          profile { ranking reputation starRating }
          userCalendar { submissionCalendar }
          badges { id name displayName icon creationDate medal { slug config { iconGif iconGifBackground } } }
          activeBadge { id displayName icon creationDate }
          tagProblemCounts {
            advanced { tagName problemsSolved }
            intermediate { tagName problemsSolved }
            fundamental { tagName problemsSolved }
          }
        }
        userContestRanking(username: $username) {
          rating
          globalRanking
          totalParticipants
          topPercentage
          attendedContestsCount
        }
        userContestRankingHistory(username: $username) {
          attended
          rating
          ranking
          trendDirection
          contest { title startTime }
        }
      }
    `;

    const contestQuery = `
      query getUserContest($username: String!) {
        userContestRanking(username: $username) {
          rating
          globalRanking
          totalParticipants
          topPercentage
          attendedContestsCount
        }
        userContestRankingHistory(username: $username) {
          attended
          rating
          ranking
          trendDirection
          contest { title startTime }
        }
      }
    `;

    const profileRes = await axios.post(
      'https://leetcode.com/graphql',
      { query: profileQuery, variables: { username } },
      { headers: lcHeaders, timeout: 10000 }
    );

    const payloadData = profileRes.data?.data || {};
    const user = payloadData.matchedUser;
    if (!user) return null;

    // If contest fields were omitted or errored in combined query, retry standalone contest query once
    let hasContestField =
      payloadData.userContestRanking !== undefined ||
      Array.isArray(payloadData.userContestRankingHistory);
    let contestRanking = payloadData.userContestRanking ?? null;
    let rawHistory = payloadData.userContestRankingHistory;

    if (!hasContestField) {
      try {
        const retryRes = await axios.post(
          'https://leetcode.com/graphql',
          { query: contestQuery, variables: { username } },
          { headers: lcHeaders, timeout: 10000 }
        );
        const retryData = retryRes.data?.data;
        if (retryData) {
          hasContestField =
            retryData.userContestRanking !== undefined ||
            Array.isArray(retryData.userContestRankingHistory);
          contestRanking = retryData.userContestRanking ?? null;
          rawHistory = retryData.userContestRankingHistory;
        }
      } catch (contestErr) {
        console.warn(`LeetCode contest fetch fallback failed for ${username}: ${contestErr.message}`);
      }
    }

    const acNums = user.submitStats?.acSubmissionNum || [];
    const totalSolved  = acNums.find(d => d.difficulty === 'All')?.count || 0;
    const easySolved   = acNums.find(d => d.difficulty === 'Easy')?.count || 0;
    const mediumSolved = acNums.find(d => d.difficulty === 'Medium')?.count || 0;
    const hardSolved   = acNums.find(d => d.difficulty === 'Hard')?.count || 0;

    const badges = (user.badges || []).map(b => {
      let imageUrl = null;
      if (b.medal?.config?.iconGif) imageUrl = b.medal.config.iconGif.startsWith('http') ? b.medal.config.iconGif : `https://leetcode.com${b.medal.config.iconGif}`;
      else if (b.icon) imageUrl = b.icon.startsWith('http') ? b.icon : `https://leetcode.com${b.icon}`;
      return { id: b.id, name: b.displayName || b.name, imageUrl, icon: '🏅', color: '#f59e0b', earnedAt: b.creationDate, type: 'real' };
    });

    const ci = contestRanking;

    let topics = [];
    if (user.tagProblemCounts) {
      const { advanced = [], intermediate = [], fundamental = [] } = user.tagProblemCounts;
      topics = [...advanced, ...intermediate, ...fundamental]
        .map(t => ({ name: t.tagName, solved: t.problemsSolved }))
        .sort((a, b) => b.solved - a.solved);
    }

    const historyArr = Array.isArray(rawHistory) ? rawHistory : [];
    const ratingHistory = historyArr.filter(c => c && c.rating && c.attended !== false);
    const derivedRating = ci?.rating ?? (ratingHistory.length > 0 ? ratingHistory[ratingHistory.length - 1].rating : null);

    let parsedCalendar = null;
    if (user.userCalendar?.submissionCalendar) {
      try {
        parsedCalendar = JSON.parse(user.userCalendar.submissionCalendar);
      } catch (e) {
        parsedCalendar = null;
      }
    }

    return {
      totalSolved,
      easySolved,
      mediumSolved,
      hardSolved,
      ranking: user.profile?.ranking || null,
      reputation: user.profile?.reputation || 0,
      calendar: parsedCalendar,
      url: `https://leetcode.com/${username}`,
      badges,
      activeBadge: user.activeBadge || null,
      contestFetched: hasContestField,
      contestRating: derivedRating,
      contestGlobalRanking: ci?.globalRanking || null,
      contestTotalParticipants: ci?.totalParticipants || null,
      contestTopPercentage: ci?.topPercentage ?? null,
      attendedContestsCount: ci?.attendedContestsCount ?? ratingHistory.length,
      ratingHistory,
      topics,
    };
  } catch (error) {
    console.error(`LeetCode fetch failed for ${username}:`, error.message);
    return null;
  }
};

const fetchHackerRankStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const headers = { 'User-Agent': BROWSER_UA };
    
    // Fetch profile and badges concurrently
    const [profileRes, badgesRes, certsRes] = await Promise.allSettled([
      axios.get(`https://www.hackerrank.com/rest/contests/master/hackers/${username}/profile`, { headers }),
      axios.get(`https://www.hackerrank.com/rest/hackers/${username}/badges`, { headers }),
      axios.get(`https://www.hackerrank.com/rest/hackers/${username}/certificates`, { headers })
    ]);
    
    if (profileRes.status !== 'fulfilled') return null;
    const model = profileRes.value.data.model;
    
    const badges = [];
    
    // 1. Level badge (overall)
    if (model.level >= 1) {
      badges.push({ 
        id: 'hr-lvl', 
        name: `Level ${model.level} Hacker`, 
        icon: '⭐', 
        stars: Math.min(model.level, 5), 
        color: '#10b981', 
        type: 'real' 
      });
    }

    // 2. Domain badges (Problem Solving, C++, etc)
    if (badgesRes.status === 'fulfilled' && badgesRes.value.data?.models) {
      const badgeColors = ['#94a3b8', '#cd7f32', '#94a3b8', '#fbbf24', '#f97316', '#ef4444', '#8b5cf6'];
      badgesRes.value.data.models.forEach(b => {
        if (b.stars > 0) {
          badges.push({
            id: `hr-${b.badge_type}`,
            name: b.badge_name,
            icon: '🏅',
            stars: b.stars,
            color: badgeColors[Math.min(b.stars, 6)] || '#10b981',
            type: 'real'
          });
        }
      });
    }

    // 3. Certificates
    const certificates = [];
    if (certsRes.status === 'fulfilled' && certsRes.value.data?.data) {
      certsRes.value.data.data.forEach(c => {
        if (c.status === 'passed' && c.attributes) {
          certificates.push({
            id: c.id,
            name: c.attributes.certificate?.name || 'HackerRank Certificate',
            kind: c.attributes.certificate?.kind,
            url: `https://www.hackerrank.com/certificates/${c.attributes.certificate_id}`,
            date: c.attributes.completed_at
          });
        }
      });
    }

    return { 
      name: model.name, 
      level: model.level, 
      followers: model.followers_count || 0, 
      badgesCount: badges.length, 
      url: `https://www.hackerrank.com/profile/${username}`, 
      badges,
      certificates
    };
  } catch (error) {
    console.warn(`HackerRank fetch failed for ${username}: ${error.message}`);
    return null;
  }
};

const fetchGFGStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    let codingScore = 0;
    let monthlyScore = 0;
    let problemsSolved = 0;
    let currentStreak = 0;
    let longestStreak = 0;
    let potdStreak = 0;
    let instituteRank = null;
    let instituteName = null;
    let articlesPublished = 0;
    let loaded = false;

    // 1. Primary official GFG profile JSON endpoint
    try {
      const apiRes = await axios.get(
        `https://authapi.geeksforgeeks.org/api-get/user-profile-info/?handle=${encodeURIComponent(username)}`,
        { headers: { 'User-Agent': BROWSER_UA }, timeout: 10000 }
      );
      const info = apiRes.data?.data;
      if (info && typeof info === 'object') {
        loaded = true;
        codingScore = Number(info.score) || 0;
        monthlyScore = Number(info.monthly_score) || 0;
        problemsSolved = Number(info.total_problems_solved) || 0;
        currentStreak = Number(info.pod_solved_current_streak) || 0;
        longestStreak = Number(info.pod_solved_longest_streak) || 0;
        potdStreak = currentStreak;
        instituteRank = info.institute_rank ? String(info.institute_rank).trim() : null;
        instituteName = info.institute_name || info.organization_name || null;
        articlesPublished = Number(info.total_articles_published) || 0;
      }
    } catch (apiErr) {
      // Fall back to HTML scrape if authapi rejects this handle
    }

    // 2. HTML fallback if primary API did not return profile info
    if (!loaded) {
      const htmlRes = await axios.get(`https://www.geeksforgeeks.org/user/${encodeURIComponent(username)}/`, {
        headers: { 'User-Agent': BROWSER_UA },
        timeout: 10000
      });
      const html = htmlRes.data;
      try {
        const $ = cheerio.load(html);
        const nextDataJson = $('#__NEXT_DATA__').html();
        if (nextDataJson) {
          const nextData = JSON.parse(nextDataJson);
          const userInfo = nextData?.props?.pageProps?.userInfo || {};
          codingScore = userInfo.score || parseInt(userInfo.overall_coding_score || '0', 10);
          problemsSolved = userInfo.total_problems_solved || parseInt(userInfo.solved_problems || '0', 10);
          currentStreak = userInfo.pod_active_days || userInfo.current_streak || 0;
          potdStreak = userInfo.pod_active_days || 0;
          instituteRank = userInfo.institute_rank || null;
          instituteName = userInfo.institute_name || null;
          loaded = Boolean(codingScore || problemsSolved || Object.keys(userInfo).length > 0);
        }
      } catch (err) {
        // Fallback to regex below
      }

      if (!loaded) {
        const scoreMatch = html.match(/score\\":(\d+)/i) || html.match(/overall_coding_score.*?(\d+)/i);
        const solvedMatch = html.match(/total_problems_solved\\":(\d+)/i) || html.match(/solved_problems.*?(\d+)/i);
        codingScore = scoreMatch ? parseInt(scoreMatch[1], 10) : 0;
        problemsSolved = solvedMatch ? parseInt(solvedMatch[1], 10) : 0;
        if (!codingScore && !problemsSolved && !html.includes(username)) {
          throw new Error('Stats not found');
        }
      }
    }

    const badges = [];
    return {
      codingScore,
      monthlyScore,
      problemsSolved,
      currentStreak,
      longestStreak,
      potdStreak,
      instituteRank,
      instituteName,
      articlesPublished,
      url: `https://www.geeksforgeeks.org/user/${username}/`,
      badges
    };
  } catch (error) {
    console.warn(`GFG fetch failed for ${username}: ${error.message}`);
    return null;
  }
};

const fetchCodechefStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const response = await axios.get(`https://www.codechef.com/users/${encodeURIComponent(username)}`, {
      headers: { 'User-Agent': BROWSER_UA },
      timeout: 10000
    });
    const html = response.data;
    const $ = cheerio.load(html);
    const rating = parseInt($('.rating-number').first().text(), 10);
    if (isNaN(rating)) throw new Error('Rating not found');

    const highestMatch = $('.rating-header small').text().match(/Highest Rating\s*(\d+)/i);
    const highestRating = highestMatch ? parseInt(highestMatch[1], 10) : null;

    const starsStr = $('.rating-star').text();
    const stars = (starsStr.match(/★/g) || []).length || 1;

    let problemsSolved = 0;
    let contestCount = 0;
    $('section.rating-data-section h3, .problems-solved h3').each((_, el) => {
      const txt = $(el).text().trim();
      const solvedMatch = txt.match(/Total Problems Solved:\s*(\d+)/i);
      if (solvedMatch) problemsSolved = parseInt(solvedMatch[1], 10);
      const contestMatch = txt.match(/Contests\s*\((\d+)\)/i);
      if (contestMatch) contestCount = parseInt(contestMatch[1], 10);
    });

    let ratingHistory = [];
    const ratingArrMatch = html.match(/var all_rating\s*=\s*(\[[\s\S]*?\]);/);
    if (ratingArrMatch) {
      try {
        const parsedRatings = JSON.parse(ratingArrMatch[1]);
        if (Array.isArray(parsedRatings)) {
          ratingHistory = parsedRatings
            .filter(item => item && item.rating != null)
            .map(item => ({
              contestName: item.name || item.code || 'Contest',
              rating: Number(item.rating),
              rank: item.rank ? Number(item.rank) : null,
              endDate: item.end_date || null,
            }));
          if (!contestCount) contestCount = ratingHistory.length;
        }
      } catch (parseErr) {
        // Ignore malformed inline script JSON
      }
    }

    let division = 4;
    if (rating >= 1400) division = 3;
    if (rating >= 1600) division = 2;
    if (rating >= 1800) division = 1;
    const starBadgeColors = ['#92400e', '#94a3b8', '#fbbf24', '#f97316', '#ef4444', '#8b5cf6', '#06b6d4'];
    const divColors = { 1: '#ef4444', 2: '#f97316', 3: '#f59e0b', 4: '#22c55e' };
    const badges = [];
    badges.push({ id: `cc-${stars}star`, name: `${stars}★ Rated`, icon: '⭐'.repeat(Math.min(stars, 5)),
      imageUrl: `https://cdn.codechef.com/sites/all/themes/abessive/images/user/${stars}star.svg`,
      color: starBadgeColors[stars - 1] || '#f59e0b', type: 'real' });
    badges.push({ id: `cc-div${division}`, name: `Division ${division}`, icon: '🏅', color: divColors[division] });

    let globalRank = null;
    let countryRank = null;
    $('.rating-ranks ul.inline-list li, .rating-ranks-container ul.inline-list li').each((_, el) => {
      const text = $(el).text().toLowerCase();
      const rankVal = parseInt($(el).find('a strong').text().replace(/[^0-9]/g, ''), 10);
      if (!isNaN(rankVal)) {
        if (text.includes('global')) globalRank = rankVal;
        if (text.includes('country')) countryRank = rankVal;
      }
    });

    return {
      rating,
      highestRating,
      stars,
      division,
      problemsSolved,
      contestCount,
      globalRank,
      countryRank,
      ratingHistory,
      url: `https://www.codechef.com/users/${username}`,
      badges
    };
  } catch (error) {
    console.warn(`CodeChef scrape failed for ${username}: ${error.message}`);
    return null;
  }
};

const fetchCodeforcesStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const [infoRes, ratingRes, statusRes] = await Promise.allSettled([
      axios.get(`https://codeforces.com/api/user.info?handles=${username}`),
      axios.get(`https://codeforces.com/api/user.rating?handle=${username}`),
      axios.get(`https://codeforces.com/api/user.status?handle=${username}`)
    ]);
    if (infoRes.status !== 'fulfilled' || infoRes.value.data.status !== 'OK') return null;
    const user = infoRes.value.data.result[0];
    const rating = user.rating || 0;
    const maxRating = user.maxRating || 0;
    const rank = user.rank || 'newbie';
    const maxRank = user.maxRank || rank;
    const contribution = user.contribution || 0;
    const friendOfCount = user.friendOfCount || 0;

    const rankColors = { newbie:'#808080',pupil:'#008000',specialist:'#03a89e',expert:'#0000ff','candidate master':'#aa00aa',master:'#ff8c00','international master':'#ff8c00',grandmaster:'#ff0000','international grandmaster':'#ff0000','legendary grandmaster':'#ff0000' };
    const rankIcons  = { newbie:'🔰',pupil:'🌱',specialist:'💻',expert:'🧠','candidate master':'👑',master:'🔱','international master':'🏆',grandmaster:'⚡','international grandmaster':'🌟','legendary grandmaster':'💫' };
    const toTitle = s => s.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const color = rankColors[rank.toLowerCase()] || '#808080';
    const badges = [
      { id: `cf-rank-${rank.replace(/\s+/g,'-')}`, name: toTitle(rank), icon: rankIcons[rank.toLowerCase()]||'🎖️', color, type: 'rank' }
    ];
    if (maxRank && maxRank !== rank)
      badges.push({ id: `cf-peak-${maxRank.replace(/\s+/g,'-')}`, name: `Peak: ${toTitle(maxRank)}`, icon: rankIcons[maxRank.toLowerCase()]||'📈', color: rankColors[maxRank.toLowerCase()]||'#f59e0b', type: 'peak' });
    
    let ratingHistory = [];
    let contestCount = 0;
    if (ratingRes.status === 'fulfilled' && Array.isArray(ratingRes.value?.data?.result)) {
      ratingHistory = ratingRes.value.data.result;
      contestCount = ratingHistory.length;
    }

    let problemsSolved = 0;
    if (statusRes.status === 'fulfilled' && Array.isArray(statusRes.value?.data?.result)) {
      const solvedProblems = new Set();
      statusRes.value.data.result.forEach(submission => {
        if (submission.verdict === 'OK' && submission.problem && submission.problem.name) {
          solvedProblems.add(submission.problem.name);
        }
      });
      problemsSolved = solvedProblems.size;
    }

    return { 
      rating, maxRating, rank, maxRank, contestCount, 
      contribution, friendOfCount, problemsSolved, ratingHistory,
      url: `https://codeforces.com/profile/${username}`, badges 
    };
  } catch (error) {
    console.warn(`Codeforces fetch failed for ${username}: ${error.message}`);
    return null;
  }
};

const fetchDuolingoStats = async (rawUsername) => {
  const username = cleanUsername(rawUsername);
  if (!username) return null;
  try {
    const userAgentHeader = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' };
    const response = await axios.get(`https://www.duolingo.com/2017-06-30/users?username=${username}`, {
      headers: userAgentHeader
    });
    if (!response.data || !response.data.users || response.data.users.length === 0) return null;
    
    const details = response.data.users[0];
    const totalXp = details.totalXp || 0;
    const streak = details.streak || 0;
    const courses = details.courses || [];
    const hasPlus = Boolean(details.hasPlus);
    const creationDate = details.creationDate || null;
    const bio = details.bio || null;
    const location = details.location || null;
    const streakData = details.streakData || {};
    
    // Create badges for active courses
    const activeCourses = courses.filter(c => c.xp > 0).sort((a, b) => b.xp - a.xp).slice(0, 3);
    const badges = activeCourses.map(course => ({
      id: `duo-lang-${course.title.toLowerCase().replace(/\s+/g, '-')}`,
      name: course.title,
      icon: '🌍',
      color: '#58cc02',
      type: 'language'
    }));

    return { 
      totalXp, 
      streak, 
      courses,
      hasPlus,
      creationDate,
      bio,
      location,
      streakData,
      url: `https://www.duolingo.com/profile/${username}`,
      badges
    };
  } catch (error) {
    console.warn(`Duolingo fetch failed for ${username}: ${error.message}`);
    return null;
  }
};

module.exports = { cleanUsername, fetchGitHubStats, fetchLeetCodeStats, fetchHackerRankStats, fetchGFGStats, fetchCodechefStats, fetchCodeforcesStats, fetchDuolingoStats };
