"use client";

import { Check, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { FOCUS_RING } from "@/components/ui/variants";
import { BUSINESS_RANGES, type BusinessRange, type BusinessSummary, type Metric } from "@/lib/domain/business/types";
import {
  asOfLabel,
  changeArrow,
  changeOf,
  changeText,
  formatCount,
  funnelSteps,
  isLowVolume,
  sourceLabel,
  sparklinePath,
  stateNotice,
  trendAlt,
  type FunnelStep,
} from "@/lib/domain/business/businessView";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const NOTICE_CLASS = {
  info: "border-blue-200 bg-blue-50 text-blue-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-red-200 bg-red-50 text-red-800",
} as const;

const CARD = "rounded-xl border border-gray-200 bg-white p-4";
const SECTION_TITLE = "mb-3 text-[12px] font-semibold text-gray-700";
const TOUCH_BUTTON = `${FOCUS_RING} min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-[12px] font-medium text-gray-800 hover:bg-gray-50`;

function shortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]}`;
}

/** The newest date any number in the summary is current to. */
function latestAsOf(summary: BusinessSummary): string | null {
  const metrics: Metric[] = [...Object.values(summary.google), ...Object.values(summary.site), ...Object.values(summary.enquiries)];
  const dates = metrics.map((m) => m.asOf).filter((d): d is string => d !== null);
  if (dates.length === 0) return null;
  return dates.reduce((newest, d) => (d > newest ? d : newest));
}

function stepValue(step: FunnelStep): string {
  return step.connected ? formatCount(step.metric.value) : "Not connected";
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-gray-500">{label}</dt>
      <dd className="text-[14px] font-semibold text-gray-900">{value}</dd>
    </div>
  );
}

function ActionCard({ label, metric }: { label: string; metric: Metric }) {
  const value = metric.value;
  const change = changeOf(metric);
  return (
    <div className={CARD}>
      <div className="text-[11px] uppercase text-gray-500">{label}</div>
      {value !== null ? (
        <>
          <div className="mt-1 text-lg font-semibold text-gray-900">{formatCount(value)}</div>
          {change.kind !== "none" && (
            <div className="text-[11px] text-gray-700">
              {changeArrow(change)} {changeText(change)}
            </div>
          )}
        </>
      ) : (
        <div className="mt-1 text-[12px] text-gray-500">Not connected</div>
      )}
      {metric.source !== null && <div className="mt-1 text-[11px] text-gray-500">{sourceLabel(metric.source)}</div>}
    </div>
  );
}

function AdsComingSoon() {
  return (
    <section className={`mb-4 ${CARD}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold text-gray-700">Google Ads</h3>
        <Badge tone="info">Coming soon</Badge>
      </div>
      <p className="text-[12px] text-gray-600">See what your ads cost per enquiry. Read-only reporting comes first.</p>
    </section>
  );
}

export default function BusinessView({
  summary,
  range,
  onRangeChange,
  onEnterManual,
}: {
  summary: BusinessSummary;
  range: BusinessRange;
  onRangeChange: (r: BusinessRange) => void;
  onEnterManual: () => void;
}) {
  const newest = latestAsOf(summary);
  const manualPeriod = summary.manualPeriod;
  const notice = stateNotice(summary.state, summary.message);
  const needsManual = summary.state === "not_connected" || summary.state === "pending_approval";
  const steps = funnelSteps(summary);
  const hasMore = summary.reviews !== null || summary.profileHealth !== null || summary.searchTerms.length > 0;

  return (
    <div>
      <header className="mb-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-gray-900">Business</h2>
          {newest !== null && <span className="text-[11px] text-gray-500">{asOfLabel(newest)}</span>}
        </div>
        {summary.location && <p className="mt-0.5 break-words text-[12px] text-gray-600">{summary.location.title}</p>}

        <div role="group" aria-label="Date range" className="mt-3 grid grid-cols-3 gap-2">
          {BUSINESS_RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              disabled={manualPeriod !== null || summary.state !== "ok"}
              onClick={() => onRangeChange(r)}
              className={`${FOCUS_RING} min-h-10 rounded-lg border text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                range === r ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {r} days
            </button>
          ))}
        </div>
        {manualPeriod && (
          <p className="mt-2 text-[12px] text-gray-600">
            Showing your entered period {shortDate(manualPeriod.start)} – {shortDate(manualPeriod.end)}
          </p>
        )}
      </header>

      {notice && (
        <div role={notice.tone === "info" ? "status" : "alert"} className={`mb-3 rounded-xl border px-3 py-2.5 text-[12px] ${NOTICE_CLASS[notice.tone]}`}>
          <div className="font-medium">{notice.title}</div>
          <p className="mt-1 break-words">{notice.body}</p>
        </div>
      )}
      {needsManual && (
        <div className="mb-4 space-y-2">
          {summary.state === "not_connected" && (
            <a href="/api/auth/google-business/connect?return=dashboard" className={`${TOUCH_BUTTON} flex items-center justify-center`}>
              Connect Google Business Profile
            </a>
          )}
          <button type="button" onClick={onEnterManual} className={TOUCH_BUTTON}>
            Enter numbers by hand
          </button>
        </div>
      )}

      <section className="mb-4">
        <h3 className={SECTION_TITLE}>On Google (not the same as enquiries)</h3>
        <div className="grid grid-cols-2 gap-3">
          <ActionCard label="Calls" metric={summary.google.calls} />
          <ActionCard label="Website clicks" metric={summary.google.websiteClicks} />
          <ActionCard label="Directions" metric={summary.google.directions} />
          <ActionCard label="Messages" metric={summary.google.messages} />
        </div>
        {isLowVolume(summary) && <p className="mt-2 text-[12px] text-gray-500">Low volume: percentages are hidden, counts only.</p>}
      </section>

      <section className={`mb-4 ${CARD}`}>
        <h3 className={SECTION_TITLE}>From Google to a customer</h3>
        <ul aria-hidden="true" className="space-y-3">
          {steps.map((step) => (
            <li key={step.key}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 text-[12px] text-gray-700">{step.label}</span>
                <span className="shrink-0 text-[12px] font-medium text-gray-900">{stepValue(step)}</span>
              </div>
              {step.connected ? (
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-2 rounded-full bg-blue-600" style={{ width: `${step.widthPct}%` }} />
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-gray-500">{step.note}</p>
              )}
            </li>
          ))}
        </ul>
        <ul className="sr-only">
          {steps.map((step) => (
            <li key={step.key}>
              {step.label}: {stepValue(step)}
              {step.note && !step.connected ? `. ${step.note}` : ""}
            </li>
          ))}
        </ul>
      </section>

      {summary.trend.length >= 2 && (
        <section className={`mb-4 ${CARD}`}>
          <h3 className={SECTION_TITLE}>Actions on Google per day</h3>
          <svg viewBox="0 0 300 48" role="img" aria-label={trendAlt(summary.trend)} preserveAspectRatio="none" className="h-12 w-full text-blue-600">
            <path
              d={sparklinePath(
                summary.trend.map((p) => p.actions),
                300,
                48,
              )}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </section>
      )}

      {summary.leaks.length > 0 && (
        <section className={`mb-4 ${CARD}`}>
          <h3 className={SECTION_TITLE}>Biggest leaks</h3>
          <ul className="space-y-3">
            {summary.leaks.map((leak) => (
              <li key={leak.findingId} className="text-[12px]">
                <div className="font-medium text-gray-900">{leak.title}</div>
                <p className="mt-0.5 break-words text-gray-600">{leak.why}</p>
                <p className="mt-1 text-[11px] text-gray-500">See in Findings tab</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.reviews && (
        <section className={`mb-4 ${CARD}`}>
          <h3 className={SECTION_TITLE}>Reviews</h3>
          <dl className="grid grid-cols-2 gap-3">
            <Pair label="Rating" value={summary.reviews.rating === null ? "Not connected" : summary.reviews.rating.toFixed(1)} />
            <Pair label="Reviews" value={formatCount(summary.reviews.count)} />
            <Pair label="New this period" value={formatCount(summary.reviews.newThisPeriod)} />
            <Pair label="Unanswered" value={formatCount(summary.reviews.unanswered)} />
          </dl>
        </section>
      )}

      {summary.profileHealth && (
        <section className={`mb-4 ${CARD}`}>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h3 className="text-[12px] font-semibold text-gray-700">Profile health</h3>
            <span className="text-[12px] font-medium text-gray-900">
              {summary.profileHealth.passed} of {summary.profileHealth.total}
            </span>
          </div>
          <ul className="space-y-1.5">
            {summary.profileHealth.items.map((item) => (
              <li key={item.label} className="flex items-center gap-2 text-[12px]">
                {item.ok ? (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-green-700" />
                ) : (
                  <X aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-red-700" />
                )}
                <span className="min-w-0 flex-1 break-words text-gray-800">{item.label}</span>
                <span className={item.ok ? "shrink-0 text-green-800" : "shrink-0 text-red-800"}>{item.ok ? "OK" : "Missing"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.searchTerms.length > 0 && (
        <section className={`mb-4 ${CARD}`}>
          <h3 className={SECTION_TITLE}>How people found you (monthly)</h3>
          <ul className="space-y-2">
            {summary.searchTerms.map((term) => (
              <li key={term.keyword} className="flex items-baseline justify-between gap-3 text-[12px]">
                <span className="min-w-0 break-words text-gray-800">{term.keyword}</span>
                <span className="shrink-0 text-gray-600">{formatCount(term.impressions)} impressions</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!hasMore && (
        <p className="mb-4 text-[12px] text-gray-500">More from Google (reviews, profile checks, search terms) appears once Google is connected.</p>
      )}

      <AdsComingSoon />

      {summary.state === "ok" && manualPeriod && (
        <div className="mb-2">
          <button type="button" onClick={onEnterManual} className={TOUCH_BUTTON}>
            Update my numbers
          </button>
        </div>
      )}
    </div>
  );
}
