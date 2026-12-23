import type { BackupDir } from '../../src/backup/auto';

const err = (name: string) => new DOMException(name, name);

/** An in-memory folder with the File System Access calls the app uses. */
export class FakeDir {
  files = new Map<string, Blob>();
  access: PermissionState = 'granted';
  onAsk: PermissionState = 'granted';
  gone = false;
  corrupt = false;
  failWrite: string | null = null;
  asked = 0;
  constructor(public name = 'Hub Backups') {}
  get dir() { return this as unknown as BackupDir; }
  isSameEntry(o: unknown) { return Promise.resolve(o === this); }
  queryPermission() { return Promise.resolve(this.access); }
  requestPermission() { this.asked++; this.access = this.onAsk; return Promise.resolve(this.access); }
  async getFileHandle(name: string, o: { create?: boolean } = {}) {
    if (this.gone) throw err('NotFoundError');
    if (!this.files.has(name)) {
      if (!o.create) throw err('NotFoundError');
      this.files.set(name, new Blob([]));
    }
    let next: Blob;
    return {
      createWritable: async () => ({
        write: async (b: Blob) => { if (this.failWrite) throw err(this.failWrite); next = b; },
        close: async () => { this.files.set(name, this.corrupt ? new Blob(['{"broken":']) : next); },
      }),
      getFile: async () => this.files.get(name)!,
    };
  }
  async removeEntry(name: string) { if (!this.files.delete(name)) throw err('NotFoundError'); }
}
