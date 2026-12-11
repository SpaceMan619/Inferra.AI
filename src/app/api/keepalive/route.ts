// Free Supabase projects are paused after about a week without activity,
// which breaks sign-in and therefore the whole dashboard. Vercel Cron calls
// this route once a day (see vercel.json) so the project always sees traffic.
// If CRON_SECRET is set in Vercel, only Vercel Cron can call it.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return Response.json({ ok: false, error: "Supabase env vars missing" }, { status: 500 });
  }

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const checks = await Promise.allSettled([
    fetch(`${url}/auth/v1/health`, { headers, cache: "no-store" }),
    // PostgREST root: a real database round trip, which is what counts as activity.
    fetch(`${url}/rest/v1/`, { headers, cache: "no-store" }),
  ]);

  const statuses = checks.map((c) => (c.status === "fulfilled" ? c.value.status : "failed"));
  const ok = checks.some((c) => c.status === "fulfilled" && c.value.status < 500);
  return Response.json({ ok, statuses, at: new Date().toISOString() }, { status: ok ? 200 : 502 });
}
