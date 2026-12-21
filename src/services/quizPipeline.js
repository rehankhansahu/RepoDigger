import { AppError, ERROR_CODES } from '../utils/errors.js';
import { generateStructuredJson, resolveGeminiModels } from './geminiApi.js';
import { buildCompactDigestText } from './projectMapper.js';

const CHUNK_CHAR_LIMIT = 90_000;
const MAX_SINGLE_FILE_PROMPT_CHARS = 1_100;
const MAX_GENERATION_ATTEMPTS = 2;

const NON_ROMAN_SCRIPT_RE = /[\u0900-\u097F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

const FILLER_OPTION_PATTERNS = [
  /^all of the above\.?$/i,
  /^none of the above\.?$/i,
  /^both [a-d] and [a-d]\.?$/i,
  /^all of these\.?$/i,
  /^none of these\.?$/i,
  /^all options( are correct)?\.?$/i,
  /^upar ke sabhi/i,
  /^sabhi options sahi/i,
  /^inme se koi nahi/i,
];

export const QUIZ_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          difficulty: {
            type: 'STRING',
            enum: ['Easy', 'Medium', 'Hard'],
          },
          question: { type: 'STRING' },
          codeSnippet: { type: 'STRING' },
          options: {
            type: 'OBJECT',
            properties: {
              A: { type: 'STRING' },
              B: { type: 'STRING' },
              C: { type: 'STRING' },
              D: { type: 'STRING' },
            },
            required: ['A', 'B', 'C', 'D'],
          },
          correctAnswer: {
            type: 'STRING',
            enum: ['A', 'B', 'C', 'D'],
          },
          explanation: { type: 'STRING' },
          sourceFile: { type: 'STRING' },
        },
        required: ['id', 'difficulty', 'question', 'options', 'correctAnswer', 'explanation', 'sourceFile'],
      },
    },
  },
  required: ['questions'],
};

export function getCodeSnippetQuota(totalQuestions) {
  if (totalQuestions <= 0) return 0;
  if (totalQuestions <= 5) return 1;
  return Math.min(4, Math.max(2, Math.round(totalQuestions * 0.25)));
}

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Strips redundant blank lines and trailing spaces to cut prompt tokens without altering code logic.
 */
export function compactSourceForPrompt(content) {
  return (content || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Computes an ultra-compact character budget scaled to question count (~2k-5.8k input tokens total)
 * since the browser locally reads and digests the repository upfront.
 */
export function getCompactContextBudget(totalWanted, inputTokenLimit = 1_000_000) {
  const scaledBudget = Math.min(20_000, Math.max(7_500, (Number(totalWanted) || 3) * 1_600));
  const modelCap = Math.floor((inputTokenLimit || 1_000_000) * 0.25 * 3.4);
  return Math.min(scaledBudget, modelCap);
}

function formatSingleFileContent(content, totalFilesCount, explicitCap = 0) {
  const compacted = compactSourceForPrompt(content);
  const perFileCap = explicitCap || (totalFilesCount <= 3 ? 2_200 : MAX_SINGLE_FILE_PROMPT_CHARS);
  if (compacted.length <= perFileCap) {
    return compacted;
  }
  const headLen = Math.floor(perFileCap * 0.72);
  const tailLen = Math.floor(perFileCap * 0.22);
  const head = compacted.slice(0, headLen);
  const tail = compacted.slice(-tailLen);
  return `${head}\n/* ... */\n${tail}`;
}

function formatFilesPayload(files, explicitCap = 0) {
  const count = files.length;
  return files
    .map(
      (f) =>
        `--- ${f.path} (${f.category}, ${f.language}) ---\n${formatSingleFileContent(f.content, count, explicitCap)}\n---`
    )
    .join('\n');
}

/**
 * Splits repository files into logical module chunks under `CHUNK_CHAR_LIMIT`.
 */
export function buildModuleChunks(files, maxCharsPerChunk = CHUNK_CHAR_LIMIT) {
  const byModule = new Map();
  for (const file of files) {
    const key = file.moduleKey || 'root';
    if (!byModule.has(key)) byModule.set(key, []);
    byModule.get(key).push(file);
  }

  const chunks = [];
  let currentFiles = [];
  let currentChars = 0;
  let currentModules = new Set();

  const flush = () => {
    if (currentFiles.length > 0) {
      chunks.push({
        id: chunks.length + 1,
        modules: Array.from(currentModules),
        files: currentFiles,
        chars: currentChars,
      });
      currentFiles = [];
      currentChars = 0;
      currentModules = new Set();
    }
  };

  for (const [modKey, modFiles] of byModule.entries()) {
    for (const file of modFiles) {
      const fileSize = file.content.length + 120;
      if (currentFiles.length > 0 && currentChars + fileSize > maxCharsPerChunk) {
        flush();
      }
      currentFiles.push(file);
      currentChars += fileSize;
      currentModules.add(modKey);
    }
    // Keep distinct large modules cleanly separated when current chunk already has substantial size
    if (currentChars > maxCharsPerChunk * 0.65) {
      flush();
    }
  }
  flush();
  return chunks;
}

/**
 * Computes module/category distribution plan so questions span the entire codebase
 * instead of clustering on one file or the README.
 */
export function buildCoveragePlan(projectMap, counts) {
  const total = counts.Easy + counts.Medium + counts.Hard;
  const nonReadmeFiles = projectMap.files.filter(
    (f) => !/^readme/i.test(f.path.split('/').pop() || '')
  );

  const modules = projectMap.modules.filter((m) =>
    m.files.some((p) => !/^readme/i.test(p.split('/').pop() || ''))
  );
  const activeModules = modules.length > 0 ? modules : projectMap.modules;

  // Round-robin pick module targets so every major part of the project is represented
  const assignments = [];
  for (let i = 0; i < total; i++) {
    const mod = activeModules[i % activeModules.length];
    assignments.push(mod.name);
  }

  const targetCountsByModule = {};
  for (const name of assignments) {
    targetCountsByModule[name] = (targetCountsByModule[name] || 0) + 1;
  }

  return {
    nonReadmeCount: nonReadmeFiles.length,
    moduleTargets: Object.entries(targetCountsByModule).map(([module, count]) => ({
      module,
      count,
    })),
  };
}

function normalizePathRef(sourceFile, validPathMap) {
  if (!sourceFile || typeof sourceFile !== 'string') return null;
  let candidate = sourceFile.trim().replace(/^`+|`+$/g, '');
  if (validPathMap.has(candidate.toLowerCase())) {
    return candidate;
  }

  // Handle formats like "src/auth.js (verifyToken)" or "src/auth.js:verifyToken" or "src/auth.js#L12"
  const splitMatch = candidate.match(/^([^\s(:`#]+\.[A-Za-z0-9_]+|Dockerfile|Makefile|Jenkinsfile|Procfile)(.*)$/i);
  if (splitMatch) {
    const pathPart = splitMatch[1].replace(/^\.\//, '');
    if (validPathMap.has(pathPart.toLowerCase())) {
      return `${validPathMap.get(pathPart.toLowerCase())}${splitMatch[2] || ''}`;
    }
  }

  // Fallback substring lookup against real repo paths sorted longest-first
  const lower = candidate.toLowerCase();
  const pathsSorted = Array.from(validPathMap.values()).sort((a, b) => b.length - a.length);
  for (const realPath of pathsSorted) {
    if (lower.includes(realPath.toLowerCase())) {
      return candidate;
    }
  }

  return null;
}

function extractBaseFilePath(sourceFile, validPathMap) {
  const lower = (sourceFile || '').toLowerCase();
  const pathsSorted = Array.from(validPathMap.values()).sort((a, b) => b.length - a.length);
  for (const realPath of pathsSorted) {
    if (lower.startsWith(realPath.toLowerCase()) || lower.includes(realPath.toLowerCase())) {
      return realPath;
    }
  }
  return '';
}

function tokenizeForSimilarity(text) {
  return new Set(
    (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );
}

function isNearDuplicate(candidateText, existingTexts, threshold = 0.65) {
  const a = tokenizeForSimilarity(candidateText);
  if (a.size === 0) return false;
  for (const existing of existingTexts) {
    const b = tokenizeForSimilarity(existing);
    if (b.size === 0) continue;
    let intersection = 0;
    for (const token of a) {
      if (b.has(token)) intersection++;
    }
    const union = a.size + b.size - intersection;
    if (union > 0 && intersection / union >= threshold) {
      return true;
    }
  }
  return false;
}

function normalizeForLeakCheck(str) {
  return (str || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[;,]+$/g, '')
    .trim();
}

/**
 * Validates raw questions from Gemini against strict quality, grounding, language,
 * uniqueness, code-snippet budget, and per-difficulty count constraints.
 */
export function validateQuizQuestions({
  rawQuestions,
  remainingCounts,
  validFiles,
  language,
  acceptedQuestions = [],
  previousQuestions = [],
  maxCodeSnippets = Infinity,
  allowSameFile = false,
}) {
  const validPathMap = new Map(validFiles.map((f) => [f.path.toLowerCase(), f.path]));
  const nonReadmeFilesCount = validFiles.filter(
    (f) => !/^readme/i.test(f.path.split('/').pop() || '')
  ).length;

  const need = { ...remainingCounts };
  const accepted = [];
  const rejectedReasons = [];

  const existingQuestionTexts = acceptedQuestions.map((q) => q.question);
  const previousQuestionTexts = previousQuestions.map((q) => q.question).filter(Boolean);
  const usedBaseFiles = new Set(
    acceptedQuestions.map((q) => extractBaseFilePath(q.sourceFile, validPathMap)).filter(Boolean)
  );
  let readmeCount = acceptedQuestions.filter((q) =>
    /(^|\/)readme/i.test(extractBaseFilePath(q.sourceFile, validPathMap))
  ).length;
  let snippetCount = acceptedQuestions.filter((q) => Boolean(q.codeSnippet)).length;

  for (const item of Array.isArray(rawQuestions) ? rawQuestions : []) {
    if (!item || typeof item !== 'object') {
      rejectedReasons.push('invalid_item');
      continue;
    }

    const diff = item.difficulty;
    if (!['Easy', 'Medium', 'Hard'].includes(diff) || (need[diff] || 0) <= 0) {
      rejectedReasons.push('unexpected_difficulty_or_quota_full');
      continue;
    }

    const qText = (item.question || '').trim();
    const codeSnippet = typeof item.codeSnippet === 'string' ? item.codeSnippet.trim() : '';
    const explanation = (item.explanation || '').trim();
    const correctAnswer = (item.correctAnswer || '').trim().toUpperCase();
    const opts = item.options;

    if (!qText || !explanation || !['A', 'B', 'C', 'D'].includes(correctAnswer) || !opts) {
      rejectedReasons.push('missing_required_fields');
      continue;
    }

    const optionValues = ['A', 'B', 'C', 'D'].map((k) => (opts[k] || '').trim());
    if (optionValues.some((v) => !v)) {
      rejectedReasons.push('empty_option');
      continue;
    }

    const distinctOpts = new Set(optionValues.map((v) => v.toLowerCase()));
    if (distinctOpts.size < 4) {
      rejectedReasons.push('duplicate_options');
      continue;
    }

    if (optionValues.some((v) => FILLER_OPTION_PATTERNS.some((re) => re.test(v)))) {
      rejectedReasons.push('filler_option');
      continue;
    }

    // Enforce Roman script only for Hinglish
    if (language === 'hinglish') {
      const combined = [qText, explanation, ...optionValues].join(' ');
      if (NON_ROMAN_SCRIPT_RE.test(combined)) {
        rejectedReasons.push('non_roman_script_in_hinglish');
        continue;
      }
    }

    // Verify sourceFile grounds to a real file in the repository
    const normalizedSource = normalizePathRef(item.sourceFile, validPathMap);
    if (!normalizedSource) {
      rejectedReasons.push(`ungrounded_source_file:${item.sourceFile}`);
      continue;
    }

    const baseFile = extractBaseFilePath(normalizedSource, validPathMap);
    const isReadme = /(^|\/)readme/i.test(baseFile);
    if (isReadme && nonReadmeFilesCount >= 2 && readmeCount >= 1) {
      rejectedReasons.push('excess_readme_question');
      continue;
    }

    if (!allowSameFile && nonReadmeFilesCount > acceptedQuestions.length + accepted.length + 1 && usedBaseFiles.has(baseFile)) {
      rejectedReasons.push('clustered_same_file');
      continue;
    }

    if (isNearDuplicate(qText, [...existingQuestionTexts, ...accepted.map((a) => a.question)])) {
      rejectedReasons.push('duplicate_question');
      continue;
    }

    if (!allowSameFile && previousQuestionTexts.length > 0 && isNearDuplicate(qText, previousQuestionTexts, 0.55)) {
      rejectedReasons.push('repeated_previous_question');
      continue;
    }

    let finalSnippet = codeSnippet;
    if (finalSnippet) {
      const normalizedSnippet = normalizeForLeakCheck(finalSnippet);
      const correctText = normalizeForLeakCheck(opts[correctAnswer] || '');
      if (correctText.length >= 8 && normalizedSnippet.includes(correctText)) {
        finalSnippet = '';
        rejectedReasons.push('snippet_removed_answer_leak');
      }
    }

    if (!allowSameFile && finalSnippet && snippetCount >= maxCodeSnippets) {
      rejectedReasons.push('exceeded_code_snippet_budget');
      continue;
    }

    accepted.push({
      id: item.id || `q${acceptedQuestions.length + accepted.length + 1}`,
      difficulty: diff,
      question: qText,
      codeSnippet: finalSnippet,
      options: {
        A: optionValues[0],
        B: optionValues[1],
        C: optionValues[2],
        D: optionValues[3],
      },
      correctAnswer,
      explanation,
      sourceFile: normalizedSource,
    });

    need[diff] -= 1;
    if (baseFile) usedBaseFiles.add(baseFile);
    if (isReadme) readmeCount += 1;
    if (finalSnippet) snippetCount += 1;
  }

  return {
    accepted,
    remainingCounts: need,
    rejectedReasons,
  };
}

function buildLanguageInstruction(language) {
  if (language === 'hinglish') {
    return 'LANGUAGE: Natural Roman Urdu (Roman script A-Z/a-z ONLY — NEVER Urdu/Arabic or Devanagari script). Keep code paths, symbols, commands in exact English; write questions, options (A-D), and concise 1-2 sentence explanations in Roman Urdu.';
  }
  return 'LANGUAGE: Concise technical English for questions, options (A-D), and brief 1-2 sentence explanations. Keep code paths/symbols exact.';
}

function buildSystemInstruction(language) {
  return [
    'Senior engineer creating code-grounded MCQs strictly from the provided repository digest & snippets.',
    'RULES: 1) Every question/option/explanation must come strictly from supplied repo files/digest; never invent symbols/files. 2) Spread across source/config/test/manifest files (never README-only); use a different `sourceFile` per question when possible. 3) Ask practical behavior/architecture/workflow/edge-case questions (avoid line-number/version trivia). 4) Put 2-8 line `codeSnippet` ONLY on requested quota count; set `codeSnippet`="" on the rest. The `codeSnippet` must give context only — it must NOT contain the correct option\'s text, a line equal to it, or anything that lets the student copy the answer. The question must ask about behavior, purpose, effect, output or relationship, so the snippet alone does not answer it. If a good snippet-based question is not possible, set `codeSnippet` to "". 5) Provide 4 distinct options (A-D), 1 correct answer, NO "All/None of the above". 6) Keep explanations concise (1-2 sentences).',
    'DIFFICULTY: Easy=file/config/dependency purpose; Medium=logic/flow/validation/error-handling; Hard=multi-file interactions/edge-cases/state output.',
    buildLanguageInstruction(language),
  ].join('\n');
}

export function selectRepresentativeRawFiles(files, charBudget, avoidPaths = new Set()) {
  const scored = [...files].sort((a, b) => {
    const score = (f) => {
      const name = (f.path.split('/').pop() || '').toLowerCase();
      let base = 40;
      if (/^readme/i.test(name)) base = 10;
      else if (f.category === 'source') base = 90;
      else if (f.category === 'manifest') base = 85;
      else if (f.category === 'config') base = 75;
      else if (f.category === 'test') base = 70;
      // Slightly prefer untouched files when generating fresh/retry questions
      if (avoidPaths.has(f.path)) base -= 15;
      return base;
    };
    return score(b) - score(a);
  });

  // Round-robin across modules so representative raw snippets come from every directory
  const byMod = new Map();
  for (const f of scored) {
    const key = f.moduleKey || 'root';
    if (!byMod.has(key)) byMod.set(key, []);
    byMod.get(key).push(f);
  }

  const chosen = [];
  let usedChars = 0;
  const modLists = Array.from(byMod.values());
  let round = 0;

  while (usedChars < charBudget) {
    let added = false;
    for (const list of modLists) {
      if (round < list.length) {
        const f = list[round];
        const compactLen = Math.min(compactSourceForPrompt(f.content).length, MAX_SINGLE_FILE_PROMPT_CHARS) + 90;
        if (usedChars + compactLen <= charBudget || chosen.length === 0) {
          chosen.push(f);
          usedChars += compactLen;
        }
        added = true;
      }
    }
    if (!added) break;
    round++;
  }

  return chosen;
}

/**
 * Orchestrates full repository quiz generation:
 * - Decides Direct Full Context vs Map-Reduce chunk summarization
 * - Enforces whole-project module coverage
 * - Validates structured JSON, grounding, Hinglish script, uniqueness, and exact difficulty counts
 */
export async function generateRepoQuiz({
  apiKey,
  preferredModel = '',
  projectMap,
  counts,
  language = 'en',
  previousQuestions = [],
  onStageChange,
  signal,
}) {
  const { primary, fallbacks } = await resolveGeminiModels(apiKey, preferredModel, { signal });
  const inputLimit = primary.inputTokenLimit || 1_000_000;

  let remaining = {
    Easy: counts.Easy || 0,
    Medium: counts.Medium || 0,
    Hard: counts.Hard || 0,
  };
  const totalWanted = remaining.Easy + remaining.Medium + remaining.Hard;
  const snippetQuota = getCodeSnippetQuota(totalWanted);
  const compactCharBudget = getCompactContextBudget(totalWanted, inputLimit);

  // All repo digestion happens locally in projectMapper (0 extra Gemini calls — never run multi-call Map-Reduce).
  const strategy = 'direct';
  onStageChange?.({ stage: 'strategy', strategy, modelId: primary.id });

  const previousFileRefs = new Set(
    (previousQuestions || [])
      .map((q) => (q?.sourceFile || '').split(' ')[0].trim())
      .filter(Boolean)
  );

  let contextPayload = '';
  if (projectMap.totalChars <= Math.min(compactCharBudget, 5_500)) {
    contextPayload = [
      '=== REPO DIGEST ===',
      buildCompactDigestText(projectMap, { charBudget: 3_000, avoidPaths: previousFileRefs }),
      '',
      '=== SOURCE FILES ===',
      formatFilesPayload(shuffleArray(projectMap.files)),
    ].join('\n');
  } else {
    const snippetBudget = Math.min(4_200, Math.max(1_100, snippetQuota * 1_100));
    const digestBudget = Math.max(4_500, compactCharBudget - snippetBudget);
    const snippetFiles = selectRepresentativeRawFiles(projectMap.files, snippetBudget, previousFileRefs).slice(
      0,
      Math.max(1, snippetQuota + 1)
    );
    contextPayload = [
      '=== LOCAL CODEBASE DIGEST (ALL MODULES) ===',
      buildCompactDigestText(projectMap, { charBudget: digestBudget, avoidPaths: previousFileRefs }),
      '',
      '=== VERBATIM SNIPPET SAMPLES ===',
      formatFilesPayload(snippetFiles, 950),
    ].join('\n');
  }

  const coveragePlan = buildCoveragePlan(projectMap, counts);
  const systemInstruction = buildSystemInstruction(language);

  const accepted = [];

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt++) {
    const totalRemaining = remaining.Easy + remaining.Medium + remaining.Hard;
    if (totalRemaining === 0) break;

    onStageChange?.({
      stage: attempt === 1 ? 'generating' : 'validating',
      attempt,
    });

    const acceptedSnippets = accepted.filter((q) => Boolean(q.codeSnippet)).length;
    const remainingSnippetQuota = Math.max(0, snippetQuota - acceptedSnippets);

    const alreadyQuestions = accepted.map((q) => `- [${q.difficulty}] ${q.question} (${q.sourceFile})`);
    const priorRepoQuestions = previousQuestions
      .slice(-20)
      .map((q) => `- ${q.question}${q.sourceFile ? ` (${q.sourceFile})` : ''}`);

    const shuffledTargets = shuffleArray(coveragePlan.moduleTargets);
    const distributionText = shuffledTargets
      .map((m) => `${m.module}: ~${m.count} question(s)`)
      .join(', ');

    // On retry attempt 2, send only minimal compact digest + fresh slice for remaining questions
    let attemptContext = contextPayload;
    if (attempt > 1) {
      const usedNow = new Set([
        ...previousFileRefs,
        ...accepted.map((q) => (q.sourceFile || '').split(' ')[0].trim()).filter(Boolean),
      ]);
      const retryFiles = selectRepresentativeRawFiles(projectMap.files, 2_200, usedNow).slice(0, 2);
      attemptContext = [
        '=== LOCAL CODEBASE DIGEST ===',
        buildCompactDigestText(projectMap, { charBudget: 4_500, avoidPaths: usedNow }),
        '',
        '=== FRESH SNIPPETS ===',
        formatFilesPayload(retryFiles, 900),
      ].join('\n');
    }

    const userPrompt = [
      `Generate EXACTLY ${totalRemaining} new MCQs for "${projectMap.repoInfo.fullName}" (seed:${Date.now() % 100000}).`,
      `COUNTS: Easy=${remaining.Easy}, Medium=${remaining.Medium}, Hard=${remaining.Hard} (Total=${totalRemaining}).`,
      `SNIPPET QUOTA: Include non-empty \`codeSnippet\` (2-8 lines) on ONLY ${remainingSnippetQuota}; set "" on others.`,
      'Snippets must not contain the correct option text.',
      `TARGETS: ${distributionText}.`,
      coveragePlan.nonReadmeCount >= 2 ? 'Avoid README-only questions; use distinct sourceFile paths.' : '',
      priorRepoQuestions.length > 0
        ? `DO NOT REPEAT:\n${priorRepoQuestions.slice(-12).join('\n')}`
        : '',
      alreadyQuestions.length > 0
        ? `ALREADY IN THIS QUIZ:\n${alreadyQuestions.join('\n')}`
        : '',
      attemptContext,
    ]
      .filter(Boolean)
      .join('\n');

    const parsed = await generateStructuredJson({
      apiKey,
      modelId: primary.id,
      fallbackModels: fallbacks,
      systemInstruction,
      prompt: userPrompt,
      responseSchema: QUIZ_RESPONSE_SCHEMA,
      temperature: attempt === 1 ? (previousQuestions.length > 0 ? 0.55 : 0.35) : 0.65,
      fastMode: true,
      maxOutputTokens: Math.min(4096, Math.max(950, totalRemaining * 300)),
      signal,
    });

    onStageChange?.({ stage: 'validating', attempt });

    const validation = validateQuizQuestions({
      rawQuestions: parsed?.questions,
      remainingCounts: remaining,
      validFiles: projectMap.files,
      language,
      acceptedQuestions: accepted,
      previousQuestions,
      maxCodeSnippets: snippetQuota,
      allowSameFile: projectMap.files.length <= 4 || attempt === MAX_GENERATION_ATTEMPTS,
    });

    accepted.push(...validation.accepted);
    remaining = validation.remainingCounts;
  }

  if (accepted.length < totalWanted) {
    throw new AppError(
      ERROR_CODES.MALFORMED_OUTPUT,
      `Generated ${accepted.length} valid grounded questions out of ${totalWanted} requested.`
    );
  }

  // Order cleanly: Easy -> Medium -> Hard, with sequential IDs
  const diffOrder = { Easy: 0, Medium: 1, Hard: 2 };
  accepted.sort((a, b) => diffOrder[a.difficulty] - diffOrder[b.difficulty]);
  const finalized = accepted.map((q, i) => ({
    ...q,
    id: `q${i + 1}`,
  }));

  return {
    questions: finalized,
    strategy,
    modelId: primary.id,
  };
}
