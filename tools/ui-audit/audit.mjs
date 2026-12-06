// Rendered Browser UI Craft Audit runner (Playwright + Node 24).
// Usage: node tools/ui-audit/audit.mjs --dist <dir> --config <design.config.json> [--out <dir>]
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { parseDesignConfig } from '../../scripts/lib/design.ts';
import { formatAuditMarkdown, scoreUiAudit } from '../../scripts/lib/ui-score.ts';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function startStaticServer(distDir) {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0];
      const safePath = urlPath.replace(/^\/+/, '').replace(/\.\./g, '');
      let filePath = join(distDir, safePath || 'index.html');
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(distDir, 'index.html');
      }
      try {
        const body = readFileSync(filePath);
        const contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.on('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ server, port: typeof addr === 'object' && addr ? addr.port : 0 });
    });
  });
}

function slugRoute(route) {
  const cleaned = route.replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9-_]+/gi, '-');
  return cleaned || 'home';
}

async function captureViewportSnapshot(page, viewport, viewLabel, outDir) {
  const screenshotFile = `${viewport.name}-${slugRoute(viewLabel)}.png`;
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    await page.screenshot({ path: join(outDir, screenshotFile), fullPage: false });
  }

  const snapshot = await page.evaluate(() => {
    function parseRgba(str) {
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(str || '');
      if (!m) return null;
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    }

    function composite(fg, bg) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a <= 0) return { r: 255, g: 255, b: 255, a: 1 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function relativeLuminance(c) {
      const ch = [c.r, c.g, c.b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }

    function contrastRatio(fg, bg) {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    }

    function rgbToHsl(c) {
      const r = c.r / 255;
      const g = c.g / 255;
      const b = c.b / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      if (max === min) return { h: 0, s: 0, l };
      const d = max - min;
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      let h = 0;
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
      return { h, s, l };
    }

    function rgbChroma(c) {
      return (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
    }

    function isQuietColor(c) {
      const hsl = rgbToHsl(c);
      return rgbChroma(c) <= 0.14 || hsl.s <= 0.22;
    }

    function isAccentColor(c) {
      const hsl = rgbToHsl(c);
      return rgbChroma(c) >= 0.25 && hsl.s >= 0.45 && hsl.l >= 0.2 && hsl.l <= 0.85;
    }

    function resolveBackground(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgba(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
        if (bg && bg.a >= 0.99) break;
        cur = cur.parentElement;
      }
      let result = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        result = composite(layers[i], result);
      }
      return result;
    }

    function shortSelector(el) {
      const tag = el.tagName.toLowerCase();
      if (el.id) return `${tag}#${el.id}`;
      const cls = [...el.classList].slice(0, 2).join('.');
      return cls ? `${tag}.${cls}` : tag;
    }

    function hasAiGradient(bgImage) {
      if (!bgImage || !bgImage.includes('gradient(')) return false;
      const stops = [...bgImage.matchAll(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/gi)].map((m) =>
        rgbToHsl({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }),
      );
      const aiHues = stops.filter((hsl) => hsl.s >= 0.35 && ((hsl.h >= 225 && hsl.h <= 315) || (hsl.h >= 175 && hsl.h <= 205)));
      return aiHues.length >= 2;
    }

    function isSameColor(a, b) {
      if (!a || !b) return false;
      return Math.abs(a.r - b.r) < 4 && Math.abs(a.g - b.g) < 4 && Math.abs(a.b - b.b) < 4;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bodyStyle = getComputedStyle(document.body);
    const bodyFontSize = parseFloat(bodyStyle.fontSize) || 16;
    const rootBg = resolveBackground(document.body);

    const allNodes = [...document.querySelectorAll('body *')];
    const boxedSet = new Set();

    // First pass: detect visible boxed cards
    for (const el of allNodes) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 36) continue;
      if (rect.width >= vw * 0.98 && rect.height >= vh * 0.95) continue;
      const bg = parseRgba(st.backgroundColor);
      const parentBg = el.parentElement ? resolveBackground(el.parentElement) : rootBg;
      const hasDistinctBg = Boolean(bg && bg.a > 0.15 && !isSameColor(bg, parentBg));
      const borderW =
        Math.max(
          parseFloat(st.borderTopWidth) || 0,
          parseFloat(st.borderRightWidth) || 0,
          parseFloat(st.borderBottomWidth) || 0,
          parseFloat(st.borderLeftWidth) || 0,
        );
      const hasBorder = borderW > 0 && st.borderStyle !== 'none';
      const hasShadow = st.boxShadow && st.boxShadow !== 'none';
      const tag = el.tagName.toLowerCase();
      if (['button', 'input', 'select', 'textarea', 'a', 'label', 'nav', 'svg', 'path'].includes(tag)) continue;
      if (el.closest('nav')) continue;
      if ((hasDistinctBg && (hasBorder || hasShadow || parseFloat(st.borderTopLeftRadius) >= 6)) || (hasBorder && hasShadow)) {
        boxedSet.add(el);
      }
    }

    const elements = [];
    let maxHeadingPx = 0;
    const visibleContentRects = [];
    const majorBlockLeftEdges = [];
    let leftWeight = 0;
    let rightWeight = 0;

    // Surface color area tracking
    let accentArea = 0;
    const totalSurfaceArea = vw * vh;
    const rootIsQuiet = isQuietColor(rootBg);
    let quietArea = rootIsQuiet ? totalSurfaceArea : 0;

    for (const el of allNodes) {
      const tag = el.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'meta', 'link', 'svg', 'path', 'g', 'circle', 'rect', 'line', 'polyline'].includes(tag)) {
        continue;
      }
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      const inViewport = rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
      const directText = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => (n.textContent || '').trim())
        .join(' ')
        .trim();

      const isHeading = /^h[1-6]$/.test(tag);
      const fontSizePx = parseFloat(st.fontSize) || bodyFontSize;
      if (isHeading && fontSizePx > maxHeadingPx) maxHeadingPx = fontSizePx;

      const isInteractive =
        ['a', 'button', 'input', 'select', 'textarea'].includes(tag) ||
        ['button', 'tab', 'link', 'menuitem'].includes(el.getAttribute('role') || '');
      const isBoxedCard = boxedSet.has(el);

      // Check ancestor boxed card
      let insideBoxedCard = false;
      let p = el.parentElement;
      while (p) {
        if (boxedSet.has(p)) {
          insideBoxedCard = true;
          break;
        }
        p = p.parentElement;
      }

      // Check symmetric 3-column card grid
      let isSymmetricThreeColGrid = false;
      if (st.display === 'grid') {
        const tracks = st.gridTemplateColumns
          .split(/\s+/)
          .map((t) => parseFloat(t))
          .filter((n) => Number.isFinite(n) && n > 20);
        if (tracks.length === 3 && Math.max(...tracks) - Math.min(...tracks) <= 4) {
          const boxedChildren = [...el.children].filter((ch) => boxedSet.has(ch));
          if (boxedChildren.length >= 3) isSymmetricThreeColGrid = true;
        }
      }

      // Surface color stats in viewport
      if (inViewport) {
        const visW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
        const visH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
        const visArea = visW * visH;
        const bg = parseRgba(st.backgroundColor);
        if (bg && bg.a > 0.2 && visArea > 0) {
          if (isAccentColor(bg)) {
            accentArea += visArea;
          } else if (isQuietColor(bg) && !rootIsQuiet) {
            quietArea += visArea;
          }
        }
        if (directText.length > 0 || isInteractive || isBoxedCard || tag === 'img') {
          const clampedLeft = Math.max(0, rect.left);
          const clampedTop = Math.max(0, rect.top);
          const clampedRight = Math.min(vw, rect.right);
          const clampedBottom = Math.min(vh, rect.bottom);
          visibleContentRects.push({
            left: clampedLeft,
            top: clampedTop,
            right: clampedRight,
            bottom: clampedBottom,
          });
          const mid = vw / 2;
          const leftSpan = Math.max(0, Math.min(clampedRight, mid) - clampedLeft);
          const rightSpan = Math.max(0, clampedRight - Math.max(clampedLeft, mid));
          leftWeight += leftSpan * visH;
          rightWeight += rightSpan * visH;
        }
        if ((isBoxedCard || isHeading || tag === 'p' || tag === 'section' || tag === 'article') && rect.width >= 80) {
          majorBlockLeftEdges.push(Math.round(rect.left));
        }
      }

      const borderRadiusPx = parseFloat(st.borderTopLeftRadius) || 0;
      const isPillOrCircle = borderRadiusPx >= Math.min(rect.width, rect.height) / 2 - 1;
      const backdropFilter = st.backdropFilter || st.webkitBackdropFilter || 'none';
      const hasBackdropBlur = /blur\(/i.test(backdropFilter);

      let contrast = null;
      if (directText.length > 0) {
        const fg = parseRgba(st.color);
        const bg = resolveBackground(el);
        if (fg) contrast = contrastRatio(composite(fg, bg), bg);
      }

      const fontWeight = parseInt(st.fontWeight, 10) || 400;
      const isLargeText = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
      const hasNumericData =
        directText.length > 0 &&
        directText.length <= 24 &&
        /\d/.test(directText) &&
        /^[\d\s.,:%+\-/×x]+(?:\s*(?:lb|kg|kcal|g|min|hr|hrs|sets?|reps?))?$/i.test(directText);
      const usesTabularNums = /tabular-nums/i.test(st.fontVariantNumeric || '');
      const lineWidthCh = directText.length >= 60 ? rect.width / (fontSizePx * 0.55) : null;

      const isStructuralNeutral =
        !isBoxedCard &&
        !isHeading &&
        !isInteractive &&
        !isSymmetricThreeColGrid &&
        directText.length === 0 &&
        !hasAiGradient(st.backgroundImage) &&
        !hasBackdropBlur;

      elements.push({
        selector: shortSelector(el),
        tag,
        isStructuralNeutral,
        isBoxedCard,
        insideBoxedCard,
        borderRadiusPx,
        isPillOrCircle,
        hasAiGradient: hasAiGradient(st.backgroundImage),
        hasBackdropBlur,
        isHeading,
        fontFamily: st.fontFamily || '',
        fontSizePx,
        usesTabularNums,
        hasNumericData,
        contrastRatio: contrast,
        isLargeText,
        textAlign: st.textAlign || 'start',
        textCharCount: directText.length,
        lineWidthCh,
        isInteractive,
        widthPx: rect.width,
        heightPx: rect.height,
        isSymmetricThreeColGrid,
      });
    }

    // Union content density via 40x40 grid sampling
    const GRID = 40;
    let coveredCells = 0;
    for (let gy = 0; gy < GRID; gy++) {
      const py = ((gy + 0.5) / GRID) * vh;
      for (let gx = 0; gx < GRID; gx++) {
        const px = ((gx + 0.5) / GRID) * vw;
        for (const r of visibleContentRects) {
          if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
            coveredCells++;
            break;
          }
        }
      }
    }
    const contentDensityRatio = coveredCells / (GRID * GRID);

    // Optical balance (Ngo 2003)
    const totalWeight = leftWeight + rightWeight;
    const opticalBalance = totalWeight === 0 ? 1 : 1 - Math.abs(leftWeight - rightWeight) / totalWeight;

    // Edge alignment fluency (Miniukovich & De Angeli)
    let edgeAlignmentRatio = 1;
    if (majorBlockLeftEdges.length >= 2) {
      let aligned = 0;
      for (let i = 0; i < majorBlockLeftEdges.length; i++) {
        const x = majorBlockLeftEdges[i];
        const hasPeer = majorBlockLeftEdges.some((other, j) => j !== i && Math.abs(other - x) <= 4);
        if (hasPeer) aligned++;
      }
      edgeAlignmentRatio = aligned / majorBlockLeftEdges.length;
    }

    const accentAreaRatio = Math.min(1, accentArea / totalSurfaceArea);
    const quietGroundRatio = Math.max(0, Math.min(1, (quietArea - accentArea) / totalSurfaceArea));

    // Section boxiness (U106/U211) and container hierarchy uniformity (U107/U212)
    // Count top-level boxed cards (cards not nested inside another boxed card) and unboxed major sections.
    const topLevelBoxed = [...boxedSet].filter((el) => {
      let cur = el.parentElement;
      while (cur) {
        if (boxedSet.has(cur)) return false;
        cur = cur.parentElement;
      }
      return true;
    });

    const unboxedSections = [];
    for (const el of allNodes) {
      if (boxedSet.has(el)) continue;
      let insideBox = false;
      let cur = el.parentElement;
      while (cur) {
        if (boxedSet.has(cur)) {
          insideBox = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (insideBox) continue;
      const tag = el.tagName.toLowerCase();
      if (!['section', 'article', 'ul', 'ol', 'form', 'header'].includes(tag)) continue;
      if (el.closest('nav')) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 40) continue;
      // Ignore pure wrappers whose direct visible children are all boxed cards (e.g. <ul class="cards"> or <div class="weekly-stats">)
      const visibleChildren = [...el.children].filter((ch) => {
        const cr = ch.getBoundingClientRect();
        return cr.width > 0 && cr.height > 0;
      });
      if (visibleChildren.length > 0 && visibleChildren.every((ch) => boxedSet.has(ch))) continue;
      // Avoid double-counting nested unboxed sections
      if (unboxedSections.some((prev) => prev.contains(el))) continue;
      unboxedSections.push(el);
    }

    const boxedSectionCount = topLevelBoxed.length;
    const totalSectionCount = boxedSectionCount + unboxedSections.length;

    // Check if all top-level boxed cards look visually identical (same bg, border color, and vertical padding)
    let uniformBoxedCards = false;
    if (topLevelBoxed.length >= 3) {
      const signatures = new Set(
        topLevelBoxed.map((el) => {
          const st = getComputedStyle(el);
          return `${st.backgroundColor}|${st.borderTopColor}|${st.borderTopWidth}|${Math.round(parseFloat(st.paddingTop) || 0)}`;
        }),
      );
      uniformBoxedCards = signatures.size === 1;
    }

    // Distinct typography size tiers (separated by >= 2px)
    const rawSizes = elements
      .filter((e) => !e.isStructuralNeutral && (e.textCharCount > 0 || e.isHeading))
      .map((e) => Math.round(e.fontSizePx))
      .sort((a, b) => b - a);
    const typeTiers = [];
    for (const sz of rawSizes) {
      if (typeTiers.every((t) => Math.abs(t - sz) >= 2)) typeTiers.push(sz);
    }

    return {
      width: vw,
      height: vh,
      scrollWidth: document.documentElement.scrollWidth,
      headingToBodyRatio: maxHeadingPx > 0 ? maxHeadingPx / bodyFontSize : null,
      quietGroundRatio,
      accentAreaRatio,
      contentDensityRatio,
      opticalBalance,
      edgeAlignmentRatio,
      boxedSectionCount,
      totalSectionCount,
      uniformBoxedCards,
      distinctTypeTiers: typeTiers.length,
      elements,
    };
  });

  return {
    viewport: viewport.name,
    route: viewLabel,
    screenshotFile: outDir ? screenshotFile : undefined,
    ...snapshot,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      dist: { type: 'string', default: 'dist' },
      config: { type: 'string', default: 'design.config.json' },
      out: { type: 'string', default: '' },
    },
  });

  const distDir = resolve(values.dist);
  const configPath = resolve(values.config);
  const outDir = values.out ? resolve(values.out) : '';

  if (!existsSync(distDir)) {
    console.error(`Build output directory not found: ${distDir}`);
    process.exit(2);
  }
  if (!existsSync(configPath)) {
    console.error(`Design config not found: ${configPath}`);
    process.exit(2);
  }

  const config = parseDesignConfig(readFileSync(configPath, 'utf8'));
  const { server, port } = await startStaticServer(distDir);
  const browser = await chromium.launch();

  try {
    const targetViews =
      config.views && config.views.length > 0
        ? config.views
        : config.routes.map((route) => ({ name: route, route, clicks: [] }));

    const snapshots = [];
    for (const vp of config.viewports) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      for (const view of targetViews) {
        const url = `http://127.0.0.1:${port}${view.route.startsWith('/') ? view.route : `/${view.route}`}`;
        await page.goto(url, { waitUntil: 'networkidle' });
        for (const selector of view.clicks) {
          await page.locator(selector).first().click();
          await page.waitForTimeout(150);
        }
        await page.evaluate(() => document.fonts?.ready);
        snapshots.push(await captureViewportSnapshot(page, vp, view.name, outDir));
      }
      await page.close();
    }

    const report = scoreUiAudit(snapshots, config);
    const markdown = formatAuditMarkdown(report);
    console.log(markdown);

    if (outDir) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
      writeFileSync(join(outDir, 'summary.md'), markdown);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${markdown}\n`);
    }

    if (!report.passed && config.mode === 'enforce') {
      process.exit(1);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

await main();
