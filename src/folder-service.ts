/**
 * The Knowledge folder service.
 *
 * Implements the rename operation (work item QAK01-2): checks the caller is a
 * project editor, validates the new name, and persists it through the folder
 * store. Every rule Requirement 1 names is enforced here, before any write, so
 * a refused rename never touches the store and the original name is kept.
 */

import { FolderStore } from './folder-store.ts';
import type { KnowledgeFolder } from './folder-store.ts';

/** A folder name can be at most 100 characters (criterion 1.6). */
export const MAX_FOLDER_NAME_LENGTH = 100;

/** The exact messages the rename operation returns for each refusal. */
export const RENAME_SERVICE_MESSAGES = {
  /** Shown when the submitted name is empty or only whitespace (1.3). */
  required: 'A folder name is required',
  /** Shown when the name is already used by a sibling (1.4, 1.5). */
  duplicate: 'A folder with this name already exists',
  /** Shown when the name is longer than 100 characters (1.6). */
  tooLong: 'Folder names can be at most 100 characters',
  /** Shown when the caller is not a project editor (1.9). */
  notEditor: 'Only project editors can rename folders',
  /** Shown when the folder no longer exists when the rename arrives. */
  notFound: 'Folder not found',
  /** Shown when the rename cannot be saved (1.8). */
  saveFailed: 'Could not save the rename. Please try again.',
} as const;

/** Why a rename was refused. */
export type RenameRefusalCode =
  | 'empty'
  | 'too_long'
  | 'duplicate'
  | 'not_editor'
  | 'not_found'
  | 'save_failed';

/** The outcome of a rename: the updated folder, or a refusal carrying a code and message. */
export type RenameOutcome =
  | { ok: true; folder: KnowledgeFolder }
  | { ok: false; code: RenameRefusalCode; message: string };

/** Who is making the rename, and whether they may (criterion 1.9). */
export interface RenameCaller {
  /** True when the caller is a project editor, false for a member without editor permission. */
  isEditor: boolean;
}

/** Compares two names ignoring letter case, the uniqueness rule (1.4, 1.5). */
function namesMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export class FolderService {
  private readonly store: FolderStore;

  constructor(store: FolderStore) {
    this.store = store;
  }

  /**
   * Renames a folder (Requirement 1).
   *
   * Checks, in order: the caller is a project editor (1.9); the name is
   * non-empty after trimming (1.3); it is at most 100 characters (1.6); and it
   * is unique among siblings ignoring letter case (1.4, 1.5). The duplicate and
   * length checks run before any write, so a refused rename never touches the
   * store. The store re-enforces uniqueness so two racing renames cannot store
   * case-only-differing sibling names (1.10). On any store failure the rename
   * returns a save error and the store is left unchanged (1.8).
   */
  rename(folderId: string, name: string, caller: RenameCaller): RenameOutcome {
    if (!caller.isEditor) {
      return { ok: false, code: 'not_editor', message: RENAME_SERVICE_MESSAGES.notEditor };
    }

    const trimmed = name.trim();

    if (trimmed.length === 0) {
      return { ok: false, code: 'empty', message: RENAME_SERVICE_MESSAGES.required };
    }

    if (trimmed.length > MAX_FOLDER_NAME_LENGTH) {
      return { ok: false, code: 'too_long', message: RENAME_SERVICE_MESSAGES.tooLong };
    }

    const folder = this.store.get(folderId);
    if (folder === undefined) {
      return { ok: false, code: 'not_found', message: RENAME_SERVICE_MESSAGES.notFound };
    }

    // Duplicate check among siblings, ignoring letter case (1.4, 1.5). This runs
    // before the write; the store re-checks it so a race still cannot store two
    // sibling names that differ only by case (1.10).
    for (const other of this.store.list()) {
      if (other.id === folder.id) continue;
      if (other.parentId !== folder.parentId) continue;
      if (namesMatch(other.name, trimmed)) {
        return { ok: false, code: 'duplicate', message: RENAME_SERVICE_MESSAGES.duplicate };
      }
    }

    try {
      const result = this.store.rename(folderId, trimmed);
      if (result.ok) {
        return { ok: true, folder: result.folder };
      }
      // The store refused (a race to a duplicate, or the folder was deleted in
      // between): pass its code and message through.
      return { ok: false, code: result.code, message: result.message };
    } catch {
      // A store failure (e.g. the persistence write failed) is a save error and
      // leaves the store unchanged (1.8).
      return { ok: false, code: 'save_failed', message: RENAME_SERVICE_MESSAGES.saveFailed };
    }
  }
}
