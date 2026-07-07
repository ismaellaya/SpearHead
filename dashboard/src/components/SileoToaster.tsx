"use client";

import { useTheme } from "next-themes";
import { Toaster } from "sileo";

export function SileoToaster() {
  const { resolvedTheme } = useTheme();
  
  const isLight = resolvedTheme === "light";
  
  return (
    <Toaster
      position="top-left"
      offset={{ top: 110, left: 340 }}
      options={{
        fill: isLight ? "#ffffff" : "#16161d", // var(--bg-card) dark
        roundness: 16,
        styles: {
          title: isLight ? "text-[#1d1d1f]!" : "text-white!",
          description: isLight ? "text-[#5a5a65]!" : "text-[#8888a0]!",
          badge: isLight ? "bg-black/5!" : "bg-white/10!",
          button: isLight ? "bg-black/5! hover:bg-black/10!" : "bg-white/10! hover:bg-white/15!",
        },
      }}
    />
  );
}
