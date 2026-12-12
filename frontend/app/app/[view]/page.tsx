import type { View } from "../../../lib/actions";
import { Manage } from "../manage";
import { Session } from "../session";

const VIEWS: View[] = ["user", "provider", "issuer", "admin"];

export const dynamicParams = false;
export const generateStaticParams = () => VIEWS.map((view) => ({ view }));

// One screen per actor. The key makes every screen open on a new chat session.
export default async function Page({ params }: { params: Promise<{ view: View }> }) {
  const { view } = await params;
  return view === "admin" ? <Manage /> : <Session key={view} view={view} />;
}
