import Link from "next/link";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { StatusBones } from "@/components/vehicles/list/LotStatus";
import type { CustomerPageProps } from "./customerPageView";
import { customerNow, type NowAction } from "./customerNowWords";

export function CustomerPageNow({ showDeposits, ...props }: CustomerPageProps & Readonly<{ showDeposits: () => void }>) {
  const { said, open } = props;
  const now = customerNow(props);
  if (!now) return <StatusBones label={said.t("OneFolkLoading")} />;

  function step(action: NowAction) {
    if ("href" in action)
      return (
        <Link prefetch={false} href={action.href} className={mainButton}>
          {action.words}
        </Link>
      );
    if ("retry" in action || "act" in action)
      return (
        <button type="button" onClick={"retry" in action ? action.retry : showDeposits} className={mainButton}>
          {action.words}
        </button>
      );
    return (
      <button type="button" aria-haspopup="dialog" onClick={() => open(action.window)} className={mainButton}>
        {action.words}
      </button>
    );
  }

  return (
    <StatusPanel id="customer-now" turn={now.turn} calm={now.calm} sentence={now.sentence} values={now.values}>
      {now.note && <p className="mb-4 text-lg">{now.note}</p>}
      {now.action && step(now.action)}
    </StatusPanel>
  );
}
