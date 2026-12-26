import { beforeEach, describe, expect, it, vi } from 'vitest';

const createdChannels = new Map();
const removeChannelMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    channel: vi.fn((topic) => {
      if (createdChannels.has(topic)) {
        return createdChannels.get(topic);
      }
      const ch = {
        topic,
        subscribed: false,
        on: vi.fn(function on() {
          if (ch.subscribed) {
            throw new Error(`cannot add postgres_changes callbacks for ${topic} after subscribe()`);
          }
          return ch;
        }),
        subscribe: vi.fn(function subscribe() {
          ch.subscribed = true;
          return ch;
        }),
      };
      createdChannels.set(topic, ch);
      return ch;
    }),
    removeChannel: removeChannelMock,
  })),
}));

import {
  saveSupabaseConfig,
  subscribeAdminUpdates,
  subscribeAppSettings,
  subscribeAttemptUpdates,
} from '../services/supabaseClient.js';

describe('Supabase Realtime unique channel subscriptions', () => {
  beforeEach(() => {
    createdChannels.clear();
    removeChannelMock.mockClear();
    window.localStorage.clear();
    saveSupabaseConfig({
      url: 'https://demo.supabase.co',
      anonKey: 'anon-key',
      adminEmailsRaw: 'sir@gmail.com',
    });
  });

  it('subscribing twice to subscribeAdminUpdates uses unique topics, never calls .on after .subscribe, and cleans up', () => {
    const unsub1 = subscribeAdminUpdates({ onAttemptChange: vi.fn() });
    const unsub2 = subscribeAdminUpdates({ onAttemptChange: vi.fn() });
    const unsub3 = subscribeAttemptUpdates('att_1', vi.fn());
    const unsub4 = subscribeAttemptUpdates('att_1', vi.fn());
    const unsub5 = subscribeAppSettings(vi.fn());
    const unsub6 = subscribeAppSettings(vi.fn());

    expect(createdChannels.size).toBe(6);
    for (const ch of createdChannels.values()) {
      expect(ch.subscribed).toBe(true);
      expect(ch.on).toHaveBeenCalled();
    }

    unsub1();
    unsub2();
    unsub3();
    unsub4();
    unsub5();
    unsub6();
    expect(removeChannelMock).toHaveBeenCalledTimes(6);
  });
});
