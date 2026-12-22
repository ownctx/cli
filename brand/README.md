# ownctx Brand

<!-- markdownlint-disable MD033 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/wordmark-light.svg" />
  <img alt="ownctx" src="../assets/wordmark-light.svg" height="48" />
</picture>
<!-- markdownlint-enable MD033 -->

Single source of truth for machine-consumed tokens: [`tokens.json`](./tokens.json).

## Logo & Assets

| Asset                                                | Dimensions | Usage                                                      |
| ---------------------------------------------------- | ---------- | ---------------------------------------------------------- |
| [`mark-light.svg`](../assets/mark-light.svg)         | `48×48`    | Standalone icon on light surfaces (`#FFFFFF` / `#F6F8FA`)  |
| [`mark-dark.svg`](../assets/mark-dark.svg)           | `48×48`    | Standalone icon on dark surfaces (`#0D1117` / `#161B22`)   |
| [`wordmark-light.svg`](../assets/wordmark-light.svg) | `185×48`   | README light theme and `npmjs.com` `<img src>` fallback    |
| [`wordmark-dark.svg`](../assets/wordmark-dark.svg)   | `185×48`   | README dark theme (`prefers-color-scheme: dark`)           |
| [`social-preview.svg`](../assets/social-preview.svg) | `1280×640` | Vector source for the GitHub Social Preview                |
| [`social-preview.png`](../assets/social-preview.png) | `1280×640` | GitHub repository Social Preview upload (`#0D1117` canvas) |

`brand/` and `assets/` stay outside `package.json` `"files"`, so external embeds use absolute GitHub raw URLs with `wordmark-light.svg` as the `<img>` fallback for `npmjs.com`:

```html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-dark.svg"
  />
  <source
    media="(prefers-color-scheme: light)"
    srcset="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-light.svg"
  />
  <img
    alt="ownctx"
    src="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-light.svg"
    height="48"
  />
</picture>
```

## Construction & Alignment

- **Concept**: A field notebook paired with a `45°` downward coral-vermilion bookmark chevron (`▼`), symbolizing installing and owning reusable context templates in your repository.
- **Modular grid**: `48×48` mark canvas built on a base unit of `2` SVG units (`4px` in UI layouts), with a `3 : 1 : 4 : 1 : 5 : 1 : 3` horizontal rhythm keeping a uniform 1-unit negative-space channel.
- **Radii & cutout**: Three-tier radius hierarchy (`0` / `0.5` / `1.5` / `3` grid units; `0` / `2` / `6` / `12px` in UI) with concentric cutout clearance (`cutoutRadius = innerRadius + channelClearance`) around the chevron shoulders and tip.
- **Optical alignment**: Align adjacent wordmarks and UI labels to the notebook body (`y=6..42`, optical center `y=24`), letting the bookmark ribbon overshoot freely above (`y=3`).

## Colors

Verified WCAG 2.1 AA contrast ratios on `bg` / `surface` (light `#FFFFFF` / `#F6F8FA`, border `#D8DEE4`; dark `#0D1117` / `#161B22`, border `#30363D`). Canonical hex values live in [`tokens.json`](./tokens.json).

| Role      | Light hex | Light contrast (`bg` / `surface`) | Dark hex  | Dark contrast (`bg` / `surface`) |
| --------- | --------- | --------------------------------- | --------- | -------------------------------- |
| `ink`     | `#18181B` | `17.72:1` / `16.64:1`             | `#F4F4F5` | `17.22:1` / `15.74:1`            |
| `muted`   | `#52525B` | `7.73:1` / `7.26:1`               | `#A1A1AA` | `7.38:1` / `6.75:1`              |
| `accent`  | `#CC3F24` | `4.88:1` / `4.58:1`               | `#FF6B4A` | `6.72:1` / `6.14:1`              |
| `success` | `#1A7F37` | `5.08:1` / `4.77:1`               | `#3FB950` | `7.45:1` / `6.81:1`              |
| `warning` | `#9A6700` | `4.87:1` / `4.57:1`               | `#E3B341` | `9.72:1` / `8.89:1`              |
| `danger`  | `#CF222E` | `5.36:1` / `5.03:1`               | `#F85149` | `5.65:1` / `5.16:1`              |
| `info`    | `#0969DA` | `5.19:1` / `4.88:1`               | `#58A6FF` | `7.49:1` / `6.85:1`              |

## Typography

- Wordmarks set `ownctx` in lowercase `Geist` SemiBold, outlined directly to SVG `<path>` primitives.
- UI and docs use `Geist` (`typography.sans`) and `Geist Mono` (`typography.mono`) with system fallbacks in [`tokens.json`](./tokens.json).

## Terminal (CLI & VHS)

- **CLI roles (`terminal.cliRoles`)**: Map output through `node:util` `styleText` using standard 16-color roles (`bold`, `cyan`, `green`, `yellow`, `red`, `dim`) — never hardcode truecolor hex values.
- **VHS theme (`terminal.vhsTheme`)**: Apply the `ownctx Dark` 16-color palette (`#0D1117` background, `#F4F4F5` foreground, `#FF6B4A` cursor) from [`tokens.json`](./tokens.json) to `.tape` recordings.

## Guidelines

| Do                                                                                                                   | Don't                                                                          |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Keep mark and wordmark SVGs pure `<path>` primitives under 5 KB                                                      | Embed `<text>`, `<style>`, `<script>`, or font links in mark/wordmark SVGs     |
| Use coral-vermilion (`#CC3F24` / `#FF6B4A`) as the sole brand accent                                                 | Use purple gradients, AI sparkle icons, or off-palette accents                 |
| Write plain-English public copy (_"AI coding agent templates owned by your repo"_)                                   | Use internal jargon (`"harness"`, `"spec-driven"`) in public copy              |
| Preserve optical alignment (`y=6..42`), top overshoot (`y=3`), and keep `brand/` & `assets/` outside the npm package | Crop the overshoot, center on `0..48`, or ship brand assets in the npm package |
