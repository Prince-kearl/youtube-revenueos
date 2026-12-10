import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Check,
  MousePointer2,
  Play,
  Youtube,
  Twitter,
  Instagram,
  Music2,
  MessageSquare,
  Link2,
  DollarSign,
  Sparkles,
  TrendingUp,
  Send,
  LifeBuoy,
  ChevronDown,
  BarChart3,
  Users2,
  LayoutDashboard,
  Handshake,
  Inbox,
  Settings,
  Search,
  User,
  Menu,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { HONEYPOT_FIELD } from "@/lib/honeypot";
import { HoneypotField } from "@/components/HoneypotField";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AreaChart, Area, PieChart, Pie, Cell, ResponsiveContainer } from "recharts";
import { useSiteContent } from "@/lib/stores";
import { BRAND } from "@/lib/brand";
import { CookieConsent } from "@/components/CookieConsent";
import { FeatureBento, Tile } from "@/components/landing/FeatureBento";

export const Route = createFileRoute("/landing")({
  component: Landing,
});

function Landing() {
  const [content] = useSiteContent();
  useEffect(() => {
    document.title = `${content.siteName} — ${content.tagline}`;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", content.seoDescription);
  }, [content.siteName, content.tagline, content.seoDescription]);

  return (
    // theme-light: this page has one fixed design, so it is pinned to the light palette and looks
    // the same whatever the visitor's colour scheme (see .theme-light in styles.css).
    <div className="theme-light min-h-screen bg-background text-foreground">
      {/* This panel used to be `relative z-0` — being positioned with an explicit (even zero)
          z-index opens its own stacking context, which trapped everything inside it, including
          NavBar's fixed z-30 pill: capped at this context, it could never outrank later top-level
          sections (ContentMarqueeSection, FinalCta, …) once they scrolled underneath it, since
          none of those set a z-index of their own either and DOM order decided the winner instead.
          Dropping z-0 removes that boundary — `relative` alone (no z-index) does not create a
          stacking context, so NavBar's z-30 now escapes to the page's root context and legitimately
          outranks every sibling section. The -z-10 glow blobs below still render correctly: with no
          local stacking context to escape to, their negative z-index is compared at the root level
          too, but since they only ever spatially overlap the hero content directly above them,
          that's the only place the ordering is visible — behind Hero, in front of nothing else. */}
      <div
        className="relative overflow-hidden"
        style={{
          background: "radial-gradient(circle at 22% 20%, #111111 0%, #0e0e0e 45%, #0c0c0c 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="hero-glow-aurora pointer-events-none -z-10"
          style={{
            background:
              "radial-gradient(circle, color-mix(in srgb, var(--primary) 55%, transparent) 0%, transparent 70%)",
          }}
        />
        <div
          aria-hidden="true"
          className="hero-glow-aurora hero-glow-aurora--secondary pointer-events-none -z-10"
          style={{
            background:
              "radial-gradient(circle, color-mix(in srgb, var(--primary) 45%, transparent) 0%, transparent 70%)",
          }}
        />
        <div className="pointer-events-none absolute -top-24 right-[-4rem] -z-10 h-80 w-80 rounded-full bg-brand-amber/10 blur-3xl" />
        <div className="pointer-events-none absolute -top-16 left-[-6rem] -z-10 h-72 w-72 rounded-full bg-primary/25 blur-3xl" />
        <NavBar />
        <Hero />
      </div>
      <ProblemSection />
      <FeatureBento />
      <ContentMarqueeSection />
      <ProductShowcase />
      <HowItWorks />
      <BuiltForCreators />
      <FaqSection />
      <ContactSection />
      <FinalCta />
      <FooterSection />
      <CookieConsent />
    </div>
  );
}

const NAV_DESTINATIONS: { label: string; href?: string; to?: string }[] = [
  { label: "Home", href: "#" },
  { label: "Features", href: "#features" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Product Showcase", href: "#product" },
  { label: "Support", to: "/support" },
  { label: "FAQ", href: "#faq" },
  { label: "Contact", href: "#contact" },
  { label: "Log In", to: "/" },
];

function NavBar() {
  const [content] = useSiteContent();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const goTo = (dest: { href?: string; to?: string }) => {
    setMobileMenuOpen(false);
    if (dest.to) {
      navigate({ to: dest.to });
    } else if (dest.href) {
      if (dest.href === "#") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        document.querySelector(dest.href)?.scrollIntoView({ behavior: "smooth" });
      }
    }
  };

  return (
    <header className="relative z-30">
      {/* Reserves the pill's normal-flow space so Hero isn't pulled up underneath it — the pill
          itself is `fixed`, not `sticky`, so it's the only piece that stays put on scroll; this
          spacer and everything else (including the dark gradient behind it) scrolls normally. */}
      <div className="h-24" aria-hidden="true" />

      {/* Dimmed, blurred backdrop behind the expanded mobile menu — closes it on click. Sits below
          the nav bar's own z-30 so the bar (and its expanded content) stay on top of the dimming. */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/30 backdrop-blur-sm md:hidden"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* The mobile menu is rendered as part of THIS same element (not a separate floating card)
          so it reads as the nav pill extending downward, matching the reference: a fixed 2rem
          corner radius (visually identical to rounded-full at h-16, but stays constant instead of
          ballooning into a stadium shape once the box grows taller with the menu open). */}
      <div
        className="nav-glow-motion fixed inset-x-4 top-4 z-30 mx-auto max-w-6xl overflow-hidden rounded-[2rem] border border-white/10 shadow-xl backdrop-blur-xl"
        style={{
          background:
            "radial-gradient(circle at 22% 40%, color-mix(in srgb, color-mix(in srgb, var(--primary) 45%, #141414) 80%, transparent) 0%, color-mix(in srgb, #141414 80%, transparent) 55%, color-mix(in srgb, #0c0c0c 80%, transparent) 100%)",
        }}
      >
        <div className="flex h-16 items-center justify-between px-6">
          <img
            src={BRAND.wordmark}
            alt={content.siteName}
            width={480}
            height={248}
            className="h-10 w-auto object-contain"
          />
          <nav className="hidden items-center gap-7 text-sm font-medium text-white/70 md:flex">
            <a href="#" className="border-b-2 border-primary pb-1 text-white">
              Home
            </a>
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 outline-none hover:text-white">
                Features <ChevronDown className="h-3.5 w-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="theme-light">
                <DropdownMenuItem asChild>
                  <a href="#features">All Features</a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href="#how-it-works">How It Works</a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href="#product">Product Showcase</a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Link to="/support" className="hover:text-white">
              Support
            </Link>
            <a href="#faq" className="hover:text-white">
              FAQ
            </a>
            <a href="#contact" className="hover:text-white">
              Contact
            </a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="hidden items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/80 hover:text-white sm:flex"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white/30">
                <User className="h-3 w-3" />
              </span>
              Log In
            </Link>
            <Link
              to="/signup"
              className="hidden rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 md:inline-flex"
            >
              Get Started
            </Link>

            <button
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/5 text-white outline-none md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="flex flex-col gap-5 px-6 pb-6 pt-1 text-base font-medium text-white/90 md:hidden">
            {NAV_DESTINATIONS.filter((d) => d.label !== "Log In").map((dest) =>
              dest.to ? (
                <Link
                  key={dest.label}
                  to={dest.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-white"
                >
                  {dest.label}
                </Link>
              ) : (
                <a
                  key={dest.label}
                  href={dest.href}
                  onClick={(e) => {
                    if (dest.href && dest.href !== "#") {
                      e.preventDefault();
                      goTo(dest);
                    } else {
                      setMobileMenuOpen(false);
                    }
                  }}
                  className="hover:text-white"
                >
                  {dest.label}
                </a>
              ),
            )}
            <Link
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-1.5 hover:text-white"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white/30">
                <User className="h-3 w-3" />
              </span>
              Log In
            </Link>
            <Link
              to="/signup"
              onClick={() => setMobileMenuOpen(false)}
              className="flex h-11 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Get Started
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}

function useTypewriter(text: string, speed = 45) {
  const [displayed, setDisplayed] = useState(text);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplayed(text);
      return;
    }
    setDisplayed("");
    let i = 0;
    const interval = setInterval(() => {
      i += 1;
      setDisplayed(text.slice(0, i));
      if (i >= text.length) clearInterval(interval);
    }, speed);
    return () => clearInterval(interval);
  }, [text, speed]);

  return displayed;
}

function Hero() {
  const [content] = useSiteContent();
  const typedHeadline = useTypewriter(content.heroHeadline);
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-14">
      <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
        <div className="text-center lg:text-left">
          <h1
            className="text-5xl font-extrabold tracking-tight text-white sm:text-6xl"
            style={{ fontFamily: "'Space Grotesk', sans-serif" }}
          >
            <span aria-hidden="true">
              {typedHeadline}
              <span className="typewriter-cursor" />
            </span>
            <span className="sr-only">{content.heroHeadline}</span>
          </h1>
          <p className="mx-auto mt-5 max-w-lg text-lg text-white/60 lg:mx-0">
            {content.heroSubheadline}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <Link
              to="/signup"
              className="nav-glow-motion relative flex h-12 items-center gap-2 rounded-full border border-white/10 bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-xl transition-transform hover:scale-[1.02] hover:bg-primary/90"
            >
              {content.heroPrimaryCta} <ArrowRight className="h-4 w-4" />
            </Link>
            {/* There is no public demo account: this shows the product tour on this page. */}
            <a
              href="#product"
              className="nav-glow-motion relative flex h-12 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur-xl transition-transform hover:scale-[1.02] hover:bg-white/15"
            >
              <Play className="h-4 w-4" /> {content.heroSecondaryCta}
            </a>
          </div>
        </div>

        <HeroShowcase />
      </div>
    </section>
  );
}

// The app's own navigation (src/lib/creator-nav.ts), so the picture promises nothing it lacks.
const MOCKUP_NAV = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Videos", icon: Play },
  { label: "Analytics", icon: BarChart3 },
  { label: "Audience", icon: Users2 },
  { label: "AI Description Lab", icon: Sparkles },
  { label: "Link Tracking", icon: Link2 },
  { label: "Brand Deals", icon: Handshake },
  { label: "Comments", icon: MessageSquare },
  { label: "Lead Inbox", icon: Inbox },
  { label: "Settings", icon: Settings },
];

const MOCKUP_STATS = [
  { label: "Estimated Revenue", value: "$12,540.80", change: "18.6%" },
  { label: "RPM", value: "$4.72", change: "7.3%" },
  { label: "Views", value: "2.65M", change: "12.5%" },
  { label: "Subscribers", value: "+18.7K", change: "8.9%" },
];

const MOCKUP_REVENUE_TREND = [
  { day: "Jun 12", value: 800 },
  { day: "Jun 19", value: 1050 },
  { day: "Jun 26", value: 780 },
  { day: "Jul 03", value: 1200 },
  { day: "Jul 10", value: 950 },
];

const MOCKUP_TRAFFIC = [
  { label: "YouTube Search", pct: 41, color: "var(--color-primary)" },
  { label: "Suggested Videos", pct: 31, color: "var(--color-brand-purple)" },
  { label: "Browse Features", pct: 16, color: "var(--color-brand-blue)" },
  { label: "External", pct: 7, color: "var(--color-brand-amber)" },
  { label: "Others", pct: 5, color: "var(--color-muted-foreground)" },
];

const MOCKUP_VIDEOS = [
  { title: "10 Ways to Grow on YouTube This Year", views: "312.6K", revenue: "$1,245.80" },
  { title: "My Studio Setup for High Quality Videos", views: "210.4K", revenue: "$842.65" },
  { title: "How I Make $10K/Month on YouTube", views: "180.7K", revenue: "$715.20" },
];

function DashboardMockup() {
  const gradientId = useId();
  const panel = "rounded-[12px] border border-white/[0.08] bg-[#141414]";
  const label = "font-mono text-[9px] uppercase tracking-wider text-white/40";
  return (
    <div className="flex overflow-hidden rounded-[12px] border border-white/[0.06] bg-[#0e0e0e] text-left text-white">
      <div className="hidden w-40 shrink-0 border-r border-white/[0.06] bg-[#111111] p-3 sm:block">
        <div className="flex items-center px-1">
          <img src={BRAND.wordmark} alt="Tubify" width={480} height={248} className="h-6 w-auto" />
        </div>
        <div className="mt-4 space-y-0.5">
          {MOCKUP_NAV.map((n) => (
            <div
              key={n.label}
              className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10px] font-medium ${n.active ? "bg-primary/15 text-primary" : "text-white/50"}`}
            >
              <n.icon className="h-3 w-3 shrink-0" /> <span className="truncate">{n.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="min-w-0 flex-1 p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold">Dashboard Overview</p>
          <span className="rounded-md border border-white/10 px-2 py-0.5 font-mono text-[9px] text-white/50">
            Jun 12 – Jul 12
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {MOCKUP_STATS.map((s) => (
            <div key={s.label} className={`${panel} p-2.5`}>
              <p className={label}>{s.label}</p>
              <p className="mt-1 text-sm font-semibold tracking-tight">{s.value}</p>
              <p className="mt-0.5 font-mono text-[9px] text-success">↗ {s.change}</p>
            </div>
          ))}
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2">
          <div className={`col-span-2 ${panel} p-2.5`}>
            <p className={label}>Revenue over time</p>
            <div className="mt-1 h-20">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={MOCKUP_REVENUE_TREND}>
                  <defs>
                    <linearGradient id={`${gradientId}-revenue`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="var(--color-primary)"
                    strokeWidth={2}
                    fill={`url(#${gradientId}-revenue)`}
                    animationDuration={1600}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className={`${panel} p-2.5`}>
            <p className={label}>Traffic sources</p>
            <div className="mt-1 h-20">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={MOCKUP_TRAFFIC}
                    dataKey="pct"
                    nameKey="label"
                    innerRadius="58%"
                    outerRadius="100%"
                    stroke="#141414"
                    strokeWidth={2}
                    animationDuration={1400}
                  >
                    {MOCKUP_TRAFFIC.map((t) => (
                      <Cell key={t.label} fill={t.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className={`mt-2 ${panel} p-2.5`}>
          <p className={label}>Top performing videos</p>
          <div className="mt-1.5 space-y-1.5">
            {MOCKUP_VIDEOS.map((v, i) => (
              <div key={v.title} className="flex items-center justify-between gap-2 text-[10px]">
                <span className="w-3 shrink-0 font-mono text-white/30">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-white/80">{v.title}</span>
                <span className="shrink-0 font-mono text-white/40">{v.views}</span>
                <span className="shrink-0 font-mono font-semibold text-primary">{v.revenue}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============ HERO SHOWCASE ============
// A small bento in the same language as the feature grid further down (dark tiles, thin
// borders, mono labels, dot matrices), telling one short story on a loop: a viewer asks for a
// link, Tubify replies with a tracked /r/ link, and the click lands in Link Tracking. Every part
// is something Tubify really does; the figures are labelled as an example. Decorative to
// assistive technology except for one description of the whole scene.
// The server renders the finished state (reply sent) and the loop only starts in the browser, so
// nothing is ever invisible before it runs; for reduced motion it never starts.

const SHOWCASE_SOURCES = [
  { label: "AdSense", amount: 612 },
  { label: "Brand deal", amount: 1200 },
  { label: "Course sales via your link", amount: 674 },
];
const SHOWCASE_TOTAL = SHOWCASE_SOURCES.reduce((sum, s) => sum + s.amount, 0);
const SHOWCASE_LINKS = [
  ["course", 318],
  ["preset", 151],
  ["merch", 88],
] as const;
// Weekly earnings as dot columns, the latest weeks in the brand colour.
const SHOWCASE_WEEKS = [2, 3, 2, 3, 4, 3, 4, 5, 4, 6, 7, 9, 8, 10];
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** The story's beats and how long each stays on screen (ms). */
const SHOWCASE_BEATS = [
  { phase: "asked", ms: 1400 },
  { phase: "typing", ms: 1600 },
  { phase: "replied", ms: 3200 },
] as const;
type ShowcasePhase = (typeof SHOWCASE_BEATS)[number]["phase"];

function useShowcaseStory() {
  const [beat, setBeat] = useState(SHOWCASE_BEATS.length - 1);
  const [clicks, setClicks] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let current = SHOWCASE_BEATS.length - 1;
    let timer: ReturnType<typeof setTimeout>;
    const advance = () => {
      current = (current + 1) % SHOWCASE_BEATS.length;
      setBeat(current);
      if (SHOWCASE_BEATS[current].phase === "replied") setClicks((c) => c + 1);
      timer = setTimeout(advance, SHOWCASE_BEATS[current].ms);
    };
    timer = setTimeout(advance, 2400);
    return () => clearTimeout(timer);
  }, []);
  return { phase: SHOWCASE_BEATS[beat].phase as ShowcasePhase, clicks };
}

function ShowcaseTile({
  icon: Icon,
  title,
  children,
  className = "",
}: {
  icon: typeof BarChart3;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`landing-tile relative overflow-hidden rounded-[14px] border border-white/[0.08] bg-[#141414] text-left ${className}`}
    >
      <p className="relative z-10 flex items-center gap-2 px-5 pt-4 text-[13px] font-semibold text-white">
        <Icon className="h-3.5 w-3.5 text-white/70" />
        {title}
      </p>
      {children}
    </div>
  );
}

const bubbleMotion = {
  initial: { opacity: 0, y: 8, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, transition: { duration: 0.2 } },
  transition: { type: "spring", stiffness: 320, damping: 24 },
} as const;

function HeroShowcase() {
  const { phase, clicks } = useShowcaseStory();
  // The click from the reply lands on /r/preset a moment after it is sent.
  const presetLit = phase === "replied" && clicks > 0;
  return (
    <div
      role="img"
      aria-label={`Example: one YouTube video that earned ${usd(SHOWCASE_TOTAL)} — ${SHOWCASE_SOURCES.map((s) => `${usd(s.amount)} from ${s.label.toLowerCase()}`).join(", ")} — the links in its description with the clicks each got, and a viewer's question answered in the lead inbox with a tracked link.`}
      className="relative mx-auto w-full max-w-[34rem]"
    >
      <div aria-hidden="true" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* What the video earned */}
        <ShowcaseTile icon={BarChart3} title="Revenue per video" className="sm:col-span-2">
          <span className="absolute right-4 top-4 rounded-full border border-white/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/40">
            Example
          </span>
          <div className="flex items-end justify-between gap-4 px-5 pb-5 pt-3">
            <div className="min-w-0">
              <p className="truncate text-[12px] text-white/50">
                I Edited 10x Faster — My Full Workflow
              </p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-white">
                {usd(SHOWCASE_TOTAL)}
              </p>
              <ul className="mt-3 space-y-1.5 text-[12px] text-white/80">
                {SHOWCASE_SOURCES.map((source) => (
                  <li key={source.label} className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-white/60" />
                    <span className="truncate">{source.label}</span>
                    <span className="font-mono text-white/45">{usd(source.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="hidden shrink-0 items-end gap-[6px] sm:flex">
              {SHOWCASE_WEEKS.map((v, c) => {
                const latest = c >= SHOWCASE_WEEKS.length - 4;
                return (
                  <div key={c} className="flex flex-col-reverse gap-[5px]">
                    {Array.from({ length: 10 }).map((_, r) => (
                      <span
                        key={r}
                        className={`block h-[5px] w-[5px] rounded-full ${latest && r < v ? "landing-shimmer" : ""}`}
                        style={{
                          background:
                            r < v
                              ? latest
                                ? "var(--primary)"
                                : "rgba(255,255,255,0.45)"
                              : "rgba(255,255,255,0.08)",
                          // A wave rising up the newest weeks.
                          animationDelay: latest ? `${r * 120 + c * 60}ms` : undefined,
                        }}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </ShowcaseTile>

        {/* Which links got the clicks — /r/preset lights up when the reply's click arrives */}
        <ShowcaseTile icon={Link2} title="Link Tracking" className="min-h-[170px]">
          <div className="absolute inset-x-0 bottom-4 space-y-2">
            {SHOWCASE_LINKS.map(([slug, base]) => {
              const lit = slug === "preset" && presetLit;
              const count = slug === "preset" ? base + clicks : base;
              return (
                <div
                  key={slug}
                  className={`flex items-center gap-2 border-t border-white/[0.06] px-5 pt-2 transition-colors duration-500 ${lit ? "bg-primary/[0.07]" : ""}`}
                >
                  <span
                    className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition-colors duration-500 ${lit ? "border-primary/50 text-primary" : "border-white/10 text-white/45"}`}
                  >
                    /r/{slug}
                  </span>
                  <span className="h-px flex-1 border-t border-dashed border-white/15" />
                  <span className="relative h-4 overflow-hidden font-mono text-[11px] text-white/80">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={count}
                        className={`block ${lit ? "text-primary" : ""}`}
                        initial={{ y: 12, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -12, opacity: 0 }}
                        transition={{ duration: 0.35 }}
                      >
                        {count}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </div>
              );
            })}
          </div>
        </ShowcaseTile>

        {/* A viewer's question, answered with a tracked link */}
        <ShowcaseTile icon={Inbox} title="Lead Inbox" className="hidden min-h-[170px] sm:block">
          <div
            className="absolute inset-0 top-10"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            <AnimatePresence initial={false}>
              <motion.p
                key="question"
                {...bubbleMotion}
                className="absolute left-4 top-3 max-w-[80%] rounded-[12px] rounded-tl-[4px] border border-white/10 bg-[#1b1b1b] px-2.5 py-1.5 text-[11px] leading-snug text-white/75"
              >
                Where can I get your preset? 🙏
              </motion.p>
              {phase === "typing" && (
                <motion.div
                  key="typing"
                  {...bubbleMotion}
                  className="absolute right-4 top-[52px] flex h-7 w-14 items-center justify-center gap-1 rounded-full bg-primary"
                >
                  {[0, 1, 2].map((d) => (
                    <span
                      key={d}
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-white"
                      style={{ animationDelay: `${d * 160}ms` }}
                    />
                  ))}
                </motion.div>
              )}
              {phase === "replied" && (
                <motion.p
                  key="reply"
                  {...bubbleMotion}
                  className="absolute right-4 top-[52px] max-w-[80%] rounded-[12px] rounded-tr-[4px] bg-primary px-2.5 py-1.5 text-[11px] leading-snug text-white"
                >
                  Here you go: <span className="font-mono">/r/preset</span> 🎬
                </motion.p>
              )}
            </AnimatePresence>
            <MousePointer2 className="landing-drift absolute bottom-[14%] left-[14%] h-5 w-5 fill-white/10 text-white/60" />
          </div>
        </ShowcaseTile>
      </div>
    </div>
  );
}

const PROBLEM_ICONS = [TrendingUp, MessageSquare, DollarSign];

/** Studio's numbers: views and watch time are there, revenue per video is a question mark. */
function ViewsNotRevenueArt() {
  const rows = [
    { label: "Views", value: "48.2K", width: "88%" },
    { label: "Watch time", value: "2.1K h", width: "64%" },
  ];
  return (
    <div className="absolute inset-x-6 bottom-6 space-y-3">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="flex justify-between font-mono text-[10px] text-white/45">
            <span>{row.label}</span>
            <span className="text-white/75">{row.value}</span>
          </div>
          <span
            className="mt-1 block h-1.5 rounded-full bg-white/25"
            style={{ width: row.width }}
          />
        </div>
      ))}
      <div>
        <div className="flex justify-between font-mono text-[10px] text-white/45">
          <span>Revenue for this video</span>
          <span className="landing-shimmer text-primary">?</span>
        </div>
        <span className="mt-1 block h-1.5 rounded-full border border-dashed border-primary/50" />
      </div>
    </div>
  );
}

/** Unanswered comments stacking up. */
function CommentsPileArt() {
  const comments = ["link please?", "@sam_edits where's the preset", "price??"];
  return (
    <div className="absolute inset-x-6 bottom-6">
      <span className="absolute -top-3 right-0 z-10 rounded-full bg-primary px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
        38 unanswered
      </span>
      <div className="space-y-1.5">
        {comments.map((text, i) => (
          <p
            key={text}
            className="landing-bob w-fit max-w-full truncate rounded-[10px] rounded-tl-[3px] border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-white/60"
            style={{ marginLeft: `${i * 14}px`, animationDelay: `${i * 400}ms` }}
          >
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** Deals and payouts scattered across tools. */
function ScatteredToolsArt() {
  const tools = [
    { name: "Sheets", x: "0%", y: "0px" },
    { name: "Email", x: "38%", y: "10px" },
    { name: "Notes", x: "70%", y: "-4px" },
    { name: "DMs", x: "14%", y: "44px" },
    { name: "PayPal", x: "54%", y: "52px" },
  ];
  return (
    <div className="absolute inset-x-6 bottom-6 h-[86px]">
      {tools.map((tool, i) => (
        <span
          key={tool.name}
          className="landing-bob absolute rounded-[8px] border border-white/10 bg-[#1b1b1b] px-2.5 py-1 font-mono text-[10px] text-white/55"
          style={{ left: tool.x, top: tool.y, animationDelay: `${i * 300}ms` }}
        >
          {tool.name}
        </span>
      ))}
    </div>
  );
}

const PROBLEM_ART = [ViewsNotRevenueArt, CommentsPileArt, ScatteredToolsArt];

function ProblemSection() {
  const [content] = useSiteContent();
  return (
    <section className="bg-[#0c0c0c] pt-20 text-white sm:pt-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeader kicker="The problem" heading={content.problemHeading} />
        <div className="landing-reveal mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {content.problemItems.map((it, i) => {
            const Art = PROBLEM_ART[i];
            return (
              <Tile
                key={i}
                icon={PROBLEM_ICONS[i] ?? TrendingUp}
                title={it.title}
                className="landing-tile min-h-[300px]"
                art={Art ? <Art /> : undefined}
              >
                {it.desc}
              </Tile>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ============ SECTIONS BELOW THE FEATURE BENTO ============
// One visual language down the whole page, the feature bento's: near-black sections, #141414
// tiles with thin white borders, a mono kicker over a left-aligned heading, white for the key
// words and white/55 for the rest. Wording that the Admin content editor controls stays in
// useSiteContent. Headers and grids rise in as they scroll into view (CSS scroll timeline only,
// see .landing-reveal in styles.css: never hidden where it is unsupported or motion is reduced).

const DARK_SECTION = "bg-[#0c0c0c] py-12 text-white sm:py-14";
const GRID_LINES = {
  backgroundImage:
    "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
  backgroundSize: "18px 18px",
};

function SectionHeader({
  kicker,
  icon: Icon,
  heading,
  children,
}: {
  kicker: string;
  icon?: typeof Sparkles;
  heading: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`landing-reveal ${children ? "grid gap-6 lg:grid-cols-2 lg:items-end" : ""}`}>
      <div>
        <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">
          {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
          {kicker}
        </p>
        <h2 className="mt-3 max-w-2xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
          {heading}
        </h2>
      </div>
      {children && (
        <p className="max-w-md text-[15px] leading-relaxed text-white/55 lg:justify-self-end">
          {children}
        </p>
      )}
    </div>
  );
}

function ProductShowcase() {
  const [content] = useSiteContent();
  return (
    <section id="product" className={`scroll-mt-28 ${DARK_SECTION}`}>
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeader kicker={content.showcaseBadge} heading={content.showcaseHeading}>
          {content.showcaseSubtext}
        </SectionHeader>
        <div className="landing-reveal relative isolate mt-10">
          <div
            aria-hidden="true"
            className="landing-glow pointer-events-none absolute inset-x-[10%] -bottom-8 top-[15%] -z-10 rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle, color-mix(in srgb, var(--primary) 40%, transparent) 0%, transparent 70%)",
            }}
          />
          <div className="rounded-[16px] border border-white/[0.08] bg-[#141414] p-2 sm:p-3">
            <div className="flex items-center gap-1.5 px-2 pb-2.5 pt-1" aria-hidden="true">
              {[0, 1, 2].map((d) => (
                <span key={d} className="h-2.5 w-2.5 rounded-full bg-white/15" />
              ))}
            </div>
            <DashboardMockup />
          </div>
        </div>
      </div>
    </section>
  );
}

const HOW_IT_WORKS_ICONS = [Youtube, Sparkles, MessageSquare, DollarSign];

/** Where this step sits in the journey: a progress strip and its number. */
function StepArt({ step, total }: { step: number; total: number }) {
  return (
    <div className="absolute inset-x-6 bottom-6 flex items-end justify-between">
      <div className="flex gap-1.5">
        {Array.from({ length: total }).map((_, k) => (
          <span
            key={k}
            className={`h-1.5 w-7 rounded-full ${k <= step ? "bg-primary" : "bg-white/10"} ${k === step ? "landing-shimmer" : ""}`}
          />
        ))}
      </div>
      <span className="font-mono text-5xl font-semibold leading-none text-white/[0.08]">
        {String(step + 1).padStart(2, "0")}
      </span>
    </div>
  );
}

function HowItWorks() {
  const [content] = useSiteContent();
  const steps = content.howItWorksSteps;
  return (
    <section id="how-it-works" className={`scroll-mt-28 ${DARK_SECTION}`}>
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeader kicker="How it works" heading={content.howItWorksHeading}>
          {content.howItWorksSubtitle}
        </SectionHeader>
        <div className="landing-reveal mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <Tile
              key={i}
              icon={HOW_IT_WORKS_ICONS[i] ?? Sparkles}
              title={s.title}
              className="landing-tile min-h-[240px]"
              art={<StepArt step={i} total={steps.length} />}
            >
              {s.desc}
            </Tile>
          ))}
        </div>
      </div>
    </section>
  );
}

function BuiltForCreators() {
  const [content] = useSiteContent();
  const rows = [
    { name: "Alex Chen", role: "Owner", leads: 128, revenue: "$44,300" },
    { name: "Jamie Rivera", role: "Setter", leads: 96, revenue: "$18,200" },
    { name: "Sam Patel", role: "Setter", leads: 61, revenue: "$9,600" },
  ];
  const mostLeads = Math.max(...rows.map((r) => r.leads));
  return (
    <section className={DARK_SECTION}>
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeader kicker="Your team" icon={Users2} heading={content.creatorsHeading}>
          {content.creatorsSubtitle}
        </SectionHeader>
        <div className="landing-reveal mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {rows.map((r, i) => (
            <div
              key={r.name}
              className="landing-tile rounded-[14px] border border-white/[0.08] bg-[#141414] p-5"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`grid h-9 w-9 place-items-center rounded-full text-xs font-semibold ${i === 0 ? "bg-primary text-white" : "bg-white/10 text-white/70"}`}
                >
                  {r.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{r.name}</p>
                  <p className="font-mono text-[10px] uppercase tracking-wider text-white/40">
                    {r.role}
                  </p>
                </div>
              </div>
              <p className="mt-5 font-mono text-[10px] uppercase tracking-wider text-white/40">
                Revenue driven
              </p>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-white">{r.revenue}</p>
              <div className="mt-4 flex items-center justify-between font-mono text-[10px] text-white/45">
                <span className="uppercase tracking-wider">Leads</span>
                <span className="text-white/80">{r.leads}</span>
              </div>
              <div className="mt-1.5 flex gap-[3px]" aria-hidden="true">
                {Array.from({ length: 24 }).map((_, k) => (
                  <span
                    key={k}
                    className="h-[5px] w-[5px] rounded-full"
                    style={{
                      background:
                        k / 24 < r.leads / mostLeads ? "var(--primary)" : "rgba(255,255,255,0.1)",
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function FaqSection() {
  const [content] = useSiteContent();
  return (
    <section id="faq" className={`scroll-mt-28 ${DARK_SECTION}`}>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-6 lg:grid-cols-[1fr_1.5fr]">
        <SectionHeader kicker="FAQ" heading={content.faqHeading} />
        <Accordion
          type="single"
          collapsible
          className="landing-reveal rounded-[14px] border border-white/[0.08] bg-[#141414] px-2"
        >
          {content.faqs.map((f, i) => (
            <AccordionItem
              key={i}
              value={`item-${i}`}
              className="border-white/[0.06] last:border-0"
            >
              <AccordionTrigger className="px-4 text-left text-sm font-medium text-white hover:no-underline [&>svg]:text-white/50">
                {f.q}
              </AccordionTrigger>
              <AccordionContent className="px-4 text-sm leading-relaxed text-white/55">
                {f.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

const CONTACT_FIELD =
  "w-full rounded-[var(--input-radius)] border border-white/10 bg-white/[0.03] px-3 text-sm text-white outline-none transition-colors placeholder:text-white/30 focus:border-primary";
const CONTACT_LABEL = "mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-white/45";

function ContactSection() {
  const [content] = useSiteContent();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [trap, setTrap] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim())
      return toast.error("Please fill in every field");
    setSending(true);
    try {
      const res = await fetch("/api/support/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message, [HONEYPOT_FIELD]: trap }),
      });
      if (res.status === 429) {
        toast.error("Too many messages from this network — please try again later");
        return;
      }
      if (!res.ok) {
        toast.error("Couldn't send your message — please try again");
        return;
      }
      setSent(true);
      toast.success("Thanks — we got it!", {
        description: `Someone from the ${content.siteName} team will follow up by email.`,
      });
    } catch {
      toast.error("Couldn't reach us — check your connection and try again");
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="contact" className={`scroll-mt-28 ${DARK_SECTION}`}>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-6 lg:grid-cols-[1fr_1.5fr]">
        <div>
          <SectionHeader kicker="Contact" icon={LifeBuoy} heading={content.contactHeading} />
          <p className="landing-reveal mt-4 max-w-md text-[15px] leading-relaxed text-white/55">
            {content.contactSubheading}
          </p>
        </div>

        <div className="landing-reveal rounded-[14px] border border-white/[0.08] bg-[#141414] p-6 sm:p-8">
          {sent ? (
            <div className="py-6 text-center">
              <p className="font-semibold text-white">Message sent.</p>
              <p className="mt-1 text-sm text-white/55">We'll get back to you at {email}.</p>
              <button
                onClick={() => {
                  setSent(false);
                  setName("");
                  setEmail("");
                  setMessage("");
                }}
                className="mt-4 text-sm font-medium text-primary hover:underline"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="relative space-y-4">
              <HoneypotField value={trap} onChange={setTrap} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="contact-name" className={CONTACT_LABEL}>
                    Name
                  </label>
                  <input
                    id="contact-name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className={`h-11 ${CONTACT_FIELD}`}
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" className={CONTACT_LABEL}>
                    Email
                  </label>
                  <input
                    id="contact-email"
                    autoComplete="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className={`h-11 ${CONTACT_FIELD}`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="contact-message" className={CONTACT_LABEL}>
                  What's going on?
                </label>
                <textarea
                  id="contact-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                  rows={4}
                  className={`py-2.5 ${CONTACT_FIELD}`}
                />
              </div>
              <button
                type="submit"
                disabled={sending}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-[var(--button-radius)] bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                <Send className="h-4 w-4" /> {sending ? "Sending…" : "Send Message"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

// Deterministic placeholder video library — Tubify has no real footage to show, so these are
// seeded (stable across reloads, unlike /random) picsum photos with fake-but-plausible titles/
// stats. Rather than aping a plain YouTube grid (title + views + age), each card is built to
// depict the section's own headline: the #-badge spans #1 through #1,042 to sell "first upload to
// thousandth," and the chip row swaps YouTube's views/channel line for the three things Tubify
// actually tracks per video — revenue, link clicks, comments — so the grid IS the product claim,
// not just decoration next to it.
const MARQUEE_TITLES = [
  "How I Made $12,400 From One Video",
  "The Brand Deal Breakdown Nobody Talks About",
  "My AdSense Revenue Every Month This Year",
  "I Tried Every Monetization Method",
  "Turning Comments Into Customers",
  "Behind The Scenes: A $40K Launch",
  "What I Wish I Knew About Sponsorships",
  "Reacting To My First Year Of Analytics",
  "The Setup That 10x'd My Revenue",
  "Q&A: Your Creator Business Questions",
  "Why I Stopped Chasing Views",
  "My Link-In-Bio Actually Converts Now",
];
const MARQUEE_VIDEOS = MARQUEE_TITLES.map((title, i) => ({
  title,
  image: `https://picsum.photos/seed/tubify-${i + 1}/700/394`,
  duration: ["4:12", "12:47", "0:58", "8:03", "21:15", "3:29", "15:40", "6:51"][i % 8],
  index: [1, 47, 156, 289, 438, 512, 601, 734, 812, 901, 968, 1042][i],
  revenue: [
    "$4,120",
    "$2,860",
    "$1,940",
    "$1,510",
    "$980",
    "$640",
    "$1,280",
    "$710",
    "$2,240",
    "$390",
    "$3,050",
    "$860",
  ][i],
  clicks: [842, 615, 493, 371, 248, 156, 402, 189, 728, 97, 934, 265][i],
  comments: [128, 94, 76, 58, 41, 27, 63, 33, 112, 19, 145, 47][i],
}));

const VIDEO_CHIP =
  "inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 font-mono text-[10px]";

function ContentMarqueeSection() {
  return (
    <section className={DARK_SECTION}>
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeader kicker="Your library" heading="Every video. Tracked automatically.">
          From your very first upload to your thousandth, Tubify keeps every video's revenue, links,
          and comments organized in one place.
        </SectionHeader>
        <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
          {MARQUEE_VIDEOS.map((v) => (
            <div key={v.title} className="landing-reveal group">
              <div className="relative aspect-video overflow-hidden rounded-[12px] border border-white/[0.08] bg-[#141414] transition-[transform,border-color] duration-300 group-hover:-translate-y-1 group-hover:border-white/20">
                <img
                  referrerPolicy="no-referrer"
                  src={v.image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={700}
                  height={394}
                  className="size-full object-cover opacity-80 transition-[transform,opacity] duration-500 group-hover:scale-105 group-hover:opacity-100"
                />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/50 backdrop-blur-md transition-[transform,background-color] duration-300 group-hover:scale-110 group-hover:bg-primary">
                    <Play className="ml-0.5 h-4 w-4 text-white" fill="white" />
                  </span>
                </span>
                <span className="absolute left-1.5 top-1.5 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                  #{v.index.toLocaleString()}
                </span>
                <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                  {v.duration}
                </span>
              </div>
              <p className="mt-2.5 line-clamp-1 text-sm font-medium leading-snug text-white/85">
                {v.title}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className={`${VIDEO_CHIP} border-primary/40 text-primary`}>
                  <DollarSign className="h-3 w-3" /> {v.revenue}
                </span>
                <span className={`${VIDEO_CHIP} text-white/60`}>
                  <Link2 className="h-3 w-3" /> {v.clicks}
                </span>
                <span className={`${VIDEO_CHIP} text-white/60`}>
                  <MessageSquare className="h-3 w-3" /> {v.comments}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  const [content] = useSiteContent();
  return (
    <section className="bg-[#0c0c0c] px-6 pb-20 pt-12 text-white sm:pt-14">
      <div className="landing-reveal relative mx-auto max-w-[69rem] overflow-hidden rounded-[16px] border border-white/[0.08] bg-gradient-to-br from-primary/30 via-[#141414] to-[#141414] p-10 text-center sm:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            ...GRID_LINES,
            maskImage: "radial-gradient(ellipse at center, black 20%, transparent 75%)",
          }}
        />
        <img
          src={BRAND.mascot}
          alt=""
          width={256}
          height={212}
          loading="lazy"
          className="landing-bob pointer-events-none relative mx-auto h-20 w-auto object-contain"
        />
        <h2 className="relative mx-auto mt-4 max-w-2xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
          {content.finalCtaHeading}
        </h2>
        <p className="relative mx-auto mt-3 max-w-md text-white/60">{content.finalCtaSubtitle}</p>
        <Link
          to="/signup"
          className="nav-glow-motion relative mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-transform hover:scale-[1.02] hover:bg-primary/90"
        >
          {content.heroPrimaryCta} <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}

const SOCIAL_ICONS: {
  key: "youtube" | "twitter" | "instagram" | "tiktok";
  icon: typeof Youtube;
  label: string;
}[] = [
  { key: "youtube", icon: Youtube, label: "YouTube" },
  { key: "twitter", icon: Twitter, label: "X (Twitter)" },
  { key: "instagram", icon: Instagram, label: "Instagram" },
  { key: "tiktok", icon: Music2, label: "TikTok" },
];

function FooterSection() {
  const [content] = useSiteContent();
  // Every link goes somewhere real: a section of this page or a public page.
  const columns: { title: string; links: { label: string; href?: string; to?: string }[] }[] = [
    {
      title: "Features",
      links: [
        { label: "Revenue Analytics", href: "#features" },
        { label: "AI Descriptions", href: "#features" },
        { label: "Comment Automation", href: "#features" },
        { label: "Link Tracking", href: "#features" },
        { label: "Brand Deals", href: "#features" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "How It Works", href: "#how-it-works" },
        { label: "FAQ", href: "#faq" },
        { label: "Support", to: "/support" },
      ],
    },
  ];
  const activeSocials = SOCIAL_ICONS.filter((s) => content.socialLinks[s.key]);
  return (
    <footer className="relative overflow-hidden border-t border-white/[0.08] bg-[#0a0a0a] text-background">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-10 px-6 pb-16 pt-16 sm:grid-cols-5">
        <div className="col-span-2">
          <img
            src={BRAND.wordmark}
            alt={content.siteName}
            width={480}
            height={248}
            loading="lazy"
            className="h-12 w-auto object-contain"
          />
          <p className="mt-3 max-w-xs text-sm text-background/60">{content.tagline}</p>
          {activeSocials.length > 0 && (
            <div className="mt-4 flex items-center gap-3 text-background/60">
              {activeSocials.map((s) => (
                <a
                  key={s.key}
                  href={content.socialLinks[s.key]}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={s.label}
                  className="hover:text-background"
                >
                  <s.icon className="h-4 w-4" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="text-sm font-semibold">{col.title}</p>
            <ul className="mt-3 space-y-2">
              {col.links.map((l) => (
                <li key={l.label}>
                  {l.to ? (
                    <Link to={l.to} className="text-sm text-background/60 hover:text-background">
                      {l.label}
                    </Link>
                  ) : (
                    <a href={l.href} className="text-sm text-background/60 hover:text-background">
                      {l.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div>
          <p className="text-sm font-semibold">Contact</p>
          <a
            href={`mailto:${content.contactEmail}`}
            className="mt-3 block break-all text-sm text-background/60 hover:text-background"
          >
            {content.contactEmail}
          </a>
          <a
            href="#contact"
            className="mt-2 inline-block text-sm text-background/60 hover:text-background"
          >
            Report a problem →
          </a>
        </div>
      </div>
      <div className="flex flex-col items-center justify-center gap-2 border-t border-white/10 px-6 py-5 text-center text-xs text-background/40 sm:flex-row sm:gap-4">
        <span>{content.copyrightText}</span>
        <span className="hidden sm:inline">·</span>
        <Link to="/privacy" className="hover:text-background/70">
          Privacy Policy
        </Link>
        <span className="hidden sm:inline">·</span>
        <Link to="/terms" className="hover:text-background/70">
          Terms of Service
        </Link>
      </div>
    </footer>
  );
}
