import React from 'react';

interface MediAILogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const MediAILogo: React.FC<MediAILogoProps> = ({
  variant = 'dark',
  size = 'md',
  showWordmark = true,
}) => {
  const dim = size === 'sm' ? 28 : size === 'lg' ? 40 : 34;
  const textClass =
    variant === 'light'
      ? 'text-white'
      : 'text-[#0B1F3A]';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Rounded Clinical Shield Container */}
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="10"
          fill={variant === 'light' ? '#13315C' : '#0B1F3A'}
        />
        {/* Medical Cross Base */}
        <path
          d="M17 9.5C17 8.67157 17.6716 8 18.5 8H21.5C22.3284 8 23 8.67157 23 9.5V17H30.5C31.3284 17 32 17.6716 32 18.5V21.5C32 22.3284 31.3284 23 30.5 23H23V30.5C23 31.3284 22.3284 32 21.5 32H18.5C17.6716 32 17 31.3284 17 30.5V23H9.5C8.67157 23 8 22.3284 8 21.5V18.5C8 17.6716 8.67157 17 9.5 17H17V9.5Z"
          fill="#0E7490"
          fillOpacity="0.32"
        />
        {/* Heartbeat ECG Waveform */}
        <path
          d="M7.5 20.5H13.5L16.2 14.5L19.8 26.5L22.6 17.5L25 20.5H32.5"
          stroke="#22D3EE"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* AI Neural Circuit Nodes */}
        <circle cx="20" cy="9.5" r="2" fill="#5EEAD4" />
        <circle cx="20" cy="30.5" r="2" fill="#5EEAD4" />
        <circle cx="30.5" cy="20.5" r="1.8" fill="#BAE6FD" />
        <circle cx="9.5" cy="20.5" r="1.8" fill="#BAE6FD" />
      </svg>
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight ${
            size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg'
          } ${textClass}`}
        >
          Medi<span className="text-[#0891B2]">AI</span>
        </span>
      )}
    </span>
  );
};
