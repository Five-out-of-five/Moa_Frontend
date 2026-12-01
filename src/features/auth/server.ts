import "server-only";

import { cookies } from "next/headers";

import { api } from "@/lib/api";
import { accounts } from "@/mocks/db";
import type { SocialProvider } from "@/types/db";

import { isAuthMock } from "./config";
import { ACCESS_COOKIE_NAME } from "./cookie-session";
import { MOCK_ACCOUNT_COOKIE, MOCK_ACCOUNT_IDS } from "./mock-session";

const SIGNUP_PREVIEW_TICKETS = {
  GOOGLE: "mock-google",
  KAKAO: "mock-kakao",
  NAVER: "mock-naver",
} as const satisfies Record<SocialProvider, string>;

export async function getLandingEntryHref(): Promise<"/workspaces" | "/login"> {
  const jar = await cookies();
  if (isAuthMock) {
    const accountId = Number(jar.get(MOCK_ACCOUNT_COOKIE)?.value);
    return Object.values(MOCK_ACCOUNT_IDS).some((id) => id === accountId) ? "/workspaces" : "/login";
  }

  const accessToken = jar.get(ACCESS_COOKIE_NAME)?.value;
  if (!accessToken) return "/login";

  try {
    await api("/api/v1/accounts/me", { cache: "no-store", accessToken, skipAuthRefresh: true });
    return "/workspaces";
  } catch {
    return "/login";
  }
}

export function getSignupPreviewHref(provider: SocialProvider) {
  if (isAuthMock) return `/signup?ticket=${SIGNUP_PREVIEW_TICKETS[provider]}`;
  return `/api/auth/login/${provider.toLowerCase()}`;
}

export async function getSignupAccount(ticket: string): Promise<{ provider: SocialProvider; displayName: string; email: string } | null> {
  if (!isAuthMock) {
    const data = await api<{ provider: string; email: string; name: string }>(
      `/api/v1/auth/signup-tickets/${encodeURIComponent(ticket)}`, { cache: "no-store" },
    );
    if (!data) return null;
    const provider = data.provider.toUpperCase();
    if (provider !== "GOOGLE" && provider !== "KAKAO" && provider !== "NAVER") return null;
    return { provider, displayName: data.name, email: data.email };
  }

  const providers = Object.keys(SIGNUP_PREVIEW_TICKETS) as SocialProvider[];
  const provider = providers.find((provider) => SIGNUP_PREVIEW_TICKETS[provider] === ticket);

  const account = provider ? accounts.find(({ id }) => id === MOCK_ACCOUNT_IDS[provider]) : null;
  return provider && account ? { provider, displayName: account.name, email: account.email } : null;
}
