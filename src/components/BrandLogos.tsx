import React from 'react';

interface LogoProps {
  className?: string;
  size?: number;
}

/**
 * High-definition Vector bKash Origami Logo
 * 100% self-contained SVG - works on all hosting platforms, offline & in PDF export
 */
export const BkashLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <rect width="100" height="100" rx="22" fill="#E2136E" />
    {/* Origami Bird Geometric Shapes */}
    <path d="M48 20L78 36L48 52V20Z" fill="#FFFFFF" fillOpacity="0.95" />
    <path d="M48 52L78 36L68 68L48 52Z" fill="#FCE7F3" fillOpacity="0.9" />
    <path d="M48 52L68 68L36 80L48 52Z" fill="#FBCFE8" />
    <path d="M22 42L48 52L36 80L22 42Z" fill="#FFFFFF" fillOpacity="0.95" />
    <path d="M48 20L22 42L48 52V20Z" fill="#F472B6" />
    <circle cx="70" cy="32" r="3.5" fill="#E2136E" />
  </svg>
);

/**
 * High-definition Vector Nagad Touch Flame Logo
 * 100% self-contained SVG - works on all hosting platforms, offline & in PDF export
 */
export const NagadLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <rect width="100" height="100" rx="22" fill="#F97316" />
    {/* Nagad Swirl Flow Motif */}
    <circle cx="50" cy="50" r="36" stroke="#FEF08A" strokeWidth="4" strokeDasharray="6 4" opacity="0.4" />
    <path
      d="M50 20C50 20 68 34 68 52C68 64 58 74 46 74C34 74 26 64 26 52C26 36 40 28 50 20Z"
      fill="#FFFFFF"
    />
    <path
      d="M50 32C50 32 60 42 60 54C60 62 54 68 47 68C40 68 34 62 34 54C34 44 44 38 50 32Z"
      fill="#EA580C"
    />
    <circle cx="48" cy="56" r="6" fill="#FDE047" />
  </svg>
);

/**
 * High-definition Vector Stripe S Logo
 * 100% self-contained SVG - works on all hosting platforms, offline & in PDF export
 */
export const StripeLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <rect width="100" height="100" rx="22" fill="#6366F1" />
    <path
      d="M52 32C46 32 41 34 41 39C41 48 64 45 64 56C64 63 56 67 48 67C40 67 34 64 32 60L38 52C40 55 44 58 48 58C52 58 55 56 55 53C55 45 32 47 32 36C32 29 40 24 49 24C55 24 62 26 65 30L60 37C57 34 54 32 52 32Z"
      fill="#FFFFFF"
    />
  </svg>
);

/**
 * High-definition Vector USDC Coin Logo
 * 100% self-contained SVG - works on all hosting platforms, offline & in PDF export
 */
export const UsdcLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <circle cx="50" cy="50" r="48" fill="#2775CA" />
    <circle cx="50" cy="50" r="42" stroke="#FFFFFF" strokeWidth="2.5" strokeOpacity="0.3" />
    <path
      d="M50 24V28M50 72V76M62 38C59 34 54 32 48 32C40 32 35 36 35 43C35 52 57 50 57 60C57 66 51 68 45 68C38 68 33 64 30 60M66 43C66 41 65 39 63 37"
      stroke="#FFFFFF"
      strokeWidth="5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M32 42C33 36 39 32 48 32C56 32 63 36 64 43M36 57C37 64 44 68 52 68C60 68 67 64 68 57"
      stroke="#60A5FA"
      strokeWidth="3.5"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * High-definition Vector Polygon Crystal Logo
 * 100% self-contained SVG - works on all hosting platforms, offline & in PDF export
 */
export const PolygonLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <rect width="100" height="100" rx="22" fill="#7C3AED" />
    <path
      d="M32 40L48 30L64 40V60L48 70L32 60V40Z"
      stroke="#FFFFFF"
      strokeWidth="5"
      strokeLinejoin="round"
      fill="#8B5CF6"
    />
    <path d="M48 30V70M32 40L64 60M32 60L64 40" stroke="#DDD6FE" strokeWidth="2.5" strokeOpacity="0.7" />
  </svg>
);

/**
 * High-definition Vector Ethereum Diamond Logo
 */
export const EthereumLogo: React.FC<LogoProps> = ({ className = 'w-6 h-6', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <rect width="100" height="100" rx="22" fill="#1E293B" stroke="#475569" strokeWidth="2" />
    <path d="M50 18L50 56L68 47L50 18Z" fill="#C7D2FE" />
    <path d="M50 18L32 47L50 56L50 18Z" fill="#818CF8" />
    <path d="M50 60L50 82L68 51L50 60Z" fill="#C7D2FE" />
    <path d="M50 82L50 60L32 51L50 82Z" fill="#818CF8" />
    <path d="M50 56L68 47L50 38L50 56Z" fill="#E0E7FF" fillOpacity="0.8" />
    <path d="M32 47L50 56L50 38L32 47Z" fill="#6366F1" fillOpacity="0.8" />
  </svg>
);

/**
 * Official PayHub Suite App Emblem
 */
export const PayHubEmblem: React.FC<LogoProps> = ({ className = 'w-7 h-7', size }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={size ? { width: size, height: size } : undefined}
  >
    <defs>
      <linearGradient id="ph_grad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#4F46E5" />
        <stop offset="50%" stopColor="#7C3AED" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
    </defs>
    <rect width="100" height="100" rx="22" fill="url(#ph_grad)" />
    <rect x="20" y="28" width="60" height="38" rx="6" fill="#0F172A" fillOpacity="0.3" stroke="#FFFFFF" strokeWidth="2" />
    <rect x="20" y="38" width="60" height="8" fill="#0F172A" fillOpacity="0.6" />
    <circle cx="70" cy="54" r="5" fill="#F43F5E" />
    <circle cx="58" cy="54" r="5" fill="#F97316" />
    <path d="M28 52H40" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
    <path d="M42 74L58 74M50 66L58 74L50 82" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
