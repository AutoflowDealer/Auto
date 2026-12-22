// One line of `bombadil trace --json` as the signed-in spec records it, shared by
// the runner and trace-reader tests.
export const stateLine = (
  url: string,
  violations: string[] = [],
  denied = false,
  deal: { loaded: boolean; netProfitFigures: number; overviewLoading?: boolean } = {
    loaded: false,
    netProfitFigures: 0,
  },
  settled = true,
) =>
  JSON.stringify({
    metadata: {
      state: { url },
      violations: violations.map((name) => ({ name })),
      snapshots: [
        { name: "deniedFacts", value: { denied, strayContent: 0 } },
        { name: "dealFacts", value: deal },
        { name: "pageSettled", value: settled },
      ],
    },
  });
