import type { KnowledgeFolder } from './folder-store.ts';

/**
 * The outcome of a rename request as the client sees it: either the updated
 * folder, or a refusal carrying the HTTP status the backend answered with and
 * the message it returned in the body.
 */
export type RenameApiResult =
  | { ok: true; folder: KnowledgeFolder }
  | { ok: false; status: number; message: string };

/**
 * The client's view of the Knowledge API rename endpoint
 * (`PATCH /knowledge/folders/{folderId}` with body `{ "name": "<new name>" }`).
 * The rename dialog depends on this seam, so tests can supply a fake and a
 * real client supplies {@link HttpRenameApi}.
 */
export interface RenameApi {
  renameFolder(folderId: string, name: string): Promise<RenameApiResult>;
}

/** A fetch-based {@link RenameApi} that talks to the Knowledge API. */
export class HttpRenameApi implements RenameApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  async renameFolder(folderId: string, name: string): Promise<RenameApiResult> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/knowledge/folders/${encodeURIComponent(folderId)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      },
    );

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (response.ok) {
      // On success the backend returns the updated folder (design: 200).
      return { ok: true, folder: body as KnowledgeFolder };
    }

    let message = '';
    if (body !== null && typeof body === 'object') {
      const candidate = (body as { message?: unknown }).message;
      if (typeof candidate === 'string') {
        message = candidate;
      }
    }

    return { ok: false, status: response.status, message };
  }
}
