import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restore } from '../src/backup.js'
test('Reject truncated or damaged backups before touching storage', async () => {
  for (const input of ['', '0000000001x', '0000000000', '9999999999', '0000000002' + 'x'.repeat(32) + '{}']) {
    await assert.rejects(restore(new Blob([input])), /backup/)
  }
})
