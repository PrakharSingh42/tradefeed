import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TradeFeed · Live Trading Screen',
  description: 'Real-time simulated crypto market with adaptive live-chart delivery',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b0c0d' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* set the saved theme before first paint to avoid a dark->light flash */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=JSON.parse(localStorage.getItem('tradefeed.prefs.v1')||'{}').theme;if(t==='light')document.documentElement.dataset.theme='light'}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
