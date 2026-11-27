import { createClient } from '@supabase/supabase-js';

// "Admin" client used by the dashboard page.
export const adminClient = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY,
);
