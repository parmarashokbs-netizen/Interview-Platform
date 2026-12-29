-- Supabase can offer every table in "public" as a web API of its own. With this on and no policies,
-- that API sees no rows at all. This app is not affected, because it owns the tables.
-- Every new table needs this too: tests/schema.test.js checks it.
DO $$
DECLARE name text;
BEGIN
  FOR name IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
  END LOOP;
END $$;
