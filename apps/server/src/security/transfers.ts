import type { TransferRecord } from "../services";

/** A retry may only repeat the original transfer's economic intent. */
export function sameTransfer(a: TransferRecord, b: TransferRecord): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.amount === b.amount &&
    a.tax === b.tax &&
    a.received === b.received &&
    a.item?.id === b.item?.id &&
    a.item?.count === b.item?.count
  );
}
