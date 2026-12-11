const axios = require('axios');
const { cleanUsername, fetchGitHubStats } = require('../utils/devStatsFetcher');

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
});
