import type { Experiment, Project } from "../api/types";

export function experimentProjectKey(experiment: Experiment): string | undefined {
  if (experiment.project_id !== undefined) return experiment.project_id ?? undefined;
  return experiment.tags?.["mlite.project"] ?? experiment.tags?.project_slug ?? experiment.tags?.project;
}

/** Persisted ownership is authoritative; remote tags may change after import. */
export function experimentBelongsToProject(experiment: Experiment, project: Pick<Project, "id" | "slug">): boolean {
  if (experiment.project_id !== undefined) return experiment.project_id === project.id;
  return experiment.tags?.["mlite.project"] === project.slug;
}
