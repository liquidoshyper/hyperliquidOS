import { AirdropRegister } from "@/components/terminal/AirdropRegister";
import { Tile } from "@/components/terminal/parts";
import { AIRDROP_DEADLINE, AIRDROP_POOL_USD, airdropOpen, airdropStatus } from "@/lib/airdrop";

export const dynamic = "force-dynamic";
export const metadata = { title: "Airdrop · HYLQ Terminal" };

export default async function AirdropPage() {
  const s = await airdropStatus(null);
  const open = airdropOpen();
  const end = new Date(AIRDROP_DEADLINE);
  const endText = `${end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, ${end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
  const daysLeft = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86_400_000));
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Airdrop <span className="t-badge">whitelist</span></h1></div>
      <p className="t-lead">A ${AIRDROP_POOL_USD.toLocaleString("en-US")} airdrop for the first 1,000 whitelist members. Step one is open now: register the wallet you want it sent to, before {endText}.</p>
      <div className="t-tiles">
        <Tile label="Airdrop pool" value={`$${AIRDROP_POOL_USD.toLocaleString("en-US")}`} note="For whitelist members" />
        <Tile label="Wallets registered" value={s.ok ? `${s.registered.toLocaleString("en-US")} / ${s.members.toLocaleString("en-US")}` : "—"} note="Of whitelist members" />
        <Tile label="Registration closes" value={open ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left` : "Closed"} note={endText} />
        <Tile label="Claims" value="After registration" note="On this page" />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Register your wallet</h2></div>
        <AirdropRegister open={open} />
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>How it works</h2></div>
        <ol className="ad-steps">
          <li><b>Register</b><span>Connect a wallet and sign one free message. Members who joined with a wallet use that wallet. Members who joined with an X username link a wallet to it, then post a short code from that X account.</span></li>
          <li><b>List closes</b><span>Registration ends on {endText}. One wallet per whitelist spot.</span></li>
          <li><b>Claim</b><span>After the list closes, the airdrop is claimed or distributed from this page.</span></li>
        </ol>
      </section>
    </>
  );
}
