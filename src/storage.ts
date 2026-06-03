import type { AppData, Project, ReportDraft, WorkItem } from './types';

const emptyData: AppData = {
  projects: [],
  workItems: [],
  reports: [],
};

type StoreName = keyof AppData;
type StoreItem = Project | WorkItem | ReportDraft;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed: ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const data = await loadAppData();
  return data[storeName] as T[];
}

export async function putItem<T extends StoreItem>(storeName: StoreName, item: T): Promise<void> {
  await request<void>(`/api/data/${storeName}/${item.id}`, {
    method: 'PUT',
    body: JSON.stringify(item),
  });
}

export async function deleteItem(storeName: StoreName, id: string): Promise<void> {
  await request<void>(`/api/data/${storeName}/${id}`, {
    method: 'DELETE',
  });
}

export async function clearStore(storeName: StoreName): Promise<void> {
  const data = await loadAppData();
  await replaceAppData({ ...data, [storeName]: [] });
}

export async function loadAppData(): Promise<AppData> {
  const data = await request<AppData>('/api/data');
  if (hasAnyData(data)) {
    return data;
  }

  const legacyData = await loadLegacyIndexedDbData();
  if (hasAnyData(legacyData)) {
    await replaceAppData(legacyData);
    return legacyData;
  }

  return data;
}

export async function replaceAppData(data: AppData): Promise<void> {
  await request<void>('/api/data', {
    method: 'PUT',
    body: JSON.stringify(normalizeAppData(data)),
  });
}

export function normalizeAppData(data?: Partial<AppData>): AppData {
  return {
    projects: data?.projects ?? emptyData.projects,
    workItems: data?.workItems ?? emptyData.workItems,
    reports: data?.reports ?? emptyData.reports,
  };
}

function hasAnyData(data?: AppData): boolean {
  return Boolean(data?.projects.length || data?.workItems.length || data?.reports.length);
}

async function loadLegacyIndexedDbData(): Promise<AppData> {
  if (!('indexedDB' in window)) {
    return emptyData;
  }

  try {
    const db = await openLegacyDatabase();
    const [projects, workItems, reports] = await Promise.all([
      getLegacyAll<Project>(db, 'projects'),
      getLegacyAll<WorkItem>(db, 'workItems'),
      getLegacyAll<ReportDraft>(db, 'reports'),
    ]);
    db.close();
    return { projects, workItems, reports };
  } catch {
    return emptyData;
  }
}

function openLegacyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('work-planner-db');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => reject(new Error('Legacy database does not exist'));
  });
}

function getLegacyAll<T>(db: IDBDatabase, storeName: StoreName): Promise<T[]> {
  if (!db.objectStoreNames.contains(storeName)) {
    return Promise.resolve([]);
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}
