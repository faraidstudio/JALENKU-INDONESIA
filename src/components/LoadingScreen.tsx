import React from 'react';
import { StoreLogo } from './StoreLogo';

interface LoadingScreenProps {
  visible: boolean;
  logoUrl?: string;
  appName?: string;
}

export function LoadingScreen({ visible, logoUrl, appName }: LoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat JALENKU INDONESIA"
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center bg-gradient-to-br from-[#020B2B] via-[#041954] to-[#033EDD] text-white transition-all duration-500 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none scale-[1.01]'
      }`}
    >
      {/* Architectural ambient backdrop rings */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full border border-white/10 bg-blue-400/10 blur-2xl" />
        <div className="absolute -bottom-28 -right-24 w-[28rem] h-[28rem] rounded-full border border-orange-400/20 bg-[#F97316]/15 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(rgba(147,197,253,0.12)_1px,transparent_1px)] bg-[length:28px_28px] opacity-50" />
      </div>

      {/* Centered Brand Showcase */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 max-w-sm w-full">
        <div className="relative p-4 rounded-2xl bg-[#033EDD]/90 border border-orange-300/40 shadow-2xl shadow-blue-950/60">
          <div
            aria-hidden="true"
            className="absolute -inset-2 rounded-3xl border border-orange-400/30 pointer-events-none"
          />
          <StoreLogo src={logoUrl} alt={appName || 'JALENKU INDONESIA'} size="lg" className="!w-16 !h-16" />
        </div>

        <h1 className="mt-6 text-xl sm:text-2xl font-extrabold tracking-tight font-display text-white">
          {appName || 'JALENKU INDONESIA'}
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-blue-100/85">
          Pusat Produk Digital Terpercaya · Konfirmasi Admin Cepat
        </p>

        {/* Smooth Sweep Progress Bar */}
        <div className="mt-7 w-56 sm:w-64 h-1.5 rounded-full bg-white/15 overflow-hidden border border-white/10">
          <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#38BDF8] via-white to-[#F97316] animate-loading-sweep" />
        </div>

        <span className="mt-3 text-[11px] font-medium tracking-wider uppercase text-blue-200/75">
          Menyiapkan Marketplace...
        </span>
      </div>
    </div>
  );
}
