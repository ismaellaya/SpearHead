'use client';

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface DotWaveProps {
  dotGap?: number;
  sphereRadius?: number;
  dotRadiusMax?: number;
  speed?: number;
  expansionSpeed?: number;
  repeatAnimation?: boolean;
  lightIntensity?: number;
  fadeIntensity?: number;
  center?: { x: number; y: number } | null;
  /** Called every frame to get a dynamic center position (overrides `center` prop) */
  centerFn?: () => { x: number; y: number } | null;
  className?: string;
  children?: React.ReactNode;
}

export const DotWave: React.FC<DotWaveProps> = ({
  dotGap = 20,
  sphereRadius = 200,
  dotRadiusMax = 3,
  speed = 0.15,
  expansionSpeed = 150,
  repeatAnimation = true,
  lightIntensity = 0.3,
  fadeIntensity = 0.08,
  center = null,
  centerFn,
  className,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const animationFrameRef = useRef<number>(0);
  const startTimeRef = useRef<number>(Date.now());

  // Store centerFn and center in refs so the render loop always reads the latest
  // value without needing to restart the animation effect.
  const centerFnRef = useRef(centerFn);
  centerFnRef.current = centerFn;
  const centerRef = useRef(center);
  centerRef.current = center;

  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        setDimensions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    const resizeObserver = new ResizeObserver(() => updateDimensions());
    if (containerRef.current) resizeObserver.observe(containerRef.current);

    return () => {
      window.removeEventListener('resize', updateDimensions);
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!canvasRef.current || dimensions.width === 0 || dimensions.height === 0) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = dimensions.width;
    canvas.height = dimensions.height;

    const maxDist = Math.sqrt(dimensions.width ** 2 + dimensions.height ** 2);

    const render = () => {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      const currentRadius = (elapsed * expansionSpeed) % maxDist;
      // Trail factor: how far through the sweep (0 = just started, 1 = full canvas)
      const sweepProgress = currentRadius / maxDist;

      ctx.clearRect(0, 0, dimensions.width, dimensions.height);

      const fn = centerFnRef.current;
      const dynamicCenter = fn ? fn() : centerRef.current;
      const centerX = dynamicCenter ? dynamicCenter.x : dimensions.width / 2;
      const centerY = dynamicCenter ? dynamicCenter.y : dimensions.height / 2;

      const startX = centerX % dotGap;
      const startY = centerY % dotGap;

      for (let x = startX; x < dimensions.width; x += dotGap) {
        for (let y = startY; y < dimensions.height; y += dotGap) {
          const dx = x - centerX;
          const dy = y - centerY;
          const dist = Math.sqrt(dx * dx + dy * dy);

          // ── Leading wave ring ──
          const diff = Math.abs(dist - currentRadius);
          let size = 1;
          let opacity = 0.06;

          if (diff < sphereRadius) {
            const factor = 1 - diff / sphereRadius;
            // Sharper peak: cubic ease for a tighter bright core
            const sharp = factor * factor * factor;
            size = 1 + (dotRadiusMax - 1) * sharp;
            opacity = 0.06 + lightIntensity * sharp;
          }

          // ── Radar trail: dots already swept glow faintly ──
          if (dist < currentRadius) {
            // Fade based on how long ago the wave passed this dot
            const trailAge = (currentRadius - dist) / maxDist;
            const trailFade = Math.max(0, 1 - trailAge / (sweepProgress + 0.01));
            const trailOpacity = 0.18 * trailFade * trailFade;
            if (trailOpacity > opacity) {
              opacity = trailOpacity;
              size = Math.max(size, 1 + 0.6 * trailFade);
            }
          }

          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 50, 50, ${opacity})`;
          ctx.fill();
        }
      }

      animationFrameRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [dimensions, dotGap, sphereRadius, dotRadiusMax, expansionSpeed, lightIntensity]);

  return (
    <div ref={containerRef} className={cn('relative overflow-hidden', className)}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 pointer-events-none"
        style={{ opacity: fadeIntensity }}
      />
      <div className="relative z-10 w-full h-full">{children}</div>
    </div>
  );
};
