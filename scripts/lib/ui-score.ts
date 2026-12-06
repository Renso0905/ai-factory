import type { DesignConfig } from './design.ts';

export type ElementBucket = 'aiLike' | 'humanCraft' | 'neutral';

export interface UiElementSample {
  /** Short CSS selector for actionable reporting. */
  selector: string;
  tag: string;
  /** True when the element is pure plumbing (empty wrapper, hidden, svg sub-node). */
  isStructuralNeutral: boolean;
  /** Visual card/container traits. */
  isBoxedCard: boolean;
  insideBoxedCard: boolean;
  borderRadiusPx: number;
  isPillOrCircle: boolean;
  hasAiGradient: boolean;
  hasBackdropBlur: boolean;
  /** Typography traits. */
  isHeading: boolean;
  fontFamily: string;
  fontSizePx: number;
  usesTabularNums: boolean;
  hasNumericData: boolean;
  /** Contrast ratio against resolved background, or null when non-text. */
  contrastRatio: number | null;
  isLargeText: boolean;
  /** Text block layout traits. */
  textAlign: string;
  textCharCount: number;
  lineWidthCh: number | null;
  /** Interactive ergonomics. */
  isInteractive: boolean;
  widthPx: number;
  heightPx: number;
  /** True if element is an equal-width 3-column symmetric card grid container. */
  isSymmetricThreeColGrid: boolean;
}

export interface ViewportSnapshot {
  viewport: string;
  route: string;
  width: number;
  height: number;
  scrollWidth: number;
  /** Largest heading font size / body font size (null if no heading found). */
  headingToBodyRatio: number | null;
  /** Share of rendered surface area using quiet ground / neutral tones (0..1). */
  quietGroundRatio: number;
  /** Share of rendered surface area using saturated accent colors (0..1). */
  accentAreaRatio: number;
  /** Share of viewport area covered by visible foreground content (0..1). */
  contentDensityRatio: number;
  /** Ngo (2003) horizontal optical balance score (0..1, 1 = perfectly balanced). */
  opticalBalance: number;
  /** Miniukovich & De Angeli edge alignment fluency (0..1). */
  edgeAlignmentRatio: number;
  elements: UiElementSample[];
  screenshotFile?: string;
}

export interface UiAuditFinding {
  rule: string;
  bucket: 'aiLike' | 'humanCraft';
  viewport: string;
  route: string;
  selector: string;
  message: string;
}

export interface ViewportScore {
  viewport: string;
  route: string;
  aiLikeCount: number;
  humanCraftCount: number;
  neutralCount: number;
  aiLikePct: number;
  humanCraftPct: number;
  passed: boolean;
  screenshotFile?: string;
  metrics: {
    headingToBodyRatio: number | null;
    quietGroundRatio: number;
    accentAreaRatio: number;
    contentDensityRatio: number;
    opticalBalance: number;
    edgeAlignmentRatio: number;
    hasHorizontalOverflow: boolean;
  };
}

export interface UiAuditReport {
  mode: DesignConfig['mode'];
  thresholds: DesignConfig['thresholds'];
  totals: {
    aiLikeCount: number;
    humanCraftCount: number;
    neutralCount: number;
    scoredCount: number;
    aiLikePct: number;
    humanCraftPct: number;
  };
  passed: boolean;
  viewports: ViewportScore[];
  findings: UiAuditFinding[];
}

const DEFAULT_AI_FONT_RE = /\b(?:inter|geist(?:\s+sans)?|roboto)\b/i;
const GENERIC_SYSTEM_FONT_RE =
  /^\s*(?:system-ui|-apple-system|blinkmacsystemfont|'segoe ui'|"segoe ui"|segoe ui|roboto|arial|helvetica|sans-serif|,\s*)+\s*$/i;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Classifies a single rendered DOM element into aiLike, humanCraft, or neutral. */
export function classifyElement(
  el: UiElementSample,
  viewportWidth: number,
  config: DesignConfig,
): { bucket: ElementBucket; findings: Array<{ rule: string; bucket: 'aiLike' | 'humanCraft'; message: string }> } {
  if (el.isStructuralNeutral) {
    return { bucket: 'neutral', findings: [] };
  }

  const aiIssues: Array<{ rule: string; bucket: 'aiLike'; message: string }> = [];
  const craftIssues: Array<{ rule: string; bucket: 'humanCraft'; message: string }> = [];

  // U101: Card-ception (nested boxed rounded containers)
  if (el.isBoxedCard && el.insideBoxedCard) {
    aiIssues.push({
      rule: 'U101',
      bucket: 'aiLike',
      message: 'Nested boxed card ("card-ception") — separate inner groups with whitespace or hairlines.',
    });
  }

  // U102: Bloated uniform border radius outside declared geometry
  if (
    config.geometry.style !== 'soft' &&
    el.isBoxedCard &&
    !el.isPillOrCircle &&
    el.borderRadiusPx > config.geometry.maxCardRadiusPx
  ) {
    aiIssues.push({
      rule: 'U102',
      bucket: 'aiLike',
      message: `Card border-radius ${el.borderRadiusPx}px exceeds ${config.geometry.style} limit (${config.geometry.maxCardRadiusPx}px).`,
    });
  }

  // U103: Computed AI gradient or glassmorphism blur cliché
  if (el.hasAiGradient || el.hasBackdropBlur) {
    aiIssues.push({
      rule: 'U103',
      bucket: 'aiLike',
      message: el.hasAiGradient
        ? 'Computed purple/indigo/cyan AI gradient detected.'
        : 'Glassmorphism backdrop-filter blur detected.',
    });
  }

  // U104: Default AI display font on headings
  if (
    config.typography.requireDisplayFont &&
    el.isHeading &&
    (DEFAULT_AI_FONT_RE.test(el.fontFamily) || GENERIC_SYSTEM_FONT_RE.test(el.fontFamily))
  ) {
    aiIssues.push({
      rule: 'U104',
      bucket: 'aiLike',
      message: `Heading uses default AI/system font "${el.fontFamily}".`,
    });
  }

  // U105: Symmetric 3-column filler card grid or centered multi-sentence prose
  if (el.isSymmetricThreeColGrid) {
    aiIssues.push({
      rule: 'U105',
      bucket: 'aiLike',
      message: 'Symmetric equal-width 3-column card grid detected — consider editorial or asymmetric rhythm.',
    });
  } else if (el.textAlign === 'center' && el.textCharCount >= 120 && !el.isHeading) {
    aiIssues.push({
      rule: 'U105',
      bucket: 'aiLike',
      message: 'Long centered body block detected — left-align multi-sentence copy for readability.',
    });
  }

  if (aiIssues.length > 0) {
    return { bucket: 'aiLike', findings: aiIssues };
  }

  // Human-craft element checks (U201-U203)
  let craftEvaluated = false;

  // U201: WCAG AA contrast
  if (el.contrastRatio !== null) {
    craftEvaluated = true;
    const minRatio = el.isLargeText ? 3.0 : 4.5;
    if (el.contrastRatio < minRatio) {
      craftIssues.push({
        rule: 'U201',
        bucket: 'humanCraft',
        message: `Text contrast ${round1(el.contrastRatio)}:1 is below WCAG AA (${minRatio}:1).`,
      });
    }
  }

  // U202: Mobile tap target ergonomics (375px / narrow viewports)
  if (el.isInteractive && viewportWidth <= 480) {
    craftEvaluated = true;
    if (el.heightPx < 44 || el.widthPx < 44) {
      craftIssues.push({
        rule: 'U202',
        bucket: 'humanCraft',
        message: `Interactive tap target ${Math.round(el.widthPx)}x${Math.round(el.heightPx)}px is below 44x44px.`,
      });
    }
  }

  // U203: Readable line length and tabular numerals on numeric data
  if (el.lineWidthCh !== null && el.textCharCount >= 60) {
    craftEvaluated = true;
    if (el.lineWidthCh > 78) {
      craftIssues.push({
        rule: 'U203',
        bucket: 'humanCraft',
        message: `Line measure (~${Math.round(el.lineWidthCh)}ch) exceeds comfortable reading width (<= 78ch).`,
      });
    }
  }
  if (config.typography.requireTabularNums && el.hasNumericData) {
    craftEvaluated = true;
    if (!el.usesTabularNums) {
      craftIssues.push({
        rule: 'U203',
        bucket: 'humanCraft',
        message: 'Numeric readout missing font-variant-numeric: tabular-nums.',
      });
    }
  }

  if (!craftEvaluated && !el.isBoxedCard && !el.isHeading && !el.isInteractive) {
    return { bucket: 'neutral', findings: [] };
  }

  if (craftIssues.length > 0) {
    // Failed craft criteria without triggering AI-slop stays out of humanCraft (counted as neutral miss? No:
    // keep craft misses from inflating humanCraft while not mislabeling WCAG/tap-target bugs as AI slop:
    // record finding and place in neutral so humanCraftPct drops accurately via viewport craft checks).
    return { bucket: 'neutral', findings: craftIssues };
  }

  return { bucket: 'humanCraft', findings: [] };
}

/** Scores rendered viewport snapshots using the 3-bucket (AI-like / Human-craft / Neutral) model. */
export function scoreUiAudit(snapshots: ViewportSnapshot[], config: DesignConfig): UiAuditReport {
  const findings: UiAuditFinding[] = [];
  const viewports: ViewportScore[] = [];

  let totalAi = 0;
  let totalHuman = 0;
  let totalNeutral = 0;
  let totalCraftMisses = 0;

  for (const snap of snapshots) {
    let aiCount = 0;
    let humanCount = 0;
    let neutralCount = 0;
    let craftMisses = 0;

    for (const el of snap.elements) {
      const result = classifyElement(el, snap.width, config);
      if (result.bucket === 'aiLike') aiCount++;
      else if (result.bucket === 'humanCraft') humanCount++;
      else {
        neutralCount++;
        if (result.findings.length > 0) craftMisses++;
      }

      for (const f of result.findings) {
        findings.push({
          rule: f.rule,
          bucket: f.bucket,
          viewport: snap.viewport,
          route: snap.route,
          selector: el.selector,
          message: f.message,
        });
      }
    }

    // Viewport-level empirical aesthetics checks (U204-U209)
    const recordViewportCheck = (passed: boolean, rule: string, message: string) => {
      if (passed) {
        humanCount++;
      } else {
        craftMisses++;
        findings.push({
          rule,
          bucket: 'humanCraft',
          viewport: snap.viewport,
          route: snap.route,
          selector: ':viewport',
          message,
        });
      }
    };

    // U204: Typography hierarchy scale
    if (snap.headingToBodyRatio !== null) {
      recordViewportCheck(
        snap.headingToBodyRatio >= config.typography.minHeadingRatio,
        'U204',
        `Heading-to-body ratio ${round1(snap.headingToBodyRatio)}x is below ${config.typography.minHeadingRatio}x.`,
      );
    }

    // U205: Reinecke & Gajos (2013) color restraint budget
    recordViewportCheck(
      snap.quietGroundRatio >= 0.65 && snap.accentAreaRatio <= 0.15,
      'U205',
      `Color balance outside budget (quiet ground ${round1(snap.quietGroundRatio * 100)}% >= 65%, accent ${round1(snap.accentAreaRatio * 100)}% <= 15%).`,
    );

    // U206: Berlyne / AIM Goldilocks content density & negative space
    recordViewportCheck(
      snap.contentDensityRatio >= 0.18 && snap.contentDensityRatio <= 0.72,
      'U206',
      `Content density ${round1(snap.contentDensityRatio * 100)}% outside Goldilocks band (18%–72%).`,
    );

    // U207: Ngo (2003) optical balance
    recordViewportCheck(
      snap.opticalBalance >= 0.6,
      'U207',
      `Optical balance ${round1(snap.opticalBalance)} is below 0.60.`,
    );

    // U208: Zero horizontal overflow
    const hasOverflow = snap.scrollWidth > snap.width + 1;
    recordViewportCheck(
      !hasOverflow,
      'U208',
      `Horizontal overflow detected (scrollWidth ${snap.scrollWidth}px > viewport ${snap.width}px).`,
    );

    // U209: Miniukovich & De Angeli edge alignment fluency
    recordViewportCheck(
      snap.edgeAlignmentRatio >= 0.6,
      'U209',
      `Edge alignment fluency ${round1(snap.edgeAlignmentRatio * 100)}% is below 60%.`,
    );

    const scored = aiCount + humanCount + craftMisses;
    const aiLikePct = scored === 0 ? 0 : round1((aiCount / scored) * 100);
    const humanCraftPct = scored === 0 ? 100 : round1((humanCount / scored) * 100);
    const vpPassed = aiLikePct <= config.thresholds.maxAiLike && humanCraftPct >= config.thresholds.minHumanCraft;

    viewports.push({
      viewport: snap.viewport,
      route: snap.route,
      aiLikeCount: aiCount,
      humanCraftCount: humanCount,
      neutralCount,
      aiLikePct,
      humanCraftPct,
      passed: vpPassed,
      screenshotFile: snap.screenshotFile,
      metrics: {
        headingToBodyRatio: snap.headingToBodyRatio,
        quietGroundRatio: snap.quietGroundRatio,
        accentAreaRatio: snap.accentAreaRatio,
        contentDensityRatio: snap.contentDensityRatio,
        opticalBalance: snap.opticalBalance,
        edgeAlignmentRatio: snap.edgeAlignmentRatio,
        hasHorizontalOverflow: hasOverflow,
      },
    });

    totalAi += aiCount;
    totalHuman += humanCount;
    totalNeutral += neutralCount;
    totalCraftMisses += craftMisses;
  }

  const scoredCount = totalAi + totalHuman + totalCraftMisses;
  const aiLikePct = scoredCount === 0 ? 0 : round1((totalAi / scoredCount) * 100);
  const humanCraftPct = scoredCount === 0 ? 100 : round1((totalHuman / scoredCount) * 100);
  const passed =
    aiLikePct <= config.thresholds.maxAiLike &&
    humanCraftPct >= config.thresholds.minHumanCraft &&
    viewports.every((vp) => vp.passed);

  return {
    mode: config.mode,
    thresholds: config.thresholds,
    totals: {
      aiLikeCount: totalAi,
      humanCraftCount: totalHuman,
      neutralCount: totalNeutral,
      scoredCount,
      aiLikePct,
      humanCraftPct,
    },
    passed,
    viewports,
    findings,
  };
}

/** Formats a Markdown scorecard suitable for terminal output and GITHUB_STEP_SUMMARY. */
export function formatAuditMarkdown(report: UiAuditReport): string {
  const status = report.passed
    ? 'PASS'
    : report.mode === 'report'
      ? 'REPORT (non-blocking)'
      : 'FAIL';

  const lines: string[] = [
    `## UI Craft Audit — ${status}`,
    '',
    `| Metric | Result | Target |`,
    `| --- | --- | --- |`,
    `| **AI-like signals** | ${report.totals.aiLikePct}% (${report.totals.aiLikeCount}/${report.totals.scoredCount}) | <= ${report.thresholds.maxAiLike}% |`,
    `| **Human-craft score** | ${report.totals.humanCraftPct}% (${report.totals.humanCraftCount}/${report.totals.scoredCount}) | >= ${report.thresholds.minHumanCraft}% |`,
    `| **Neutral (Neither)** | ${report.totals.neutralCount} elements | excluded from ratio |`,
    '',
    '### Per-Viewport Breakdown',
    '',
    '| Viewport | View | Status | AI-like | Human-craft | Neutral | Density | Balance | Overflow |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const vp of report.viewports) {
    lines.push(
      `| ${vp.viewport} | \`${vp.route}\` | ${vp.passed ? 'PASS' : 'FAIL'} | ${vp.aiLikePct}% | ${vp.humanCraftPct}% | ${vp.neutralCount} | ${round1(vp.metrics.contentDensityRatio * 100)}% | ${round1(vp.metrics.opticalBalance)} | ${vp.metrics.hasHorizontalOverflow ? 'YES' : 'no'} |`,
    );
  }

  if (report.findings.length > 0) {
    lines.push('', '### Findings', '');
    for (const f of report.findings.slice(0, 25)) {
      lines.push(`- **[${f.rule}]** (${f.viewport} \`${f.route}\`, \`${f.selector}\`): ${f.message}`);
    }
    if (report.findings.length > 25) {
      lines.push(`- ...and ${report.findings.length - 25} more finding(s) in \`report.json\`.`);
    }
  }

  return `${lines.join('\n')}\n`;
}
