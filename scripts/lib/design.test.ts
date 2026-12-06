import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkDesignStatic, parseDesignConfig } from './design.ts';
import { runPolicy } from './policy.ts';

const FACTORY = 'Renso0905/ai-factory';
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'policy-check.ts');

const rules = (findings: Array<{ rule: string }>) => [...new Set(findings.map((f) => f.rule))].sort();

const CRAFTED_CSS = `:root {
  --bg: #f6f3ec;
  --surface: #ece7dc;
  --text: #181715;
  --muted: #5c5850;
  --accent: #b8421a;
  --font-display: 'Newsreader', Georgia, serif;
  --font-body: 'IBM Plex Sans', sans-serif;
  --radius: 4px;
}

body {
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-body);
}

h1 {
  font-family: var(--font-display);
  font-size: 2rem;
}

.metric {
  font-variant-numeric: tabular-nums;
}

button {
  border-radius: var(--radius);
  background: var(--accent);
  color: var(--bg);
}

button:focus-visible {
  outline: 2px solid var(--accent);
}

button:active {
  transform: translateY(1px);
}
`;

const CRAFTED_APP = `export function App() {
  return (
    <main>
      <h1>Training Log</h1>
      <p className="metric">185 lb</p>
    </main>
  );
}
`;

function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'factory-design-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

const GOOD_WORKFLOW = `name: CI
on:
  pull_request:
permissions:
  contents: read
jobs:
  factory:
    uses: ${FACTORY}/.github/workflows/project-ci.yml@v1
`;

// --- parseDesignConfig (D000) ---------------------------------------------

test('design config: valid minimal and full configs parse cleanly', () => {
  const minimal = parseDesignConfig('{}');
  assert.equal(minimal.mode, 'enforce');
  assert.equal(minimal.thresholds.maxAiLike, 15);
  assert.equal(minimal.thresholds.minHumanCraft, 80);
  assert.equal(minimal.geometry.style, 'crisp');
  assert.equal(minimal.geometry.maxCardRadiusPx, 8);

  const custom = parseDesignConfig(
    JSON.stringify({
      mode: 'report',
      tokenFiles: ['src/tokens.css'],
      thresholds: { maxAiLike: 10, minHumanCraft: 85 },
      geometry: { style: 'sharp' },
      typography: { requireDisplayFont: false, requireTabularNums: true, minHeadingRatio: 1.8 },
      views: [
        { name: 'home', route: '/' },
        { name: 'workouts', clicks: ["nav.tabs button:has-text('Workouts')"] },
      ],
    }),
  );
  assert.equal(custom.mode, 'report');
  assert.equal(custom.geometry.maxCardRadiusPx, 4);
  assert.equal(custom.thresholds.maxAiLike, 10);
  assert.deepEqual(custom.views, [
    { name: 'home', route: '/', clicks: [] },
    { name: 'workouts', route: '/', clicks: ["nav.tabs button:has-text('Workouts')"] },
  ]);
});

test('design config: invalid configs throw instead of silently passing (D000)', () => {
  assert.throws(() => parseDesignConfig('not json'));
  assert.throws(() => parseDesignConfig('[]'));
  assert.throws(() => parseDesignConfig('{"mode": "ignore"}'));
  assert.throws(() => parseDesignConfig('{"thresholds": {"maxAiLike": 150}}'));
  assert.throws(() => parseDesignConfig('{"geometry": {"style": "rounded-blob"}}'));
  assert.throws(() => parseDesignConfig('{"viewports": []}'));
  assert.throws(() => parseDesignConfig('{"views": []}'));
  assert.throws(() => parseDesignConfig('{"views": [{"name": ""}]}'));
  assert.throws(() => parseDesignConfig('{"views": [{"name": "home", "clicks": [123]}]}'));
});

// --- Static rules (D101-D104, D201-D204) ----------------------------------

test('design static: well-crafted CSS and TSX pass with 0 findings', () => {
  const files: Record<string, string> = {
    'src/styles.css': CRAFTED_CSS,
    'src/App.tsx': CRAFTED_APP,
  };
  const cfg = parseDesignConfig('{"mode":"enforce","tokenFiles":["src/styles.css"]}');
  const findings = checkDesignStatic(Object.keys(files), (f) => files[f] ?? null, cfg);
  assert.deepEqual(findings, []);
});

test('design static: detects AI-like defaults (D101, D102, D103, D104)', () => {
  const files: Record<string, string> = {
    'src/styles.css': `:root {
      --bg: #0f172a;
      --surface: #1e293b;
      --text: #f8fafc;
      --accent: #6366f1;
      --font-display: 'Inter', sans-serif;
    }
    body { font-family: 'Inter', sans-serif; }
    h1 { font-family: var(--font-display); }
    .hero { background: linear-gradient(135deg, #6366f1, #a855f7); color: #ffffff; }
    .metric { font-variant-numeric: tabular-nums; }
    button:focus-visible { outline: 2px solid var(--accent); }
    button:active { opacity: 0.9; }`,
    'src/App.tsx': `export const App = () => <div className="from-indigo-500 to-purple-600">✨ Supercharge your workflow</div>;`,
  };
  const cfg = parseDesignConfig('{"mode":"enforce","tokenFiles":["src/styles.css"]}');
  const findings = checkDesignStatic(Object.keys(files), (f) => files[f] ?? null, cfg);
  assert.deepEqual(rules(findings), ['D101', 'D102', 'D103', 'D104']);
  assert.ok(findings.every((f) => f.severity === 'error'));
});

test('design static: detects missing human-craft fundamentals (D201, D202, D203, D204)', () => {
  const files: Record<string, string> = {
    'src/styles.css': `:root { --only-one: 12px; }
    body { font-family: 'IBM Plex Sans', sans-serif; }
    .card { border-radius: 16px; }`,
    'src/App.tsx': CRAFTED_APP,
  };
  const cfg = parseDesignConfig('{"mode":"enforce","tokenFiles":["src/styles.css"],"geometry":{"style":"crisp","maxCardRadiusPx":8}}');
  const findings = checkDesignStatic(Object.keys(files), (f) => files[f] ?? null, cfg);
  assert.deepEqual(rules(findings), ['D201', 'D202', 'D203', 'D204']);
});

test('design static: report mode emits warnings and CLI exits 0, enforce mode exits 1', (t) => {
  const base: Record<string, string> = {
    'docs/REQUIREMENTS.md': '# Req\n',
    'docs/ARCHITECTURE.md': '# Arch\n',
    'package-lock.json': '{}\n',
    '.github/CODEOWNERS': '* @owner\n',
    '.github/workflows/ci.yml': GOOD_WORKFLOW,
    'src/styles.css': `body { font-family: 'Inter', sans-serif; }`,
    'src/App.tsx': 'export const App = () => <div>✨ Seamlessly</div>;\n',
  };
  const reportRepo = makeRepo({ ...base, 'design.config.json': JSON.stringify({ mode: 'report' }) });
  const enforceRepo = makeRepo({ ...base, 'design.config.json': JSON.stringify({ mode: 'enforce' }) });
  const brokenRepo = makeRepo({ ...base, 'design.config.json': '{ broken' });
  t.after(() => {
    rmSync(reportRepo, { recursive: true, force: true });
    rmSync(enforceRepo, { recursive: true, force: true });
    rmSync(brokenRepo, { recursive: true, force: true });
  });

  const env = { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' };
  const run = (target: string) =>
    spawnSync(process.execPath, [CLI, '--target', target, '--mode', 'project'], { encoding: 'utf8', env });

  const rep = run(reportRepo);
  assert.equal(rep.status, 0, rep.stdout + rep.stderr);
  assert.match(rep.stdout, /\[warn\] D101/);
  assert.match(rep.stdout, /passed, 0 errors/);

  const enf = run(enforceRepo);
  assert.equal(enf.status, 1, enf.stdout + enf.stderr);
  assert.match(enf.stdout, /FAILED/);

  // Broken design.config.json always fails with D000
  const brokenFindings = runPolicy({ target: brokenRepo, mode: 'project', factoryRepo: FACTORY });
  assert.deepEqual(rules(brokenFindings), ['D000']);
});
