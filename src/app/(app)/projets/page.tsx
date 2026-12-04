import { Banner } from "@astryxdesign/core/Banner";
import AccessRestricted from "@/components/AccessRestricted";
import PageHeader from "@/components/PageHeader";
import { getProjectAccess, loadProjects, projectAssignees } from "@/lib/projects.server";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import ProjectsList from "./ProjectsList";

export default async function ProjectsPage() {
  const access = await getProjectAccess();
  if (!access) return <AccessRestricted />;

  const data = await Promise.all([loadProjects(access), projectAssignees(access)]).catch(() => null);
  if (!data) {
    return (
      <section aria-label={WORKSPACE_LABELS.PROJECTS}>
        <PageHeader title={WORKSPACE_LABELS.PROJECTS} />
        <Banner status="error" title="Impossible de charger les projets. Réessayez dans un instant." />
      </section>
    );
  }

  const [projects, assignees] = data;
  return <ProjectsList projects={projects} assignees={assignees} canCreate={access.canCreate} />;
}
