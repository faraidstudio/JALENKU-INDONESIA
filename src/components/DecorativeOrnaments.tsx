import React from 'react';

export function HeroOrnaments() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden"
    >
      {/* Subtle Architectural Blueprint Grid */}
      <svg className="absolute inset-0 w-full h-full opacity-[0.14]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="jalenku-hero-grid" width="44" height="44" patternUnits="userSpaceOnUse">
            <path d="M 44 0 L 0 0 0 44" fill="none" stroke="rgba(191,219,254,0.45)" strokeWidth="0.75" />
            <circle cx="0" cy="0" r="1.5" fill="rgba(249,115,22,0.72)" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#jalenku-hero-grid)" />
      </svg>

      {/* Orbital Rings Top-Right */}
      <svg
        viewBox="0 0 420 420"
        className="absolute -top-24 -right-20 w-[340px] sm:w-[440px] h-[340px] sm:h-[440px] text-blue-300/20"
        fill="none"
      >
        <circle cx="210" cy="210" r="190" stroke="currentColor" strokeWidth="1" strokeDasharray="6 8" />
        <circle cx="210" cy="210" r="142" stroke="currentColor" strokeWidth="1" />
        <circle cx="210" cy="210" r="95" stroke="rgba(249,115,22,0.45)" strokeWidth="1.4" strokeDasharray="3 7" />
      </svg>

      {/* Diagonal Light Beams & Corner Diamonds */}
      <div className="absolute -left-24 top-10 w-72 h-72 rounded-full bg-blue-400/15 blur-3xl" />
      <div className="absolute right-12 bottom-6 w-64 h-64 rounded-full bg-[#F97316]/15 blur-3xl" />
      <div className="hidden sm:block absolute left-10 bottom-16 opacity-75">
        <svg width="72" height="72" viewBox="0 0 72 72" fill="none">
          <path d="M36 4L41 31L68 36L41 41L36 68L31 41L4 36L31 31L36 4Z" fill="rgba(251,146,60,0.45)" />
          <circle cx="58" cy="14" r="2.5" fill="rgba(147,197,253,0.65)" />
          <circle cx="14" cy="56" r="2" fill="rgba(249,115,22,0.55)" />
        </svg>
      </div>
    </div>
  );
}

export function HeroBottomWave() {
  return (
    <div aria-hidden="true" className="pointer-events-none select-none w-full overflow-hidden leading-none -mt-px">
      <svg
        viewBox="0 0 1440 54"
        preserveAspectRatio="none"
        className="w-full h-7 sm:h-11 block"
      >
        <path
          d="M0,0 L1440,0 L1440,26 C1210,54 960,12 720,32 C480,50 240,16 0,38 Z"
          fill="#F97316"
          opacity="0.28"
        />
        <path
          d="M0,0 L1440,0 L1440,22 C1210,52 960,8 720,28 C480,48 240,12 0,34 Z"
          className="fill-[#0336C2] dark:fill-[#041954]"
          opacity="0.45"
        />
        <path
          d="M0,0 L1440,0 L1440,14 C1180,44 920,4 680,22 C430,40 190,6 0,24 Z"
          className="fill-[#041D68]"
          opacity="0.92"
        />
      </svg>
    </div>
  );
}

export function CatalogCornerOrnaments() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden"
    >
      {/* Top-right subtle geometric corner cluster */}
      <svg
        viewBox="0 0 220 220"
        className="absolute -top-6 -right-8 w-44 sm:w-56 h-44 sm:h-56 text-[#033EDD]/[0.08] dark:text-blue-400/[0.09]"
        fill="none"
      >
        <rect x="44" y="34" width="120" height="120" rx="22" stroke="currentColor" strokeWidth="1.5" transform="rotate(14 104 94)" />
        <rect x="64" y="54" width="84" height="84" rx="16" stroke="rgba(249,115,22,0.28)" strokeWidth="1.4" transform="rotate(-10 106 96)" />
        <circle cx="52" cy="148" r="4" fill="currentColor" />
        <circle cx="158" cy="52" r="3.5" fill="rgba(249,115,22,0.45)" />
      </svg>

      {/* Bottom-left subtle diamond cluster */}
      <svg
        viewBox="0 0 180 180"
        className="hidden sm:block absolute bottom-10 -left-10 w-44 h-44 text-[#033EDD]/[0.07] dark:text-blue-400/[0.08]"
        fill="none"
      >
        <circle cx="90" cy="90" r="68" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 7" />
        <path d="M90 44L100 80L136 90L100 100L90 136L80 100L44 90L80 80L90 44Z" stroke="rgba(249,115,22,0.32)" strokeWidth="1.3" />
      </svg>
    </div>
  );
}

export function AccentUnderline({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`flex items-center gap-1.5 ${className}`}>
      <span className="h-1 w-9 rounded-full bg-gradient-to-r from-[#033EDD] to-[#38BDF8]" />
      <span className="h-1 w-4 rounded-full bg-[#F97316]" />
      <span className="h-1 w-1.5 rounded-full bg-[#EA580C]/70" />
    </div>
  );
}
