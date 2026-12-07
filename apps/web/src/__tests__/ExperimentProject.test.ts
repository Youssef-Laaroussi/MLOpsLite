import { describe, expect, it } from "vitest";
import { experimentBelongsToProject, experimentProjectKey } from "../utils/experimentProject";

const project = { id: "project-id", slug: "project-slug" };
describe("Canonical experiment project association", () => {
  it("keeps a registered association when remote tags are absent or changed", () => {
    expect(experimentBelongsToProject({ experiment_id: "a", name: "QA", project_id: project.id }, project)).toBe(true);
    expect(experimentBelongsToProject({ experiment_id: "a", name: "QA", project_id: project.id, tags: { "mlite.project": "changed" } }, project)).toBe(true);
  });
  it("does not let a remote tag override a different or unassigned persisted project", () => {
    for (const project_id of ["other-project", null]) {
      expect(experimentBelongsToProject({ experiment_id: "a", name: "QA", project_id, tags: { "mlite.project": project.slug } }, project)).toBe(false);
    }
  });
  it("supports an older API response without the canonical field", () => {
    expect(experimentBelongsToProject({ experiment_id: "a", name: "QA", tags: { "mlite.project": project.slug } }, project)).toBe(true);
  });
  it("uses the same canonical key for experiment filters and labels", () => {
    expect(experimentProjectKey({ experiment_id: "a", name: "QA", project_id: project.id, tags: { "mlite.project": "stale" } })).toBe(project.id);
    expect(experimentProjectKey({ experiment_id: "a", name: "QA", project_id: null, tags: { "mlite.project": project.slug } })).toBeUndefined();
  });
});
