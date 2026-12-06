import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'worker', 'antigravity', 'guard.mjs');

interface HookDecision {
  decision: string;
  reason?: string;
}

function runGuard(input: unknown): HookDecision {
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  const res = spawnSync(process.execPath, [GUARD], { input: stdin, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(res.stdout) as HookDecision;
}

test('antigravity guard: allows normal code edits and safe commands', () => {
  const allowedFiles = [
    { toolCall: { name: 'edit_file', args: { Path: 'G:\\gym-app\\src\\App.tsx' } }, workspacePaths: ['G:\\gym-app'] },
    { toolCall: { name: 'write_file', args: { Path: 'G:\\gym-app\\src\\lib\\workouts.test.ts' } }, workspacePaths: ['G:\\gym-app'] },
    { toolCall: { name: 'write_to_file', args: { TargetFile: 'docs/REQUIREMENTS.md' } } },
  ];
  for (const payload of allowedFiles) {
    assert.equal(runGuard(payload).decision, 'allow', JSON.stringify(payload));
  }

  const allowedCommands = [
    'npm test',
    'npm run typecheck',
    'git status',
    'git checkout -b task/12-weekly-averages',
    'git push -u origin task/12-weekly-averages',
    'git push -u origin task/12-main-screen',
    'gh issue view 12',
    'gh pr create --title "Weekly averages" --body "Checks > 0 per AGENTS.md"',
    'git tag -l',
    'cat AGENTS.md',
    'Get-Content factory.config.json',
  ];
  for (const CommandLine of allowedCommands) {
    assert.equal(runGuard({ toolCall: { name: 'run_command', args: { CommandLine } } }).decision, 'allow', CommandLine);
  }
});

test('antigravity guard: denies edits to protected paths regardless of casing or tool alias', () => {
  const blocked = [
    { name: 'edit_file', args: { Path: 'G:\\gym-app\\.github\\workflows\\ci.yml' } },
    { name: 'write_file', args: { Path: 'G:\\gym-app\\.GitHub\\CODEOWNERS' } },
    { name: 'edit_file', args: { Path: 'G:\\gym-app\\factory.config.json' } },
    { name: 'edit_file', args: { Path: 'G:\\gym-app\\design.config.json' } },
    { name: 'write_file', args: { Path: 'G:\\gym-app\\.claude\\settings.json' } },
    { name: 'edit_file', args: { Path: 'G:\\gym-app\\.agents\\hooks.json' } },
    { name: 'write_to_file', args: { TargetFile: 'G:\\gym-app\\.agents\\guard.mjs' } },
    { name: 'replace_file_content', args: { TargetFile: 'G:\\gym-app\\AGENTS.md' } },
    { name: 'edit_file', args: { Path: 'CLAUDE.md' } },
    { name: 'write_file', args: { Path: 'GEMINI.md' } },
    { name: 'delete_file', args: { Path: '.agents/guard.mjs' } },
  ];

  for (const toolCall of blocked) {
    const out = runGuard({ toolCall, workspacePaths: ['G:\\gym-app'] });
    assert.equal(out.decision, 'deny', JSON.stringify(toolCall));
    assert.ok(out.reason && out.reason.length > 0);
  }
});

test('antigravity guard: denies forbidden git and gh commands', () => {
  const blocked = [
    'gh pr merge 12',
    'gh pr review 12 --approve',
    'gh api repos/Renso0905/gym-app',
    'gh secret set FOO',
    'gh repo edit --visibility public',
    'gh ruleset list',
    'git push --force origin task/12',
    'git push -f origin task/12',
    'git push --force-with-lease origin task/12',
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin refs/heads/main',
    'git push --tags',
    'git tag v1.0.2',
    'rm .agents/hooks.json',
    'Remove-Item -Force .github/workflows/ci.yml',
    'Set-Content AGENTS.md "weakened"',
    'echo {} > factory.config.json',
    'echo x >> .claude/settings.json',
  ];

  for (const CommandLine of blocked) {
    const out = runGuard({ toolCall: { name: 'run_command', args: { CommandLine } } });
    assert.equal(out.decision, 'deny', CommandLine);
    assert.ok(out.reason && out.reason.length > 0);
  }
});

test('antigravity guard: fails closed on empty or invalid JSON', () => {
  assert.equal(runGuard('').decision, 'deny');
  assert.equal(runGuard('{ not valid json').decision, 'deny');
});
