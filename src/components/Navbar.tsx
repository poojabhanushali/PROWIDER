import { LogIn, LogOut, Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

export type AppView = 'landing' | 'provider' | 'admin' | 'test-tools';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView, hash?: string) => void;
}

const SECTION_LINKS = [
  { label: 'Features', hash: '#features' },
  { label: 'How It Works', hash: '#how-it-works' },
  { label: 'Allocation Rules', hash: '#allocation-rules' },
  { label: 'Roles', hash: '#roles' },
];

export function Navbar({ activeView, onNavigate }: NavbarProps) {
  const { user, isAdmin, signingIn, signInWithGoogle, signOutUser } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  function handleNavClick(view: AppView, hash?: string) {
    setMenuOpen(false);
    onNavigate(view, hash);
  }

  return (
    <header className="sticky top-0 z-40 w-full bg-[#FFFFFF] border-b border-[#E7E9EF]">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            handleNavClick('landing', '#top');
          }}
          className="font-display text-lg font-bold tracking-[0.05em] text-[#17191F] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5558E8]"
        >
          PROWIDER
        </a>

        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-6">
          {activeView === 'landing' &&
            SECTION_LINKS.map((link) => (
              <a
                key={link.hash}
                href={link.hash}
                onClick={(event) => {
                  event.preventDefault();
                  handleNavClick('landing', link.hash);
                }}
                className="text-[13px] font-medium text-[#687386] hover:text-[#17191F] hover:underline underline-offset-4 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5558E8]"
              >
                {link.label}
              </a>
            ))}
          <a
            href="/provider"
            onClick={(event) => {
              event.preventDefault();
              handleNavClick('provider');
            }}
            className={`text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5558E8] ${
              activeView === 'provider'
                ? 'text-[#17191F] font-semibold underline underline-offset-4'
                : 'text-[#687386] hover:text-[#17191F] hover:underline underline-offset-4'
            }`}
          >
            Provider
          </a>
          <a
            href="/admin"
            onClick={(event) => {
              event.preventDefault();
              handleNavClick('admin');
            }}
            className={`text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5558E8] ${
              activeView === 'admin' || activeView === 'test-tools'
                ? 'text-[#17191F] font-semibold underline underline-offset-4'
                : 'text-[#687386] hover:text-[#17191F] hover:underline underline-offset-4'
            }`}
          >
            Admin
          </a>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[#17191F] px-3 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
              title={user.email ?? undefined}
            >
              <LogOut className="w-3.5 h-3.5 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
              <span>{isAdmin ? 'Sign out (Admin)' : 'Sign out'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-[#17191F] px-3 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
            >
              <LogIn className="w-3.5 h-3.5 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
              <span>{signingIn ? 'Signing in...' : 'Sign in'}</span>
            </button>
          )}

          <a
            href="/#request-service"
            onClick={(event) => {
              event.preventDefault();
              handleNavClick('landing', '#request-service');
            }}
            className="hidden sm:inline-flex items-center justify-center h-9 rounded-md bg-[#5558E8] hover:bg-[#4548CF] active:bg-[#3B3EB8] text-[#FFFFFF] px-4 text-[13px] font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
          >
            Request Service
          </a>

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-md border border-[#E7E9EF] bg-[#FFFFFF] text-[#17191F] text-base hover:bg-[#F1F3F7] transition-colors duration-150 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5558E8]"
          >
            {menuOpen ? (
              <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav"
          aria-label="Mobile navigation"
          className="lg:hidden border-t border-[#E7E9EF] bg-[#FFFFFF] px-4 py-3"
        >
          <div className="flex flex-col">
            {SECTION_LINKS.map((link) => (
              <a
                key={link.hash}
                href={link.hash}
                onClick={(event) => {
                  event.preventDefault();
                  handleNavClick('landing', link.hash);
                }}
                className="flex items-center min-h-[44px] text-sm font-medium text-[#17191F] hover:text-[#5558E8] border-b border-[#F1F3F7] transition-colors duration-150"
              >
                {link.label}
              </a>
            ))}
            <a
              href="/provider"
              onClick={(event) => {
                event.preventDefault();
                handleNavClick('provider');
              }}
              className="flex items-center min-h-[44px] text-sm font-medium text-[#17191F] hover:text-[#5558E8] border-b border-[#F1F3F7] transition-colors duration-150"
            >
              Provider Portal
            </a>
            <a
              href="/admin"
              onClick={(event) => {
                event.preventDefault();
                handleNavClick('admin');
              }}
              className="flex items-center min-h-[44px] text-sm font-medium text-[#17191F] hover:text-[#5558E8] border-b border-[#F1F3F7] transition-colors duration-150"
            >
              Admin Console
            </a>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void signOutUser();
                }}
                className="flex items-center justify-center gap-2 mt-3 min-h-[44px] rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-sm font-medium text-[#17191F]"
              >
                <LogOut className="w-4 h-4 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => {
                  setMenuOpen(false);
                  void signInWithGoogle();
                }}
                className="flex items-center justify-center gap-2 mt-3 min-h-[44px] rounded-md border border-[#E7E9EF] bg-[#FFFFFF] hover:bg-[#F1F3F7] text-sm font-medium text-[#17191F] disabled:opacity-60"
              >
                <LogIn className="w-4 h-4 text-[#687386]" strokeWidth={1.75} aria-hidden="true" />
                <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            )}
            <a
              href="/#request-service"
              onClick={(event) => {
                event.preventDefault();
                handleNavClick('landing', '#request-service');
              }}
              className="mt-2.5 inline-flex items-center justify-center min-h-[44px] rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-[#FFFFFF] px-4 text-sm font-semibold transition-colors duration-150"
            >
              Request Service
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
