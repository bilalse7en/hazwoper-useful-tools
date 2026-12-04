import { describe, it, expect } from 'vitest';
import {
  HUMAN_COOKIE_NAME,
  createChallengeToken,
  verifyChallengeToken,
  createVerifiedSessionToken,
  verifySessionToken,
  isHumanVerifiedRequest,
} from '@/lib/video-shorts/human-verification';
import { GET, POST } from '@/app/api/video-shorts/verify-human/route';

describe('All Useful Tools Human Verification Gate', () => {
  it('creates and verifies signed challenge tokens', () => {
    const token = createChallengeToken();
    expect(verifyChallengeToken(token)).toBe(true);
    expect(verifyChallengeToken(`${token}tampered`)).toBe(false);
    expect(verifyChallengeToken('invalid-token')).toBe(false);
  });

  it('creates and verifies signed human session tokens', () => {
    const session = createVerifiedSessionToken();
    expect(verifySessionToken(session)).toBe(true);
    expect(verifySessionToken(`${session}x`)).toBe(false);
  });

  it('enforces signed cookie when forceCheck=true', () => {
    const unverifiedReq = new Request('http://localhost:3000/api/test');
    expect(isHumanVerifiedRequest(unverifiedReq, { forceCheck: true })).toBe(
      false
    );

    const validToken = createVerifiedSessionToken();
    const verifiedReq = new Request('http://localhost:3000/api/test', {
      headers: {
        cookie: `${HUMAN_COOKIE_NAME}=${encodeURIComponent(validToken)}`,
      },
    });
    expect(isHumanVerifiedRequest(verifiedReq, { forceCheck: true })).toBe(
      true
    );
  });

  it('GET and POST /api/video-shorts/verify-human issue and validate challenge', async () => {
    const getReq = new Request(
      'http://localhost:3000/api/video-shorts/verify-human'
    );
    const getRes = await GET(getReq);
    const getData = await getRes.json();

    expect(getRes.status).toBe(200);
    expect(getData.verified).toBe(false);
    expect(getData.challengeToken).toBeTruthy();

    const postReq = new Request(
      'http://localhost:3000/api/video-shorts/verify-human',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: getData.challengeToken,
          interacted: true,
        }),
      }
    );
    const postRes = await POST(postReq);
    const postData = await postRes.json();

    expect(postRes.status).toBe(200);
    expect(postData.success).toBe(true);
    expect(postData.verified).toBe(true);
    const setCookie = postRes.headers.get('set-cookie') || '';
    expect(setCookie).toContain(HUMAN_COOKIE_NAME);
  });
});
