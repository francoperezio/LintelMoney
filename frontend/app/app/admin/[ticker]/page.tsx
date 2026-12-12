import { slugOf, TICKERS } from "../../../../lib/market";
import { Manage } from "../../manage";

export const dynamicParams = false;
// One page per market of the deployment, and the borrowers across them.
export const generateStaticParams = () => [...TICKERS.map(slugOf), "borrowers"].map((ticker) => ({ ticker }));

export default async function Page({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  return <Manage key={ticker} sub={ticker} />;
}
