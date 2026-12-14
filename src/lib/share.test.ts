import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShareState } from '../types/game.types';
import { shareChallengeLink } from './share';

test('native sharing, cancellation and clipboard denial have distinct results', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  const writeText = t.mock.fn(async (_value: string) => {});
  const share = t.mock.fn(async () => {});
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: 'iPhone', share, clipboard: { writeText } },
  });
  const send = () => shareChallengeLink('Game', 'Try it', 'https://example.com/play');
  assert.equal(await send(), ShareState.SHARED);
  share.mock.mockImplementationOnce(async () => {
    throw new DOMException('Cancelled', 'AbortError');
  });
  assert.equal(await send(), ShareState.CANCELLED);
  assert.equal(writeText.mock.callCount(), 0);
  share.mock.mockImplementation(async () => {
    throw new Error('Unavailable');
  });
  assert.equal(await send(), ShareState.COPIED);
  assert.deepEqual(writeText.mock.calls[0].arguments, ['Try it https://example.com/play']);
  writeText.mock.mockImplementation(async () => {
    throw new Error('Denied');
  });
  assert.equal(await send(), ShareState.ERROR);
});
