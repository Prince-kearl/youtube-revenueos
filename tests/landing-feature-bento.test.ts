import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bento = readFileSync("src/components/landing/FeatureBento.tsx", "utf8");
const landing = readFileSync("src/routes/landing.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");
const showcase = readFileSync("src/components/landing/HeroShowcase.tsx", "utf8");

test("the landing page shows the feature bento right after the problem section", () => {
  assert.match(landing, /<ProblemSection \/>\s+<FeatureBento \/>/);
  assert.match(
    landing,
    /import \{ FeatureBento, Tile \} from "@\/components\/landing\/FeatureBento";/,
  );
});

test("the bento: headline, two calls to action, eight real tools and the closing line", () => {
  assert.match(
    bento,
    /Run your channel\s*<br \/>\s*<span className="text-primary">Grow your revenue<\/span>/,
  );
  assert.match(bento, /<Link\s+to="\/signup"[\s\S]*?Start for free/);
  assert.match(bento, /href="#how-it-works"[\s\S]*?See how it works/);
  const titles = [...bento.matchAll(/title="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(titles, [
    "Revenue Analytics",
    "AI Descriptions",
    "Comment Automation",
    "Link Tracking",
    "Lead Inbox",
    "Brand Deals",
    "Audience",
    "Team",
  ]);
  assert.match(bento, /Use one or all\./);
});

test("illustrations are decorative; on phones the revenue chart gives way to its checklist", () => {
  assert.match(bento, /<div className="relative mt-auto flex-1" aria-hidden="true">/);
  assert.match(bento, /absolute bottom-6 right-8 top-4 hidden w-\[46%\][^"]* sm:flex/);
});

test("the landing page's links lead somewhere real", () => {
  // Every "get started" goes to sign-up (a signed-out visitor sent to /dashboard lands on sign-in).
  assert.doesNotMatch(landing, /to="\/dashboard"/);
  assert.doesNotMatch(bento, /to="\/dashboard"/);
  assert.equal(
    landing.match(/to="\/signup"/g)?.length,
    4,
    "nav, mobile menu, hero, final call to action",
  );
  // There is no public demo: the secondary hero button shows the product tour on this page.
  assert.match(landing, /href="#product"[\s\S]{0,400}\{content\.heroSecondaryCta\}/);
  // No dead "#" links in the footer, and every in-page target exists.
  assert.doesNotMatch(landing, /href="#"\s+className="flex items-center gap-1 text-sm/);
  for (const id of ["features", "how-it-works", "product", "faq", "contact"]) {
    const where = id === "features" ? bento : landing;
    assert.match(
      where,
      new RegExp(`id="${id}"[^>]*scroll-mt-`),
      `#${id} exists and clears the fixed nav`,
    );
  }
  assert.doesNotMatch(
    landing,
    /Changelog|Roadmap|"Docs"|"Blog"/,
    "no links to pages that do not exist",
  );
});

test("the landing page describes the product as it is", () => {
  assert.match(bento, /\/r\/\{slug\}/, "short links are /r/<slug>");
  assert.doesNotMatch(bento, /devices/, "Audience shows countries, age groups and gender");
  for (const missing of ["Real Time", "Campaigns", "AI Assistant"])
    assert.doesNotMatch(
      landing,
      new RegExp(`label: "${missing}"`),
      `${missing} is not a Tubify page`,
    );
  assert.doesNotMatch(landing, /FloatingStatCard/, "no unused components");
});

test("the contact form is labelled and reports a network failure", () => {
  for (const id of ["contact-name", "contact-email", "contact-message"]) {
    assert.match(landing, new RegExp(`htmlFor="${id}"`));
    assert.match(landing, new RegExp(`id="${id}"`));
  }
  assert.match(landing, /\} catch \{\s*toast\.error\("Couldn't reach us/);
});

test("the hero shows the product itself: one video's earnings, labelled as an example", () => {
  assert.doesNotMatch(landing, /landing_asset/, "the old stock artwork is gone");
  assert.match(landing, /<HeroShowcase \/>/);
  assert.match(showcase, /role="img"\s+aria-label=\{`Example: one YouTube video that earned/);
  assert.match(showcase, />\s*Example\s*</, "the figures are marked as an example");
  // Only things Tubify does: AdSense, brand deals, sales through a tracked /r/ link.
  for (const label of ["AdSense", "Brand deal", "Course sales via your link"])
    assert.match(showcase, new RegExp(`label: "${label}"`));
  assert.match(showcase, /\["preset", \d+\]/, "tracked /r/ links with their clicks");
  // Same visual language as the feature bento below it.
  assert.match(showcase, /border-white\/\[0\.08\] bg-\[#141414\]/);
  // The story loop starts only in the browser and never for reduced motion; the server renders
  // the finished state, and nothing that is there on first paint fades in from opacity 0.
  assert.match(
    showcase,
    /function useShowcaseStory\(\) \{\s+const \[beat, setBeat\] = useState\(SHOWCASE_BEATS\.length - 1\);/,
  );
  assert.match(showcase, /prefers-reduced-motion: reduce\)"\)\.matches\) return;/);
  assert.equal((showcase.match(/<AnimatePresence[^>]*initial=\{false\}/g) ?? []).length, 2);
  assert.match(
    styles,
    /\.landing-shimmer,\s+\.landing-drift,\s+\.landing-bob \{\s+animation: none;/,
  );
});

test("the problem tiles use the feature bento's tile and keep the admin-edited wording", () => {
  assert.match(
    landing,
    /import \{ FeatureBento, Tile \} from "@\/components\/landing\/FeatureBento"/,
  );
  assert.match(landing, /content\.problemItems\.map\(/);
  assert.match(landing, /title=\{it\.title\}/);
  assert.match(landing, /\{it\.desc\}/);
});

test("every section below the hero shares the bento's dark style and keeps admin wording", () => {
  for (const section of [
    "ContentMarqueeSection",
    "ProductShowcase",
    "HowItWorks",
    "BuiltForCreators",
    "FaqSection",
    "ContactSection",
  ]) {
    const body = landing.slice(landing.indexOf(`function ${section}()`));
    assert.match(body.slice(0, 4000), /DARK_SECTION/, `${section} uses the dark section`);
    assert.match(body.slice(0, 4000), /<SectionHeader /, `${section} uses the shared header`);
  }
  for (const field of [
    "showcaseHeading",
    "howItWorksHeading",
    "creatorsHeading",
    "faqHeading",
    "contactHeading",
    "finalCtaHeading",
  ])
    assert.match(landing, new RegExp(`content\\.${field}`));
  // The app mockup is drawn in the same dark style, not a light screen dropped into it.
  const mockup = landing.slice(landing.indexOf("function DashboardMockup()"));
  assert.match(mockup.slice(0, 600), /bg-\[#0e0e0e\] text-left text-white/);
  assert.doesNotMatch(mockup.slice(0, 5000), /bg-card|text-muted-foreground|border-border/);
});

test("scroll reveals never leave content hidden", () => {
  // Only where scroll timelines exist (otherwise no animation at all), never for reduced motion.
  assert.match(
    styles,
    /@supports \(animation-timeline: view\(\)\) \{\s+@media \(prefers-reduced-motion: no-preference\) \{\s+\.landing-reveal \{/,
  );
  assert.doesNotMatch(landing, /whileInView/);
});

test("the sign-in page is one centred card that follows the theme", () => {
  const signIn = readFileSync("src/routes/index.tsx", "utf8");
  assert.doesNotMatch(signIn, /HeroShowcase/, "no product pitch on the sign-in page");
  assert.match(
    signIn,
    /bg-\[#f5f5f4\][^"]*text-\[#0c0c0c\][^"]*dark:bg-\[#0c0c0c\] dark:text-white/,
  );
  // The form keeps its labels and every way in.
  assert.match(signIn, /htmlFor="signin-email"/);
  assert.match(signIn, /htmlFor="signin-password"/);
  assert.match(signIn, /Continue with Google/);
  assert.match(signIn, /to="\/forgot-password"/);
  assert.match(signIn, /Resend confirmation email/);
  assert.match(signIn, /Two-factor authentication/);
  assert.match(signIn, /<Link to="\/privacy"/);
  assert.match(signIn, /<Link to="\/terms"/);
});

test("the create-account page shares the sign-in page's centred card and theme", () => {
  const signIn = readFileSync("src/routes/index.tsx", "utf8");
  const signup = readFileSync("src/routes/signup.tsx", "utf8");
  const shell =
    /<main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-\[#f5f5f4\][^"]*dark:bg-\[#0c0c0c\] dark:text-white">/;
  assert.match(signIn, shell);
  assert.match(signup, shell);
  const card = /rounded-\[20px\] border border-black\/\[0\.08\] bg-white[^"]*dark:bg-\[#141414\]/;
  assert.match(signIn, card);
  assert.match(signup, card);
  // Every field has a label tied to it.
  for (const id of ["signup-name", "signup-email", "signup-password", "signup-confirm-password"]) {
    assert.match(signup, new RegExp(`htmlFor="${id}"`));
    assert.match(signup, new RegExp(`id="${id}"`));
  }
});
