# design-tokens

Single source of the web's colours and layout sizes. Token files follow the shape of the
[Design Tokens Format Module 2025.10](https://www.designtokens.org/tr/2025.10/format/); a small
generator with no runtime dependencies writes `apps/web/src/styles/tokens.css` from them.

```
tokens/
  themes.json                       palettes and the default one
  primitives.tokens.json            raw values: color.* (sRGB objects), layout.* (dimensions)
  themes/<palette>.<mode>.tokens.json   semantic names -> references to primitives, no hex
  contrast-pairs.json               [foreground, background, minimum] checked for every theme
src/        resolve (references, types, colours), contrast (WCAG), generate (CSS)
build.mjs   CLI
test/       node --test, with fixtures for the CLI
```

```bash
pnpm tokens:build          # write apps/web/src/styles/tokens.css
pnpm check:tokens          # fail if that file is stale or a pair is below its minimum (CI: repo-checks)
pnpm --filter design-tokens test
```

- **Change a colour:** edit the primitive's `components` and `hex` together (the build refuses a
  mismatch and prints the right `components` for the `hex`), then `pnpm tokens:build`.
- **Add a semantic name:** add it to every `themes/*.tokens.json` at the same position (the build
  refuses themes whose names or order differ, so every palette writes the same variables in the
  same order) and, for text or a boundary, a pair to `contrast-pairs.json`. Names become CSS
  variables: one level, `[a-z][a-z0-9-]*`.
- The default palette is written on `:root` and `.dark` (and also on its own `[data-palette='<id>']`,
  so an element inside another palette can show it); any other palette on `[data-palette='<id>']`
  and `.dark[data-palette='<id>']`. The dark values are written once more for `.system` inside
  `@media (prefers-color-scheme: dark)` ("follow the system"). Light blocks come first, then dark,
  then system, and within each the default palette first: a later or more specific selector wins.
  Selectors use single quotes, as Prettier writes them, so the output stays formatted.
- **Add a palette:** add its shades to `primitives.tokens.json`, write
  `themes/<id>.light.tokens.json` and `themes/<id>.dark.tokens.json` with the same names as the
  others, list the id in `themes.json`, run `pnpm tokens:build`, then add the id to the web's
  `src/lib/palette.ts` and its name to `messages/{vi,en}.json` (`Appearance.palettes`).
- `apps/web` does not depend on this package: the generated CSS is committed (and checked for drift),
  so the web's Docker image and `next build` need nothing from here. `apps/web/src/styles/contrast.ts`
  keeps its own copy of the WCAG formula for browser tests.
