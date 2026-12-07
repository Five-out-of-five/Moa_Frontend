import "server-only";

import { getMyAccount } from "@/features/account/server";
import { isActiveMember } from "@/lib/permission";
import { roomMembers } from "@/mocks/db";

import { CHAT_CHANNELS } from "./mock-seed";
import type { ChatChannel } from "./types";

const runtime = globalThis as typeof globalThis & {
  moaChatMemberships?: Map<string, ChatChannel["myStatus"]>;
};
const memberships = (runtime.moaChatMemberships ??= new Map());

export function getMockChannelFor(accountId: number, channel: ChatChannel): ChatChannel {
  const key = `${accountId}:${channel.roomId}:${channel.id}`;
  return { ...channel, myStatus: memberships.get(key) ?? channel.myStatus ?? "JOINED" };
}

export async function changeMockMembership(roomId: number, channelId: number, change: "join" | "leave" | "accept") {
  const { id } = await getMyAccount();
  function error(message: string) {
    return { kind: "error" as const, message };
  }
  const storedChannel = CHAT_CHANNELS.find((item) => item.roomId === roomId && item.id === channelId);
  if (!storedChannel || !roomMembers.some((member) => member.roomId === roomId && member.accountId === id && isActiveMember(member))) {
    return error("이 채널에 접근할 수 없어요.");
  }
  const channel = getMockChannelFor(id, storedChannel);
  if (change === "leave" && (channel.isDefault || channel.channelType === "DIRECT" || channel.myStatus !== "JOINED")) {
    return error("이 채널에서는 나갈 수 없어요.");
  }
  if (change === "join" && (channel.kind !== "PUBLIC" || channel.myStatus === "JOINED")) {
    return error("이 채널에 참여할 수 없어요.");
  }
  if (change === "accept" && channel.myStatus !== "INVITED") {
    return error("유효한 초대를 찾을 수 없어요.");
  }
  const myStatus: ChatChannel["myStatus"] = change === "leave" ? "LEFT" : "JOINED";
  memberships.set(`${id}:${roomId}:${channelId}`, myStatus);
  return { kind: "ok" as const, channel: { ...channel, myStatus } };
}
