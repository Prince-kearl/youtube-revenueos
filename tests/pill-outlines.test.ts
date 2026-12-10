import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Pill controls (the header search, hub tabs, range pickers, segmented tabs) need a visible
// outline in the light theme. The default design once drew glass pills with a white 22% edge,
// which disappeared on the light background.
const read = (path: string) => readFileSync(path, "utf8");

test("glass pills are outlined in the theme's border colour", () => {
  const styles = read("src/styles.css");
  assert.match(
    styles,
    /\.ios26 \.glass-pill \{\s+border-radius: 999px;\s+border: 1px solid var\(--border\);/,
  );
  assert.match(
    styles,
    /:root:not\(\.ios26\) \.glass-pill \{\s+border-radius: 999px;\s+border: 1px solid var\(--border\);/,
  );
  assert.doesNotMatch(styles, /\.ios26 \.glass-pill \{[^}]*white 22%/);
});

test("segmented pickers and tab lists carry an outline", () => {
  const cases: [string, RegExp][] = [
    ["src/components/ui/tabs.tsx", /rounded-lg border border-border bg-muted p-1/],
    ["src/routes/analytics.tsx", /flex rounded-full border border-border bg-accent p-1 text-xs/],
    ["src/routes/audience.tsx", /flex rounded-full border border-border bg-accent p-1 text-xs/],
    [
      "src/routes/billing.tsx",
      /inline-flex rounded-full border border-border bg-accent p-1 text-xs/,
    ],
    [
      "src/routes/dashboard.tsx",
      /gap-1 rounded-full border border-border bg-accent\/40 p-1 text-xs/,
    ],
    [
      "src/routes/notifications.tsx",
      /inline-flex rounded-full border border-border bg-accent p-1 text-sm/,
    ],
    [
      "src/routes/videos.tsx",
      /inline-flex rounded-full border border-border bg-accent p-1 text-sm/,
    ],
    ["src/routes/add-video.tsx", /rounded-full border border-border bg-accent\/50 p-1/],
  ];
  for (const [path, pattern] of cases) assert.match(read(path), pattern, path);
});
