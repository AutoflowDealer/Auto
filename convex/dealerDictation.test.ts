// @vitest-environment node
import { expect, test, vi } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api } from "./_generated/api";
import { parseFields } from "./domains/ai/dealerFields";

const sales = ["create:sales", "view:sales", "view:customers", "view:vehicles"];

test.each([
  ["prepare cash quote for Cust Omer price 25 thousand 500", "500"],
  ["open cash deal Cust Omer price 25 500", "500"],
  ["جهز عرض سعر كاش Cust Omer السعر ٢٥ ألف ٥٠٠", "500"],
  ["بيعنا تمويل Cust Omer الموافقة ١٥ ألف ٥٠٠", "500"],
  ["prepare financed quote for Cust Omer deposit 2 thousand 500", "500"],
  ["open cash deal Cust Omer price 25 001500", "001500"],
  ["open cash deal Qin L price 25 0790000000", "phone"],
  ["open financed deal for Cust Omer Qin L deposit 2 500", "eligibility"],
])("a monetary continuation cannot name a sales record, %s", async (message, ref) => {
  const { t, d, caller, orgId, net } = await setup({}, sales);
  await t.run(async ctx => {
    if (ref === "phone") await ctx.db.patch(d.customerId, {phone:"0790000000"});
    else if (ref === "eligibility") await ctx.db.insert("orgCustomerStatuses",{orgId,label:"500",isActive:true,order:1});
    else if (ref === "001500") await ctx.db.patch(d.vehicleId,{vin:"123456789AB001500"});
    else await ctx.db.patch(d.vehicleId,{model:ref});
  });
  const reply = await caller.action(api.dealerAssistant.send,{orgId,ar:false,message});
  expect(reply.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("vehicleCommitmentClaims").first())).toBeNull();
  expect((await t.run(ctx=>ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("a vehicle name may contain a W-initial word without starting another operation", async () => {
  const { t, caller, orgId, net } = await setup({},sales);
  for (const vehicle of ["نموذج ايه ون","فولكس واجن","نموذج ون اكسترا"]) {
    const message = "صفقة جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة "+vehicle;
    const reply = await caller.action(api.dealerAssistant.send,{orgId,ar:true,message});
    if (reply.kind !== "clarify") throw Error(reply.text);
    const row = await t.run(ctx=>ctx.db.get(reply.proposalId));
    expect(parseFields("deal",row?.conversation?.fields??"{}")).toMatchObject({vehicle,deposit:2000,mode:"FINANCED"});
    expect((await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:reply.proposalId,command:"cancel"})).kind).toBe("cancelled");
  }
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  ["افتح صفقة كاش","عن طريق","تقسيط"], ["بيعنا كاش","الموظف","تمويل"], ["جهز عرض سعر كاش","بواسطة","اقساط"],
  ["سجل صفقة كاش","البائع","نقدا"], ["prepare cash quote","employee","financed"],
  ["open cash deal","through","finance"], ["please create cash quote","salesperson","approval"],
  ["open financed deal","through","cash"], ["open cash deal","employee","price"],
])("a sales identity cannot consume financial vocabulary, %s %s %s", async (start,prefix,term) => {
  const {t, caller, d, orgId, net} = await setup({},[...sales,"view:users"]);
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId,ar:false,message});
  const raw = start+" Cust Omer Qin L "+prefix+" "+term+" price 25000";
  expect((await send(raw)).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
  expect((await t.run(ctx=>ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("a price label cannot identify an employee before a numeric model or an edited quote", async () => {
  const {t, caller, d, orgId, net} = await setup({},[...sales,"view:users"]);
  await t.run(async ctx=>{
    await ctx.db.patch(d.vehicleId,{model:"2000"});
    await ctx.db.patch(d.userId,{name:"Omar"});
  });
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId,ar:false,message});
  expect((await send("prepare cash quote for Cust Omer employee price 2000 price 25000")).kind).toBe("blocked");
  const ok = await send("prepare cash quote for Cust Omer employee Omar 2000 price 25000");
  if (ok.kind !== "review") throw Error(ok.text);
  const reply = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:ok.proposalId,command:"change employee to financed"});
  expect(reply.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each(["prepare cash quote for Cust Omer Qin L price 25\uFE77000","بيعنا كاش Cust Omer Qin L السعر ٢٥\uFE7B٠٠٠",
  "open financed deal Cust Omer Qin L deposit 2\uFE50000","جهز عرض سعر كاش Cust Omer Qin L السعر ٢٥٫\u064E٥"])("a financial separator must survive dictation, %s", async message => {
  const {caller,t,orgId,net}=await setup({},sales);
  expect((await caller.action(api.dealerAssistant.send,{orgId,ar:true,message})).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("vehicleCommitmentClaims").first())).toBeNull();
  const good="جَهِّز عَرْض سِعر كاش Cust Omer Qin L السِّعر ٢٥٬٠٠٠ دِينَار";
  expect((await caller.action(api.dealerAssistant.send,{orgId,ar:true,message:good})).kind).toBe("review");
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a clarification or correction never converts typography to price", async () => {
  const {caller,orgId,t,net} = await setup({},sales);
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId,ar:false,message});
  const base = "prepare cash quote for Cust Omer Qin L";
  expect((await send(base+" price 25⁰00")).kind).toBe("blocked");
  const first = await send(base);
  if (first.kind!=="clarify") throw Error(first.text);
  const answer = (command:string)=>caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:first.proposalId,command});
  for (const amount of ["25⁰00","٢٥₀٠٠","25⓪00","25\uFE77000","٢٥٫\u064E٠٠"]) expect((await answer(amount)).kind).toBe("clarify");
  const good = await answer("٢٥٠٠٠");
  if (good.kind !== "review") throw Error(good.text);
  const invalid = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:good.proposalId,command:"edit price to ２５０００"});
  expect(invalid.kind).toBe("cancelled");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

async function pendingList() {
  const { t, orgId, role: roleId, caller, net } = await setup({}, ["create:expenses", "view:expenses"]);
  const requestId = crypto.randomUUID();
  const send = (message: string) => caller.action(api.dealerAssistant.send, { orgId, ar: true, message });
  const resend = (message: string) => caller.action(api.dealerAssistant.send, { orgId, ar: true, message, requestId });
  async function review(message: string, request = send) {
    const reply = await request(message);
    if (reply.kind !== "review") throw new Error(reply.text);
    const confirm = (command = "اعتمد الكل") =>
      caller.mutation(api.dealerAssistant.confirm, { orgId, proposalId: reply.proposalId, command });
    return { reply, confirm };
  }
  const expenses = () => t.run(ctx => ctx.db.query("expenses").collect());
  return { t, roleId, review, expenses, net, send, resend };
}

const jordanianList = "بدّي أسجّل مصروفين معلّقين، خمسة دنانير بنزين، وعشرة دنانير تنظيف.";
const englishList = "I’d like to record two pending expenses, five dinars for fuel and ten dinars for cleaning.";

test.each([
  ["5 JOD fuel cash; 10 JOD rent cash", "٥ دينار بنزين كاش، ١٠ دينار إيجار كاش"],
  ["٥ دينار بنزين كاش، ١٠ دينار إيجار كاش", "5 JOD fuel cash; 10 JOD rent cash"],
])("explicit methods survive currency dictation and fresh and bound retries of %s", async (message, translation) => {
  const { review, send, resend, expenses, t, roleId, net } = await pendingList();
  const { reply, confirm } = await review(message, resend);
  expect(await expenses()).toHaveLength(0);
  // Identical visible terms keep the review. A translated title changes
  // what would be saved, so only compare economic identity after commit.
  expect(await send(message)).toEqual(reply);
  expect(await resend(message)).toEqual(reply);
  expect((await confirm("confirm")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  const done = await confirm();
  expect(done.kind).toBe("done");
  expect((await resend(message)).kind).toBe("done");
  expect(await send(translation)).toEqual(done);
  expect(await send(message)).toEqual(done);
  expect((await send("5 JOD fuel cash; 10 JOD rent")).kind).toBe("blocked");
  await t.run(ctx => ctx.db.patch(roleId, {permissions:[]}));
  expect((await resend(message)).kind).toBe("blocked");
  expect((await send(translation)).kind).toBe("blocked");
  expect((await expenses()).map(row => row.amount).sort((a,b) => a-b)).toEqual([5, 10]);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("changing the language replaces the visible cash review and invalidates the first confirmation", async () => {
  const { review, expenses, net } = await pendingList();
  const initial = await review("5 JOD fuel cash; 10 JOD rent cash");
  const translated = await review("٥ دينار بنزين كاش، ١٠ دينار إيجار كاش");
  expect(translated.reply.proposalId).not.toEqual(initial.reply.proposalId);
  await expect(initial.confirm()).rejects.toThrow("Please review your request");
  expect(await expenses()).toHaveLength(0);
  expect((await translated.confirm()).kind).toBe("done");
  expect(await expenses()).toHaveLength(2);
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  ["paid five fuel cash then 10 JOD rent cash", "paid 5 fuel cash then 10 JOD rent cash"],
  ["دفعت خمسة بنزين كاش ثم ١٠ دينار إيجار كاش", "دفعت ٥ بنزين كاش ثم ١٠ دينار إيجار كاش"],
])("each numeric cash item has its own method in a mixed spoken list, %s", async (spoken, digits) => {
  const { review, send, resend, expenses, net } = await pendingList();
  const cancel = await review(digits);
  expect((await cancel.confirm("cancel")).kind).toBe("cancelled");
  const {reply, confirm} = await review(spoken, resend);
  expect(await send(digits)).toEqual(reply);
  expect(await expenses()).toHaveLength(0);
  const saved = await confirm();
  expect(saved.kind).toBe("done");
  expect(await send(digits)).toEqual(saved);
  expect(await resend(spoken)).toEqual(saved);
  expect((await send(spoken.replace(/ (?:cash|كاش)$/u,""))).kind).toBe("blocked");
  expect((await expenses()).map(x => x.amount).sort((a,b)=>a-b)).toEqual([5,10]);
  expect(net.anthropic).toHaveLength(0);
});

test("the first letter of واحد belongs to the amount after punctuation", async () => {
  const {review,send,expenses,net} = await pendingList();
  const first = "مصروفين معلقين، خمسة دنانير بنزين";
  const message = first + "، واحد دينار تنظيف";
  const {reply,confirm} = await review(message);
  for (const second of ["، وواحد", "، و واحد", " وواحد", " و واحد", "، ١", "، و١"]) {
    expect(await send(first + second + " دينار تنظيف"),second).toEqual(reply);
  }
  expect((await send(first + "، أحد دينار تنظيف")).kind).toBe("blocked");
  const saved = await confirm();
  expect(saved.kind).toBe("done");
  expect(await send(first + "، وواحد دينار تنظيف")).toEqual(saved);
  expect((await expenses()).map(x => x.amount).sort((a,b)=>a-b)).toEqual([1,5]);
  expect(net.anthropic).toHaveLength(0);
});

test("a single amount with cash reuses the explicit payment path and cannot infer missing methods", async () => {
  const {review, send, expenses, net} = await pendingList();
  const first = await review("5 JOD fuel cash");
  expect((await send("5 JOD fuel")).kind).toBe("blocked");
  expect((await send("5 JOD fuel cash; 10 JOD rent")).kind).toBe("blocked");
  expect(await send("5 fuel cash")).toEqual(first.reply);
  expect((await first.confirm()).kind).toBe("done");
  expect((await send("دفعت ٥ بنزين كاش")).kind).toBe("done");
  expect(await expenses()).toMatchObject([{amount:5,status:"PAID",paymentMethod:"CASH"}]);
  expect(net.anthropic).toHaveLength(0);
});

test("a bare amount list cannot acquire a payment status, including on retry", async () => {
  const { send, resend, t, expenses, net } = await pendingList();
  for (const message of [
    "10 JOD rent and 20 JOD electricity",
    "١٠ دينار إيجار و٢٠ دينار كهرباء",
    "pending expense 10 rent; 20 JOD electricity",
    "pending expense 10 rent; today 20 JOD electricity",
    "paid 10 rent cash; expense 20 electricity",
    "مصروف معلق ١٠ إيجار ثم مصروف ٢٠ كهرباء",
    "مصروف معلق ٣٥ بنزين، مصروف معلق ٢٠ صيانة و ١٠ تنظيف",
  ]) {
    const reply = await send(message);
    expect(reply.kind, message).toBe("blocked");
    expect(reply.text).toMatch(/الدفع/u);
  }
  const bare = "10 JOD rent and 20 JOD electricity";
  expect((await resend(bare)).kind).toBe("blocked");
  expect((await resend(bare)).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("an old list with no payment status cannot be confirmed or reused as explicitly pending", async () => {
  const { review, t, send, resend, expenses, net } = await pendingList();
  const explicit = "pending expense 10 rent;pending expense 20 electricity";
  const bare = "10 rent;20 electricity";
  const { reply, confirm } = await review(explicit, resend);
  await t.run(ctx => ctx.db.patch(reply.proposalId, { message: bare }));
  expect((await resend(bare)).kind).toBe("blocked");
  const replacement = await send(explicit);
  if (replacement.kind !== "review") throw new Error(replacement.text);
  expect(replacement.proposalId).not.toBe(reply.proposalId);
  await expect(confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("mass nouns keep their meaning before title aliases are resolved", async () => {
  const { send, expenses, net } = await pendingList();
  expect((await send("دفعت ٥ مواقف كاش")).kind).toBe("blocked");
  expect((await send("paid 5 parking cash")).kind).toBe("review");
  expect((await send("دفعت ٥ دنانير مواقف كاش")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test.each(["ودفع ٥ بنزين كاش", "وصفقة ثانية بسعر ٢٥٠٠٠", "وعرض سعر ٢٥٠٠٠", "sold price 25000"])(
  "a second operation cannot supply financial fields for a matching car, %s", async suffix => {
    const { t, orgId, d, caller, net } = await setup({}, [...sales, "create:expenses"]);
    await t.run(async ctx => {
      await ctx.db.patch(d.customerId, {firstName:"أحمد",lastName:"محمد"});
      await ctx.db.patch(d.vehicleId, {model:"نموذج"});
      await ctx.db.insert("financeCompanies", { orgId, name:"الاختبار", isActive:true,
        profitRate:7, maxTermMonths:60, gracePeriodMonths:0, adminFees:100 });
    });
    const clean = "صفقة جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج";
    for (const base of [clean, clean.replaceAll("،", "")]) {
      const message = base + " " + suffix;
      expect((await caller.action(api.dealerAssistant.send, {orgId, ar:true, message})).kind).toBe("blocked");
    }
    expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
    const reply = await caller.action(api.dealerAssistant.send, {orgId, ar:true, message:clean});
    if (reply.kind !== "clarify") throw new Error(reply.text);
    const proposal = await t.run(ctx => ctx.db.get(reply.proposalId));
    const fields = parseFields("deal", proposal?.conversation?.fields ?? "{}");
    expect(fields).toMatchObject({mode:"FINANCED",deposit:2000,customer:"احمد محمد",vehicle:"نموذج"});
    expect(fields.price).toBeUndefined();
    expect(await t.run(ctx => ctx.db.query("financeApplications").first())).toBeNull();
    expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
    expect(net.anthropic).toHaveLength(0);
  },
);

test("all recognized deal and quote openers reject secondary instructions before extraction", async () => {
  const { t, orgId, d, caller, net } = await setup({}, sales);
  const name = "صفقة جديدة للعميل أحمد محمد الصفقة على شركة الاختبار للتمويل دفعة أولى ألفين دينار السيارة نموذج";
  const send = (message:string) => caller.action(api.dealerAssistant.send,{orgId,message,ar:true});
  await t.run(async ctx => {
    await ctx.db.patch(d.customerId,{firstName:"أحمد",lastName:"محمد"});
    await ctx.db.patch(d.vehicleId,{model:"نموذج"});
  });
  for (const verb of ["افتح", "ابدأ", "جهز", "اعمل", "سجّل", "أضف", "أنشئ", "بدي افتح", "لو سمحت افتح", "ممكن افتح"]) {
    const message = verb + " " + name;
    expect((await send(message+" وعرض سعر ٢٥٠٠٠")).kind, verb).toBe("blocked");
    expect((await send(message+" ودفع٥ بنزين")).kind, verb).toBe("blocked");
  }
  for (const start of ["prepare cash quote", "please create a deal", "sold", "new quote", "open a deal", "save financed deal"]) {
    expect((await send(start + " for Cust Omer Qin L and start another deal price 25000")).kind, start).toBe("blocked");
  }
  for (const start of ["بعنا", "بيعنا", "عرض سعر", "اعمل عرض سعر", "جهز صفقة"]) {
    expect((await send(start+" نموذج لأحمد محمد وصفقة ثانية بسعر ٢٥٠٠٠")).kind, start).toBe("blocked");
  }
  expect(await t.run(ctx=>ctx.db.query("aiAssistantProposals").first())).toBeNull();
  const control = await send("افتح " + name);
  if (control.kind !== "clarify") throw Error(control.text);
  const row = await t.run(ctx => ctx.db.get(control.proposalId));
  const terms = parseFields("deal",row?.conversation?.fields ?? "{}");
  expect(terms).toMatchObject({mode:"FINANCED",deposit:2000,vehicle:"نموذج"});
  expect(terms.price).toBeUndefined();
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a financing narrative cannot absorb an operation inside a field", async () => {
  const { t, orgId, caller, net } = await setup({}, [...sales, "create:expenses"]);
  const intro = "صفقة جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة موديل ";
  for (const other of [
    "ودفعنا ٥ بنزين كاش", "وصرفت ٥ بنزين", "واستلمت ٥", "وصرفنا ٥",
    "ومصروف معلق ٥ بنزين", "وسجل مصروف ٥", "ومعلومات صفقة ٥",
    "received 5 cash", "collected 5 cash", "unpaid expense 5 rent", "show deal 5",
    "ودفع ٥ بنزين كاش", "ودفع٥ بنزين", "وبيعنا كورولا", "وبعنا نموذج", "ودفعتين ١٠", "وفاتورة ١٠", "وقبضنا ١٠",
    "وعرض سعر ٢٥٠٠٠", "وصفقة ثانية بسعر ٢٥٠٠٠", "and price 2000", "quote price 25000", "sold for 10",
  ]) {
    for (const text of [intro, intro.replaceAll("،", "")]) {
      const message = text + other;
      const result = await caller.action(api.dealerAssistant.send, { orgId, ar:true, message });
      expect(result.kind, other).toBe("blocked");
    }
  }
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each(["ودفعنا ٥ بنزين كاش", "ودفع ٥ بنزين كاش", "وصفقة ثانية بسعر ٢٥٠٠٠", "وعرض سعر ٢٥٠٠٠"])(
  "a mixed instruction in an old clarification cannot become a new application, %s", async suffix => {
  const { t, orgId, caller, net } = await setup({}, sales);
  const message = "صفقة جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة موديل";
  const args = { orgId, ar:true, message, requestId:crypto.randomUUID() };
  const first = await caller.action(api.dealerAssistant.send, args);
  if (first.kind !== "clarify") throw new Error(first.text);
  const mixed = suffix.startsWith("وعرض") ? "افتح " + message.replaceAll("،","") + " " + suffix : message + " " + suffix;
  await t.run(ctx => ctx.db.patch(first.proposalId, {message:mixed}));
  expect((await caller.action(api.dealerAssistant.send, {...args, message:mixed})).kind).toBe("blocked");
  const amend = (command: string) => caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:first.proposalId, command});
  await expect(amend("اعتمد")).rejects.toThrow();
  expect((await amend("عدل السيارة إلى نموذج")).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a spoken count describes the whole pending list, never a bill", async () => {
  const { review, resend, send, expenses, net } = await pendingList();
  const { reply, confirm: stale } = await review(jordanianList, resend);
  for (const term of ["5 JOD", "10 JOD", "بنزين", "تنظيف"]) expect(reply.text).toContain(term);
  expect(await resend(jordanianList)).toEqual(reply);
  expect(await send("مصروف معلق ٥ بنزين ومصروف معلق ١٠ تنظيف")).toEqual(reply);
  // A translated title changes the visible snapshot. Invalidate the old
  // confirmation and keep a single current review.
  const { reply: translated, confirm } = await review(englishList);
  expect(translated.proposalId).not.toBe(reply.proposalId);
  await expect(stale()).rejects.toThrow("Please review your request");
  expect(await send("pending expense five fuel and pending expense ten cleaning")).toEqual(translated);
  expect((await confirm("confirm")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  const receipt = await confirm("confirm all");
  expect(receipt.kind).toBe("done");
  expect(await confirm()).toEqual(receipt);
  expect(await send(englishList)).toEqual(receipt);
  expect((await send(englishList.replace("two", "three"))).kind).toBe("blocked");
  expect((await resend(jordanianList.replace("عشرة", "عُشر"))).kind).toBe("blocked");
  expect(await send("بدي أسجل مصروفين معلقين خمس دنانير بنزين وعشر دنانير تنظيف")).toEqual(receipt);
  expect((await expenses()).map(e => e.amount).sort((a,b) => a-b)).toEqual([5,10]);
  expect(net.anthropic).toHaveLength(0);
});

test("a counted list keeps cancellation and the employee permission recheck", async () => {
  const { roleId, review, t, expenses, net } = await pendingList();
  const first = await review("Please add three pending expenses: 5 JOD for fuel, ten dinars for cleaning, and 8 dinars for maintenance.");
  expect((await first.confirm("cancel")).kind).toBe("cancelled");
  const second = await review("سجل ثلاث مصاريف معلقة، خمسة دنانير بنزين وعشرة دنانير تنظيف و٨ دنانير صيانة");
  expect(second.reply.proposalId).not.toBe(first.reply.proposalId);
  await t.run(ctx => ctx.db.patch(roleId, { permissions: ["view:expenses"] }));
  await expect(second.confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("an incomplete retry never replays a receipt and an expired spoken list cannot post", async () => {
  const { review, resend, expenses, net } = await pendingList();
  const { confirm } = await review(englishList, resend);
  expect((await confirm()).kind).toBe("done");
  expect((await resend(englishList.replace("two", "three"))).kind).toBe("blocked");
  const next = await review(jordanianList.replace("خمسة", "تسعة"));
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  await expect(next.confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(2);
  expect(net.anthropic).toHaveLength(0);
});

test("a missing, extra, unrelated or ambiguous spoken item blocks the entire counted list locally", async () => {
  const { send, t, expenses, net } = await pendingList();
  for (const message of [
    "record two pending expenses five dinars for fuel",
    "two pending expenses, five dinars for fuel and ten dinars for cleaning and eight dinars for rent",
    "two pending expenses: five dinars for fuel and write a poem",
    "two pending expenses, five dinars for fuel and ten dollars for cleaning",
    "two pending expenses five dinars for fuel and ten dinars cleaning cash",
    "two pending expenses, five dinars for fuel, and five dinars for petrol",
    "two pending expenses, five dinars for fuel and three salaries",
    "two pending expenses five and a half dinars fuel and ten dinars cleaning",
    "two pending expenses five dinars fuel and ten dinars cleaning,",
    "بدي اسجل مصروفين معلقين خمسة دنانير بنزين",
    "مصروفين معلقين، خمسة دنانير بنزين وعُشر دنانير تنظيف",
    "مصروفين معلقين، خُمس دينار بنزين وعشرة دنانير تنظيف",
    "مصروفين معلقين، خمسة دنانير بنزين، وعشرة دنانير تنظيف وقبض ٥",
  ]) {
    const reply = await send(message);
    expect(reply.kind, message).toBe("blocked");
    expect(reply.text, message).toContain("لم يُحفظ أي بند");
  }
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("unstated payment status gets item-specific feedback, without inventing a payment or a vehicle link", async () => {
  const { t, caller, orgId, net } = await setup({}, ["create:expenses"]);
  const note = "عشر دنانير لسالم بدل شاي وقهوة وعشرين دينار تصليح سيارة الاختبار البريكات الخلفية";
  const input = { orgId, ar: true, message: note };
  const reply = await caller.action(api.dealerAssistant.send, input);
  expect(reply.kind).toBe("blocked");
  for (const word of ["عشر دنانير", "عشرين دينار", "شاي", "تصليح", "الدفع", "لم يُحفظ"]) expect(reply.text).toContain(word);
  const unclear = await caller.action(api.dealerAssistant.send, { ...input, message:note.replace("عشر دنانير", "عصر دانير") });
  expect(unclear.kind).toBe("blocked");
  expect(unclear.text).toContain("المبلغ");
  expect(unclear.text).not.toMatch(/10|١٠|عشر دنانير/u);
  for (const start of ["كلمة غير مفهومة", "أصدر دانيار"]) {
    const request = { ...input, message: start + " بدل شاي وقهوة و 20 دينار تصليح السيارة" };
    const partial = await caller.action(api.dealerAssistant.send, request);
    expect(partial.kind).toBe("blocked");
    expect(partial.text).toMatch(/1\. .*شاي.*\n2\. .*20 دينار.*تصليح/u);
    expect(partial.text).toContain("المبلغ");
    expect(partial.text).not.toMatch(/10|١٠|عشر دنانير/u);
  }
  const digits = await caller.action(api.dealerAssistant.send, {
    ...input, message: "10 دينار بدل شاي وقهوة، و 20 دينار تصليح السيارة.",
  });
  expect(digits.kind).toBe("blocked");
  expect(digits.text).toMatch(/1\. .*10 دينار.*\n2\. .*20 دينار.*\n.*الدفع/u);
  const english = await caller.action(api.dealerAssistant.send, {
    orgId, ar:false, message:"Ten dinars for coffee and twenty dinars for car repairs.",
  });
  expect(english.text).toMatch(/ten dinars.*coffee/is);
  expect(english.text).toMatch(/twenty dinars.*repair/is);
  expect(english.text).toContain("No items saved");
  const secondEmployee = await setup({}, ["view:tasks"]);
  const denied = await secondEmployee.caller.action(api.dealerAssistant.send, { ...input, orgId: secondEmployee.orgId });
  expect(denied.kind).toBe("blocked");
  expect(denied.text).not.toContain("شاي");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test.each([
  ["open cash deal", ""],
  ["please create a cash deal", ""],
  ["صفقة", " والدفعة الأولى ٣٠٠٠"],
  ["صفقة", " وادفع ٥ بنزين"],
  ["افتح صفقة", " والموافقة ١٥٠٠٠"],
  ["بيعنا", " تفويض وخصم ٢٠٠"],
  ["open financed deal", " down payment 3000"],
])("a narrative never drops a conflicting opener or term, %s%s", async (opener, suffix) => {
  const { t, d, orgId, caller, net } = await setup({}, sales);
  await t.run(async ctx => {
    await ctx.db.patch(d.customerId,{firstName:"أحمد",lastName:"محمد"});
    await ctx.db.patch(d.vehicleId,{model:"نموذج"});
  });
  const first = "جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج";
  const send = (message:string) => caller.action(api.dealerAssistant.send, {orgId, ar:true, message});
  for (const body of [first,first.replaceAll("،","")]) {
    const message = opener+" "+body+suffix;
    expect((await send(message)).kind, message).toBe("blocked");
  }
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect((await send("open financed deal "+first)).kind).toBe("clarify");
  expect((await t.run(ctx => ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  expect(await t.run(ctx => ctx.db.query("financeApplications").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("transactions").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test.each(["customer","vehicle","company"])("replacing a narrative %s requires new monetary evidence", async target => {
  const {t, d, role, caller, orgId, net} = await setup({}, sales);
  const message = "صفقة جديدة للعميل أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة.";
  const args = {orgId, ar:true, message, requestId:crypto.randomUUID()};
  const first = await caller.action(api.dealerAssistant.send,args);
  if (first.kind !== "clarify") throw Error(first.text);
  const change = {orgId,proposalId:first.proposalId,command:"change "+target+" to Example"};
  const next = await caller.mutation(api.dealerAssistant.confirm,change);
  if (next.kind !== "clarify") throw Error(next.text);
  expect(next.text).toContain("المبالغ");
  const row = await t.run(ctx=>ctx.db.get(next.proposalId));
  const fields = parseFields("deal",row?.conversation?.fields ?? "{}");
  expect(fields[target as "customer"|"vehicle"|"company"]).toBe("Example");
  expect(fields.deposit).toBeUndefined();
  expect(fields.price).toBeUndefined();
  expect((await caller.action(api.dealerAssistant.send,args)).kind).toBe("blocked");
  await expect(caller.mutation(api.dealerAssistant.confirm,{...change,command:"confirm"})).rejects.toThrow();
  const cancel = {orgId,proposalId:next.proposalId,command:"cancel"};
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  await expect(caller.mutation(api.dealerAssistant.confirm,cancel)).rejects.toThrow();
  expect((await t.run(ctx => ctx.db.get(d.vehicleId)))?.status).toBe("AVAILABLE");
  expect(await t.run(ctx => ctx.db.query("financeApplications").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a new financed deal with dictated pauses asks for the missing vehicle without treating the deposit as price", async () => {
  const { t, caller, orgId, net, d } = await setup({}, sales);
  await t.run(ctx => ctx.db.patch(d.customerId, {firstName:"أحمد",lastName:"محمد"}));
  const message = "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة.";
  const args = { orgId, ar: true, message, requestId: crypto.randomUUID() };
  const result = await caller.action(api.dealerAssistant.send, args);
  expect(result.kind).toBe("clarify");
  if (result.kind !== "clarify") throw new Error("Missing question");
  expect(result.text).toContain("سيارة");
  const proposal = await t.run(ctx => ctx.db.get(result.proposalId));
  const fields = parseFields("deal", proposal?.conversation?.fields ?? "{}");
  expect(fields).toMatchObject({ mode:"FINANCED", deposit:2000 });
  expect(fields.price).toBeUndefined();
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(result);
  const cancelled = await caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:result.proposalId, command:"إلغاء"});
  expect(cancelled.kind).toBe("cancelled");
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a payment amount between a lender and a vehicle stays a proposed deposit, never a price or a receipt", async () => {
  const { t, caller, orgId, net } = await setup({}, sales);
  const prefix = "صفقة جديدة للعميل اسمه أحمد محمد الصفقة على شركة الاختبار لتمويل ";
  for (const [field, deposit] of [
    ["دفعه لالفين دينار", 2000],
    ["دفعة لـ١٥٠٠ دينار", 1500],
    ["دفعة لألفين ونصف دينار", undefined],
    ["دفعة لاسم العميل", undefined],
    ["دفعة لألفين دولار", undefined],
  ] as const) {
    const message = prefix + field + " السيارة نموذج تجربة";
    const reply = await caller.action(api.dealerAssistant.send, { orgId, ar: true, message });
    if (reply.kind === "blocked" && deposit === undefined) continue;
    if (reply.kind !== "clarify") throw new Error("Expected a clarification");
    const row = await t.run(ctx => ctx.db.get(reply.proposalId));
    const fields = parseFields("deal", row?.conversation?.fields ?? "{}");
    expect(fields.mode).toBe("FINANCED");
    expect(fields.price).toBeUndefined();
    expect(fields.deposit).toBe(deposit);
    expect((await caller.mutation(api.dealerAssistant.confirm, {
      orgId, proposalId: reply.proposalId, command: "إلغاء",
    })).kind).toBe("cancelled");
  }
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("garbled loan terms and mixed instructions never result in another operation or a paid model call", async () => {
  const { t, caller, orgId, net } = await setup({}, [...sales,"create:expenses"]);
  const garbled = "سفقة جديدة للعميل اسمه أحمد محمد السفقة على شركة الاختبار التمويل ودفعول الفين دينار السيارة نموذج تجربة";
  const reply = await caller.action(api.dealerAssistant.send, {orgId, ar:true, message:garbled});
  expect(reply.kind).toBe("blocked");
  expect(reply.text).toContain("صفقة");
  expect(reply.text).toContain("الدفعة الأولى");
  for (const message of [
    "صفقة جديدة للعميل أحمد محمد، دفعة أولى ٢٠٠٠ دينار، دفعت ١٠ بنزين كاش",
    "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة، مصروف معلق ٣ بنزين",
    "صفقة جديدة للعميل أحمد محمد، اكتب قصيدة",
    "Ten dinars for coffee and twenty dinars for car repairs then explain politics",
  ]) expect((await caller.action(api.dealerAssistant.send, {orgId, ar:true, message})).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("dictated fields confer no deal privileges", async () => {
  const { t, caller, orgId, net } = await setup({}, ["create:expenses"]);
  const message = "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة.";
  const submit = caller.action(api.dealerAssistant.send, { orgId, ar:true, message });
  await expect(submit).resolves.toMatchObject({kind:"blocked",text:expect.stringContaining("صلاحياتك")});
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});
