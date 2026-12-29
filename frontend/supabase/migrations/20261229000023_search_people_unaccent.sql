-- ============================================================
-- Migration: Vietnamese Accent-Insensitive People Search
-- Enables PostgreSQL unaccent extension and adds SECURITY INVOKER
-- RPC search_people_advanced() handling Vietnamese diacritics and đ/Đ.
-- SECURITY INVOKER ensures all RLS policies (privacy_level, MFA,
-- suspension) are strictly respected.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION public.search_people_advanced(
  search_term text,
  ignore_acc boolean DEFAULT true
)
RETURNS SETOF public.people
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
DECLARE
  normalized_term text;
BEGIN
  IF search_term IS NULL OR length(trim(search_term)) = 0 THEN
    RETURN;
  END IF;

  IF ignore_acc THEN
    normalized_term := unaccent(replace(lower(search_term), 'đ', 'd'));
    RETURN QUERY
      SELECT *
      FROM public.people
      WHERE unaccent(replace(lower(display_name), 'đ', 'd'))
            ILIKE '%' || normalized_term || '%'
      ORDER BY display_name ASC
      LIMIT 20;
  ELSE
    RETURN QUERY
      SELECT *
      FROM public.people
      WHERE display_name ILIKE '%' || search_term || '%'
      ORDER BY display_name ASC
      LIMIT 20;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.search_people_advanced(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_people_advanced(text, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
