/**
 * @project AncestorTree
 * @file src/components/auth/google-sign-in-button.tsx
 * @description Google Identity Services button using `supabase.auth.signInWithIdToken()`
 *              with SHA-256 nonce verification so the Google consent prompt displays
 *              the app's own domain on Supabase Free tier. Falls back to OAuth redirect
 *              if `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is unset or the GIS script is blocked.
 * @version 1.0.0
 * @updated 2026-12-29
 */

'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useTheme } from 'next-themes';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { generateGoogleNoncePair } from '@/lib/google-nonce';

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || '';
const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  nonce?: string;
  ux_mode?: 'popup' | 'redirect';
  use_fedcm_for_prompt?: boolean;
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
}

interface GsiButtonConfiguration {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  locale?: string;
  width?: number;
}

interface GoogleAccountsId {
  initialize: (config: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GsiButtonConfiguration) => void;
}

interface GoogleWindow extends Window {
  google?: {
    accounts?: {
      id?: GoogleAccountsId;
    };
  };
}

function getGoogleIdApi(): GoogleAccountsId | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as GoogleWindow).google?.accounts?.id;
}

function loadGsiScript(): Promise<void> {
  if (getGoogleIdApi()) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GSI_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (getGoogleIdApi()) {
        resolve();
        return;
      }
      const onLoad = () => resolve();
      const onError = () => reject(new Error('Failed to load Google Identity Services script'));
      existing.addEventListener('load', onLoad, { once: true });
      existing.addEventListener('error', onError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services script'));
    document.head.appendChild(script);
  });
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 mr-2 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

interface GoogleSignInButtonProps {
  nextPath: string;
  onAuthenticated: () => Promise<void>;
}

export function GoogleSignInButton({
  nextPath,
  onAuthenticated,
}: GoogleSignInButtonProps) {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const rawNonceRef = useRef<string | null>(null);
  const onAuthenticatedRef = useRef(onAuthenticated);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [attemptKey, setAttemptKey] = useState(0);

  useEffect(() => {
    onAuthenticatedRef.current = onAuthenticated;
  }, [onAuthenticated]);

  const handleCredentialResponse = useCallback(async (response: GoogleCredentialResponse) => {
    const token = response.credential;
    const rawNonce = rawNonceRef.current;
    if (!token || !rawNonce) {
      toast.error('Không nhận được mã xác thực từ Google. Vui lòng thử lại.');
      setAttemptKey((k) => k + 1);
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token,
        nonce: rawNonce,
      });
      if (error) {
        toast.error(error.message || 'Đăng nhập Google không thành công.');
        setAttemptKey((k) => k + 1);
        return;
      }
      await onAuthenticatedRef.current();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
      setAttemptKey((k) => k + 1);
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || scriptFailed) return;

    let cancelled = false;

    (async () => {
      try {
        await loadGsiScript();
        const api = getGoogleIdApi();
        const container = containerRef.current;
        if (cancelled || !api || !container) return;

        const { rawNonce, hashedNonce } = await generateGoogleNoncePair();
        if (cancelled) return;
        rawNonceRef.current = rawNonce;

        api.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleCredentialResponse,
          nonce: hashedNonce,
          ux_mode: 'popup',
          use_fedcm_for_prompt: true,
        });

        const width = Math.min(Math.max(container.clientWidth || 360, 240), 400);
        container.replaceChildren();
        api.renderButton(container, {
          type: 'standard',
          theme: resolvedTheme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          locale: 'vi',
          width,
        });
      } catch {
        if (!cancelled) {
          setScriptFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [resolvedTheme, scriptFailed, attemptKey, handleCredentialResponse]);

  const handleFallbackOAuth = async () => {
    setIsOAuthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (error) {
        toast.error(error.message || 'Không thể khởi tạo đăng nhập Google.');
        setIsOAuthLoading(false);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
      setIsOAuthLoading(false);
    }
  };

  if (!GOOGLE_CLIENT_ID || scriptFailed) {
    return (
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={handleFallbackOAuth}
        disabled={isOAuthLoading}
      >
        {isOAuthLoading ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <GoogleIcon />
        )}
        Tiếp tục với Google
      </Button>
    );
  }

  return (
    <div className="w-full">
      {isSubmitting && (
        <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang xác thực với Google...
        </div>
      )}
      <div
        ref={containerRef}
        className={`flex w-full justify-center min-h-[40px] ${isSubmitting ? 'hidden' : ''}`}
      />
    </div>
  );
}
