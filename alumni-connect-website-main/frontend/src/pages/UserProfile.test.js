import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import UserProfile from './UserProfile';
import { api } from '../utils/api';

jest.mock('../utils/api', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'viewer-1', name: 'Viewer User', role: 'student' },
  }),
}));

jest.mock('../contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'designcode-light',
    isDark: false,
  }),
}));

jest.mock('../components/BlockUserModal', () => () => null);

jest.mock('recharts', () => {
  const React = require('react');
  return {
    ResponsiveContainer: ({ children }) => <div data-testid="recharts-responsive">{children}</div>,
    RadarChart: ({ children }) => <div data-testid="radar-chart">{children}</div>,
    Radar: () => null,
    PolarGrid: ({ stroke }) => <div data-testid="polar-grid" data-stroke={stroke} />,
    PolarAngleAxis: () => null,
    PolarRadiusAxis: () => null,
    BarChart: ({ children }) => <div data-testid="bar-chart">{children}</div>,
    Bar: ({ children }) => <div>{children}</div>,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: ({ stroke }) => <div data-testid="cartesian-grid" data-stroke={stroke} />,
    Tooltip: ({ contentStyle }) => (
      <div
        data-testid="recharts-tooltip"
        data-bg={contentStyle?.background}
        data-color={contentStyle?.color}
      />
    ),
    Cell: () => null,
  };
});

describe('UserProfile Light Theme Compatibility & Posts Section', () => {
  const renderUserProfile = () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/users/target-1']}>
          <Routes>
            <Route path="/users/:id" element={<UserProfile />} />
            <Route path="/forum" element={<div>Forum Page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/users/target-1') {
        return Promise.resolve({
          data: {
            isBlockedByMe: false,
            user: {
              _id: 'target-1',
              name: 'Aarav Sharma',
              role: 'alumni',
              bio: 'Building distributed systems and mentoring students.',
              college: 'MIT',
              location: 'Bengaluru',
              skills: ['React', 'Node.js'],
              alumniInfo: {
                company: 'CloudScale',
                position: 'Staff Engineer',
                industry: 'Software',
              },
              socialLinks: {
                github: 'https://github.com/aarav',
              },
            },
          },
        });
      }
      if (url === '/users/viewer-1/connections') {
        return Promise.resolve({
          data: {
            followers: [],
            following: [{ _id: 'target-1', name: 'Aarav Sharma', role: 'alumni' }],
          },
        });
      }
      if (url === '/users/target-1/connections') {
        return Promise.resolve({
          data: {
            followers: [{ _id: 'f-1', name: 'Meera Nair', role: 'student' }],
            following: [{ _id: 'g-1', name: 'Kiran Rao', role: 'alumni' }],
          },
        });
      }
      if (url === '/dev-activity/public/target-1') {
        return Promise.resolve({
          data: {
            alumnexScore: 680,
            usernames: { github: { username: 'aarav' }, leetcode: { username: 'aarav_lc' } },
            stats: {
              github: { publicRepos: 24, followers: 18 },
              leetcode: { totalSolved: 150, easySolved: 60, mediumSolved: 70, hardSolved: 20, ranking: 42000 },
              hackerrank: { badgesCount: 4, level: 3 },
              gfg: { codingScore: 310, problemsSolved: 95 },
            },
          },
        });
      }
      if (url === '/projects/user/target-1') {
        return Promise.resolve({
          data: {
            projects: [
              {
                _id: 'proj-1',
                title: 'Alumni Connect Engine',
                description: 'Real-time mentorship matching platform.',
                tags: ['React', 'MongoDB'],
              },
            ],
          },
        });
      }
      if (url === '/forum') {
        return Promise.resolve({
          data: {
            posts: [
              {
                _id: 'post-1',
                title: 'How to prepare for system design interviews',
                content: 'Start with core trade-offs, caching, and partitioning fundamentals.',
                category: 'career_guidance',
                postType: 'resource',
                tags: ['architecture', 'interviews'],
                likes: ['u1', 'u2'],
                comments: [{ _id: 'c1' }],
                views: 42,
                createdAt: '2026-12-01T10:00:00.000Z',
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  test('renders About, Posts, DevPulse, Projects, and Network with light-theme surfaces', async () => {
    const { container } = renderUserProfile();

    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeInTheDocument();
    });

    // All 5 tabs visible including Posts
    expect(screen.getByRole('button', { name: 'About' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Posts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '⚡ DevPulse' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Network' })).toBeInTheDocument();

    // About tab shows bio, skills, work without dark inline overrides
    expect(screen.getByText('Bio')).toBeInTheDocument();
    expect(screen.getAllByText('Building distributed systems and mentoring students.').length).toBeGreaterThanOrEqual(1);
    const bioCard = screen.getByText('Bio').closest('div.rounded-2xl');
    expect(bioCard).toHaveClass('bg-white');
    expect(screen.getByText('Staff Engineer')).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();

    // Posts tab fetches author posts and renders in light theme card
    fireEvent.click(screen.getByRole('button', { name: 'Posts' }));
    await waitFor(() => {
      expect(screen.getByText('How to prepare for system design interviews')).toBeInTheDocument();
    });
    expect(screen.getByText('2 Likes')).toBeInTheDocument();
    expect(screen.getByText('1 Comments')).toBeInTheDocument();
    expect(screen.getByText('42 Views')).toBeInTheDocument();

    // DevPulse tab renders light SVG track, grids, and Recharts tooltip
    fireEvent.click(screen.getByRole('button', { name: '⚡ DevPulse' }));
    await waitFor(() => {
      expect(screen.getByText('GitHub Repos')).toBeInTheDocument();
    });
    expect(screen.getByTestId('polar-grid')).toHaveAttribute('data-stroke', '#cbd5e1');
    expect(screen.getByTestId('cartesian-grid')).toHaveAttribute('data-stroke', '#e2e8f0');
    expect(screen.getByTestId('recharts-tooltip')).toHaveAttribute('data-bg', '#ffffff');
    expect(screen.getByTestId('recharts-tooltip')).toHaveAttribute('data-color', '#0f172a');

    // Projects tab renders with light bg-white card and no #0f172a inline style
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    await waitFor(() => {
      expect(screen.getByText('Alumni Connect Engine')).toBeInTheDocument();
    });
    const projectCard = screen.getByText('Alumni Connect Engine').closest('div.rounded-2xl');
    expect(projectCard).toHaveClass('bg-white');
    expect(projectCard).not.toHaveStyle({ background: '#0f172a' });

    // Network tab renders Followers & Following with bg-white and no #0f172a inline style
    fireEvent.click(screen.getByRole('button', { name: 'Network' }));
    await waitFor(() => {
      expect(screen.getByText('Meera Nair')).toBeInTheDocument();
    });
    expect(screen.getByText('Kiran Rao')).toBeInTheDocument();
    const networkCard = screen.getByText('Followers (1)').closest('div.rounded-2xl');
    expect(networkCard).toHaveClass('bg-white');
    expect(networkCard).not.toHaveStyle({ background: '#0f172a' });

    // Ensure no dark-mode inline background leaked anywhere in UserProfile
    expect(container.innerHTML).not.toContain('linear-gradient(135deg,#0f172a,#1e293b)');
    expect(container.innerHTML).not.toContain('background: rgb(15, 23, 42)');
  });

  test('enforces follower-only posts for non-followers and private account guard', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/users/target-1') {
        return Promise.resolve({
          data: {
            isBlockedByMe: false,
            isPrivateRestricted: true,
            user: {
              _id: 'target-1',
              name: 'Priya Menon',
              role: 'alumni',
              isPrivate: true,
            },
          },
        });
      }
      if (url === '/users/viewer-1/connections') {
        return Promise.resolve({ data: { followers: [], following: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    const firstView = renderUserProfile();
    await waitFor(() => {
      expect(screen.getByText('This Account is Private')).toBeInTheDocument();
    });
    firstView.unmount();

    // Public account, non-follower: posts tab shows Followers Only notice
    api.get.mockImplementation((url) => {
      if (url === '/users/target-1') {
        return Promise.resolve({
          data: {
            isBlockedByMe: false,
            user: { _id: 'target-1', name: 'Aarav Sharma', role: 'alumni', isPrivate: false },
          },
        });
      }
      if (url === '/users/viewer-1/connections') {
        return Promise.resolve({ data: { followers: [], following: [] } });
      }
      if (url === '/users/target-1/connections') {
        return Promise.resolve({ data: { followers: [], following: [] } });
      }
      if (url === '/dev-activity/public/target-1') {
        return Promise.resolve({ data: null });
      }
      if (url === '/projects/user/target-1') {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: {} });
    });

    renderUserProfile();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Posts' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Posts' }));
    await waitFor(() => {
      expect(screen.getByText('Followers Only')).toBeInTheDocument();
    });
  });
});
