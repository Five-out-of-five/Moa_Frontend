import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "21mb", allowedOrigins: ["moayo.site"] },
  },
  // 이미지 도메인은 BE가 외부 URL을 돌려주면 그때 추가한다.
  images: {
    remotePatterns: [],
  },
  // URL 용어를 `/rooms/*` → `/workspaces/*` 로 통일. 기존 알림·외부 링크·북마크가 깨지지
  // 않도록 영구 리다이렉트로 호환성 보장. BE API 경로 (`/api/v1/rooms/*`) 는 그대로.
  async redirects() {
    return [
      { source: "/rooms", destination: "/workspaces", permanent: true },
      { source: "/rooms/:path*", destination: "/workspaces/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
