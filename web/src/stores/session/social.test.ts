import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { ChatMessage } from '../../game/presence';
import type { SessionDeps } from './types';
import { appendChatMessage, reportPlayer } from './social';

function msg(id: string, body = 'hello'): ChatMessage {
  return { id, from: 'r1', nickname: '甲', uniform: null, scope: 'city', body, at: 1 };
}

describe('chat feed bookkeeping', () => {
  it('dedupes by id and ignores empty ids', () => {
    const deps = { chatMessages: [] as ChatMessage[] };
    appendChatMessage(deps, msg('m1'));
    appendChatMessage(deps, msg('m1'));
    appendChatMessage(deps, msg(''));
    expect(deps.chatMessages.map((m) => m.id)).toEqual(['m1']);
  });

  it('keeps only the newest 80 messages', () => {
    const deps = { chatMessages: [] as ChatMessage[] };
    for (let i = 0; i < 95; i++) appendChatMessage(deps, msg(`m${i}`, `body-${i}`));
    expect(deps.chatMessages).toHaveLength(80);
    expect(deps.chatMessages[0].id).toBe('m15');
    expect(deps.chatMessages[79].id).toBe('m94');
  });
});

describe('reportPlayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('submits the report and toasts success', async () => {
    const spy = vi.spyOn(api, 'report').mockResolvedValue({ report_id: 'rep-1', status: 'open' });
    const toast = vi.fn();
    const deps = { toast } as unknown as SessionDeps;
    await reportPlayer(deps, 'target-1', 'behavior', 'detail');
    expect(spy).toHaveBeenCalledWith('target-1', 'behavior', 'detail');
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('举报'), 'success');
  });

  it('propagates API failures to the caller without claiming success', async () => {
    vi.spyOn(api, 'report').mockRejectedValue(new Error('rate limited'));
    const toast = vi.fn();
    const deps = { toast } as unknown as SessionDeps;
    await expect(reportPlayer(deps, 'target-1', 'other', '')).rejects.toThrow('rate limited');
    expect(toast).not.toHaveBeenCalled();
  });
});
