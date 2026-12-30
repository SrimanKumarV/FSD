import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import GitHubIntegrationView from './GitHubIntegrationView';
import { workspaceApi } from '../services/workspaceApi';

jest.mock('../../../../contexts/ConfirmContext', () => ({
  useConfirm: () => jest.fn(async () => true)
}));

jest.mock('../services/workspaceApi', () => ({
  workspaceApi: {
    getGitHubStatus: jest.fn(),
    listProjectGitHubRepos: jest.fn(async () => ({ repositories: [] })),
    getProjectGitHubActivity: jest.fn(async () => ({ items: [], contributors: [] })),
    listGitHubRepos: jest.fn(async () => ({ repositories: [], hasMore: false }))
  }
}));

const renderView = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/project-collaboration/p/AC/github']}>
        <GitHubIntegrationView projectKey="AC" />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('GitHubIntegrationView status & oauthConfigured handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('shows Retry error instead of false "not enabled" warning when /api/github/status fails', async () => {
    workspaceApi.getGitHubStatus.mockRejectedValueOnce({
      response: { status: 503, data: { message: 'Service temporarily unavailable.' } }
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByText(/Service temporarily unavailable\./i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
    expect(screen.queryByText(/has not been enabled by your site administrator/i)).not.toBeInTheDocument();
  });

  test('shows "not enabled" warning and disables Connect GitHub only when backend explicitly returns oauthConfigured: false', async () => {
    workspaceApi.getGitHubStatus.mockResolvedValueOnce({
      oauthConfigured: false,
      connected: false
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByText(/has not been enabled by your site administrator/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Connect GitHub/i })).toBeDisabled();
  });

  test('enables Connect GitHub with no warning when backend returns oauthConfigured: true', async () => {
    workspaceApi.getGitHubStatus.mockResolvedValueOnce({
      oauthConfigured: true,
      connected: false
    });

    renderView();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Connect GitHub/i })).toBeEnabled();
    });
    expect(screen.queryByText(/has not been enabled by your site administrator/i)).not.toBeInTheDocument();
  });
});
