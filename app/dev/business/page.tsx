import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FEATURES } from "@/lib/features";
import { isUiGalleryEnabled } from "../ui/guard";
import BusinessPreview from "./BusinessPreview";

// Never statically exported or cached: the guard must run on every request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Business preview",
  robots: { index: false, follow: false },
};

export default function BusinessPreviewPage() {
  if (!isUiGalleryEnabled({ nodeEnv: process.env.NODE_ENV, platformMode: FEATURES.PLATFORM_MODE })) notFound();
  return <BusinessPreview />;
}
