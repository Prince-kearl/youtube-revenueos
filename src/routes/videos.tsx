import { cn } from "@/lib/utils";
import { buttonPrimary, buttonSecondary } from "@/lib/button-styles";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  Filter,
  Info,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
} from "lucide-react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { YoutubeReauthNotice } from "@/components/YoutubeReauthNotice";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { EmptyState, ErrorState, StatusBadge } from "@/components/ui-bits";
import { videosCountLine, videosEmptyState } from "@/lib/videos-page";
import { ACTIVE_YOUTUBE_CHANNEL_KEY } from "@/components/YoutubeChannelSwitcher";
import { useLocalStore } from "@/lib/local-store";
import { ListRowSkeleton } from "@/components/skeletons";
import { PrePublishUploadDialog } from "@/components/PrePublishUploadDialog";
import { PRE_PUBLISH_ENABLED } from "@/lib/feature-flags";
import { IS_LOCAL_DEMO } from "@/lib/demo-youtube";
import {
  EMPTY_VIDEOS_REVENUE,
  describeVideosRevenue,
  mapVideosRevenuePage,
  mergeVideosRevenue,
  videosRevenueRequests,
  type VideoRevenueCell,
  type VideosRevenuePage,
} from "@/lib/videos-revenue";
import type { RevenueVideosResponse } from "@/lib/server/revenue-videos";
import {
  hasNoDescription,
  VISIBILITY_LABEL,
  videoVisibility,
  type VideoVisibility,
} from "@/lib/youtube-description";

export const Route = createFileRoute("/videos")({
  component: Videos,
});

type YoutubeVideo = {
  id: string;
  title: string;
  thumbnail: string | null;
  publishedAt: string | null;
  duration: string | null;
  views: number;
  likes: number | null;
  comments: number | null;
  privacyStatus: string | null;
  uploadStatus?: string | null;
  publishAt?: string | null;
  description?: string | null;
  url: string;
};

type VideosData = {
  channel: {
    id: string;
    youtubeChannelId: string;
    title: string;
    handle: string | null;
    thumbnail: string | null;
    videoCount: number;
  };
  videos: YoutubeVideo[];
  nextPageToken: string | null;
  videosStatus: "available" | "disabled" | "unavailable";
  totalVideoCount: number;
};

// Revenue, Status and Change for the listed videos come from the canonical revenue API (stored
// data) — see @/lib/videos-revenue. "loading" shows "…" in those cells; "error" shows a note.
type RevenueState = { page: VideosRevenuePage; status: "idle" | "loading" | "ready" | "error" };

type VideosResponse =
  | { status: "connected"; data: VideosData }
  | { status: "not_connected"; data: null }
  | { error: string };

type SortOption = "recent" | "views" | "title";
type StatusFilter = "all" | VideoVisibility | "no_description";

function formatCount(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function formatDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(
        date,
      );
}

function Videos() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isVideoListRoute = pathname === "/videos" || pathname === "/videos/";
  const [activeChannelId] = useLocalStore<string | null>(ACTIVE_YOUTUBE_CHANNEL_KEY, null);
  const [prePublishDialogOpen, setPrePublishDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortOption>("recent");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [retryNonce, setRetryNonce] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [state, setState] = useState<{
    data: VideosData | null;
    status: "loading" | "connected" | "not_connected" | "disabled" | "error" | "reauth";
    error: string | null;
  }>({ data: null, status: "loading", error: null });

  useEffect(() => {
    if (!isVideoListRoute) return;
    const controller = new AbortController();
    setIsRefreshing(true);
    setRefreshError(null);
    // Only drop to "loading" (the skeleton) if there's no data to keep showing yet — a channel
    // switch or retry-after-error with an already-populated list stays on "connected" so the
    // list itself doesn't disappear, per "refresh preserves data, just adds a subtle indicator".
    setState((previous) => ({
      ...previous,
      status: previous.data ? previous.status : "loading",
      error: previous.data ? previous.error : null,
    }));
    // enrich=0: revenue, status and change come from the canonical API below, so the live
    // route returns the video list only and makes no YouTube Analytics request.
    // visibility=all: unlisted, private and scheduled uploads are listed too, with a badge.
    const params = new URLSearchParams({ limit: "50", enrich: "0", visibility: "all" });
    if (activeChannelId) params.set("channelId", activeChannelId);

    fetch(`/api/youtube/videos?${params.toString()}`, {
      cache: "default",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as VideosResponse;
        if (
          response.status === 401 &&
          "error" in body &&
          body.error === "YOUTUBE_REAUTH_REQUIRED"
        ) {
          throw new Error("YOUTUBE_REAUTH_REQUIRED");
        }
        if (!response.ok) {
          if ("error" in body && body.error === "YOUTUBE_REAUTH_REQUIRED") {
            throw new Error("YOUTUBE_REAUTH_REQUIRED");
          }
          if ("status" in body && body.status === "not_connected") return body;
          throw new Error("YOUTUBE_DATA_UNAVAILABLE");
        }
        if (!("status" in body) || body.status !== "connected" || !body.data) {
          throw new Error("YOUTUBE_DATA_UNAVAILABLE");
        }
        return body;
      })
      .then((body) => {
        if (body.status === "not_connected") {
          setState({ data: null, status: "not_connected", error: null });
          return;
        }
        const data = body.data;
        setState({
          data,
          status: data.videosStatus === "disabled" ? "disabled" : "connected",
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const message = error instanceof Error ? error.message : "YOUTUBE_DATA_UNAVAILABLE";
        setState((previous) => {
          // A refetch that fails while a previously-loaded list is still on screen keeps that
          // list visible and surfaces a dismissible banner instead of replacing everything with
          // an error state — only a genuine first-load failure blanks the page.
          if (previous.data) {
            setRefreshError(message);
            return previous;
          }
          return {
            data: null,
            status: message === "YOUTUBE_REAUTH_REQUIRED" ? "reauth" : "error",
            error: message,
          };
        });
      })
      .finally(() => setIsRefreshing(false));

    return () => controller.abort();
  }, [activeChannelId, isVideoListRoute, retryNonce]);

  // ---- canonical revenue for the listed videos ----
  // Each page of the list (first load, then every "Load more") asks about exactly its own videos:
  // two requests per page, never one per video and never the whole channel. Results are kept as
  // pages are added. A new channel or a retry starts over.
  const [revenue, setRevenue] = useState<RevenueState>({
    page: EMPTY_VIDEOS_REVENUE,
    status: "idle",
  });
  const revenueRequested = useRef(new Set<string>());
  const revenueGeneration = useRef(0);

  useEffect(() => {
    revenueGeneration.current += 1;
    revenueRequested.current = new Set();
    setRevenue({ page: EMPTY_VIDEOS_REVENUE, status: "idle" });
  }, [activeChannelId, retryNonce]);

  useEffect(() => {
    const data = state.data;
    if (!data || !isVideoListRoute) return;
    const fresh = data.videos
      .map((video) => video.id)
      .filter((id) => !revenueRequested.current.has(id));
    // Scoped to the channel the list itself came from.
    const requests = videosRevenueRequests(data.channel.id, fresh, { demoIds: IS_LOCAL_DEMO });
    for (const id of fresh) revenueRequested.current.add(id);
    if (!requests.length) {
      setRevenue((previous) =>
        previous.status === "idle" ? { ...previous, status: "ready" } : previous,
      );
      return;
    }
    const generation = revenueGeneration.current;
    setRevenue((previous) => ({
      ...previous,
      status: previous.status === "ready" ? "ready" : "loading",
    }));
    const read = async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      const body = (await response.json()) as { data?: RevenueVideosResponse };
      if (!response.ok || !body.data) throw new Error("REVENUE_UNAVAILABLE");
      return body.data;
    };
    void Promise.all(
      requests.map(async (request) =>
        mapVideosRevenuePage(
          await read(request.revenueUrl),
          // The trend is optional: without it revenue still stands.
          await read(request.changeUrl).catch(() => null),
        ),
      ),
    )
      .then((pages) => {
        if (generation !== revenueGeneration.current) return;
        setRevenue((previous) => ({
          page: pages.reduce(mergeVideosRevenue, previous.page),
          status: "ready",
        }));
      })
      .catch(() => {
        if (generation !== revenueGeneration.current) return;
        // Let a later load try these videos again.
        for (const id of fresh) revenueRequested.current.delete(id);
        setRevenue((previous) => ({ ...previous, status: "error" }));
      });
    // activeChannelId / retryNonce: after the reset above, ask again for what is on screen even
    // if the list request that follows fails and leaves the same data in place.
  }, [state.data, isVideoListRoute, activeChannelId, retryNonce]);

  const loadMore = async () => {
    const token = state.data?.nextPageToken;
    if (!token || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const params = new URLSearchParams({
        pageToken: token,
        limit: "50",
        enrich: "0",
        visibility: "all",
      });
      if (activeChannelId) params.set("channelId", activeChannelId);
      const response = await fetch(`/api/youtube/videos?${params.toString()}`, {
        cache: "default",
      });
      const body = (await response.json()) as VideosResponse;
      if (response.status === 401 && "error" in body && body.error === "YOUTUBE_REAUTH_REQUIRED") {
        throw new Error("YOUTUBE_REAUTH_REQUIRED");
      }
      if (!response.ok || !("status" in body) || body.status !== "connected" || !body.data) {
        throw new Error("YOUTUBE_DATA_UNAVAILABLE");
      }
      setState((previous) =>
        previous.data
          ? {
              ...previous,
              data: {
                ...previous.data,
                ...body.data,
                videos: [...previous.data.videos, ...body.data.videos],
              },
            }
          : previous,
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "YOUTUBE_DATA_UNAVAILABLE";
      if (message === "YOUTUBE_REAUTH_REQUIRED") {
        setState((previous) => ({ ...previous, status: "reauth", error: message }));
      }
    } finally {
      setIsLoadingMore(false);
    }
  };

  const filteredVideos = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return [...(state.data?.videos ?? [])]
      .filter((video) => !normalizedSearch || video.title.toLowerCase().includes(normalizedSearch))
      .filter((video) =>
        statusFilter === "all"
          ? true
          : statusFilter === "no_description"
            ? hasNoDescription(video)
            : videoVisibility(video) === statusFilter,
      )
      .sort((a, b) => {
        if (sort === "views") return b.views - a.views;
        if (sort === "title") return a.title.localeCompare(b.title);
        return (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
      });
  }, [search, sort, statusFilter, state.data?.videos]);

  if (!isVideoListRoute) {
    return <Outlet />;
  }

  // The table lists the channel's public videos; YouTube's channel total is a separate figure
  // and the two can differ (see lib/videos-page.ts), so the line says which is which.
  const totalVideoCount = state.data?.totalVideoCount ?? 0;
  const listLoaded = state.status === "connected" || state.status === "disabled";
  const countLine = videosCountLine({
    shown: filteredVideos.length,
    loaded: state.data?.videos.length ?? 0,
    hasMore: Boolean(state.data?.nextPageToken),
    channelVideoCount: totalVideoCount,
    searching: Boolean(search.trim()) || statusFilter !== "all",
    syncDisabled: state.status === "disabled",
    allUploads: true,
  });
  const summary = listLoaded ? countLine.text : "Your authenticated YouTube videos";
  // null while video sync is switched off: the "sync is disabled" notice below is the only
  // true explanation for an empty list then.
  const emptyState = videosEmptyState({
    search: search || (statusFilter !== "all" ? STATUS_FILTER_LABEL[statusFilter] : ""),
    channelVideoCount: totalVideoCount,
    syncDisabled: state.status === "disabled",
  });

  return (
    <DashboardLayout title="Videos">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Videos</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            {summary}
            {listLoaded && countLine.hint && (
              <span title={countLine.hint} className="inline-flex">
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">{countLine.hint}</span>
              </span>
            )}
            {isRefreshing && state.data && (
              <RefreshCw className="h-3 w-3 animate-spin" aria-label="Refreshing" />
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="video-search" className="sr-only">
              Search videos
            </label>
            <input
              id="video-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search videos..."
              className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-sm outline-none focus:border-primary"
            />
          </div>
          <label className="flex h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground">
            <Filter className="h-4 w-4" />
            <span className="sr-only">Sort videos</span>
            <select
              aria-label="Sort videos"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortOption)}
              className="bg-transparent text-foreground outline-none [&>option]:bg-card [&>option]:text-foreground"
            >
              <option value="recent">Most recent</option>
              <option value="views">Most views</option>
              <option value="title">Title</option>
            </select>
          </label>
          <label className="flex h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground">
            <span className="sr-only">Filter by status</span>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              className="bg-transparent text-foreground outline-none [&>option]:bg-card [&>option]:text-foreground"
            >
              {(Object.keys(STATUS_FILTER_LABEL) as StatusFilter[]).map((key) => (
                <option key={key} value={key}>
                  {STATUS_FILTER_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
          <Link to="/add-video" className={buttonPrimary}>
            <Plus className="h-4 w-4" /> Analyze Video
          </Link>
          {PRE_PUBLISH_ENABLED && (
            <button
              type="button"
              onClick={() => setPrePublishDialogOpen(true)}
              className="flex h-9 items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3.5 text-sm font-medium text-primary hover:bg-primary/15"
            >
              <Sparkles className="h-4 w-4" /> Analyze Before Publishing
            </button>
          )}
        </div>
      </div>

      {/* With Pre-Publish hidden there is only one list, so no tabs. */}
      {PRE_PUBLISH_ENABLED && (
        <div className="mt-4 inline-flex rounded-full border border-border bg-accent p-1 text-sm">
          <span className="rounded-full bg-primary px-3 py-1.5 font-medium text-primary-foreground">
            YouTube Videos
          </span>
          <Link
            to="/pre-publish"
            className="rounded-full px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
          >
            Pre-Publish
          </Link>
        </div>
      )}

      {refreshError && state.data && state.status === "connected" && (
        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          We couldn&apos;t refresh your videos just now. The list below is still your last
          successful load.
        </div>
      )}

      {state.status === "loading" && <LoadingState />}
      {state.status === "not_connected" && (
        <MessageState
          title="Connect your YouTube channel"
          description="Connect YouTube in Settings to load your published videos here."
          action="Open Settings"
        />
      )}
      {state.status === "reauth" && (
        <div className="mt-6">
          <YoutubeReauthNotice onRetry={() => setRetryNonce((value) => value + 1)} />
        </div>
      )}
      {state.status === "error" && (
        <ErrorState
          className="mt-6"
          title="We couldn't load your YouTube videos"
          description="YouTube didn't answer this time. That is usually temporary and does not mean your channel needs reconnecting."
          onRetry={() => setRetryNonce((value) => value + 1)}
        />
      )}
      {state.status === "disabled" && (
        <div className="mt-6 rounded-xl border border-border bg-accent/20 p-5 text-sm text-muted-foreground">
          Video sync is disabled in YouTube Integration settings. Enable it to refresh this list.
        </div>
      )}

      {(state.status === "connected" || state.status === "disabled") && (
        <>
          {!filteredVideos.length && emptyState && (
            <EmptyState
              className="mt-6"
              illustration={emptyState.kind === "no_match" ? "search" : "box"}
              title={emptyState.title}
              description={emptyState.description}
            >
              <button
                type="button"
                onClick={() =>
                  emptyState.action === "clear_search"
                    ? (setSearch(""), setStatusFilter("all"))
                    : setRetryNonce((value) => value + 1)
                }
                className={buttonSecondary}
              >
                {emptyState.actionLabel}
              </button>
            </EmptyState>
          )}

          {/* Phones: a card per video, with its stats as icons beside the date. */}
          {filteredVideos.length > 0 && (
            <ul className="mt-6 space-y-2 sm:hidden">
              {filteredVideos.map((video) => (
                <VideoCard key={video.id} video={video} />
              ))}
            </ul>
          )}

          {state.data?.nextPageToken && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={isLoadingMore}
                className={cn(buttonSecondary, "disabled:cursor-wait")}
              >
                {isLoadingMore ? "Loading more videos…" : "Load more videos"}
              </button>
            </div>
          )}

          {state.status === "connected" && filteredVideos.length > 0 && (
            <p className="mt-6 hidden text-xs text-muted-foreground sm:block">
              {revenue.status === "error"
                ? "Revenue couldn't be loaded for these videos. Try refreshing."
                : describeVideosRevenue(revenue.page)}
            </p>
          )}

          <div
            className={`relative mt-6 hidden overflow-x-auto rounded-xl card-gradient-outline ${filteredVideos.length ? "sm:block" : ""}`}
          >
            <GlowingEffect spread={40} glow disabled={false} proximity={64} inactiveZone={0.01} />
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-5 py-4 font-medium">Video</th>
                  <th className="px-3 py-4 font-medium">Views</th>
                  <th className="px-3 py-4 font-medium">Revenue</th>
                  <th className="px-3 py-4 font-medium">Likes</th>
                  <th className="px-3 py-4 font-medium">Status</th>
                  <th className="px-3 py-4 font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {filteredVideos.map((video) => (
                  <VideoRow
                    key={video.id}
                    video={video}
                    revenue={revenue.page.cells.get(video.id)}
                    revenueLoading={revenue.status === "idle" || revenue.status === "loading"}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {PRE_PUBLISH_ENABLED && (
        <PrePublishUploadDialog
          open={prePublishDialogOpen}
          onOpenChange={setPrePublishDialogOpen}
        />
      )}
    </DashboardLayout>
  );
}

const STATUS_FILTER_LABEL: Record<StatusFilter, string> = {
  all: "All statuses",
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
  scheduled: "Scheduled",
  processing: "Processing",
  no_description: "No description",
};

// A badge for anything other than a public video, and for a video with no description yet.
function VideoBadges({ video }: { video: YoutubeVideo }) {
  const visibility = videoVisibility(video);
  const noDescription = hasNoDescription(video);
  if (visibility === "public" && !noDescription) return null;
  return (
    <span className="relative z-10 inline-flex flex-wrap items-center gap-1">
      {visibility !== "public" && (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            visibility === "scheduled"
              ? "bg-primary/10 text-primary"
              : "bg-accent text-muted-foreground",
          )}
          title={
            visibility === "scheduled" && video.publishAt
              ? `Goes public ${formatDate(video.publishAt)}`
              : undefined
          }
        >
          {VISIBILITY_LABEL[visibility]}
        </span>
      )}
      {noDescription && (
        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
          No description
        </span>
      )}
    </span>
  );
}

function LoadingState() {
  return (
    <div className="mt-6 space-y-3" aria-label="Loading YouTube videos" aria-busy="true">
      {[1, 2, 3].map((item) => (
        <ListRowSkeleton key={item} />
      ))}
    </div>
  );
}

function MessageState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action: string;
}) {
  return (
    <div className="mt-6 flex flex-col gap-3 rounded-xl border border-border bg-accent/20 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <Link to="/settings" search={{ tab: "YouTube Integration" }} className={buttonPrimary}>
        {action}
      </Link>
    </div>
  );
}

function VideoCard({ video }: { video: YoutubeVideo }) {
  // No card background or outline: each video is a plain row. Every row is the same, compact
  // height: three single lines — the title, then date · length ·
  // status, then the counts. A line that does not fit ends in "…" instead of growing the card.
  const visibility = videoVisibility(video);
  const noDescription = hasNoDescription(video);
  return (
    <li className="group relative flex h-[4.5rem] items-center gap-3 overflow-hidden">
      <VideoThumbnail video={video} />
      <div className="min-w-0 flex-1">
        {/* Like the desktop row: the video opens its analytics page in Tubify, which links to
            YouTube in its header. The title's link covers the whole row (::after), so a tap
            anywhere opens it; the comment count is a separate link layered above it. */}
        <Link
          to="/videos/$videoId"
          params={{ videoId: video.id }}
          className="block truncate font-medium after:absolute after:inset-0 after:content-[''] group-hover:text-primary"
        >
          {video.title}
        </Link>
        {/* Date and length, then anything not yet public or missing a description. */}
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {formatDate(video.publishedAt)}
          {video.duration ? ` · ${video.duration}` : ""}
          {visibility !== "public" && (
            <>
              {" · "}
              <span
                className={cn(
                  "font-medium",
                  visibility === "scheduled" ? "text-primary" : "text-foreground/80",
                )}
              >
                {VISIBILITY_LABEL[visibility]}
              </span>
            </>
          )}
          {noDescription && (
            <>
              {" · "}
              <span className="font-medium text-warning">No description</span>
            </>
          )}
        </p>
        {/* Views, likes and comments as icons. */}
        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
          <CardStat icon={Eye} value={video.views} noun="views" />
          <CardStat icon={ThumbsUp} value={video.likes} noun="likes" />
          {/* The comment count opens Comment Automation on this video's comments. */}
          <Link
            to="/comments"
            search={{ video: video.id }}
            className="relative z-10 -m-1.5 rounded-md p-1.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CardStat icon={MessageCircle} value={video.comments} noun="comments" />
          </Link>
        </div>
      </div>
    </li>
  );
}

// One count on a phone row: an icon and the number, with the full wording ("88 views") as
// hidden text for screen readers and as a tooltip. A count YouTube does not provide shows a dash and is named unavailable.
function CardStat({
  icon: Icon,
  value,
  noun,
}: {
  icon: typeof Eye;
  value: number | null;
  noun: string;
}) {
  const label = value === null ? `${noun} unavailable` : `${formatCount(value)} ${noun}`;
  return (
    <span className="flex items-center gap-1 tabular-nums" title={label}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span aria-hidden>{value === null ? "–" : formatCount(value)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function VideoRow({
  video,
  revenue,
  revenueLoading,
}: {
  video: YoutubeVideo;
  /** The video's canonical revenue cell; undefined when nothing is stored for it. */
  revenue: VideoRevenueCell | undefined;
  /** True until the canonical answer for this row's page has arrived. */
  revenueLoading: boolean;
}) {
  const pending = !revenue && revenueLoading;
  return (
    <tr className="h-[76px] border-b border-border last:border-0 transition-colors hover:bg-accent/30">
      <td className="px-5 py-3.5">
        {/* The video opens its analytics page in Tubify, which links to YouTube in its header. */}
        <Link
          to="/videos/$videoId"
          params={{ videoId: video.id }}
          className="group flex min-w-0 items-center gap-3"
        >
          <VideoThumbnail video={video} />
          <span className="min-w-0">
            <span className="block max-w-[32rem] truncate font-medium group-hover:text-primary">
              {video.title}
            </span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {formatDate(video.publishedAt)}
              <VideoBadges video={video} />
            </span>
          </span>
        </Link>
      </td>
      <td className="px-3 py-3.5 text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5" />
          {formatCount(video.views)}
        </span>
      </td>
      <td className="px-3 py-3.5 font-medium">
        {pending ? (
          <span className="text-muted-foreground">…</span>
        ) : revenue?.revenue.hidden ? (
          <span
            className="text-muted-foreground"
            title="Revenue access isn't enabled for your account"
          >
            Hidden
          </span>
        ) : !revenue?.revenue.available ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            {revenue.revenue.text}
            {revenue.revenue.partial && (
              <span
                className="ml-1.5 text-xs font-normal text-muted-foreground"
                title={`Reported for ${revenue.knownDays} of ${revenue.knownDays + revenue.unknownDays} days with activity`}
              >
                partial
              </span>
            )}
          </>
        )}
      </td>
      <td className="px-3 py-3.5 text-muted-foreground">
        <span className="flex items-center gap-1.5">
          {video.likes === null ? (
            "Unavailable"
          ) : (
            <>
              <ThumbsUp className="h-3.5 w-3.5" />
              {formatCount(video.likes)}
            </>
          )}
        </span>
      </td>
      <td className="px-3 py-3.5">
        {pending ? (
          <span className="text-muted-foreground">…</span>
        ) : revenue?.status ? (
          <StatusBadge status={revenue.status} />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-3.5">
        {pending ? (
          <span className="text-muted-foreground">…</span>
        ) : revenue?.change.kind === "percent" ? (
          <span
            className={
              revenue.change.percent >= 0
                ? "font-medium text-success"
                : "font-medium text-destructive"
            }
          >
            {revenue.change.percent >= 0 ? "+" : ""}
            {revenue.change.percent.toFixed(1)}%
          </span>
        ) : (
          <span className="text-muted-foreground">
            {revenue?.change.kind === "new" ? "New" : "—"}
          </span>
        )}
      </td>
    </tr>
  );
}

function VideoThumbnail({ video }: { video: YoutubeVideo }) {
  return video.thumbnail ? (
    <img
      referrerPolicy="no-referrer"
      src={video.thumbnail}
      alt=""
      className="h-11 w-16 shrink-0 rounded-md object-cover"
    />
  ) : (
    <span className="flex h-11 w-16 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-brand-red/40 to-brand-purple/40 text-white/80">
      <Play className="h-4 w-4" fill="currentColor" />
    </span>
  );
}
