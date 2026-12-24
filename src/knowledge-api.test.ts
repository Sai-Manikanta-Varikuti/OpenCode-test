import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import { FolderStore } from './folder-store.ts';
import type { KnowledgeFolder } from './folder-store.ts';
import { FolderService } from './folder-service.ts';
import type { RenameCaller } from './folder-service.ts';
import { KnowledgeApi } from './knowledge-api.ts';
import type { CallerResolver } from './knowledge-api.ts';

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

/** A store whose rename always fails, to simulate a persistence failure (1.8). */
class FailingStore extends FolderStore {
  rename(): never {
    throw new Error('simulated store failure');
  }
}

interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

/** Starts the API wired to the given service and caller, on an ephemeral port. */
async function startServer(service: FolderService, resolveCaller: CallerResolver): Promise<TestServer> {
  const api = new KnowledgeApi({ service, resolveCaller });
  const server: Server = createServer((req: IncomingMessage, res) => {
    void api.handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

/** Issues the PATCH rename request and returns the raw HTTP response. */
function patchRename(baseUrl: string, folderId: string, name: string): Promise<Response> {
  return fetch(`${baseUrl}/knowledge/folders/${encodeURIComponent(folderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

test('1.1: a valid, unused name returns 200 with the updated folder', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f1', 'Quarterly Reports');

    assert.equal(response.status, 200);
    const body = (await response.json()) as KnowledgeFolder;
    assert.equal(body.id, 'f1');
    assert.equal(body.name, 'Quarterly Reports');
    assert.equal(body.parentId, null);
    // The store was updated, so a refresh would show the new name.
    assert.equal(store.get('f1')?.name, 'Quarterly Reports');
  } finally {
    await server.close();
  }
});

test('1.3: an empty name maps to 400 "A folder name is required"', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f1', '');

    assert.equal(response.status, 400);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'A folder name is required');
    assert.equal(store.get('f1')?.name, 'Reports');
  } finally {
    await server.close();
  }
});

test('1.3: a whitespace-only name maps to 400 "A folder name is required"', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f1', '   \t  ');

    assert.equal(response.status, 400);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'A folder name is required');
    assert.equal(store.get('f1')?.name, 'Reports');
  } finally {
    await server.close();
  }
});

test('1.6: a 101-character name maps to 400 "Folder names can be at most 100 characters"', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f1', 'a'.repeat(101));

    assert.equal(response.status, 400);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'Folder names can be at most 100 characters');
    assert.equal(store.get('f1')?.name, 'Reports');
  } finally {
    await server.close();
  }
});

test('1.4: a duplicate name maps to 409 "A folder with this name already exists" and keeps the original name', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const drafts = folder({ id: 'f2', name: 'Drafts' });
  const store = new FolderStore([reports, drafts]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f2', 'Reports');

    assert.equal(response.status, 409);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'A folder with this name already exists');
    assert.equal(store.get('f2')?.name, 'Drafts');
  } finally {
    await server.close();
  }
});

test('1.5: a case-only-differing name maps to 409 "A folder with this name already exists"', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const drafts = folder({ id: 'f2', name: 'Drafts' });
  const store = new FolderStore([reports, drafts]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f2', 'REPORTS');

    assert.equal(response.status, 409);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'A folder with this name already exists');
    assert.equal(store.get('f2')?.name, 'Drafts');
  } finally {
    await server.close();
  }
});

test('1.9: a non-editor maps to 403 and keeps the original name', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FolderStore([reports]);
  const server = await startServer(new FolderService(store), () => member);
  try {
    const response = await patchRename(server.baseUrl, 'f1', 'New Name');

    assert.equal(response.status, 403);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'Only project editors can rename folders');
    assert.equal(store.get('f1')?.name, 'Reports');
  } finally {
    await server.close();
  }
});

test('a folder that no longer exists maps to 404 "Folder not found"', async () => {
  const store = new FolderStore();
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'missing', 'Anything');

    assert.equal(response.status, 404);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'Folder not found');
  } finally {
    await server.close();
  }
});

test('1.8: a save failure maps to 500 and keeps the original name', async () => {
  const reports = folder({ id: 'f1', name: 'Reports' });
  const store = new FailingStore([reports]);
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const response = await patchRename(server.baseUrl, 'f1', 'New Name');

    assert.equal(response.status, 500);
    const body = (await response.json()) as { message: string };
    assert.equal(body.message, 'Could not save the rename. Please try again.');
    assert.equal(store.get('f1')?.name, 'Reports');
  } finally {
    await server.close();
  }
});

test('a request that is not PATCH /knowledge/folders/{id} maps to 404', async () => {
  const store = new FolderStore();
  const server = await startServer(new FolderService(store), () => editor);
  try {
    const wrongPath = await fetch(`${server.baseUrl}/knowledge/folders`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    assert.equal(wrongPath.status, 404);

    const wrongMethod = await fetch(`${server.baseUrl}/knowledge/folders/f1`, {
      method: 'GET',
    });
    assert.equal(wrongMethod.status, 404);
  } finally {
    await server.close();
  }
});
