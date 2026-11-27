import { createClient } from 'npm:@supabase/supabase-js@2';

// Edge functions run on the server, so the service_role key is fine here.
const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

Deno.serve(async () => {
  const { data } = await admin.from('profiles').select('id');
  return new Response(JSON.stringify(data));
});
