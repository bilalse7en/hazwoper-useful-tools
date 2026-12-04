import { Inter, Orbitron } from 'next/font/google';
import Script from 'next/script';
import { ThemeProvider } from '@/components/theme-provider';
import { DelayedScriptLoader } from '@/components/delayed-script-loader';
import { ClientOverlays } from '@/components/client-overlays';
import './globals.css';

import { GlobalHeader } from '@/components/global-header';
import { Footer } from '@/components/footer';
import { AuthProvider } from '@/components/auth-provider';
import { ChatProvider } from '@/components/chat-provider';
import { SITE_CONFIG, getSiteUrl } from '@/lib/site-config';
import { organizationSchema } from '@/lib/seo';

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
  preload: true,
});

const orbitron = Orbitron({
  variable: '--font-orbitron',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  display: 'swap',
  preload: true,
});

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
};

export const metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: `All Useful Tools - Free Online PDF Editor, Video Compressor, Image Converter & 20+ Productivity Tools`,
    template: `%s | All Useful Tools`,
  },
  description:
    'All Useful Tools is your all-in-one free online tool suite. PDF Editor, Word to HTML Converter, Video Compressor, Image Converter, Audio Editor, OCR, AI Assistant & 20+ browser-based tools. No signup, 100% private, works offline.',
  keywords: [
    'all useful tools',
    'free online tools',
    'useful tools',
    'online tools',
    'page by page tools',
    'productivity tools',
    'pdf editor online free',
    'word to html converter',
    'video compressor online',
    'image converter',
    'audio converter',
    'audio editor online',
    'video to gif converter',
    'ocr online free',
    'background remover',
    'watermark remover',
    'ai assistant',
    'document extractor',
    'html cleaner',
    'free online tool suite',
    'browser based tools',
    'no signup tools',
  ],
  authors: [{ name: 'All Useful Tools', url: getSiteUrl() }],
  creator: 'All Useful Tools',
  publisher: 'All Useful Tools',
  category: 'Technology',
  classification: 'Online Tools & Productivity',
  other: {
    'google-adsense-account': 'ca-pub-9874465109252768',
    'revisit-after': '3 days',
    rating: 'General',
  },
  verification: {
    google:
      process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ||
      'fB1i6gJpQ2H6_google_verification_token',
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="google-adsense-account" content="ca-pub-9874465109252768" />
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self'; media-src 'self' blob: data: https:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://adservice.google.com https://www.googletagservices.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.adtrafficquality.google https://js.puter.com https://*.google.com https://*.gstatic.com https://vercel.live https://*.vercel.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://tagmanager.google.com; img-src 'self' data: https: blob:; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://challenges.cloudflare.com https://*.supabase.co wss://*.supabase.co https://api.puter.com wss://api.puter.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.google-analytics.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.adtrafficquality.google https://*.vercel.com https://*.vercel.live; frame-src 'self' https://challenges.cloudflare.com https://*.google.com https://*.doubleclick.net https://*.googlesyndication.com https://*.adtrafficquality.google https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.youtube.com https://*.youtube-nocookie.com https://www.youtube.com https://www.youtube-nocookie.com https://vercel.live; object-src 'none'; upgrade-insecure-requests;"
        />
        <script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9874465109252768"
          crossOrigin="anonymous"
        />
        <link
          rel="preconnect"
          href="https://gyglsbmpxopaoeljoofp.supabase.co"
          crossOrigin="anonymous"
        />
        <link rel="preconnect" href="https://pagead2.googlesyndication.com" />
        <link
          rel="dns-prefetch"
          href="https://gyglsbmpxopaoeljoofp.supabase.co"
        />
        <link rel="dns-prefetch" href="https://js.puter.com" />
        <link rel="dns-prefetch" href="https://pagead2.googlesyndication.com" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/hazwoper-logo.png" />
      </head>
      <body
        className={`${inter.variable} ${orbitron.variable} font-sans antialiased`}
        suppressHydrationWarning
      >
        <Script
          id="organization-json-ld"
          type="application/ld+json"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationSchema),
          }}
        />
        <Script
          id="google-consent"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
							window.dataLayer = window.dataLayer || [];
							function gtag(){dataLayer.push(arguments);}
							
							// Default consent mode - granted for advertising & analytics by default
							gtag('consent', 'default', {
								'ad_storage': 'granted',
								'ad_user_data': 'granted',
								'ad_personalization': 'granted',
								'analytics_storage': 'granted'
							});
						`,
          }}
        />

        {process.env.NODE_ENV === 'production' && <DelayedScriptLoader />}

        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem={true}
          themes={['light', 'dark', 'nebula']}
          storageKey="all-useful-tools-theme"
        >
          <AuthProvider>
            <ChatProvider>
              <div className="flex flex-col min-h-screen relative">
                <GlobalHeader />
                <main className="flex-1">{children}</main>
                <Footer />
              </div>
              <ClientOverlays />
            </ChatProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
