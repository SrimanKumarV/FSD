const axios = require('axios');
const { cleanUsername, fetchGitHubStats, fetchLeetCodeStats } = require('../utils/devStatsFetcher');

jest.mock('axios');

describe('DevStatsFetcher — GitHub Connectivity & Fallbacks', () => {
  const originalToken = process.env.GITHUB_TOKEN;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.GITHUB_TOKEN;
  });

  afterAll(() => {
    if (originalToken) process.env.GITHUB_TOKEN = originalToken;
    else delete process.env.GITHUB_TOKEN;
  });

  test('cleanUsername handles raw names, @mentions, full URLs, trailing slashes, and query strings', () => {
    expect(cleanUsername('octocat')).toBe('octocat');
    expect(cleanUsername('@octocat')).toBe('octocat');
    expect(cleanUsername('https://github.com/octocat')).toBe('octocat');
    expect(cleanUsername('https://github.com/octocat/')).toBe('octocat');
    expect(cleanUsername('https://github.com/octocat?tab=repositories')).toBe('octocat');
  });

  test('fetchGitHubStats falls back to unauthenticated REST if GITHUB_TOKEN returns 401', async () => {
    process.env.GITHUB_TOKEN = 'expired-invalid-token';

    axios.post.mockRejectedValueOnce(new Error('401 Bad credentials'));
    axios.get.mockImplementation((url, config) => {
      if (url === 'https://github.com/octocat') {
        return Promise.resolve({ status: 200, data: '<html><body></body></html>' });
      }
      if (url === 'https://api.github.com/users/octocat') {
        if (config?.headers?.Authorization) {
          const err = new Error('Bad credentials');
          err.response = { status: 401 };
          return Promise.reject(err);
        }
        return Promise.resolve({
          data: { public_repos: 12, followers: 50, following: 5, public_gists: 2, created_at: '2020-01-01', html_url: 'https://github.com/octocat' }
        });
      }
      if (url.includes('/repos?')) {
        return Promise.resolve({ data: [{ fork: false, stargazers_count: 15, language: 'JavaScript' }] });
      }
      if (url.includes('/contributions')) {
        return Promise.resolve({ data: '<h2>120 contributions in the last year</h2>' });
      }
      return Promise.reject(new Error('Unexpected URL'));
    });

    const stats = await fetchGitHubStats('octocat');
    expect(stats).not.toBeNull();
    expect(stats.publicRepos).toBe(12);
    expect(stats.followers).toBe(50);
    expect(stats.stars).toBe(15);
    expect(stats.totalContributions).toBe(120);
  });

  test('fetchGitHubStats falls back to public HTML + contributions scraping when REST API is rate-limited (403)', async () => {
    const profileHtml = `
      <html><body>
        <a href="/sriman?tab=repositories"><span class="Counter">18</span></a>
        <a href="/sriman?tab=followers"><span>42</span></a>
        <a href="/sriman?tab=following"><span>11</span></a>
        <a href="/sriman?tab=stars"><span class="Counter">9</span></a>
      </body></html>
    `;
    const contribHtml = `
      <div>
        <h2 id="js-contribution-activity-description">85 contributions in the last year</h2>
        <table><tbody>
          <td id="day-1" class="ContributionCalendar-day" data-date="2026-12-09" data-level="2"></td>
          <tool-tip for="day-1">4 contributions on December 9th.</tool-tip>
        </tbody></table>
      </div>
    `;

    axios.get.mockImplementation((url) => {
      if (url === 'https://github.com/sriman') {
        return Promise.resolve({ status: 200, data: profileHtml });
      }
      if (url.startsWith('https://api.github.com/users/sriman')) {
        const err = new Error('API rate limit exceeded');
        err.response = { status: 403 };
        return Promise.reject(err);
      }
      if (url === 'https://github.com/users/sriman/contributions') {
        return Promise.resolve({ status: 200, data: contribHtml });
      }
      return Promise.reject(new Error('Unexpected URL'));
    });

    const stats = await fetchGitHubStats('https://github.com/sriman/');
    expect(stats).not.toBeNull();
    expect(stats.publicRepos).toBe(18);
    expect(stats.followers).toBe(42);
    expect(stats.following).toBe(11);
    expect(stats.stars).toBe(9);
    expect(stats.totalContributions).toBe(85);
    expect(stats.heatmap.points).toEqual([{ date: '2026-12-09', count: 4 }]);
  });

  test('fetchGitHubStats returns null when profile returns 404 on both REST and HTML', async () => {
    axios.get.mockImplementation(() => {
      const err = new Error('Not Found');
      err.response = { status: 404 };
      return Promise.reject(err);
    });

    const stats = await fetchGitHubStats('nonexistent-gh-user-xyz');
    expect(stats).toBeNull();
  });

  test('fetchGitHubStats assigns distinct colors to different languages in REST fallback', async () => {
    axios.get.mockImplementation((url) => {
      if (url === 'https://github.com/polyglot') {
        return Promise.resolve({ status: 200, data: '<html><body></body></html>' });
      }
      if (url === 'https://api.github.com/users/polyglot') {
        return Promise.resolve({ data: { public_repos: 6, followers: 10, following: 2, created_at: '2020-01-01', html_url: 'https://github.com/polyglot' } });
      }
      if (url.includes('/repos?')) {
        return Promise.resolve({
          data: [
            { fork: false, stargazers_count: 5, language: 'JavaScript' },
            { fork: false, stargazers_count: 3, language: 'Python' },
            { fork: false, stargazers_count: 2, language: 'C++' },
            { fork: false, stargazers_count: 1, language: 'HTML' },
          ],
        });
      }
      if (url.includes('/contributions')) {
        return Promise.resolve({ data: '<h2>10 contributions in the last year</h2>' });
      }
      return Promise.reject(new Error('Unexpected URL'));
    });

    const stats = await fetchGitHubStats('polyglot');
    expect(stats.languages.length).toBe(4);
    const colors = stats.languages.map(l => l.color);
    expect(new Set(colors).size).toBe(4);
    expect(colors).not.toEqual(['#6366f1', '#6366f1', '#6366f1', '#6366f1']);
  });

  test('fetchLeetCodeStats splits profile and contest queries and retries contest fetch on transient failure', async () => {
    let contestCalls = 0;
    axios.post.mockImplementation((url, body) => {
      expect(url).toBe('https://leetcode.com/graphql');
      if (body.query.includes('getUserProfile')) {
        return Promise.resolve({
          data: {
            data: {
              matchedUser: {
                submitStats: {
                  acSubmissionNum: [
                    { difficulty: 'All', count: 120 },
                    { difficulty: 'Easy', count: 50 },
                    { difficulty: 'Medium', count: 55 },
                    { difficulty: 'Hard', count: 15 },
                  ],
                },
                profile: { ranking: 45000, reputation: 12 },
                userCalendar: { submissionCalendar: '{}' },
                badges: [],
                activeBadge: null,
                tagProblemCounts: { advanced: [], intermediate: [], fundamental: [] },
              },
            },
          },
        });
      }
      contestCalls++;
      if (contestCalls === 1) {
        return Promise.reject(new Error('Transient 502'));
      }
      return Promise.resolve({
        data: {
          data: {
            userContestRanking: {
              rating: 1742.5,
              globalRanking: 18420,
              totalParticipants: 500000,
              topPercentage: 3.8,
              attendedContestsCount: 6,
            },
            userContestRankingHistory: [
              { attended: false, rating: 1500, contest: { title: 'Skipped', startTime: 1 } },
              { attended: true, rating: 1742.5, ranking: 900, trendDirection: 'UP', contest: { title: 'Weekly Contest 420', startTime: 2 } },
            ],
          },
        },
      });
    });

    const stats = await fetchLeetCodeStats('coder123');
    expect(contestCalls).toBe(2);
    expect(stats).not.toBeNull();
    expect(stats.contestRating).toBe(1742.5);
    expect(stats.contestGlobalRanking).toBe(18420);
    expect(stats.contestTopPercentage).toBe(3.8);
    expect(stats.attendedContestsCount).toBe(6);
    expect(stats.ratingHistory).toHaveLength(1);
    expect(stats.ratingHistory[0].contest.title).toBe('Weekly Contest 420');
  });
});
