import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { useMemo, useState } from 'react';
import type { Issue, IssueStatus, Priority } from '../types';
import { issueWorkflowKey, type BoardWorkflow } from '../api';
import { PriorityIcon, TrackerIcon } from './icons';
import { Avatar } from './Avatar';

interface BoardProps {
  statuses: IssueStatus[]; // глобальный справочник, задаёт порядок колонок
  issues: Issue[];
  priorities: Priority[];
  canWrite: boolean;
  workflow?: BoardWorkflow;
  workflowLoading?: boolean;
  onMove: (issueId: number, statusId: number) => void;
  onOpen: (issue: Issue) => void;
}

function dueLabel(due: string | null | undefined): { text: string; overdue: boolean } | null {
  if (!due) return null;
  const overdue = due < new Date().toISOString().slice(0, 10);
  const [, m, d] = due.split('-');
  return { text: `до ${d}.${m}`, overdue };
}

function hoursLabel(issue: Issue): string | null {
  const spent = issue.spent_hours ?? issue.total_spent_hours;
  const estimated = issue.estimated_hours ?? issue.total_estimated_hours;
  if (spent != null && estimated != null) return `${spent} / ${estimated} ч`;
  if (spent != null && spent > 0) return `${spent} ч затр.`;
  if (estimated != null) return `${estimated} ч оценка`;
  return null;
}

export function Board({ statuses, issues, priorities, canWrite, workflow, workflowLoading, onMove, onOpen }: BoardProps) {
  const [draggingIssueId, setDraggingIssueId] = useState<number | null>(null);
  // Глобальных статусов может быть больше сотни. Колонки — текущие плюс объединение
  // allowed_statuses для workflow загруженных задач, включая пока пустые назначения.
  const columns = useMemo(() => {
    const used = new Set(workflow?.statusIds ?? issues.map((i) => i.status.id));
    const cols = statuses.filter((s) => used.has(s.id));
    const known = new Set(cols.map((c) => c.id));
    for (const i of issues) {
      if (!known.has(i.status.id)) {
        cols.push(i.status); // статус не из справочника — на всякий случай
        known.add(i.status.id);
      }
    }
    return cols;
  }, [statuses, issues, workflow]);

  const byStatus = new Map<number, Issue[]>(columns.map((s) => [s.id, []]));
  for (const issue of issues) byStatus.get(issue.status.id)?.push(issue);

  const onDragEnd = (result: DropResult) => {
    setDraggingIssueId(null);
    if (!result.destination) return;
    const statusId = Number(result.destination.droppableId);
    const issueId = Number(result.draggableId);
    const issue = issues.find((i) => i.id === issueId);
    if (issue && issue.status.id !== statusId) onMove(issueId, statusId);
  };

  const draggingIssue = draggingIssueId == null ? undefined : issues.find((issue) => issue.id === draggingIssueId);
  const allowedDestinations = draggingIssue
    ? new Set(workflow?.transitions[issueWorkflowKey(draggingIssue)] ?? [draggingIssue.status.id])
    : null;

  if (!issues.length) return <div className="loading">Задач нет</div>;

  return (
    <DragDropContext onDragStart={(start) => setDraggingIssueId(Number(start.draggableId))} onDragEnd={onDragEnd}>
      <div className="board">
        {columns.map((col) => {
          const list = byStatus.get(col.id) ?? [];
          return (
            <div className="column" key={col.id}>
              <div className="column-title">
                {col.name} <span className="count">{list.length}</span>
              </div>
              <Droppable
                droppableId={String(col.id)}
                isDropDisabled={!canWrite || !!(allowedDestinations && !allowedDestinations.has(col.id))}
              >
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`column-body${snapshot.isDraggingOver ? ' drag-over' : ''}`}
                  >
                    {list.map((issue, idx) => {
                      const due = dueLabel(issue.due_date);
                      const hours = hoursLabel(issue);
                      return (
                        <Draggable draggableId={String(issue.id)} index={idx} key={issue.id} isDragDisabled={!canWrite}>
                          {(p, snap) => (
                            <div
                              ref={p.innerRef}
                              {...p.draggableProps}
                              {...p.dragHandleProps}
                              className={`card${snap.isDragging ? ' dragging' : ''}`}
                              onClick={() => onOpen(issue)}
                            >
                              <div className="subject">{issue.subject}</div>
                              <div className="meta">
                                <TrackerIcon tracker={issue.tracker} />
                                <span className="tracker-name">{issue.tracker.name}</span>
                                <PriorityIcon priority={issue.priority} priorities={priorities} />
                                <span className="id">#{issue.id}</span>
                                <span className="spacer" />
                                {issue.assigned_to && (
                                  <Avatar name={issue.assigned_to.name} userId={issue.assigned_to.id} size={24} />
                                )}
                              </div>
                              {(due || hours) && (
                                <div className="card-facts">
                                  {hours && <span className="hours" title="Затрачено / оценка">◷ {hours}</span>}
                                  {due && <span className={`due${due.overdue ? ' overdue' : ''}`}>{due.text}</span>}
                                </div>
                              )}
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          );
        })}
        {workflowLoading && <div className="board-workflow-loading">Загружаю доступные статусы…</div>}
      </div>
    </DragDropContext>
  );
}
