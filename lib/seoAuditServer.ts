import type { SupabaseClient } from "@supabase/supabase-js";
import { SEOAgent, type SEOAuditPayload } from "@/lib/domain/seo/SEOAgent";
import { PSI_ONBOARDING_TIMEOUT_MS } from "@/lib/domain/seo/pageSpeedInsights";
import { upsertFinding as upsertFindingSupabase } from "@/lib/domain/findings/findingStoreSupabase";
import { takeCachedPublicAudit } from "@/lib/domain/seo/publicAuditCache";
import { auditFindingInputs, saveAuditFindings } from "@/lib/domain/findings/auditFindings";
import { flagVanishedFindings } from "@/lib/domain/findings/vanishedFindings";
import { supabaseVanishPorts } from "@/lib/domain/findings/findingRepositories";
import { decideAutoRename } from "@/lib/domain/project/projectName";
import { withLastGoodPageSpeed, type PageSpeedCarrier } from "@/lib/domain/seo/pageSpeedFallback";
import { resolvePlatformApiKey } from "@/lib/domain/shared/resolvePlatformApiKey";

/**
 * Hosted (platform mode) audit work for one project: the crawl or PageSpeed run, the seo_audits save,
 * the findings save, and the auto-rename. Credits are NOT handled here; the caller spends and refunds.
 * Throws an Error when the audit row cannot be saved (the caller turns it into a failure).
 */
export async function runHostedAudit(
  db: SupabaseClient,
  input: { userId: string; projectId: string; project: { name: string; url: string }; url: string; quick: boolean },
): Promise<SEOAuditPayload & { projectRenamed?: string }> {
  const { userId, projectId, project, url, quick } = input;
  const pageSpeedOptions = quick ? { pageSpeedTimeoutMs: PSI_ONBOARDING_TIMEOUT_MS } : undefined;

  const pageSpeedApiKey = (await resolvePlatformApiKey(db, userId, "pagespeed_api_key")) || process.env.PAGESPEED_API_KEY || undefined;

  // No PageSpeed key means this audit would produce the exact same
  // result as the public /audit crawl for this URL — reuse it instead
  // of crawling again if the user just came through that funnel.
  const fresh = (!pageSpeedApiKey && takeCachedPublicAudit(url))
    || await new SEOAgent(pageSpeedApiKey, pageSpeedOptions).audit(url);

  // This run got no PageSpeed answer: keep the last good scores for this URL, dated, beside (never in) pageSpeed.
  let auditResult = fresh;
  if (fresh.pageSpeedUnavailable && !fresh.pageSpeed) {
    const { data: previous } = await db
      .from("seo_audits")
      .select("payload, created_at")
      .eq("user_id", userId)
      .eq("project_id", projectId)
      .eq("url", url)
      .maybeSingle();
    auditResult = withLastGoodPageSpeed(fresh, (previous?.payload ?? null) as PageSpeedCarrier | null, previous?.created_at ?? null);
  }

  const createdAt = new Date().toISOString();
  const { error } = await db.from("seo_audits").upsert(
    { user_id: userId, project_id: projectId, url, payload: auditResult, created_at: createdAt },
    { onConflict: "project_id,url" }
  );
  if (error) throw new Error(error.message);

  await saveAuditFindings((finding) => upsertFindingSupabase(db, userId, finding), auditFindingInputs(projectId, auditResult));
  await flagVanishedFindings(supabaseVanishPorts(db, userId), projectId, auditResult, createdAt);

  // The URL alone gave a placeholder name; the crawl knows the real brand. Only an auto-derived name is replaced.
  const renamed = decideAutoRename(project.name, project.url, auditResult);
  if (renamed) {
    await db.from("projects").update({ name: renamed, updated_at: createdAt }).eq("id", projectId).eq("owner_id", userId).eq("name", project.name);
  }

  return renamed ? { ...auditResult, projectRenamed: renamed } : auditResult;
}
