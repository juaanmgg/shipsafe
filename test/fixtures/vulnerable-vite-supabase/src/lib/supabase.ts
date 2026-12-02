import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://fake-test-project.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZha2UtdGVzdC1wcm9qZWN0Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoyMDAwMDAwMDAwfQ.FAKE-TEST-SIGNATURE-00000000000000000000000';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
