import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseGitHubRepoUrl } from '../services/githubUrl.js';
import { evaluateTreeEntry, filterRepositoryTree } from '../services/fileFilter.js';
import { buildCompactDigestText, buildProjectMap, extractKeyLogicLines } from '../services/projectMapper.js';
import {
  buildModuleChunks,
  compactSourceForPrompt,
  generateRepoQuiz,
  getCodeSnippetQuota,
  getCompactContextBudget,
  selectRepresentativeRawFiles,
  validateQuizQuestions,
} from '../services/quizPipeline.js';
import {
  appendRepoQuestionHistory,
  getRepoQuestionHistory,
  getStoredGeminiKey,
  removeGeminiKey,
  saveGeminiKey,
  saveLanguage,
  getStoredLanguage,
  saveTheme,
  getStoredTheme,
} from '../utils/storage.js';

describe('parseGitHubRepoUrl', () => {
  it('parses standard GitHub HTTPS URLs, .git suffix, and tree branches', () => {
    expect(parseGitHubRepoUrl('https://github.com/facebook/react')).toMatchObject({
      owner: 'facebook',
      repo: 'react',
      branch: '',
      fullName: 'facebook/react',
    });

    expect(parseGitHubRepoUrl('https://github.com/vitejs/vite.git')).toMatchObject({
      owner: 'vitejs',
      repo: 'vite',
      fullName: 'vitejs/vite',
    });

    expect(parseGitHubRepoUrl('https://github.com/owner/repo/tree/feature/v2')).toMatchObject({
      owner: 'owner',
      repo: 'repo',
      branch: 'feature/v2',
    });

    expect(parseGitHubRepoUrl('owner/repo@dev')).toMatchObject({
      owner: 'owner',
      repo: 'repo',
      branch: 'dev',
    });
  });

  it('rejects non-GitHub or malformed URLs', () => {
    expect(() => parseGitHubRepoUrl('https://gitlab.com/a/b')).toThrow();
    expect(() => parseGitHubRepoUrl('https://github.com/only-owner')).toThrow();
    expect(() => parseGitHubRepoUrl('')).toThrow();
  });
});

describe('fileFilter', () => {
  it('includes source, config, manifest, test, doc files and excludes junk', () => {
    const entries = [
      { path: 'src/index.js', type: 'blob', size: 1200, sha: '1' },
      { path: 'package.json', type: 'blob', size: 500, sha: '2' },
      { path: 'Dockerfile', type: 'blob', size: 400, sha: '3' },
      { path: '.github/workflows/deploy.yml', type: 'blob', size: 600, sha: '4' },
      { path: 'tests/app.test.js', type: 'blob', size: 900, sha: '5' },
      { path: 'README.md', type: 'blob', size: 1500, sha: '6' },
      { path: 'node_modules/lodash/index.js', type: 'blob', size: 800, sha: '7' },
      { path: 'dist/bundle.js', type: 'blob', size: 2000, sha: '8' },
      { path: '.git/HEAD', type: 'blob', size: 20, sha: '9' },
      { path: 'package-lock.json', type: 'blob', size: 50000, sha: '10' },
      { path: 'assets/logo.png', type: 'blob', size: 12000, sha: '11' },
      { path: 'public/app.min.js', type: 'blob', size: 3000, sha: '12' },
      { path: 'src/huge.generated.ts', type: 'blob', size: 1000, sha: '13' },
      { path: 'src/big.json', type: 'blob', size: 250 * 1024, sha: '14' },
    ];

    const result = filterRepositoryTree(entries);
    const paths = result.selectedFiles.map((f) => f.path);

    expect(paths).toEqual([
      'src/index.js',
      'package.json',
      'Dockerfile',
      '.github/workflows/deploy.yml',
      'tests/app.test.js',
      'README.md',
    ]);
    expect(result.excludedStats.totalSkipped).toBe(8);
    expect(evaluateTreeEntry({ path: 'fonts/inter.woff2', type: 'blob', size: 100 }).include).toBe(false);
  });
});

describe('projectMapper', () => {
  it('builds a project map with languages, entry points, symbols, dependencies, and connections', () => {
    const files = [
      {
        path: 'package.json',
        category: 'manifest',
        language: 'JSON',
        content: JSON.stringify({
          name: 'demo-app',
          main: 'src/index.js',
          dependencies: { express: '^4.19.0' },
          scripts: { start: 'node src/index.js' },
        }),
      },
      {
        path: 'src/index.js',
        category: 'source',
        language: 'JavaScript',
        content: `import { verifyAuth } from './auth/guard.js';\nexport function startServer() { return verifyAuth(); }`,
      },
      {
        path: 'src/auth/guard.js',
        category: 'source',
        language: 'JavaScript',
        content: `export function verifyAuth() { return true; }`,
      },
    ];

    const map = buildProjectMap({
      repoInfo: { fullName: 'demo/app', branch: 'main', description: 'Demo' },
      files,
      excludedStats: { totalSkipped: 0 },
    });

    expect(map.entryPoints).toContain('src/index.js');
    expect(map.dependencies[0].dependencies).toContain('express');
    expect(map.connections).toEqual([{ from: 'src/index.js', to: 'src/auth/guard.js' }]);
    expect(map.files[1].symbols).toContain('startServer');
    expect(map.summaryText).toContain('src/index.js -> src/auth/guard.js');
  });
});

describe('quizPipeline validation & chunking', () => {
  const validFiles = [
    { path: 'src/auth.js', moduleKey: 'src', category: 'source', language: 'JavaScript', content: 'export const a = 1;' },
    { path: 'src/api.js', moduleKey: 'src', category: 'source', language: 'JavaScript', content: 'export const b = 2;' },
    { path: 'package.json', moduleKey: 'root', category: 'manifest', language: 'JSON', content: '{}' },
    { path: 'README.md', moduleKey: 'root', category: 'doc', language: 'Markdown', content: '# Demo' },
  ];

  it('rejects ungrounded files, filler options, duplicates, and non-Roman Hinglish script', () => {
    const rawQuestions = [
      {
        id: '1',
        difficulty: 'Easy',
        question: 'Fake file question?',
        options: { A: '1', B: '2', C: '3', D: '4' },
        correctAnswer: 'A',
        explanation: 'Bad source',
        sourceFile: 'src/does-not-exist.js',
      },
      {
        id: '2',
        difficulty: 'Easy',
        question: 'Filler option question?',
        options: { A: 'Opt 1', B: 'Opt 2', C: 'Opt 3', D: 'All of the above' },
        correctAnswer: 'D',
        explanation: 'Has filler',
        sourceFile: 'src/auth.js',
      },
      {
        id: '3',
        difficulty: 'Easy',
        question: 'इस function में कौन सा parameter है?',
        options: { A: 'token', B: 'id', C: 'key', D: 'url' },
        correctAnswer: 'A',
        explanation: 'Devanagari script should be rejected in Hinglish mode',
        sourceFile: 'src/auth.js',
      },
      {
        id: '4',
        difficulty: 'Easy',
        question: 'Is function verifyAuth me kon sa parameter required hai?',
        options: { A: 'token', B: 'userId', C: 'secretKey', D: 'timeout' },
        correctAnswer: 'A',
        explanation: 'verifyAuth function token parameter check krta hai.',
        sourceFile: 'src/auth.js (verifyAuth)',
      },
    ];

    const res = validateQuizQuestions({
      rawQuestions,
      remainingCounts: { Easy: 1, Medium: 0, Hard: 0 },
      validFiles,
      language: 'hinglish',
    });

    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0].sourceFile).toBe('src/auth.js (verifyAuth)');
    expect(res.remainingCounts).toEqual({ Easy: 0, Medium: 0, Hard: 0 });
  });

  it('splits large file lists into bounded module chunks', () => {
    const bigFiles = Array.from({ length: 6 }, (_, i) => ({
      path: `src/mod${i}/file.js`,
      moduleKey: `src/mod${i}`,
      category: 'source',
      language: 'JavaScript',
      content: 'x'.repeat(400),
    }));
    const chunks = buildModuleChunks(bigFiles, 900);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.reduce((sum, c) => sum + c.files.length, 0)).toBe(6);
  });

  it('caps code snippets to 1 for small quizzes and a few for larger quizzes', () => {
    expect(getCodeSnippetQuota(3)).toBe(1);
    expect(getCodeSnippetQuota(5)).toBe(1);
    expect(getCodeSnippetQuota(12)).toBe(3);
    expect(getCodeSnippetQuota(20)).toBe(4);
  });

  it('filters out repeated previousQuestions and excess code snippets', () => {
    const res = validateQuizQuestions({
      rawQuestions: [
        {
          id: '1',
          difficulty: 'Easy',
          question: 'What does verifyAuth return in src/auth.js?',
          codeSnippet: 'export const a = 1;',
          options: { A: 'true', B: 'false', C: 'null', D: '0' },
          correctAnswer: 'A',
          explanation: 'Returns true.',
          sourceFile: 'src/auth.js',
        },
        {
          id: '2',
          difficulty: 'Medium',
          question: 'How does src/api.js export b?',
          codeSnippet: 'export const b = 2;',
          options: { A: 'named', B: 'default', C: 'cjs', D: 'none' },
          correctAnswer: 'A',
          explanation: 'Named export.',
          sourceFile: 'src/api.js',
        },
      ],
      remainingCounts: { Easy: 1, Medium: 1, Hard: 0 },
      validFiles,
      language: 'en',
      previousQuestions: [{ question: 'What does verifyAuth return in src/auth.js?' }],
      maxCodeSnippets: 1,
    });

    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0].sourceFile).toBe('src/api.js');
  });

  it('strips codeSnippet when it leaks the correct option text while preserving non-leaking snippets', () => {
    const res = validateQuizQuestions({
      rawQuestions: [
        {
          id: '1',
          difficulty: 'Easy',
          question: 'Which CSS variable defines the monospace font stack?',
          codeSnippet: ':root {\n  --font-mono: var(--font-paper-mono);\n}',
          options: {
            A: '--font-mono: var(--font-paper-mono);',
            B: '--font-sans: Inter, sans-serif;',
            C: '--font-serif: Georgia, serif;',
            D: '--font-display: system-ui;',
          },
          correctAnswer: 'A',
          explanation: 'It maps --font-mono to --font-paper-mono.',
          sourceFile: 'src/auth.js',
        },
        {
          id: '2',
          difficulty: 'Medium',
          question: 'Why does src/api.js check the token before fetching?',
          codeSnippet: 'export function callApi(token) {\n  return fetchWithAuth(token);\n}',
          options: {
            A: 'To prevent unauthenticated requests from hitting protected endpoints',
            B: 'To compress JSON payloads in localStorage',
            C: 'To disable CORS headers automatically',
            D: 'To reset browser cookies on every call',
          },
          correctAnswer: 'A',
          explanation: 'Guard check avoids unauthorized API calls.',
          sourceFile: 'src/api.js',
        },
      ],
      remainingCounts: { Easy: 1, Medium: 1, Hard: 0 },
      validFiles,
      language: 'en',
      maxCodeSnippets: 1,
    });

    expect(res.accepted).toHaveLength(2);
    expect(res.accepted[0].codeSnippet).toBe('');
    expect(res.accepted[1].codeSnippet).toContain('fetchWithAuth');
    expect(res.rejectedReasons).toContain('snippet_removed_answer_leak');
  });
});

describe('storage helpers', () => {
  it('persists and removes Gemini key, theme, language, and repo question history', () => {
    window.localStorage.clear();
    expect(getStoredGeminiKey()).toBe('');
    saveGeminiKey('AIzaTestKey123');
    expect(getStoredGeminiKey()).toBe('AIzaTestKey123');
    removeGeminiKey();
    expect(getStoredGeminiKey()).toBe('');

    saveTheme('dark');
    expect(getStoredTheme()).toBe('dark');
    saveLanguage('hinglish');
    expect(getStoredLanguage()).toBe('hinglish');

    appendRepoQuestionHistory('owner/repo', [{ question: 'Q1?', sourceFile: 'src/a.js' }]);
    expect(getRepoQuestionHistory('owner/repo')).toHaveLength(1);
  });
});

describe('API token & request optimization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('compacts source code, builds local code digest, and scales context budget tightly', () => {
    const messy = 'const a = 1;   \r\n\r\n\r\n\r\nconst b = 2;\t \n';
    expect(compactSourceForPrompt(messy)).toBe('const a = 1;\n\nconst b = 2;');

    const logic = extractKeyLogicLines({
      path: 'src/api/auth.js',
      category: 'source',
      content: `
        // comment ignored
        import { verify } from './jwt.js';
        export async function checkUser(token) {
          if (!token) throw new Error('Missing token');
          return verify(token);
        }
      `,
    });
    expect(logic).toContain('export async function checkUser(token)');
    expect(logic).toContain("throw new Error('Missing token')");

    expect(getCompactContextBudget(3)).toBe(7_500);
    expect(getCompactContextBudget(10)).toBe(16_000);
    expect(getCompactContextBudget(20)).toBe(20_000);
  });

  it('selects round-robin representative files across modules and respects avoidPaths', () => {
    const files = [
      { path: 'src/auth/login.js', moduleKey: 'src/auth', category: 'source', content: 'x'.repeat(2000) },
      { path: 'src/auth/guard.js', moduleKey: 'src/auth', category: 'source', content: 'y'.repeat(2000) },
      { path: 'src/api/routes.js', moduleKey: 'src/api', category: 'source', content: 'z'.repeat(12000) },
    ];
    const picked = selectRepresentativeRawFiles(files, 12_000, new Set(['src/auth/login.js']));
    const paths = picked.map((f) => f.path);

    expect(paths).toContain('src/auth/guard.js');
    expect(paths).toContain('src/api/routes.js');
    expect(paths.indexOf('src/auth/guard.js')).toBeLessThan(paths.indexOf('src/auth/login.js'));
  });

  it('uses single-call local digest + prefers flash-lite + caches models across consecutive quizzes', async () => {
    const promptLengths = [];
    const mockFetch = vi.fn(async (url, init) => {
      if (String(url).endsWith('/models')) {
        return {
          ok: true,
          json: async () => ({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                supportedGenerationMethods: ['generateContent'],
                inputTokenLimit: 1_000_000,
              },
              {
                name: 'models/gemini-2.5-flash-lite',
                displayName: 'Gemini 2.5 Flash-Lite',
                supportedGenerationMethods: ['generateContent'],
                inputTokenLimit: 1_000_000,
              },
            ],
          }),
        };
      }
      const parsedBody = JSON.parse(init?.body || '{}');
      promptLengths.push((parsedBody?.contents?.[0]?.parts?.[0]?.text || '').length);
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      questions: [
                        {
                          difficulty: 'Easy',
                          question: 'What does login() return in src/mod0/file.js?',
                          codeSnippet: '',
                          options: { A: 'true', B: 'false', C: 'null', D: '0' },
                          correctAnswer: 'A',
                          explanation: 'login returns true.',
                          sourceFile: 'src/mod0/file.js',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    });

    vi.stubGlobal('fetch', mockFetch);

    // Simulate a huge 320KB+ repository across multiple modules
    const largeFiles = Array.from({ length: 10 }, (_, i) => ({
      path: `src/mod${i}/file.js`,
      category: 'source',
      language: 'JavaScript',
      content: `export function login${i}() { return true; }\n` + '// filler comment line\n'.repeat(1500),
    }));
    const projectMap = buildProjectMap({
      repoInfo: { fullName: 'demo/opt', branch: 'main', description: 'Opt' },
      files: largeFiles,
      excludedStats: { totalSkipped: 0 },
    });
    expect(projectMap.totalChars).toBeGreaterThan(300_000);
    expect(buildCompactDigestText(projectMap, { charBudget: 6_000 }).length).toBeLessThanOrEqual(6_000);

    const uniqueKey = `AIzaOptTestKey_${Date.now()}`;
    const res1 = await generateRepoQuiz({
      apiKey: uniqueKey,
      projectMap,
      counts: { Easy: 1, Medium: 0, Hard: 0 },
      language: 'en',
    });
    expect(res1.questions).toHaveLength(1);
    expect(res1.strategy).toBe('direct');
    expect(res1.modelId).toBe('gemini-2.5-flash-lite');
    expect(promptLengths[0]).toBeLessThan(12_000);
    // 1 GET /models + 1 POST :generateContent (no Map-Reduce calls even on 320KB+ repo!)
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Second quiz with same key reuses cached models and makes ONLY 1 generateContent call
    await generateRepoQuiz({
      apiKey: uniqueKey,
      projectMap,
      counts: { Easy: 1, Medium: 0, Hard: 0 },
      language: 'en',
    });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
});
