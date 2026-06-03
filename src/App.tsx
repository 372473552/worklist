import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import {
  Archive,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  Download,
  FileDown,
  FileText,
  FolderKanban,
  ListTodo,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { addDays, endOfMonth, endOfWeek, formatDate, isWithinRange, startOfMonth, startOfWeek, toDateInputValue } from './dateUtils';
import { exportReportDocx, generateReportMarkdown } from './report';
import { deleteItem, loadAppData, putItem, replaceAppData } from './storage';
import type { AppData, Priority, Project, ProjectStatus, ReportDraft, ReportType, WorkItem, WorkStatus } from './types';

type View = 'dashboard' | 'work' | 'projects' | 'reports';

const today = toDateInputValue(new Date());
const tomorrow = toDateInputValue(addDays(new Date(), 1));
const colors = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#d97706', '#0891b2'];

const emptyWorkForm: Omit<WorkItem, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '',
  projectId: '',
  date: today,
  startTime: '',
  endTime: '',
  status: 'todo',
  priority: 'medium',
  note: '',
  nextPlanDate: '',
};

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function App() {
  const [view, setView] = useState<View>('dashboard');
  const [projects, setProjects] = useState<Project[]>([]);
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [reports, setReports] = useState<ReportDraft[]>([]);
  const [workForm, setWorkForm] = useState(emptyWorkForm);
  const [editingWorkId, setEditingWorkId] = useState<string | null>(null);
  const [projectForm, setProjectForm] = useState({ name: '', parentId: '', color: colors[0], status: 'active' as ProjectStatus });
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [filters, setFilters] = useState({ startDate: today, endDate: today, projectId: 'all', status: 'all' });
  const [reportType, setReportType] = useState<ReportType>('week');
  const [reportRange, setReportRange] = useState({
    startDate: toDateInputValue(startOfWeek(new Date())),
    endDate: toDateInputValue(endOfWeek(new Date())),
  });
  const [message, setMessage] = useState('');

  useEffect(() => {
    loadAppData().then((data) => {
      setProjects(data.projects.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      setWorkItems(data.workItems.sort((a, b) => b.date.localeCompare(a.date)));
      setReports(data.reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    });
  }, []);

  useEffect(() => {
    if (reportType === 'week') {
      setReportRange({
        startDate: toDateInputValue(startOfWeek(new Date())),
        endDate: toDateInputValue(endOfWeek(new Date())),
      });
    } else {
      setReportRange({
        startDate: toDateInputValue(startOfMonth(new Date())),
        endDate: toDateInputValue(endOfMonth(new Date())),
      });
    }
  }, [reportType]);

  const rootProjects = projects.filter((project) => !project.parentId);
  const activeProjects = projects.filter((project) => project.status === 'active');
  const activeRootProjects = rootProjects.filter((project) => project.status === 'active');
  const editingProjectHasChildren = editingProjectId ? projects.some((project) => project.parentId === editingProjectId) : false;
  const parentProjectCandidates = activeRootProjects.filter((project) => project.id !== editingProjectId);
  const todayItems = workItems.filter((item) => item.date === today);
  const tomorrowItems = workItems.filter((item) => item.status !== 'done' && (item.nextPlanDate === tomorrow || item.date === tomorrow));
  const overdueItems = workItems.filter((item) => item.status !== 'done' && item.date < today);
  const filteredItems = workItems.filter((item) => {
    const matchesDate = isWithinRange(item.date, filters.startDate, filters.endDate);
    const matchesProject = filters.projectId === 'all' || projectMatchesFilter(projects, item.projectId, filters.projectId);
    const matchesStatus = filters.status === 'all' || item.status === filters.status;
    return matchesDate && matchesProject && matchesStatus;
  });
  const reportContent = useMemo(
    () => generateReportMarkdown(reportType, reportRange.startDate, reportRange.endDate, projects, workItems),
    [reportType, reportRange, projects, workItems],
  );

  async function saveWorkItem(event: FormEvent) {
    event.preventDefault();
    if (!workForm.title.trim()) return;
    const now = new Date().toISOString();
    const item: WorkItem = {
      ...workForm,
      id: editingWorkId ?? makeId('work'),
      title: workForm.title.trim(),
      createdAt: workItems.find((existing) => existing.id === editingWorkId)?.createdAt ?? now,
      updatedAt: now,
    };
    await putItem('workItems', item);
    setWorkItems((current) => [item, ...current.filter((existing) => existing.id !== item.id)].sort((a, b) => b.date.localeCompare(a.date)));
    setWorkForm(emptyWorkForm);
    setEditingWorkId(null);
    showMessage('事项已保存');
  }

  function editWorkItem(item: WorkItem) {
    setWorkForm({
      title: item.title,
      projectId: item.projectId,
      date: item.date,
      startTime: item.startTime ?? '',
      endTime: item.endTime ?? '',
      status: item.status,
      priority: item.priority,
      note: item.note ?? '',
      nextPlanDate: item.nextPlanDate ?? '',
    });
    setEditingWorkId(item.id);
    setView('work');
  }

  async function updateWorkStatus(item: WorkItem, status: WorkStatus) {
    const next = { ...item, status, updatedAt: new Date().toISOString() };
    await putItem('workItems', next);
    setWorkItems((current) => current.map((existing) => (existing.id === item.id ? next : existing)));
  }

  async function removeWorkItem(id: string) {
    await deleteItem('workItems', id);
    setWorkItems((current) => current.filter((item) => item.id !== id));
  }

  async function saveProject(event: FormEvent) {
    event.preventDefault();
    if (!projectForm.name.trim()) return;
    const existingProject = projects.find((project) => project.id === editingProjectId);
    const parentId = projectForm.parentId || undefined;
    if (editingProjectId && parentId === editingProjectId) {
      showMessage('项目不能归属到自己');
      return;
    }
    if (editingProjectId && editingProjectHasChildren && parentId) {
      showMessage('已有二级项目的一级项目不能改为二级项目');
      return;
    }
    const project: Project = {
      id: editingProjectId ?? makeId('project'),
      name: projectForm.name.trim(),
      parentId,
      color: projectForm.color,
      status: existingProject?.status ?? projectForm.status,
      createdAt: existingProject?.createdAt ?? new Date().toISOString(),
    };
    await putItem('projects', project);
    setProjects((current) => {
      if (editingProjectId) {
        return current.map((item) => (item.id === editingProjectId ? project : item));
      }
      return [...current, project];
    });
    resetProjectForm();
    showMessage(editingProjectId ? '项目已更新' : '项目已保存');
  }

  function editProject(project: Project) {
    setProjectForm({
      name: project.name,
      parentId: project.parentId ?? '',
      color: project.color,
      status: project.status,
    });
    setEditingProjectId(project.id);
  }

  function resetProjectForm() {
    setProjectForm({ name: '', parentId: '', color: colors[0], status: 'active' });
    setEditingProjectId(null);
  }

  async function removeProject(project: Project) {
    const projectIds = descendantProjectIds(projects, project.id);
    const itemCount = workItems.filter((item) => projectIds.includes(item.projectId)).length;
    const childCount = projectIds.length - 1;
    const detail = [
      childCount > 0 ? `同时删除 ${childCount} 个二级项目` : '',
      itemCount > 0 ? `${itemCount} 条事项会改为未归属` : '',
    ].filter(Boolean).join('，');
    const confirmed = window.confirm(`确定删除项目“${projectPath(projects, project.id)}”吗？${detail ? `\n${detail}。` : ''}`);
    if (!confirmed) return;

    const now = new Date().toISOString();
    const updatedItems = workItems.map((item) => (
      projectIds.includes(item.projectId) ? { ...item, projectId: '', updatedAt: now } : item
    ));
    await Promise.all([
      ...projectIds.map((id) => deleteItem('projects', id)),
      ...updatedItems
        .filter((item, index) => item !== workItems[index])
        .map((item) => putItem('workItems', item)),
    ]);
    setProjects((current) => current.filter((item) => !projectIds.includes(item.id)));
    setWorkItems(updatedItems);
    if (editingProjectId && projectIds.includes(editingProjectId)) {
      resetProjectForm();
    }
    showMessage(itemCount > 0 ? '项目已删除，相关事项已改为未归属' : '项目已删除');
  }

  async function toggleProjectStatus(project: Project) {
    const next: Project = { ...project, status: project.status === 'active' ? 'archived' : 'active' };
    await putItem('projects', next);
    setProjects((current) => current.map((item) => (item.id === project.id ? next : item)));
  }

  async function saveReportDraft() {
    const report: ReportDraft = {
      id: makeId('report'),
      type: reportType,
      startDate: reportRange.startDate,
      endDate: reportRange.endDate,
      content: reportContent,
      createdAt: new Date().toISOString(),
    };
    await putItem('reports', report);
    setReports((current) => [report, ...current]);
    showMessage('报表草稿已保存');
  }

  function exportJson() {
    const data: AppData = { projects, workItems, reports };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `work-planner-backup-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const data = JSON.parse(text) as AppData;
    await replaceAppData({
      projects: data.projects ?? [],
      workItems: data.workItems ?? [],
      reports: data.reports ?? [],
    });
    setProjects(data.projects ?? []);
    setWorkItems(data.workItems ?? []);
    setReports(data.reports ?? []);
    showMessage('备份已导入');
  }

  function showMessage(value: string) {
    setMessage(value);
    window.setTimeout(() => setMessage(''), 1800);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <BriefcaseBusiness size={28} />
          <div>
            <strong>工作计划</strong>
            <span>个人记事本</span>
          </div>
        </div>
        <nav>
          <NavButton icon={<CalendarDays />} label="首页" active={view === 'dashboard'} onClick={() => setView('dashboard')} />
          <NavButton icon={<ListTodo />} label="工作记录" active={view === 'work'} onClick={() => setView('work')} />
          <NavButton icon={<FolderKanban />} label="项目" active={view === 'projects'} onClick={() => setView('projects')} />
          <NavButton icon={<FileText />} label="报表" active={view === 'reports'} onClick={() => setView('reports')} />
        </nav>
        <div className="backup-actions">
          <button className="ghost-button" onClick={exportJson}><Download size={16} />导出备份</button>
          <label className="ghost-button file-label"><Upload size={16} />导入备份<input type="file" accept="application/json" onChange={importJson} /></label>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <p>{formatDate(today)}</p>
            <h1>{viewTitle(view)}</h1>
          </div>
          {message && <span className="toast">{message}</span>}
        </header>

        {view === 'dashboard' && (
          <section className="dashboard-grid">
            <SummaryCard title="今日事项" count={todayItems.length} icon={<CalendarDays />} />
            <SummaryCard title="明日提醒" count={tomorrowItems.length} icon={<Bell />} />
            <SummaryCard title="逾期事项" count={overdueItems.length} icon={<Archive />} tone="warn" />
            <ItemPanel title="今日工作" items={todayItems} projects={projects} onEdit={editWorkItem} onDone={(item) => updateWorkStatus(item, 'done')} />
            <ItemPanel title="明日计划" items={tomorrowItems} projects={projects} onEdit={editWorkItem} onDone={(item) => updateWorkStatus(item, 'done')} />
            <ItemPanel title="逾期待处理" items={overdueItems} projects={projects} onEdit={editWorkItem} onDone={(item) => updateWorkStatus(item, 'done')} danger />
          </section>
        )}

        {view === 'work' && (
          <section className="workspace">
            <form className="form-panel" onSubmit={saveWorkItem}>
              <h2>{editingWorkId ? '编辑事项' : '新增事项'}</h2>
              <input placeholder="事项标题" value={workForm.title} onChange={(event) => setWorkForm({ ...workForm, title: event.target.value })} />
              <div className="form-row">
                <select value={workForm.projectId} onChange={(event) => setWorkForm({ ...workForm, projectId: event.target.value })}>
                  <option value="">未归属项目</option>
                  {projectOptions(activeProjects).map((project) => <option key={project.id} value={project.id}>{projectPath(activeProjects, project.id)}</option>)}
                </select>
                <input type="date" value={workForm.date} onChange={(event) => setWorkForm({ ...workForm, date: event.target.value })} />
              </div>
              <div className="form-row">
                <input type="time" value={workForm.startTime} onChange={(event) => setWorkForm({ ...workForm, startTime: event.target.value })} />
                <input type="time" value={workForm.endTime} onChange={(event) => setWorkForm({ ...workForm, endTime: event.target.value })} />
              </div>
              <div className="form-row">
                <select value={workForm.status} onChange={(event) => setWorkForm({ ...workForm, status: event.target.value as WorkStatus })}>
                  <option value="todo">待处理</option>
                  <option value="doing">进行中</option>
                  <option value="done">已完成</option>
                  <option value="blocked">受阻</option>
                </select>
                <select value={workForm.priority} onChange={(event) => setWorkForm({ ...workForm, priority: event.target.value as Priority })}>
                  <option value="low">低优先级</option>
                  <option value="medium">中优先级</option>
                  <option value="high">高优先级</option>
                </select>
              </div>
              <input type="date" value={workForm.nextPlanDate} onChange={(event) => setWorkForm({ ...workForm, nextPlanDate: event.target.value })} />
              <textarea placeholder="备注、风险、进展说明" value={workForm.note} onChange={(event) => setWorkForm({ ...workForm, note: event.target.value })} />
              <button className="primary-button" type="submit"><Save size={18} />保存事项</button>
            </form>

            <div className="list-panel">
              <div className="filters">
                <input type="date" value={filters.startDate} onChange={(event) => setFilters({ ...filters, startDate: event.target.value })} />
                <input type="date" value={filters.endDate} onChange={(event) => setFilters({ ...filters, endDate: event.target.value })} />
                <select value={filters.projectId} onChange={(event) => setFilters({ ...filters, projectId: event.target.value })}>
                  <option value="all">全部项目</option>
                  {projectOptions(projects).map((project) => <option key={project.id} value={project.id}>{projectPath(projects, project.id)}</option>)}
                </select>
                <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
                  <option value="all">全部状态</option>
                  <option value="todo">待处理</option>
                  <option value="doing">进行中</option>
                  <option value="done">已完成</option>
                  <option value="blocked">受阻</option>
                </select>
              </div>
              <ItemPanel title="事项列表" items={filteredItems} projects={projects} onEdit={editWorkItem} onDone={(item) => updateWorkStatus(item, 'done')} onDelete={removeWorkItem} />
            </div>
          </section>
        )}

        {view === 'projects' && (
          <section className="workspace">
            <form className="form-panel compact" onSubmit={saveProject}>
              <h2>{editingProjectId ? '编辑项目' : '新增项目'}</h2>
              <input placeholder="项目名称" value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} />
              <select value={projectForm.parentId} disabled={editingProjectHasChildren} onChange={(event) => setProjectForm({ ...projectForm, parentId: event.target.value })}>
                <option value="">一级项目</option>
                {parentProjectCandidates.map((project) => <option key={project.id} value={project.id}>二级项目，归属：{project.name}</option>)}
              </select>
              <div className="swatches">
                {colors.map((color) => (
                  <button key={color} type="button" className={projectForm.color === color ? 'swatch active' : 'swatch'} style={{ backgroundColor: color }} onClick={() => setProjectForm({ ...projectForm, color })} aria-label={color} />
                ))}
              </div>
              <button className="primary-button" type="submit">{editingProjectId ? <Save size={18} /> : <Plus size={18} />}{editingProjectId ? '保存项目' : '添加项目'}</button>
              {editingProjectId && <button className="ghost-button" type="button" onClick={resetProjectForm}>取消编辑</button>}
            </form>
            <div className="project-tree">
              {rootProjects.map((project) => (
                <article className="project-group" key={project.id}>
                  <ProjectCard project={project} projects={projects} onEdit={editProject} onDelete={removeProject} onToggle={toggleProjectStatus} />
                  <div className="sub-projects">
                    {projects.filter((entry) => entry.parentId === project.id).map((child) => (
                      <ProjectCard key={child.id} project={child} projects={projects} onEdit={editProject} onDelete={removeProject} onToggle={toggleProjectStatus} child />
                    ))}
                  </div>
                </article>
              ))}
              {projects.length === 0 && <EmptyState text="还没有项目，先添加一个常用项目。" />}
            </div>
          </section>
        )}

        {view === 'reports' && (
          <section className="reports-layout">
            <div className="report-controls">
              <div className="segmented">
                <button className={reportType === 'week' ? 'active' : ''} onClick={() => setReportType('week')}>周报</button>
                <button className={reportType === 'month' ? 'active' : ''} onClick={() => setReportType('month')}>月报</button>
              </div>
              <input type="date" value={reportRange.startDate} onChange={(event) => setReportRange({ ...reportRange, startDate: event.target.value })} />
              <input type="date" value={reportRange.endDate} onChange={(event) => setReportRange({ ...reportRange, endDate: event.target.value })} />
              <button className="primary-button" onClick={() => exportReportDocx(reportType, reportRange.startDate, reportRange.endDate, projects, workItems)}><FileDown size={18} />导出 Word</button>
              <button className="ghost-button" onClick={saveReportDraft}><Save size={18} />保存草稿</button>
            </div>
            <pre className="report-preview">{reportContent}</pre>
            <div className="drafts">
              <h2>历史草稿</h2>
              {reports.map((report) => (
                <article key={report.id}>
                  <strong>{report.type === 'week' ? '周报' : '月报'}</strong>
                  <span>{formatDate(report.startDate)} - {formatDate(report.endDate)}</span>
                </article>
              ))}
              {reports.length === 0 && <EmptyState text="还没有保存过报表草稿。" />}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function NavButton({ icon, label, active, onClick }: { icon: ReactNode; label: string; active: boolean; onClick: () => void }) {
  return <button className={active ? 'nav-button active' : 'nav-button'} onClick={onClick}>{icon}{label}</button>;
}

function SummaryCard({ title, count, icon, tone }: { title: string; count: number; icon: ReactNode; tone?: 'warn' }) {
  return (
    <article className={tone === 'warn' ? 'summary-card warn' : 'summary-card'}>
      {icon}
      <span>{title}</span>
      <strong>{count}</strong>
    </article>
  );
}

function ProjectCard({
  project,
  projects,
  onEdit,
  onDelete,
  onToggle,
  child,
}: {
  project: Project;
  projects: Project[];
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onToggle: (project: Project) => void;
  child?: boolean;
}) {
  return (
    <article className={child ? 'project-card child' : 'project-card'}>
      <span className="project-color" style={{ backgroundColor: project.color }} />
      <h3>{project.name}</h3>
      <p>{child ? projectPath(projects, project.id) : '一级项目'} · {project.status === 'active' ? '进行中' : '已归档'}</p>
      <div className="project-actions">
        <button className="ghost-button" onClick={() => onEdit(project)}><FileText size={16} />编辑</button>
        <button className="ghost-button" onClick={() => onToggle(project)}>{project.status === 'active' ? '归档' : '恢复'}</button>
        <button className="danger-button" onClick={() => onDelete(project)}><Trash2 size={16} />删除</button>
      </div>
    </article>
  );
}

function ItemPanel({
  title,
  items,
  projects,
  onEdit,
  onDone,
  onDelete,
  danger,
}: {
  title: string;
  items: WorkItem[];
  projects: Project[];
  onEdit: (item: WorkItem) => void;
  onDone: (item: WorkItem) => void;
  onDelete?: (id: string) => void;
  danger?: boolean;
}) {
  return (
    <section className={danger ? 'item-panel danger' : 'item-panel'}>
      <h2>{title}</h2>
      {items.map((item) => {
        const project = projects.find((entry) => entry.id === item.projectId);
        return (
          <article className="work-card" key={item.id}>
            <div className="work-main">
              <span className={`status-pill ${item.status}`}>{statusLabel(item.status)}</span>
              <h3>{item.title}</h3>
              <p>{formatDate(item.date)} {item.startTime && `${item.startTime}${item.endTime ? `-${item.endTime}` : ''}`}</p>
              {item.note && <p>{item.note}</p>}
            </div>
            <div className="work-meta">
              <span className="project-chip" style={{ borderColor: project?.color ?? '#94a3b8' }}>{project ? projectPath(projects, project.id) : '未归属'}</span>
              {item.nextPlanDate && <span>计划 {formatDate(item.nextPlanDate)}</span>}
              <div className="icon-actions">
                {item.status !== 'done' && <button title="完成" onClick={() => onDone(item)}><Check size={16} /></button>}
                <button title="编辑" onClick={() => onEdit(item)}><FileText size={16} /></button>
                {onDelete && <button title="删除" onClick={() => onDelete(item.id)}><Trash2 size={16} /></button>}
              </div>
            </div>
          </article>
        );
      })}
      {items.length === 0 && <EmptyState text="暂无事项。" />}
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="empty-state">{text}</p>;
}

function viewTitle(view: View): string {
  return {
    dashboard: '首页仪表盘',
    work: '工作记录',
    projects: '项目管理',
    reports: '周报 / 月报',
  }[view];
}

function statusLabel(status: WorkStatus): string {
  return {
    todo: '待处理',
    doing: '进行中',
    done: '已完成',
    blocked: '受阻',
  }[status];
}

function projectPath(projects: Project[], projectId: string): string {
  const project = projects.find((entry) => entry.id === projectId);
  if (!project) return '未归属项目';
  const parent = project.parentId ? projects.find((entry) => entry.id === project.parentId) : undefined;
  return parent ? `${parent.name} / ${project.name}` : project.name;
}

function projectOptions(projects: Project[]): Project[] {
  const roots = projects.filter((project) => !project.parentId);
  return roots.flatMap((root) => [
    root,
    ...projects.filter((project) => project.parentId === root.id),
  ]);
}

function projectMatchesFilter(projects: Project[], itemProjectId: string, filterProjectId: string): boolean {
  if (itemProjectId === filterProjectId) return true;
  const itemProject = projects.find((project) => project.id === itemProjectId);
  return itemProject?.parentId === filterProjectId;
}

function descendantProjectIds(projects: Project[], projectId: string): string[] {
  const ids = [projectId];
  let cursor = 0;
  while (cursor < ids.length) {
    const currentId = ids[cursor];
    projects
      .filter((project) => project.parentId === currentId)
      .forEach((project) => {
        if (!ids.includes(project.id)) {
          ids.push(project.id);
        }
      });
    cursor += 1;
  }
  return ids;
}

export default App;
