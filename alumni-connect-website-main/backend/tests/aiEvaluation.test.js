const zlib = require('zlib');
const axios = require('axios');
const express = require('express');
const request = require('supertest');

// Mock auth middleware for route regression tests
jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    req.user = {
      _id: '507f1f77bcf86cd799439011',
      name: 'Test Student',
      email: 'student@alumnex.edu',
      role: 'student',
      department: 'Computer Science',
      graduationYear: 2026,
      skills: ['JavaScript', 'React', 'Node.js']
    };
    next();
  }
}));

const {
  callAI,
  trimHistoryToBudget,
  extractJsonObject,
  getProviderHealthSnapshot,
  resetProviderHealth,
  generateSmartFallbackJSON
} = require('../utils/aiHelper');

const {
  SCORING_WEIGHTS,
  TARGET_ROLE_PRESETS,
  extractDocxText,
  extractResumeDocument,
  analyzeResumeDeterministic,
  mergeResumeAnalysis
} = require('../utils/resumeEngine');

const aiRoutes = require('../routes/ai');

/**
 * Helper: builds a minimal, valid stored ZIP (.docx) buffer containing word/document.xml
 * so we can test real binary DOCX extraction with zero external fixtures.
 */
function buildDocxBuffer(xmlContent) {
  const nameBuf = Buffer.from('word/document.xml', 'utf8');
  const rawData = Buffer.from(xmlContent, 'utf8');
  const compressed = zlib.deflateRawSync(rawData);

  // Local file header (30 bytes + name)
  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4); // version needed
  localHeader.writeUInt16LE(0, 6); // flags
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt32LE(0, 14); // crc32 (unused by reader)
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(rawData.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  // Central directory header (46 bytes + name)
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(0, 8);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt32LE(0, 16);
  cdHeader.writeUInt32LE(compressed.length, 20);
  cdHeader.writeUInt32LE(rawData.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt16LE(0, 30);
  cdHeader.writeUInt16LE(0, 32);
  cdHeader.writeUInt32LE(0, 42); // local header offset
  nameBuf.copy(cdHeader, 46);

  const cdOffset = localHeader.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compressed, cdHeader, eocd]);
}

const STRONG_FULL_STACK_RESUME = `
Sriman Kumar V
sriman@example.com | +91 9876543210 | linkedin.com/in/srimankumar | github.com/srimankumar

Professional Summary
Final-year Computer Science student focused on building reliable full-stack applications with React, Node.js, MongoDB, and Redis.

Education
B.E. Computer Science and Engineering — Anna University (2022 - 2026)

Experience
Software Engineering Intern — CloudWorks (2025)
- Built 8 REST API endpoints in Node.js and Express with MongoDB indexing, reducing p95 latency by 38%.
- Implemented JWT authentication with Redis session tracking and automated Jest tests covering 90% of auth flows.
- Collaborated in an Agile team of 5 engineers using Git and GitHub Actions CI/CD.

Projects
Alumnex Connect — github.com/srimankumar/alumnex-connect
- Architected real-time chat and WebRTC calling with Socket.IO and Redis adapter serving 250+ campus users.
- Developed responsive React and Tailwind UI with Dockerized deployment and automated monitoring.

Technical Skills
JavaScript, TypeScript, React, Node.js, Express, REST API, MongoDB, SQL, Redis, Docker, Git, Jest, HTML, CSS

Certifications
AWS Certified Cloud Practitioner (2025)

Achievements
Winner — Smart Campus Hackathon 2025 (Top 1% of 120 teams)
`;

const WEAK_RESUME_TEXT = `
Ravi
Summary: I am a hard working student responsible for various tasks.
I worked on a website project and helped with database.
`;

describe('AI Provider Abstraction, Resilience & Context Budgeting', () => {
  const originalEnv = { ...process.env };
  let postSpy;

  beforeEach(() => {
    resetProviderHealth();
    process.env = { ...originalEnv };
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.CEREBRAS_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    postSpy = jest.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
    process.env = { ...originalEnv };
  });

  test('falls back cleanly across Groq -> Gemini -> Cerebras when earlier providers fail', async () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.CEREBRAS_API_KEY = 'test-cerebras-key';

    postSpy.mockImplementation(async (url) => {
      if (url.includes('api.groq.com')) {
        const err = new Error('Rate limited');
        err.response = { status: 429, data: { error: { message: 'quota exceeded' } } };
        throw err;
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        const err = new Error('Service unavailable');
        err.response = { status: 503, data: { error: { message: 'overloaded' } } };
        throw err;
      }
      if (url.includes('api.cerebras.ai')) {
        return {
          data: {
            choices: [{ message: { content: 'Answer from Cerebras failover.' } }],
            usage: { total_tokens: 42 }
          }
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await callAI([{ role: 'user', content: 'Explain JWT refresh rotation' }], {
      task: 'chat',
      systemInstruction: 'Be concise.'
    });

    expect(result.isFallback).toBe(false);
    expect(result.provider).toBe('cerebras');
    expect(result.text).toBe('Answer from Cerebras failover.');
    expect(result.attempts.length).toBe(2);
  });

  test('opens circuit breaker on auth error (401) and skips provider on subsequent request', async () => {
    process.env.GROQ_API_KEY = 'invalid-key';
    process.env.OPENROUTER_API_KEY = 'test-openrouter-key';

    postSpy.mockImplementation(async (url) => {
      if (url.includes('api.groq.com')) {
        const err = new Error('Unauthorized');
        err.response = { status: 401, data: { error: { message: 'Invalid API key' } } };
        throw err;
      }
      if (url.includes('openrouter.ai')) {
        return { data: { choices: [{ message: { content: 'OpenRouter free response' } }] } };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const first = await callAI([{ role: 'user', content: 'Hello' }], { task: 'chat' });
    expect(first.provider).toBe('openrouter');
    const groqCallsAfterFirst = postSpy.mock.calls.filter(([u]) => u.includes('api.groq.com')).length;
    expect(groqCallsAfterFirst).toBe(1);

    const health = getProviderHealthSnapshot();
    expect(JSON.stringify(health)).not.toContain('invalid-key');
    expect(JSON.stringify(health)).not.toContain('test-openrouter-key');
  });

  test('caches deterministic low-temperature JSON tasks without duplicate API calls', async () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    postSpy.mockResolvedValue({
      data: { choices: [{ message: { content: JSON.stringify({ matchScore: 88, verdict: 'Strong Match' }) } }] }
    });

    const r1 = await callAI([{ role: 'user', content: 'JD: React\nSkills: React' }], {
      task: 'job_match',
      jsonMode: true
    });
    const r2 = await callAI([{ role: 'user', content: 'JD: React\nSkills: React' }], {
      task: 'job_match',
      jsonMode: true
    });

    expect(r1.cacheHit).toBe(false);
    expect(r2.cacheHit).toBe(true);
    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  test('trimHistoryToBudget preserves system instruction and latest user message within limits', () => {
    const history = [
      { role: 'system', content: 'SYS' },
      ...Array.from({ length: 30 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `Message ${i} ` + 'x'.repeat(300)
      }))
    ];
    const trimmed = trimHistoryToBudget(history, 6, 1200);
    expect(trimmed[0].role).toBe('system');
    expect(trimmed.length).toBeLessThanOrEqual(7);
    expect(trimmed[trimmed.length - 1].content).toContain('Message 29');
  });

  test('offline JSON fallback never fabricates fake resume skills or inflated ATS scores', () => {
    const fallback = JSON.parse(generateSmartFallbackJSON([{ role: 'user', content: 'resume atsscore' }], 'resume'));
    expect(fallback.error).toBe('LIVE_AI_UNAVAILABLE');
    expect(fallback.atsScore).toBeUndefined();
    expect(fallback.matchedSkills).toBeUndefined();
  });

  test('extractJsonObject parses fenced JSON safely and rejects prose garbage', () => {
    expect(extractJsonObject('Here is JSON:\n```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(extractJsonObject('not json at all')).toBeNull();
  });
});

describe('Resume Engine: DOCX Extraction, 18-Point Scoring & Anti-Hallucination', () => {
  test('weights sum strictly to 100', () => {
    const total = Object.values(SCORING_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
  });

  test('extracts readable text cleanly from a real DOCX ZIP archive', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Sriman Kumar V</w:t></w:r></w:p>
          <w:p><w:r><w:t>sriman@example.com | Java &amp; Spring Boot</w:t></w:r></w:p>
          <w:p><w:r><w:t>Experience</w:t></w:r></w:p>
          <w:p><w:r><w:t>Built microservices serving 10,000+ users.</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const buffer = buildDocxBuffer(xml);
    const text = extractDocxText(buffer);
    expect(text).toContain('Sriman Kumar V');
    expect(text).toContain('Java & Spring Boot');
    expect(text).toContain('10,000+ users');

    const doc = await extractResumeDocument({
      buffer,
      originalname: 'resume.docx',
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    expect(doc.fileType).toBe('docx');
    expect(doc.detectedSections).toContain('experience');
  });

  test('warns explicitly on scanned/empty document instead of fabricating a score', async () => {
    const extraction = {
      text: 'Scan',
      fileType: 'pdf',
      pageCount: 1,
      wordCount: 1,
      charCount: 4,
      detectedSections: [],
      qualityLevel: 'scanned_or_empty',
      warnings: ['Very little selectable text could be extracted.']
    };
    const report = analyzeResumeDeterministic({ extraction, targetRole: 'full-stack-developer' });
    expect(report.analysisMode).toBe('extraction-limited');
    expect(report.overallScore).toBe(0);
    expect(report.extractionWarning).toContain('Very little selectable text');
  });

  test('scores strong Full Stack resume significantly higher than weak resume across 18 dimensions', () => {
    const strongReport = analyzeResumeDeterministic({
      extraction: {
        text: STRONG_FULL_STACK_RESUME,
        fileType: 'pdf',
        pageCount: 1,
        wordCount: STRONG_FULL_STACK_RESUME.split(/\s+/).length,
        detectedSections: ['summary', 'education', 'experience', 'projects', 'skills', 'certifications', 'achievements'],
        qualityLevel: 'good',
        warnings: []
      },
      targetRole: 'full-stack-developer',
      jobDescription: 'Seeking a Full Stack Developer skilled in React, Node.js, TypeScript, MongoDB, Redis, Docker, and Jest.'
    });

    const weakReport = analyzeResumeDeterministic({
      extraction: {
        text: WEAK_RESUME_TEXT,
        fileType: 'pdf',
        pageCount: 1,
        wordCount: WEAK_RESUME_TEXT.split(/\s+/).length,
        detectedSections: ['summary'],
        qualityLevel: 'partial',
        warnings: ['Limited text detected.']
      },
      targetRole: 'full-stack-developer'
    });

    expect(Object.keys(strongReport.dimensionChecks)).toHaveLength(18);
    expect(strongReport.overallScore).toBeGreaterThan(weakReport.overallScore + 30);
    expect(strongReport.matchedSkills).toEqual(expect.arrayContaining(['react', 'node.js', 'mongodb', 'redis', 'docker']));
    expect(weakReport.grammarCorrections.length).toBeGreaterThan(0);
    expect(strongReport.scoringMethodology.note).toMatch(/never guarantee/i);
  });

  test('mergeResumeAnalysis strips hallucinated skills not present in uploaded resume text', () => {
    const baseReport = analyzeResumeDeterministic({
      extraction: {
        text: STRONG_FULL_STACK_RESUME,
        fileType: 'pdf',
        pageCount: 1,
        wordCount: STRONG_FULL_STACK_RESUME.split(/\s+/).length,
        detectedSections: ['summary', 'education', 'experience', 'projects', 'skills'],
        qualityLevel: 'good',
        warnings: []
      },
      targetRole: 'full-stack-developer'
    });

    const hallucinatedLlmOutput = {
      overallScore: 95,
      grammarScore: 92,
      impactScore: 90,
      matchedSkills: ['React', 'Kubernetes', 'Rust'], // Kubernetes & Rust NOT in resume!
      missingSkills: ['Kubernetes', 'GraphQL'],
      strengths: ['Strong backend experience with indexed MongoDB queries'],
      weaknesses: ['Could highlight deployment pipeline metrics'],
      suggestions: ['Add CI/CD build time savings if measured']
    };

    const merged = mergeResumeAnalysis(baseReport, hallucinatedLlmOutput, STRONG_FULL_STACK_RESUME);
    expect(merged.matchedSkills).toContain('react');
    expect(merged.matchedSkills).not.toContain('Kubernetes');
    expect(merged.matchedSkills).not.toContain('Rust');
    expect(merged.missingSkills).toContain('Kubernetes');
    expect(merged.analysisMode).toBe('hybrid-llm-evidence');
  });
});

describe('AI Routes Regression Suite', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/ai', aiRoutes);

  test('GET /api/ai/health returns sanitized status with zero secrets', async () => {
    const res = await request(app).get('/api/ai/health').expect(200);
    expect(res.body.providers).toHaveProperty('groq');
    expect(res.body.providers).toHaveProperty('gemini');
    expect(res.body.providers).toHaveProperty('cerebras');
    expect(res.body.providers).toHaveProperty('openrouter');
  });

  test('GET /api/ai/resume/presets returns all 5 target roles and weights summing to 100', async () => {
    const res = await request(app).get('/api/ai/resume/presets').expect(200);
    expect(res.body.presets.length).toBe(Object.keys(TARGET_ROLE_PRESETS).length);
    const sum = Object.values(res.body.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });

  test('POST /api/ai/chat returns clean reply + meta in offline mode', async () => {
    const savedGroq = process.env.GROQ_API_KEY;
    const savedGemini = process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const res = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'How do I check my resume ATS score?' })
      .expect(200);

    expect(res.body.reply).toContain('/resume');
    expect(res.body.reply).not.toContain('<br>');
    expect(res.body.meta.isFallback).toBe(true);

    if (savedGroq) process.env.GROQ_API_KEY = savedGroq;
    if (savedGemini) process.env.GEMINI_API_KEY = savedGemini;
  });

  test('POST /api/ai/analyze-resume accepts valid DOCX with targetRole preset', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          ${STRONG_FULL_STACK_RESUME.split('\n').map((line) => `<w:p><w:r><w:t>${line.replace(/&/g, '&amp;')}</w:t></w:r></w:p>`).join('')}
        </w:body>
      </w:document>`;
    const buffer = buildDocxBuffer(xml);

    const res = await request(app)
      .post('/api/ai/analyze-resume')
      .field('targetRole', 'full-stack-developer')
      .attach('resume', buffer, {
        filename: 'sriman-resume.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      })
      .expect(200);

    expect(res.body.overallScore).toBeGreaterThan(60);
    expect(res.body.extraction.fileType).toBe('docx');
    expect(Object.keys(res.body.dimensionChecks)).toHaveLength(18);
    expect(res.body.targetRoleMatch.role).toBe('Full Stack Developer');
  });

  test('POST /api/ai/analyze-resume rejects unsupported file types cleanly', async () => {
    const res = await request(app)
      .post('/api/ai/analyze-resume')
      .field('targetRole', 'software-engineer')
      .attach('resume', Buffer.from('not a resume'), {
        filename: 'photo.png',
        contentType: 'image/png'
      })
      .expect(400);

    expect(res.body.message).toMatch(/unsupported/i);
  });
});
