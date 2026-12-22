/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { AuthProvider } from './components/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeaturesSection } from './components/FeaturesSection';
import { Footer } from './components/Footer';
import { HeroSection } from './components/HeroSection';
import { HowItWorksSection } from './components/HowItWorksSection';
import { Navbar, type AppView } from './components/Navbar';
import { ProviderPortal } from './components/ProviderPortal';
import { RequestServiceSection } from './components/RequestServiceSection';
import { RolesSection } from './components/RolesSection';
import type { ServiceId } from './data/platformData';

function viewFromPath(pathname: string): AppView {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/admin' || normalized === '/admin/dashboard') return 'admin';
  if (normalized === '/test-tools') return 'test-tools';
  if (normalized === '/provider' || normalized === '/provider/dashboard') return 'provider';
  return 'landing';
}

function pathFromView(view: AppView): string {
  switch (view) {
    case 'admin':
      return '/admin';
    case 'test-tools':
      return '/test-tools';
    case 'provider':
      return '/provider';
    default:
      return '/';
  }
}

export default function App() {
  const [selectedServiceId, setSelectedServiceId] = useState<ServiceId>('service-1');
  const [activeView, setActiveView] = useState<AppView>(() =>
    typeof window === 'undefined' ? 'landing' : viewFromPath(window.location.pathname)
  );

  useEffect(() => {
    function handlePopState() {
      setActiveView(viewFromPath(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function handleNavigate(view: AppView, hash?: string) {
    const targetPath = pathFromView(view);
    const nextUrl = hash ? `${targetPath}${hash}` : targetPath;
    if (window.location.pathname !== targetPath || (hash && window.location.hash !== hash)) {
      window.history.pushState({}, '', nextUrl);
    }
    setActiveView(view);

    if (view === 'landing' && hash) {
      window.requestAnimationFrame(() => {
        if (hash === '#top') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        const el = document.getElementById(hash.replace('#', ''));
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
      });
    } else {
      window.scrollTo({ top: 0 });
    }
  }

  function handleSelectService(serviceId: ServiceId) {
    setSelectedServiceId(serviceId);
    handleNavigate('landing', '#request-service');
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <div id="top" className="min-h-screen w-full bg-[#F7F8FA] text-[#17191F] flex flex-col">
          <Navbar activeView={activeView} onNavigate={handleNavigate} />
          <main className="flex-1 w-full">
            {activeView === 'landing' && (
              <>
                <HeroSection />
                <FeaturesSection onSelectService={handleSelectService} />
                <HowItWorksSection />
                <RolesSection />
                <RequestServiceSection
                  selectedServiceId={selectedServiceId}
                  onServiceChange={setSelectedServiceId}
                />
              </>
            )}
            {activeView === 'provider' && <ProviderPortal />}
            {activeView === 'admin' && <AdminConsole initialTab="overview" />}
            {activeView === 'test-tools' && <AdminConsole initialTab="test-tools" />}
          </main>
          <Footer />
        </div>
      </AuthProvider>
    </ErrorBoundary>
  );
}
