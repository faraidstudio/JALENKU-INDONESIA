import React from 'react';
import { useAuth } from '../contexts/AuthContext';

function formatWhatsAppNumber(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '6281234567890';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function WhatsAppSupportBubble() {
  const { appConfig } = useAuth();
  const waPhone = formatWhatsAppNumber(appConfig?.whatsappAdmin);
  const message = encodeURIComponent(
    `Halo Admin ${appConfig?.appName || 'JALENKU INDONESIA'}, saya ingin bertanya mengenai produk digital.`
  );
  const waHref = `https://wa.me/${waPhone}?text=${message}`;

  const operationalHours =
    appConfig?.operationalHours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';

  return (
    <div className="fixed bottom-20 right-4 sm:right-6 md:bottom-6 z-40 flex items-center gap-2.5 group">
      {/* Hover Desktop Label */}
      <div className="hidden md:flex flex-col px-3.5 py-2 rounded-xl bg-[#041954] text-white border border-orange-400/40 shadow-xl opacity-0 translate-x-2 pointer-events-none group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 transition-all duration-200 whitespace-nowrap">
        <span className="text-xs font-bold text-white">CS Admin WhatsApp</span>
        <span className="text-[11px] font-medium text-[#FB923C]">{operationalHours}</span>
      </div>

      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Hubungi Admin via WhatsApp"
        title={`Hubungi Admin via WhatsApp · ${operationalHours}`}
        className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-[#033EDD] via-[#062375] to-[#021244] text-white border-2 border-[#FB923C] shadow-xl shadow-blue-950/40 flex items-center justify-center transition-transform duration-200 hover:scale-105 hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-orange-500/40"
      >
        {/* Subtle decorative outer ring glow */}
        <span
          aria-hidden="true"
          className="absolute -inset-1 rounded-full border border-orange-400/45 pointer-events-none"
        />

        {/* Custom Person Head Wearing Headphones SVG Icon */}
        <svg
          viewBox="0 0 48 48"
          className="w-8 h-8 sm:w-9 sm:h-9"
          fill="none"
          aria-hidden="true"
        >
          {/* Headphone top headband arc */}
          <path
            d="M11 23.5C11 15.492 16.82 9 24 9C31.18 9 37 15.492 37 23.5"
            stroke="#FB923C"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Left earcup */}
          <rect
            x="7"
            y="20.5"
            width="5.5"
            height="10.5"
            rx="2.75"
            fill="#F59E0B"
            stroke="#FFFBEB"
            strokeWidth="1.2"
          />
          {/* Right earcup */}
          <rect
            x="35.5"
            y="20.5"
            width="5.5"
            height="10.5"
            rx="2.75"
            fill="#F59E0B"
            stroke="#FFFBEB"
            strokeWidth="1.2"
          />
          {/* Person head */}
          <circle
            cx="24"
            cy="24.5"
            r="10.25"
            fill="#FFFFFF"
            stroke="#041954"
            strokeWidth="1.4"
          />
          {/* Minimal clean hair accent at top of head */}
          <path
            d="M15.2 21.2C16.8 16.5 21.2 14.5 25.5 14.9C29.4 15.3 32.1 17.5 33 21.2C29.8 18.8 25.5 18.2 21.2 19.3C18.8 19.9 16.8 20.6 15.2 21.2Z"
            fill="#041954"
          />
          {/* Eyes */}
          <circle cx="20.7" cy="24.3" r="1.25" fill="#041954" />
          <circle cx="27.3" cy="24.3" r="1.25" fill="#041954" />
          {/* Friendly smile */}
          <path
            d="M21 28C22 29.3 26 29.3 27 28"
            stroke="#033EDD"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Headset microphone boom to mouth */}
          <path
            d="M37.5 30C37.5 33.8 33.8 36 28.5 36H25.2"
            stroke="#FB923C"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="24.5" cy="36" r="1.8" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
      </a>
    </div>
  );
}
