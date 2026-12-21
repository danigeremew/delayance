import { apiFetch } from '@/lib/api';

export interface ProjectDetails {
  name: string;
  role: string;
}

const pending = new Map<string, Promise<ProjectDetails>>();

/**
 * Components mounted together share one request. Nothing is cached after it settles, so later
 * reads, including those after a rename or a change of account, always go to the server.
 */
export function readProject(projectId: string) {
  let request = pending.get(projectId);
  if (!request) {
    request = apiFetch<ProjectDetails>(`/projects/${projectId}`).finally(() =>
      pending.delete(projectId),
    );
    pending.set(projectId, request);
  }
  return request;
}
