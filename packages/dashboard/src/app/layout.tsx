import type { Metadata } from 'next';
// import './globals.css'; // Phase 6: Enable when Tailwind is configured

export const metadata: Metadata = {
  title: 'CodeMind',
  description: 'Autonomous Memory Agent for Codebases',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
