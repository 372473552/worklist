export type WorkStatus = 'todo' | 'doing' | 'done' | 'blocked';
export type Priority = 'low' | 'medium' | 'high';
export type ProjectStatus = 'active' | 'archived';
export type ReportType = 'week' | 'month';

export interface Project {
  id: string;
  name: string;
  parentId?: string;
  color: string;
  status: ProjectStatus;
  createdAt: string;
}

export interface WorkItem {
  id: string;
  title: string;
  projectId: string;
  date: string;
  startTime?: string;
  endTime?: string;
  status: WorkStatus;
  priority: Priority;
  note?: string;
  nextPlanDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReportDraft {
  id: string;
  type: ReportType;
  startDate: string;
  endDate: string;
  content: string;
  createdAt: string;
}

export interface AppData {
  projects: Project[];
  workItems: WorkItem[];
  reports: ReportDraft[];
}
