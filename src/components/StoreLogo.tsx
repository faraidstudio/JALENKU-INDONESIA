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
        <span className="text-[11px] font-extrabold text-white tracking-tight">JK</span>
      )}
    </span>
  );
}
