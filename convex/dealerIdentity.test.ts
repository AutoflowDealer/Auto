// @vitest-environment node
import { expect, test } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { choose } from "./domains/ai/dealerLocal";
import { parseFields } from "./domains/ai/dealerFields";

async function identitySetup() {
  const fixture = await setup({}, [
    "create:expenses", "view:expenses", "manage:finance", "view:finance",
    "create:sales", "view:sales", "view:customers", "view:vehicles",
  ]);
  const { caller, orgId } = fixture;
  const bank = (name: string) => caller.mutation(api.bankAccounts.create, {
    orgId, name, currency:"JOD", openingBalanceMinor:0, openingBalanceDate:Date.now(),
  });
  const send = (message: string, requestId = crypto.randomUUID()) =>
    caller.action(api.dealerAssistant.send, { orgId, message, requestId, ar:/\p{Script=Arabic}/u.test(message) });
  const debt = (title:string) => caller.mutation(api.collections.createReceivable,{
    orgId, customerId:fixture.d.customerId, amount:100, dueDate:Date.now(), title,
    sourceType:"INTERNAL_INSTALLMENT", creditSystemKey:"MISCELLANEOUS_INCOME", idempotencyKey:crypto.randomUUID(),
  });
  return { ...fixture, bank, send, debt };
}

test.each([
  "5 JOD fuel card Example Co.",
  "paid 5 fuel bank transfer Example Co.",
  "٥ دينار بنزين بطاقة Example Co.",
  "صرف ٥ بنزين حوالة Example Co。",
  "5 JOD fuel card Example Co.; paid 3 cleaning cash",
  "paid 3 cleaning cash then receive 5 for Installment 7 card Example Co.",
])("never shorten a bank account in %s", async message => {
  const { t, orgId, d, bank, send, caller, net } = await identitySetup();
  const plain = await bank("Example Co");
  const dotted = await bank("Example Co.");
  expect(dotted).not.toBe(plain);
  const debt = await caller.mutation(api.collections.createReceivable,{
    orgId, customerId:d.customerId, amount:100, dueDate:Date.now(), title:"Installment 7",
    sourceType:"INTERNAL_INSTALLMENT", creditSystemKey:"MISCELLANEOUS_INCOME", idempotencyKey:crypto.randomUUID(),
  });
  expect((await send(message)).kind).toBe("blocked");
  expect((await send("5 JOD fuel card Example Co")).kind).toBe("blocked");
  expect((await send("5 JOD fuel cash.")).kind).toBe("review");
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("collectionPayments").first())).toBeNull();
  expect((await t.run(ctx => ctx.db.get(debt)))?.outstandingAmount).toBe(100);
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a punctuated bank cannot borrow an earlier review, receipt or reversal", async () => {
  const { t, caller, role, orgId, bank, send, net } = await identitySetup();
  const target = await bank("Example Co");
  const id = crypto.randomUUID(), alias = crypto.randomUUID();
  const message = "5 JOD fuel card Example Co";
  const first = await send(message,id);
  if (first.kind!=="review") throw Error(first.text);
  expect(await send("paid "+message,alias)).toEqual(first);
  const confirm = () => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:first.proposalId,command:"confirm all"});
  const done = await confirm();
  expect(done.kind).toBe("done");
  const [expense] = await t.run(ctx=>ctx.db.query("expenses").collect());
  expect(expense.bankAccountId).toBe(target);
  await bank("Example Co.");
  expect((await send(message+".",id)).kind).toBe("blocked");
  expect((await send("paid "+message+".",alias)).kind).toBe("blocked");
  expect((await send(message+".")).kind).toBe("blocked");
  expect(await send(message,id)).toEqual(done);
  await caller.mutation(api.expenses.reverseExpense,{orgId,expenseId:expense._id,reason:"Correction"});
  expect(await send(message,id)).toEqual(done);
  expect((await send(message+".")).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").collect())).toHaveLength(1);
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  expect((await send(message,id)).kind).toBe("blocked");
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a bank collision appearing after review stops confirmation atomically", async () => {
  const { t, caller, orgId, bank, send, net } = await identitySetup();
  await bank("Example Co");
  const reply = await send("paid 3 cleaning cash then paid 5 fuel card Example Co");
  if (reply.kind!=="review") throw Error(reply.text);
  await bank("Example Co.");
  const result = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:reply.proposalId,command:"confirm all"});
  expect(result.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("transactions").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("journalEntries").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
},30000);

test.each(["prepare cash quote","open cash deal","جهز عرض سعر كاش","افتح صفقة كاش"])(
  "a shortened model cannot select a different vehicle on %s or a bound retry", async start => {
    const {t, d, orgId, send, caller, net} = await identitySetup();
    await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"Example",vin:"123456789AB012345"}));
    const message = start+" for Cust Omer price 25000 car Example.";
    const id = crypto.randomUUID();
    const original = await send(message,id);
    if (original.kind!=="review") throw Error(original.text);
    const twin = await t.run(ctx=>ctx.db.insert("vehicles",{
      orgId,make:"BYD",model:"Example.",year:2025,mileage:1200,color:"Silver",
      fuelType:"Electric",transmission:"Automatic",sellingPrice:25000,status:"AVAILABLE",
    }));
    expect((await send(message,id)).kind).toBe("blocked");
    expect((await send(message)).kind).not.toBe("review");
    expect((await send(start+" for Cust Omer car Example. price 25000")).kind).not.toBe("review");
    await expect(caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:original.proposalId,command:"confirm"})).rejects.toThrow();
    expect((await send(start+" for Cust Omer car 012345 price 25,000.")).kind).toBe("review");
    expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
    expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
    expect(await t.run(ctx=>ctx.db.query("vehicleCommitmentClaims").first())).toBeNull();
    for (const carId of [d.vehicleId,twin]) expect((await t.run(ctx=>ctx.db.get(carId)))?.status).toBe("AVAILABLE");
    expect(net.anthropic).toHaveLength(0);
  },30000,
);

test("punctuation siblings remain ambiguous in lender, customer and eligibility lookups", () => {
  for (const name of ["Example Co", "Omar", "Employee", "نموذج"]) {
    expect(choose([name, name+"."],name,x=>x)).toBeUndefined();
    expect(choose([name, name+"."],name+".",x=>x)).toBeUndefined();
    expect(choose([name, "Other"],name,x=>x)).toBe(name);
  }
});

test.each(["1,500","١٬٥٠٠","ألفين"])("money normalization never rewrites the model %s", async model => {
  const {t,d,send,net}=await identitySetup();
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:model==="ألفين"?"2000":"1500"}));
  expect((await send("prepare cash quote for Cust Omer car "+model+" price 25 thousand")).kind).not.toBe("review");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each(["10³","10③","１０３","1\uFE7703","1\u064E03"])("stored account typography is not a valid 103, %s", async spelling => {
  const {t,bank,send,debt,net} = await identitySetup();
  await bank("Reserve "+spelling);
  await debt("Plan");
  expect((await send("5 jod fuel card Reserve 103")).kind).toBe("blocked");
  expect((await send("receive 5 for Plan bank transfer Reserve 103")).kind).toBe("blocked");
  await bank("Reserve 103");
  // Invalid matches still participate in the ambiguity check.
  expect((await send("paid 5 fuel card Reserve 103")).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("collectionPayments").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a stored customer, vehicle or lender cannot use a manufactured identifier", async () => {
  const {t,d,send,net}=await identitySetup();
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"Model 10³"}));
  expect((await send("prepare cash quote for Cust Omer car Model 103 price 25000")).kind).not.toBe("review");
  for (const raw of ["Lender 10³","Omar 10③","Group １０３","Model 1\uFE7703"]) {
    const name = raw.split(" ")[0]+" 103";
    expect(choose([raw],name,x=>x)).toBeUndefined();
    expect(choose([raw,name],name,x=>x)).toBeUndefined();
  }
  expect(choose(["Model ١٠٣"],"Model 103",x=>x)).toBe("Model ١٠٣");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("an account renamed to unsupported digits cannot inherit its old confirmation", async () => {
  const {t,caller,orgId,bank,send,net}=await identitySetup();
  const target=await bank("Reserve ١٠٣");
  const id=crypto.randomUUID();
  const text="paid 5 fuel card Reserve 103";
  const review=await send(text,id);
  if(review.kind!=="review")throw Error(review.text);
  await t.run(ctx=>ctx.db.patch(target,{name:"Reserve 10³"}));
  expect((await send(text,id)).kind).toBe("blocked");
  expect((await send(text)).kind).toBe("blocked");
  const confirm=await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command:"confirm all"});
  expect(confirm.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  ["Plan Cash.","receive 5 for Plan Cash."],
  ["Plan.","receive 5 for Plan cash"],
  ["Plan كاش.","قبض ٥ على Plan كاش."],
  ["Plan نقدا،","قبض ٥ على Plan نقداً"],
  ["Plan Card.","receive 5 for Plan card First"],
  ["Plan bank transfer。","paid 3 fuel cash then receive 5 for Plan bank transfer First"],
])("a payment method must not hide debt %s", async (longer,message)=>{
  const {t,send,bank,debt,net}=await identitySetup();
  await bank("First");
  const small=await debt("Plan"), other=await debt(longer);
  const result=await send(message);
  expect(result.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("collectionPayments").first())).toBeNull();
  for(const id of [small,other])expect((await t.run(ctx=>ctx.db.get(id)))?.outstandingAmount).toBe(100);
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a single stored debt cannot normalize a superscript to the requested number", async ()=>{
  const {t,send,debt}=await identitySetup();
  const id=await debt("Plan 10³");
  expect((await send("receive 5 for Plan 103 cash")).kind).toBe("blocked");
  expect((await t.run(ctx=>ctx.db.get(id)))?.outstandingAmount).toBe(100);
});

test("a punctuated method sibling appearing at confirmation stops the entire mixed list", async ()=>{
  const {t,caller,orgId,send,debt,net}=await identitySetup();
  const id=await debt("Plan");
  const message="paid 3 fuel cash then receive 5 for Plan cash";
  const request=crypto.randomUUID();
  const review=await send(message,request);
  if(review.kind!=="review")throw Error(review.text);
  await debt("Plan Cash.");
  const effects=()=>t.run(async ctx=>({
    due:(await ctx.db.get(id))?.outstandingAmount, expenses:await ctx.db.query("expenses").collect(),
    payments:await ctx.db.query("collectionPayments").collect(),transactions:await ctx.db.query("transactions").collect(),
    journals:await ctx.db.query("journalEntries").collect(),
  }));
  const before=await effects();
  const confirm=await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:review.proposalId,command:"confirm all"});
  expect(confirm.kind).toBe("blocked");
  expect((await send(message,request)).kind).toBe("blocked");
  expect(await effects()).toEqual(before);
  expect(net.anthropic).toHaveLength(0);
},30000);

async function saleIdentity() {
  const fixture=await identitySetup();
  const {t,d,orgId,caller,net}=fixture;
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"نموذج",vin:"123456789AB012345"}));
  const sibling=(model:string)=>t.run(ctx=>ctx.db.insert("vehicles",{
    orgId,make:"BYD",model,year:2025,mileage:1200,color:"Silver",fuelType:"Electric",
    transmission:"Automatic",sellingPrice:25000,status:"AVAILABLE",
  }));
  const untouched=async()=>{
    const effects=await t.run(async ctx=>[
      await ctx.db.query("quotes").first(),await ctx.db.query("financeApplications").first(),
      await ctx.db.query("vehicleCommitmentClaims").first(),await ctx.db.query("transactions").first(),
      await ctx.db.query("journalEntries").first(),await ctx.db.query("expenses").first(),
      await ctx.db.query("collectionPayments").first(),
    ]);
    expect(effects.every(value=>value===null)).toBe(true);
    const cars=await t.run(ctx=>ctx.db.query("vehicles").collect());
    expect(cars.every(c=>c.status==="AVAILABLE")).toBe(true);
    expect(net.anthropic).toHaveLength(0);
  };
  const reply=(proposalId: Id<"aiAssistantProposals">,command:string) =>
    caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId,command});
  return {...fixture,sibling,untouched,reply};
}

test.each(["prepare cash quote","open cash deal","جهز عرض سعر كاش","افتح صفقة كاش"])(
  "attached Arabic identity must be unique for %s",async start=>{
    const {sibling,send,untouched}=await saleIdentity();
    await sibling("النموذج.");
    const message=start+" price 25000 for Cust Omer النموذج.";
    expect((await send(message)).kind).not.toBe("review");
    expect((await send(start+" price 25000 for Cust Omer car 012345")).kind).toBe("review");
    await untouched();
  },30000,
);

test.each(["prepare cash quote","open cash deal"])(
  "new active sale sibling after %s review cannot authorize a vehicle",async start=>{
    const {sibling,send,untouched,reply}=await saleIdentity();
    const message=start+" price 25000 for Cust Omer النموذج.";
    const id=crypto.randomUUID();
    const original=await send(message,id);
    if(original.kind!=="review") throw Error(original.text);
    await sibling("النموذج.");
    await expect(reply(original.proposalId,"confirm")).rejects.toThrow();
    expect((await send(message,id)).kind).toBe("blocked");
    expect((await reply(original.proposalId,"cancel")).kind).toBe("cancelled");
    await untouched();
  },30000,
);

test.each(["ل","ال"])("article collision on a customer starting with %s",async prefix=>{
  const {t,d,orgId,send,untouched}=await saleIdentity();
  await t.run(async ctx=>{
    await ctx.db.patch(d.customerId,{firstName:"رامي",lastName:"عمر"});
    await ctx.db.insert("customers",{orgId,firstName:prefix+"رامي",lastName:"عمر."});
  });
  expect((await send("جهز عرض سعر كاش السعر 25000 سيارة نموذج "+prefix+"رامي عمر.")).kind).not.toBe("review");
  await untouched();
},30000);

test.each(["prepare financed quote","open financed deal"])(
  "status collision before lender restrictions on %s",async start=>{
    const {t,orgId,send,untouched,reply}=await saleIdentity();
    await t.run(async ctx=>{
      const status=await ctx.db.insert("orgCustomerStatuses",{orgId,label:"Worker",isActive:true,order:1});
      await ctx.db.insert("financeCompanies",{orgId,name:"Lender",acceptedStatuses:[status],isActive:true,
        profitRate:7,maxTermMonths:60,gracePeriodMonths:0,adminFees:100});
    });
    const message=start+" for Cust Omer car نموذج with Lender price 25500 deposit 2000 7% 48 months Worker.";
    const request=crypto.randomUUID();
    const first=await send(message,request);
    if(first.kind!=="review") throw Error(first.text);
    await t.run(ctx=>ctx.db.insert("orgCustomerStatuses",{orgId,label:"Worker.",isActive:true,order:2}));
    expect((await send(message,request)).kind).toBe("blocked");
    expect((await send(message)).kind).not.toBe("review");
    await expect(reply(first.proposalId,"confirm")).rejects.toThrow();
    await untouched();
  },30000,
);

test("article collision on an active lender and eligibility",async()=>{
  const {t,orgId,send,untouched}=await saleIdentity();
  await t.run(async ctx=>{
    await ctx.db.insert("orgCustomerStatuses",{orgId,label:"Worker",isActive:true,order:1});
    for (const name of ["وفاء","الوفاء."]) await ctx.db.insert("financeCompanies",{
      orgId,name,isActive:true,profitRate:7,maxTermMonths:60,gracePeriodMonths:0,adminFees:100,
    });
  });
  const message="prepare financed quote for Cust Omer car نموذج price 25500 deposit 2000 7% 48 months Worker الوفاء.";
  expect((await send(message)).kind).not.toBe("review");
  await untouched();
},30000);

test("ambiguous corrected target stays unavailable through expiry and access loss",async()=>{
  const {t,role,send,sibling,untouched,reply}=await saleIdentity();
  const first=await send("prepare cash quote price 25000 for Cust Omer car 012345");
  if(first.kind!=="review") throw Error(first.text);
  await sibling("النموذج.");
  const changed=await reply(first.proposalId,"change vehicle to نموذج");
  if(changed.kind!=="clarify") throw Error(changed.text);
  expect(changed.text).toMatch(/available car|سيارة متاحة/u);
  await expect(reply(first.proposalId,"confirm")).rejects.toThrow();
  const current=await t.run(ctx=>ctx.db.get(role));
  if(!current) throw Error("Missing fixture role");
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  await expect(reply(changed.proposalId,"012345")).rejects.toThrow();
  await t.run(async ctx=>{
    await ctx.db.patch(role,{permissions:current.permissions});
    await ctx.db.patch(changed.proposalId,{requestedAt:Date.now()-601000});
  });
  await expect(reply(changed.proposalId,"012345")).rejects.toThrow();
  await untouched();
},30000);

test.each(["prepare cash quote","open cash deal","جهز عرض سعر كاش","افتح صفقة كاش"])(
  "symbol after a prefix keeps both vehicle readings on %s",async start=>{
    const {t,d,send,sibling,reply,untouched}=await saleIdentity();
    await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"ال#1"}));
    const message=start+" price 25000 for Cust Omer ال#1.";
    const request=crypto.randomUUID();
    const first=await send(message,request);
    if(first.kind!=="review") throw Error(first.text);
    await sibling("#1.");
    await expect(reply(first.proposalId,"confirm")).rejects.toThrow();
    expect((await send(message,request)).kind).toBe("blocked");
    expect((await send(message)).kind).not.toBe("review");
    expect((await reply(first.proposalId,"cancel")).kind).toBe("cancelled");
    await untouched();
  },30000,
);

test.each(["prepare financed quote","open financed deal"])(
  "registered status with symbol is checked before filtering on %s",async start=>{
    const {t,orgId,send,untouched,reply}=await saleIdentity();
    const status=await t.run(async ctx=>{
      const id=await ctx.db.insert("orgCustomerStatuses",{orgId,label:"ال#1",isActive:true,order:1});
      await ctx.db.insert("financeCompanies",{orgId,name:"Lender",acceptedStatuses:[id],isActive:true,
        profitRate:7,maxTermMonths:60,gracePeriodMonths:0,adminFees:100});
      return id;
    });
    const message=start+" for Cust Omer car نموذج with Lender price 25500 deposit 2000 7% 48 months ال#1.";
    const request=crypto.randomUUID();
    const first=await send(message,request);
    if(first.kind!=="review") throw Error(first.text);
    const second=await t.run(ctx=>ctx.db.insert("orgCustomerStatuses",{orgId,label:"#1.",isActive:true,order:2}));
    expect((await send(message,request)).kind).toBe("blocked");
    expect((await send(message)).kind).not.toBe("review");
    await expect(reply(first.proposalId,"confirm")).rejects.toThrow();
    await t.run(async ctx=>{
      const lender=await ctx.db.query("financeCompanies").first();
      if(!lender) throw Error("Missing lender");
      await ctx.db.patch(lender._id,{acceptedStatuses:[status,second]});
    });
    expect((await send(message)).kind).not.toBe("review");
    await untouched();
  },30000,
);

test.each(["ل","ال"])("symbol prefix %s stays ambiguous after correction",async prefix=>{
  const {t,role,d,send,sibling,untouched,reply}=await saleIdentity();
  await sibling("#1.");
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:prefix+"#1"}));
  const first=await send("prepare cash quote for Cust Omer car 012345 price 25000");
  if(first.kind!=="review") throw Error(first.text);
  const edit=await reply(first.proposalId,"change vehicle to "+prefix+"#1");
  if(edit.kind!=="clarify") throw Error(edit.text);
  expect(edit.text).toContain("available car");
  const original=await t.run(ctx=>ctx.db.get(role));
  if(!original) throw Error("Missing fixture role");
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  await expect(reply(edit.proposalId,"012345")).rejects.toThrow();
  await t.run(async ctx=>{
    await ctx.db.patch(role,{permissions:original.permissions});
    await ctx.db.patch(edit.proposalId,{requestedAt:Date.now()-601000});
  });
  await expect(reply(edit.proposalId,"012345")).rejects.toThrow();
  await untouched();
},30000);

test("all identity readings include punctuation before and after the name",()=>{
  for (const prefix of ["ل","ال"]) for (const symbol of ["#","×","-","“","•","/",".","_","🔷","-#","$"]) {
    for (const label of ["1","نموذج","Qin L","قاسم عمر","١"]) {
      const short=prefix+symbol+label, alternative=symbol+label+".";
      const labels=[short,alternative];
      for (const list of [labels,labels.slice().reverse()]) {
        const describe=(value:string)=>"Maker "+value+" 2025";
        expect(choose(list,short,describe)).toBeUndefined();
        expect(choose(list,alternative,describe)).toBeUndefined();
      }
    }
  }
});

test("separate VIN selects the recorded vehicle and customer exactly",async()=>{
  const {t,d,send,sibling,reply,net}=await saleIdentity();
  await sibling("#1.");
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"ال#1"}));
  const first=await send("prepare cash quote for Cust Omer car 012345 price 25000");
  if(first.kind!=="review") throw Error(first.text);
  expect((await reply(first.proposalId,"confirm")).kind).toBe("done");
  expect(await t.run(ctx=>ctx.db.query("quotes").collect())).toMatchObject([
    {vehicleId:d.vehicleId,customerId:d.customerId},
  ]);
  expect(net.anthropic).toHaveLength(0);
},30000);

test.each(["15k","12,50","٢٠ ألف ونص","1.2.3","1,2,300"])(
  "unclear quote price %s leaves no numeric prefix to approve",async amount=>{
    const {t,send,reply,untouched}=await saleIdentity();
    const message="cash quote for Cust Omer car 012345 price "+amount;
    const request=crypto.randomUUID();
    const initial=await send(message,request);
    if(initial.kind!=="clarify") throw Error(initial.text);
    expect(initial.text).toMatch(/sale price|سعر البيع/u);
    const row=await t.run(ctx=>ctx.db.get(initial.proposalId));
    expect(row?.conversation?.snapshot).toBe("price");
    expect(parseFields("quote",row?.conversation?.fields??"{}").price??null).toBeNull();
    expect(await send(message,request)).toEqual(initial);
    await expect(reply(initial.proposalId,"confirm")).rejects.toThrow();
    const explicit=await reply(initial.proposalId,"25150");
    if(explicit.kind!=="review") throw Error(explicit.text);
    expect(explicit.text).toContain("25150");
    await expect(reply(initial.proposalId,"confirm")).rejects.toThrow();
    expect((await reply(explicit.proposalId,"cancel")).kind).toBe("cancelled");
    await untouched();
  },30000,
);

test("price clarification does not admit another request or override a valid price",async()=>{
  const {send,untouched}=await saleIdentity();
  for(const tail of ["price 22000 price 15k","price 20k and write a joke","price 15k then paid 5 fuel cash",
    "price 15k price 25000","price 12,50 car 012345","price ٢٠ ألف ونص ودفعت ٥ بنزين"]) {
    expect((await send("cash quote for Cust Omer car 012345 "+tail)).kind,tail).toBe("blocked");
  }
  const priced=await send("cash quote for Cust Omer car 012345 price 25,000.");
  expect(priced.kind).toBe("review");
  expect(priced.text).toContain("25000");
  await untouched();
},30000);
