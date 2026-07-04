import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { useMemo } from 'react';
import type { Issue, IssueStatus, Priority } from '../types';
import { PriorityIcon, TrackerIcon } from './icons';
import { Avatar } from './Avatar';

interface BoardProps {
  statuses: IssueStatus[]; // глобальный справочник, задаёт порядок колонок
  issues: Issue[];
  priorities: Priority[];
  showClosed: boolean;
  canWrite: boolean;
  onMove: (issueId: number, statusId: number) => void;
  onOpen: (issue: Issue) => void;
}

function dueLabel(due: string | null | undefined): { text: string; overdue: boolean } | null {
  if (!due) return null;
  const overdue = due < new Date().toISOString().slice(0, 10);
  const [, m, d] = due.split('-');
  return { text: `до ${d}.${m}`, overdue };
}

export function Board({ statuses, issues, priorities, showClosed, canWrite, onMove, onOpen }: BoardProps) {
  // Инстанс может иметь сотню статусов — колонки строим только из тех,
  // что реально встречаются в загруженных задачах (порядок как в справочнике)
  const columns = useMemo(() => {
    const used = new Set(issues.map((i) => i.status.id));
    const cols = statuses.filter((s) => used.has(s.id) && (!s.is_closed || showClosed));
    const known = new Set(cols.map((c) => c.id));
    for (const i of issues) {
      if (!known.has(i.status.id)) {
        cols.push(i.status); // статус не из справочника — на всякий случай
        known.add(i.status.id);
      }
    }
    return cols;
  }, [statuses, issues, showClosed]);

  const byStatus = new Map<number, Issue[]>(columns.map((s) => [s.id, []]));
  for (const issue of issues) byStatus.get(issue.status.id)?.push(issue);

  const onDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    const statusId = Number(result.destination.droppableId);
    const issueId = Number(result.draggableId);
    const issue = issues.find((i) => i.id === issueId);
    if (issue && issue.status.id !== statusId) onMove(issueId, statusId);
  };

  if (!issues.length) return <div className="loading">Задач нет</div>;

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="board">
        {columns.map((col) => {
          const list = byStatus.get(col.id) ?? [];
          return (
            <div className="column" key={col.id}>
              <div className="column-title">
                {col.name} <span className="count">{list.length}</span>
              </div>
              <Droppable droppableId={String(col.id)} isDropDisabled={!canWrite}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`column-body${snapshot.isDraggingOver ? ' drag-over' : ''}`}
                  >
                    {list.map((issue, idx) => {
                      const due = dueLabel(issue.due_date);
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
                                <PriorityIcon priority={issue.priority} priorities={priorities} />
                                <span className="id">#{issue.id}</span>
                                <span className="spacer" />
                                {issue.assigned_to && (
                                  <Avatar name={issue.assigned_to.name} userId={issue.assigned_to.id} size={24} />
                                )}
                              </div>
                              {due && <div className={`due${due.overdue ? ' overdue' : ''}`}>{due.text}</div>}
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
      </div>
    </DragDropContext>
  );
}
