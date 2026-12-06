/** Undo/redo for setting edits. Rapid edits of the same setting (slider drags, typing) collapse into one step. */
export interface Edit {
  path: string;
  key: string;
  before: unknown;
  after: unknown;
  at: number;
}

const MERGE_MS = 800;
const LIMIT = 200;

export class EditHistory {
  private past: Edit[] = [];
  private future: Edit[] = [];

  push(e: Omit<Edit, "at"> & { at?: number }): void {
    const edit: Edit = { ...e, at: e.at ?? Date.now() };
    const last = this.past[this.past.length - 1];
    // never merge into an older step while a redo branch exists (edit x, edit y, undo y, edit x must stay two steps)
    if (this.future.length === 0 && last && last.path === edit.path && last.key === edit.key && edit.at - last.at < MERGE_MS) {
      last.after = edit.after;
      last.at = edit.at;
    } else {
      this.past.push(edit);
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.future = [];
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Returns the edit to reverse (apply `before`), or null. */
  undo(): Edit | null {
    const e = this.past.pop();
    if (!e) return null;
    this.future.push(e);
    return e;
  }

  /** Returns the edit to replay (apply `after`), or null. */
  redo(): Edit | null {
    const e = this.future.pop();
    if (!e) return null;
    this.past.push(e);
    return e;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
