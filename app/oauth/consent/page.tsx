import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { FEATURES } from "@/lib/features";
import { CARD } from "@/components/settings/ui";
import ConsentForm from "./ConsentForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect an assistant", robots: { index: false, follow: false } };

function ConsentError({ message }: { message: string }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <section className={`${CARD} p-6`}>
        <h1 className="text-lg font-semibold text-ui-text">Connection not available</h1>
        <p role="alert" className="mt-2 text-[13px] leading-5 text-ui-muted">
          {message}
        </p>
      </section>
    </main>
  );
}

function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host;
  } catch {
    return "";
  }
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string | string[] }>;
}) {
  if (!FEATURES.PLATFORM_MODE) {
    return <ConsentError message="Connecting an assistant needs the hosted Marlo app." />;
  }

  const raw = (await searchParams).authorization_id;
  const authorizationId = Array.isArray(raw) ? raw[0] : raw;
  const expired = "This sign-in request is missing or expired. Start again from your assistant.";
  if (!authorizationId || authorizationId.length > 200) return <ConsentError message={expired} />;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`)}`);
  }

  const { data: details, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !details) return <ConsentError message={expired} />;
  // Supabase answers with only a redirect when this user already approved this client: finish the sign-in.
  if (!("client" in details)) {
    if ("redirect_url" in details && typeof details.redirect_url === "string") redirect(details.redirect_url);
    return <ConsentError message={expired} />;
  }
  if (details.user.id !== user.id) return <ConsentError message={expired} />;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <ConsentForm
        authorizationId={authorizationId}
        clientName={details.client.name || "An assistant"}
        redirectHost={redirectHost(details.redirect_uri)}
      />
    </main>
  );
}
