import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import { saveAs } from 'file-saver';
import { formatDate, isWithinRange } from './dateUtils';
import type { Project, ReportType, WorkItem, WorkStatus } from './types';

const statusText: Record<WorkStatus, string> = {
  todo: '待处理',
  doing: '进行中',
  done: '已完成',
  blocked: '受阻',
};

function projectName(projects: Project[], projectId: string): string {
  const project = projects.find((entry) => entry.id === projectId);
  if (!project) return '未归属项目';
  const parent = project.parentId ? projects.find((entry) => entry.id === project.parentId) : undefined;
  return parent ? `${parent.name} / ${project.name}` : project.name;
}

export function getReportItems(items: WorkItem[], startDate: string, endDate: string): WorkItem[] {
  return items
    .filter((item) => isWithinRange(item.date, startDate, endDate))
    .sort((a, b) => `${a.date}${a.startTime ?? ''}`.localeCompare(`${b.date}${b.startTime ?? ''}`));
}

export function generateReportMarkdown(
  type: ReportType,
  startDate: string,
  endDate: string,
  projects: Project[],
  items: WorkItem[],
): string {
  const title = type === 'week' ? '工作周报' : '工作月报';
  const scopedItems = getReportItems(items, startDate, endDate);
  const projectIds = Array.from(new Set(scopedItems.map((item) => item.projectId || 'none')));
  const sections = projectIds.map((projectId) => {
    const group = scopedItems.filter((item) => (item.projectId || 'none') === projectId);
    const done = group.filter((item) => item.status === 'done');
    const doing = group.filter((item) => item.status === 'doing' || item.status === 'todo');
    const blocked = group.filter((item) => item.status === 'blocked');
    const planned = group.filter((item) => item.nextPlanDate && item.nextPlanDate > endDate);

    return [
      `## ${projectName(projects, projectId)}`,
      formatList('本期完成', done),
      formatList('进行中事项', doing),
      formatList('问题与风险', blocked),
      formatList('下期计划', planned, true),
    ].join('\n\n');
  });

  return [
    `# ${title}`,
    `周期：${formatDate(startDate)} - ${formatDate(endDate)}`,
    '',
    sections.length > 0 ? sections.join('\n\n') : '本周期暂无工作记录。',
  ].join('\n');
}

function formatList(title: string, items: WorkItem[], useNextDate = false): string {
  if (items.length === 0) return `### ${title}\n- 无`;
  const rows = items.map((item) => {
    const time = item.startTime ? `（${item.startTime}${item.endTime ? `-${item.endTime}` : ''}）` : '';
    const next = useNextDate && item.nextPlanDate ? `，计划：${formatDate(item.nextPlanDate)}` : '';
    const note = item.note ? `，备注：${item.note}` : '';
    return `- ${formatDate(item.date)}${time} ${item.title} [${statusText[item.status]}]${next}${note}`;
  });
  return [`### ${title}`, ...rows].join('\n');
}

export async function exportReportDocx(
  type: ReportType,
  startDate: string,
  endDate: string,
  projects: Project[],
  items: WorkItem[],
): Promise<void> {
  const title = type === 'week' ? '工作周报' : '工作月报';
  const scopedItems = getReportItems(items, startDate, endDate);
  const projectIds = Array.from(new Set(scopedItems.map((item) => item.projectId || 'none')));
  const children: Paragraph[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
    }),
    new Paragraph({
      children: [new TextRun(`周期：${formatDate(startDate)} - ${formatDate(endDate)}`)],
      spacing: { after: 240 },
    }),
  ];

  if (projectIds.length === 0) {
    children.push(new Paragraph('本周期暂无工作记录。'));
  }

  projectIds.forEach((projectId) => {
    const group = scopedItems.filter((item) => (item.projectId || 'none') === projectId);
    children.push(new Paragraph({ text: projectName(projects, projectId), heading: HeadingLevel.HEADING_1 }));
    addDocxSection(children, '本期完成', group.filter((item) => item.status === 'done'));
    addDocxSection(children, '进行中事项', group.filter((item) => item.status === 'doing' || item.status === 'todo'));
    addDocxSection(children, '问题与风险', group.filter((item) => item.status === 'blocked'));
    addDocxSection(
      children,
      '下期计划',
      group.filter((item) => item.nextPlanDate && item.nextPlanDate > endDate),
      true,
    );
  });

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${title}-${startDate}-${endDate}.docx`);
}

function addDocxSection(children: Paragraph[], title: string, items: WorkItem[], useNextDate = false): void {
  children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
  if (items.length === 0) {
    children.push(new Paragraph({ text: '无', bullet: { level: 0 } }));
    return;
  }
  items.forEach((item) => {
    const time = item.startTime ? `（${item.startTime}${item.endTime ? `-${item.endTime}` : ''}）` : '';
    const next = useNextDate && item.nextPlanDate ? `，计划：${formatDate(item.nextPlanDate)}` : '';
    const note = item.note ? `，备注：${item.note}` : '';
    children.push(
      new Paragraph({
        text: `${formatDate(item.date)}${time} ${item.title} [${statusText[item.status]}]${next}${note}`,
        bullet: { level: 0 },
      }),
    );
  });
}
