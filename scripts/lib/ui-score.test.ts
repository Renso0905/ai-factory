import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDesignConfig } from './design.ts';
import { formatAuditMarkdown, scoreUiAudit } from './ui-score.ts';
import type { UiElementSample, ViewportSnapshot } from './ui-score.ts';

function makeElement(overrides: Partial<UiElementSample> = {}): UiElementSample {
  return {
    selector: 'div.item',
    tag: 'div',
    isStructuralNeutral: false,
    isBoxedCard: false,
    insideBoxedCard: false,
    borderRadiusPx: 4,
    isPillOrCircle: false,
    hasAiGradient: false,
    hasBackdropBlur: false,
    isHeading: false,
    fontFamily: '"IBM Plex Sans", sans-serif',
    fontSizePx: 16,
    usesTabularNums: true,
    hasNumericData: false,
    contrastRatio: 9.5,
    isLargeText: false,
    textAlign: 'left',
    textCharCount: 24,
    lineWidthCh: null,
    isInteractive: false,
    widthPx: 200,
    heightPx: 48,
    isSymmetricThreeColGrid: false,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<ViewportSnapshot> = {}): ViewportSnapshot {
  return {
    viewport: 'mobile',
    route: '/',
    width: 375,
    height: 812,
    scrollWidth: 375,
    headingToBodyRatio: 1.85,
    quietGroundRatio: 0.85,
    accentAreaRatio: 0.05,
    contentDensityRatio: 0.42,
    opticalBalance: 0.88,
    edgeAlignmentRatio: 0.9,
    elements: [
      makeElement({ selector: 'h1', tag: 'h1', isHeading: true, fontFamily: '"Newsreader", serif', fontSizePx: 30, isLargeText: true }),
      makeElement({ selector: 'button.primary', tag: 'button', isInteractive: true, widthPx: 120, heightPx: 46 }),
      makeElement({ selector: 'span.weight', tag: 'span', hasNumericData: true, usesTabularNums: true }),
      makeElement({ selector: 'div.wrapper', isStructuralNeutral: true }),
    ],
    ...overrides,
  };
}

test('ui-score: crafted viewport passes with 0% AI-like, 100% human-craft, and separate neutral count', () => {
  const cfg = parseDesignConfig('{"mode":"enforce","thresholds":{"maxAiLike":15,"minHumanCraft":80}}');
  const report = scoreUiAudit([makeSnapshot()], cfg);
  assert.equal(report.passed, true);
  assert.equal(report.totals.aiLikePct, 0);
  assert.equal(report.totals.humanCraftPct, 100);
  assert.equal(report.totals.neutralCount, 1);
  assert.deepEqual(report.findings, []);

  const md = formatAuditMarkdown(report);
  assert.match(md, /UI Craft Audit — PASS/);
  assert.match(md, /Neutral \(Neither\)/);
});

test('ui-score: AI-like tropes fail maxAiLike threshold (U101-U105)', () => {
  const cfg = parseDesignConfig('{"mode":"enforce","thresholds":{"maxAiLike":15,"minHumanCraft":80},"geometry":{"style":"crisp","maxCardRadiusPx":8}}');
  const snap = makeSnapshot({
    elements: [
      makeElement({ selector: 'div.inner-card', isBoxedCard: true, insideBoxedCard: true }),
      makeElement({ selector: 'div.blob-card', isBoxedCard: true, borderRadiusPx: 18 }),
      makeElement({ selector: 'div.hero', hasAiGradient: true }),
      makeElement({ selector: 'h1', tag: 'h1', isHeading: true, fontFamily: 'Inter, sans-serif' }),
      makeElement({ selector: 'section.features', isSymmetricThreeColGrid: true }),
      makeElement({ selector: 'div.neutral-1', isStructuralNeutral: true }),
    ],
  });

  const report = scoreUiAudit([snap], cfg);
  assert.equal(report.passed, false);
  assert.ok(report.totals.aiLikePct > 15);
  assert.equal(report.totals.neutralCount, 1);
  const ids = [...new Set(report.findings.map((f) => f.rule))].sort();
  assert.deepEqual(ids, ['U101', 'U102', 'U103', 'U104', 'U105']);
});

test('ui-score: empirical aesthetics & ergonomics failures reduce humanCraftPct (U201-U209)', () => {
  const cfg = parseDesignConfig('{"mode":"enforce","thresholds":{"maxAiLike":15,"minHumanCraft":80}}');
  const snap = makeSnapshot({
    scrollWidth: 420,
    headingToBodyRatio: 1.2,
    quietGroundRatio: 0.4,
    accentAreaRatio: 0.3,
    contentDensityRatio: 0.88,
    opticalBalance: 0.4,
    edgeAlignmentRatio: 0.35,
    elements: [
      makeElement({ selector: 'p.faint', contrastRatio: 2.1 }),
      makeElement({ selector: 'button.tiny', tag: 'button', isInteractive: true, widthPx: 28, heightPx: 28 }),
      makeElement({ selector: 'span.num', hasNumericData: true, usesTabularNums: false }),
    ],
  });

  const report = scoreUiAudit([snap], cfg);
  assert.equal(report.passed, false);
  assert.equal(report.totals.aiLikePct, 0);
  assert.ok(report.totals.humanCraftPct < 80);
  const ids = [...new Set(report.findings.map((f) => f.rule))].sort();
  assert.deepEqual(ids, ['U201', 'U202', 'U203', 'U204', 'U205', 'U206', 'U207', 'U208', 'U209']);
});

test('ui-score: a failing tab is not hidden by a high-element passing tab', () => {
  const cfg = parseDesignConfig('{"mode":"enforce","thresholds":{"maxAiLike":15,"minHumanCraft":80}}');
  const failingHome = makeSnapshot({
    route: 'home',
    elements: [
      makeElement({ selector: 'div.a', isBoxedCard: true, borderRadiusPx: 14 }),
      makeElement({ selector: 'div.b', isBoxedCard: true, borderRadiusPx: 14 }),
      makeElement({ selector: 'div.c', isBoxedCard: true, borderRadiusPx: 14 }),
    ],
  });
  const hugeCleanTab = makeSnapshot({
    route: 'sleep',
    elements: Array.from({ length: 40 }, (_, i) => makeElement({ selector: `span.s${i}` })),
  });

  const report = scoreUiAudit([failingHome, hugeCleanTab], cfg);
  assert.ok(report.totals.aiLikePct <= 15);
  assert.equal(report.viewports[0].passed, false);
  assert.equal(report.viewports[1].passed, true);
  assert.equal(report.passed, false);
});
