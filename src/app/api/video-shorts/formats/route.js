import { NextResponse } from 'next/server';
import {
  isValidYouTubeUrl,
  extractYouTubeId,
  getYouTubeMetadata,
} from '@/lib/video-shorts/source-parser';
import { getYouTubeAvailableFormats } from '@/lib/video-shorts/youtube-downloader';
import { isHumanVerifiedRequest } from '@/lib/video-shorts/human-verification';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

async function handleFormatsLookup(url) {
  if (!url || !isValidYouTubeUrl(url)) {
    return NextResponse.json(
      {
        error:
          'Invalid YouTube URL. Please paste a valid YouTube watch or Shorts link.',
      },
      { status: 400 }
    );
  }

  const videoId = extractYouTubeId(url);
  const [metadata, formats] = await Promise.all([
    getYouTubeMetadata(url).catch(() => ({
      id: videoId,
      title: `YouTube Video (${videoId})`,
      author: 'YouTube Creator',
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      thumbnailMaxRes: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    })),
    getYouTubeAvailableFormats(url),
  ]);

  return NextResponse.json({
    success: true,
    videoId,
    metadata: {
      ...metadata,
      title: formats?.title || metadata.title,
      author: formats?.author || metadata.author,
      duration: formats?.duration || metadata.duration || null,
      thumbnailUrl: formats?.thumbnailUrl || metadata.thumbnailUrl,
    },
    formats,
  });
}

export async function POST(request) {
  try {
    if (!isHumanVerifiedRequest(request)) {
      return NextResponse.json(
        {
          error: 'Please verify you are human before inspecting YouTube links.',
          code: 'HUMAN_VERIFICATION_REQUIRED',
        },
        { status: 403 }
      );
    }
    const body = await request.json();
    const url = body.url || body.youtubeUrl;
    return await handleFormatsLookup(url);
  } catch (err) {
    return NextResponse.json(
      { error: err.message || 'Failed to inspect YouTube link.' },
      { status: 500 }
    );
  }
}

export async function GET(request) {
  try {
    if (!isHumanVerifiedRequest(request)) {
      return NextResponse.json(
        {
          error: 'Please verify you are human before inspecting YouTube links.',
          code: 'HUMAN_VERIFICATION_REQUIRED',
        },
        { status: 403 }
      );
    }
    const { searchParams } = new URL(request.url);
    const url = searchParams.get('url');
    return await handleFormatsLookup(url);
  } catch (err) {
    return NextResponse.json(
      { error: err.message || 'Failed to inspect YouTube link.' },
      { status: 500 }
    );
  }
}
