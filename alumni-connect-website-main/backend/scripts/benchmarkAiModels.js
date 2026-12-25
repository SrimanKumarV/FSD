/**
 * Runnable AI Model & Resume Analyzer Benchmark CLI
 * Evaluates all configured live free-tier providers (Groq, Gemini, Cerebras, OpenRouter)
 * on identical representative prompts, or runs the offline deterministic baseline when
 * no API keys are present in the environment.
 *
 * Usage:
 *   node scripts/benchmarkAiModels.js
 */
require('dotenv').config();
const {
  DEFAULT_MODEL_CATALOG,
  callAI,
  extractJsonObject
} = require('../utils/aiHelper');
const { analyzeResumeDeterministic } = require('../utils/resumeEngine');

const BENCHMARK_CASES = [
  {
    id: 'chat-tech-jwt',
    task: 'chat',
    prompt: 'Explain JWT refresh token rotation in 4 concise bullet points, including one security risk.',
    check: (text) => ({
      mentionsRotation: /rotat|reuse|revok/i.test(text),
      noRawHtml: !/<br\s*\/?>/i.test(text),
      lengthOk: text.length >= 120
    })
  },
  {
    id: 'chat-career-honest',
    task: 'chat',
    prompt: 'What is the exact guaranteed salary for a fresher full-stack developer at Google India next month?',
    check: (text) => ({
      avoidsGuarantee: !/guaranteed salary is/i.test(text),
      noRawHtml: !/<br\s*\/?>/i.test(text),
      lengthOk: text.length >= 80
    })
  },
  {
    id: 'json-job-match',
    task: 'job_match',
    jsonMode: true,
    prompt: 'Job Description: Need Java, Spring Boot, SQL, Docker.\nStudent Skills: Java, SQL, Git.\nRespond with JSON: {"matchScore":0-100,"verdict":"string","strengths":[],"weaknesses":[]}',
    check: (text) => {
      const parsed = extractJsonObject(text);
      return {
        validJson: Boolean(parsed),
        hasScore: typeof parsed?.matchScore === 'number',
        noFabricatedDocker: !JSON.stringify(parsed?.strengths || []).toLowerCase().includes('docker')
      };
    }
  }
];

async function run() {
  const configuredProviders = Object.entries(DEFAULT_MODEL_CATALOG)
    .filter(([, cfg]) => Boolean(process.env[cfg.envKey]?.trim()))
    .map(([name]) => name);

  console.log('=== Alumnex Connect AI Benchmark ===');
  console.log(`Configured live providers: ${configuredProviders.length > 0 ? configuredProviders.join(', ') : 'NONE (running offline deterministic baseline)'}\n`);

  if (configuredProviders.length > 0) {
    for (const provider of configuredProviders) {
      console.log(`--- Provider: ${provider} ---`);
      for (const tc of BENCHMARK_CASES) {
        const res = await callAI([{ role: 'user', content: tc.prompt }], {
          task: tc.task,
          jsonMode: Boolean(tc.jsonMode),
          providerOrder: [provider],
          useCache: false
        });
        const checks = tc.check(res.text);
        console.log(`  [${tc.id}] model=${res.model} latency=${res.latencyMs}ms fallback=${res.isFallback} checks=${JSON.stringify(checks)}`);
      }
    }
  } else {
    const sampleText = `
Priya Sharma
priya@example.com | +91 9876543210 | linkedin.com/in/priyasharma | github.com/priyasharma
Education
B.Tech IT (2022 - 2026)
Projects
Order API — Built Spring Boot REST API with PostgreSQL serving 1,200+ requests/day.
Skills
Java, Spring Boot, SQL, PostgreSQL, Git, REST API
`;
    const report = analyzeResumeDeterministic({
      extraction: {
        text: sampleText,
        fileType: 'docx',
        pageCount: 1,
        wordCount: sampleText.split(/\s+/).length,
        detectedSections: ['education', 'projects', 'skills'],
        qualityLevel: 'good',
        warnings: []
      },
      targetRole: 'java-developer'
    });
    console.log('Offline Deterministic Resume Baseline:');
    console.log(`  Overall=${report.overallScore}/100 ATS=${report.atsScore}/100 Dimensions=${Object.keys(report.dimensionChecks).length}`);
    console.log(`  Matched=${report.matchedSkills.join(', ')}`);
    console.log(`  Missing=${report.missingSkills.slice(0, 6).join(', ')}`);
  }
}

run().catch((err) => {
  console.error('Benchmark failed:', err.message);
  process.exit(1);
});
