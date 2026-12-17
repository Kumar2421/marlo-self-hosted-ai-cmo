/**
 * View helpers for the Business tab: change arrows, labels, funnel bars, state notices, sparkline. Pure.
 *
 * No React and no I/O. Honesty rules from types.ts apply: a null value is "Not connected", never 0.
 */

import type { BusinessState, BusinessSummary, Metric, MetricSource } from "./types.ts";

export const LOW_VOLUME_THRESHOLD = 10;

export type Change =
  | { kind: "none" }
  | { kind: "counts"; value: number; prev: number }
  | { kind: "delta"; pct: number; direction: "up" | "down" | "flat" };

/** Below the threshold a percentage is noise, so the raw counts are shown instead. */
export function changeOf(metric: Metric): Change {
  const { value, prev } = metric;
  if (value === null || prev === null) return { kind: "none" };
  if (prev < LOW_VOLUME_THRESHOLD) return { kind: "counts", value, prev };
  const pct = Math.round((Math.abs(value - prev) / prev) * 100);
  const direction = value > prev ? "up" : value < prev ? "down" : "flat";
  return { kind: "delta", pct, direction };
}

export function changeText(c: Change): string {
  switch (c.kind) {
    case "none":
      return "";
    case "counts":
      return `was ${c.prev}`;
    case "delta":
      if (c.direction === "up") return `Up ${c.pct}%`;
      if (c.direction === "down") return `Down ${c.pct}%`;
      return "No change";
  }
}

export function changeArrow(c: Change): string {
  if (c.kind !== "delta") return "";
  if (c.direction === "up") return "▲";
  if (c.direction === "down") return "▼";
  return "–";
}

export function formatCount(value: number | null): string {
  if (value === null) return "Not connected";
  return new Intl.NumberFormat("en-US").format(value);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function asOfLabel(iso: string | null): string {
  if (iso === null) return "date unknown";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "date unknown";
  const d = new Date(ms);
  return `as of ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function sourceLabel(source: MetricSource | null): string {
  switch (source) {
    case "google":
      return "Google Business Profile";
    case "ga4":
      return "Google Analytics";
    case "marlo":
      return "Marlo";
    case "manual":
      return "Entered by hand";
    case null:
      return "Not connected";
  }
}

/**
 * Adds metrics that have a value. prev is only known when every contributing metric has one.
 * Source and asOf come from the contributing metrics only.
 */
export function sumMetrics(metrics: Metric[]): Metric {
  const known = metrics.filter((m) => m.value !== null);
  if (known.length === 0) return { value: null, prev: null, source: null, asOf: null };

  const value = known.reduce((total, m) => total + (m.value as number), 0);
  const prev = known.some((m) => m.prev === null)
    ? null
    : known.reduce((total, m) => total + (m.prev as number), 0);
  const source = known[0].source;

  let asOf: string | null = null;
  for (const m of known) {
    if (m.asOf !== null && (asOf === null || m.asOf > asOf)) asOf = m.asOf;
  }

  return { value, prev, source, asOf };
}

export function googleActions(summary: BusinessSummary): Metric {
  const g = summary.google;
  return sumMetrics([g.calls, g.websiteClicks, g.directions, g.messages, g.bookings]);
}

export type FunnelStep = {
  key: "profileViews" | "actions" | "visits" | "taps" | "enquiries" | "replied" | "booked";
  label: string;
  metric: Metric;
  connected: boolean;
  widthPct: number;
  note: string | null;
};

const NOTE_PROFILE = "Connect Google Business Profile or enter your numbers by hand";
const NOTE_VISITS = "Needs the Google profile link with a UTM tag and Google Analytics";
const NOTE_SCRIPT = "Needs the Marlo site script";
const NOTE_INBOX = "Needs the Marlo inbox";

export function funnelSteps(summary: BusinessSummary): FunnelStep[] {
  const drafts: { key: FunnelStep["key"]; label: string; metric: Metric; note: string }[] = [
    { key: "profileViews", label: "Profile views", metric: summary.google.profileViews, note: NOTE_PROFILE },
    { key: "actions", label: "Actions on Google", metric: googleActions(summary), note: NOTE_PROFILE },
    { key: "visits", label: "Site visits from Google", metric: summary.site.visitsFromGoogle, note: NOTE_VISITS },
    { key: "taps", label: "Contact taps on your site", metric: summary.site.contactTaps, note: NOTE_SCRIPT },
    { key: "enquiries", label: "Enquiries", metric: summary.enquiries.received, note: NOTE_INBOX },
    { key: "replied", label: "Replied in under a minute", metric: summary.enquiries.repliedUnderMinute, note: NOTE_INBOX },
    { key: "booked", label: "Booked (you confirm)", metric: summary.enquiries.booked, note: NOTE_INBOX },
  ];

  const values = drafts.map((d) => d.metric.value).filter((v): v is number => v !== null);
  const max = values.length === 0 ? 0 : Math.max(...values);

  return drafts.map((d) => {
    const value = d.metric.value;
    const connected = value !== null;
    let widthPct = 0;
    if (value !== null && max > 0) {
      widthPct = Math.round((value / max) * 1000) / 10;
      if (value > 0 && widthPct < 2) widthPct = 2;
    }
    return {
      key: d.key,
      label: d.label,
      metric: d.metric,
      connected,
      widthPct,
      note: connected ? null : d.note,
    };
  });
}

export type StateNotice = { tone: "info" | "warning" | "danger"; title: string; body: string };

export function stateNotice(state: BusinessState, message: string | null): StateNotice | null {
  switch (state) {
    case "not_connected":
      return {
        tone: "info",
        title: "Connect your Google Business Profile",
        body: "Connect it to see real numbers from Google, or enter the numbers from your Performance tab by hand.",
      };
    case "pending_approval":
      return {
        tone: "warning",
        title: "Waiting for Google approval",
        body: "Google has not approved API access for this project yet. Your numbers appear here once it does. Meanwhile you can enter your Performance numbers by hand.",
      };
    case "collecting":
      return {
        tone: "info",
        title: "Collecting your first numbers",
        body: "The first numbers arrive after the first sync, about 2 days.",
      };
    case "ok":
      return null;
    case "needs_reconnect":
      return {
        tone: "warning",
        title: "Reconnect Google",
        body: message ?? "Google no longer accepts the saved connection. Reconnect to keep numbers current.",
      };
    case "error":
      return {
        tone: "danger",
        title: "Could not load business numbers",
        body: message ?? "Try again in a moment.",
      };
  }
}

export function isLowVolume(summary: BusinessSummary): boolean {
  const actions = googleActions(summary).value;
  return actions !== null && actions < LOW_VOLUME_THRESHOLD;
}

/** SVG path for a sparkline. Larger values are drawn higher. Empty string when there are fewer than 2 points. */
export function sparklinePath(values: number[], width: number, height: number, pad = 2): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const round = (n: number) => Math.round(n * 100) / 100;
  const step = (width - 2 * pad) / (values.length - 1);

  const points = values.map((v, i) => {
    const x = round(pad + i * step);
    const y = max === min ? round(height / 2) : round(pad + ((height - 2 * pad) * (max - v)) / (max - min));
    return `${x} ${y}`;
  });

  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p}`).join(" ");
}

export function trendAlt(trend: { date: string; actions: number }[]): string {
  if (trend.length === 0) return "No daily data yet.";
  const first = trend[0];
  const last = trend[trend.length - 1];
  const counts = trend.map((t) => t.actions);
  const lowest = Math.min(...counts);
  const highest = Math.max(...counts);
  const total = counts.reduce((sum, n) => sum + n, 0);
  return `Actions per day from ${first.date} to ${last.date}: lowest ${lowest}, highest ${highest}, total ${total}.`;
}
