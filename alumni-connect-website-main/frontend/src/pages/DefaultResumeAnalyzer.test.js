import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DefaultResumeAnalyzer from './DefaultResumeAnalyzer';
import api from '../utils/api';

jest.mock('../utils/api', () => ({
  __esModule: true,
  default: { post: jest.fn() }
}));

jest.mock('../utils/notify', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    warning: jest.fn(),
    error: jest.fn(),
    fromError: jest.fn()
  }
}));

jest.mock('../utils/fileDownload', () => ({
  downloadJsonFile: jest.fn().mockResolvedValue({ saved: true, method: 'browser-blob' })
}));

const MOCK_REPORT = {
  analysisMode: 'deterministic-evidence',
  overallScore: 78,
  atsScore: 84,
  stars: 4,
  rating: 'Strong Match',
  extractionWarning: 'Limited text detected; check formatting.',
  scoringMethodology: {
    weights: { atsCompatibility: 20 },
    note: 'Scores are diagnostic indicators only and never guarantee shortlisting or selection.'
  },
  categoryScores: {
    atsCompatibility: { score: 84, weight: 20, label: 'ATS Compatibility' },
    technicalSkillRelevance: { score: 75, weight: 20, label: 'Technical Skill Relevance' }
  },
  targetRoleMatch: {
    role: 'Full Stack Developer',
    alignmentScore: 75,
    summary: 'Matched 6 of 8 tracked keywords for Full Stack Developer.'
  },
  matchedSkills: ['react', 'node.js'],
  missingSkills: ['docker'],
  strengths: ['Clean ATS-friendly structure'],
  weaknesses: ['Missing quantifiable metrics'],
  priorityPlan: [
    { priority: 'P1', action: 'Add real metrics', why: 'Shows measurable impact' }
  ],
  bulletImprovements: [
    { before: 'Worked on API', after: 'Built REST API reducing latency by [real metric]', reason: 'Passive verb' }
  ],
  suggestedSummary: 'Detail-oriented Full Stack Developer candidate experienced in React and Node.js.',
  dimensionChecks: {
    contactInformation: { status: 'strong', detail: 'Email, phone, and GitHub found.' },
    quantifiableImpact: { status: 'partial', detail: '1 of 4 bullets quantified.' }
  },
  meta: { provider: 'deterministic-engine', model: 'resume-engine-v2' }
};

describe('DefaultResumeAnalyzer', () => {
  beforeEach(() => {
    api.post.mockReset();
  });

  test('renders PDF & DOCX upload guidance and target role presets', () => {
    render(<DefaultResumeAnalyzer />);
    expect(screen.getByText(/Supports PDF and DOCX up to 5 MB/i)).toBeInTheDocument();
    const roleSelect = screen.getByLabelText(/Target Role Preset/i);
    expect(roleSelect).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Java Developer' })).toBeInTheDocument();
  });

  test('uploads DOCX, runs analysis, and renders comprehensive evaluation report with warning banner', async () => {
    api.post.mockResolvedValueOnce({ data: MOCK_REPORT });

    const { container } = render(<DefaultResumeAnalyzer />);
    const fileInput = container.querySelector('input[type="file"]');
    const docxFile = new File(['mock-docx-bytes'], 'my-resume.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });

    fireEvent.change(fileInput, { target: { files: [docxFile] } });
    expect(screen.getByText('my-resume.docx')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Analyze Now/i }));

    await waitFor(() => {
      expect(screen.getByText('Evaluation Report')).toBeInTheDocument();
    });

    expect(screen.getByText('78')).toBeInTheDocument();
    expect(screen.getByText(/Document Extraction Notice/i)).toBeInTheDocument();
    expect(screen.getByText(/never guarantee shortlisting/i)).toBeInTheDocument();
    expect(screen.getByText(/Priority Improvement Plan/i)).toBeInTheDocument();
    expect(screen.getByText(/Bullet-Point Improvements/i)).toBeInTheDocument();
    expect(screen.getByText(/Suggested Professional Summary/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download JSON/i })).toBeInTheDocument();
  });
});
