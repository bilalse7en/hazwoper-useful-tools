import { NextResponse } from 'next/server';
import {
  HUMAN_COOKIE_NAME,
  isTurnstileConfigured,
  createChallengeToken,
  verifyChallengeToken,
  createVerifiedSessionToken,
  verifyTurnstileWithCloudflare,
  isHumanVerifiedRequest,
} from '@/lib/video-shorts/human-verification';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const verified = isHumanVerifiedRequest(request, { forceCheck: true });
  const turnstileActive = isTurnstileConfigured();

  return NextResponse.json({
    success: true,
    verified,
    mode: turnstileActive ? 'turnstile' : 'all-useful-tools',
    siteKey: turnstileActive
      ? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
      : null,
    challengeToken: verified ? null : createChallengeToken(),
  });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { turnstileToken, challengeToken, interacted } = body || {};

    if (isTurnstileConfigured()) {
      if (!turnstileToken) {
        return NextResponse.json(
          { error: 'Please complete the human verification challenge.' },
          { status: 400 }
        );
      }

      const forwardedFor = request.headers.get('x-forwarded-for') || '';
      const remoteIp = forwardedFor.split(',')[0]?.trim() || null;
      const check = await verifyTurnstileWithCloudflare(
        turnstileToken,
        remoteIp
      );

      if (!check.success) {
        return NextResponse.json(
          {
            error:
              'Human verification failed. Please retry the security check.',
            details: check.error,
          },
          { status: 403 }
        );
      }
    } else {
      if (!interacted || !verifyChallengeToken(challengeToken)) {
        return NextResponse.json(
          { error: 'Invalid or expired verification check. Please try again.' },
          { status: 403 }
        );
      }
    }

    const sessionToken = createVerifiedSessionToken();
    const response = NextResponse.json({
      success: true,
      verified: true,
    });

    response.cookies.set(HUMAN_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 12 * 60 * 60, // 12 hours
    });

    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err.message || 'Human verification error.' },
      { status: 500 }
    );
  }
}
