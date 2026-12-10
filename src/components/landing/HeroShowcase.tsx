import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BarChart3, Check, Inbox, Link2, MousePointer2 } from "lucide-react";

// The animated product bento shown beside the landing hero and on the sign-in page.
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
      // A few clicks, then it holds: left open, a count that only climbs ends up nonsense.
      if (SHOWCASE_BEATS[current].phase === "replied") setClicks((c) => Math.min(c + 1, 3));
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
  children: ReactNode;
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

export function HeroShowcase() {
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
