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
  /** Number of visible boxed card sections on the view. */
  boxedSectionCount: number;
  /** Total visible major content sections (boxed + open unboxed sections). */
  totalSectionCount: number;
  /** True when >= 3 boxed cards share identical background, border, and padding. */
  uniformBoxedCards: boolean;
  /** Number of distinct computed font-size tiers (separated by >= 2px). */
  distinctTypeTiers: number;
  elements: UiElementSample[];
  screenshotFile?: string;
}

export interface UiAuditFinding {
  rule: string;
  bucket: 'aiLike' | 'humanCraft' | 'hygiene';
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
  hygieneFailures: number;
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
    boxedSectionRatio: number;
    distinctTypeTiers: number;
    uniformBoxedCards: boolean;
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
    hygieneFailures: number;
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

export interface ElementEvaluation {
  bucket: ElementBucket;
  craftMiss: boolean;
  hygieneIssues: Array<{ rule: string; message: string }>;
  designIssues: Array<{ rule: string; bucket: 'aiLike' | 'humanCraft'; message: string }>;
}

/**
 * Evaluates one rendered DOM element.
 * - Ergonomic hygiene (WCAG AA contrast, 44px mobile tap targets) is checked on all
 *   applicable elements and tracked separately so leaf labels never inflate visual craft.
 * - Only visually meaningful design elements (headings, cards, prose blocks, numeric
 *   readouts, grids, gradient/blur surfaces) enter the AI-like vs. Human-craft ratio.
 */
export function classifyElement(
  el: UiElementSample,
  viewportWidth: number,
  config: DesignConfig,
): ElementEvaluation {
  const hygieneIssues: Array<{ rule: string; message: string }> = [];

  if (!el.isStructuralNeutral) {
    // U201: WCAG AA contrast (table-stakes hygiene)
    if (el.contrastRatio !== null) {
      const minRatio = el.isLargeText ? 3.0 : 4.5;
      if (el.contrastRatio < minRatio) {
        hygieneIssues.push({
          rule: 'U201',
          message: `Text contrast ${round1(el.contrastRatio)}:1 is below WCAG AA (${minRatio}:1).`,
        });
      }
    }

    // U202: Mobile tap target ergonomics (table-stakes hygiene)
    if (el.isInteractive && viewportWidth <= 480) {
      if (el.heightPx < 44 || el.widthPx < 44) {
        hygieneIssues.push({
          rule: 'U202',
          message: `Interactive tap target ${Math.round(el.widthPx)}x${Math.round(el.heightPx)}px is below 44x44px.`,
        });
      }
    }
  }

  if (el.isStructuralNeutral) {
    return { bucket: 'neutral', craftMiss: false, hygieneIssues, designIssues: [] };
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
    return { bucket: 'aiLike', craftMiss: false, hygieneIssues, designIssues: aiIssues };
  }

  // Visual craft checks at element level (U203)
  const isDesignBearing =
    el.isBoxedCard ||
    el.isHeading ||
    el.hasNumericData ||
    (el.lineWidthCh !== null && el.textCharCount >= 60);

  if (!isDesignBearing) {
    // Plain leaf text labels, calendar cells, and ordinary buttons are Neutral for visual craft
    // (their contrast and tap-target hygiene were already verified above).
    return { bucket: 'neutral', craftMiss: false, hygieneIssues, designIssues: [] };
  }

  if (el.lineWidthCh !== null && el.textCharCount >= 60 && el.lineWidthCh > 78) {
    craftIssues.push({
      rule: 'U203',
      bucket: 'humanCraft',
      message: `Line measure (~${Math.round(el.lineWidthCh)}ch) exceeds comfortable reading width (<= 78ch).`,
    });
  }
  if (config.typography.requireTabularNums && el.hasNumericData && !el.usesTabularNums) {
    craftIssues.push({
      rule: 'U203',
      bucket: 'humanCraft',
      message: 'Numeric readout missing font-variant-numeric: tabular-nums.',
    });
  }

  if (craftIssues.length > 0) {
    return { bucket: 'neutral', craftMiss: true, hygieneIssues, designIssues: craftIssues };
  }

  return { bucket: 'humanCraft', craftMiss: false, hygieneIssues, designIssues: [] };
}

/**
 * Scores rendered viewport snapshots separating:
 * 1) Ergonomic hygiene (pass/fail table stakes: contrast, 44px tap targets, no overflow)
 * 2) Visual craft 3-bucket ratio (AI-like % <= maxAiLike, Human-craft % >= minHumanCraft, Neutral excluded)
 */
export function scoreUiAudit(snapshots: ViewportSnapshot[], config: DesignConfig): UiAuditReport {
  const findings: UiAuditFinding[] = [];
  const viewports: ViewportScore[] = [];

  let totalAi = 0;
  let totalHuman = 0;
  let totalNeutral = 0;
  let totalCraftMisses = 0;
  let totalHygieneFailures = 0;

  for (const snap of snapshots) {
    let aiCount = 0;
    let humanCount = 0;
    let neutralCount = 0;
    let craftMisses = 0;
    let hygieneFailures = 0;

    for (const el of snap.elements) {
      const result = classifyElement(el, snap.width, config);
      for (const h of result.hygieneIssues) {
        hygieneFailures++;
        findings.push({
          rule: h.rule,
          bucket: 'hygiene',
          viewport: snap.viewport,
          route: snap.route,
          selector: el.selector,
          message: h.message,
        });
      }

      if (result.bucket === 'aiLike') aiCount++;
      else if (result.bucket === 'humanCraft') humanCount++;
      else {
        neutralCount++;
        if (result.craftMiss) craftMisses++;
      }

      for (const f of result.designIssues) {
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

    // U208: Zero horizontal overflow (hygiene)
    const hasOverflow = snap.scrollWidth > snap.width + 1;
    if (hasOverflow) {
      hygieneFailures++;
      findings.push({
        rule: 'U208',
        bucket: 'hygiene',
        viewport: snap.viewport,
        route: snap.route,
        selector: ':viewport',
        message: `Horizontal overflow detected (scrollWidth ${snap.scrollWidth}px > viewport ${snap.width}px).`,
      });
    }

    const boxedSectionRatio =
      snap.totalSectionCount > 0 ? snap.boxedSectionCount / snap.totalSectionCount : 0;

    // U106 (AI-like): Card fatigue / boxiness — too many sibling sections trapped in bordered boxes
    const hasCardFatigue = snap.boxedSectionCount >= 3 && boxedSectionRatio > 0.65;
    if (hasCardFatigue) {
      aiCount++;
      findings.push({
        rule: 'U106',
        bucket: 'aiLike',
        viewport: snap.viewport,
        route: snap.route,
        selector: ':viewport',
        message: `Card fatigue: ${snap.boxedSectionCount}/${snap.totalSectionCount} sections (${round1(boxedSectionRatio * 100)}%) are wrapped in bordered boxes — let content breathe on the canvas with whitespace and hairlines.`,
      });
    }

    // U107 (AI-like): Flat container hierarchy — all boxed cards share identical surface, border, and padding
    const hasFlatHierarchy = snap.boxedSectionCount >= 3 && snap.uniformBoxedCards;
    if (hasFlatHierarchy) {
      aiCount++;
      findings.push({
        rule: 'U107',
        bucket: 'aiLike',
        viewport: snap.viewport,
        route: snap.route,
        selector: ':viewport',
        message: `Flat container hierarchy: all ${snap.boxedSectionCount} cards share identical surface, border, and padding — differentiate primary focus from secondary utility.`,
      });
    }

    // Viewport-level empirical aesthetics & composition checks (U204-U212)
    const recordCraftCheck = (passed: boolean, rule: string, message: string) => {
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
      recordCraftCheck(
        snap.headingToBodyRatio >= config.typography.minHeadingRatio,
        'U204',
        `Heading-to-body ratio ${round1(snap.headingToBodyRatio)}x is below ${config.typography.minHeadingRatio}x.`,
      );
    }

    // U205: Reinecke & Gajos (2013) color restraint budget
    recordCraftCheck(
      snap.quietGroundRatio >= 0.65 && snap.accentAreaRatio <= 0.15,
      'U205',
      `Color balance outside budget (quiet ground ${round1(snap.quietGroundRatio * 100)}% >= 65%, accent ${round1(snap.accentAreaRatio * 100)}% <= 15%).`,
    );

    // U206: Berlyne / AIM Goldilocks content density & negative space
    recordCraftCheck(
      snap.contentDensityRatio >= 0.18 && snap.contentDensityRatio <= 0.72,
      'U206',
      `Content density ${round1(snap.contentDensityRatio * 100)}% outside Goldilocks band (18%–72%).`,
    );

    // U207: Ngo (2003) optical balance
    recordCraftCheck(
      snap.opticalBalance >= 0.6,
      'U207',
      `Optical balance ${round1(snap.opticalBalance)} is below 0.60.`,
    );

    // U209: Miniukovich & De Angeli edge alignment fluency
    recordCraftCheck(
      snap.edgeAlignmentRatio >= 0.6,
      'U209',
      `Edge alignment fluency ${round1(snap.edgeAlignmentRatio * 100)}% is below 60%.`,
    );

    // U210: Typographic scale tiers (>= 3 distinct size tiers for editorial hierarchy)
    recordCraftCheck(
      snap.distinctTypeTiers >= 3,
      'U210',
      `Only ${snap.distinctTypeTiers} distinct font-size tier(s) detected (need >= 3 for clear hierarchy).`,
    );

    // U211: Open figure-ground breathing room (Gestalt negative space)
    recordCraftCheck(
      !hasCardFatigue,
      'U211',
      `Open figure-ground ratio is too low (${round1((1 - boxedSectionRatio) * 100)}% unboxed; target >= 35%).`,
    );

    // U212: Varied visual prominence across sections
    recordCraftCheck(
      !hasFlatHierarchy,
      'U212',
      'No surface/prominence hierarchy across sibling cards — primary and secondary sections look identical.',
    );

    const scored = aiCount + humanCount + craftMisses;
    const aiLikePct = scored === 0 ? 0 : round1((aiCount / scored) * 100);
    const humanCraftPct = scored === 0 ? 100 : round1((humanCount / scored) * 100);
    const vpPassed =
      hygieneFailures === 0 &&
      aiLikePct <= config.thresholds.maxAiLike &&
      humanCraftPct >= config.thresholds.minHumanCraft;

    viewports.push({
      viewport: snap.viewport,
      route: snap.route,
      aiLikeCount: aiCount,
      humanCraftCount: humanCount,
      neutralCount,
      hygieneFailures,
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
        boxedSectionRatio,
        distinctTypeTiers: snap.distinctTypeTiers,
        uniformBoxedCards: snap.uniformBoxedCards,
        hasHorizontalOverflow: hasOverflow,
      },
    });

    totalAi += aiCount;
    totalHuman += humanCount;
    totalNeutral += neutralCount;
    totalCraftMisses += craftMisses;
    totalHygieneFailures += hygieneFailures;
  }

  const scoredCount = totalAi + totalHuman + totalCraftMisses;
  const aiLikePct = scoredCount === 0 ? 0 : round1((totalAi / scoredCount) * 100);
  const humanCraftPct = scoredCount === 0 ? 100 : round1((totalHuman / scoredCount) * 100);
  const passed =
    totalHygieneFailures === 0 &&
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
      hygieneFailures: totalHygieneFailures,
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
    `| **Ergonomic hygiene** | ${report.totals.hygieneFailures === 0 ? 'PASS (0 issues)' : `FAIL (${report.totals.hygieneFailures} issue(s))`} | 0 contrast/tap/overflow issues |`,
    `| **AI-like signals** | ${report.totals.aiLikePct}% (${report.totals.aiLikeCount}/${report.totals.scoredCount}) | <= ${report.thresholds.maxAiLike}% |`,
    `| **Human-craft score** | ${report.totals.humanCraftPct}% (${report.totals.humanCraftCount}/${report.totals.scoredCount}) | >= ${report.thresholds.minHumanCraft}% |`,
    `| **Neutral (Neither)** | ${report.totals.neutralCount} elements | leaf plumbing excluded from ratio |`,
    '',
    '### Per-Viewport Breakdown',
    '',
    '| Viewport | View | Status | Hygiene | AI-like | Craft | Boxed | Tiers | Density |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const vp of report.viewports) {
    lines.push(
      `| ${vp.viewport} | \`${vp.route}\` | ${vp.passed ? 'PASS' : 'FAIL'} | ${vp.hygieneFailures === 0 ? 'ok' : `${vp.hygieneFailures} err`} | ${vp.aiLikePct}% | ${vp.humanCraftPct}% | ${round1(vp.metrics.boxedSectionRatio * 100)}% | ${vp.metrics.distinctTypeTiers} | ${round1(vp.metrics.contentDensityRatio * 100)}% |`,
    );
  }

  if (report.findings.length > 0) {
    lines.push('', '### Findings', '');
    for (const f of report.findings.slice(0, 30)) {
      lines.push(`- **[${f.rule}]** (${f.viewport} \`${f.route}\`, \`${f.selector}\`): ${f.message}`);
    }
    if (report.findings.length > 30) {
      lines.push(`- ...and ${report.findings.length - 30} more finding(s) in \`report.json\`.`);
    }
  }

  return `${lines.join('\n')}\n`;
}
