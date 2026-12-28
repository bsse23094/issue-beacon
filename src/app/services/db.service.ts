import { Injectable } from '@angular/core';
import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { Issue } from '../models';

export interface PaginationLinks {
  first?: string;
  prev?: string;
  next?: string;
  last?: string;
}
export interface CachedIssuePage {
  key: string;
  issues: Issue[];
  links: PaginationLinks;
  cachedAt: number;
}

interface IssueExplorerDB extends DBSchema {
  // Retain the old store, but don't use mixed legacy repository records as page results.
  issues: {
    key: number;
    value: Issue & { cachedAt: number; repoKey: string };
    indexes: { 'by-repo': string };
  };
  issuePages: {
    key: string;
    value: CachedIssuePage;
    indexes: { 'by-time': number };
  };
}

@Injectable({ providedIn: 'root' })
export class DbService {
  private dbPromise?: Promise<IDBPDatabase<IssueExplorerDB>>;
  private readonly MAX_PAGES = 100;
  readonly freshDuration = 5 * 60 * 1000;
  readonly staleDuration = 24 * 60 * 60 * 1000;

  // Lazy initialization ensures unavailable IndexedDB never prevents public browsing.
  private database(): Promise<IDBPDatabase<IssueExplorerDB>> {
    if (!this.dbPromise) {
      let rejectBlocked: (reason: Error) => void = () => {};
      const blocked = new Promise<never>((_, reject) => { rejectBlocked = reject; });
      let abandoned = false;
      const opening = openDB<IssueExplorerDB>('github-issue-explorer', 2, {
        blocked() {
          abandoned = true;
          rejectBlocked(new Error('Cache upgrade blocked by another tab'));
        },
        upgrade(db) {
          if (!db.objectStoreNames.contains('issues')) {
            const store = db.createObjectStore('issues', { keyPath: 'id' });
            store.createIndex('by-repo', 'repoKey');
          }
          if (!db.objectStoreNames.contains('issuePages')) {
            const pages = db.createObjectStore('issuePages', { keyPath: 'key' });
            pages.createIndex('by-time', 'cachedAt');
          }
        }
      }).then(db => {
        if (abandoned) {
          db.close();
          throw new Error('Cache upgrade abandoned');
        }
        db.addEventListener('versionchange', () => {
          db.close();
          this.dbPromise = undefined;
        });
        return db;
      });
      this.dbPromise = Promise.race([opening, blocked]).catch(error => {
        this.dbPromise = undefined;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async cacheIssue(owner: string, repo: string, issue: Issue): Promise<void> {
    const db = await this.database();
    await db.put('issues', { ...issue, cachedAt: Date.now(), repoKey: `${owner}/${repo}` });
  }

  async cacheIssuePage(page: CachedIssuePage): Promise<void> {
    const db = await this.database();
    const tx = db.transaction('issuePages', 'readwrite');
    await tx.store.put(page);
    const count = await tx.store.count();
    if (count > this.MAX_PAGES) {
      const keys = await tx.store.index('by-time').getAllKeys(undefined, count - this.MAX_PAGES);
      for (const key of keys) await tx.store.delete(key);
    }
    await tx.done;
  }

  async getCachedIssuePage(key: string): Promise<CachedIssuePage | null> {
    const db = await this.database();
    const page = await db.get('issuePages', key);
    if (!page || !Array.isArray(page.issues) || !page.links || !Number.isFinite(page.cachedAt)) return null;
    const age = Date.now() - page.cachedAt;
    return age >= 0 && age <= this.staleDuration ? page : null;
  }

  async clearCache(): Promise<void> {
    const db = await this.database();
    const tx = db.transaction(['issues', 'issuePages'], 'readwrite');
    await Promise.all([tx.objectStore('issues').clear(), tx.objectStore('issuePages').clear(), tx.done]);
  }
}
