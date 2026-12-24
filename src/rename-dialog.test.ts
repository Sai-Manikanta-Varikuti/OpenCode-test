import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RenameDialog, RENAME_MESSAGES, MAX_FOLDER_NAME_LENGTH } from './rename-dialog.ts';
import type { RenameApi, RenameApiResult } from './rename-api.ts';
import type { KnowledgeFolder } from './folder-store.ts';

function folder(id: string, name: string, parentId: string | null = null): KnowledgeFolder {
  return { id, parentId, name, contents: {}, createdAt: 1, updatedAt: 1 };
}

/**
 * A fake rename API backed by in-memory records that mimic the backend's
 * case-insensitive sibling-name uniqueness, so duplicate refusals (1.4, 1.5)
 * come back with the real 409 message.
 */
function makeApi(
  initial: KnowledgeFolder[],
): RenameApi & { calls: string[]; get: (id: string) => KnowledgeFolder | undefined } {
  const records = new Map(initial.map((f) => [f.id, { ...f }]));
  const calls: string[] = [];
  return {
    calls,
    get: (id) => records.get(id),
    async renameFolder(folderId: string, name: string): Promise<RenameApiResult> {
      calls.push(`${folderId}\u0000${name}`);
      const target = records.get(folderId);
      if (target === undefined) {
        return { ok: false, status: 404, message: 'Folder not found' };
      }
      for (const other of records.values()) {
        if (other.id === folderId) continue;
        if (other.parentId !== target.parentId) continue;
        if (other.name.toLowerCase() === name.toLowerCase()) {
          return { ok: false, status: 409, message: 'A folder with this name already exists' };
        }
      }
      target.name = name;
      target.updatedAt = 2;
      return { ok: true, folder: { ...target } };
    },
  };
}

test('1.2: opening the rename action shows the current name in the field', () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);

  dialog.open({ id: 'f1', name: 'Reports' });

  assert.equal(dialog.isOpen(), true);
  assert.equal(dialog.getName(), 'Reports');
});

test('1.3: an empty name is refused with "A folder name is required" and no request is sent', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('');

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') assert.equal(outcome.message, 'A folder name is required');
  assert.equal(dialog.getMessage(), 'A folder name is required');
  assert.equal(dialog.getCurrentName(), 'Reports');
  assert.equal(api.calls.length, 0);
});

test('1.3: a whitespace-only name is refused as empty', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('   \t  ');

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') assert.equal(outcome.message, 'A folder name is required');
  assert.equal(dialog.getMessage(), 'A folder name is required');
  assert.equal(api.calls.length, 0);
  assert.equal(dialog.getCurrentName(), 'Reports');
});

test('1.6: a 101-character name is refused with the too-long message', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('a'.repeat(MAX_FOLDER_NAME_LENGTH + 1));

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') {
    assert.equal(outcome.message, 'Folder names can be at most 100 characters');
  }
  assert.equal(dialog.getCurrentName(), 'Reports');
  assert.equal(api.calls.length, 0);
});

test('1.6: a 100-character name is accepted and submitted trimmed', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });
  const name = 'a'.repeat(MAX_FOLDER_NAME_LENGTH);

  const outcome = await dialog.submit(`  ${name}  `);

  assert.equal(outcome.status, 'saved');
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0], `f1\u0000${name}`);
});

test('1.4: a duplicate sibling name shows the backend message and keeps the original name', async () => {
  const api = makeApi([folder('f1', 'Reports'), folder('f2', 'Drafts')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f2', name: 'Drafts' });

  const outcome = await dialog.submit('Reports');

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') {
    assert.equal(outcome.message, 'A folder with this name already exists');
  }
  assert.equal(dialog.getMessage(), 'A folder with this name already exists');
  assert.equal(dialog.getCurrentName(), 'Drafts');
  assert.equal(api.get('f2')?.name, 'Drafts');
});

test('1.5: a name differing from a sibling only by capital letters is refused the same way', async () => {
  const api = makeApi([folder('f1', 'Reports'), folder('f2', 'Drafts')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f2', name: 'Drafts' });

  const outcome = await dialog.submit('REPORTS');

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') {
    assert.equal(outcome.message, 'A folder with this name already exists');
  }
  assert.equal(dialog.getCurrentName(), 'Drafts');
  assert.equal(api.get('f2')?.name, 'Drafts');
});

test('1.8: a save failure (500) shows a generic error and keeps the original name', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  api.renameFolder = async () => ({ ok: false, status: 500, message: 'boom' });
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('New Name');

  assert.equal(outcome.status, 'error');
  if (outcome.status === 'error') assert.equal(outcome.message, RENAME_MESSAGES.saveFailed);
  assert.equal(dialog.getMessage(), RENAME_MESSAGES.saveFailed);
  assert.equal(dialog.getCurrentName(), 'Reports');
});

test('1.8: a network failure (thrown) shows a generic error and keeps the original name', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  api.renameFolder = async () => {
    throw new Error('network down');
  };
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('New Name');

  assert.equal(outcome.status, 'error');
  if (outcome.status === 'error') assert.equal(outcome.message, RENAME_MESSAGES.saveFailed);
  assert.equal(dialog.getCurrentName(), 'Reports');
});

test('1.7: Cancel sends no request and keeps the original name', () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  dialog.setField('Changed');
  dialog.cancel();

  assert.equal(api.calls.length, 0);
  assert.equal(dialog.isOpen(), false);
  assert.equal(api.get('f1')?.name, 'Reports');
});

test('a successful save submits the trimmed name and updates the current name', async () => {
  const api = makeApi([folder('f1', 'Reports')]);
  const dialog = new RenameDialog(api);
  dialog.open({ id: 'f1', name: 'Reports' });

  const outcome = await dialog.submit('  Monthly  ');

  assert.equal(outcome.status, 'saved');
  assert.equal(api.calls[0], 'f1\u0000Monthly');
  assert.equal(dialog.getCurrentName(), 'Monthly');
  assert.equal(api.get('f1')?.name, 'Monthly');
});
