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
              <SidebarNav />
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

import { WalletStatus } from '@/components/WalletConnect';
import { SidebarNav } from '@/components/SidebarNav';
