import { notFound } from "next/navigation";
import { z } from "zod";
import { Banner } from "@astryxdesign/core/Banner";
import AccessRestricted from "@/components/AccessRestricted";
import PageHeader from "@/components/PageHeader";
import { findProject, getProjectAccess, loadProjectDetails, projectAssignees } from "@/lib/projects.server";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import ProjectDetail from "./ProjectDetail";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await getProjectAccess();
  if (!access) return <AccessRestricted />;
  if (!z.uuid().safeParse(id).success) notFound();

  const data = await (async () => {
    try {
      const project = await findProject(access, id);
      if (!project) return null;
      const [details, assignees] = await Promise.all([loadProjectDetails(access, project), projectAssignees(access)]);
      return { project, ...details, assignees };
    } catch {
      return undefined;
    }
  })();
  if (data === null) notFound();
  if (!data) {
    return (
      <section aria-label={WORKSPACE_LABELS.PROJECTS}>
        <PageHeader title={WORKSPACE_LABELS.PROJECTS} />
        <Banner status="error" title="Impossible de charger ce projet. Réessayez dans un instant." />
      </section>
    );
  }
  return <ProjectDetail {...data} canUpdate={access.canUpdate} canCreate={access.canCreate} canDeleteInvoice={access.canDeleteInvoice} canReadPurchases={access.canReadPurchases} />;
}
