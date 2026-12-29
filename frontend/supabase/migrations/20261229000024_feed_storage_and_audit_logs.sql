-- ============================================================
-- Migration: Verified Member Feed Media Policies & Immutable Audit Log
-- Project: AncestorTree
-- Date: 2026-12-29
-- Note: Leaves public.keep_alive_logs untouched.
-- ============================================================

-- ─── 1. Verified Members Upload/Delete Own Feed Media ─────────────────────────
-- Matches compose-box.tsx uploads to `feed/{auth.uid()}/{filename}` in bucket `media`.
-- Existing `secure_media_session` RESTRICTIVE policy still enforces active,
-- non-suspended, MFA-verified sessions on storage.objects for bucket `media`.

DROP POLICY IF EXISTS "Verified members upload own feed media" ON storage.objects;
CREATE POLICY "Verified members upload own feed media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'media'
    AND split_part(name, '/', 1) = 'feed'
    AND split_part(name, '/', 2) = auth.uid()::text
    AND (SELECT public.is_verified_member())
  );

DROP POLICY IF EXISTS "Verified members delete own feed media" ON storage.objects;
CREATE POLICY "Verified members delete own feed media" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'media'
    AND split_part(name, '/', 1) = 'feed'
    AND split_part(name, '/', 2) = auth.uid()::text
    AND (SELECT public.is_verified_member())
  );

-- ─── 2. Immutable Admin Audit Log Table ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  actor_email text,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  table_name text NOT NULL,
  record_id text,
  summary text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx
  ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_table_created_idx
  ON public.audit_logs (table_name, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_created_idx
  ON public.audit_logs (actor_user_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;

DROP POLICY IF EXISTS secure_session_required ON public.audit_logs;
CREATE POLICY secure_session_required ON public.audit_logs
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.has_secure_session()))
  WITH CHECK ((SELECT public.has_secure_session()));

DROP POLICY IF EXISTS "Active admins read audit logs" ON public.audit_logs;
CREATE POLICY "Active admins read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_admin()));

-- ─── 3. Audit Trigger Function (compact diff on UPDATE) ───────────────────────

CREATE OR REPLACE FUNCTION public.record_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_email text;
  v_old jsonb;
  v_new jsonb;
  v_old_diff jsonb := '{}'::jsonb;
  v_new_diff jsonb := '{}'::jsonb;
  v_src jsonb;
  v_record_id text;
  v_summary text;
  v_key text;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    SELECT p.email INTO v_actor_email
    FROM public.profiles p
    WHERE p.user_id = v_actor_id
    LIMIT 1;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW);
    v_old := NULL;
    v_src := v_new;
    v_record_id := v_new ->> 'id';
  ELSIF TG_OP = 'DELETE' THEN
    v_old := to_jsonb(OLD);
    v_new := NULL;
    v_src := v_old;
    v_record_id := v_old ->> 'id';
  ELSE
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_src := v_new;
    v_record_id := v_new ->> 'id';

    FOR v_key IN
      SELECT k FROM jsonb_object_keys(v_old || v_new) AS t(k)
    LOOP
      IF v_key = 'updated_at' THEN
        CONTINUE;
      END IF;
      IF (v_old -> v_key) IS DISTINCT FROM (v_new -> v_key) THEN
        IF v_old ? v_key THEN
          v_old_diff := v_old_diff || jsonb_build_object(v_key, v_old -> v_key);
        END IF;
        IF v_new ? v_key THEN
          v_new_diff := v_new_diff || jsonb_build_object(v_key, v_new -> v_key);
        END IF;
      END IF;
    END LOOP;

    -- Skip no-op updates to save database storage on Supabase Free tier
    IF v_old_diff = '{}'::jsonb AND v_new_diff = '{}'::jsonb THEN
      RETURN NEW;
    END IF;

    v_old := v_old_diff;
    v_new := v_new_diff;
  END IF;

  v_summary := COALESCE(
    NULLIF(v_src ->> 'display_name', ''),
    NULLIF(v_src ->> 'full_name', ''),
    NULLIF(v_src ->> 'title', ''),
    NULLIF(v_src ->> 'email', ''),
    NULLIF(v_src ->> 'clan_name', ''),
    v_record_id
  );

  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_email,
    action,
    table_name,
    record_id,
    summary,
    old_data,
    new_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    TG_OP,
    TG_TABLE_NAME,
    v_record_id,
    v_summary,
    v_old,
    v_new
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_audit_log() FROM PUBLIC;

-- ─── 4. Attach Audit Triggers to Critical Tables ──────────────────────────────

DO $audit_triggers$
DECLARE
  tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'people',
    'profiles',
    'clan_documents',
    'clan_settings',
    'member_registrations',
    'fund_transactions'
  ] LOOP
    IF to_regclass('public.' || quote_ident(tab)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_log_trigger ON public.%I', tab);
      EXECUTE format(
        'CREATE TRIGGER audit_log_trigger AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.record_audit_log()',
        tab
      );
    END IF;
  END LOOP;
END;
$audit_triggers$;

NOTIFY pgrst, 'reload schema';
