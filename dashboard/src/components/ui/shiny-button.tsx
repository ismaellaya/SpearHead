'use client';

import React, { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface ShinyButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'default' | 'sm' | 'lg' | 'icon';
  gradientFrom?: string;
  gradientTo?: string;
  gradientOpacity?: number;
  gradientAngle?: number;
  children: React.ReactNode;
}

export const ShinyButton: React.FC<ShinyButtonProps> = ({
  size = 'default',
  gradientFrom = '#ffffff', // White for maximum contrast on red
  gradientTo = '#ffffff',
  gradientOpacity = 0.4,
  gradientAngle = 0,
  className,
  children,
  ...props
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setPosition({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const sizeClasses = {
    default: 'px-4 py-2 text-sm',
    sm: 'px-3 py-1 text-xs',
    lg: 'px-6 py-3 text-base',
    icon: 'p-2',
  };

  return (
    <button
      ref={buttonRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={cn(
        'relative overflow-hidden rounded-lg font-bold transition-all duration-300',
        'bg-[#ff2222] border border-[#cc0000] hover:bg-[#ff0000] hover:shadow-[0_0_20px_rgba(255,0,0,0.4)]',
        'text-white shadow-lg active:scale-95 disabled:bg-spear-bg-elevated disabled:border-spear-border disabled:text-spear-text-muted disabled:cursor-not-allowed',
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {/* Background spotlight effect */}
      <div
        className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-150"
        suppressHydrationWarning={true}
        style={{
          opacity: isHovered ? gradientOpacity : 0,
          background: `radial-gradient(circle at ${position.x}px ${position.y}px, rgba(255, 255, 255, 0.6) 0%, transparent 50%)`,
        }}
      />
      
      {/* Border highlight effect */}
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150"
        suppressHydrationWarning={true}
        style={{
          opacity: isHovered ? 1 : 0,
          background: `radial-gradient(circle at ${position.x}px ${position.y}px, rgba(255, 255, 255, 1) 0%, transparent 25%)`,
          padding: '2px', // Thicker border for visibility
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'destination-out',
          maskComposite: 'exclude',
        }}
      />

      <span className="relative z-10 flex items-center justify-center gap-2">
        {children}
      </span>
    </button>
  );
};
