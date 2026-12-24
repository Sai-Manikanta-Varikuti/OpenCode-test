import type { KnowledgeFolder } from './folder-store.ts';
import type { RenameApi, RenameApiResult } from './rename-api.ts';

/**
 * The exact messages the rename dialog shows. The first three match the
 * backend's refusal messages; the last is the dialog's own generic message
 * for a save failure (criterion 1.8).
 */
export const RENAME_MESSAGES = {
  /** Shown when the submitted name is empty or only whitespace (1.3). */
  required: 'A folder name is required',
  /** Shown when the name is already used by a sibling (1.4, 1.5). */
  duplicate: 'A folder with this name already exists',
  /** Shown when the name is longer than 100 characters (1.6). */
  tooLong: 'Folder names can be at most 100 characters',
  /** Shown when the rename cannot be saved (1.8). */
  saveFailed: 'Could not save the rename. Please try again.',
} as const;

/** A folder name can be at most 100 characters (criterion 1.6). */
export const MAX_FOLDER_NAME_LENGTH = 100;

/** The folder the dialog renames: just the id and current name it needs. */
export interface RenameDialogFolder {
  id: string;
  name: string;
}

/** What happened after the editor pressed Save. */
export type RenameSubmitOutcome =
  | { status: 'saved'; folder: KnowledgeFolder }
  | { status: 'refused'; message: string }
  | { status: 'error'; message: string };

/**
 * The rename dialog: collects a folder's new name and reports what happened.
 *
 * - Opens pre-filled with the folder's current name (1.2).
 * - Save trims surrounding whitespace before checking for empty (1.3) and
 *   before the length check (1.6), then submits via the rename API; a refusal
 *   or save failure is shown and the original name is kept (1.4, 1.5, 1.8).
 * - Cancel closes without sending any request, keeping the original name (1.7).
 *
 * This class is framework-agnostic: it holds only the dialog's state and
 * logic, so a screen can bind it to whatever UI renders the form.
 */
export class RenameDialog {
  private readonly api: RenameApi;

  private folderId: string | null = null;
  private fieldValue = '';
  private currentName = '';
  private message: string | null = null;
  private openState = false;

  constructor(api: RenameApi) {
    this.api = api;
  }

  /** Opens the dialog pre-filled with the folder's current name (1.2). */
  open(folder: RenameDialogFolder): void {
    this.folderId = folder.id;
    this.fieldValue = folder.name;
    this.currentName = folder.name;
    this.message = null;
    this.openState = true;
  }

  isOpen(): boolean {
    return this.openState;
  }

  /** The value shown in the name field. */
  getName(): string {
    return this.fieldValue;
  }

  /** Sets the name field (the editor typed). */
  setField(value: string): void {
    this.fieldValue = value;
  }

  /**
   * The folder's current name: the name confirmed by the backend, which the
   * dialog keeps on every refusal, error and cancel (1.4, 1.7, 1.8).
   */
  getCurrentName(): string {
    return this.currentName;
  }

  /** The message currently shown, or null when there is none. */
  getMessage(): string | null {
    return this.message;
  }

  /**
   * Cancel closes without sending any request, so the original name is kept
   * (1.7).
   */
  cancel(): void {
    this.openState = false;
    this.folderId = null;
    this.fieldValue = '';
    this.message = null;
  }

  /**
   * Save submits the new name (1.3–1.6, 1.8). The value is trimmed before the
   * empty check and the length check, so a whitespace-only name is refused as
   * empty (1.3) and surrounding whitespace does not count toward the
   * 100-character limit (1.6). The trimmed value is what the backend receives.
   */
  async submit(input: string = this.fieldValue): Promise<RenameSubmitOutcome> {
    this.fieldValue = input;
    const trimmed = input.trim();

    if (trimmed.length === 0) {
      this.message = RENAME_MESSAGES.required;
      return { status: 'refused', message: RENAME_MESSAGES.required };
    }

    if (trimmed.length > MAX_FOLDER_NAME_LENGTH) {
      this.message = RENAME_MESSAGES.tooLong;
      return { status: 'refused', message: RENAME_MESSAGES.tooLong };
    }

    if (this.folderId === null) {
      // A Save with no open folder cannot happen through normal use, but fail
      // safely as an error rather than throwing.
      this.message = RENAME_MESSAGES.saveFailed;
      return { status: 'error', message: RENAME_MESSAGES.saveFailed };
    }

    try {
      const result: RenameApiResult = await this.api.renameFolder(this.folderId, trimmed);

      if (result.ok) {
        this.currentName = result.folder.name;
        this.fieldValue = result.folder.name;
        this.message = null;
        this.openState = false;
        return { status: 'saved', folder: result.folder };
      }

      if (result.status >= 500) {
        this.message = RENAME_MESSAGES.saveFailed;
        return { status: 'error', message: RENAME_MESSAGES.saveFailed };
      }

      this.message = result.message;
      return { status: 'refused', message: result.message };
    } catch {
      this.message = RENAME_MESSAGES.saveFailed;
      return { status: 'error', message: RENAME_MESSAGES.saveFailed };
    }
  }
}
