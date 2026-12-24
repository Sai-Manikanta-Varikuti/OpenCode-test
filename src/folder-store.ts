/**
 * The Knowledge folder store.
 *
 * Holds one record per folder and guarantees that two folders under the same
 * parent cannot have names that differ only by letter case (work item QAK01-1,
 * acceptance criteria 1.4, 1.5 and 1.10).
 *
 * Scope: this store only enforces sibling-name uniqueness. The other rename
 * rules (non-empty after trimming, at most 100 characters, editor permission)
 * belong to the folder service, which calls this store.
 */

/** A Knowledge folder record. Only `name` and `updatedAt` change on rename. */
export interface KnowledgeFolder {
  /** Stable identifier; unchanged by rename. */
  id: string;
  /** The folder's parent; null for a top-level folder. Unchanged by rename. */
  parentId: string | null;
  /** The human name. Case-insensitively unique among siblings. */
  name: string;
  /** The files and notes inside the folder. Never read or changed by rename. */
  contents: unknown;
  /** Creation time, epoch milliseconds. Unchanged by rename. */
  createdAt: number;
  /** Last-update time, epoch milliseconds. Changes on rename. */
  updatedAt: number;
}

export type RenameErrorCode = 'not_found' | 'duplicate';

export type RenameResult =
  | { ok: true; folder: KnowledgeFolder }
  | { ok: false; code: RenameErrorCode; message: string };

export interface FolderStoreOptions {
  /**
   * Supplies the current time, epoch milliseconds. Defaults to `Date.now`.
   * Injectable so tests can control `updatedAt`.
   */
  now?: () => number;
}

/**
 * Compares two names ignoring letter case, the uniqueness rule the store
 * enforces. Surrounding whitespace is deliberately not trimmed here: the
 * service already trims before it reaches the store (criterion 1.3).
 */
function namesMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export class FolderStore {
  private readonly folders = new Map<string, KnowledgeFolder>();
  private readonly now: () => number;

  /**
   * @param initial pre-existing records to seed the store with. Seeding is
   * test/setup support only; creating folders is out of scope for the rename
   * feature.
   */
  constructor(initial: readonly KnowledgeFolder[] = [], options: FolderStoreOptions = {}) {
    this.now = options.now ?? Date.now;
    for (const folder of initial) {
      this.folders.set(folder.id, folder);
    }
  }

  /** Returns the record with the given id, or `undefined` when absent. */
  get(id: string): KnowledgeFolder | undefined {
    return this.folders.get(id);
  }

  /** Returns every record the store holds. */
  list(): KnowledgeFolder[] {
    return [...this.folders.values()];
  }

  /**
   * Renames a folder. Only `name` and `updatedAt` change; `id`, `parentId`,
   * `contents` and `createdAt` are left exactly as they were.
   *
   * Uniqueness is case-insensitive and scoped to siblings (folders sharing the
   * same `parentId`; top-level folders share `parentId = null`). The folder
   * being renamed is excluded, so renaming the same folder is always a plain
   * overwrite, never a collision (1.10).
   *
   * There is deliberately no version check: a later rename of the same folder
   * wins, and the record is updated in place so no record is duplicated or
   * lost when two renames overlap.
   */
  rename(id: string, name: string): RenameResult {
    const folder = this.folders.get(id);
    if (folder === undefined) {
      return { ok: false, code: 'not_found', message: 'Folder not found' };
    }

    for (const other of this.folders.values()) {
      if (other.id === folder.id) continue;
      if (other.parentId !== folder.parentId) continue;
      if (namesMatch(other.name, name)) {
        return {
          ok: false,
          code: 'duplicate',
          message: 'A folder with this name already exists',
        };
      }
    }

    folder.name = name;
    folder.updatedAt = this.now();

    return { ok: true, folder };
  }
}
