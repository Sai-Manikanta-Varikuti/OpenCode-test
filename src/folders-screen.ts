import type { KnowledgeFolder } from './folder-store.ts';
import type { RenameApi } from './rename-api.ts';
import { RenameDialog } from './rename-dialog.ts';

/**
 * The viewer's role, which decides whether the rename action is shown (1.9):
 * a project editor may rename a folder; a member without editor permission
 * may not.
 */
export type ViewerRole = 'editor' | 'member';

/**
 * Supplies the folders the screen shows. The screen re-reads from this source
 * after an accepted rename so the new name is shown (1.1).
 */
export interface FolderSource {
  listFolders(): Promise<KnowledgeFolder[]>;
}

/** A folder as the screen presents it: the record plus whether it may be renamed. */
export interface FolderRow {
  folder: KnowledgeFolder;
  /** True when the viewer may rename this folder (1.9). */
  canRename: boolean;
}

/** What happened after the editor (or member) used the rename action. */
export type ScreenRenameOutcome =
  | { status: 'saved'; folder: KnowledgeFolder }
  | { status: 'forbidden' }
  | { status: 'refused'; message: string }
  | { status: 'error'; message: string };

/**
 * The Knowledge folders screen (work item QAK01-5).
 *
 * - Lists the project's Knowledge folders.
 * - Shows a rename action on each folder a project editor can edit, and hides
 *   it for members without editor permission (1.9).
 * - After an accepted rename, re-reads the folders from the source so the new
 *   name is shown (1.1).
 *
 * Like the rename dialog, this class is framework-agnostic: it holds only the
 * screen's state and logic, so a view can bind it to whatever UI renders the
 * folder list.
 */
export class FoldersScreen {
  private readonly source: FolderSource;
  private readonly viewerRole: ViewerRole;
  private readonly dialog: RenameDialog;

  private folders: KnowledgeFolder[] = [];

  constructor(source: FolderSource, api: RenameApi, viewerRole: ViewerRole) {
    this.source = source;
    this.viewerRole = viewerRole;
    this.dialog = new RenameDialog(api);
  }

  /** Whether the viewer is a project editor and may rename folders (1.9). */
  isEditor(): boolean {
    return this.viewerRole === 'editor';
  }

  /** Loads (or refreshes) the folder list from the source. */
  async load(): Promise<void> {
    this.folders = await this.source.listFolders();
  }

  /** The folders the screen currently shows, each with its rename affordance. */
  getFolders(): FolderRow[] {
    return this.folders.map((folder) => ({
      folder,
      canRename: this.isEditor(),
    }));
  }

  /**
   * The rename action on a folder. For a project editor it opens the dialog
   * pre-filled with the folder's current name, submits the new name, and on
   * success re-reads the folders so the new name is shown (1.1). For a member
   * without editor permission it refuses without opening the dialog or sending
   * any request (1.9).
   */
  async rename(folderId: string, newName: string): Promise<ScreenRenameOutcome> {
    if (!this.isEditor()) {
      return { status: 'forbidden' };
    }

    const folder = this.folders.find((f) => f.id === folderId);
    if (folder === undefined) {
      return { status: 'error', message: 'Folder not found' };
    }

    this.dialog.open({ id: folder.id, name: folder.name });
    const outcome = await this.dialog.submit(newName);

    if (outcome.status === 'saved') {
      // Re-read from the source so the saved name is shown (1.1). The source
      // is the authority: the dialog's returned folder is not reused directly.
      await this.load();
      return { status: 'saved', folder: outcome.folder };
    }
    if (outcome.status === 'refused') {
      return { status: 'refused', message: outcome.message };
    }
    return { status: 'error', message: outcome.message };
  }
}
