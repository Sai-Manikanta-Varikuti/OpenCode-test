import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderStore } from './folder-store.ts';
import type { KnowledgeFolder } from './folder-store.ts';

function folder(partial: Partial<KnowledgeFolder> & { id: string; name: string }): KnowledgeFolder {
  return {
    parentId: null,
    contents: { files: [], notes: [] },
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

test('1.4: a name equal to an existing sibling is refused and the original name is kept', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const drafts = folder({ id: 'f2', name: 'Drafts' });
  const store = new FolderStore([reports, drafts]);

  const result = store.rename('f2', 'Reports');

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
  const store = new FolderStore([reports, drafts]);

  const result = store.rename('f2', 'REPORTS');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'duplicate');
    assert.equal(result.message, 'A folder with this name already exists');
  }
  assert.equal(drafts.name, 'Drafts');
});

test('a name equal to a sibling only differs by case inside the store too', () => {
  // The sibling's existing name already uses a different case than the new one.
  const existing = folder({ id: 'f1', name: 'reports' });
  const target = folder({ id: 'f2', name: 'Drafts' });
  const store = new FolderStore([existing, target]);

  const result = store.rename('f2', 'Reports');

  assert.equal(result.ok, false);
  assert.equal(target.name, 'Drafts');
});

test('uniqueness is scoped to siblings: the same name under a different parent is allowed', () => {
  const parentA = folder({ id: 'f1', parentId: 'p1', name: 'Reports' });
  const parentB = folder({ id: 'f2', parentId: 'p2', name: 'Other' });
  const store = new FolderStore([parentA, parentB]);

  const result = store.rename('f2', 'Reports');

  assert.equal(result.ok, true);
  assert.equal(parentB.name, 'Reports');
});

test('top-level folders share parentId = null, so they are siblings', () => {
  const a = folder({ id: 'f1', parentId: null, name: 'Reports' });
  const b = folder({ id: 'f2', parentId: null, name: 'Drafts' });
  const store = new FolderStore([a, b]);

  const result = store.rename('f2', 'reports');

  assert.equal(result.ok, false);
  assert.equal(b.name, 'Drafts');
});

test('a top-level folder and a child folder with the same name do not collide', () => {
  const top = folder({ id: 'f1', parentId: null, name: 'Reports' });
  const child = folder({ id: 'f2', parentId: 'p1', name: 'Child' });
  const store = new FolderStore([top, child]);

  const result = store.rename('f2', 'Reports');

  assert.equal(result.ok, true);
  assert.equal(child.name, 'Reports');
});

test('renaming the same folder is a plain overwrite, never a sibling collision', () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);

  const result = store.rename('f1', 'reports');

  assert.equal(result.ok, true);
  assert.equal(reports.name, 'reports');
});

test('rename changes only name and updatedAt; id, parentId, contents and createdAt are untouched', () => {
  const sentinel = { files: ['a.md'], notes: ['n1'] };
  const record = folder({
    id: 'f1',
    parentId: 'p1',
    name: 'Old',
    contents: sentinel,
    createdAt: 42,
    updatedAt: 100,
  });
  let t = 1000;
  const store = new FolderStore([record], { now: () => (t += 1) });

  const result = store.rename('f1', 'New');

  assert.equal(result.ok, true);
  assert.equal(record.id, 'f1');
  assert.equal(record.parentId, 'p1');
  assert.equal(record.contents, sentinel);
  assert.equal(record.createdAt, 42);
  assert.equal(record.name, 'New');
  assert.equal(record.updatedAt, 1001);
});

test('renaming a folder that does not exist is refused with not_found', () => {
  const store = new FolderStore();

  const result = store.rename('missing', 'Anything');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'not_found');
  }
});

test('1.10: two overlapping renames of the same folder leave the later name, with no duplicate or lost record', () => {
  const target = folder({ id: 'f1', name: 'Original' });
  const sibling = folder({ id: 'f2', name: 'Sibling' });
  const store = new FolderStore([target, sibling]);

  const first = store.rename('f1', 'Alpha');
  const second = store.rename('f1', 'Beta');

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  // The later submission wins.
  assert.equal(target.name, 'Beta');
  // Exactly one record per id still exists: no duplicate, none lost.
  assert.equal(store.list().length, 2);
  assert.equal(store.list().filter((f) => f.id === 'f1').length, 1);
});

test('when two siblings race to the same name, one wins and the other is refused by the store', () => {
  const a = folder({ id: 'f1', name: 'Alpha' });
  const b = folder({ id: 'f2', name: 'Beta' });
  const store = new FolderStore([a, b]);

  const first = store.rename('f2', 'Shared');
  const second = store.rename('f1', 'Shared');

  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(b.name, 'Shared');
  assert.equal(a.name, 'Alpha');
});
