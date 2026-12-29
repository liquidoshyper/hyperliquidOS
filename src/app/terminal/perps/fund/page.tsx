import { PerpFund } from "@/components/perps/PerpFund";
import { PerpsHero } from "@/components/perps/PerpsNav";

export const metadata = { title: "Fund · Perps · HYLQ Terminal" };

export default function PerpsFundPage() {
  return (
    <div className="pz">
      <PerpsHero active="fund" title="Fund" line="From HYPE on Elysium to margin on Hyperliquid, in four steps." />
      <div className="pz-narrow">
        <PerpFund />
        <p className="pz-foot">Already hold USDC on Hyperliquid? Connect that wallet and trade. Want no link to your main wallet? <a href="/terminal/perps/private">Start with a private account.</a></p>
      </div>
    </div>
  );
}
