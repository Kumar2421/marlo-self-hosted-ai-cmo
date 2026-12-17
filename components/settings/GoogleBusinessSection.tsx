"use client";

import { useSearchParams } from "next/navigation";
import GoogleBusinessCard from "@/components/settings/GoogleBusinessCard";
import { useProject } from "@/lib/project-store";

/** The Google Business Profile card with the active project, plus the result Google's redirect left in the URL. */
export default function GoogleBusinessSection() {
  const { project } = useProject();
  const searchParams = useSearchParams();
  const error = searchParams.get("gbp_error");

  return (
    <div className="mt-4">
      {error ? (
        <p role="alert" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-800">
          {error}
        </p>
      ) : null}
      <GoogleBusinessCard projectId={project?.id} />
    </div>
  );
}
