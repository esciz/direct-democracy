import "server-only";
import { notFound } from "next/navigation";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { requireAdminPage, requireAdminSession } from "@/lib/admin/permissions";
import { requirePrivateReviewer } from "../record-sources/access";

export async function newsReviewer(write=false) {
  const guard=write?requireAdminSession:requireAdminPage;
  const reviewer=await guard("review.approve");
  await requirePrivateReviewer();
  if (await getActivePreviewContext()) notFound();
  return reviewer;
}
