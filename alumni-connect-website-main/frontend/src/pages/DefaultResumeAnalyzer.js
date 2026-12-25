import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  FileText,
  UploadCloud,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  TrendingUp,
  Target,
  Zap,
  FileSearch,
  ShieldCheck,
  ChevronRight,
  Star,
  StarHalf,
  Download,
  Printer,
  ListChecks,
  Sparkles,
  BookOpen,
  Briefcase
} from 'lucide-react';
import api from '../utils/api';
import notify from '../utils/notify';
import { FormError } from '../components/ui/FormField';
import { downloadJsonFile } from '../utils/fileDownload';

const TARGET_ROLES = [
  { id: '', label: 'Auto-detect from Job Description' },
  { id: 'full-stack-developer', label: 'Full Stack Developer' },
  { id: 'java-developer', label: 'Java Developer' },
  { id: 'software-engineer', label: 'Software Engineer' },
  { id: 'data-analyst', label: 'Data Analyst' },
  { id: 'ai-ml-engineer', label: 'AI/ML Engineer' }
];

const DIMENSION_LABELS = {
  contactInformation: 'Contact Info',
  professionalSummary: 'Summary',
  education: 'Education',
  workExperience: 'Work Experience',
  internshipExperience: 'Internships',
  technicalSkills: 'Technical Skills',
  softSkills: 'Soft Skills',
  projects: 'Projects',
  certifications: 'Certifications',
  achievements: 'Achievements',
  quantifiableImpact: 'Quantifiable Impact',
  grammarAndLanguage: 'Grammar & Language',
  formattingConsistency: 'Formatting',
  atsCompatibility: 'ATS Compatibility',
  roleSpecificRelevance: 'Role Relevance',
  keywordCoverage: 'Keyword Coverage',
  experienceRelevance: 'Experience Fit',
  careerProgression: 'Career Progression'
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function isAcceptedResumeFile(candidate) {
  if (!candidate) return false;
  const type = String(candidate.type || '').toLowerCase();
  const name = String(candidate.name || '').toLowerCase();
  return (
    type === 'application/pdf' ||
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.pdf') ||
    name.endsWith('.docx')
  );
}

function statusPillClasses(status) {
  if (status === 'strong') return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
  if (status === 'partial') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
  return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25';
}

function priorityBadgeClasses(priority) {
  if (priority === 'P1') return 'bg-rose-600 text-white';
  if (priority === 'P2') return 'bg-amber-500 text-white';
  return 'bg-indigo-500 text-white';
}

const ResumeAnalyzer = () => {
  const [file, setFile] = useState(null);
  const [targetRole, setTargetRole] = useState('full-stack-developer');
  const [jobDescription, setJobDescription] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [results, setResults] = useState(null);
  const [fileError, setFileError] = useState('');
  const [jobDescError, setJobDescError] = useState('');
  const fileInputRef = useRef(null);
  const jobDescRef = useRef(null);

  const validateAndSelectFile = (selectedFile) => {
    if (!selectedFile) return;
    if (!isAcceptedResumeFile(selectedFile)) {
      setFileError('Please select a valid PDF or DOCX document.');
      notify.warning('Only PDF and DOCX resumes are supported.');
      return;
    }
    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setFileError('File exceeds the 5 MB size limit.');
      notify.warning('Please upload a file smaller than 5 MB.');
      return;
    }
    setFile(selectedFile);
    setResults(null);
    setFileError('');
  };

  const handleFileChange = (e) => validateAndSelectFile(e.target.files?.[0]);

  const handleDrop = (e) => {
    e.preventDefault();
    validateAndSelectFile(e.dataTransfer.files?.[0]);
  };

  const analyzeResume = async () => {
    if (isAnalyzing) return;
    setFileError('');
    setJobDescError('');

    if (!file) {
      setFileError('Please upload your resume (PDF or DOCX) before starting analysis.');
      notify.warning('Please upload a resume first.');
      return;
    }
    if (!targetRole && !jobDescription.trim()) {
      setJobDescError('Select a Target Role or paste a Job Description for accurate matching.');
      jobDescRef.current?.focus();
      return;
    }

    setIsAnalyzing(true);
    try {
      const formData = new FormData();
      formData.append('resume', file);
      if (targetRole) formData.append('targetRole', targetRole);
      if (jobDescription.trim()) formData.append('jobDescription', jobDescription.trim());

      const response = await api.post('/ai/analyze-resume', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 65000
      });

      setResults(response.data);
      if (response.data?.extraction?.qualityLevel === 'scanned_or_empty') {
        notify.warning('Limited readable text detected. Check the warning banner in your report.');
      } else {
        notify.success('Resume evaluation complete.');
      }
    } catch (error) {
      console.error('Error analyzing resume:', error);
      notify.fromError(error, 'Failed to analyze resume. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDownloadJsonReport = async () => {
    if (!results || isExporting) return;
    setIsExporting(true);
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      await downloadJsonFile(results, `alumnex-resume-report-${dateStr}.json`, { pretty: true });
      notify.success('Resume report exported as JSON.');
    } catch (err) {
      notify.error(err?.message || 'Could not download resume report.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintReport = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const renderStars = (rating) => {
    const stars = [];
    const fullStars = Math.floor(rating);
    const hasHalfStar = rating % 1 >= 0.5;
    for (let i = 0; i < 5; i += 1) {
      if (i < fullStars) {
        stars.push(<Star key={i} className="w-5 h-5 text-yellow-400 fill-current" />);
      } else if (i === fullStars && hasHalfStar) {
        stars.push(<StarHalf key={i} className="w-5 h-5 text-yellow-400 fill-current" />);
      } else {
        stars.push(<Star key={i} className="w-5 h-5 text-slate-300 dark:text-slate-700" />);
      }
    }
    return stars;
  };

  const overallScore = results?.overallScore ?? results?.atsScore ?? 0;
  const atsScore = results?.atsScore ?? overallScore;
  const categoryEntries = Object.entries(results?.categoryScores || {});
  const dimensionEntries = Object.entries(results?.dimensionChecks || {});

  return (
    <div className="max-w-7xl mx-auto space-y-6 sm:space-y-8 pb-16 px-3 sm:px-6 lg:px-8 py-4 sm:py-8">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl sm:rounded-[2.5rem] overflow-hidden relative shadow-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 print:hidden"
      >
        <div className="absolute top-0 right-0 w-[420px] h-[420px] bg-indigo-600/10 dark:bg-indigo-600/20 rounded-full blur-[90px] -translate-y-1/2 translate-x-1/3 pointer-events-none" />
        <div className="relative z-10 p-6 sm:p-10">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
              <FileSearch className="w-5 h-5 text-indigo-500 dark:text-indigo-400" />
            </div>
            <span className="text-xs sm:text-sm font-bold tracking-widest text-indigo-600 dark:text-indigo-400 uppercase">
              Evidence-Based • 18-Point Evaluation
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-slate-900 dark:text-white mb-3 tracking-tight leading-tight">
            Professional{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-500 to-cyan-500 dark:from-indigo-400 dark:to-cyan-400">
              Resume Analyzer
            </span>
          </h1>
          <p className="text-slate-600 dark:text-slate-400 max-w-2xl text-sm sm:text-base">
            Upload a PDF or DOCX resume to receive a transparent weighted score, ATS compatibility diagnostics,
            target-role gap analysis, and concrete before/after improvements grounded in your actual resume text.
          </p>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        {/* Upload & Role Input Column */}
        <motion.div
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.05 }}
          className="lg:col-span-5 flex flex-col gap-5 print:hidden"
        >
          <div
            className={`border-2 border-dashed rounded-3xl p-6 sm:p-8 flex flex-col items-center justify-center text-center transition-all bg-white dark:bg-slate-900 ${
              file
                ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-900/10'
                : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400'
            }`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />

            {file ? (
              <>
                <div className="w-16 h-16 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-full flex items-center justify-center mb-4">
                  <FileText className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white break-all mb-1">{file.name}</h3>
                <p className="text-xs text-slate-500 mb-5">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setFileError('');
                    }}
                    disabled={isAnalyzing}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    Change File
                  </button>
                  <button
                    type="button"
                    onClick={analyzeResume}
                    disabled={isAnalyzing}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-lg shadow-indigo-500/30 transition-all disabled:opacity-70"
                  >
                    {isAnalyzing ? 'Analyzing...' : 'Analyze Now'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-full flex items-center justify-center mb-4">
                  <UploadCloud className="w-8 h-8" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-1.5">
                  Drag & Drop your Resume
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mb-5">Supports PDF and DOCX up to 5 MB</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold hover:shadow-lg transition-all"
                >
                  Browse Files
                </button>
              </>
            )}
            <FormError error={fileError} className="mt-3 justify-center" />
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div>
              <label htmlFor="target-role-select" className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-1.5">
                <Briefcase className="w-4 h-4 text-indigo-500" /> Target Role Preset
              </label>
              <select
                id="target-role-select"
                value={targetRole}
                onChange={(e) => {
                  setTargetRole(e.target.value);
                  if (jobDescError && e.target.value) setJobDescError('');
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {TARGET_ROLES.map((role) => (
                  <option key={role.id || 'auto'} value={role.id}>
                    {role.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="target-job-desc" className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <Target className="w-4 h-4 text-indigo-500" /> Job Description{' '}
                <span className="text-xs font-normal text-slate-400">(optional if role selected)</span>
              </label>
              <textarea
                ref={jobDescRef}
                id="target-job-desc"
                aria-invalid={jobDescError ? 'true' : 'false'}
                className={`w-full h-36 p-3.5 rounded-xl border bg-slate-50 dark:bg-slate-800/50 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 transition-all resize-none ${
                  jobDescError
                    ? 'border-red-500 focus:ring-red-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-indigo-500'
                }`}
                placeholder="Paste a specific Job Description for tighter keyword and experience matching..."
                value={jobDescription}
                onChange={(e) => {
                  setJobDescription(e.target.value);
                  if (jobDescError && e.target.value.trim()) setJobDescError('');
                }}
              />
              <FormError error={jobDescError} />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
            <h4 className="font-bold text-sm text-slate-900 dark:text-white mb-2 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" /> Privacy & Honest Scoring
            </h4>
            <p className="text-xs text-slate-500 leading-relaxed">
              Your resume is parsed in memory for evaluation, never logged in plain text, and never stored permanently.
              Every recommendation is anchored to your actual extracted document.
            </p>
          </div>
        </motion.div>

        {/* Results Column */}
        <motion.div
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.1 }}
          className="lg:col-span-7 print:col-span-12"
        >
          {isAnalyzing ? (
            <div className="h-full min-h-[420px] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col items-center justify-center p-8">
              <div className="relative w-20 h-20 mb-6">
                <div className="absolute inset-0 border-4 border-indigo-100 dark:border-indigo-900/50 rounded-full" />
                <div className="absolute inset-0 border-4 border-indigo-500 rounded-full border-t-transparent animate-spin" />
                <FileSearch className="absolute inset-0 m-auto w-7 h-7 text-indigo-500 animate-pulse" />
              </div>
              <h3 className="text-xl font-black text-slate-900 dark:text-white mb-2">Evaluating Resume...</h3>
              <p className="text-sm text-slate-500 text-center max-w-sm">
                Extracting document text, verifying section structure, checking 18 quality dimensions, and matching target-role keywords.
              </p>
            </div>
          ) : results ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 sm:p-8 space-y-7">
              {/* Header & Scores */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 pb-6 border-b border-slate-100 dark:border-slate-800">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-black text-slate-900 dark:text-white">Evaluation Report</h2>
                    {results.meta?.model && (
                      <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                        {results.analysisMode === 'hybrid-llm-evidence' ? 'AI + Evidence Engine' : 'Evidence Engine'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderStars(results.stars || 0)}
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-300 ml-1">
                      {results.stars || 0}/5
                    </span>
                  </div>
                  <p className="text-sm text-slate-500">
                    Rating:{' '}
                    <span className="text-indigo-600 dark:text-indigo-400 font-bold">{results.rating}</span>
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1 print:hidden">
                    <button
                      type="button"
                      onClick={handleDownloadJsonReport}
                      disabled={isExporting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isExporting ? 'Exporting...' : 'Download JSON'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintReport}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print / Save PDF
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-shrink-0">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 bg-indigo-50 dark:bg-indigo-900/20 rounded-full border-4 border-indigo-500 flex flex-col items-center justify-center">
                    <span className="text-2xl sm:text-3xl font-black text-indigo-600 dark:text-indigo-400">
                      {overallScore}
                    </span>
                    <span className="text-[10px] font-bold text-indigo-500/80 uppercase">Overall</span>
                  </div>
                  <div className="w-16 h-16 sm:w-20 sm:h-20 bg-emerald-50 dark:bg-emerald-900/20 rounded-full border-4 border-emerald-500 flex flex-col items-center justify-center">
                    <span className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">
                      {atsScore}
                    </span>
                    <span className="text-[9px] font-bold text-emerald-600/80 uppercase">ATS</span>
                  </div>
                </div>
              </div>

              {/* Extraction Warning Banner */}
              {results.extractionWarning && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700/60 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs sm:text-sm text-amber-800 dark:text-amber-200 space-y-1">
                    <p className="font-bold">Document Extraction Notice</p>
                    <p>{results.extractionWarning}</p>
                  </div>
                </div>
              )}

              {/* Scoring Disclaimer */}
              {results.scoringMethodology?.note && (
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                  {results.scoringMethodology.note}
                </p>
              )}

              {/* Weighted Category Breakdown */}
              {categoryEntries.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-indigo-500" /> Weighted Score Breakdown
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {categoryEntries.map(([key, cat]) => (
                      <div key={key} className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-700/80">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-bold text-slate-800 dark:text-slate-200">{cat.label}</span>
                          <span className="text-slate-500 font-semibold">
                            {cat.score}/100 ({cat.weight}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-2 rounded-full ${
                              cat.score >= 75 ? 'bg-emerald-500' : cat.score >= 55 ? 'bg-amber-500' : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, cat.score))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Target-Role Match Summary */}
              {results.targetRoleMatch && (
                <section className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-900/15 border border-indigo-200/70 dark:border-indigo-700/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <h3 className="text-xs font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-wider flex items-center gap-1.5">
                      <Target className="w-4 h-4" /> Target Role: {results.targetRoleMatch.role}
                    </h3>
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      Alignment: {results.targetRoleMatch.alignmentScore}/100
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-indigo-800/90 dark:text-indigo-200/90">
                    {results.targetRoleMatch.summary}
                  </p>
                </section>
              )}

              {/* Keywords: Matched & Missing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {results.matchedSkills?.length > 0 && (
                  <section>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-emerald-500" /> Matched Keywords
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {results.matchedSkills.map((skill, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800/60"
                        >
                          + {skill}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {results.missingSkills?.length > 0 && (
                  <section>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-rose-500" /> Missing Keywords
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {results.missingSkills.map((skill, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-1 bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-800/60"
                        >
                          - {skill}
                        </span>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {/* 18-Point Checklist */}
              {dimensionEntries.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
                    <ListChecks className="w-4 h-4 text-indigo-500" /> 18-Point Resume Audit
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {dimensionEntries.map(([key, item]) => (
                      <div
                        key={key}
                        className="p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/35"
                      >
                        <div className="flex items-center justify-between gap-1.5 mb-1">
                          <span className="text-[11.5px] font-bold text-slate-800 dark:text-slate-200 truncate">
                            {DIMENSION_LABELS[key] || key}
                          </span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded border uppercase flex-shrink-0 ${statusPillClasses(item.status)}`}>
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{item.detail}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Priority Improvement Plan */}
              {results.priorityPlan?.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-indigo-500" /> Priority Improvement Plan
                  </h3>
                  <div className="space-y-2.5">
                    {results.priorityPlan.map((step, i) => (
                      <div key={i} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60 flex items-start gap-3">
                        <span className={`px-2 py-0.5 text-[10px] font-black rounded-md flex-shrink-0 mt-0.5 ${priorityBadgeClasses(step.priority)}`}>
                          {step.priority}
                        </span>
                        <div className="text-xs sm:text-sm space-y-0.5 min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white">{step.action}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">Why it matters: {step.why}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Before / After Bullet Improvements */}
              {results.bulletImprovements?.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-500" /> Bullet-Point Improvements (Before → After)
                  </h3>
                  <div className="space-y-3">
                    {results.bulletImprovements.map((item, i) => (
                      <div key={i} className="p-3.5 rounded-2xl border border-slate-200/70 dark:border-slate-700/70 space-y-2 text-xs sm:text-sm">
                        <p className="text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-900/15 px-3 py-2 rounded-lg">
                          <span className="font-bold">Before:</span> {item.before}
                        </p>
                        <p className="text-emerald-800 dark:text-emerald-200 bg-emerald-50/70 dark:bg-emerald-900/15 px-3 py-2 rounded-lg">
                          <span className="font-bold">After:</span> {item.after}
                        </p>
                        {item.reason && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
                            <span className="font-semibold">Why:</span> {item.reason}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Suggested Revised Summary */}
              {results.suggestedSummary && (
                <section className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/70">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-indigo-500" /> Suggested Professional Summary (Grounded in Your Resume)
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed italic">
                    "{results.suggestedSummary}"
                  </p>
                </section>
              )}

              {/* Strengths & Weaknesses */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {results.strengths?.length > 0 && (
                  <section>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-blue-500" /> Strongest Areas
                    </h3>
                    <ul className="space-y-2">
                      {results.strengths.map((str, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/30 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                          <CheckCircle className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />
                          <span>{str}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {results.weaknesses?.length > 0 && (
                  <section>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-amber-500" /> Weakest Areas
                    </h3>
                    <ul className="space-y-2">
                      {results.weaknesses.map((weak, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/30 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                          <ChevronRight className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                          <span>{weak}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              {/* Grammar Corrections */}
              {results.grammarCorrections?.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2.5">
                    Grammar & Language Notes
                  </h3>
                  <ul className="space-y-2">
                    {results.grammarCorrections.map((g, i) => (
                      <li key={i} className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-900/10 border border-amber-200/60 dark:border-amber-800/40 text-xs sm:text-sm">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">{g.issue}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{g.suggestion}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : (
            <div className="h-full min-h-[420px] bg-slate-50 dark:bg-slate-800/30 rounded-3xl border border-slate-200 border-dashed dark:border-slate-700 flex flex-col items-center justify-center p-8 text-center">
              <TrendingUp className="w-14 h-14 text-slate-300 dark:text-slate-600 mb-4" />
              <h3 className="text-lg font-bold text-slate-500 dark:text-slate-400">Your Evaluation Report Appears Here</h3>
              <p className="text-xs sm:text-sm text-slate-400 mt-2 max-w-sm">
                Upload a PDF or DOCX resume, choose a target role (or paste a job description), and run the 18-point analysis.
              </p>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
};

export default ResumeAnalyzer;
