import { slugOf, TICKERS } from "../../../../lib/market";
import { Market } from "./market";

export const dynamicParams = false;
// One page per market of the deployment; the borrowers list has its own route.
export const generateStaticParams = () => TICKERS.map((ticker) => ({ ticker: slugOf(ticker) }));

export default async function Page({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  return <Market key={ticker} slug={ticker} />;
}
