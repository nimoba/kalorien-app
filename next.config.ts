import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Body detection for the progress photos, about 15 MB: keep it on the phone
  headers: async () => [{ source: "/pose/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] }],
};

export default nextConfig;
