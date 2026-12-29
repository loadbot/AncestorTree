-- ============================================================
-- Migration: Security Enforcement (MFA AAL2, Suspension, Verified Member Gate,
--            Privilege-Escalation Guard, Scoped Editors, Live-DB RLS Cleanup,
--            Private Documents Bucket, Server-Side Registration, Rate Limit)
-- Project: AncestorTree
-- Date: 2026-12-29
-- ============================================================

-- ─── 1. Security Helper Functions (SECURITY DEFINER, locked search_path) ──────

CREATE OR REPLACE FUNCTION public.has_secure_session()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE user_id = auth.uid() AND NOT is_suspended
    )
    AND (
      COALESCE(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors
        WHERE user_id = auth.uid() AND status = 'verified'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin_or_editor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND role IN ('admin', 'editor')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session();
$$;

CREATE OR REPLACE FUNCTION public.is_verified_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid()
      AND (is_verified OR role IN ('admin', 'editor'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_global_editor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid()
      AND (role = 'admin' OR (role = 'editor' AND edit_root_person_id IS NULL))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_person(target_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND (
        p.role = 'admin'
        OR (
          p.role = 'editor'
          AND (
            p.edit_root_person_id IS NULL
            OR public.is_person_in_subtree(p.edit_root_person_id, target_id)
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_verify_profile(target_user uuid, target_person uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_secure_session() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.user_id <> target_user
      AND p.role IN ('admin', 'editor')
      AND p.can_verify_members
      AND (
        p.edit_root_person_id IS NULL
        OR (
          target_person IS NOT NULL
          AND public.is_person_in_subtree(p.edit_root_person_id, target_person)
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION
  public.has_secure_session(),
  public.is_active_admin(),
  public.is_active_admin_or_editor(),
  public.is_active_user(),
  public.is_verified_member(),
  public.is_global_editor(),
  public.can_edit_person(uuid),
  public.can_verify_profile(uuid, uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.has_secure_session(),
  public.is_active_admin(),
  public.is_active_admin_or_editor(),
  public.is_active_user(),
  public.is_verified_member(),
  public.is_global_editor(),
  public.can_edit_person(uuid),
  public.can_verify_profile(uuid, uuid)
TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_person_in_subtree(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_person_in_subtree(uuid, uuid) TO authenticated, service_role;

-- ─── 2. Restrictive Session & Verified-Member Policies ────────────────────────

DO $secure_policies$
DECLARE
  tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'people',
    'families',
    'children',
    'contributions',
    'events',
    'media',
    'achievements',
    'fund_transactions',
    'scholarships',
    'clan_articles',
    'cau_duong_pools',
    'cau_duong_assignments',
    'clan_documents',
    'posts',
    'post_likes',
    'post_comments',
    'notifications',
    'member_registrations'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS secure_session_required ON public.%I', tab);
    EXECUTE format(
      'CREATE POLICY secure_session_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.has_secure_session())) WITH CHECK ((SELECT public.has_secure_session()))',
      tab
    );

    EXECUTE format('DROP POLICY IF EXISTS verified_member_required ON public.%I', tab);
    EXECUTE format(
      'CREATE POLICY verified_member_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.is_verified_member())) WITH CHECK ((SELECT public.is_verified_member()))',
      tab
    );
  END LOOP;
END;
$secure_policies$;

-- Own profile remains readable during MFA/pending/suspension screens; directory
-- reads require a verified, non-suspended, MFA-verified session.
DROP POLICY IF EXISTS secure_profile_read ON public.profiles;
CREATE POLICY secure_profile_read ON public.profiles
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (SELECT public.is_verified_member()));

DROP POLICY IF EXISTS secure_profile_insert ON public.profiles;
CREATE POLICY secure_profile_insert ON public.profiles
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_secure_session()));

DROP POLICY IF EXISTS secure_profile_update ON public.profiles;
CREATE POLICY secure_profile_update ON public.profiles
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT public.has_secure_session()))
  WITH CHECK ((SELECT public.has_secure_session()));

DROP POLICY IF EXISTS secure_settings_update ON public.clan_settings;
CREATE POLICY secure_settings_update ON public.clan_settings
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT public.has_secure_session()))
  WITH CHECK ((SELECT public.has_secure_session()));

-- ─── 3. Profiles: Eliminate P0 Self-Escalation & Duplicate Live Policies ──────

DROP POLICY IF EXISTS "Service role can insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Admin can suspend or unsuspend accounts" ON public.profiles;
DROP POLICY IF EXISTS "Admins full access" ON public.profiles;
DROP POLICY IF EXISTS "Sub-admins verify members" ON public.profiles;
DROP POLICY IF EXISTS "Sub-admins verify members in subtree" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Editors read all" ON public.profiles;
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
DROP POLICY IF EXISTS "Viewers read own" ON public.profiles;
DROP POLICY IF EXISTS "Profiles: read own or verified directory" ON public.profiles;
DROP POLICY IF EXISTS "Profiles: users update own safe fields" ON public.profiles;
DROP POLICY IF EXISTS "Secure administrators update profiles" ON public.profiles;

REVOKE INSERT ON public.profiles FROM anon, authenticated;

CREATE POLICY "Profiles: read own or verified directory" ON public.profiles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (SELECT public.is_verified_member()));

CREATE POLICY "Profiles: users update own safe fields" ON public.profiles
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Secure administrators update profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_active_admin()) OR public.can_verify_profile(user_id, linked_person))
  WITH CHECK ((SELECT public.is_active_admin()) OR public.can_verify_profile(user_id, linked_person));

-- Prevent non-admin users from altering privileged profile columns (role,
-- verification flags, suspension, branch scope, linked person, user_id, email).
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Allow migrations, SQL Editor (postgres), and service_role operations.
  IF current_user NOT IN ('anon', 'authenticated')
     AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF public.is_active_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.can_verify_members IS DISTINCT FROM OLD.can_verify_members
     OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
     OR NEW.edit_root_person_id IS DISTINCT FROM OLD.edit_root_person_id
     OR NEW.linked_person IS DISTINCT FROM OLD.linked_person
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Only active admins can modify privileged profile fields'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
    IF NOT public.can_verify_profile(OLD.user_id, OLD.linked_person) THEN
      RAISE EXCEPTION 'Not authorized to verify this member profile'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_profile_privileged_columns() FROM PUBLIC;
DROP TRIGGER IF EXISTS guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER guard_profile_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_privileged_columns();

-- ─── 4. People, Families & Children: Remove Permissive Live-DB Bypasses ───────

DROP POLICY IF EXISTS "people_admin_all" ON public.people;
DROP POLICY IF EXISTS "people_editor_write" ON public.people;
DROP POLICY IF EXISTS "people_viewer_select" ON public.people;
DROP POLICY IF EXISTS "Admins and editors can insert people" ON public.people;
DROP POLICY IF EXISTS "Admins and editors can update people" ON public.people;
DROP POLICY IF EXISTS "Branch editors can update their subtree" ON public.people;
DROP POLICY IF EXISTS "Admins can delete people" ON public.people;
DROP POLICY IF EXISTS "Admins can read all people" ON public.people;
DROP POLICY IF EXISTS "Authenticated users can read non-private people" ON public.people;
DROP POLICY IF EXISTS "Public read for public non-contact people" ON public.people;
DROP POLICY IF EXISTS "Linked person can update own info" ON public.people;
DROP POLICY IF EXISTS "Verified members read non-private people" ON public.people;
DROP POLICY IF EXISTS "Active admins and editors read all people" ON public.people;
DROP POLICY IF EXISTS "Scoped editors update people" ON public.people;

CREATE POLICY "Verified members read non-private people" ON public.people
  FOR SELECT TO authenticated
  USING (COALESCE(privacy_level, 0) < 2 AND (SELECT public.is_verified_member()));

CREATE POLICY "Active admins and editors read all people" ON public.people
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()));

CREATE POLICY "Admins and editors can insert people" ON public.people
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_global_editor()));

CREATE POLICY "Scoped editors update people" ON public.people
  FOR UPDATE TO authenticated
  USING (public.can_edit_person(id))
  WITH CHECK (public.can_edit_person(id));

CREATE POLICY "Linked person can update own info" ON public.people
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.is_verified_member())
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid() AND p.linked_person = people.id
    )
  )
  WITH CHECK (
    (SELECT public.is_verified_member())
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid() AND p.linked_person = people.id
    )
  );

CREATE POLICY "Admins can delete people" ON public.people
  FOR DELETE TO authenticated
  USING ((SELECT public.is_active_admin()));

DROP POLICY IF EXISTS "families_admin_all" ON public.families;
DROP POLICY IF EXISTS "families_editor_write" ON public.families;
DROP POLICY IF EXISTS "families_viewer_select" ON public.families;
DROP POLICY IF EXISTS "Admins and editors can manage families" ON public.families;
DROP POLICY IF EXISTS "Authenticated can read families" ON public.families;
DROP POLICY IF EXISTS "Verified members read families" ON public.families;

CREATE POLICY "Verified members read families" ON public.families
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage families" ON public.families
  FOR ALL TO authenticated
  USING ((SELECT public.is_global_editor()))
  WITH CHECK ((SELECT public.is_global_editor()));

DROP POLICY IF EXISTS "children_admin_all" ON public.children;
DROP POLICY IF EXISTS "children_editor_write" ON public.children;
DROP POLICY IF EXISTS "children_viewer_select" ON public.children;
DROP POLICY IF EXISTS "Admins and editors can manage children" ON public.children;
DROP POLICY IF EXISTS "Authenticated can read children" ON public.children;
DROP POLICY IF EXISTS "Verified members read children" ON public.children;

CREATE POLICY "Verified members read children" ON public.children
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage children" ON public.children
  FOR ALL TO authenticated
  USING ((SELECT public.is_global_editor()))
  WITH CHECK ((SELECT public.is_global_editor()));

-- ─── 5. Clan Documents: Fix P0 Internal Document Leak ─────────────────────────

DROP POLICY IF EXISTS "Authenticated users can view documents" ON public.clan_documents;
DROP POLICY IF EXISTS "Auth view public documents" ON public.clan_documents;
DROP POLICY IF EXISTS "Members can view members-only documents" ON public.clan_documents;
DROP POLICY IF EXISTS "documents_viewer_select" ON public.clan_documents;
DROP POLICY IF EXISTS "documents_admin_editor_write" ON public.clan_documents;
DROP POLICY IF EXISTS "Editors and admins can create documents" ON public.clan_documents;
DROP POLICY IF EXISTS "Editors and admins can update documents" ON public.clan_documents;
DROP POLICY IF EXISTS "Editors and admins can delete documents" ON public.clan_documents;
DROP POLICY IF EXISTS "Documents: privacy-enforced read" ON public.clan_documents;
DROP POLICY IF EXISTS "Documents: active editors write" ON public.clan_documents;

CREATE POLICY "Documents: privacy-enforced read" ON public.clan_documents
  FOR SELECT TO authenticated
  USING (
    (privacy_level < 2 AND (SELECT public.is_verified_member()))
    OR (SELECT public.is_active_admin_or_editor())
  );

CREATE POLICY "Documents: active editors write" ON public.clan_documents
  FOR ALL TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- ─── 6. Remaining Domain Tables: Close Anon Leaks & Duplicate Policies ────────

-- contributions
DROP POLICY IF EXISTS "contributions_admin_all" ON public.contributions;
DROP POLICY IF EXISTS "contributions_editor_write" ON public.contributions;
DROP POLICY IF EXISTS "contributions_viewer_select" ON public.contributions;
DROP POLICY IF EXISTS "Users can read own contributions" ON public.contributions;
DROP POLICY IF EXISTS "Members can create contributions" ON public.contributions;
DROP POLICY IF EXISTS "Admins can update contributions" ON public.contributions;
DROP POLICY IF EXISTS "Contributions: read own or editor" ON public.contributions;
DROP POLICY IF EXISTS "Contributions: verified create" ON public.contributions;
DROP POLICY IF EXISTS "Contributions: active editors update" ON public.contributions;
DROP POLICY IF EXISTS "Contributions: active admins delete" ON public.contributions;

CREATE POLICY "Contributions: read own or editor" ON public.contributions
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_active_admin_or_editor())
    OR author_id = auth.uid()
    OR author_id IN (SELECT id FROM public.profiles WHERE user_id = auth.uid())
  );

CREATE POLICY "Contributions: verified create" ON public.contributions
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_verified_member()));

CREATE POLICY "Contributions: active editors update" ON public.contributions
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

CREATE POLICY "Contributions: active admins delete" ON public.contributions
  FOR DELETE TO authenticated
  USING ((SELECT public.is_active_admin()));

-- events
DROP POLICY IF EXISTS "events_admin_all" ON public.events;
DROP POLICY IF EXISTS "events_admin_all_strict" ON public.events;
DROP POLICY IF EXISTS "events_editor_all" ON public.events;
DROP POLICY IF EXISTS "events_editor_write" ON public.events;
DROP POLICY IF EXISTS "events_viewer_select" ON public.events;
DROP POLICY IF EXISTS "Admins and editors can manage events" ON public.events;
DROP POLICY IF EXISTS "Authenticated can read events" ON public.events;
DROP POLICY IF EXISTS "Verified members read events" ON public.events;

CREATE POLICY "Verified members read events" ON public.events
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage events" ON public.events
  FOR ALL TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- media
DROP POLICY IF EXISTS "media_admin_all" ON public.media;
DROP POLICY IF EXISTS "media_editor_write" ON public.media;
DROP POLICY IF EXISTS "media_viewer_select" ON public.media;
DROP POLICY IF EXISTS "Admins and editors can manage media" ON public.media;
DROP POLICY IF EXISTS "Authenticated can read media" ON public.media;
DROP POLICY IF EXISTS "Verified members read media" ON public.media;

CREATE POLICY "Verified members read media" ON public.media
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage media" ON public.media
  FOR ALL TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- cau_duong_pools
DROP POLICY IF EXISTS "cau_duong_pools_admin_all" ON public.cau_duong_pools;
DROP POLICY IF EXISTS "cau_duong_pools_editor_write" ON public.cau_duong_pools;
DROP POLICY IF EXISTS "cau_duong_pools_viewer_select" ON public.cau_duong_pools;
DROP POLICY IF EXISTS "Anyone can view cau duong pools" ON public.cau_duong_pools;
DROP POLICY IF EXISTS "Admins and editors can manage cau duong pools" ON public.cau_duong_pools;
DROP POLICY IF EXISTS "Verified members read cau duong pools" ON public.cau_duong_pools;

CREATE POLICY "Verified members read cau duong pools" ON public.cau_duong_pools
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage cau duong pools" ON public.cau_duong_pools
  FOR ALL TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- cau_duong_assignments
DROP POLICY IF EXISTS "cau_duong_assignments_admin_all" ON public.cau_duong_assignments;
DROP POLICY IF EXISTS "cau_duong_assignments_editor_write" ON public.cau_duong_assignments;
DROP POLICY IF EXISTS "cau_duong_assignments_viewer_select" ON public.cau_duong_assignments;
DROP POLICY IF EXISTS "Anyone can view cau duong assignments" ON public.cau_duong_assignments;
DROP POLICY IF EXISTS "Admins and editors can manage cau duong assignments" ON public.cau_duong_assignments;
DROP POLICY IF EXISTS "Verified members read cau duong assignments" ON public.cau_duong_assignments;

CREATE POLICY "Verified members read cau duong assignments" ON public.cau_duong_assignments
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

CREATE POLICY "Admins and editors can manage cau duong assignments" ON public.cau_duong_assignments
  FOR ALL TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- achievements, fund_transactions, scholarships, clan_articles (close anon reads)
DROP POLICY IF EXISTS "Anyone can view achievements" ON public.achievements;
DROP POLICY IF EXISTS "Verified members read achievements" ON public.achievements;
CREATE POLICY "Verified members read achievements" ON public.achievements
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

DROP POLICY IF EXISTS "Anyone can view fund transactions" ON public.fund_transactions;
DROP POLICY IF EXISTS "Verified members read fund transactions" ON public.fund_transactions;
CREATE POLICY "Verified members read fund transactions" ON public.fund_transactions
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

DROP POLICY IF EXISTS "Anyone can view scholarships" ON public.scholarships;
DROP POLICY IF EXISTS "Verified members read scholarships" ON public.scholarships;
CREATE POLICY "Verified members read scholarships" ON public.scholarships
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

DROP POLICY IF EXISTS "Anyone can view clan articles" ON public.clan_articles;
DROP POLICY IF EXISTS "Verified members read clan articles" ON public.clan_articles;
CREATE POLICY "Verified members read clan articles" ON public.clan_articles
  FOR SELECT TO authenticated
  USING ((SELECT public.is_verified_member()));

-- clan_settings (keep anon/authenticated SELECT for login & landing pages, dedupe writes)
DROP POLICY IF EXISTS "clan_settings_admin_editor_update" ON public.clan_settings;
DROP POLICY IF EXISTS "clan_settings_select_auth" ON public.clan_settings;
DROP POLICY IF EXISTS "Anonymous users can view clan settings" ON public.clan_settings;
DROP POLICY IF EXISTS "Authenticated users can view clan settings" ON public.clan_settings;
DROP POLICY IF EXISTS "Admins and editors can update clan settings" ON public.clan_settings;

CREATE POLICY "Anonymous users can view clan settings" ON public.clan_settings
  FOR SELECT TO anon
  USING (true);

CREATE POLICY "Authenticated users can view clan settings" ON public.clan_settings
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admins and editors can update clan settings" ON public.clan_settings
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_active_admin_or_editor()))
  WITH CHECK ((SELECT public.is_active_admin_or_editor()));

-- ─── 7. Extra Live-DB Tables (guarded with to_regclass for fresh installs) ────

DO $extra_live_tables$
BEGIN
  IF to_regclass('public.user_deletion_queue') IS NOT NULL THEN
    ALTER TABLE public.user_deletion_queue ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.user_deletion_queue FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public.user_deletion_queue TO service_role;
    DROP POLICY IF EXISTS "Active admins read deletion queue" ON public.user_deletion_queue;
    CREATE POLICY "Active admins read deletion queue" ON public.user_deletion_queue
      FOR SELECT TO authenticated
      USING ((SELECT public.is_active_admin()));
  END IF;

  IF to_regclass('public.user_deletion_audit') IS NOT NULL THEN
    ALTER TABLE public.user_deletion_audit ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.user_deletion_audit FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public.user_deletion_audit TO service_role;
    DROP POLICY IF EXISTS "Active admins read deletion audit" ON public.user_deletion_audit;
    CREATE POLICY "Active admins read deletion audit" ON public.user_deletion_audit
      FOR SELECT TO authenticated
      USING ((SELECT public.is_active_admin()));
  END IF;

  IF to_regclass('public.keep_alive_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Allow public inserts" ON public.keep_alive_logs;
    ALTER TABLE public.keep_alive_logs ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.keep_alive_logs FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public.keep_alive_logs TO service_role;
  END IF;
END;
$extra_live_tables$;

-- ─── 8. Atomic Scoped Child Creation RPC ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.create_person_in_family(
  person_input jsonb,
  parent_family uuid
)
RETURNS public.people
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  family public.families;
  person public.people;
BEGIN
  IF NOT public.is_active_admin_or_editor() THEN
    RAISE EXCEPTION 'Active editor required' USING ERRCODE = '42501';
  END IF;

  -- Serialize structural operations on this family while checking permission.
  SELECT * INTO family
  FROM public.families
  WHERE id = parent_family
  FOR UPDATE;

  IF NOT FOUND OR NOT (
    public.is_global_editor()
    OR public.can_edit_person(family.father_id)
    OR public.can_edit_person(family.mother_id)
  ) THEN
    RAISE EXCEPTION 'Family outside assigned branch' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(person_input) <> 'object' OR pg_column_size(person_input) > 32768 THEN
    RAISE EXCEPTION 'Invalid person payload';
  END IF;

  -- Strict allowlist; caller cannot inject primary key, timestamps, or extra fields.
  INSERT INTO public.people (
    handle,
    display_name,
    gender,
    generation,
    birth_year,
    is_living,
    is_patrilineal,
    privacy_level
  )
  VALUES (
    person_input ->> 'handle',
    person_input ->> 'display_name',
    (person_input ->> 'gender')::smallint,
    COALESCE((person_input ->> 'generation')::integer, 1),
    NULLIF(person_input ->> 'birth_year', '')::integer,
    COALESCE((person_input ->> 'is_living')::boolean, true),
    COALESCE((person_input ->> 'is_patrilineal')::boolean, true),
    COALESCE((person_input ->> 'privacy_level')::integer, 1)
  )
  RETURNING * INTO person;

  INSERT INTO public.children (family_id, person_id, sort_order)
  VALUES (parent_family, person.id, 99);

  RETURN person;
END;
$$;

REVOKE ALL ON FUNCTION public.create_person_in_family(jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_person_in_family(jsonb, uuid) TO authenticated;

-- ─── 9. Revoke Active Auth Sessions on Suspension ─────────────────────────────

CREATE OR REPLACE FUNCTION public.revoke_suspended_sessions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_suspended AND NOT OLD.is_suspended THEN
    DELETE FROM auth.refresh_tokens WHERE user_id::text = NEW.user_id::text;
    DELETE FROM auth.sessions WHERE user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_suspended_sessions() FROM PUBLIC;
DROP TRIGGER IF EXISTS revoke_suspended_sessions ON public.profiles;
CREATE TRIGGER revoke_suspended_sessions
  AFTER UPDATE OF is_suspended ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.revoke_suspended_sessions();

-- ─── 10. Private Storage Bucket for Documents ─────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'documents',
  'documents',
  false,
  52428800,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'video/mp4',
    'video/webm'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $document_locator$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.clan_documents'::regclass
      AND conname = 'private_document_locator'
  ) THEN
    -- Existing rows stay readable for migrate-private-documents.mjs inventory;
    -- new/updated rows must reference the private documents bucket.
    ALTER TABLE public.clan_documents
      ADD CONSTRAINT private_document_locator
      CHECK (file_url LIKE 'storage://documents/%') NOT VALID;
  END IF;
END;
$document_locator$;

DROP POLICY IF EXISTS secure_media_session ON storage.objects;
CREATE POLICY secure_media_session ON storage.objects
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id NOT IN ('media', 'documents') OR (SELECT public.has_secure_session()))
  WITH CHECK (bucket_id NOT IN ('media', 'documents') OR (SELECT public.has_secure_session()));

DROP POLICY IF EXISTS "Editors upload private documents" ON storage.objects;
CREATE POLICY "Editors upload private documents" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND split_part(name, '/', 1) = auth.uid()::text
    AND (SELECT public.is_active_admin_or_editor())
  );

DROP POLICY IF EXISTS "Editors delete private documents" ON storage.objects;
CREATE POLICY "Editors delete private documents" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND (SELECT public.is_active_admin_or_editor())
  );

DROP POLICY IF EXISTS "Read permitted document files" ON storage.objects;
CREATE POLICY "Read permitted document files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND (
      (SELECT public.is_active_admin_or_editor())
      OR EXISTS (
        SELECT 1 FROM public.clan_documents d
        WHERE d.file_url = 'storage://documents/' || storage.objects.name
      )
    )
  );

-- ─── 11. Close Direct Anonymous Registration Inserts ──────────────────────────

DROP POLICY IF EXISTS "Anyone can submit registration" ON public.member_registrations;
REVOKE INSERT ON public.member_registrations FROM anon, authenticated;

-- ─── 12. Shared PostgreSQL Rate Limit Store (service_role only) ───────────────

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  key text PRIMARY KEY CHECK (length(key) <= 160),
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS api_rate_limits_expiry ON public.api_rate_limits (expires_at);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_api_limit(
  limit_key text,
  max_hits integer,
  window_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  limit_now timestamptz := clock_timestamp();
  result public.api_rate_limits;
BEGIN
  IF max_hits < 1 OR max_hits > 10000 OR window_seconds < 1 OR window_seconds > 86400 OR length(limit_key) > 160 THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  DELETE FROM public.api_rate_limits
  WHERE key IN (
    SELECT key FROM public.api_rate_limits
    WHERE expires_at < limit_now
    ORDER BY expires_at
    LIMIT 100
  );

  INSERT INTO public.api_rate_limits (key, hits, expires_at)
  VALUES (limit_key, 1, limit_now + make_interval(secs => window_seconds))
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE
      WHEN public.api_rate_limits.expires_at <= limit_now THEN 1
      ELSE LEAST(public.api_rate_limits.hits + 1, max_hits + 1)
    END,
    expires_at = CASE
      WHEN public.api_rate_limits.expires_at <= limit_now THEN EXCLUDED.expires_at
      ELSE public.api_rate_limits.expires_at
    END
  RETURNING * INTO result;

  RETURN jsonb_build_object(
    'allowed', result.hits <= max_hits,
    'retry_after', GREATEST(1, ceil(extract(epoch FROM result.expires_at - limit_now)))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_api_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_limit(text, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
