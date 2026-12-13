import type { View } from "../../../lib/actions";
import { Session } from "../session";

// issuer, provider and admin have their own routes (app/app/<view>).
const VIEWS: View[] = []; // user has its own routes too (app/app/user)

export const dynamicParams = false;
export const generateStaticParams = () => VIEWS.map((view) => ({ view }));

// One screen per actor. The key makes every screen open on a new chat session.
export default async function Page({ params }: { params: Promise<{ view: View }> }) {
  const { view } = await params;
  return <Session key={view} view={view} />;
}
