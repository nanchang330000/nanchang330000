import { describe, expect, it } from 'vitest';
import { chatPayload, parsePresenceFrame, PresenceClient, type PresenceCallbacks } from './presence';

describe('parsePresenceFrame', () => {
  it('parses city and nearby chat frames', () => {
    const city = parsePresenceFrame(JSON.stringify({
      t: 'chat',
      scope: 'city',
      message: { id: 'm1', from: 'r1', nickname: '甲', uniform: 'uniform_1', scope: 'city', body: '全城你好', at: 1766400000000 },
    }));
    expect(city).toEqual({
      t: 'chat',
      message: { id: 'm1', from: 'r1', nickname: '甲', uniform: 'uniform_1', scope: 'city', body: '全城你好', at: 1766400000000 },
    });

    const nearby = parsePresenceFrame(JSON.stringify({
      t: 'chat',
      scope: 'nearby',
      message: { id: 'm2', from: 'r2', nickname: '乙', uniform: null, scope: 'nearby', body: '附近你好', at: 1766400001000 },
    }));
    expect(nearby).toEqual({
      t: 'chat',
      message: { id: 'm2', from: 'r2', nickname: '乙', uniform: null, scope: 'nearby', body: '附近你好', at: 1766400001000 },
    });
  });

  it('rejects chat frames with unknown scope or missing fields', () => {
    expect(parsePresenceFrame({
      t: 'chat', scope: 'world',
      message: { id: 'm1', from: 'r1', nickname: '甲', uniform: null, scope: 'world', body: 'hi', at: 1 },
    })).toBeNull();
    expect(parsePresenceFrame({ t: 'chat', scope: 'city', message: { scope: 'city', body: 'hi' } })).toBeNull();
    expect(parsePresenceFrame({ t: 'chat', message: null })).toBeNull();
  });

  it('parses chat_error frames', () => {
    expect(parsePresenceFrame(JSON.stringify({ t: 'chat_error', code: 'rate_limited', message: '发送太快了，稍等一下' }))).toEqual({
      t: 'chat_error', code: 'rate_limited', message: '发送太快了，稍等一下',
    });
    expect(parsePresenceFrame({ t: 'chat_error', code: 'sensitive' })).toEqual({
      t: 'chat_error', code: 'sensitive', message: '',
    });
    expect(parsePresenceFrame({ t: 'chat_error', code: 'chat_disabled', message: '聊天功能已暂时关闭' })).toEqual({
      t: 'chat_error', code: 'chat_disabled', message: '聊天功能已暂时关闭',
    });
  });

  it('parses welcome, peers, event, social and error frames', () => {
    expect(parsePresenceFrame('{"t":"welcome","self_id":"r1","line":"line_core_0"}')).toEqual({ t: 'welcome' });
    const players = [{ id: 'r2', nickname: '乙', uniform: null, vehicle: null, x: 1, y: 0, z: 2, yaw: 0, anim: 'idle' }];
    expect(parsePresenceFrame(JSON.stringify({ t: 'peers', ts: 123, players }))).toEqual({ t: 'peers', players });
    expect(parsePresenceFrame({ t: 'event', kind: 'fountain', phase: '开始了', duration_s: 600 })).toEqual({
      t: 'event', kind: 'fountain', phase: '开始了', durationS: 600,
    });
    expect(parsePresenceFrame({ t: 'social', kind: 'dm', nickname: '甲' })).toEqual({
      t: 'social', kind: 'dm', data: { t: 'social', kind: 'dm', nickname: '甲' },
    });
    expect(parsePresenceFrame({ t: 'error', code: 'room_full' })).toEqual({ t: 'error', code: 'room_full' });
  });

  it('filters malformed peer entries instead of trusting the raw array', () => {
    const valid = { id: 'r2', nickname: '乙', uniform: null, vehicle: null, x: 1, y: 0, z: 2, yaw: 0, anim: 'idle' };
    const frame = parsePresenceFrame({
      t: 'peers',
      players: [valid, null, { id: 42, nickname: '坏' }, { id: 'r3', nickname: '丙' }],
    });
    expect(frame).toEqual({
      t: 'peers',
      players: [valid, { id: 'r3', nickname: '丙', uniform: null, vehicle: null, x: 0, y: 0, z: 0, yaw: 0, anim: 'idle' }],
    });
  });

  it('returns null for invalid input or unknown frames', () => {
    expect(parsePresenceFrame('not json')).toBeNull();
    expect(parsePresenceFrame('')).toBeNull();
    expect(parsePresenceFrame(null)).toBeNull();
    expect(parsePresenceFrame(42)).toBeNull();
    expect(parsePresenceFrame({ t: 'nope' })).toBeNull();
  });
});

describe('PresenceClient.sendChat', () => {
  const callbacks: PresenceCallbacks = {
    onPeers: () => {},
    onStatus: () => {},
    onEvent: () => {},
  };

  it('builds the exact chat wire payload', () => {
    expect(JSON.parse(chatPayload('city', '你好'))).toEqual({ t: 'chat', scope: 'city', body: '你好' });
    expect(JSON.parse(chatPayload('nearby', '在吗'))).toEqual({ t: 'chat', scope: 'nearby', body: '在吗' });
  });

  it('returns false without an open socket and sends when open', () => {
    const sent: string[] = [];
    const client = new PresenceClient(callbacks);
    expect(client.sendChat('city', '还没连上')).toBe(false);

    (client as unknown as { ws: unknown }).ws = { readyState: 1, send: (data: string) => sent.push(data) };
    expect(client.sendChat('nearby', '在吗')).toBe(true);
    expect(sent).toEqual([chatPayload('nearby', '在吗')]);

    (client as unknown as { ws: unknown }).ws = { readyState: 3, send: (data: string) => sent.push(data) };
    expect(client.sendChat('city', '已断开')).toBe(false);
    expect(sent).toHaveLength(1);
  });
});
