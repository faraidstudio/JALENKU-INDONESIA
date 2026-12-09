import React, { useEffect, useState } from 'react';
import { resolveDisplayImageUrl } from '../utils/imageUrl';

export const DEFAULT_STORE_LOGO_PATH = '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';

interface StoreLogoProps {
  src?: string;
  alt?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function StoreLogo({ src, alt = 'JALENKU INDONESIA', size = 'md', className = '' }: StoreLogoProps) {
  const [failed, setFailed] = useState(false);
  const logoSrc = resolveDisplayImageUrl(src || DEFAULT_STORE_LOGO_PATH, 's256') || DEFAULT_STORE_LOGO_PATH;

  useEffect(() => {
    setFailed(false);
  }, [logoSrc]);

  // Generous symmetric padding on matching #033EDD blue background keeps the icon and wordmark
  // cleanly centered without crowding the edges.
  const boxClasses =
    size === 'sm'
      ? 'w-8 h-8 p-1.5 rounded-lg'
      : size === 'lg'
      ? 'w-12 h-12 p-2 rounded-xl'
      : 'w-9 h-9 p-1.5 rounded-xl';

  return (
    <span
      className={`inline-flex items-center justify-center bg-[#033EDD] shrink-0 overflow-hidden shadow-xs ${boxClasses} ${className}`}
    >
      {!failed ? (
        <img
          src={logoSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain select-none"
        />
      ) : (
        <svg
          viewBox="0 0 64 64"
          className="w-full h-full select-none"
          aria-label={alt}
          role="img"
        >
          <rect width="64" height="64" rx="12" fill="#033EDD" />
          {/* Top chat bubble */}
          <path
            d="M15 11h22a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H25l-4 3v-3h-6a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3Z"
            fill="#033EDD"
            stroke="#FF8A00"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <line x1="20" y1="16.5" x2="32" y2="16.5" stroke="#FF8A00" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="20" y1="21" x2="27" y2="21" stroke="#FF8A00" strokeWidth="2.4" strokeLinecap="round" />
          {/* Left heart bubble */}
          <path
            d="M6 23h18a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-8l-4 3.5V39H6a3 3 0 0 1-3-3V26a3 3 0 0 1 3-3Z"
            fill="#033EDD"
            stroke="#FF8A00"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path
            d="M15 35.2s-4.5-2.7-4.5-5.6a2.4 2.4 0 0 1 4.5-1.1 2.4 2.4 0 0 1 4.5 1.1c0 2.9-4.5 5.6-4.5 5.6Z"
            fill="none"
            stroke="#FF8A00"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Bottom smile bubble */}
          <path
            d="M18 32h19a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-7l-3.5 3.5L23 49h-5a3 3 0 0 1-3-3V35a3 3 0 0 1 3-3Z"
            fill="#033EDD"
            stroke="#FF8A00"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <circle cx="27.5" cy="40.5" r="5" fill="none" stroke="#FF8A00" strokeWidth="2.1" />
          <path d="M25.4 40.3a2.3 2.3 0 0 0 4.2 0" fill="none" stroke="#FF8A00" strokeWidth="2.1" strokeLinecap="round" />
          {/* Stacked JA / LEN / KU wordmark */}
          <text x="43" y="23" fill="#FFFFFF" fontFamily="Arial, sans-serif" fontWeight="900" fontSize="11.5" letterSpacing="0.4">
            JA
          </text>
          <text x="42.5" y="36.5" fill="#FF8A00" fontFamily="Arial, sans-serif" fontWeight="900" fontSize="9.2" letterSpacing="0.2">
            LEN
          </text>
          <text x="43" y="50" fill="#FFFFFF" fontFamily="Arial, sans-serif" fontWeight="900" fontSize="11.5" letterSpacing="0.4">
            KU
          </text>
        </svg>
      )}
    </span>
  );
}
