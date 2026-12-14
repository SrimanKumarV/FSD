import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import DevPulse from './DevPulse';
import { api } from '../utils/api';

jest.mock('../utils/api', () => ({
  api: {
    get: jest.fn(),
  },
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-1', name: 'Aarav', email: 'aarav@example.com', role: 'student' },
  }),
}));

jest.mock('../components/UserAvatar', () => ({ name }) => <div>{name}</div>);
jest.mock('../components/PlatformIcon', () => ({ platform }) => <span data-testid={`icon-${platform}`} />);
jest.mock('react-calendar-heatmap', () => () => <div data-testid="calendar-heatmap" />);

jest.mock('recharts', () => {
  const React = require('react');
  return {
    ResponsiveContainer: ({ height, children }) => (
      <div data-testid="recharts-container" data-height={height}>
        {children}
      </div>
    ),
    PieChart: ({ children }) => <div>{children}</div>,
    Pie: ({ children }) => <div>{children}</div>,
    Cell: () => null,
    Tooltip: () => null,
    RadarChart: ({ children }) => <div>{children}</div>,
    Radar: () => null,
    PolarGrid: () => null,
    PolarAngleAxis: () => null,
    PolarRadiusAxis: () => null,
    BarChart: ({ children }) => <div>{children}</div>,
    Bar: ({ children }) => <div>{children}</div>,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    LabelList: () => null,
    LineChart: ({ data, children }) => (
      <div data-testid="recharts-linechart" data-points={Array.isArray(data) ? data.length : 0}>
        {children}
      </div>
    ),
    Line: ({ dot }) => <div data-testid="recharts-line" data-has-dot={Boolean(dot)} />,
  };
});

describe('DevPulse Full Platform Rendering & LeetCode Contest Graph', () => {
  const renderDevPulse = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DevPulse />
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({
      data: {
        alumnexScore: 720,
        lastUpdated: '2026-12-11T10:00:00.000Z',
        usernames: {
          github: { username: 'aarav_gh' },
          leetcode: { username: 'aarav_lc' },
          gfg: { username: 'aarav_gfg' },
          codechef: { username: 'aarav_cc' },
          duolingo: { username: 'aarav_duo' },
        },
        stats: {
          github: {
            followers: 22,
            following: 14,
            publicRepos: 19,
            stars: 35,
            pullRequests: 11,
            issues: 4,
            gists: 3,
            sponsorships: 1,
            totalContributions: 340,
            createdAt: '2021-03-10T00:00:00.000Z',
            heatmap: { points: [{ date: '2026-12-10', count: 5 }], maxStreak: 12, currentStreak: 4 },
            languages: [
              { name: 'JavaScript', percentage: '50.0', color: '#6366f1' },
              { name: 'Python', percentage: '30.0', color: '#6366f1' },
              { name: 'C++', percentage: '20.0', color: '#6366f1' },
            ],
          },
          leetcode: {
            totalSolved: 210,
            easySolved: 90,
            mediumSolved: 95,
            hardSolved: 25,
            ranking: 32000,
            reputation: 18,
            contestRating: 1824.6,
            contestGlobalRanking: 14200,
            contestTotalParticipants: 650000,
            contestTopPercentage: 2.3,
            attendedContestsCount: 8,
            ratingHistory: [
              { attended: true, rating: 1690, ranking: 3400, contest: { title: 'Weekly Contest 418', startTime: 1730000000 } },
              { attended: true, rating: 1825, ranking: 1250, contest: { title: 'Weekly Contest 420', startTime: 1731200000 } },
            ],
            topics: [{ name: 'Dynamic Programming', solved: 42 }],
          },
          gfg: {
            codingScore: 760,
            monthlyScore: 95,
            problemsSolved: 180,
            currentStreak: 11,
            longestStreak: 30,
            instituteRank: '9',
            instituteName: 'MIT Tech',
            articlesPublished: 2,
          },
          codechef: {
            rating: 1765,
            highestRating: 1810,
            stars: 3,
            division: 2,
            problemsSolved: 140,
            contestCount: 15,
            globalRank: 6100,
            countryRank: 1250,
            ratingHistory: [{ contestName: 'Starters 130', rating: 1765, rank: 410 }],
          },
          duolingo: {
            totalXp: 14500,
            streak: 45,
            hasPlus: false,
            courses: [{ id: 'c1', title: 'Japanese', crowns: 18, xp: 9200 }],
          },
        },
      },
    });
  });

  test('renders distinct GitHub language colors, explicit-height LeetCode contest rating chart, and full info across linked platforms', async () => {
    renderDevPulse();

    await waitFor(() => {
      expect(screen.getByText("Aarav's Coding Profile")).toBeInTheDocument();
    });

    // GitHub tab: distinct colors override legacy uniform #6366f1 and secondary fields display
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    const jsBar = await screen.findByTitle(['Java', 'Script: 50.0%'].join(''));
    const pyBar = screen.getByTitle('Python: 30.0%');
    const cppBar = screen.getByTitle('C++: 20.0%');
    expect(jsBar.style.backgroundColor).not.toBe(pyBar.style.backgroundColor);
    expect(pyBar.style.backgroundColor).not.toBe(cppBar.style.backgroundColor);
    expect(screen.getByText('Following')).toBeInTheDocument();

    // LeetCode tab: Contest & Ratings metadata + explicit numeric chart height (280) + visible dots
    fireEvent.click(screen.getByRole('button', { name: 'LeetCode' }));
    await waitFor(() => {
      expect(screen.getByTestId('leetcode-rating-chart')).toBeInTheDocument();
    });
    expect(screen.getByText('Rating: 1825')).toBeInTheDocument();
    expect(screen.getByText('Attended: 8')).toBeInTheDocument();
    expect(screen.getByText(/Contest Rank: #14,200 \/ 6,?50,000/)).toBeInTheDocument();
    expect(screen.getByText('Top 2.3%')).toBeInTheDocument();
    expect(screen.getByText('Weekly Contest 420')).toBeInTheDocument();
    const lcChartContainer = screen.getByTestId('leetcode-rating-chart').querySelector('[data-testid="recharts-container"]');
    expect(lcChartContainer).toHaveAttribute('data-height', '280');
    expect(screen.getByTestId('recharts-line')).toHaveAttribute('data-has-dot', 'true');

    // GFG tab displays streaks, monthly score, articles, institute name
    fireEvent.click(screen.getByRole('button', { name: 'GeeksforGeeks' }));
    expect(await screen.findByText('MIT Tech')).toBeInTheDocument();
    expect(screen.getByText('11d')).toBeInTheDocument();

    // CodeChef tab displays problemsSolved, highest rating, contests attended, and rating chart
    fireEvent.click(screen.getByRole('button', { name: 'CodeChef' }));
    expect(await screen.findByText('140')).toBeInTheDocument();
    expect(screen.getByText('Contest Rating · Max 1810')).toBeInTheDocument();

    // Duolingo tab displays detailed language courses
    fireEvent.click(screen.getByRole('button', { name: 'Duolingo' }));
    expect(await screen.findByText(/9,?200 XP/)).toBeInTheDocument();
    expect(screen.getByText('Japanese')).toBeInTheDocument();
  });
});
