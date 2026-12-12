import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import CareerBoard from './CareerBoard';
import { ConfirmProvider } from '../../contexts/ConfirmContext';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  delete: jest.fn(),
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'owner-1', name: 'Priya Nair', role: 'alumni' },
  }),
}));

jest.mock('../../components/opportunities/PostJobModal', () => () => null);

describe('CareerBoard Poster Attribution and Owner Deletion', () => {
  const sampleJobs = [
    {
      _id: 'job-1',
      title: 'Backend Engineer',
      company: 'Acme Corp',
      location: 'Bengaluru',
      jobType: 'full-time',
      isRemote: false,
      skills: ['Node.js'],
      createdAt: '2026-12-01T10:00:00.000Z',
      postedBy: { _id: 'owner-1', name: 'Priya Nair', role: 'alumni' },
    },
    {
      _id: 'intern-1',
      title: 'Frontend Intern',
      company: 'Beta Labs',
      location: 'Remote',
      jobType: 'internship',
      isRemote: true,
      skills: ['React'],
      createdAt: '2026-12-02T10:00:00.000Z',
      postedBy: { _id: 'other-2', name: 'Rohan Das', role: 'alumni' },
    },
    {
      _id: 'ref-1',
      title: 'SDE I Referral',
      company: 'CloudScale',
      location: 'Hyderabad',
      jobType: 'referral',
      isRemote: false,
      skills: ['Go'],
      createdAt: '2026-12-03T10:00:00.000Z',
      postedBy: { _id: 'owner-1', name: 'Priya Nair', role: 'alumni' },
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: { jobs: sampleJobs } });
    api.delete.mockResolvedValue({ data: { message: 'Job deleted successfully' } });
  });

  test('displays poster on jobs, internships, and referrals, and deletes via ConfirmDialog', async () => {
    render(
      <MemoryRouter>
        <ConfirmProvider>
          <CareerBoard />
        </ConfirmProvider>
      </MemoryRouter>
    );

    // Jobs tab (default)
    await waitFor(() => {
      expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
    });
    expect(screen.getByText('Priya Nair')).toBeInTheDocument();
    expect(screen.getByText('Posted by you')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Backend Engineer' })).toBeInTheDocument();

    // Internships tab (posted by another user -> no Delete button)
    fireEvent.click(screen.getByRole('button', { name: 'internships' }));
    expect(screen.getByText('Frontend Intern')).toBeInTheDocument();
    expect(screen.getByText('Rohan Das')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Frontend Intern' })).toBeNull();

    // Referrals tab (posted by owner -> opens accessible ConfirmDialog before deleting)
    fireEvent.click(screen.getByRole('button', { name: 'referrals' }));
    expect(screen.getByText('SDE I Referral')).toBeInTheDocument();
    expect(screen.getByText('Priya Nair')).toBeInTheDocument();

    const deleteBtn = screen.getByRole('button', { name: 'Delete SDE I Referral' });
    fireEvent.click(deleteBtn);

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Delete Opportunity');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Opportunity' }));

    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith('/jobs/ref-1');
      expect(screen.queryByText('SDE I Referral')).toBeNull();
    });
  });
});
