// Chat feed bookkeeping and player reports.
import { api } from '../../api/client';
import type { ChatMessage } from '../../game/presence';
import type { SessionDeps } from './types';

/** The store's chat feed, capped at the newest 80 messages, de-duplicated by id. */
export interface ChatFeedDeps {
  chatMessages: ChatMessage[];
}

export function appendChatMessage(deps: ChatFeedDeps, msg: ChatMessage): void {
  if (!msg.id || deps.chatMessages.some((m) => m.id === msg.id)) return;
  deps.chatMessages.push(msg);
  if (deps.chatMessages.length > 80) deps.chatMessages = deps.chatMessages.slice(-80);
}

export async function reportPlayer(deps: SessionDeps, targetId: string, reason: string, detail: string): Promise<void> {
  await api.report(targetId, reason, detail);
  deps.toast('举报已提交，城主会尽快处理', 'success');
}
