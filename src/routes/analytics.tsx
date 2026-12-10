import { EmptyState, ErrorState } from "@/components/ui-bits";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { RefreshCw, Youtube } from "lucide-react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { useLocalStore } from "@/lib/local-store";
import { ACTIVE_YOUTUBE_CHANNEL_KEY } from "@/components/YoutubeChannelSwitcher";
import { YoutubeReauthNotice } from "@/components/YoutubeReauthNotice";
import { TableRowSkeleton, KpiTrendCardSkeleton } from "@/components/skeletons";
import { KpiCarousel } from "@/components/KpiCarousel";
import { KpiTrendCard } from "@/components/KpiTrendCard";
import {
  analyticsSummaryUrl,
  analyticsVideoEarningsUrl,
  mapAnalyticsRevenue,
  mapVideoEarnings,
  videoEarningsText,
  type AnalyticsRevenueView,
} from "@/lib/analytics-revenue";
import { EMPTY_DASHBOARD_REVENUE, type RevenueFigure } from "@/lib/dashboard-revenue";
import { IS_LOCAL_DEMO } from "@/lib/demo-youtube";
import { useRevenueChannelId } from "@/lib/revenue-channel";
import type { RevenueSummaryResponse } from "@/lib/server/revenue-summary";
import type { RevenueVideosResponse } from "@/lib/server/revenue-videos";

export const Route = createFileRoute("/analytics")({
  component: Analytics,
});

type AnalyticsAvailability = "available" | "unavailable" | "disabled" | "forbidden";
// Views and watch time for the KPI row still come from the live YouTube route (asked not to
// fetch revenue). Revenue on this page comes from the canonical revenue API — see
// @/lib/analytics-revenue.
type TrendRow = {
  month?: string;
  views?: number;
  watchTimeMinutes?: number;
};
type TrendData = {
  analytics: TrendRow[];
  watchTimeStatus: AnalyticsAvailability;
};
type TrendResponse = { status?: string; data?: TrendData | null; error?: string };

// YouTube itself only ever distinguishes these two revenue types plus an unlabeled remainder
// (Shorts fund, Super Chat/Thanks, channel memberships, etc. are all folded into estimatedRevenue
// without their own line item in the public API) — "Other" is that remainder, computed here, not
// a stand-in for brand deals or affiliate income, which YouTube has no visibility into at all.
const REVENUE_SOURCE_COLORS = {
  ads: "var(--color-brand-blue)",
  premium: "var(--color-brand-purple)",
  other: "var(--color-brand-green)",
} as const;

function formatHours(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value / 60,
  );
}

function monthLabel(monthKey: string | undefined): string {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return "";
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Month-over-month % change between the last two points of a raw (non-cumulative) series — null
// when there isn't enough data or the baseline is zero (percent change is undefined there).
function pctChange(series: number[]): number | null {
  if (series.length < 2) return null;
  const prev = series.at(-2)!;
  const curr = series.at(-1)!;
  if (prev === 0) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

function signed(value: number, formatter: (n: number) => string): string {
  return `${value >= 0 ? "+" : "-"}${formatter(Math.abs(value))}`;
}

type Range = "3M" | "6M" | "12M";
type Tab = "video" | "traffic";
type BreakdownRow = Record<string, string | number | null>;

type BreakdownData = {
  /** "hidden": revenue was withheld from this viewer by the workspace's revenue visibility. */
  visibility?: { revenue: "visible" | "hidden" };
  range: Range;
  startDate: string;
  endDate: string;
  video: { rows: BreakdownRow[]; revenueAvailable: boolean };
  trafficSources: { rows: BreakdownRow[]; revenueAvailable: boolean };
};

type BreakdownResponse = {
  data?: BreakdownData | null;
  error?: string;
};

const ranges: Range[] = ["3M", "6M", "12M"];

function numericValue(value: string | number | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function formatRevenue(value: string | number | null | undefined, available: boolean): string {
  if (!available || value === null || value === undefined) return "Unavailable";
  return `$${numericValue(value).toFixed(2)}`;
}

function formatWatchTime(value: string | number | null | undefined): string {
  const minutes = numericValue(value);
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)} hrs` : `${Math.round(minutes)} min`;
}

function formatTrafficSource(value: string | number | null | undefined): string {
  return String(value ?? "UNSPECIFIED")
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function Analytics() {
  const [range, setRange] = useState<Range>("12M");
  const [tab, setTab] = useState<Tab>("video");
  const [activeChannelId] = useLocalStore<string | null>(ACTIVE_YOUTUBE_CHANNEL_KEY, null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    data: BreakdownData | null;
    loading: boolean;
    error: string | null;
  }>({ data: null, loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    setIsRefreshing(true);
    setRefreshError(null);
    // A range/tab/channel change with data already on screen keeps that data visible (loading
    // stays false) instead of blanking back to the skeleton — matches the pattern already
    // established in videos.$videoId.tsx for the same "refresh preserves data" requirement.
    setResult((previous) => ({
      ...previous,
      loading: previous.data ? false : true,
      error: previous.data ? previous.error : null,
    }));

    // videoRevenue=0: each video's earnings come from the canonical API (see below), so the
    // live breakdown is asked for views and watch time only.
    const params = new URLSearchParams({ range, videoRevenue: "0" });
    if (activeChannelId) params.set("channelId", activeChannelId);
    fetch(`/api/youtube/breakdowns?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as BreakdownResponse;
        if (!response.ok || !payload.data) {
          throw new Error(payload.error ?? "YOUTUBE_BREAKDOWN_ERROR");
        }
        return payload.data;
      })
      .then((data) => setResult({ data, loading: false, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const message =
          error instanceof Error && error.message === "YOUTUBE_REAUTH_REQUIRED"
            ? "YOUTUBE_REAUTH_REQUIRED"
            : "Unable to load YouTube breakdowns.";
        setResult((previous) => {
          if (previous.data) {
            setRefreshError(message);
            return { ...previous, loading: false, error: null };
          }
          return { data: null, loading: false, error: message };
        });
      })
      .finally(() => setIsRefreshing(false));

    return () => controller.abort();
  }, [range, activeChannelId, retryNonce]);

  // Backs the KpiTrendCards below, same as the Dashboard page — always a trailing 12-month window
  // (that's what /api/youtube/dashboard reports), independent of the 3M/6M/12M range control above,
  // which only affects the breakdown table. Fetched separately so a failure here doesn't block the
  // breakdown table from rendering.
  const [trend, setTrend] = useState<{
    data: TrendData | null;
    status: "loading" | "ready" | "error";
  }>({ data: null, status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setTrend((previous) => ({ data: previous.data, status: previous.data ? "ready" : "loading" }));
    // revenue=0: this page reads revenue from the canonical API, so the live revenue
    // reports are not requested here.
    const params = new URLSearchParams({ revenue: "0" });
    if (activeChannelId) params.set("channelId", activeChannelId);
    const query = params.toString();
    fetch(`/api/youtube/dashboard${query ? `?${query}` : ""}`, {
      cache: "default",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as TrendResponse;
        if (!response.ok || !body.data) throw new Error();
        setTrend({ data: body.data, status: "ready" });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setTrend({ data: null, status: "error" });
      });
    return () => controller.abort();
  }, [activeChannelId, retryNonce]);

  const trendRows = useMemo(
    () =>
      (trend.data?.analytics ?? [])
        .filter((r) => r.month)
        .slice()
        .sort((a, b) => (a.month! > b.month! ? 1 : -1)),
    [trend.data],
  );
  const trendViewsSeries = trendRows.map((r) => Number(r.views ?? 0));
  const trendWatchSeries = trendRows.map((r) => Number(r.watchTimeMinutes ?? 0));
  const trendLatestMonthLabel = monthLabel(trendRows.at(-1)?.month);
  const trendPeriodLabel = trendRows.length ? `Past ${trendRows.length} months` : "";
  const trendViewsChangePct = pctChange(trendViewsSeries);
  const trendWatchChangePct = pctChange(trendWatchSeries);
  const trendTotalViews = trendViewsSeries.reduce((sum, v) => sum + v, 0);
  const trendTotalWatch = trendWatchSeries.reduce((sum, v) => sum + v, 0);

  // ---- canonical revenue (stored data) ----
  // Scoped to the same channel the rest of the page shows; loads independently, so a revenue
  // failure leaves views, watch time and the breakdowns intact and vice versa.
  const revenueChannelId = useRevenueChannelId(activeChannelId);
  const [revenue, setRevenue] = useState<{
    view: AnalyticsRevenueView | null;
    status: "loading" | "ready" | "error";
  }>({ view: null, status: "loading" });

  useEffect(() => {
    if (revenueChannelId === undefined) return;
    const controller = new AbortController();
    setRevenue((previous) => ({
      view: previous.view,
      status: previous.view ? "ready" : "loading",
    }));
    fetch(analyticsSummaryUrl(revenueChannelId), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json()) as { data?: RevenueSummaryResponse };
        if (!response.ok || !body.data) throw new Error("REVENUE_UNAVAILABLE");
        setRevenue({ view: mapAnalyticsRevenue(body.data), status: "ready" });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setRevenue({ view: null, status: "error" });
      });
    return () => controller.abort();
  }, [revenueChannelId, retryNonce]);

  const revenueLoading = revenue.status === "loading";
  const revenueKpi = revenue.view?.kpi ?? EMPTY_DASHBOARD_REVENUE;
  const revenuePerView = revenue.view?.perView ?? null;
  const revenueSources = revenue.view?.sources ?? null;
  const revenueText = (text: string) => (revenueLoading ? "…" : text);

  const videoRows = useMemo(() => result.data?.video.rows ?? [], [result.data]);
  const trafficRows = useMemo(() => result.data?.trafficSources.rows ?? [], [result.data]);
  const trafficChartData = useMemo(
    () =>
      trafficRows.slice(0, 10).map((row) => ({
        source: formatTrafficSource(row.insightTrafficSourceType),
        views: numericValue(row.views),
        revenue: numericValue(row.estimatedRevenue),
      })),
    [trafficRows],
  );

  // "Earnings by video": canonical earnings for exactly the videos the table lists, over the
  // table's own date range, in one request.
  const [videoEarnings, setVideoEarnings] = useState<{
    byVideo: Map<string, RevenueFigure> | null;
    status: "loading" | "ready" | "error";
  }>({ byVideo: null, status: "loading" });

  useEffect(() => {
    if (revenueChannelId === undefined || !result.data) return;
    const url = analyticsVideoEarningsUrl(
      revenueChannelId,
      result.data,
      result.data.video.rows.map((row) => (typeof row.video === "string" ? row.video : null)),
      { demoIds: IS_LOCAL_DEMO },
    );
    if (!url) {
      setVideoEarnings({ byVideo: new Map(), status: "ready" });
      return;
    }
    const controller = new AbortController();
    setVideoEarnings((previous) => ({
      byVideo: previous.byVideo,
      status: previous.byVideo ? "ready" : "loading",
    }));
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json()) as { data?: RevenueVideosResponse };
        if (!response.ok || !body.data) throw new Error("REVENUE_UNAVAILABLE");
        setVideoEarnings({ byVideo: mapVideoEarnings(body.data), status: "ready" });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setVideoEarnings({ byVideo: null, status: "error" });
      });
    return () => controller.abort();
  }, [revenueChannelId, result.data]);

  return (
    <DashboardLayout title="Analytics">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">YouTube Analytics</h1>
        </div>
        <div className="flex rounded-full border border-border bg-accent p-1 text-xs">
          {ranges.map((item) => (
            <button
              key={item}
              onClick={() => setRange(item)}
              className={`rounded-full px-3 py-1.5 font-medium transition-colors ${
                item === range
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {result.error === "YOUTUBE_REAUTH_REQUIRED" ? (
        <div className="mt-5">
          <YoutubeReauthNotice onRetry={() => setRetryNonce((value) => value + 1)} />
        </div>
      ) : result.error ? (
        <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
          {result.error} Try refreshing the page or reconnecting YouTube.
        </div>
      ) : (
        <>
          {refreshError && (
            <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              We couldn&apos;t refresh this data just now. What&apos;s shown below is still your
              last successful load.
            </div>
          )}

          <KpiCarousel
            className="mt-6"
            gridClassName="gap-3 sm:grid-cols-2 lg:grid-cols-4"
            loading={trend.status === "loading"}
            aria-label={trend.status === "loading" ? "Loading key metrics" : undefined}
          >
            {trend.status === "loading" ? (
              <>
                <KpiTrendCardSkeleton />
                <KpiTrendCardSkeleton />
                <KpiTrendCardSkeleton />
                <KpiTrendCardSkeleton />
              </>
            ) : (
              <>
                <KpiTrendCard
                  title="Estimated Revenue"
                  accent="var(--brand-green)"
                  value={revenueText(revenueKpi.total.text)}
                  deltaLabel={revenueKpi.changeText}
                  deltaSuffix={
                    revenueKpi.total.partial
                      ? `${revenueKpi.comparisonLabel} · partly reported`
                      : revenueKpi.comparisonLabel
                  }
                  changePercent={revenueKpi.changePercent}
                  periodLabel={revenueKpi.periodLabel}
                  series={revenueKpi.series}
                  markerTitle={revenueKpi.latest?.text ?? "—"}
                  markerSubtitle={revenueKpi.latest?.label ?? ""}
                  positive={revenueKpi.positive}
                />
                <KpiTrendCard
                  title="Views"
                  accent="var(--brand-purple)"
                  value={formatCount(trendTotalViews)}
                  deltaLabel={
                    trendViewsSeries.length
                      ? signed(trendViewsSeries.at(-1) ?? 0, formatCount)
                      : "—"
                  }
                  deltaSuffix="this month"
                  changePercent={trendViewsChangePct}
                  periodLabel={trendPeriodLabel}
                  series={trendViewsSeries}
                  markerTitle={`${formatCount(trendViewsSeries.at(-1) ?? 0)} views`}
                  markerSubtitle={trendLatestMonthLabel}
                  positive={(trendViewsChangePct ?? 0) >= 0}
                />
                <KpiTrendCard
                  title="Watch Time"
                  accent="var(--primary)"
                  value={
                    trend.data?.watchTimeStatus === "available"
                      ? `${formatHours(trendTotalWatch)} hrs`
                      : "—"
                  }
                  deltaLabel={
                    trendWatchSeries.length
                      ? signed(trendWatchSeries.at(-1) ?? 0, (n) => `${formatHours(n)} hrs`)
                      : "—"
                  }
                  deltaSuffix="this month"
                  changePercent={trendWatchChangePct}
                  periodLabel={trendPeriodLabel}
                  series={trendWatchSeries}
                  markerTitle={`${formatHours(trendWatchSeries.at(-1) ?? 0)} hrs`}
                  markerSubtitle={trendLatestMonthLabel}
                  positive={(trendWatchChangePct ?? 0) >= 0}
                />
                <KpiTrendCard
                  title="Revenue per View"
                  accent="var(--brand-amber)"
                  value={revenueText(revenuePerView?.text ?? "—")}
                  deltaLabel={revenuePerView?.changeText ?? "—"}
                  deltaSuffix={revenueKpi.comparisonLabel}
                  changePercent={revenuePerView?.changePercent ?? null}
                  periodLabel={revenueKpi.periodLabel}
                  series={revenuePerView?.series ?? []}
                  markerTitle={revenuePerView?.latestText ?? "—"}
                  markerSubtitle={revenueKpi.latest?.label ?? ""}
                  positive={revenuePerView?.positive ?? true}
                />
              </>
            )}
          </KpiCarousel>
          {isRefreshing && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <RefreshCw className="h-3 w-3 animate-spin" /> Refreshing…
            </p>
          )}

          <div className="relative mt-5 rounded-xl card-gradient-outline p-5">
            <GlowingEffect spread={40} glow disabled={false} proximity={64} inactiveZone={0.01} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Revenue by Source</h2>
                <p className="text-sm text-muted-foreground">
                  {revenueKpi.periodLabel || "Trailing months"} · YouTube-reported revenue types
                  only
                  {revenueSources?.partial ? " · partly reported" : ""}
                </p>
              </div>
            </div>
            {revenueLoading ? (
              <p className="mt-4 py-6 text-center text-sm text-muted-foreground">
                Loading revenue…
              </p>
            ) : revenue.status === "error" ? (
              <ErrorState
                size="sm"
                className="mt-4"
                title="Revenue data couldn't be loaded"
                description="Try refreshing the page."
              />
            ) : !revenueSources?.hasData ? (
              <EmptyState
                size="sm"
                className="mt-4"
                illustration="chart"
                title={
                  revenueKpi.state === "not_connected"
                    ? "Connect YouTube to see revenue"
                    : revenueKpi.state === "empty"
                      ? "Importing your revenue history"
                      : "No revenue data yet"
                }
                description={
                  revenueKpi.state === "not_connected"
                    ? "Connect YouTube to view revenue by source."
                    : revenueKpi.state === "empty"
                      ? "Your revenue history is still being imported. Check back shortly."
                      : "No monthly revenue data available yet."
                }
              />
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="h-[280px] lg:col-span-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={revenueSources.series}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--color-border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        tick={{ fill: "var(--color-muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => `$${v}`}
                        tick={{ fill: "var(--color-muted-foreground)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value: number, name: string) => [`$${value.toFixed(2)}`, name]}
                        contentStyle={{
                          background: "var(--color-popover)",
                          border: "1px solid var(--color-border)",
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="ads"
                        name="Ad Revenue"
                        stackId="rev"
                        fill={REVENUE_SOURCE_COLORS.ads}
                      />
                      <Bar
                        dataKey="premium"
                        name="YouTube Premium"
                        stackId="rev"
                        fill={REVENUE_SOURCE_COLORS.premium}
                      />
                      <Bar
                        dataKey="other"
                        name="Other"
                        stackId="rev"
                        fill={REVENUE_SOURCE_COLORS.other}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div>
                  {/* An all-zero period has no slices to draw: no donut, so no empty gap above
                      the list (most visible on a phone, where the list sits under the chart). */}
                  {revenueSources.shares.some((row) => row.usd > 0) && (
                    <div className="h-[160px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={revenueSources.shares}
                            dataKey="usd"
                            innerRadius={45}
                            outerRadius={70}
                            paddingAngle={2}
                            stroke="none"
                          >
                            {revenueSources.shares.map((row) => (
                              <Cell key={row.key} fill={row.color} />
                            ))}
                          </Pie>
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  <div className="mt-3 space-y-2 text-sm">
                    {revenueSources.shares.map((row) => (
                      <div key={row.key} className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: row.color }}
                          />
                          {row.label}
                        </span>
                        <span className="font-semibold">
                          {row.text} <span className="font-normal">· {row.sharePercent}%</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <p className="mt-4 text-[11px] text-muted-foreground">
              "Other" includes Shorts fund, Super Chat, and memberships — YouTube doesn't break
              these out separately. Off-platform revenue (brand deals, affiliate) isn't tracked
              here.
            </p>
          </div>

          <div className="relative mt-5 rounded-xl card-gradient-outline p-5">
            <GlowingEffect spread={40} glow disabled={false} proximity={64} inactiveZone={0.01} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Channel breakdown</h2>
                <p className="text-sm text-muted-foreground">
                  {result.data
                    ? `${result.data.startDate} through ${result.data.endDate}`
                    : "Loading authenticated data"}
                </p>
              </div>
              <div className="flex rounded-full bg-accent/60 p-1 text-sm">
                <button
                  onClick={() => setTab("video")}
                  className={`rounded-full px-4 py-2 font-medium transition-colors ${tab === "video" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  Earnings by video
                </button>
                <button
                  onClick={() => setTab("traffic")}
                  className={`rounded-full px-4 py-2 font-medium transition-colors ${tab === "traffic" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  Traffic sources
                </button>
              </div>
            </div>

            {tab === "video" ? (
              <div
                className="mt-5 overflow-x-auto"
                aria-busy={result.loading}
                aria-label={result.loading ? "Loading video earnings" : undefined}
              >
                {result.loading ? (
                  <div className="rounded-xl border border-border">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <TableRowSkeleton key={i} columns={4} />
                    ))}
                  </div>
                ) : videoRows.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    No video activity was returned for this period.
                  </p>
                ) : (
                  <>
                    {/* Phones: one stacked row per video, so every figure stays on screen. */}
                    <ul className="divide-y divide-border sm:hidden">
                      {videoRows.map((row, index) => (
                        <li key={`${String(row.video ?? "video")}-${index}`} className="py-3">
                          <div className="flex items-start gap-3">
                            {row.thumbnail ? (
                              <img
                                referrerPolicy="no-referrer"
                                src={String(row.thumbnail)}
                                alt=""
                                className="h-12 w-20 shrink-0 rounded-md object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md bg-accent">
                                <Youtube className="h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              {row.url ? (
                                <a
                                  href={String(row.url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="line-clamp-2 text-sm font-medium hover:text-primary"
                                >
                                  {String(row.title ?? row.video ?? "Unknown video")}
                                </a>
                              ) : (
                                <span className="line-clamp-2 text-sm font-medium">
                                  {String(row.title ?? row.video ?? "Unknown video")}
                                </span>
                              )}
                              {row.publishedAt && (
                                <span className="text-xs text-muted-foreground">
                                  {new Date(String(row.publishedAt)).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </div>
                          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                            <div>
                              <dt className="text-muted-foreground">Views</dt>
                              <dd className="font-semibold">
                                {formatCount(numericValue(row.views))}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Watch time</dt>
                              <dd className="font-semibold">
                                {formatWatchTime(row.estimatedMinutesWatched)}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Earnings</dt>
                              <dd className="font-semibold">
                                {videoEarnings.status === "loading"
                                  ? "…"
                                  : videoEarningsText(videoEarnings.byVideo, row.video)}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                    <table className="hidden w-full text-left text-sm sm:table">
                      <thead>
                        <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                          <th className="px-3 py-3 font-medium">Video</th>
                          <th className="px-3 py-3 font-medium">Views</th>
                          <th className="px-3 py-3 font-medium">Watch time</th>
                          <th className="px-3 py-3 font-medium">Estimated earnings</th>
                        </tr>
                      </thead>
                      <tbody>
                        {videoRows.map((row, index) => (
                          <tr
                            key={`${String(row.video ?? "video")}-${index}`}
                            className="border-b border-border last:border-0"
                          >
                            <td className="max-w-[360px] px-3 py-4">
                              <div className="flex items-center gap-3">
                                {row.thumbnail ? (
                                  <img
                                    referrerPolicy="no-referrer"
                                    src={String(row.thumbnail)}
                                    alt=""
                                    className="h-12 w-20 rounded-md object-cover"
                                  />
                                ) : (
                                  <div className="flex h-12 w-20 items-center justify-center rounded-md bg-accent">
                                    <Youtube className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  {row.url ? (
                                    <a
                                      href={String(row.url)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block truncate font-medium hover:text-primary"
                                    >
                                      {String(row.title ?? row.video ?? "Unknown video")}
                                    </a>
                                  ) : (
                                    <span className="block truncate font-medium">
                                      {String(row.title ?? row.video ?? "Unknown video")}
                                    </span>
                                  )}
                                  {row.publishedAt && (
                                    <span className="text-xs text-muted-foreground">
                                      {new Date(String(row.publishedAt)).toLocaleDateString()}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-4 font-semibold">
                              {formatCount(numericValue(row.views))}
                            </td>
                            <td className="px-3 py-4 text-muted-foreground">
                              {formatWatchTime(row.estimatedMinutesWatched)}
                            </td>
                            <td className="px-3 py-4 font-semibold">
                              {videoEarnings.status === "loading"
                                ? "…"
                                : videoEarningsText(videoEarnings.byVideo, row.video)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                {!result.loading && videoRows.length > 0 && videoEarnings.status === "error" && (
                  <p className="mt-4 text-xs text-muted-foreground">
                    Earnings couldn&apos;t be loaded for these videos. Try refreshing.
                  </p>
                )}
                {!result.loading &&
                  videoRows.length > 0 &&
                  videoEarnings.status === "ready" &&
                  !videoEarnings.byVideo?.size && (
                    <p className="mt-4 text-xs text-muted-foreground">
                      No earnings have been recorded for these videos in this period yet.
                    </p>
                  )}
              </div>
            ) : (
              <div
                className="mt-5"
                aria-busy={result.loading}
                aria-label={result.loading ? "Loading traffic sources" : undefined}
              >
                {result.loading ? (
                  <div className="rounded-xl border border-border">
                    {[1, 2, 3, 4].map((i) => (
                      <TableRowSkeleton key={i} columns={3} />
                    ))}
                  </div>
                ) : trafficRows.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    No traffic-source activity was returned for this period.
                  </p>
                ) : (
                  <>
                    <div className="h-[320px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={trafficChartData}
                          layout="vertical"
                          margin={{ left: 24, right: 20 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="var(--color-border)"
                            horizontal={false}
                          />
                          <XAxis
                            type="number"
                            tick={{ fill: "var(--color-muted-foreground)", fontSize: 12 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="source"
                            width={120}
                            tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              background: "var(--color-popover)",
                              border: "1px solid var(--color-border)",
                              borderRadius: 12,
                              fontSize: 12,
                            }}
                          />
                          <Bar
                            dataKey="views"
                            fill="var(--color-brand-blue)"
                            radius={[0, 5, 5, 0]}
                            name="Views"
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {trafficRows.map((row, index) => (
                        <div
                          key={`${String(row.insightTrafficSourceType ?? "source")}-${index}`}
                          className="flex items-center justify-between rounded-lg border border-border px-4 py-3 text-sm"
                        >
                          <span className="font-medium">
                            {formatTrafficSource(row.insightTrafficSourceType)}
                          </span>
                          <span className="text-right">
                            <span className="block font-semibold">
                              {formatCount(numericValue(row.views))} views
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {result.data?.visibility?.revenue === "hidden"
                                ? "Hidden"
                                : formatRevenue(
                                    row.estimatedRevenue,
                                    result.data?.trafficSources.revenueAvailable ?? false,
                                  )}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                    {result.data?.visibility?.revenue === "hidden" ? (
                      <p className="mt-4 text-xs text-muted-foreground">
                        Revenue access isn't enabled for your account.
                      </p>
                    ) : (
                      !result.data?.trafficSources.revenueAvailable && (
                        <p className="mt-4 text-xs text-muted-foreground">
                          Traffic-source activity is available, but YouTube returned no estimated
                          revenue rows for this period.
                        </p>
                      )
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </DashboardLayout>
  );
}
