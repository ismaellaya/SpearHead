import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fix Turbopack root directory issue
  turbopack: {
    root: __dirname,
  },
  // Enable standalone output for minimal Docker image
  output: "standalone",
};

export default nextConfig;
