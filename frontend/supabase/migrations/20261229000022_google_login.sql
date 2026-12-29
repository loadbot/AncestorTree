-- ============================================================
-- Migration: Google OAuth Login Option
-- Adds "google" to clan_settings.login_config->'methods' without
-- removing existing email/password or email OTP methods.
-- Note: Google provider credentials must also be configured in
-- Supabase Dashboard -> Authentication -> Providers -> Google.
-- ============================================================

UPDATE public.clan_settings
SET
  login_config = jsonb_set(
    login_config,
    '{methods}',
    COALESCE(login_config -> 'methods', '["email_password","email_otp"]'::jsonb) || '["google"]'::jsonb
  ),
  updated_at = now()
WHERE jsonb_typeof(login_config -> 'methods') = 'array'
  AND NOT (login_config -> 'methods' @> '["google"]'::jsonb);

ALTER TABLE public.clan_settings
  ALTER COLUMN login_config
  SET DEFAULT '{"methods":["email_password","email_otp","google"],"otp_expiry_minutes":15}';

NOTIFY pgrst, 'reload schema';
