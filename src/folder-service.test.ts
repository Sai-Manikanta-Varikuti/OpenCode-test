import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore } from './folder-store.ts';
import type { KnowledgeFolder } from './folder-store.ts';
import { FolderService, MAX_FOLDER_NAME_LENGTH } from './folder-service.ts';
import type { RenameCaller } from './folder-service.ts';

function folder(partial: Partial<KnowledgeFolder> & { id: string; name: string }): KnowledgeFolder {
  return {
    parentId: null,
    contents: { files: [], notes: [] },
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

/** A project editor may rename (criterion 1.9). */
const editor: RenameCaller = { isEditor: true };
/** A member without editor permission may not (criterion 1.9). */
const member: RenameCaller = { isEditor: false };

// ---------------------------------------------------------------------------
// Unit tests: each refusal the name rules produce, and the 100-char boundary.
// ---------------------------------------------------------------------------

test('1.3: an empty name is refused with "A folder name is required" and the original name is kept', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const result = service.rename('f1', '', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'empty');
    assert.equal(result.message, 'A folder name is required');
  }
  assert.equal(reports.name, 'Reports');
});

test('1.3: a whitespace-only name is refused as empty with "A folder name is required"', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const result = service.rename('f1', '   \t  ', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'empty');
    assert.equal(result.message, 'A folder name is required');
  }
  assert.equal(reports.name, 'Reports');
});

test('1.6: a 101-character name is refused with "Folder names can be at most 100 characters"', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const result = service.rename('f1', 'a'.repeat(101), editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'too_long');
    assert.equal(result.message, 'Folder names can be at most 100 characters');
  }
  assert.equal(reports.name, 'Reports');
});

test('1.6: a 100-character name is accepted (the boundary)', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));
  const name = 'a'.repeat(MAX_FOLDER_NAME_LENGTH);

  const result = service.rename('f1', name, editor);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.folder.name, name);
  }
  assert.equal(reports.name, name);
});

test('1.4: a name equal to an existing sibling is refused and the original name is kept', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const drafts = folder({ id: 'f2', name: 'Drafts' });
  const service = new FolderService(new FolderStore([reports, drafts]));

  const result = service.rename('f2', 'Reports', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'duplicate');
    assert.equal(result.message, 'A folder with this name already exists');
  }
  assert.equal(drafts.name, 'Drafts');
});

test('1.5: a name that differs from a sibling only by capital letters is refused', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const drafts = folder({ id: 'f2', name: 'Drafts' });
  const service = new FolderService(new FolderStore([reports, drafts]));

  const result = service.rename('f2', 'REPORTS', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'duplicate');
    assert.equal(result.message, 'A folder with this name already exists');
  }
  assert.equal(drafts.name, 'Drafts');
});

test('the duplicate check is scoped to siblings: the same name under a different parent is allowed', () => {
  const a = folder({ id: 'f1', parentId: 'p1', name: 'Reports' });
  const b = folder({ id: 'f2', parentId: 'p2', name: 'Other' });
  const service = new FolderService(new FolderStore([a, b]));

  const result = service.rename('f2', 'Reports', editor);

  assert.equal(result.ok, true);
  assert.equal(b.name, 'Reports');
});

test('surrounding whitespace is trimmed before the empty and length checks and before saving', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const result = service.rename('f1', '  New Name  ', editor);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.folder.name, 'New Name');
  }
  assert.equal(reports.name, 'New Name');
});

// ---------------------------------------------------------------------------
// Integration tests: permission behaviour and store interaction.
// ---------------------------------------------------------------------------

test('1.9: a non-editor is refused while an editor is accepted (integration)', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const refused = service.rename('f1', 'New Name', member);

  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.equal(refused.code, 'not_editor');
  }
  assert.equal(reports.name, 'Reports');

  const accepted = service.rename('f1', 'New Name', editor);

  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.equal(accepted.folder.name, 'New Name');
  }
  assert.equal(reports.name, 'New Name');
});

test('a valid, unused name returns the updated folder (integration)', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const service = new FolderService(new FolderStore([reports]));

  const result = service.rename('f1', 'Quarterly Reports', editor);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.folder.id, 'f1');
    assert.equal(result.folder.name, 'Quarterly Reports');
    assert.equal(result.folder.parentId, null);
  }
});

test('1.10: two editor renames of the same folder leave the later name, with no duplicate or lost record', () => {
  const target = folder({ id: 'f1', name: 'Original' });
  const sibling = folder({ id: 'f2', name: 'Sibling' });
  const store = new FolderStore([target, sibling]);
  const service = new FolderService(store);

  const first = service.rename('f1', 'Alpha', editor);
  const second = service.rename('f1', 'Beta', editor);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(target.name, 'Beta');
  assert.equal(store.list().length, 2);
  assert.equal(store.list().filter((f) => f.id === 'f1').length, 1);
});

test('renaming a folder that no longer exists is refused with not_found', () => {
  const service = new FolderService(new FolderStore());

  const result = service.rename('missing', 'Anything', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'not_found');
  }
});

// ---------------------------------------------------------------------------
// Fault-injected integration test: a store failure keeps the original name.
// ---------------------------------------------------------------------------

/** A store whose rename always fails, to simulate a persistence failure (1.8). */
class FailingStore extends FolderStore {
  rename(): never {
    throw new Error('simulated store failure');
  }
}

test('1.8: when the store fails, the rename returns a save error and the original name is kept', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FailingStore([reports]);
  const service = new FolderService(store);

  const result = service.rename('f1', 'New Name', editor);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'save_failed');
  }
  // The store was not changed: the original name is kept.
  assert.equal(reports.name, 'Reports');
  assert.equal(store.get('f1')?.name, 'Reports');
});
