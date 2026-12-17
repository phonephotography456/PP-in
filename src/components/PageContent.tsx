import { getPageContent } from "@/lib/public";
import { RichText } from "./RichText";

export async function PageContent({ path }: { path: string }) {
  const doc = await getPageContent(path);
  return doc && <RichText doc={doc} className="mt-12 max-w-3xl" />;
}
