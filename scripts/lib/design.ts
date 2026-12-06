import type { Finding } from './types.ts';

export type DesignMode = 'report' | 'enforce';
export type GeometryStyle = 'sharp' | 'crisp' | 'mixed' | 'soft';

export interface DesignViewport {
  name: string;
  width: number;
  height: number;
}

export interface DesignView {
  name: string;
  route: string;
  clicks: string[];
}

export interface DesignConfig {
  mode: DesignMode;
  tokenFiles: string[];
  thresholds: {
    maxAiLike: number;
    minHumanCraft: number;
  };
  geometry: {
    style: GeometryStyle;
    maxCardRadiusPx: number;
  };
  typography: {
    requireDisplayFont: boolean;
    requireTabularNums: boolean;
    minHeadingRatio: number;
  };
  viewports: DesignViewport[];
  routes: string[];
  views?: DesignView[];
}

export const DEFAULT_DESIGN_CONFIG: DesignConfig = {
  mode: 'enforce',
  tokenFiles: ['src/styles.css', 'src/tokens.css', 'src/index.css'],
  thresholds: {
    maxAiLike: 15,
    minHumanCraft: 80,
  },
  geometry: {
    style: 'crisp',
    maxCardRadiusPx: 8,
  },
  typography: {
    requireDisplayFont: true,
    requireTabularNums: true,
    minHeadingRatio: 1.65,
  },
  viewports: [
    { name: 'mobile', width: 375, height: 812 },
    { name: 'desktop', width: 1280, height: 800 },
  ],
  routes: ['/'],
};

const VALID_MODES = new Set<DesignMode>(['report', 'enforce']);
const VALID_GEOMETRIES = new Set<GeometryStyle>(['sharp', 'crisp', 'mixed', 'soft']);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asPercent(val: unknown, field: string, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
    throw new Error(`"${field}" must be a number between 0 and 100.`);
  }
  return val;
}

function asPositiveNumber(val: unknown, field: string, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    throw new Error(`"${field}" must be a positive number.`);
  }
  return val;
}

function asNonNegativeNumber(val: unknown, field: string, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new Error(`"${field}" must be a non-negative number.`);
  }
  return val;
}

function asBoolean(val: unknown, field: string, fallback: boolean): boolean {
  if (val === undefined) return fallback;
  if (typeof val !== 'boolean') throw new Error(`"${field}" must be a boolean.`);
  return val;
}

function asStringArray(val: unknown, field: string, fallback: string[]): string[] {
  if (val === undefined) return fallback;
  if (!Array.isArray(val) || val.length === 0 || !val.every((x) => typeof x === 'string' && x.trim().length > 0)) {
    throw new Error(`"${field}" must be a non-empty array of strings.`);
  }
  return val.map((x) => x.replace(/\\/g, '/').replace(/^\.\//, ''));
}

/** Parses and validates design.config.json; throws on invalid schema. */
export function parseDesignConfig(raw: string): DesignConfig {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new Error('design.config.json must be a JSON object.');

  const mode = parsed.mode === undefined ? DEFAULT_DESIGN_CONFIG.mode : parsed.mode;
  if (typeof mode !== 'string' || !VALID_MODES.has(mode as DesignMode)) {
    throw new Error('"mode" must be "report" or "enforce".');
  }

  const tokenFiles = asStringArray(parsed.tokenFiles, 'tokenFiles', DEFAULT_DESIGN_CONFIG.tokenFiles);

  if (parsed.thresholds !== undefined && !isRecord(parsed.thresholds)) {
    throw new Error('"thresholds" must be an object.');
  }
  const th = (parsed.thresholds ?? {}) as Record<string, unknown>;
  const thresholds = {
    maxAiLike: asPercent(th.maxAiLike, 'thresholds.maxAiLike', DEFAULT_DESIGN_CONFIG.thresholds.maxAiLike),
    minHumanCraft: asPercent(th.minHumanCraft, 'thresholds.minHumanCraft', DEFAULT_DESIGN_CONFIG.thresholds.minHumanCraft),
  };

  if (parsed.geometry !== undefined && !isRecord(parsed.geometry)) {
    throw new Error('"geometry" must be an object.');
  }
  const geo = (parsed.geometry ?? {}) as Record<string, unknown>;
  const style = geo.style === undefined ? DEFAULT_DESIGN_CONFIG.geometry.style : geo.style;
  if (typeof style !== 'string' || !VALID_GEOMETRIES.has(style as GeometryStyle)) {
    throw new Error('"geometry.style" must be one of sharp, crisp, mixed, soft.');
  }
  const defaultRadiusByStyle: Record<GeometryStyle, number> = {
    sharp: 4,
    crisp: 8,
    mixed: 10,
    soft: 16,
  };
  const geometry = {
    style: style as GeometryStyle,
    maxCardRadiusPx: asNonNegativeNumber(
      geo.maxCardRadiusPx,
      'geometry.maxCardRadiusPx',
      defaultRadiusByStyle[style as GeometryStyle],
    ),
  };

  if (parsed.typography !== undefined && !isRecord(parsed.typography)) {
    throw new Error('"typography" must be an object.');
  }
  const typo = (parsed.typography ?? {}) as Record<string, unknown>;
  const typography = {
    requireDisplayFont: asBoolean(
      typo.requireDisplayFont,
      'typography.requireDisplayFont',
      DEFAULT_DESIGN_CONFIG.typography.requireDisplayFont,
    ),
    requireTabularNums: asBoolean(
      typo.requireTabularNums,
      'typography.requireTabularNums',
      DEFAULT_DESIGN_CONFIG.typography.requireTabularNums,
    ),
    minHeadingRatio: asPositiveNumber(
      typo.minHeadingRatio,
      'typography.minHeadingRatio',
      DEFAULT_DESIGN_CONFIG.typography.minHeadingRatio,
    ),
  };

  let viewports = DEFAULT_DESIGN_CONFIG.viewports;
  if (parsed.viewports !== undefined) {
    if (!Array.isArray(parsed.viewports) || parsed.viewports.length === 0) {
      throw new Error('"viewports" must be a non-empty array.');
    }
    viewports = parsed.viewports.map((entry, idx) => {
      if (!isRecord(entry)) throw new Error(`"viewports[${idx}]" must be an object.`);
      if (typeof entry.name !== 'string' || entry.name.trim() === '') {
        throw new Error(`"viewports[${idx}].name" must be a non-empty string.`);
      }
      const width = asPositiveNumber(entry.width, `viewports[${idx}].width`, 0);
      const height = asPositiveNumber(entry.height, `viewports[${idx}].height`, 0);
      return { name: entry.name.trim(), width, height };
    });
  }

  const routes = asStringArray(parsed.routes, 'routes', DEFAULT_DESIGN_CONFIG.routes);

  let views: DesignView[] | undefined;
  if (parsed.views !== undefined) {
    if (!Array.isArray(parsed.views) || parsed.views.length === 0) {
      throw new Error('"views" must be a non-empty array.');
    }
    views = parsed.views.map((entry, idx) => {
      if (!isRecord(entry)) throw new Error(`"views[${idx}]" must be an object.`);
      if (typeof entry.name !== 'string' || entry.name.trim() === '') {
        throw new Error(`"views[${idx}].name" must be a non-empty string.`);
      }
      const route = entry.route === undefined ? '/' : entry.route;
      if (typeof route !== 'string' || route.trim() === '') {
        throw new Error(`"views[${idx}].route" must be a non-empty string.`);
      }
      let clicks: string[] = [];
      if (entry.clicks !== undefined) {
        if (!Array.isArray(entry.clicks) || !entry.clicks.every((c) => typeof c === 'string' && c.trim().length > 0)) {
          throw new Error(`"views[${idx}].clicks" must be an array of non-empty strings.`);
        }
        clicks = entry.clicks.map((c) => c.trim());
      }
      return { name: entry.name.trim(), route: route.trim(), clicks };
    });
  }

  return { mode: mode as DesignMode, tokenFiles, thresholds, geometry, typography, viewports, routes, views };
}

// --- Static design rules (D101-D104, D201-D204) ----------------------------

const BANNED_DISPLAY_FONT_RE = /\b(?:inter|geist(?:\s+sans)?|roboto)\b/i;
const GENERIC_SYSTEM_FONT_RE = /^\s*(?:system-ui|-apple-system|blinkmacsystemfont|'segoe ui'|"segoe ui"|segoe ui|roboto|arial|helvetica|sans-serif|,\s*)+\s*$/i;
const AI_GRADIENT_RE =
  /(?:linear|radial|conic)-gradient\([^)]*(?:indigo|purple|violet|fuchsia|cyan|#6366f1|#8b5cf6|#a855f7|#7c3aed|#4f46e5|#38bdf8|#06b6d4)[^)]*(?:indigo|purple|violet|fuchsia|cyan|#6366f1|#8b5cf6|#a855f7|#7c3aed|#4f46e5|#38bdf8|#06b6d4)/i;
const TAILWIND_AI_GRADIENT_RE =
  /\b(?:from|via|to)-(?:indigo|purple|violet|fuchsia)-(?:400|500|600|700)\b.*\b(?:from|via|to)-(?:indigo|purple|violet|fuchsia|cyan|pink)-(?:400|500|600|700)\b/i;
const COLD_SLATE_BG_RE = /#(?:0f172a|0f1420|111827|0b1120)\b/i;
const ELECTRIC_BLUE_ACCENT_RE = /#(?:4f8cff|6366f1|818cf8|8b5cf6|3b82f6|38bdf8)\b/i;
const BACKDROP_BLUR_RE = /backdrop-filter\s*:\s*[^;]*blur\(/gi;

const AI_COPY_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\u2728/, label: 'sparkle emoji' },
  { re: /\bsupercharge\s+your\b/i, label: '"supercharge your"' },
  { re: /\bunlock\s+(?:actionable\s+)?insights\b/i, label: '"unlock insights"' },
  { re: /\bseamlessly\b/i, label: '"seamlessly"' },
  { re: /\belevate\s+your\b/i, label: '"elevate your"' },
  { re: /\bnext-gen\b/i, label: '"next-gen"' },
  { re: /\brevolutionize\s+your\b/i, label: '"revolutionize your"' },
  { re: /\ball-in-one\s+solution\b/i, label: '"all-in-one solution"' },
];

const RAW_COLOR_RE = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\(\s*\d/;
const BORDER_RADIUS_PX_RE = /border-radius\s*:\s*([^;}{]+)/gi;
const FONT_FAMILY_RE = /font-family\s*:\s*([^;}{]+)/gi;
const CUSTOM_PROP_RE = /--([a-z0-9-]+)\s*:/gi;

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Extracts text inside :root { ... } and [data-theme...] { ... } blocks. */
function extractTokenBlockRanges(css: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const headerRe = /(?::root|\[data-theme[^\]]*\])\s*\{/gi;
  let match: RegExpExecArray | null;
  while ((match = headerRe.exec(css)) !== null) {
    const start = match.index;
    let depth = 0;
    let end = start;
    for (let i = start; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end > start) ranges.push([start, end]);
  }
  return ranges;
}

function insideRanges(index: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([start, end]) => index >= start && index < end);
}

/** Runs static UI craft checks (D101-D104, D201-D204) over a project repository. */
export function checkDesignStatic(
  files: string[],
  readFile: (rel: string) => string | null,
  config: DesignConfig,
): Finding[] {
  const severity = config.mode === 'report' ? 'warn' : 'error';
  const findings: Finding[] = [];
  const tokenFileSet = new Set(config.tokenFiles);

  const cssFiles = files.filter((f) => f.endsWith('.css') && !f.includes('.test.'));
  const uiCodeFiles = files.filter(
    (f) => /^(?:src\/.*\.(?:tsx|jsx)|index\.html)$/.test(f) && !f.includes('.test.'),
  );

  let allCssStripped = '';
  let rootTokenNames = new Set<string>();
  let totalBackdropBlurs = 0;
  let hasDistinctDisplayRole = false;
  let hasTabularNums = false;
  let hasFocusVisible = false;
  let hasActiveState = false;
  let sawColdSlateBg = false;
  let sawElectricBlue = false;
  let coldSlateFile: string | undefined;

  for (const file of cssFiles) {
    const raw = readFile(file);
    if (raw === null) continue;
    const css = stripCssComments(raw);
    allCssStripped += `\n${css}`;

    const tokenRanges = tokenFileSet.has(file) ? extractTokenBlockRanges(css) : [];
    for (const [start, end] of tokenRanges) {
      const block = css.slice(start, end);
      let propMatch: RegExpExecArray | null;
      CUSTOM_PROP_RE.lastIndex = 0;
      while ((propMatch = CUSTOM_PROP_RE.exec(block)) !== null) {
        rootTokenNames.add(propMatch[1].toLowerCase());
      }
    }

    // D101: Default AI display fonts
    if (config.typography.requireDisplayFont) {
      FONT_FAMILY_RE.lastIndex = 0;
      let fontMatch: RegExpExecArray | null;
      while ((fontMatch = FONT_FAMILY_RE.exec(css)) !== null) {
        const value = fontMatch[1].trim();
        if (value.startsWith('var(')) continue;
        if (BANNED_DISPLAY_FONT_RE.test(value) || GENERIC_SYSTEM_FONT_RE.test(value)) {
          findings.push({
            rule: 'D101',
            file,
            line: lineOf(css, fontMatch.index),
            severity,
            message: `AI-like default typography "${value}" — declare an intentional display/body font pairing.`,
          });
          break;
        }
      }
    }

    // D102: AI palette / glassmorphism clichés
    const gradMatch = AI_GRADIENT_RE.exec(css);
    if (gradMatch) {
      findings.push({
        rule: 'D102',
        file,
        line: lineOf(css, gradMatch.index),
        severity,
        message: 'AI-like indigo/purple/cyan gradient detected; use the project palette tokens instead.',
      });
    }
    if (COLD_SLATE_BG_RE.test(css)) {
      sawColdSlateBg = true;
      coldSlateFile ??= file;
    }
    if (ELECTRIC_BLUE_ACCENT_RE.test(css)) sawElectricBlue = true;
    const blurs = css.match(BACKDROP_BLUR_RE);
    if (blurs) totalBackdropBlurs += blurs.length;

    // D104: Hardcoded raw colors outside token blocks / token files
    const lines = css.split(/\r?\n/);
    let offset = 0;
    let rawColorViolationsInFile = 0;
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      const inTokenBlock = tokenFileSet.has(file) && insideRanges(offset, tokenRanges);
      if (!inTokenBlock && RAW_COLOR_RE.test(lineText) && !/data:image\//i.test(lineText)) {
        rawColorViolationsInFile++;
        if (rawColorViolationsInFile <= 3) {
          findings.push({
            rule: 'D104',
            file,
            line: i + 1,
            severity,
            message: 'Hardcoded raw color outside design token definitions — use a CSS custom property (var(--...)).',
          });
        }
      }
      offset += lineText.length + 1;
    }

    // D202: Distinct display/heading typography and tabular-nums
    if (
      /--font-(?:display|heading|serif|title)\b/i.test(css) ||
      /\bh[1-3]\b[^{]*\{[^}]*font-family\s*:/i.test(css)
    ) {
      hasDistinctDisplayRole = true;
    }
    if (/font-variant-numeric\s*:\s*[^;]*tabular-nums/i.test(css)) {
      hasTabularNums = true;
    }

    // D203: Deliberate interaction states
    if (/:focus-visible\b/.test(css)) hasFocusVisible = true;
    if (/:active\b/.test(css)) hasActiveState = true;

    // D204: Corner-radius discipline
    if (config.geometry.style !== 'soft') {
      BORDER_RADIUS_PX_RE.lastIndex = 0;
      let radMatch: RegExpExecArray | null;
      let radCount = 0;
      while ((radMatch = BORDER_RADIUS_PX_RE.exec(css)) !== null) {
        const val = radMatch[1].trim();
        if (val.includes('var(') || val.includes('%')) continue;
        const pxValues = [...val.matchAll(/(\d+(?:\.\d+)?)px/gi)].map((m) => Number(m[1]));
        const oversized = pxValues.find((px) => px > config.geometry.maxCardRadiusPx && px < 999);
        if (oversized !== undefined) {
          radCount++;
          if (radCount <= 3) {
            findings.push({
              rule: 'D204',
              file,
              line: lineOf(css, radMatch.index),
              severity,
              message: `border-radius ${oversized}px exceeds ${config.geometry.style} geometry limit (${config.geometry.maxCardRadiusPx}px).`,
            });
          }
        }
      }
    }
  }

  // Also check :root --radius token value for D204
  if (config.geometry.style !== 'soft') {
    const radiusVarRe = /--radius(?:-[a-z0-9-]+)?\s*:\s*(\d+(?:\.\d+)?)px/gi;
    let m: RegExpExecArray | null;
    while ((m = radiusVarRe.exec(allCssStripped)) !== null) {
      const px = Number(m[1]);
      if (px > config.geometry.maxCardRadiusPx && px < 999) {
        findings.push({
          rule: 'D204',
          file: config.tokenFiles[0],
          severity,
          message: `Token ${m[0].trim()} exceeds ${config.geometry.style} geometry limit (${config.geometry.maxCardRadiusPx}px).`,
        });
      }
    }
  }

  // D102 aggregate checks
  if (sawColdSlateBg && sawElectricBlue) {
    findings.push({
      rule: 'D102',
      file: coldSlateFile,
      severity,
      message: 'AI-like default palette detected (cold dark-slate background paired with electric blue/indigo accent).',
    });
  }
  if (totalBackdropBlurs > 2) {
    findings.push({
      rule: 'D102',
      severity,
      message: `Excessive glassmorphism (${totalBackdropBlurs} backdrop-filter blur rules; max 2).`,
    });
  }

  // Scan TSX / JSX / HTML for D102 (Tailwind AI gradients) and D103 (AI copy clichés)
  for (const file of uiCodeFiles) {
    const text = readFile(file);
    if (text === null) continue;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      if (TAILWIND_AI_GRADIENT_RE.test(lineText)) {
        findings.push({
          rule: 'D102',
          file,
          line: i + 1,
          severity,
          message: 'AI-like Tailwind purple/indigo/cyan gradient utility classes detected.',
        });
      }
      for (const pattern of AI_COPY_PATTERNS) {
        if (pattern.re.test(lineText)) {
          findings.push({
            rule: 'D103',
            file,
            line: i + 1,
            severity,
            message: `AI-like cliché copy or ornament (${pattern.label}) — write plain, human domain copy.`,
          });
        }
      }
    }
  }

  // D201: Core token system check
  const hasBgToken = [...rootTokenNames].some((n) => /(?:bg|background|surface|canvas|paper)/.test(n));
  const hasInkToken = [...rootTokenNames].some((n) => /(?:text|ink|fg|foreground)/.test(n));
  const hasAccentToken = [...rootTokenNames].some((n) => /(?:accent|primary|brand)/.test(n));
  if (rootTokenNames.size < 4 || !hasBgToken || !hasInkToken || !hasAccentToken) {
    findings.push({
      rule: 'D201',
      file: config.tokenFiles[0],
      severity,
      message: 'Missing declared CSS token system in :root (need surface/bg, ink/text, accent, and at least 4 custom properties).',
    });
  }

  // D202: Typographic craft check
  if (config.typography.requireDisplayFont && !hasDistinctDisplayRole) {
    findings.push({
      rule: 'D202',
      file: config.tokenFiles[0],
      severity,
      message: 'No distinct display/heading font role found (--font-display or dedicated h1-h3 font-family).',
    });
  }
  if (config.typography.requireTabularNums && !hasTabularNums) {
    findings.push({
      rule: 'D202',
      file: config.tokenFiles[0],
      severity,
      message: 'Missing font-variant-numeric: tabular-nums for clean numeric alignment.',
    });
  }

  // D203: Deliberate interaction states
  if (!hasFocusVisible || !hasActiveState) {
    const missing = [!hasFocusVisible && ':focus-visible', !hasActiveState && ':active'].filter(Boolean).join(' and ');
    findings.push({
      rule: 'D203',
      file: config.tokenFiles[0],
      severity,
      message: `Missing deliberate interactive CSS state(s): ${missing}.`,
    });
  }

  return findings;
}
