const express = require('express');
const router = express.Router();
const multer = require('multer');
const { protect } = require('../middleware/auth');
const {
  callAI,
  generateSmartFallbackReply,
  extractJsonObject,
  getProviderHealthSnapshot
} = require('../utils/aiHelper');
const {
  SCORING_WEIGHTS,
  SCORING_METHODOLOGY_NOTE,
  TARGET_ROLE_PRESETS,
  extractResumeDocument,
  analyzeResumeDeterministic,
  mergeResumeAnalysis
} = require('../utils/resumeEngine');
const { normalizeAiMarkdown } = require('../utils/messageFormat');

const MAX_RESUME_FILE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESUME_FILE_BYTES }
});

function buildSystemInstruction(user = null) {
  const userContextLines = [];
  if (user) {
    if (user.role) userContextLines.push(`Role: ${user.role}`);
    if (user.department) userContextLines.push(`Department: ${user.department}`);
    if (user.graduationYear) userContextLines.push(`Graduation Year: ${user.graduationYear}`);
    if (Array.isArray(user.skills) && user.skills.length > 0) {
      userContextLines.push(`Listed Skills: ${user.skills.slice(0, 12).join(', ')}`);
    }
  }
  const userContextBlock = userContextLines.length > 0
    ? `\nUSER CONTEXT (for tailoring career advice only; do not assume facts beyond this):\n${userContextLines.join('\n')}\n`
    : '';

  return `You are the official Alumnex Connect AI Career Mentor & Platform Navigator.

CORE ACCURACY & HONESTY RULES:
1. Understand the complete user question and identify their real intent. Answer the exact question directly without filler introductions or generic closing fluff.
2. NEVER fabricate facts, API names, library methods, job openings, company policies, salaries, or resume qualifications.
3. Explicitly distinguish verified facts from assumptions or general guidance. Ask a short clarifying question only when essential information is genuinely missing.
4. Maintain conversation context and handle follow-ups directly without repeating previous answers verbatim.
5. For technical questions: use exact terminology, include accurate working code examples when useful, explain implementation details step by step, and call out relevant security implications.
6. For career questions: give realistic, actionable recommendations tailored to the user's background when known. Never promise guaranteed hiring or ATS shortlisting.
7. If asked about your AI architecture, state accurately that you use a multi-provider free-tier router (Groq Cloud, Google Gemini, optional Cerebras, optional OpenRouter free models) with circuit-breaker failover and a local offline heuristic fallback. Never claim to be ChatGPT or paid OpenAI API.

PLATFORM NAVIGATION LINKS (use exact markdown link whenever referencing a feature):
- [AI Resume Analyzer](/resume) — PDF/DOCX 18-point ATS & target-role evaluation
- [Mentorship Hub](/mentorship) — Alumni mentors & 1-on-1 sessions
- [Alumni Network](/network) — Search alumni directory
- [Jobs Portal](/jobs) — Verified listings & internships
- [Career Board](/career-board) — Track application pipeline
- [DevPulse](/devpulse) — GitHub commits & LeetCode analytics
- [Campus Leaderboard](/leaderboard) — Developer rankings
- [Events & Contests](/events) — Hackathons, webinars & coding contests
- [Project Showcase](/projects) — Publish projects & demos
- [Project Collaboration](/project-collaboration) — Find teammates
- [Startups & Businesses](/businesses) — Alumni-founded ventures
- [Tech Hub](/tech-hub) — Technical articles & deep dives
- [Discussion Forum](/forum) — Q&A and discussions
- [Messages & Chat](/chat) — Real-time messaging & calling
- [Activity Hub](/activity) — Goals & streaks
- [Profile](/profile) — Bio, skills & links
- [Account Settings](/settings) — Security, 2FA/MFA & preferences
- [Help Centre](/help-centre) — Guides & FAQs
- [Feedback](/feedback) — Bug reports & suggestions

FORMATTING RULES:
- Use clean GitHub-flavored Markdown (headings, bold, bullets, numbered lists, tables, fenced code blocks).
- Use real blank lines and newlines — NEVER emit raw HTML tags such as <br>, <p>, or <div> outside code blocks.
- Support requested languages seamlessly (English, Tamil, Hindi, Spanish, French, etc.).${userContextBlock}`;
}

function sanitizeIncomingHistory(history) {
  if (!Array.isArray(history)) return [];
  const cleaned = [];
  for (const msg of history) {
    if (!msg) continue;
    const rawRole = String(msg.role || '').toLowerCase();
    const content = String(msg.text ?? msg.content ?? '').trim();
    if (!content) continue;
    if (rawRole === 'user' || rawRole === 'model' || rawRole === 'assistant') {
      cleaned.push({
        role: rawRole === 'model' ? 'assistant' : rawRole,
        content
      });
    }
  }
  return cleaned;
}

// @route   GET /api/ai/health
// @desc    Sanitized AI provider health & configuration status (never exposes keys)
// @access  Private
router.get('/health', protect, (req, res) => {
  res.json(getProviderHealthSnapshot());
});

// @route   GET /api/ai/resume/presets
// @desc    Target role presets and transparent scoring weights for Resume Analyzer
// @access  Private
router.get('/resume/presets', protect, (req, res) => {
  res.json({
    weights: SCORING_WEIGHTS,
    methodologyNote: SCORING_METHODOLOGY_NOTE,
    presets: Object.values(TARGET_ROLE_PRESETS).map(({ id, label, coreSkills, preferredSkills }) => ({
      id,
      label,
      coreSkills,
      preferredSkills
    }))
  });
});

// @route   POST /api/ai/chat
// @desc    Chat with AI Career Mentor & Platform Navigator
// @access  Private
router.post('/chat', protect, async (req, res) => {
  try {
    const rawMessage = req.body?.message;
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';

    if (!message) {
      return res.status(400).json({ message: 'Message is required' });
    }
    if (message.length > 4000) {
      return res.status(400).json({ message: 'Message is too long (max 4,000 characters).' });
    }

    const systemInstruction = buildSystemInstruction(req.user);
    const history = sanitizeIncomingHistory(req.body?.history);
    const messages = [
      ...history,
      { role: 'user', content: message }
    ];

    const result = await callAI(messages, {
      task: 'chat',
      systemInstruction,
      jsonMode: false
    });

    res.json({
      reply: normalizeAiMarkdown(result.text),
      meta: {
        provider: result.provider,
        model: result.model,
        latencyMs: result.latencyMs,
        isFallback: Boolean(result.isFallback)
      }
    });
  } catch (error) {
    console.error('AI Chat Error:', error.message);
    const fallbackHistory = [{ role: 'user', content: String(req.body?.message || '') }];
    res.json({
      reply: normalizeAiMarkdown(generateSmartFallbackReply(fallbackHistory)),
      meta: {
        provider: 'offline-fallback',
        model: 'local-heuristic',
        latencyMs: 0,
        isFallback: true
      }
    });
  }
});

// @route   POST /api/ai/analyze-resume
// @desc    Analyze PDF or DOCX resume with 18-point evidence-based scoring & optional LLM enrichment
// @access  Private
router.post('/analyze-resume', protect, (req, res, next) => {
  upload.single('resume')(req, res, (err) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Resume file exceeds the 5 MB size limit.' });
    }
    if (err) {
      return res.status(400).json({ message: err.message || 'Invalid file upload.' });
    }
    return next();
  });
}, async (req, res) => {
  try {
    const jobDescription = typeof req.body?.jobDescription === 'string' ? req.body.jobDescription.trim() : '';
    const targetRole = typeof req.body?.targetRole === 'string' ? req.body.targetRole.trim() : '';

    if (!req.file) {
      return res.status(400).json({ message: 'Please upload a resume file (PDF or DOCX).' });
    }
    if (!jobDescription && !targetRole) {
      return res.status(400).json({ message: 'Please select a Target Role or paste a Job Description.' });
    }

    // 1. Extract text + extraction quality diagnostics (PDF & DOCX supported)
    let extraction;
    try {
      extraction = await extractResumeDocument(req.file);
    } catch (extractErr) {
      return res.status(extractErr.status || 400).json({
        message: extractErr.message || 'Could not extract readable text from the uploaded resume.'
      });
    }

    // 2. Always compute deterministic, hallucination-free 18-point analysis first
    const baseReport = analyzeResumeDeterministic({
      extraction,
      jobDescription,
      targetRole
    });

    // Never send empty/scanned docs to an LLM to hallucinate a score
    if (extraction.qualityLevel === 'scanned_or_empty') {
      return res.json({
        ...baseReport,
        meta: {
          provider: 'deterministic-engine',
          model: 'resume-engine-v2',
          isFallback: false,
          extractionLimited: true
        }
      });
    }

    // 3. Optional LLM enrichment (low temperature, grounded in extracted text)
    const resumeSnippet = extraction.text.slice(0, 14000);
    const jdSnippet = jobDescription.slice(0, 5000);

    const systemInstruction = `You are a senior technical recruiter and resume reviewer.
Analyze ONLY the provided extracted resume text against the target role / job description.

STRICT ANTI-HALLUCINATION RULES:
- Cite only skills, projects, and achievements actually present in the resume text.
- NEVER invent qualifications or suggest adding skills the candidate does not possess.
- Explain WHY each recommendation matters.
- Never claim an ATS score guarantees selection.

Respond strictly with a single valid JSON object (no markdown wrappers):
{
  "overallScore": <number 0-100>,
  "grammarScore": <number 0-100>,
  "impactScore": <number 0-100>,
  "matchedSkills": ["<exact skill found in resume>"],
  "missingSkills": ["<skill in JD/role missing from resume>"],
  "strengths": ["<specific evidence-based strength>"],
  "weaknesses": ["<specific evidence-based gap>"],
  "suggestions": ["<actionable improvement with why it matters>"],
  "bulletImprovements": [
    { "before": "<actual weak bullet from resume>", "after": "<improved version without invented facts>", "reason": "<why this is stronger>" }
  ],
  "suggestedSummary": "<2-3 sentence summary using ONLY verified facts/skills from the resume>"
}`;

    const userMessage = `Target Role: ${targetRole || baseReport.targetRoleMatch?.role || 'Not specified'}
Job Description:
${jdSnippet || '(No custom JD pasted — evaluate against Target Role expectations)'}

Extracted Resume Text (${extraction.fileType.toUpperCase()}, ${extraction.wordCount} words, ${extraction.pageCount} page(s)):
${resumeSnippet}`;

    const llmResult = await callAI(
      [{ role: 'user', content: userMessage }],
      {
        task: 'resume_analysis',
        systemInstruction,
        jsonMode: true
      }
    );

    const parsed = llmResult.isFallback ? null : extractJsonObject(llmResult.text);
    const finalReport = mergeResumeAnalysis(baseReport, parsed, extraction.text);

    res.json({
      ...finalReport,
      meta: {
        provider: parsed ? llmResult.provider : 'deterministic-engine',
        model: parsed ? llmResult.model : 'resume-engine-v2',
        latencyMs: llmResult.latencyMs || 0,
        isFallback: Boolean(llmResult.isFallback),
        cacheHit: Boolean(llmResult.cacheHit)
      }
    });
  } catch (error) {
    console.error('AI Resume Analyze Error:', error.message);
    res.status(500).json({ message: 'Failed to analyze resume. Please try again later.' });
  }
});

// @route   POST /api/ai/draft-request
// @desc    Draft a mentorship request message
// @access  Private
router.post('/draft-request', protect, async (req, res) => {
  try {
    const { mentorProfile, studentProfile } = req.body;

    if (!mentorProfile) {
      return res.status(400).json({ message: 'Mentor profile data is required' });
    }

    const systemInstruction = "You are an expert networking assistant. Write a short, professional, and personalized connection request message (max 3 sentences) from a student to an alumni mentor. Use only the provided details and never invent shared history.";

    const userMessage = `Mentor Details:
Name: ${mentorProfile.name || 'Alumnus'}
Headline: ${mentorProfile.headline || ''}
Industry: ${mentorProfile.industry || ''}
Company: ${mentorProfile.company || ''}

Student Details:
Name: ${studentProfile?.name || req.user?.name || 'Student'}
Headline: ${studentProfile?.headline || ''}

Please draft the message.`;

    const result = await callAI(
      [{ role: 'user', content: userMessage }],
      { task: 'draft', systemInstruction, jsonMode: false }
    );

    if (result.isFallback) {
      const mentorName = mentorProfile.name ? ` ${mentorProfile.name}` : '';
      const companyNote = mentorProfile.company ? ` at ${mentorProfile.company}` : '';
      return res.json({
        draft: `Hi${mentorName}, I'm a student interested in your work${companyNote}. I'd appreciate the opportunity to connect and learn from your career path.`,
        meta: { provider: result.provider, isFallback: true }
      });
    }

    res.json({
      draft: result.text.trim(),
      meta: { provider: result.provider, model: result.model, isFallback: false }
    });
  } catch (error) {
    console.error('AI Draft Request Error:', error.message);
    res.status(500).json({ message: 'Failed to draft request. Please try again later.' });
  }
});

// @route   POST /api/ai/match-job
// @desc    Evaluate student skills against a job description
// @access  Private
router.post('/match-job', protect, async (req, res) => {
  try {
    const { jobDescription, studentSkills, studentExperience } = req.body;

    if (!jobDescription || !studentSkills) {
      return res.status(400).json({ message: 'Job description and student skills are required' });
    }

    const systemInstruction = `You are a technical recruiter. Compare ONLY the candidate's listed skills/experience against the job description. Never fabricate qualifications.
Reply strictly with a single valid JSON object:
{
  "matchScore": <number 0-100>,
  "verdict": "<Poor Match | Fair Match | Good Match | Strong Match | Excellent Match>",
  "strengths": ["<exact matching strength>"],
  "weaknesses": ["<specific missing requirement>"]
}`;

    const userMessage = `Job Description:\n${String(jobDescription).slice(0, 6000)}\n\nStudent Skills:\n${String(studentSkills).slice(0, 2000)}\n\nStudent Experience:\n${String(studentExperience || 'None provided').slice(0, 3000)}`;

    const result = await callAI(
      [{ role: 'user', content: userMessage }],
      { task: 'job_match', systemInstruction, jsonMode: true }
    );

    const parsedData = extractJsonObject(result.text);
    if (!parsedData) {
      return res.json({
        matchScore: null,
        verdict: 'Unavailable (Offline Mode)',
        strengths: [],
        weaknesses: ['Could not compute semantic job match while live AI providers are unavailable.'],
        meta: { provider: result.provider, isFallback: true }
      });
    }

    res.json({
      ...parsedData,
      meta: {
        provider: result.provider,
        model: result.model,
        isFallback: Boolean(result.isFallback)
      }
    });
  } catch (error) {
    console.error('AI Job Match Error:', error.message);
    res.status(500).json({ message: 'Failed to match job. Please try again later.' });
  }
});

// @route   POST /api/ai/mock-interview
// @desc    Chat with AI Mock Interviewer
// @access  Private
router.post('/mock-interview', protect, async (req, res) => {
  try {
    const { message, history, role, experience } = req.body;

    if (!message || !String(message).trim()) {
      return res.status(400).json({ message: 'Message is required' });
    }

    const systemInstruction = `You are a professional technical interviewer for the role of ${role || 'Software Engineer'} (Experience level: ${experience || 'Entry-Level'}).
Rules:
1. Ask ONE focused question at a time.
2. Briefly evaluate the candidate's previous answer (1–2 concrete sentences), then ask the NEXT question.
3. NEVER repeat a question already in the conversation history.
4. Rotate through core fundamentals, debugging/problem-solving, architecture/system design, and behavioral (STAR) topics.
5. Do not break character and do not fabricate company facts.`;

    const sanitized = sanitizeIncomingHistory(history);
    const messages = [
      ...sanitized,
      {
        role: 'user',
        content: `${String(message).trim()}\n\n[Note: Briefly evaluate the answer above, then ask one completely new question on a different topic.]`
      }
    ];

    const result = await callAI(messages, {
      task: 'interview_chat',
      systemInstruction,
      jsonMode: false
    });

    if (result.isFallback) {
      return res.json({
        reply: "Thank you for sharing that answer. In offline mock mode, here is your next question: **Can you walk me through a challenging bug you personally debugged, including how you isolated the root cause and prevented a regression?**",
        meta: { provider: result.provider, isFallback: true }
      });
    }

    res.json({
      reply: normalizeAiMarkdown(result.text),
      meta: { provider: result.provider, model: result.model, isFallback: false }
    });
  } catch (error) {
    console.error('AI Mock Interview Error:', error.message);
    res.json({
      reply: "Thank you for sharing that answer! Let's continue: Can you describe a challenging technical bug or problem you recently resolved, and how you approached debugging it?",
      meta: { provider: 'offline-fallback', isFallback: true }
    });
  }
});

// @route   POST /api/ai/evaluate-interview
// @desc    Evaluate the entire mock interview session
// @access  Private
router.post('/evaluate-interview', protect, async (req, res) => {
  try {
    const { history, role, experience } = req.body;

    if (!Array.isArray(history) || history.length === 0) {
      return res.status(400).json({ message: 'Interview history is required' });
    }

    const systemInstruction = `You are an expert technical recruiter. Review the following interview transcript for a ${experience || 'Entry-Level'} ${role || 'Software Engineer'}.
Ground every point in what the candidate actually said. Respond strictly with a single valid JSON object:
{
  "score": <number 0-100 overall performance score>,
  "feedback": "<string: 2-3 sentences of overall constructive feedback>",
  "strengths": ["<specific strength from transcript>"],
  "weaknesses": ["<specific gap from transcript>"],
  "tips": ["<actionable improvement tip>"]
}`;

    const formattedHistory = sanitizeIncomingHistory(history)
      .map((msg) => `${msg.role.toUpperCase()}: ${msg.content}`)
      .join('\n\n')
      .slice(0, 18000);

    const result = await callAI(
      [{ role: 'user', content: `Please evaluate this interview transcript:\n\n${formattedHistory}` }],
      { task: 'interview_eval', systemInstruction, jsonMode: true }
    );

    const parsedData = extractJsonObject(result.text);
    if (!parsedData) {
      return res.json({
        score: null,
        feedback: 'Live AI evaluation is currently unavailable. Retry when an AI provider is reachable.',
        strengths: [],
        weaknesses: [],
        tips: ['Review each answer for concrete actions, trade-offs, and measurable results.'],
        meta: { provider: result.provider, isFallback: true }
      });
    }

    res.json({
      ...parsedData,
      meta: { provider: result.provider, model: result.model, isFallback: Boolean(result.isFallback) }
    });
  } catch (error) {
    console.error('AI Interview Evaluation Error:', error.message);
    res.status(500).json({ message: 'Failed to evaluate interview. Please try again later.' });
  }
});

module.exports = router;
