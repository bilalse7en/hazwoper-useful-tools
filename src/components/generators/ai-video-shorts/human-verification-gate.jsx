'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { ShieldCheck, Loader2, CheckCircle2, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export function HumanVerificationGate({ onVerifiedChange }) {
  const [status, setStatus] = useState('checking'); // 'checking' | 'unverified' | 'verifying' | 'verified' | 'error'
  const [mode, setMode] = useState('all-useful-tools'); // 'turnstile' | 'all-useful-tools'
  const [siteKey, setSiteKey] = useState(null);
  const [challengeToken, setChallengeToken] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const turnstileContainerRef = useRef(null);
  const widgetIdRef = useRef(null);

  const notifyVerified = useCallback(
    (isVer) => {
      if (typeof onVerifiedChange === 'function') {
        onVerifiedChange(isVer);
      }
    },
    [onVerifiedChange]
  );

  const fetchVerificationStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/video-shorts/verify-human', {
        cache: 'no-store',
      });
      const data = await res.json();
      if (data.verified) {
        setStatus('verified');
        notifyVerified(true);
      } else {
        setMode(data.mode || 'all-useful-tools');
        setSiteKey(data.siteKey || null);
        setChallengeToken(data.challengeToken || null);
        setStatus('unverified');
        notifyVerified(false);
      }
    } catch {
      setStatus('unverified');
      notifyVerified(false);
    }
  }, [notifyVerified]);

  useEffect(() => {
    fetchVerificationStatus();
  }, [fetchVerificationStatus]);

  const submitVerification = useCallback(
    async (payload) => {
      setStatus('verifying');
      setErrorMsg('');
      try {
        const res = await fetch('/api/video-shorts/verify-human', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.verified) {
          throw new Error(data.error || 'Verification failed. Please retry.');
        }
        setStatus('verified');
        notifyVerified(true);
      } catch (err) {
        setErrorMsg(err.message || 'Verification failed.');
        setStatus('unverified');
        notifyVerified(false);
        fetchVerificationStatus();
      }
    },
    [notifyVerified, fetchVerificationStatus]
  );

  // Load & render Cloudflare Turnstile when Turnstile keys are configured
  useEffect(() => {
    if (
      status !== 'unverified' ||
      mode !== 'turnstile' ||
      !siteKey ||
      !turnstileContainerRef.current
    ) {
      return;
    }

    const renderWidget = () => {
      if (!window.turnstile || !turnstileContainerRef.current) return;
      if (widgetIdRef.current !== null) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch (_) {}
      }
      widgetIdRef.current = window.turnstile.render(
        turnstileContainerRef.current,
        {
          sitekey: siteKey,
          theme: 'auto',
          callback: (token) => {
            submitVerification({ turnstileToken: token });
          },
          'error-callback': () => {
            setErrorMsg('Security check encountered an error. Please retry.');
          },
          'expired-callback': () => {
            setStatus('unverified');
            notifyVerified(false);
          },
        }
      );
    };

    if (window.turnstile) {
      renderWidget();
      return;
    }

    const existingScript = document.getElementById('cf-turnstile-script');
    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'cf-turnstile-script';
      script.src =
        'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener('load', renderWidget);
      return () => existingScript.removeEventListener('load', renderWidget);
    }
  }, [status, mode, siteKey, submitVerification, notifyVerified]);

  if (status === 'checking') {
    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-muted/40 border border-border/60 text-xs text-muted-foreground">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
        <span>Checking All Useful Tools human verification...</span>
      </div>
    );
  }

  if (status === 'verified') {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-bold text-emerald-500">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>Verified Human • All Useful Tools Security</span>
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-2xl border border-primary/30 bg-background/90 shadow-sm space-y-2.5 animate-in fade-in">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-foreground">
              Verify you are human
            </div>
            <div className="text-[11px] text-muted-foreground">
              All Useful Tools bot protection • Required before downloading
              YouTube links
            </div>
          </div>
        </div>

        {mode === 'all-useful-tools' && (
          <button
            type="button"
            disabled={status === 'verifying'}
            onClick={() =>
              submitVerification({
                challengeToken,
                interacted: true,
              })
            }
            className={cn(
              'flex items-center gap-2.5 px-4 py-2.5 rounded-xl border-2 text-xs font-bold transition-all cursor-pointer shadow-xs',
              status === 'verifying'
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border hover:border-primary bg-card text-foreground hover:bg-primary/5'
            )}
          >
            {status === 'verifying' ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            ) : (
              <span className="w-4 h-4 rounded border-2 border-primary/70 inline-block bg-background" />
            )}
            <span>
              {status === 'verifying'
                ? 'Verifying...'
                : 'I am human (Click to Verify)'}
            </span>
          </button>
        )}
      </div>

      {mode === 'turnstile' && (
        <div ref={turnstileContainerRef} className="pt-1" />
      )}

      {errorMsg && (
        <div className="flex items-center gap-1.5 text-[11px] text-destructive font-medium">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
