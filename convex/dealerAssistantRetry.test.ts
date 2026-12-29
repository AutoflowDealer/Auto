// @vitest-environment node
import { expect, test, vi } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api, internal } from "./_generated/api";
import { anthropicMessage, stubNetwork } from "../test-utils/aiDraftsFixture";

test.each([
  "10³","10₃","10③","1⑩","10３","١٠³","1ـ03","1ُ03","1\uFE7703","١\uFE7F٠٣","1.\u064e03","1\u202403","1\uFE5203",
])("numeric typography never creates or recovers money from %s", async source => {
  const { t, caller, orgId, net } = await setup({}, ["create:expenses","view:expenses","manage:finance","view:finance"]);
  const send = (message:string, requestId = crypto.randomUUID()) =>
    caller.action(api.dealerAssistant.send,{orgId,ar:false,message,requestId});
  for (const message of [
    source+" JOD fuel cash", "paid "+source+" JOD fuel cash", "pending expense "+source+" fuel",
    "two pending expenses: "+source+" dinars for fuel and five dinars for cleaning",
    "paid five fuel cash then "+source+" jod cleaning cash", "receipt "+source+" for installment 7 cash",
  ]) expect((await send(message)).kind,message).toBe("blocked");
  expect(net.anthropic).toHaveLength(0);
  expect(await t.run(ctx=>ctx.db.query("aiAssistantProposals").first())).toBeNull();
  const id = crypto.randomUUID();
  const valid = await send("103 jod fuel cash",id);
  if (valid.kind !== "review") throw Error(valid.text);
  expect((await send(source+" jod fuel cash", id)).kind).toBe("blocked");
  expect((await send(source+" jod fuel cash")).kind).toBe("blocked");
  expect(await send("١٠٣ دينار fuel cash")).toEqual(valid);
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("transactions").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("collectionPayments").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("journalEntries").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("a pre-cutover list snapshot lacks the original notation and must be reissued", async () => {
  const { caller, t, orgId, net } = await setup({}, ["create:expenses"]);
  const original = { orgId, ar:false, message:"103 jod fuel cash",requestId:crypto.randomUUID() };
  const review = await caller.action(api.dealerAssistant.send,original);
  if (review.kind !== "review") throw Error(review.text);
  await t.run(async ctx=>{
    const row = await ctx.db.get(review.proposalId);
    if (!row?.conversation) throw Error("Missing list");
    const data = JSON.parse(row.conversation.snapshot) as unknown;
    const steps = Array.isArray(data) ? data : (data as {steps:unknown}).steps;
    if (!Array.isArray(steps) || !steps.length) throw Error("Expected a nonempty list");
    await ctx.db.patch(row._id,{conversation:{...row.conversation,snapshot:JSON.stringify(steps)}});
  });
  expect((await caller.action(api.dealerAssistant.send,original)).kind).toBe("blocked");
  const stale = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command:"confirm all"});
  expect(stale.kind).toBe("blocked");
  const fresh = await caller.action(api.dealerAssistant.send,{...original,requestId:crypto.randomUUID()});
  if (fresh.kind !== "review") throw Error(fresh.text);
  expect(fresh.proposalId).not.toBe(review.proposalId);
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each(["10³","1\uFE7703"])("unsupported numeric spelling cannot replay a receipt through a bound alias or a reversal, %s", async source => {
  const {caller,role,t,orgId,net} = await setup({},["create:expenses","view:expenses","manage:finance"]);
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  const aliasId = crypto.randomUUID(), originalId = crypto.randomUUID();
  const send = (message:string, requestId = crypto.randomUUID()) => caller.action(api.dealerAssistant.send,{orgId,ar:false,message,requestId});
  const original = () => send("103 jod fuel cash",originalId);
  const review = await original();
  if (review.kind !== "review") throw Error(review.text);
  expect(await send("paid 103 fuel cash",aliasId)).toEqual(review);
  const incoming = "paid "+source+" fuel cash";
  await t.run(async ctx=>{
    const alias = (await ctx.db.query("aiAssistantProposals").collect()).find(p=>p.requestId===aliasId);
    if (alias?.replayOf !== review.proposalId) throw Error("Missing alias");
    await ctx.db.patch(alias._id,{message:incoming});
  });
  expect((await send(incoming,aliasId)).kind).toBe("blocked");
  const receipt = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command:"confirm all"});
  expect(receipt.kind).toBe("done");
  vi.setSystemTime(new Date("2026-12-27T21:02:00Z"));
  expect(await original()).toEqual(receipt);
  expect((await send(incoming)).kind).toBe("blocked");
  const [bill] = await t.run(ctx=>ctx.db.query("expenses").collect());
  await caller.mutation(api.expenses.reverseExpense,{orgId,expenseId:bill._id,reason:"Correction"});
  expect(await original()).toEqual(receipt);
  expect((await send(incoming,aliasId)).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").collect())).toHaveLength(1);
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  expect((await original()).kind).toBe("blocked");
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test.each([
  [false, "pending expense 3 salaries", "pending expense 3 JOD salaries"],
  [true, "مصروف معلق ٣ رواتب", "مصروف معلق ٣ دنانير رواتب"],
] as const)("an ordinary pre-upgrade quantity cannot be replayed, edited into approval or confirmed, Arabic = %s", async (ar, count, explicit) => {
  const { t, caller, net, orgId } = await setup({ amount:3, title:ar ? "رواتب" : "salaries", category:"SALARIES", payment:"PENDING" }, ["create:expenses"]);
  const requestId = crypto.randomUUID();
  const send = (message: string) => caller.action(api.dealerAssistant.send, { orgId, ar, requestId, message });
  const review = await send(explicit);
  if (review.kind !== "review") throw Error(review.text);
  await t.run(ctx => ctx.db.patch(review.proposalId, {message: count}));
  const confirm = (command: string) => caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:review.proposalId, command});
  expect((await send(count)).kind).toBe("blocked");
  await expect(confirm("confirm")).rejects.toThrow();
  expect((await confirm("change amount to 7")).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(1);
});

test("a provider date or payment suffix cannot turn an ordinary quantity into money", async () => {
  const { caller, net, orgId, t } = await setup({ amount:3, title:"fees", category:"FEES", payment:"PENDING" }, ["create:expenses"]);
  for (const message of [
    "pending expense 3 fees اول امبارح", "مصروف معلق ٣ رواتب أول امبارح",
    "pending expense 3 fees tomorrow", "pending expense 3 fees cheque",
    "pending expense 3 fees yesterday cheque",
  ]) {
    const reply = await caller.action(api.dealerAssistant.send, { orgId, ar:false, message });
    expect(reply.kind, message).toBe("blocked");
    expect(net.anthropic, message).toHaveLength(0);
  }
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
});

test("a completed single bill keeps its receipt without allowing a new ambiguous submission", async () => {
  const { t, caller, orgId, role, net } = await setup(
    { amount:3, title:"fees", category:"FEES", payment:"PENDING" }, ["create:expenses", "view:expenses"],
  );
  const args = {orgId, ar:false, requestId:crypto.randomUUID(), message:"pending expense 3 for fees"};
  const review = await caller.action(api.dealerAssistant.send, args);
  if (review.kind !== "review") throw new Error(review.text);
  const confirmation = {orgId, proposalId:review.proposalId, command:"confirm"};
  const done = await caller.mutation(api.dealerAssistant.confirm, confirmation);
  expect(done.kind).toBe("done");
  for (const command of ["cancel", "change amount to 7", "paid 7 fuel cash", "confirm all", "إلغاء"]) {
    const response = await caller.mutation(api.dealerAssistant.confirm, {...confirmation, command});
    expect(response.kind, command).toBe("blocked");
    expect(response.text).toMatch(/original.*saved.*didn.t apply.*cancel/is);
  }
  const message = "pending expense 3 fees";
  await t.run(ctx => ctx.db.patch(review.proposalId, {message}));
  const replay = () => caller.action(api.dealerAssistant.send, {...args, message});
  expect(await replay()).toEqual(done);
  expect(await caller.mutation(api.dealerAssistant.confirm, confirmation)).toEqual(done);
  expect((await caller.action(api.dealerAssistant.send, {...args, message, requestId:crypto.randomUUID()})).kind).toBe("blocked");
  await t.run(ctx => ctx.db.patch(role, {permissions:[]}));
  expect((await replay()).kind).toBe("blocked");
  await expect(caller.mutation(api.dealerAssistant.confirm, confirmation)).rejects.toThrow();
  const saved = await t.run(ctx => ctx.db.query("expenses").collect());
  expect(saved.map(row => [row.amount, row.status])).toEqual([[3, "PENDING"]]);
  expect(net.anthropic).toHaveLength(1);
});

test("direction is checked before expense identity while bank names stay intact", async () => {
  const { parseItem } = await import("./domains/ai/dealerBatchInput");
  for (const raw of ["500 jod from office rent cash", "500 دينار من ايجار المكتب كاش", "paid yesterday 5 from fuel card first"]) {
    expect(parseItem(raw,"JOD","2026-12-27")).toBeNull();
  }
  expect(parseItem("paid 5 fuel card from home","JOD","2026-12-27")).toMatchObject({bank:"from home"});
});

test.each([
  [false, "500 JOD from office rent cash", "paid five fuel cash then "],
  [true, "٥٠٠ دينار من إيجار المكتب كاش", "دفعت خمسة بنزين كاش ثم "],
] as const)("incoming wording never reuses an outgoing review or receipt, Arabic = %s", async (ar, input, prefix) => {
  const { caller, orgId, net, t, role } = await setup({}, ["create:expenses","view:expenses","manage:finance"]);
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  const originalId = crypto.randomUUID(), aliasId = crypto.randomUUID();
  const send = (message:string, requestId = crypto.randomUUID()) =>
    caller.action(api.dealerAssistant.send, {orgId, ar, requestId, message});
  const state = () => t.run(async ctx => ({
    expenses:await ctx.db.query("expenses").collect(), transactions:await ctx.db.query("transactions").collect(),
    payments:await ctx.db.query("collectionPayments").collect(), entries:await ctx.db.query("journalEntries").collect(),
  }));
  const untouched = await state();
  for (const message of [input, prefix + input, "paid " + input, "pending expense " + input.replace(/ (cash|كاش)$/u,"") + "; paid 1 fuel cash"]) {
    const reply = await send(message);
    expect(reply.kind, message).toBe("blocked");
    expect(reply.text).toMatch(/receipt|قبض/iu);
  }
  expect(await state()).toEqual(untouched);
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  const original = () => send("paid 500 JOD for office rent cash",originalId);
  const review = await original();
  if (review.kind !== "review") throw Error(review.text);
  expect((await send(input)).kind).toBe("blocked");
  expect(await send("500 jod for office rent cash",aliasId)).toEqual(review);
  await t.run(async ctx => {
    const row = (await ctx.db.query("aiAssistantProposals").collect()).find(p => p.requestId === aliasId);
    if (row?.replayOf !== review.proposalId) throw Error("Missing retry pointer");
    await ctx.db.patch(row._id,{message:input});
  });
  expect((await send(input,aliasId)).kind).toBe("blocked");
  expect(await state()).toEqual(untouched);
  const receipt = await caller.mutation(api.dealerAssistant.confirm,{orgId, proposalId:review.proposalId, command:"confirm all"});
  expect(receipt.kind).toBe("done");
  const after = await state();
  expect(after.expenses).toHaveLength(1);
  expect(after.transactions).toHaveLength(1);
  vi.setSystemTime(new Date("2026-12-27T21:02:00Z"));
  expect((await send(input)).kind).toBe("blocked");
  expect((await send(input,aliasId)).kind).toBe("blocked");
  expect(await original()).toEqual(receipt);
  expect(await state()).toEqual(after);
  await caller.mutation(api.expenses.reverseExpense, {orgId, expenseId:after.expenses[0]._id, reason:"Incorrect direction"});
  const reversed = await state();
  expect((await send(input,aliasId)).kind).toBe("blocked");
  expect(await original()).toEqual(receipt);
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  expect((await original()).kind).toBe("blocked");
  expect(await state()).toEqual(reversed);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test.each(["confirm all", "cancel", "expire"])("a legacy incoming phrase is never an outgoing authorization on %s", async command => {
  const {caller, t, orgId, net} = await setup({}, ["create:expenses","view:expenses"]);
  const requestId = crypto.randomUUID();
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId, ar:false, message, requestId});
  const review = await send("500 jod for office rent cash");
  if (review.kind !== "review") throw Error(review.text);
  const message = "500 jod from office rent cash";
  await t.run(ctx=>ctx.db.patch(review.proposalId,{message}));
  expect((await send(message)).kind).toBe("blocked");
  const confirm = (command:string) => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command});
  if (command === "expire") {
    vi.setSystemTime(Date.now()+600001);
    await expect(confirm("confirm all")).rejects.toThrow();
  } else {
    expect((await confirm(command)).kind).toBe(command === "cancel" ? "cancelled" : "blocked");
    await expect(confirm("confirm all")).rejects.toThrow();
  }
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("transactions").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  [false, "paid 3 salaries cash"],
  [true, "دفعت ثلاثة رواتب كاش"],
] as const)("a legacy count alias cannot reopen a review or receipt, Arabic = %s", async (ar, quantity) => {
  const { caller, t, orgId, net } = await setup({}, ["create:expenses", "view:expenses", "manage:finance"]);
  const send = (requestId: string, message: string) => caller.action(api.dealerAssistant.send, { orgId, ar, requestId, message });
  const originalId = crypto.randomUUID();
  const aliasId = crypto.randomUUID();
  const original = () => send(originalId, "paid 3 JOD salaries cash");
  const retry = () => send(aliasId, quantity);
  const review = await original();
  if (review.kind !== "review") throw Error(review.text);
  expect(await send(aliasId, "paid 3 for salaries cash")).toEqual(review);
  // Simulate a pointer created before counts needed a currency or preposition.
  await t.run(async ctx => {
    const ref = (await ctx.db.query("aiAssistantProposals").collect()).find(row => row.requestId === aliasId);
    if (ref?.replayOf !== review.proposalId) throw Error("missing reference");
    await ctx.db.patch(ref._id, { message: quantity });
  });
  expect((await retry()).kind).toBe("blocked");
  expect(await original()).toEqual(review);
  const receipt = await caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:review.proposalId, command:"confirm all"});
  expect(receipt.kind).toBe("done");
  expect((await retry()).kind).toBe("blocked");
  const expenses = () => t.run(ctx => ctx.db.query("expenses").collect());
  const [bill] = await expenses();
  await caller.mutation(api.expenses.reverseExpense, {orgId, expenseId:bill._id, reason:"Wrong payment"});
  const reversed = await expenses();
  expect(reversed).toHaveLength(1);
  expect((await retry()).kind).toBe("blocked");
  expect(await original()).toEqual(receipt);
  expect(await expenses()).toEqual(reversed);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test.each([
  [false, "paid 3 salaries cash", "paid 3 jod salaries cash"],
  [true, "دفعت 3 رواتب كاش", "دفعت 3 دنانير رواتب كاش"],
] as const)("explicit money replaces an unusable legacy review, Arabic = %s", async (ar, oldText, explicit) => {
  const { caller, t, orgId, net } = await setup({}, ["create:expenses", "view:expenses", "manage:finance"]);
  const originalId = crypto.randomUUID();
  const freshId = crypto.randomUUID();
  const send = (requestId: string, message: string) => caller.action(api.dealerAssistant.send, { orgId, ar, requestId, message });
  const old = await send(originalId, explicit);
  if (old.kind !== "review") throw Error(old.text);
  await t.run(ctx => ctx.db.patch(old.proposalId, { message: oldText }));
  const fresh = () => send(freshId, explicit);
  const review = await fresh();
  if (review.kind !== "review") throw Error(review.text);
  expect(review.proposalId).not.toBe(old.proposalId);
  expect((await t.run(ctx => ctx.db.get(old.proposalId)))?.conversation?.state).toBe("cancelled");
  expect((await send(originalId, oldText)).kind).toBe("blocked");
  expect(await fresh()).toEqual(review);
  const receipt = await caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:review.proposalId, command:"confirm all"});
  expect(receipt.kind).toBe("done");
  const expenses = () => t.run(ctx => ctx.db.query("expenses").collect());
  const [bill] = await expenses();
  await caller.mutation(api.expenses.reverseExpense, {orgId, expenseId:bill._id, reason:"Wrong payment"});
  const reversed = await expenses();
  expect(reversed).toHaveLength(1);
  expect(await fresh()).toEqual(receipt);
  expect(await send(crypto.randomUUID(), explicit)).toEqual(receipt);
  expect((await send(originalId, oldText)).kind).toBe("blocked");
  expect(await expenses()).toEqual(reversed);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("a genuine legacy receipt remains available without admitting its bare count as a new charge", async () => {
  const { caller, t, orgId } = await setup({}, ["create:expenses", "view:expenses", "manage:finance"]);
  const requestId = crypto.randomUUID();
  const send = (message: string, id = requestId) => caller.action(api.dealerAssistant.send, { orgId, ar:false, requestId:id, message });
  const explicit = "paid 3 jod salaries cash";
  const old = "paid 3 salaries cash";
  const review = await send(explicit);
  if (review.kind !== "review") throw Error(review.text);
  const receipt = await caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:review.proposalId, command:"confirm all"});
  expect(receipt.kind).toBe("done");
  await t.run(ctx => ctx.db.patch(review.proposalId, {message:old}));
  expect(await send(old)).toEqual(receipt);
  expect((await send(old, crypto.randomUUID())).kind).toBe("blocked");
  expect(await send(explicit, crypto.randomUUID())).toEqual(receipt);
  expect(await t.run(ctx => ctx.db.query("expenses").collect())).toHaveLength(1);
}, 30000);

test.each(["quote", "deal"])("a lost %s receipt cannot acknowledge another instruction", async kind => {
  const { t, d, orgId, role, caller, net } = await setup({}, [
    "create:sales", "view:sales", "view:customers", "view:vehicles", "view:users",
  ]);
  await t.run(async ctx => {
    await ctx.db.patch(d.customerId, {firstName:"أحمد",lastName:"محمد"});
    await ctx.db.patch(d.vehicleId, {model:"كورولا",color:"أبيض"});
    await ctx.db.patch(d.userId, {name:"خالد"});
    await ctx.db.insert("orgCustomerStatuses", {orgId,label:"موظف",isActive:true,order:1});
    await ctx.db.insert("financeCompanies", {orgId,name:"الاتحاد",isActive:true,
      profitRate:7,maxTermMonths:60,gracePeriodMonths:0,adminFees:100});
  });
  const message = (kind === "quote" ? "جهز عرض سعر" : "بيعنا") +
    " كورولا لأحمد محمد الموظف خالد تمويل الاتحاد الموافقة ١٥ ألف دفعة ألفين ٧٪ ٤٨ شهر موظف";
  const first = await caller.action(api.dealerAssistant.send, {orgId,ar:true,message});
  if (first.kind !== "clarify") throw Error(first.text);
  const review = await caller.mutation(api.dealerAssistant.confirm, {orgId,proposalId:first.proposalId,command:"17000"});
  if (review.kind !== "review") throw Error(review.text);
  const confirm = (command:string) => caller.mutation(api.dealerAssistant.confirm, {orgId,proposalId:review.proposalId,command});
  const saved = await confirm("اعتمد");
  expect(saved.kind).toBe("done");
  for (const command of ["إلغاء", "عدل السعر إلى ١٠", "افتح صفقة جديدة", "تأكيد الكل"]) {
    const refused = await confirm(command);
    expect(refused.kind,command).toBe("blocked");
    expect(refused.text).toMatch(/الأصلي.*ما طبّقت.*ألغ/u);
  }
  expect(await confirm("confirm")).toEqual(saved);
  const permissions = await t.run(async ctx => (await ctx.db.get(role))?.permissions);
  await t.run(ctx => ctx.db.patch(role, {permissions:[]}));
  await expect(confirm("إلغاء")).rejects.toThrow();
  if (!permissions) throw Error("missing role");
  await t.run(ctx => ctx.db.patch(role, {permissions}));
  vi.setSystemTime(Date.now() + 600001);
  await expect(confirm("اعتمد")).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query("quotes").collect())).toHaveLength(1);
  expect(await t.run(ctx => ctx.db.query("financeApplications").collect())).toHaveLength(kind === "deal" ? 1 : 0);
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  ["prepare cash quote for Cust Omer Qin L", ". For the second vehicle price 25000"],
  ["open cash deal Cust Omer Qin L", " وللصفقة الثانية السعر ٢٥٠٠٠"],
  ["جهز عرض سعر كاش Cust Omer Qin L", " وللسيارة الثانية سعر ٢٥٠٠٠"],
  ["بعنا كاش Cust Omer Qin L", " لأخرى بسعر ٢٥٠٠٠"],
  ["prepare cash quote for Cust Omer Qin L", " price 25000 price 27000"],
  ["open cash deal Cust Omer Qin L", " price 25000 not 26000"],
])("only complete terms for one sale can be proposed, %s%s", async (first, extra) => {
  const {caller, t, orgId, net} = await setup({}, ["create:sales","view:sales","view:customers","view:vehicles"]);
  const send = (message: string) => caller.action(api.dealerAssistant.send,{orgId, message, ar:false});
  expect((await send(first + extra)).kind).toBe("blocked");
  expect((await send(first)).kind).toBe("clarify");
  const ok = await send(first + " price 25000");
  expect(ok.kind).toBe("review");
  expect(ok.text).toContain("25000");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test.each(["quote","deal"])("a numeric model needs independent evidence on %s recovery", async kind => {
  const {t, caller, orgId, d, net} = await setup({},["create:sales","view:sales","view:customers","view:vehicles"]);
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"500"}));
  const base = "prepare cash "+kind+" for Cust Omer price 25 thousand";
  const args = {orgId, ar:false, requestId:crypto.randomUUID(), message:base+" car 500"};
  const review = await caller.action(api.dealerAssistant.send,args);
  if (review.kind !== "review") throw Error(review.text);
  expect(review.text).toContain("25000");
  const message = base+" 500";
  await t.run(ctx=>ctx.db.patch(review.proposalId,{message}));
  const respond = (command:string)=>caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command});
  expect((await caller.action(api.dealerAssistant.send,{...args,message})).kind).toBe("blocked");
  await expect(respond("confirm")).rejects.toThrow();
  expect((await respond("change price to 25500")).kind).toBe("blocked");
  expect((await respond("cancel")).kind).toBe("cancelled");
  const fresh = await caller.action(api.dealerAssistant.send,{orgId,ar:true,
    message:"جهز عرض سعر كاش Cust Omer السعر ٢٥٬٥٠٠ السيارة ٥٠٠"});
  if (fresh.kind !== "review") throw Error(fresh.text);
  expect(fresh.text).toContain("25500");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("vehicleCommitmentClaims").first())).toBeNull();
  expect((await t.run(ctx=>ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a monetary value cannot hide an independently named model in configured financing", async () => {
  const {t,d,orgId,caller,net} = await setup({}, ["view:sales","view:customers","view:vehicles"]);
  await t.run(async ctx=>{
    await ctx.db.patch(d.vehicleId,{model:"500"});
    await ctx.db.insert("orgCustomerStatuses",{orgId,label:"Worker",isActive:true,order:1});
    await ctx.db.insert("financeCompanies",{orgId,name:"Lender",isActive:true,profitRate:7,maxTermMonths:60,gracePeriodMonths:0,adminFees:100});
  });
  const message = "prepare financed quote for Cust Omer car 500 with Lender price 25500 approval 24000 deposit 2000 7% 48 months Worker";
  const reply = await caller.action(api.dealerAssistant.send,{orgId,message,ar:false});
  if (reply.kind!=="review") throw Error(reply.text);
  expect(reply.text).toMatch(/25500[\s\S]+24000[\s\S]+48[\s\S]+2000/);
  expect(net.anthropic).toHaveLength(0);
},30000);

test("an Arabic quote opener cannot label a model year as a price", async () => {
  const {caller, t, orgId, d, net} = await setup({}, ["view:sales","view:customers","view:vehicles"]);
  await t.run(async ctx => {
    await ctx.db.patch(d.customerId,{firstName:"أحمد",lastName:"محمد"});
    await ctx.db.patch(d.vehicleId,{model:"كورولا",year:2024});
  });
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId, ar:true, message});
  const ambiguous = await send("جهز عرض سعر ٢٠٢٤ كاش كورولا لأحمد محمد");
  expect(ambiguous.kind).toBe("blocked");
  const review = await send("جهز عرض سعر كاش كورولا لأحمد محمد السعر ٢٥٠٠٠ دينار");
  expect(review.kind).toBe("review");
  expect(review.text).toContain("25000");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  "prepare cash quote for Cust Omer Qin L and start another deal price 25000",
  "prepare cash quote for Cust Omer Qin L. For the second vehicle price 25000",
  "prepare cash quote for Cust Omer Qin L وللصفقة الثانية السعر ٢٥٠٠٠",
  "جهز عرض سعر ٢٥٠٠٠ كاش Cust Omer Qin L",
])("a legacy mixed quote cannot confirm a misplaced price in %s", async message => {
  const {t,caller,orgId,net} = await setup({}, ["view:sales","view:customers","view:vehicles"]);
  const args = {orgId,ar:false,message:"prepare cash quote for Cust Omer Qin L price 25000",requestId:crypto.randomUUID()};
  const review = await caller.action(api.dealerAssistant.send,args);
  if (review.kind!=="review") throw Error(review.text);
  await t.run(ctx=>ctx.db.patch(review.proposalId,{message}));
  expect((await caller.action(api.dealerAssistant.send,{...args,message})).kind).toBe("blocked");
  const respond = (command:string) => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command});
  await expect(respond("confirm")).rejects.toThrow();
  expect((await respond("change price to 24000")).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each(["quote","deal"])("an old %s cannot reuse source amounts, even after previous edits", async kind => {
  const { t, d, caller, orgId, net } = await setup({}, ["create:sales","view:sales","view:customers","view:vehicles"]);
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"2000"}));
  const first = kind === "quote" ? "prepare cash quote" : "open cash deal";
  const original = first+" for Cust Omer 2000 price 2000";
  const args = {orgId, ar:true, requestId:crypto.randomUUID(), message:original};
  const review = await caller.action(api.dealerAssistant.send,args);
  if (review.kind !== "review") throw Error(review.text);
  // Build the actual snapshot from an unambiguous price and model, then
  // reproduce an unversioned row whose one numeric span did both jobs.
  const message = kind === "quote" ? "جهز عرض سعر ألفين كاش Cust Omer" : "open cash deal Cust Omer 2000";
  await t.run(async ctx=>{
    const row = await ctx.db.get(review.proposalId);
    if (!row?.conversation) throw Error("Missing original");
    await ctx.db.patch(row._id,{model:"local",message,conversation:{...row.conversation, revision:2}});
  });
  const command = (value:string) => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command:value});
  expect((await caller.action(api.dealerAssistant.send,{...args,message})).kind).toBe("blocked");
  await expect(command("confirm")).rejects.toThrow();
  expect((await command("change price to 25000")).kind).toBe("blocked");
  expect((await command("change employee to Ali")).kind).toBe("blocked");
  expect((await command("cancel")).kind).toBe("cancelled");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
  expect((await t.run(ctx => ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  const fresh = await caller.action(api.dealerAssistant.send,{orgId, ar:true, message});
  expect(fresh.kind).toBe(kind === "quote" ? "blocked" : "clarify");
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("new price corrections stay executable and historical completed receipts still require current access", async () => {
  const {t,role,orgId,caller,net} = await setup({},["view:sales","view:customers","view:vehicles"]);
  const send = () => caller.action(api.dealerAssistant.send,{orgId,ar:false,message:"prepare cash quote for Cust Omer Qin L price 25000"});
  const first = await send();
  if (first.kind !== "review") throw Error(first.text);
  const corrected = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:first.proposalId,command:"change price to 26000"});
  if (corrected.kind !== "review") throw Error(corrected.text);
  expect(corrected.text).toContain("26000");
  const accept = () => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:corrected.proposalId,command:"confirm"});
  const receipt = await accept();
  expect(receipt.kind).toBe("done");
  await t.run(ctx=>ctx.db.patch(corrected.proposalId,{model:"local"}));
  expect(await accept()).toEqual(receipt);
  const permissions = await t.run(ctx => ctx.db.get(role));
  if (!permissions) throw Error("Missing role");
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  await expect(accept()).rejects.toThrow();
  await t.run(ctx=>ctx.db.patch(role,{permissions:permissions.permissions}));
  vi.setSystemTime(Date.now()+600001);
  await expect(accept()).rejects.toThrow();
  expect((await t.run(ctx=>ctx.db.query("quotes").collect())).map(q=>q.vehiclePrice)).toEqual([26000]);
  expect(net.anthropic).toHaveLength(0);
});

test("a repeated send recovers the same review and cannot be repurposed", async () => {
  const {caller, orgId, t} = await setup({});
  const args = {orgId, ar:false, message:"add task Call Ali tomorrow", requestId:crypto.randomUUID()};
  const reply = await caller.action(api.dealerAssistant.send, args);
  if (reply.kind !== "review") throw Error(reply.text);
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(reply);
  expect((await caller.action(api.dealerAssistant.send, {...args, message:"add task Call Omar tomorrow"})).kind).toBe("blocked");
  const accept = {orgId, proposalId:reply.proposalId, command:"confirm"};
  const result = await caller.mutation(api.dealerAssistant.confirm, accept);
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(result);
  expect(await t.run(ctx => ctx.db.query("tasks").take(2))).toHaveLength(1);
  const other = await caller.action(api.dealerAssistant.send, {...args, requestId:crypto.randomUUID()});
  if (other.kind !== "review") throw Error(other.text);
  const cancel = {...accept, proposalId:other.proposalId, command:"ألغي"};
  const cancelled = await caller.mutation(api.dealerAssistant.confirm, cancel);
  expect(cancelled.kind).toBe("cancelled");
  expect(await caller.mutation(api.dealerAssistant.confirm, cancel)).toEqual(cancelled);
  await expect(caller.mutation(api.dealerAssistant.confirm, {...cancel, command:"confirm"})).rejects.toThrow();
});

test("while provider work is pending, a send retry retains its id and performs no second extraction", async () => {
  const {caller, orgId} = await setup({}, ["create:expenses"]);
  const args = {orgId, ar:false, message:"pending expense 35 fuel", requestId:crypto.randomUUID()};
  let release = () => {}, started = () => {};
  const wait = new Promise<void>(resolve => {release = resolve;});
  const entered = new Promise<void>(resolve => {started = resolve;});
  const net = stubNetwork(async () => {
    started();
    await wait;
    return anthropicMessage(JSON.stringify({title:"fuel", amount:35, category:"TRANSPORT", payment:"PENDING"}));
  });
  const first = caller.action(api.dealerAssistant.send, args);
  await entered;
  const retry = await caller.action(api.dealerAssistant.send, args);
  release();
  const review = await first;
  expect(retry.kind).toBe("processing");
  expect(review.kind).toBe("review");
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(review);
  expect(net.anthropic).toHaveLength(1);
});

test("an interrupted finish retains the extraction identity after access returns", async () => {
  const {t,caller,orgId,role}=await setup({},["create:expenses"]);
  const args={orgId,ar:false,message:"pending expense 35 fuel",requestId:crypto.randomUUID()};
  let revoke = true;
  const net=stubNetwork(async () => {
    if (revoke) await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
    return anthropicMessage(JSON.stringify({title:"fuel", amount:35, category:"TRANSPORT", payment:"PENDING"}));
  });
  const reply=await caller.action(api.dealerAssistant.send,args);
  expect(reply.kind).toBe("processing");
  expect((await caller.action(api.dealerAssistant.send,args)).kind).toBe("blocked");
  revoke = false;
  await t.run(ctx=>ctx.db.patch(role,{permissions:["create:expenses"]}));
  const freshSession = {...args, requestId:crypto.randomUUID()};
  const review = await caller.action(api.dealerAssistant.send,freshSession);
  if (review.kind !== "review") throw Error(review.text);
  expect(review.text).toContain("Unpaid expense");
  // The restored session presented the proposal while the original action
  // was between storing the result and reading it. Its final read must agree.
  const delayed = {orgId, proposalId:review.proposalId};
  expect(await caller.mutation(internal.dealerAssistant.readExtraction, delayed)).toEqual(review);
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  await expect(caller.mutation(internal.dealerAssistant.readExtraction, delayed)).rejects.toThrow();
  await t.run(ctx=>ctx.db.patch(role,{permissions:["create:expenses"]}));
  expect(await caller.action(api.dealerAssistant.send,args)).toEqual(review);
  expect(await caller.action(api.dealerAssistant.send,freshSession)).toEqual(review);
  expect(net.anthropic).toHaveLength(1);
  await t.run(ctx=>ctx.db.patch(review.proposalId,{requestedAt:Date.now()-601_000}));
  expect((await caller.action(api.dealerAssistant.send,freshSession)).kind).toBe("blocked");
  expect((await caller.action(api.dealerAssistant.send,args)).kind).toBe("blocked");
  expect(net.anthropic).toHaveLength(1);
  expect((await caller.action(api.dealerAssistant.send,{...args, requestId:crypto.randomUUID()})).kind).toBe("review");
  expect(net.anthropic).toHaveLength(2);
});

test("the provider cannot turn a date component into the expense amount", async () => {
  const {caller,orgId,t} = await setup({},["create:expenses"]);
  const args = {orgId,ar:false,message:"pending expense 35 fuel 2026-12-27",requestId:crypto.randomUUID()};
  const net=stubNetwork(async () => anthropicMessage(JSON.stringify({
    title:"fuel",amount:12,date:"2026-12-27",category:"TRANSPORT",payment:"PENDING",
  })));
  expect((await caller.action(api.dealerAssistant.send,args)).kind).toBe("blocked");
  expect((await caller.action(api.dealerAssistant.send,args)).kind).toBe("blocked");
  expect(net.anthropic).toHaveLength(1);
  expect(await t.run(ctx=>ctx.db.query("expenses").take(1))).toHaveLength(0);
});
