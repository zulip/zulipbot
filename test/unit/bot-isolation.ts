import { test, type TestContext } from "node:test";
import { assertDefined } from "ts-extras";
import { makeBot } from "../../support/bot.ts";

void test("makeBot creates isolated bot state", (t: TestContext) => {
  const firstBot = makeBot();
  const secondBot = makeBot();
  const firstTemplate = firstBot.templates.get("claimBlock");
  const secondTemplate = secondBot.templates.get("claimBlock");

  assertDefined(firstTemplate);
  assertDefined(secondTemplate);
  firstBot.cfg.issues.commands.assign.limit = 99;
  firstBot.invites.set("octocat@zulip/zulipbot", 69);
  firstTemplate.content = "changed";

  t.assert.notStrictEqual(firstBot.cfg, secondBot.cfg);
  t.assert.notStrictEqual(
    firstBot.cfg.issues.commands.assign,
    secondBot.cfg.issues.commands.assign,
  );
  t.assert.notStrictEqual(firstBot.invites, secondBot.invites);
  t.assert.notStrictEqual(firstTemplate, secondTemplate);
  t.assert.notStrictEqual(secondBot.cfg.issues.commands.assign.limit, 99);
  t.assert.strictEqual(secondBot.invites.has("octocat@zulip/zulipbot"), false);
  t.assert.notStrictEqual(secondTemplate.content, "changed");
});
