import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FoldersScreen } from './folders-screen.ts';
import { FolderStore } from './folder-store.ts';
import type { KnowledgeFolder } from './folder-store.ts';
import type { RenameApi, RenameApiResult } from './rename-api.ts';
import type { FolderSource } from './folders-screen.ts';

function folder(partial: Partial<KnowledgeFolder> & { id: string; name: string }): KnowledgeFolder {
  return { parentId: null, contents: {}, createdAt: 1, updatedAt: 1, ...partial };
}

/**
 * An API backed by the same store the source reads, so what the API saves is
 * what the screen re-reads — a genuine integration of store + api + screen.
 */
function apiBackedByStore(store: FolderStore): RenameApi & { calls: number } {
  const api: RenameApi & { calls: number } = {
    calls: 0,
    async renameFolder(folderId: string, name: string): Promise<RenameApiResult> {
      api.calls += 1;
      const result = store.rename(folderId, name);
      if (result.ok) {
        return { ok: true, folder: result.folder };
      }
      if (result.code === 'not_found') {
        return { ok: false, status: 404, message: result.message };
      }
      return { ok: false, status: 409, message: result.message };
    },
  };
  return api;
}

/**
 * A source that reads from the store but returns fresh snapshots, the way a
 * fetch-backed source would, so the screen's re-read (not a shared reference)
 * is what makes the new name appear.
 */
function sourceBackedByStore(store: FolderStore): FolderSource {
  return {
    async listFolders(): Promise<KnowledgeFolder[]> {
      return store.list().map((f) => ({ ...f }));
    },
  };
}

function setup() {
  const store = new FolderStore([
    folder({ id: 'f1', name: 'Reports' }),
    folder({ id: 'f2', name: 'Drafts' }),
  ]);
  const source = sourceBackedByStore(store);
  const api = apiBackedByStore(store);
  return { store, source, api };
}

test('an editor sees the rename action on every folder', async () => {
  const { source, api } = setup();
  const screen = new FoldersScreen(source, api, 'editor');

  await screen.load();

  assert.equal(screen.isEditor(), true);
  const rows = screen.getFolders();
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => r.canRename),
    [true, true],
  );
});

test('1.1: after a successful rename the screen re-reads and shows the new name', async () => {
  const { store, source, api } = setup();
  const screen = new FoldersScreen(source, api, 'editor');

  await screen.load();
  assert.equal(screen.getFolders().find((r) => r.folder.id === 'f2')?.folder.name, 'Drafts');

  const outcome = await screen.rename('f2', '  Monthly Reports  ');

  assert.equal(outcome.status, 'saved');
  // The store persisted the trimmed name.
  assert.equal(store.get('f2')?.name, 'Monthly Reports');
  // The screen re-read from the source, so its shown row now has the new name.
  assert.equal(screen.getFolders().find((r) => r.folder.id === 'f2')?.folder.name, 'Monthly Reports');
});

test('1.9: a member without editor permission cannot rename', async () => {
  const { store, source, api } = setup();
  const screen = new FoldersScreen(source, api, 'member');

  await screen.load();
  assert.equal(screen.isEditor(), false);

  // The rename action is hidden for every folder.
  assert.deepEqual(
    screen.getFolders().map((r) => r.canRename),
    [false, false],
  );

  const outcome = await screen.rename('f1', 'Hacked');

  // Refused: no API request was sent and the store is unchanged.
  assert.equal(outcome.status, 'forbidden');
  assert.equal(api.calls, 0);
  assert.equal(store.get('f1')?.name, 'Reports');
});

test('an editor whose rename is refused (duplicate sibling) still shows the original name', async () => {
  const { store, source, api } = setup();
  const screen = new FoldersScreen(source, api, 'editor');

  await screen.load();

  const outcome = await screen.rename('f2', 'REPORTS');

  assert.equal(outcome.status, 'refused');
  if (outcome.status === 'refused') {
    assert.equal(outcome.message, 'A folder with this name already exists');
  }
  // The shown row keeps the original name, and nothing was saved.
  assert.equal(screen.getFolders().find((r) => r.folder.id === 'f2')?.folder.name, 'Drafts');
  assert.equal(store.get('f2')?.name, 'Drafts');
});
