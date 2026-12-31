// Add and remove admin-app users. Only people with can_manage_users may call it.
// The service role key stays on the server; Supabase provides it to the function.
import { createClient } from 'jsr:@supabase/supabase-js@2';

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
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: who, error: whoError } = await sb.auth.getUser(token);
  if (whoError || !who.user?.email) return reply({ error: 'Sign in first' }, 401);
  const me = who.user.email.toLowerCase();

  const { data: admins, error } = await sb.from('admins').select('email, can_manage_users');
  if (error) return reply({ error: error.message }, 500);
  const find = (e: string) => admins.find((a) => a.email.toLowerCase() === e);
  if (!find(me)?.can_manage_users) return reply({ error: 'You cannot manage users' }, 403);

  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();

  if (body.action === 'list') return reply({ users: admins });

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'Enter a valid email' });

  if (body.action === 'create') {
    const password = String(body.password ?? '');
    if (password.length < 8) return reply({ error: 'Use a password of at least 8 characters' });
    if (find(email)) return reply({ error: 'This person already has access' });
    // never changes the password of an existing account
    const made = await sb.auth.admin.createUser({ email, password, email_confirm: true });
    if (made.error) return reply({ error: made.error.message });
    const added = await sb.from('admins').insert({ email });
    if (added.error) {
      await sb.auth.admin.deleteUser(made.data.user.id);
      return reply({ error: added.error.message });
    }
    return reply({ ok: true });
  }

  if (body.action === 'remove') {
    const target = find(email);
    if (!target) return reply({ error: 'No such user' });
    if (target.can_manage_users) return reply({ error: 'This person manages users and cannot be removed here' });
    const gone = await sb.from('admins').delete().eq('email', target.email);
    if (gone.error) return reply({ error: gone.error.message });
    for (let page = 1; page <= 20; page++) {
      const { data } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      const user = data?.users.find((u) => u.email?.toLowerCase() === email);
      if (user) await sb.auth.admin.deleteUser(user.id);
      if (user || !data?.users.length) break;
    }
    return reply({ ok: true });
  }
  return reply({ error: 'Unknown action' }, 400);
});
