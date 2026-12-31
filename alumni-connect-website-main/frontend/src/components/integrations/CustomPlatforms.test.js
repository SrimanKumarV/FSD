import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';
import AddCustomPlatformModal from './AddCustomPlatformModal';
import LogCustomActivityModal from './LogCustomActivityModal';
import CustomPlatformCard from './CustomPlatformCard';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn()
  }
}));

describe('Custom Platform ("Others") Frontend Components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('AddCustomPlatformModal validates inputs inline and submits POST /integrations/custom', async () => {
    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: {
        integration: {
          _id: 'cust-1',
          platformName: 'Codeberg',
          connectorType: 'og_profile',
          syncStatus: 'active'
        }
      }
    });

    render(<AddCustomPlatformModal isOpen={true} onClose={onClose} onSuccess={onSuccess} />);

    // Inline validation when empty
    fireEvent.click(screen.getByRole('button', { name: /connect platform/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/platform name is required/i);
    expect(postSpy).not.toHaveBeenCalled();

    // Valid submission
    fireEvent.change(screen.getByLabelText(/platform name/i), { target: { value: 'Codeberg' } });
    fireEvent.change(screen.getByLabelText(/profile or feed url/i), { target: { value: 'https://codeberg.org/aarav' } });
    fireEvent.click(screen.getByRole('button', { name: /connect platform/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/integrations/custom', {
        platformName: 'Codeberg',
        profileUrl: 'https://codeberg.org/aarav',
        allowManualFallback: true
      });
      expect(toast.success).toHaveBeenCalled();
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
    postSpy.mockRestore();
  });

  test('LogCustomActivityModal posts manual activity log to /integrations/custom/:id/logs', async () => {
    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: { event: { _id: 'ev-1', title: 'Published Substack Post' } }
    });

    render(
      <LogCustomActivityModal
        integration={{ _id: 'cust-2', platformName: 'Substack', profileUrl: 'https://aarav.substack.com' }}
        isOpen={true}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    fireEvent.change(screen.getByLabelText(/activity title/i), { target: { value: 'Published Substack Post' } });
    fireEvent.click(screen.getByRole('button', { name: /save log/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/integrations/custom/cust-2/logs',
        expect.objectContaining({ title: 'Published Substack Post' })
      );
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
    postSpy.mockRestore();
  });

  test('CustomPlatformCard displays status pills and triggers Log Activity and Remove handlers', () => {
    const onLogActivity = jest.fn();
    const onDelete = jest.fn();

    const { rerender } = render(
      <CustomPlatformCard
        integration={{
          _id: 'c1',
          platformName: 'Substack',
          domain: 'substack.com',
          profileUrl: 'https://aarav.substack.com',
          connectorType: 'rss'
        }}
        onLogActivity={onLogActivity}
        onDelete={onDelete}
      />
    );
    expect(screen.getByText('RSS Sync')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /log activity/i }));
    expect(onLogActivity).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /remove substack/i }));
    expect(onDelete).toHaveBeenCalledTimes(1);

    rerender(
      <CustomPlatformCard
        integration={{
          _id: 'c2',
          platformName: 'Kaggle',
          domain: 'kaggle.com',
          profileUrl: 'https://www.kaggle.com/aarav',
          connectorType: 'manual'
        }}
      />
    );
    expect(screen.getByText('Self-Reported')).toBeInTheDocument();
  });
});
