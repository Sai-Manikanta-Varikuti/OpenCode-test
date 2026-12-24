/**
 * The Knowledge API.
 *
 * Exposes the folder-service rename operation as a single HTTP request (work
 * item QAK01-3): `PATCH /knowledge/folders/{folderId}` with body
 * `{ "name": "<new name>" }`. It translates each service outcome into its HTTP
 * response, so a success reaches the client as `200` with the updated folder
 * and every refusal reaches it with the status and message the design names.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { RENAME_SERVICE_MESSAGES } from './folder-service.ts';
import type { FolderService, RenameCaller, RenameRefusalCode } from './folder-service.ts';

/** Resolves the caller making a request to a `RenameCaller` (editor or not). */
export type CallerResolver = (request: IncomingMessage) => RenameCaller;

/** The HTTP status the API returns for each folder-service refusal code. */
export const RENAME_HTTP_STATUS: Record<RenameRefusalCode, number> = {
  /** Name empty or only whitespace (1.3). */
  empty: 400,
  /** Name longer than 100 characters (1.6). */
  too_long: 400,
  /** Name already used by a sibling, equal or case-only (1.4, 1.5). */
  duplicate: 409,
  /** Caller is not a project editor (1.9). */
  not_editor: 403,
  /** The folder no longer exists when the rename arrives. */
  not_found: 404,
  /** The rename could not be saved (1.8). */
  save_failed: 500,
};

/**
 * A convenience resolver that reads editor status from the `X-Is-Editor`
 * request header (true only when it is exactly `"true"`). A real deployment
 * injects its own resolver backed by authentication instead.
 */
export function editorFromRequest(request: IncomingMessage): RenameCaller {
  return { isEditor: request.headers['x-is-editor'] === 'true' };
}

export interface KnowledgeApiOptions {
  /** The folder service the endpoint delegates to. */
  service: FolderService;
  /** Resolves the caller for each request. Defaults to `editorFromRequest`. */
  resolveCaller?: CallerResolver;
}

/**
 * The backend route that receives the rename request. It is the only entry into
 * the backend for this feature, and it delegates all rules to the service, so
 * the API itself holds no rename logic — only the HTTP translation.
 */
export class KnowledgeApi {
  private readonly service: FolderService;
  private readonly resolveCaller: CallerResolver;

  constructor(options: KnowledgeApiOptions) {
    this.service = options.service;
    this.resolveCaller = options.resolveCaller ?? editorFromRequest;
  }

  /** Handles one request and writes the HTTP response. */
  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const route = parseRenameRoute(request.method, request.url);
      if (route === null) {
        return writeJson(response, 404, { message: RENAME_SERVICE_MESSAGES.notFound });
      }

      const name = await readName(request);
      // A missing, non-string, or unparseable name is refused as "required" (1.3).
      if (name === undefined) {
        return writeJson(response, 400, { message: RENAME_SERVICE_MESSAGES.required });
      }

      const outcome = this.service.rename(route.folderId, name, this.resolveCaller(request));
      if (outcome.ok) {
        return writeJson(response, 200, outcome.folder);
      }
      return writeJson(response, RENAME_HTTP_STATUS[outcome.code], { message: outcome.message });
    } catch {
      // Any unexpected error (a body-stream failure, a throwing resolver) is
      // reported as a generic server error, keeping the store untouched (1.8).
      return writeJson(response, 500, { message: RENAME_SERVICE_MESSAGES.saveFailed });
    }
  }
}

/**
 * Matches `PATCH /knowledge/folders/{folderId}` and returns the decoded
 * `folderId`, or `null` for anything that is not this request.
 */
function parseRenameRoute(
  method: string | undefined,
  url: string | undefined,
): { folderId: string } | null {
  if (method !== 'PATCH' || url === undefined) {
    return null;
  }
  const path = url.split('?')[0];
  const match = /^\/knowledge\/folders\/([^/]+)\/?$/.exec(path);
  if (match === null) {
    return null;
  }
  let folderId: string;
  try {
    folderId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return folderId === '' ? null : { folderId };
}

/**
 * Reads the request body and returns the `name` string from its JSON, or
 * `undefined` when the body is empty, is not valid JSON, or has no string
 * `name` field. Never throws: a refusal is mapped by the caller to `400`.
 */
async function readName(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  const name = (parsed as { name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

/** Writes a JSON response with the given status and body. */
function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(body));
}
