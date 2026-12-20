import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagens geradas (cenas e capas) ficam no Supabase Storage.
  images: {
    remotePatterns: process.env.NEXT_PUBLIC_SUPABASE_URL
      ? [new URL(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/**`)]
      : [],
  },
};

export default nextConfig;
