import { useEffect, useMemo, useState } from 'react';
import { createIssue, fetchProjectDetails, fetchProjectUsers, fetchVersions } from '../api';
import { useSWR } from '../swr';
import type { Named, Priority, Project, User } from '../types';
import { UserPicker } from './UserPicker';

interface Props {
  projects: Project[];
  priorities: Priority[];
  initialProjectId?: number;
  parent?: { id: number; subject: string };
  onClose: () => void;
  onCreated: (id: number, subject: string) => void;
}

function userName(user: User): string {
  return `${user.lastname} ${user.firstname}`.trim() || user.login || `#${user.id}`;
}

export function CreateIssueModal({ projects, priorities, initialProjectId, parent, onClose, onCreated }: Props) {
  const [projectId, setProjectId] = useState(initialProjectId ?? 0);
  const [projectQuery, setProjectQuery] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [trackerId, setTrackerId] = useState(0);
  const [priorityId, setPriorityId] = useState(priorities.find((item) => item.is_default)?.id ?? priorities[0]?.id ?? 0);
  const [versionId, setVersionId] = useState(0);
  const [assigneeId, setAssigneeId] = useState(0);
  const [peopleNeeded, setPeopleNeeded] = useState(false);
  const [estimatedHours, setEstimatedHours] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const projectSWR = useSWR(projectId ? `project:${projectId}:details` : null, () => fetchProjectDetails(projectId), { maxAgeMs: 24 * 3600 * 1000 });
  const versionsSWR = useSWR(projectId ? `project:${projectId}:versions` : null, () => fetchVersions(projectId), { maxAgeMs: 6 * 3600 * 1000 });
  const membersSWR = useSWR(peopleNeeded && projectId ? `project:${projectId}:members` : null, () => fetchProjectUsers(projectId), { maxAgeMs: 6 * 3600 * 1000 });

  useEffect(() => {
    const trackers = projectSWR.data?.trackers ?? [];
    if (trackers.length && !trackers.some((tracker) => tracker.id === trackerId)) setTrackerId(trackers[0].id);
  }, [projectSWR.data, trackerId]);

  useEffect(() => {
    if (!priorityId && priorities.length) setPriorityId(priorities.find((item) => item.is_default)?.id ?? priorities[0].id);
  }, [priorities, priorityId]);

  useEffect(() => {
    setAssigneeId(0);
    setVersionId(0);
    setPeopleNeeded(false);
  }, [projectId]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [busy, onClose]);

  const matchingProjects = useMemo(() => {
    const query = projectQuery.trim().toLocaleLowerCase('ru');
    if (!query) return projects.slice(0, 30);
    return projects.filter((project) => project.name.toLocaleLowerCase('ru').includes(query)).slice(0, 50);
  }, [projectQuery, projects]);
  const selectedProject = projects.find((project) => project.id === projectId);
  const selectedAssignee = (membersSWR.data ?? []).find((user) => user.id === assigneeId);
  const assigneeValue: Named | undefined = selectedAssignee ? { id: selectedAssignee.id, name: userName(selectedAssignee) } : undefined;

  const submit = async () => {
    if (!projectId || !trackerId || !subject.trim()) return;
    const parsedHours = estimatedHours ? Number(estimatedHours.replace(',', '.')) : undefined;
    if (parsedHours !== undefined && (!Number.isFinite(parsedHours) || parsedHours < 0)) {
      setError('Оценка должна быть неотрицательным числом');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const issue = await createIssue({
        project_id: projectId,
        tracker_id: trackerId,
        subject: subject.trim(),
        description: description.trim() || undefined,
        assigned_to_id: assigneeId || undefined,
        priority_id: priorityId || undefined,
        fixed_version_id: versionId || undefined,
        estimated_hours: parsedHours,
        parent_issue_id: parent?.id,
      });
      onCreated(issue.id, issue.subject);
    } catch (cause) {
      setError(String((cause as Error).message ?? cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay create-overlay" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="create-modal">
        <div className="create-head"><h2>{parent ? 'Создать подзадачу' : 'Создать задачу / фичу'}</h2><button onClick={onClose} disabled={busy}>×</button></div>
        {parent && <div className="create-parent">В цели #{parent.id}: {parent.subject}</div>}
        {error && <div className="readonly-note">⚠ {error}</div>}

        <label>Проект</label>
        {selectedProject ? (
          <div className="create-project-selected"><b>{selectedProject.name}</b>{!parent && <button type="button" onClick={() => setProjectId(0)}>Сменить</button>}</div>
        ) : (
          <div className="create-project-picker">
            <input autoFocus placeholder="Найти проект…" value={projectQuery} onChange={(event) => setProjectQuery(event.target.value)} />
            <div>{matchingProjects.map((project) => <button type="button" key={project.id} onClick={() => setProjectId(project.id)}>{project.name}</button>)}</div>
          </div>
        )}

        {projectId > 0 && (
          <>
            <div className="create-grid">
              <div><label>Трекер</label><select value={trackerId} onChange={(event) => setTrackerId(Number(event.target.value))} disabled={!projectSWR.data}>
                {(projectSWR.data?.trackers ?? []).map((tracker) => <option key={tracker.id} value={tracker.id}>{tracker.name}</option>)}
              </select></div>
              <div><label>Приоритет</label><select value={priorityId} onChange={(event) => setPriorityId(Number(event.target.value))}>
                {priorities.map((priority) => <option key={priority.id} value={priority.id}>{priority.name}</option>)}
              </select></div>
            </div>
            <label>Тема</label><input autoFocus={!!selectedProject} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Что нужно сделать?" />
            <label>Описание</label><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Описание поддерживает Textile" />
            <div className="create-grid">
              <div><label>Исполнитель</label><UserPicker value={assigneeValue} users={membersSWR.data ?? []} loading={peopleNeeded && !membersSWR.data && !membersSWR.error} allowEmpty placeholder="Не назначена" onOpen={() => setPeopleNeeded(true)} onSelect={setAssigneeId} /></div>
              <div><label>Версия / спринт</label><select value={versionId} onChange={(event) => setVersionId(Number(event.target.value))}>
                <option value={0}>Без версии</option>{(versionsSWR.data ?? []).map((version) => <option key={version.id} value={version.id}>{version.name}</option>)}
              </select></div>
            </div>
            <label>Оценка, часов</label><input className="hours-input" inputMode="decimal" value={estimatedHours} onChange={(event) => setEstimatedHours(event.target.value)} placeholder="Например, 4" />
          </>
        )}

        <div className="create-actions"><button type="button" onClick={onClose} disabled={busy}>Отмена</button><button className="btn-primary" type="button" disabled={busy || !projectId || !trackerId || !subject.trim()} onClick={submit}>{busy ? 'Создаю…' : 'Создать'}</button></div>
      </div>
    </div>
  );
}
