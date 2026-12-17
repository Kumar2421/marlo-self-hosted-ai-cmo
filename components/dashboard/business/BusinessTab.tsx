"use client";

import { useState } from "react";
import { SkeletonCard, SkeletonStats } from "@/components/shared/Skeleton";
import BusinessView from "./BusinessView";
import ManualEntryDialog from "./ManualEntryDialog";
import { useBusinessSummary } from "./useBusinessSummary";

export default function BusinessTab({ projectId }: { projectId: string | undefined }) {
  const { data, isLoading, error, refetch, range, setRange } = useBusinessSummary(projectId);
  const [manualOpen, setManualOpen] = useState(false);

  if (isLoading) {
    return (
      <div>
        <SkeletonStats count={2} />
        <div className="mt-6">
          <SkeletonCard rows={3} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-800">
        <span>{error.message}</span>
        <button type="button" onClick={() => refetch()} className="shrink-0 font-medium underline">
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <>
      <BusinessView summary={data} range={range} onRangeChange={setRange} onEnterManual={() => setManualOpen(true)} />
      <ManualEntryDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onSaved={() => {
          setManualOpen(false);
          refetch();
        }}
      />
    </>
  );
}
