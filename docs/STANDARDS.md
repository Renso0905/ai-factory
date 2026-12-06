# Engineering and security standards

Rules with an id are checked by `scripts/policy-check.ts` and fail the
`policy` job. The others are conventions reviewed by a human.

## Automated rules

| Id | Rule |
| --- | --- |
| P001 | Project keeps `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `package-lock.json`, `.github/CODEOWNERS` |
| P002 | Project has a workflow that calls the factory's `project-ci.yml` |
| W001 | Actions are pinned to a full commit SHA. Factory workflows may use a `vN` or `vN.N.N` tag. Docker actions use an `@sha256` digest |
| W002 | `pull_request_target` is not used |
| W003 | Every workflow declares a top-level `permissions` block |
| W004 | `permissions: write-all` is not used |
| S001 | No credential-shaped content (GitHub, Anthropic, AWS, Google API keys, private keys) |
| S002 | No `.env*` (except `.env.example`), `.pem`, `.p12`, `.pfx` or `.key` files |
| A001 | No import that breaks a boundary declared in the project's `factory.config.json` |
| A002 | `factory.config.json`, when present, is valid |
| D000 | `design.config.json`, when present, is valid (opt-in deterministic UI craft QC) |
| D101 | No default AI display fonts (`Inter`, `Geist`, `Roboto`, or bare `system-ui`) when `typography.requireDisplayFont` is enabled |
| D102 | No AI palette/surface clichés (indigo/purple/cyan gradients, cold slate + electric blue default pair, excessive `backdrop-filter: blur`) |
| D103 | No AI marketing copy clichés or sparkle ornament (`✨`, *"supercharge"*, *"seamlessly"*, etc.) in UI source |
| D104 | No hardcoded raw colors outside declared design token blocks/files |
| D201 | Declared CSS token system in `:root` (surface/bg, ink/text, accent, >= 4 tokens) |
| D202 | Distinct display vs. body typography and `font-variant-numeric: tabular-nums` |
| D203 | Deliberate tactile interaction states (`:focus-visible` and `:active`) |
| D204 | Corner-radius discipline matching `geometry.maxCardRadiusPx` |
| U101–U107 | Rendered Playwright AI-like detectors: card-ception, bloated radii, computed AI gradients/blur, default heading fonts, symmetric 3-col filler grids, card fatigue (>65% boxed sections), and flat uniform container hierarchy (capped by `thresholds.maxAiLike`) |
| U201, U202, U208 | Rendered Playwright ergonomic hygiene gate (must have 0 failures; separated from visual craft so leaf labels do not inflate craft scores): WCAG AA contrast, 44px mobile tap targets, zero horizontal overflow |
| U203–U207, U209–U212 | Rendered Playwright visual craft & empirical-aesthetics checks: reading measure & `tabular-nums`, heading scale, Reinecke & Gajos (2013) color budget, Berlyne/AIM Goldilocks density, Ngo (2003) optical balance, Miniukovich & De Angeli edge alignment, >= 3 typographic scale tiers, open figure-ground breathing room, and varied section prominence (floored by `thresholds.minHumanCraft`) |

`factory.config.json` example: files under `src/lib` may not import React.

```json
{ "boundaries": [{ "from": "src/lib", "forbid": ["react", "react-dom"] }] }
```

## Engineering conventions

- Every behaviour change comes with a test. Objective correctness is decided
  by tests, not by an AI review.
- Dependencies are installed with `npm ci` from a committed lockfile.
- Changes reach `main` only through pull requests.
- Each pull request references the issue it implements.
- Keep domain logic free of UI framework imports so it can be tested alone.

## Security conventions

- Credentials live in GitHub secrets or environment secrets, never in the
  repository, issue text or logs.
- Workflows start from `contents: read` and add scopes per job.
- Jobs that run project code get no secrets.
- Agents have retry limits (3 attempts per failing check) and jobs have
  timeouts, so a loop cannot run or spend without bound.
- Written instructions are not a control. Anything important is backed by a
  permission, a ruleset or a required check; see `GOVERNANCE.md`.
