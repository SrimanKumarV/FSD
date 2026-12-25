const zlib = require('zlib');
const pdfParse = require('pdf-parse');

/**
 * Configurable weighted scoring rubric summing strictly to 100.
 * Never claims an ATS score guarantees selection.
 */
const SCORING_WEIGHTS = {
  atsCompatibility: 20,
  technicalSkillRelevance: 20,
  experienceAndAchievements: 20,
  projectQuality: 15,
  educationAndCertifications: 10,
  contentQualityAndReadability: 15
};

const SCORING_METHODOLOGY_NOTE =
  'Weighted rubric (sum = 100): ATS Compatibility (20%), Technical Skill Relevance (20%), Experience & Achievements (20%), Project Quality (15%), Education & Certifications (10%), Content Quality & Readability (15%). Scores are diagnostic indicators only and never guarantee shortlisting or selection.';

/**
 * Target-role keyword and expectation presets for rapid role-specific evaluation.
 */
const TARGET_ROLE_PRESETS = {
  'full-stack-developer': {
    id: 'full-stack-developer',
    label: 'Full Stack Developer',
    coreSkills: ['javascript', 'typescript', 'react', 'node.js', 'express', 'rest api', 'sql', 'mongodb', 'git', 'html', 'css'],
    preferredSkills: ['docker', 'redis', 'ci/cd', 'testing', 'jest', 'aws', 'next.js', 'postgresql', 'graphql', 'authentication', 'jwt'],
    summaryFocus: 'end-to-end web application development, API design, database modeling, and deployment reliability'
  },
  'java-developer': {
    id: 'java-developer',
    label: 'Java Developer',
    coreSkills: ['java', 'spring boot', 'sql', 'rest api', 'git', 'oop', 'data structures', 'maven', 'junit'],
    preferredSkills: ['microservices', 'docker', 'kubernetes', 'kafka', 'redis', 'postgresql', 'hibernate', 'jpa', 'ci/cd', 'aws'],
    summaryFocus: 'backend service development with Java and Spring Boot, database performance, testing, and clean OOP design'
  },
  'software-engineer': {
    id: 'software-engineer',
    label: 'Software Engineer',
    coreSkills: ['data structures', 'algorithms', 'git', 'sql', 'rest api', 'testing', 'debugging', 'oop', 'linux'],
    preferredSkills: ['system design', 'docker', 'ci/cd', 'python', 'java', 'javascript', 'typescript', 'cloud', 'distributed systems'],
    summaryFocus: 'problem solving, software architecture, automated testing, and reliable production engineering'
  },
  'data-analyst': {
    id: 'data-analyst',
    label: 'Data Analyst',
    coreSkills: ['sql', 'excel', 'python', 'data visualization', 'statistics', 'power bi', 'tableau', 'pandas'],
    preferredSkills: ['etl', 'numpy', 'a/b testing', 'data cleaning', 'postgresql', 'bigquery', 'storytelling', 'dashboard'],
    summaryFocus: 'data cleaning, SQL analysis, statistical rigor, and actionable business reporting'
  },
  'ai-ml-engineer': {
    id: 'ai-ml-engineer',
    label: 'AI/ML Engineer',
    coreSkills: ['python', 'machine learning', 'deep learning', 'pytorch', 'tensorflow', 'scikit-learn', 'pandas', 'numpy', 'sql'],
    preferredSkills: ['llm', 'nlp', 'rag', 'transformers', 'docker', 'mlops', 'fastapi', 'evaluation', 'vector database', 'git'],
    summaryFocus: 'model development, rigorous offline evaluation, data pipelines, and production ML deployment'
  }
};

// Known technical skill dictionary for deterministic JD & resume extraction
const KNOWN_SKILLS = [
  'javascript', 'typescript', 'react', 'next.js', 'vue', 'angular', 'node.js', 'express',
  'python', 'django', 'flask', 'fastapi', 'java', 'spring boot', 'spring', 'hibernate', 'jpa',
  'c++', 'c#', 'go', 'golang', 'rust', 'kotlin', 'swift', 'php', 'ruby',
  'html', 'css', 'tailwind', 'redux', 'graphql', 'rest api', 'grpc', 'websocket', 'socket.io',
  'sql', 'mysql', 'postgresql', 'mongodb', 'redis', 'sqlite', 'oracle', 'elasticsearch', 'dynamodb',
  'docker', 'kubernetes', 'aws', 'azure', 'gcp', 'ci/cd', 'github actions', 'jenkins', 'terraform', 'linux',
  'git', 'github', 'jira', 'agile', 'scrum', 'testing', 'jest', 'junit', 'pytest', 'cypress', 'playwright',
  'jwt', 'oauth', 'authentication', 'microservices', 'distributed systems', 'kafka', 'rabbitmq', 'nginx',
  'system design', 'oop', 'data structures', 'algorithms', 'debugging', 'maven', 'gradle',
  'machine learning', 'deep learning', 'pytorch', 'tensorflow', 'scikit-learn', 'pandas', 'numpy',
  'nlp', 'llm', 'rag', 'transformers', 'mlops', 'vector database', 'computer vision', 'opencv',
  'excel', 'power bi', 'tableau', 'data visualization', 'statistics', 'etl', 'a/b testing', 'data cleaning',
  'bigquery', 'spark', 'hadoop', 'airflow', 'storytelling', 'dashboard', 'evaluation', 'cloud',
  'webrtc', 'firebase', 'cloudinary'
];

const SOFT_SKILLS = [
  'communication', 'leadership', 'teamwork', 'collaboration', 'problem solving', 'mentoring',
  'ownership', 'adaptability', 'time management', 'critical thinking', 'presentation',
  'stakeholder management', 'cross-functional', 'analytical'
];

const STRONG_ACTION_VERBS = [
  'architected', 'built', 'created', 'designed', 'developed', 'engineered', 'implemented',
  'launched', 'led', 'optimized', 'reduced', 'improved', 'increased', 'automated', 'migrated',
  'deployed', 'delivered', 'scaled', 'resolved', 'refactored', 'integrated', 'analyzed',
  'streamlined', 'accelerated', 'established', 'spearheaded', 'mentored', 'validated', 'shipped'
];

const WEAK_PHRASES = [
  'responsible for', 'worked on', 'helped with', 'assisted in', 'involved in',
  'tasked with', 'did various', 'good knowledge of', 'hard working', 'hardworking',
  'passionate about', 'team player', 'go-getter', 'synergy', 'think outside the box'
];

const SECTION_PATTERNS = {
  summary: /(?:^|\n)\s*(?:professional\s+summary|summary|profile|objective|about\s+me|career\s+objective)\b/i,
  education: /(?:^|\n)\s*(?:education|academic\s+background|academics|qualifications)\b/i,
  experience: /(?:^|\n)\s*(?:work\s+experience|professional\s+experience|experience|employment\s+history)\b/i,
  internships: /(?:^|\n)\s*(?:internships?|industrial\s+training|co-?op)\b/i,
  skills: /(?:^|\n)\s*(?:technical\s+skills|skills|core\s+competencies|tech\s+stack|technologies)\b/i,
  projects: /(?:^|\n)\s*(?:projects|academic\s+projects|personal\s+projects|key\s+projects|selected\s+projects)\b/i,
  certifications: /(?:^|\n)\s*(?:certifications?|licenses?\s*(?:&|and)\s*certifications?|courses?)\b/i,
  achievements: /(?:^|\n)\s*(?:achievements?|awards?|honors?|accomplishments?|publications?|hackathons?)\b/i
};

function clampScore(value, min = 0, max = 100) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function scoreToStars(score) {
  const raw = (clampScore(score) / 100) * 5;
  return Math.max(1, Math.min(5, Math.round(raw * 2) / 2));
}

function scoreToRating(score) {
  if (score >= 85) return 'Excellent Match';
  if (score >= 72) return 'Strong Match';
  if (score >= 58) return 'Good Match';
  if (score >= 42) return 'Fair Match';
  return 'Poor Match';
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(haystackLower, term) {
  if (!term) return false;
  const escaped = escapeRegExp(term.toLowerCase());
  const prefix = /^[a-z0-9]/.test(term) ? '\\b' : '';
  const suffix = /[a-z0-9]$/.test(term) ? '\\b' : '';
  try {
    return new RegExp(`${prefix}${escaped}${suffix}`, 'i').test(haystackLower);
  } catch {
    return haystackLower.includes(term.toLowerCase());
  }
}

/**
 * Minimal, zero-dependency, zip-bomb-safe DOCX text extractor.
 * Reads word/document.xml (plus headers/footers) directly using Node's built-in zlib.
 */
function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractTextFromWordXml(xml) {
  if (!xml) return '';
  // Preserve structural breaks: paragraphs, table rows, line breaks, and tabs
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<w:tab[^>]*\/>/g, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(withBreaks)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractZipEntriesFromBuffer(buffer, targetPattern, { maxEntries = 250, maxTotalUncompressed = 15 * 1024 * 1024 } = {}) {
  // Locate End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid DOCX archive (missing ZIP directory).');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries > maxEntries) {
    throw new Error('DOCX archive contains too many entries.');
  }

  let offset = cdOffset;
  let totalRead = 0;
  const extracted = [];

  for (let i = 0; i < totalEntries && offset + 46 <= buffer.length; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    if (!targetPattern.test(name)) continue;
    if (uncompressedSize > maxTotalUncompressed || totalRead + uncompressedSize > maxTotalUncompressed) {
      throw new Error('DOCX content exceeds safe extraction size limit.');
    }
    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) continue;

    const slice = buffer.subarray(dataStart, dataEnd);
    let raw;
    if (compressionMethod === 0) {
      raw = slice;
    } else if (compressionMethod === 8) {
      raw = zlib.inflateRawSync(slice, { maxOutputLength: maxTotalUncompressed });
    } else {
      continue;
    }
    totalRead += raw.length;
    extracted.push({ name, text: raw.toString('utf8') });
  }

  return extracted;
}

function extractDocxText(buffer) {
  const entries = extractZipEntriesFromBuffer(
    buffer,
    /^word\/(document|header\d+|footer\d+)\.xml$/i
  );
  const ordered = entries.sort((a, b) => {
    const rank = (n) => (/^word\/header/i.test(n) ? 0 : /^word\/document/i.test(n) ? 1 : 2);
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
  });
  const combined = ordered.map((e) => extractTextFromWordXml(e.text)).filter(Boolean).join('\n\n');
  if (!combined) {
    throw new Error('No readable text found in DOCX file.');
  }
  return combined;
}

function cleanExtractedText(raw) {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts text and extraction-quality diagnostics from PDF, DOCX, or TXT buffers.
 */
async function extractResumeDocument(file) {
  if (!file || !file.buffer) {
    throw new Error('Resume file buffer is required.');
  }
  const mime = String(file.mimetype || '').toLowerCase();
  const originalName = String(file.originalname || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || originalName.endsWith('.pdf');
  const isDocx =
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    originalName.endsWith('.docx');
  const isTxt = mime === 'text/plain' || originalName.endsWith('.txt');

  if (!isPdf && !isDocx && !isTxt) {
    const err = new Error('Unsupported file format. Please upload a PDF or DOCX resume.');
    err.status = 400;
    throw err;
  }

  let rawText = '';
  let pageCount = 1;
  let fileType = isPdf ? 'pdf' : isDocx ? 'docx' : 'txt';
  const warnings = [];

  if (isPdf) {
    const pdfData = await pdfParse(file.buffer);
    rawText = pdfData?.text || '';
    pageCount = pdfData?.numpages || 1;
  } else if (isDocx) {
    rawText = extractDocxText(file.buffer);
    pageCount = Math.max(1, Math.ceil(rawText.split(/\s+/).length / 450));
  } else {
    rawText = file.buffer.toString('utf8');
    pageCount = Math.max(1, Math.ceil(rawText.split(/\s+/).length / 450));
  }

  const text = cleanExtractedText(rawText);
  const words = text ? text.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const charCount = text.length;

  const detectedSections = Object.entries(SECTION_PATTERNS)
    .filter(([, regex]) => regex.test(text))
    .map(([name]) => name);

  let qualityLevel = 'good';
  if (charCount < 80 || wordCount < 15) {
    qualityLevel = 'scanned_or_empty';
    warnings.push(
      'Very little selectable text could be extracted. This file may be a scanned image PDF or locked document. OCR is not enabled on this server — please upload a text-selectable PDF or DOCX for an accurate evaluation.'
    );
  } else if (wordCount < 90 || detectedSections.length < 2) {
    qualityLevel = 'partial';
    warnings.push(
      'Limited text or few standard section headings were detected. Some columns, graphics, or tables may not have extracted completely.'
    );
  }
  if (pageCount > 3) {
    warnings.push(`Resume spans ${pageCount} pages. For most early-career and mid-level roles, 1–2 concise pages perform best.`);
  }
  if (/[|]{2,}/.test(text) || text.split('\n').some((l) => l.split('|').length > 4)) {
    warnings.push('Table-like formatting was detected. Some older ATS parsers struggle to read multi-column tables.');
  }

  return {
    text,
    fileType,
    pageCount,
    wordCount,
    charCount,
    detectedSections,
    qualityLevel,
    warnings
  };
}

function extractSkillsFromText(text) {
  const lower = String(text || '').toLowerCase();
  return KNOWN_SKILLS.filter((skill) => containsTerm(lower, skill));
}

function extractSoftSkillsFromText(text) {
  const lower = String(text || '').toLowerCase();
  return SOFT_SKILLS.filter((skill) => containsTerm(lower, skill));
}

function extractBullets(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines
    .filter((l) => /^([-•*▪▸◦●]|\d+[.)])\s+/.test(l))
    .map((l) => l.replace(/^([-•*▪▸◦●]|\d+[.)])\s+/, '').trim())
    .filter((l) => l.length >= 18 && l.length <= 320);
}

function hasQuantifiedMetric(line) {
  return /(\d+%|\$\s*\d+|\b\d+[+xXkKmMbB]?\s*(?:users|requests|ms|seconds|minutes|hours|days|projects|apis|endpoints|tests|clients|customers|students|commits|stars|reduction|faster|latency|uptime|revenue|throughput|pages|records|bugs|issues)\b|\b\d{1,3}(?:,\d{3})+\b)/i.test(line);
}

function findWeakPhrases(text) {
  const lower = String(text || '').toLowerCase();
  return WEAK_PHRASES.filter((phrase) => lower.includes(phrase));
}

function findGrammarAndLanguageIssues(text, bullets) {
  const issues = [];
  if (/\bi\b/.test(text.replace(/https?:\/\/\S+/g, ''))) {
    issues.push({
      issue: 'First-person pronoun ("I") detected',
      suggestion: 'Remove first-person pronouns in resume bullets (start directly with an action verb).',
      severity: 'medium'
    });
  }
  const weakFound = findWeakPhrases(text);
  if (weakFound.length > 0) {
    issues.push({
      issue: `Passive or cliché phrasing found: ${weakFound.slice(0, 4).map((w) => `"${w}"`).join(', ')}`,
      suggestion: 'Replace passive phrases with concrete action verbs stating what you built, changed, or measured.',
      severity: 'medium'
    });
  }
  if (/  {2,}/.test(text)) {
    issues.push({
      issue: 'Inconsistent extra spacing detected',
      suggestion: 'Normalize spacing between words and section lines for cleaner parsing and readability.',
      severity: 'low'
    });
  }
  const veryLongBullets = bullets.filter((b) => b.split(/\s+/).length > 34);
  if (veryLongBullets.length > 0) {
    issues.push({
      issue: `${veryLongBullets.length} bullet point(s) exceed 34 words`,
      suggestion: 'Tighten overly long bullets to 1–2 concise lines (15–28 words) so recruiters can scan impact quickly.',
      severity: 'low'
    });
  }
  return issues;
}

function buildBulletImprovements(bullets) {
  const improvements = [];
  for (const bullet of bullets) {
    const lower = bullet.toLowerCase();
    const matchedWeak = WEAK_PHRASES.find((p) => lower.includes(p));
    const hasMetric = hasQuantifiedMetric(bullet);
    if (matchedWeak || !hasMetric) {
      let rewriteHint = bullet;
      if (matchedWeak) {
        rewriteHint = bullet.replace(new RegExp(escapeRegExp(matchedWeak), 'i'), 'Delivered');
      }
      const after = hasMetric
        ? rewriteHint
        : `${rewriteHint.replace(/\.$/, '')}, measured by [insert real metric: e.g., latency reduced, users served, or test coverage].`;
      improvements.push({
        before: bullet,
        after,
        reason: matchedWeak
          ? `Starts with weak phrase "${matchedWeak}" instead of a direct ownership verb${!hasMetric ? ' and lacks a measurable outcome' : ''}.`
          : 'Describes work completed without a quantifiable result or scale indicator. Recruiters look for verifiable impact.'
      });
    }
    if (improvements.length >= 5) break;
  }
  return improvements;
}

function buildProjectImprovements(text, bullets) {
  const projectIdx = text.search(SECTION_PATTERNS.projects);
  if (projectIdx === -1) return [];
  const slice = text.slice(projectIdx, projectIdx + 1200);
  const projectLines = slice.split('\n').map((l) => l.trim()).filter((l) => l.length > 20).slice(1, 10);
  const items = [];
  for (const line of projectLines) {
    const clean = line.replace(/^([-•*▪▸◦●]|\d+[.)])\s+/, '').trim();
    if (clean.length < 25 || /^github|live demo|tech stack/i.test(clean)) continue;
    const hasMetric = hasQuantifiedMetric(clean);
    const hasLink = /github\.com|https?:\/\//i.test(slice);
    if (!hasMetric || !hasLink) {
      items.push({
        evidence: clean.slice(0, 180),
        recommendation: !hasMetric
          ? 'Add real technical scope or outcome (e.g., dataset size, response time, concurrent users, or automated tests written) — only using numbers you actually measured.'
          : 'Include a working repository or live demo link so reviewers can verify the implementation.',
        whyItMatters: 'Specific outcomes and verifiable links turn a project listing into proof of engineering ability.'
      });
    }
    if (items.length >= 3) break;
  }
  if (items.length === 0 && bullets.length > 0 && !/github\.com/i.test(text)) {
    items.push({
      evidence: 'Projects section present without GitHub/demo URL',
      recommendation: 'Add verified GitHub repository or live deployment URLs for your strongest projects.',
      whyItMatters: 'Hiring managers frequently inspect code quality directly for entry-level and full-stack roles.'
    });
  }
  return items;
}

function resolveTargetRole(targetRoleInput, jobDescription) {
  const normalized = String(targetRoleInput || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (normalized && TARGET_ROLE_PRESETS[normalized]) {
    return TARGET_ROLE_PRESETS[normalized];
  }
  // Match by label
  for (const preset of Object.values(TARGET_ROLE_PRESETS)) {
    if (preset.label.toLowerCase() === String(targetRoleInput || '').trim().toLowerCase()) {
      return preset;
    }
  }
  // Infer from job description if no explicit preset chosen
  const jdLower = String(jobDescription || '').toLowerCase();
  if (/data analyst|power bi|tableau/.test(jdLower)) return TARGET_ROLE_PRESETS['data-analyst'];
  if (/machine learning|deep learning|pytorch|tensorflow|\bllm\b/.test(jdLower)) return TARGET_ROLE_PRESETS['ai-ml-engineer'];
  if (/spring boot|java developer/.test(jdLower)) return TARGET_ROLE_PRESETS['java-developer'];
  if (/full[- ]?stack|react.*node|mern/.test(jdLower)) return TARGET_ROLE_PRESETS['full-stack-developer'];
  return null;
}

/**
 * Full deterministic, evidence-based 18-point resume evaluator.
 * Produces zero hallucinations and grounds every finding in actual extracted text.
 */
function analyzeResumeDeterministic({ extraction, jobDescription = '', targetRole = '' }) {
  const text = extraction?.text || '';
  const lower = text.toLowerCase();
  const wordCount = extraction?.wordCount || 0;
  const detectedSections = extraction?.detectedSections || [];
  const bullets = extractBullets(text);

  // If extraction is scanned/empty, refuse to invent a misleading score
  if (extraction?.qualityLevel === 'scanned_or_empty') {
    return {
      analysisMode: 'extraction-limited',
      extractionWarning: extraction.warnings.join(' '),
      extraction: {
        fileType: extraction.fileType,
        pageCount: extraction.pageCount,
        wordCount: extraction.wordCount,
        qualityLevel: extraction.qualityLevel,
        detectedSections,
        warnings: extraction.warnings
      },
      atsScore: 0,
      overallScore: 0,
      stars: 1,
      grammarScore: 0,
      impactScore: 0,
      rating: 'Insufficient Readable Text',
      scoringMethodology: { weights: SCORING_WEIGHTS, note: SCORING_METHODOLOGY_NOTE },
      categoryScores: {},
      matchedSkills: [],
      missingSkills: [],
      strengths: [],
      weaknesses: extraction.warnings,
      suggestions: ['Export your resume directly from Word, Google Docs, or LaTeX as a text-selectable PDF or DOCX and re-upload.'],
      missingInformation: ['Readable resume content could not be extracted.'],
      grammarCorrections: [],
      bulletImprovements: [],
      projectImprovements: [],
      keywordRecommendations: [],
      priorityPlan: [
        {
          priority: 'P1',
          action: 'Upload a text-selectable PDF or DOCX file',
          why: 'ATS parsers cannot read scanned images without embedded text.'
        }
      ],
      suggestedSummary: '',
      targetRoleMatch: { role: targetRole || 'Not specified', alignmentScore: 0, summary: 'Upload readable text to evaluate role alignment.' },
      dimensionChecks: {}
    };
  }

  // Contact info checks
  const hasEmail = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text);
  const hasPhone = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)\d{3,5}[\s.-]?\d{3,5}/.test(text);
  const hasLinkedIn = /linkedin\.com\/in\/[^\s)]+/i.test(text);
  const hasGitHub = /github\.com\/[^\s)]+/i.test(text);
  const contactScoreRaw = (hasEmail ? 35 : 0) + (hasPhone ? 25 : 0) + (hasLinkedIn ? 20 : 0) + (hasGitHub ? 20 : 0);

  // Sections & skills
  const hasSummary = detectedSections.includes('summary');
  const hasEducation = detectedSections.includes('education');
  const hasExperience = detectedSections.includes('experience');
  const hasInternships = detectedSections.includes('internships') || /\bintern\b|\binternship\b/i.test(text);
  const hasSkillsSection = detectedSections.includes('skills');
  const hasProjects = detectedSections.includes('projects');
  const hasCertifications = detectedSections.includes('certifications') || /\bcertif(?:ied|icate|ication)\b|\baws certified\b|\bcoursera\b|\budemy\b/i.test(text);
  const hasAchievements = detectedSections.includes('achievements') || /\baward\b|\bhackathon\b|\bfinalist\b|\bwinner\b|\btop\s+\d+%\b/i.test(text);

  const resumeSkills = extractSkillsFromText(text);
  const softSkills = extractSoftSkillsFromText(text);
  const preset = resolveTargetRole(targetRole, jobDescription);
  const jdSkills = jobDescription.trim() ? extractSkillsFromText(jobDescription) : [];

  // Target keyword set combines JD skills (primary) and target role preset core/preferred skills
  const targetKeywords = [...new Set([
    ...jdSkills,
    ...(preset ? preset.coreSkills : []),
    ...(preset ? preset.preferredSkills.slice(0, 6) : [])
  ])];

  const matchedSkills = targetKeywords.length > 0
    ? targetKeywords.filter((k) => containsTerm(lower, k))
    : resumeSkills;
  const missingSkills = targetKeywords.length > 0
    ? targetKeywords.filter((k) => !containsTerm(lower, k))
    : [];

  // Quantifiable impact & action verbs
  const quantifiedBullets = bullets.filter(hasQuantifiedMetric);
  const strongVerbBullets = bullets.filter((b) =>
    STRONG_ACTION_VERBS.some((v) => new RegExp(`^${v}\\b`, 'i').test(b))
  );
  const metricRatio = bullets.length > 0 ? quantifiedBullets.length / bullets.length : 0;
  const verbRatio = bullets.length > 0 ? strongVerbBullets.length / bullets.length : 0;
  const impactScore = clampScore(
    (bullets.length > 0 ? 25 : 5) +
    Math.min(45, metricRatio * 90) +
    Math.min(30, verbRatio * 55)
  );

  // Career progression / dates
  const yearMatches = text.match(/\b(20\d{2}|19\d{2})\b/g) || [];
  const uniqueYears = [...new Set(yearMatches)].sort();
  const hasProgression = uniqueYears.length >= 2;

  // Grammar & readability
  const grammarIssues = findGrammarAndLanguageIssues(text, bullets);
  const weakFound = findWeakPhrases(text);
  const lengthOk = wordCount >= 180 && wordCount <= 950;
  const grammarScore = clampScore(
    94 -
    weakFound.length * 4 -
    grammarIssues.filter((g) => g.severity === 'medium').length * 6 -
    grammarIssues.filter((g) => g.severity === 'low').length * 3 -
    (wordCount < 150 ? 15 : 0)
  );

  // Weighted category scores (0–100 each)
  const atsCompatibility = clampScore(
    (contactScoreRaw * 0.35) +
    (Math.min(5, detectedSections.length) / 5) * 35 +
    (extraction.warnings.length === 0 ? 20 : Math.max(5, 20 - extraction.warnings.length * 7)) +
    (lengthOk ? 10 : 4)
  );

  const keywordCoverageRatio = targetKeywords.length > 0
    ? matchedSkills.length / targetKeywords.length
    : Math.min(1, resumeSkills.length / 8);
  const technicalSkillRelevance = clampScore(
    keywordCoverageRatio * 80 + (hasSkillsSection ? 12 : 0) + (resumeSkills.length >= 5 ? 8 : resumeSkills.length * 1.5)
  );

  const experienceAndAchievements = clampScore(
    (hasExperience ? 28 : 0) +
    (hasInternships ? 16 : 0) +
    (hasAchievements ? 14 : 0) +
    (hasProgression ? 10 : 0) +
    (impactScore * 0.32)
  );

  const hasProjectLinks = /github\.com|https?:\/\//i.test(text);
  const projectQuality = clampScore(
    (hasProjects ? 42 : 10) +
    (hasProjectLinks ? 18 : 0) +
    (resumeSkills.length >= 4 ? 18 : resumeSkills.length * 4) +
    (quantifiedBullets.length > 0 ? Math.min(22, quantifiedBullets.length * 8) : 4)
  );

  const educationAndCertifications = clampScore(
    (hasEducation ? 55 : 10) +
    (hasCertifications ? 28 : 5) +
    (uniqueYears.length > 0 ? 17 : 0)
  );

  const contentQualityAndReadability = clampScore(
    grammarScore * 0.55 +
    (hasSummary ? 20 : 4) +
    (bullets.length >= 3 ? 15 : bullets.length * 4) +
    (lengthOk ? 10 : 3)
  );

  const overallScore = clampScore(
    (atsCompatibility * SCORING_WEIGHTS.atsCompatibility +
      technicalSkillRelevance * SCORING_WEIGHTS.technicalSkillRelevance +
      experienceAndAchievements * SCORING_WEIGHTS.experienceAndAchievements +
      projectQuality * SCORING_WEIGHTS.projectQuality +
      educationAndCertifications * SCORING_WEIGHTS.educationAndCertifications +
      contentQualityAndReadability * SCORING_WEIGHTS.contentQualityAndReadability) / 100
  );

  const categoryScores = {
    atsCompatibility: { score: atsCompatibility, weight: SCORING_WEIGHTS.atsCompatibility, label: 'ATS Compatibility' },
    technicalSkillRelevance: { score: technicalSkillRelevance, weight: SCORING_WEIGHTS.technicalSkillRelevance, label: 'Technical Skill Relevance' },
    experienceAndAchievements: { score: experienceAndAchievements, weight: SCORING_WEIGHTS.experienceAndAchievements, label: 'Experience & Achievements' },
    projectQuality: { score: projectQuality, weight: SCORING_WEIGHTS.projectQuality, label: 'Project Quality' },
    educationAndCertifications: { score: educationAndCertifications, weight: SCORING_WEIGHTS.educationAndCertifications, label: 'Education & Certifications' },
    contentQualityAndReadability: { score: contentQualityAndReadability, weight: SCORING_WEIGHTS.contentQualityAndReadability, label: 'Content Quality & Readability' }
  };

  // All 18 required dimensions
  const dimensionChecks = {
    contactInformation: { status: contactScoreRaw >= 80 ? 'strong' : contactScoreRaw >= 50 ? 'partial' : 'missing', detail: `Email: ${hasEmail ? 'Yes' : 'No'}, Phone: ${hasPhone ? 'Yes' : 'No'}, LinkedIn: ${hasLinkedIn ? 'Yes' : 'No'}, GitHub: ${hasGitHub ? 'Yes' : 'No'}` },
    professionalSummary: { status: hasSummary ? 'strong' : 'missing', detail: hasSummary ? 'Summary/Objective section detected.' : 'No dedicated professional summary heading found.' },
    education: { status: hasEducation ? 'strong' : 'missing', detail: hasEducation ? 'Education section detected.' : 'No clear Education heading found.' },
    workExperience: { status: hasExperience ? 'strong' : 'missing', detail: hasExperience ? 'Experience section detected.' : 'No formal Work Experience heading found.' },
    internshipExperience: { status: hasInternships ? 'strong' : 'missing', detail: hasInternships ? 'Internship experience referenced.' : 'No internship experience detected.' },
    technicalSkills: { status: resumeSkills.length >= 6 ? 'strong' : resumeSkills.length >= 3 ? 'partial' : 'missing', detail: `${resumeSkills.length} recognized technical skills found.` },
    softSkills: { status: softSkills.length >= 2 ? 'strong' : softSkills.length === 1 ? 'partial' : 'missing', detail: softSkills.length > 0 ? softSkills.join(', ') : 'No explicit soft-skill signals detected.' },
    projects: { status: hasProjects ? 'strong' : 'missing', detail: hasProjects ? `Projects section detected (${hasProjectLinks ? 'with URL' : 'no URL detected'}).` : 'No Projects section detected.' },
    certifications: { status: hasCertifications ? 'strong' : 'missing', detail: hasCertifications ? 'Certifications detected.' : 'No certifications section or credential detected.' },
    achievements: { status: hasAchievements ? 'strong' : 'missing', detail: hasAchievements ? 'Achievements/awards referenced.' : 'No explicit achievements or awards section detected.' },
    quantifiableImpact: { status: quantifiedBullets.length >= 3 ? 'strong' : quantifiedBullets.length >= 1 ? 'partial' : 'missing', detail: `${quantifiedBullets.length} of ${bullets.length} bullet point(s) contain measurable metrics.` },
    grammarAndLanguage: { status: grammarScore >= 82 ? 'strong' : grammarScore >= 65 ? 'partial' : 'needs_work', detail: `${grammarIssues.length} language/style item(s) flagged.` },
    formattingConsistency: { status: extraction.warnings.length === 0 ? 'strong' : 'partial', detail: `${detectedSections.length} standard headings, ${bullets.length} bullet points, ${extraction.pageCount} page(s).` },
    atsCompatibility: { status: atsCompatibility >= 75 ? 'strong' : atsCompatibility >= 55 ? 'partial' : 'needs_work', detail: `ATS structure score: ${atsCompatibility}/100.` },
    roleSpecificRelevance: { status: technicalSkillRelevance >= 70 ? 'strong' : technicalSkillRelevance >= 45 ? 'partial' : 'needs_work', detail: preset ? `Evaluated against ${preset.label}.` : 'Evaluated against provided Job Description.' },
    keywordCoverage: { status: keywordCoverageRatio >= 0.7 ? 'strong' : keywordCoverageRatio >= 0.4 ? 'partial' : 'needs_work', detail: `${matchedSkills.length}/${Math.max(1, targetKeywords.length)} target keywords present.` },
    experienceRelevance: { status: (hasExperience || hasInternships) && technicalSkillRelevance >= 50 ? 'strong' : (hasExperience || hasInternships || hasProjects) ? 'partial' : 'missing', detail: hasExperience || hasInternships ? 'Relevant experience sections detected.' : 'Relying primarily on academic/project work.' },
    careerProgression: { status: hasProgression ? 'strong' : 'partial', detail: uniqueYears.length > 0 ? `Timeline spans ${uniqueYears[0]}–${uniqueYears[uniqueYears.length - 1]}.` : 'No clear year markers detected.' }
  };

  // Strengths & weaknesses grounded in real evidence
  const strengths = [];
  const weaknesses = [];
  const missingInformation = [];

  if (contactScoreRaw >= 80) strengths.push(`Complete contact details detected (email, phone, and profile links).`);
  if (!hasEmail) missingInformation.push('Email address was not detected.');
  if (!hasPhone) missingInformation.push('Phone number was not detected.');
  if (!hasLinkedIn) missingInformation.push('LinkedIn profile URL was not detected.');
  if (!hasGitHub) missingInformation.push('GitHub/portfolio URL was not detected (important for technical roles).');
  if (!hasSummary) missingInformation.push('Dedicated Professional Summary section.');
  if (!hasEducation) missingInformation.push('Clear Education section heading.');
  if (!hasExperience && !hasInternships) missingInformation.push('Work Experience or Internship section.');
  if (!hasProjects) missingInformation.push('Projects section.');
  if (!hasCertifications) missingInformation.push('Certifications section (optional if you hold relevant credentials).');

  if (matchedSkills.length >= 4) {
    strengths.push(`Strong keyword overlap with target role: ${matchedSkills.slice(0, 8).join(', ')}.`);
  }
  if (quantifiedBullets.length >= 2) {
    strengths.push(`Good use of measurable evidence (${quantifiedBullets.length} bullet points include concrete numbers or outcomes).`);
  }
  if (detectedSections.length >= 4) {
    strengths.push(`Clean ATS-friendly structure with ${detectedSections.length} recognized sections (${detectedSections.join(', ')}).`);
  }
  if (grammarScore >= 85) {
    strengths.push('Clear, professional language with few passive or cliché phrases.');
  }

  if (missingSkills.length > 0) {
    weaknesses.push(`Target-role keywords not found in resume: ${missingSkills.slice(0, 8).join(', ')} (only add skills you genuinely possess).`);
  }
  if (quantifiedBullets.length < 2 && bullets.length > 0) {
    weaknesses.push(`Only ${quantifiedBullets.length} of ${bullets.length} bullet points include quantifiable metrics (latency, throughput, users, or test coverage).`);
  }
  if (weakFound.length > 0) {
    weaknesses.push(`Weak/passive phrasing detected: ${weakFound.slice(0, 3).map((w) => `"${w}"`).join(', ')}.`);
  }
  if (!hasSummary) {
    weaknesses.push('No professional summary to quickly orient recruiters to your target role and core strengths.');
  }
  if (!hasProjects && !hasExperience) {
    weaknesses.push('Missing both Experience and Projects sections — recruiters cannot verify hands-on application of skills.');
  }

  const bulletImprovements = buildBulletImprovements(bullets);
  const projectImprovements = buildProjectImprovements(text, bullets);

  // Keyword recommendations strictly distinguishing honest gap-filling
  const keywordRecommendations = missingSkills.slice(0, 10).map((kw) => ({
    keyword: kw,
    reason: `Referenced in ${jdSkills.includes(kw) ? 'the target job description' : `the ${preset?.label || 'target role'} expectations`}, but not found verbatim in your resume. Only include it if you have genuine hands-on experience.`
  }));

  // Priority improvement plan (P1/P2/P3)
  const priorityPlan = [];
  if (!hasEmail || !hasPhone || !hasGitHub) {
    priorityPlan.push({
      priority: 'P1',
      action: `Complete missing contact/profile links (${missingInformation.filter((m) => /Email|Phone|LinkedIn|GitHub/i.test(m)).join(' ') || 'add profile links'})`,
      why: 'Recruiters and ATS systems need working contact and portfolio links to reach you and verify your work.'
    });
  }
  if (quantifiedBullets.length < 2) {
    priorityPlan.push({
      priority: 'P1',
      action: 'Add real, verifiable metrics to your top 3 experience or project bullet points',
      why: 'Quantified outcomes demonstrate concrete engineering impact far more clearly than lists of responsibilities.'
    });
  }
  if (missingSkills.length > 0) {
    priorityPlan.push({
      priority: 'P2',
      action: `Address key target-role gaps (${missingSkills.slice(0, 5).join(', ')}) — add only if genuinely used, or build a focused project to learn them`,
      why: 'Closing verified skill gaps improves both ATS keyword matching and technical interview readiness.'
    });
  }
  if (!hasSummary) {
    priorityPlan.push({
      priority: 'P2',
      action: 'Add a concise 2–3 sentence Professional Summary at the top',
      why: 'Gives hiring managers an immediate snapshot of your verified stack and target role in under 6 seconds.'
    });
  }
  if (weakFound.length > 0 || grammarIssues.length > 0) {
    priorityPlan.push({
      priority: 'P3',
      action: 'Tighten passive phrasing and trim overly long bullets to 1–2 lines',
      why: 'Concise action-oriented writing improves recruiter scan speed and readability.'
    });
  }

  // Grounded summary suggestion (ONLY uses skills actually present in the resume!)
  const verifiedTopSkills = resumeSkills.slice(0, 5);
  const roleLabel = preset?.label || (targetRole ? targetRole.trim() : 'Software Engineer');
  const suggestedSummary = verifiedTopSkills.length > 0
    ? `${hasInternships || hasExperience ? 'Hands-on' : 'Detail-oriented'} ${roleLabel} candidate with practical experience in ${verifiedTopSkills.join(', ')}. ${hasProjects ? 'Demonstrated ability to build and test technical projects end-to-end.' : 'Focused on applying core fundamentals to real-world engineering problems.'} Seeking to contribute to reliable, maintainable systems while growing in ${preset ? preset.summaryFocus : 'production software engineering'}.`
    : '';

  const suggestions = priorityPlan.map((item) => `[${item.priority}] ${item.action} — ${item.why}`);

  return {
    analysisMode: 'deterministic-evidence',
    extraction: {
      fileType: extraction.fileType,
      pageCount: extraction.pageCount,
      wordCount: extraction.wordCount,
      qualityLevel: extraction.qualityLevel,
      detectedSections,
      warnings: extraction.warnings
    },
    extractionWarning: extraction.warnings.length > 0 ? extraction.warnings.join(' ') : null,
    atsScore: atsCompatibility,
    overallScore,
    stars: scoreToStars(overallScore),
    grammarScore,
    impactScore,
    rating: scoreToRating(overallScore),
    scoringMethodology: {
      weights: SCORING_WEIGHTS,
      note: SCORING_METHODOLOGY_NOTE
    },
    categoryScores,
    matchedSkills: matchedSkills.slice(0, 20),
    missingSkills: missingSkills.slice(0, 15),
    strengths: strengths.length > 0 ? strengths : ['Readable document structure successfully extracted.'],
    weaknesses,
    suggestions,
    missingInformation,
    grammarCorrections: grammarIssues,
    bulletImprovements,
    projectImprovements,
    keywordRecommendations,
    priorityPlan,
    suggestedSummary,
    targetRoleMatch: {
      role: roleLabel,
      alignmentScore: technicalSkillRelevance,
      matchedCount: matchedSkills.length,
      targetCount: targetKeywords.length,
      summary: targetKeywords.length > 0
        ? `Matched ${matchedSkills.length} of ${targetKeywords.length} tracked keywords for ${roleLabel}. Never add skills you do not genuinely possess.`
        : `Identified ${resumeSkills.length} technical skills from your resume. Provide a target role or Job Description for sharper gap analysis.`
    },
    dimensionChecks
  };
}

/**
 * Safely merges LLM evaluation output onto the deterministic evidence-based report.
 * Prevents the model from fabricating skills, hiding extraction warnings, or outputting invalid scores.
 */
function mergeResumeAnalysis(baseReport, llmParsed, resumeText) {
  if (!llmParsed || typeof llmParsed !== 'object' || llmParsed.error === 'LIVE_AI_UNAVAILABLE') {
    return baseReport;
  }
  if (baseReport.extraction?.qualityLevel === 'scanned_or_empty') {
    return baseReport;
  }

  const lowerResume = String(resumeText || '').toLowerCase();

  // Only accept LLM-claimed matchedSkills that actually appear verbatim in the resume text
  const verifiedLlmMatched = Array.isArray(llmParsed.matchedSkills)
    ? llmParsed.matchedSkills.filter((s) => typeof s === 'string' && s.trim() && containsTerm(lowerResume, s.trim()))
    : [];

  const mergedMatched = [...new Set([...baseReport.matchedSkills, ...verifiedLlmMatched])].slice(0, 20);
  const llmMissing = Array.isArray(llmParsed.missingSkills)
    ? llmParsed.missingSkills.filter((s) => typeof s === 'string' && s.trim() && !containsTerm(lowerResume, s.trim()))
    : [];
  const mergedMissing = [...new Set([...baseReport.missingSkills, ...llmMissing])].slice(0, 15);

  // Blend scores conservatively (65% deterministic evidence + 35% LLM judgment) for consistency
  const blendedOverall = Number.isFinite(Number(llmParsed.overallScore ?? llmParsed.atsScore))
    ? clampScore(baseReport.overallScore * 0.65 + clampScore(llmParsed.overallScore ?? llmParsed.atsScore) * 0.35)
    : baseReport.overallScore;

  const blendedGrammar = Number.isFinite(Number(llmParsed.grammarScore))
    ? clampScore(baseReport.grammarScore * 0.5 + clampScore(llmParsed.grammarScore) * 0.5)
    : baseReport.grammarScore;

  const blendedImpact = Number.isFinite(Number(llmParsed.impactScore))
    ? clampScore(baseReport.impactScore * 0.5 + clampScore(llmParsed.impactScore) * 0.5)
    : baseReport.impactScore;

  const mergeStringList = (baseList, extraList, limit = 8) => {
    const cleanExtra = Array.isArray(extraList)
      ? extraList.filter((item) => typeof item === 'string' && item.trim().length > 8)
      : [];
    return [...new Set([...cleanExtra, ...baseList])].slice(0, limit);
  };

  return {
    ...baseReport,
    analysisMode: 'hybrid-llm-evidence',
    overallScore: blendedOverall,
    stars: scoreToStars(blendedOverall),
    rating: scoreToRating(blendedOverall),
    grammarScore: blendedGrammar,
    impactScore: blendedImpact,
    matchedSkills: mergedMatched,
    missingSkills: mergedMissing,
    strengths: mergeStringList(baseReport.strengths, llmParsed.strengths, 6),
    weaknesses: mergeStringList(baseReport.weaknesses, llmParsed.weaknesses, 6),
    suggestions: mergeStringList(baseReport.suggestions, llmParsed.suggestions, 8),
    bulletImprovements:
      Array.isArray(llmParsed.bulletImprovements) && llmParsed.bulletImprovements.length > 0
        ? llmParsed.bulletImprovements
            .filter((b) => b && b.before && b.after)
            .slice(0, 5)
        : baseReport.bulletImprovements,
    suggestedSummary:
      typeof llmParsed.suggestedSummary === 'string' && llmParsed.suggestedSummary.trim().length > 30
        ? llmParsed.suggestedSummary.trim()
        : baseReport.suggestedSummary
  };
}

module.exports = {
  SCORING_WEIGHTS,
  SCORING_METHODOLOGY_NOTE,
  TARGET_ROLE_PRESETS,
  extractResumeDocument,
  extractDocxText,
  analyzeResumeDeterministic,
  mergeResumeAnalysis,
  clampScore,
  scoreToRating,
  scoreToStars
};
