// @vitest-environment node
import { expect, test } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api, internal } from "./_generated/api";
import { anthropicMessage, stubNetwork } from "../test-utils/aiDraftsFixture";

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
