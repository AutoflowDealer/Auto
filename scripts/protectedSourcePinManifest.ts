/**
 * The reviewed postimages.
 *
 * ⚠️ These are computed from the approved files themselves. Do not copy them
 * from a report, a Jira comment or a chat message — a truncated or restated
 * digest pins nothing.
 */
// For past renewals, see docs/architecture/protected-source-pin-renewal-history.md.
export const PINS = [
  {
    file: "convex/applications.ts",
    bytes: 22631,
    sha256: "d6e85228eabac9e3b55713fd0a99944d2b36f780ec1081a7090239576e18d6af",
  },
  {
    file: "convex/domains/deal/applicationReads.ts",
    bytes: 11092,
    sha256: "2df58696cc5318afa4a1d7e674476e3ebc5ceb515b7082c2298caa6064ecd968",
  },
  {
    file: "convex/domains/deal/applicationStatus.ts",
    bytes: 9909,
    sha256: "99a44bef4c790d4d169f2ed19d3a3396e5a0ef9c2a415027a781d37ddc0e0564",
  },
  {
    file: "convex/domains/deal/cancellation.ts",
    bytes: 13651,
    sha256: "97d4d7aa6442bea9493163ed4686c4853ff6d93545653af878a82228ee36dccf",
  },
  {
    file: "convex/domains/deal/cancellationTeardown.ts",
    bytes: 18132,
    sha256: "3dbc46839581d8fb6f4eadfdfff8b848124f58b780839ec48e14495f67f6ac99",
  },
  {
    file: "convex/domains/deal/closingReadiness.ts",
    bytes: 9710,
    sha256: "4693b7dbe010986f663a776c4f5485222bf20d37559842521a5a81db052cbe0c",
  },
  {
    file: "convex/domains/deal/cockpitMoney.ts",
    bytes: 23826,
    sha256: "83e24248fc545e782aa7e7771868a6db499d018f156d2e95824e031e07880575",
  },
  {
    file: "convex/domains/deal/cockpitProjection.ts",
    bytes: 22819,
    sha256: "bfc44e19335727f35056781dec59fd91bf9562bf56ed7c6b0d5ba6aa26f4ec8f",
  },
  {
    file: "convex/domains/deal/cockpitSettlement.ts",
    bytes: 18993,
    sha256: "f36c40b67fed7eb26c1f736971a1ef4d294118259a1a618c7196a726e8f5836c",
  },
  {
    file: "convex/domains/deal/cockpitWorkflow.ts",
    bytes: 7767,
    sha256: "9ad37f134743177b2410f25c9cfa89a79ea61140c8f6d5f7e6b4c48b02465bac",
  },
  {
    file: "convex/domains/deal/dealDeposits.ts",
    bytes: 1854,
    sha256: "c3a3cd3bf5892124b22cc7985fc882c0edd466932c3767e5308e57e43e63ec1d",
  },
  {
    file: "convex/domains/deal/expectedPayment.ts",
    bytes: 15101,
    sha256: "b6f58a7feab64558790c1ab43623f25139c3d843db3a120867a44d30f20421dd",
  },
  {
    file: "convex/domains/deal/finalizationPosting.ts",
    bytes: 9194,
    sha256: "57cb151478c4a4a9640f512e72bf1d791e98adfe7a85e130d3bfc5a167fcd19b",
  },
  {
    file: "convex/domains/deal/finalizeDeal.ts",
    bytes: 12755,
    sha256: "476c2783edf8acd2ed15ab212321a7ea690433f8d4a0c28db4b642e8ea520624",
  },
  {
    file: "convex/domains/deal/closeRefusals.ts",
    bytes: 22845,
    sha256: "978dd15ba24d42824c88979264d1d4e408a24f8c884eff60795aa14842813787",
  },
  {
    file: "convex/domains/deal/financeReceipt.ts",
    bytes: 17991,
    sha256: "77a573f8edef6fc128f1b36f78f021f31bbf7a9a35a93a42a85c3592c72aaf83",
  },
  {
    file: "convex/domains/deal/financeReceivables.ts",
    bytes: 11069,
    sha256: "cd9b824cad98872bed00533b7a0a19f8814934dea98099ccf4f38926eb5421db",
  },
  {
    file: "convex/domains/deal/financeReturn.ts",
    bytes: 10358,
    sha256: "cd64ae0e101f52ac17ab62cc12aa0e7866e899fca90adf4dae5c84cc24593859",
  },
  {
    file: "convex/domains/deal/handover.ts",
    bytes: 10028,
    sha256: "3d42aac9bf58bdc04d35be572349abbe680ea7c775c0cd1d7c1f9f5e8a272829",
  },
  {
    file: "convex/domains/deal/handoverRefusals.ts",
    bytes: 10073,
    sha256: "efc9e89f8d9199476ac53da8332284ad97eb5abddb5280d5425af742c7021e85",
  },
  {
    file: "convex/domains/deal/refusals.ts",
    bytes: 1292,
    sha256: "4dd3a5402e116e8f6dd776d8adfd0467e6b67e6b3dacc6b734001989f0a77ab7",
  },
  {
    file: "convex/domains/deal/statusRefusals.ts",
    bytes: 11614,
    sha256: "7962826c503638f4a31c08906799f3b76f85476516d93b09c45b99c0fd5b4ca6",
  },
  {
    file: "convex/domains/deal/index.ts",
    bytes: 2906,
    sha256: "f6069ff6992da3aaf9eddc286f7dfa2fb4c38e001f62ba5d8964494e82d9db0c",
  },
  {
    file: "convex/domains/deal/quoteIntake.ts",
    bytes: 22369,
    sha256: "e0737063fa8ae5b10f612a5be1fd8c04360c034f7e179590693bdc072827c87f",
  },
  {
    file: "convex/domains/deal/settlementRouting.ts",
    bytes: 19065,
    sha256: "7f8c68588c97e9bcab2e5eef9365ebf68359ab136b6288d16e1bd6095ea06d54",
  },
  {
    file: "convex/domains/deal/supplierAdvice.ts",
    bytes: 26775,
    sha256: "02d9e2028b7173783177e7c69fe24c87447b4318a531a025d8446a3871b766d0",
  },
  {
    file: "convex/utils/receivableDocumentWriter.ts",
    bytes: 3609,
    sha256: "fc845a57d7c198565a7a2864a097dc914621e3ad93a1694a61c969d7251b2648",
  },
  {
    file: "convex/dealWorkspace.ts",
    bytes: 10142,
    sha256: "9b3110fb3e3d79b783c09acb18bd9c7b9fdc060edc0385b4561cc501324d4ce1",
  },
  {
    file: "convex/utils/dealSettlementFigures.ts",
    bytes: 18814,
    sha256: "02fc4aaa0ab2c6d134c962b0662e5553cfeb729ad83d1e7dc287761528abd11f",
  },
] as const;
