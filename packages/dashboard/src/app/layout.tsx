import type { Metadata } from 'next';
import './globals.css';
import '@mysten/dapp-kit/dist/index.css';
import { SuiProvider } from '@/lib/sui-provider';

export const metadata: Metadata = {
  title: 'CodeMind',
  description: 'Autonomous Memory Agent for Codebases',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-900 text-slate-100">
        <SuiProvider>
          <div className="flex min-h-screen">
            {/* Sidebar */}
            <aside className="w-56 border-r border-slate-700 bg-slate-800 flex flex-col">
              <div className="px-4 py-5 border-b border-slate-700">
                <span className="text-lg font-bold text-indigo-400">CodeMind</span>
              </div>
              <nav className="flex-1 px-2 py-4 space-y-1 text-sm">
                <a href="/" className="flex items-center gap-2 px-3 py-2 rounded hover:bg-slate-700">
                  Projects
                </a>
                <a href="/settings" className="flex items-center gap-2 px-3 py-2 rounded hover:bg-slate-700">
                  Settings
                </a>
              </nav>
              <div className="px-4 py-3 border-t border-slate-700 text-xs text-slate-400">
                <a href="/auth" className="hover:text-slate-200">Sign in / Switch wallet</a>
              </div>
            </aside>

            {/* Main */}
            <main className="flex-1 flex flex-col">
              <header className="h-14 border-b border-slate-700 flex items-center justify-end px-6">
                <WalletStatus />
              </header>
              <div className="flex-1 p-6">{children}</div>
            </main>
          </div>
        </SuiProvider>
      </body>
    </html>
  );
}

// Inline client component for wallet status in header
import { WalletStatus } from '@/components/WalletConnect';
