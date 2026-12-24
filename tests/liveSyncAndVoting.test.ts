import assert from 'node:assert/strict';
import test from 'node:test';
import { publishLiveSync, subscribeLiveSync, type LiveSyncEvent } from '../src/utils/liveSyncBus.js';
import { subscribeVoterReceipts } from '../src/services/votingService.js';

test('liveSyncBus delivers events locally, isolates failing listeners, and stops after unsubscribe', () => {
  const received: LiveSyncEvent[] = [];
  const offGood = subscribeLiveSync((ev) => {
    received.push(ev);
  });
  const offFaulty = subscribeLiveSync(() => {
    throw new Error('broken listener');
  });

  publishLiveSync({ type: 'state-changed', action: 'save_config' });
  publishLiveSync({ type: 'theme-changed', themeId: 'anonovo' });

  assert.equal(received.length, 2);
  assert.equal(received[0].type, 'state-changed');
  assert.equal(received[1].type, 'theme-changed');
  assert.ok(received[0].at > 0);

  offGood();
  offFaulty();

  publishLiveSync({ type: 'community-changed', action: 'create_announcement' });
  assert.equal(received.length, 2);
});

test('votingService reactive store syncs receipt-changed events across subscribers immediately', () => {
  const snapshots: Array<{ count: number; contestId?: string }> = [];
  const unsubscribe = subscribeVoterReceipts((snap) => {
    snapshots.push({
      count: Object.keys(snap.receipts).length,
      contestId: snap.receipts['q1']?.groupId,
    });
  });

  assert.ok(snapshots.length >= 1);

  publishLiveSync({
    type: 'receipt-changed',
    contestId: 'q1',
    receipt: {
      id: 'rc_q1_test',
      groupId: 'q1',
      participantId: 'p1',
      voterId: 'v_test_sync_001',
      votedAt: new Date().toISOString(),
    },
  });

  const last = snapshots[snapshots.length - 1];
  assert.equal(last.contestId, 'q1');
  assert.ok(last.count >= 1);

  unsubscribe();
});
