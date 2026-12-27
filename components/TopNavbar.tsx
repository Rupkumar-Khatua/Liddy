import React, { useState } from 'react';
import { useFinMind } from '../context/FinMindContext';
import { WindowId } from '../types';

interface TopNavbarProps {
  onNavigateWindow: (windowId: WindowId) => void;
  scrollProgressBarRef?: React.RefObject<HTMLDivElement | null>;
}

const PRIMARY_NAV_LINKS: Array<{ id: WindowId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'markets', label: 'Markets' },
  { id: 'vision', label: 'Studio' },
  { id: 'pricing', label: 'Pricing' },
];

export const TopNavbar: React.FC<TopNavbarProps> = ({
  onNavigateWindow,
  scrollProgressBarRef,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { themeMode, setThemeMode, currentUser, openAuthModal } = useFinMind();

  const toggleTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    setThemeMode(themeMode === 'dark' ? 'light' : 'dark', e);
  };

  const handleNavigate = (id: WindowId) => {
    setIsMobileMenuOpen(false);
    onNavigateWindow(id);
  };

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-40 w-full bg-[#F7F7F5]/92 dark:bg-[#09090B]/92 backdrop-blur-md border-b border-neutral-200/90 dark:border-white/10 transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Liddy geometric mark + clean wordmark */}
          <button
            type="button"
            onClick={() => {
              handleNavigate('home');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className="inline-flex items-center gap-2.5 text-lg font-display font-bold tracking-[-0.03em] text-neutral-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded-md"
            aria-label="Liddy Home"
          >
            <span className="w-7 h-7 rounded-lg bg-neutral-950 dark:bg-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
              <svg
                className="w-4 h-4"
                viewBox="0 0 32 32"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M6 5C6 4.44772 6.44772 4 7 4H12C12.5523 4 13 4.44772 13 5V22H24C24.5523 22 25 22.4477 25 23V27C25 27.5523 24.5523 28 24 28H7C6.44772 28 6 27.5523 6 27V5Z"
                  className="fill-white dark:fill-neutral-950"
                />
                <path
                  d="M13 14L22 5C22.3905 4.60948 23.0237 4.60948 23.4142 5L26 7.58579C26.3905 7.97631 26.3905 8.60948 26 9L18 17H13V14Z"
                  fill="#1D4ED8"
                />
                <circle cx="24.5" cy="14.5" r="2.2" fill="#60A5FA" />
              </svg>
            </span>
            <span>Liddy</span>
          </button>

          {/* Zone 2: 5 concise single-line text links */}
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-7">
            {PRIMARY_NAV_LINKS.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => handleNavigate(link.id)}
                className="relative py-1 text-[13px] font-medium text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer after:content-[''] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[1px] after:bg-neutral-950 dark:after:bg-white after:origin-left after:scale-x-0 hover:after:scale-x-100 after:transition-transform after:duration-200"
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Theme switch + single primary action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              title={`Switch to ${themeMode === 'dark' ? 'Light' : 'Dark'} Mode`}
              aria-label={`Switch to ${themeMode === 'dark' ? 'Light' : 'Dark'} Mode`}
            >
              {themeMode === 'dark' ? (
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="4.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
                </svg>
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('overview')}
              className="px-4 py-2 rounded-lg bg-neutral-950 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-950 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              Open Workspace
            </button>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg border border-neutral-300 dark:border-white/15 text-neutral-800 dark:text-neutral-200 cursor-pointer shrink-0"
              aria-label="Toggle Menu"
              aria-expanded={isMobileMenuOpen}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                {isMobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Hairline 1px scroll progress indicator */}
        {scrollProgressBarRef && (
          <div className="h-[1px] w-full bg-transparent overflow-hidden" aria-hidden="true">
            <div
              ref={scrollProgressBarRef}
              className="h-full w-full bg-[#1D4ED8] dark:bg-[#60A5FA] origin-left"
              style={{ transform: 'scaleX(0)', willChange: 'transform' }}
            />
          </div>
        )}

        {/* Mobile Menu Drawer */}
        {isMobileMenuOpen && (
          <div className="lg:hidden border-t border-neutral-200 dark:border-white/10 bg-[#F7F7F5] dark:bg-[#09090B] px-4 py-4 space-y-3">
            <div className="divide-y divide-neutral-200 dark:divide-white/10 border-b border-neutral-200 dark:border-white/10">
              {(
                [
                  { id: 'overview', label: 'Daily Overview' },
                  { id: 'expenses', label: 'Personal Expenses' },
                  { id: 'invoices', label: 'Invoices & Bill OCR' },
                  { id: 'markets', label: 'News & Markets' },
                  { id: 'agent', label: 'AI & Voice Guide' },
                  { id: 'vision', label: 'Vision Studio' },
                  { id: 'pricing', label: 'Pricing' },
                ] as Array<{ id: WindowId; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className="w-full py-3 text-left text-sm font-medium text-neutral-800 dark:text-neutral-200 cursor-pointer flex items-center justify-between"
                >
                  <span>{item.label}</span>
                  <span aria-hidden="true" className="text-neutral-400">&rarr;</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleNavigate('settings')}
                className="flex-1 py-2.5 rounded-lg border border-neutral-300 dark:border-white/15 text-xs font-medium text-neutral-800 dark:text-neutral-200 cursor-pointer"
              >
                Settings
              </button>
              {!currentUser || currentUser.isGuest ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    openAuthModal('Sign In');
                  }}
                  className="flex-1 py-2.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
                >
                  Sign In
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleNavigate('profile')}
                  className="flex-1 py-2.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
                >
                  Account
                </button>
              )}
            </div>
          </div>
        )}
      </header>
      <div className="h-16 shrink-0" aria-hidden="true" />
    </>
  );
};

export default TopNavbar;
