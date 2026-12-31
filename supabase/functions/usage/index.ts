// This month's download (egress) usage, read from Supabase's Management API.
// Needs the secret USAGE_TOKEN: a fine-grained token that can only read usage.
// The token stays on the server and is never sent to the app.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const ORG = 'qhifdpfievvvfrmtuzcs';
const API = 'https://api.supabase.com/v2';
const cors = {
  'Access-Control-Allow-Origin': 'https://strivedi6.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Not allowed' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: who } = await sb.auth.getUser(jwt);
  const me = who?.user?.email?.toLowerCase();
  if (!me) return reply({ error: 'Sign in first' }, 401);
  const { data: admins } = await sb.from('admins').select('email');
  if (!admins?.some((a) => a.email.toLowerCase() === me)) return reply({ error: 'Admins only' }, 403);

  const token = (Deno.env.get('USAGE_TOKEN') ?? '').trim().replace(/^["']+|["']+$/g, '');
  if (!token) return reply({ setup: true });
  const headers = { Authorization: 'Bearer ' + token };
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const query = new URLSearchParams({ start_at: start.toISOString(), end_at: now.toISOString() });

  const [usage, catalog] = await Promise.all([
    fetch(`${API}/organizations/${ORG}/usage/meters/egress?${query}`, { headers }),
    fetch(`${API}/public/usage-meter-catalog`, { headers }),
  ]);
  if (!usage.ok) {
    // Supabase's own reason, with anything that looks like a token removed
    const why = (await usage.text()).replace(/sbp_[A-Za-z0-9_]+/g, '[token]').slice(0, 300);
    console.log('usage refused', usage.status, why);
    const hint = !token.startsWith('sbp_') ? ' The saved USAGE_TOKEN does not start with sbp_, so it is not the token value.'
      : usage.status === 401 ? ' The token is not valid. It may be copied incompletely or expired.'
      : usage.status === 403 ? ' The token is valid but lacks access to this organization or permission.' : '';
    return reply({ error: `Supabase refused the request (${usage.status}).${hint} Supabase says: ${why}` });
  }
  const attributes = (await usage.json())?.data?.attributes;
  const meta = catalog.ok
    ? (await catalog.json())?.data?.find((m: { id: string }) => m.id === 'egress')?.attributes
    : null;
  const divisor = Number(meta?.display_divisor) || (meta?.unit === 'gigabytes' ? 1 : 1e9);
  const summary = attributes?.summary;
  if (!summary) return reply({ error: 'Supabase sent usage in an unexpected form.' });
  const label = (id: string) => meta?.variants?.find((v: { id: string }) => v.id === id)?.display_name ?? id;
  const parts = summary.variants?.length ? summary.variants : [{ variant: 'egress', quantity: summary.quantity }];
  return reply({
    since: start.toISOString(),
    parts: parts.map((p: { variant: string; quantity: number }) => ({ name: label(p.variant), gb: Number(p.quantity) / divisor })),
  });
});
