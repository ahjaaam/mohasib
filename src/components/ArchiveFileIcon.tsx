import Image from "next/image";

// Official SVGs: https://www.untitledui.com/resources/file-icons
const formats = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "png", "jpg", "jpeg", "webp"]);
const mimeFormats: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
  "application/csv": "csv",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export default function ArchiveFileIcon({ doc, size = 32 }: {
  doc: { name: string; file_name?: string | null; mime_type?: string | null; type?: string };
  size?: number;
}) {
  const extension = (doc.file_name || doc.name).split(".").pop()?.toLowerCase() || "";
  const mime = doc.mime_type?.split(";")[0].trim().toLowerCase() || "";
  const format = mimeFormats[mime] || (formats.has(extension) ? extension : doc.type === "invoice" ? "pdf" : mime.startsWith("image/") ? "image" : "document");
  return <Image src={"/icons/untitled-ui/" + format + ".svg"} alt="" aria-hidden="true" width={size} height={size} className="shrink-0" unoptimized />;
}
