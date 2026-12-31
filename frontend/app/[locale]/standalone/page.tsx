import { initMetadata, MetadataProps } from "@/metadata";
import TopPage from "../page.js";

export async function generateMetadata({ params }: MetadataProps) {
  return initMetadata(params, "/", "", null);
}

export default async function Page({ params }: MetadataProps) {
  return <TopPage params={params} isStandalonePage />;
}
