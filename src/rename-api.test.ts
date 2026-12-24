import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpRenameApi } from './rename-api.ts';

interface CapturedRequest {
  url: string;
  method: string;
  body: string | undefined;
}

/** A fetch stub that records the request and answers with the given status/body. */
function fakeFetch(status: number, body: unknown, calls: CapturedRequest[]): typeof fetch {
  const impl = async (url: unknown, init?: { method?: string; body?: string }) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    };
  };
  return impl as unknown as typeof fetch;
}

test('a successful rename sends PATCH with the JSON body and returns the updated folder', async () => {
  const calls: CapturedRequest[] = [];
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(200, { id: 'f1', name: 'New', parentId: null }, calls),
  );

  const result = await api.renameFolder('f1', 'New');

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.folder.name, 'New');
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.com/knowledge/folders/f1');
  assert.equal(calls[0].method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), { name: 'New' });
});

test('a folder id is URL-encoded in the request path', async () => {
  const calls: CapturedRequest[] = [];
  const api = new HttpRenameApi('https://example.com', fakeFetch(200, { id: 'a/b', name: 'X' }, calls));

  await api.renameFolder('a/b', 'X');

  assert.equal(calls[0].url, 'https://example.com/knowledge/folders/a%2Fb');
});

test('a 409 duplicate returns the backend message', async () => {
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(409, { message: 'A folder with this name already exists' }, []),
  );

  const result = await api.renameFolder('f1', 'Dup');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 409);
    assert.equal(result.message, 'A folder with this name already exists');
  }
});

test('a 400 refusal returns the backend message', async () => {
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(400, { message: 'A folder name is required' }, []),
  );

  const result = await api.renameFolder('f1', '   ');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 400);
    assert.equal(result.message, 'A folder name is required');
  }
});

test('a 403 non-editor refusal returns the backend message', async () => {
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(403, { message: 'Forbidden' }, []),
  );

  const result = await api.renameFolder('f1', 'X');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 403);
    assert.equal(result.message, 'Forbidden');
  }
});

test('a 404 returns the backend message', async () => {
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(404, { message: 'Folder not found' }, []),
  );

  const result = await api.renameFolder('missing', 'X');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 404);
    assert.equal(result.message, 'Folder not found');
  }
});

test('a 500 save failure returns the status so the dialog can show a generic error', async () => {
  const api = new HttpRenameApi(
    'https://example.com',
    fakeFetch(500, { message: 'Internal error' }, []),
  );

  const result = await api.renameFolder('f1', 'X');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 500);
  }
});

test('a body without a message field yields an empty message', async () => {
  const api = new HttpRenameApi('https://example.com', fakeFetch(400, {}, []));

  const result = await api.renameFolder('f1', 'X');

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.message, '');
  }
});
