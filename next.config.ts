import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  devIndicators: false,
  // The fictional academy preview is frozen. Old links land on the dashboard.
  async redirects() {
    return [
      { source: "/beta", destination: "/dashboard", permanent: false },
      { source: "/beta/:path*", destination: "/dashboard", permanent: false },
      { source: "/odeon-demo", destination: "/dashboard", permanent: false },
      { source: "/odeon-demo/:path*", destination: "/dashboard", permanent: false },
    ]
  },
};

export default nextConfig;
