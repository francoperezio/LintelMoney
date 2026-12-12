import type { View } from "../../../lib/actions";
import { Session } from "../session";

const VIEWS: View[] = ["family", "card", "provider", "issuer", "admin"];

export const dynamicParams = false;
export const generateStaticParams = () => VIEWS.map((view) => ({ view }));

// One screen per actor. The key makes every screen open on a new chat session.
export default async function Page({ params }: { params: Promise<{ view: View }> }) {
  const { view } = await params;
  return <Session key={view} view={view} />;
}
