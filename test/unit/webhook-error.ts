import { test, type TestContext } from "node:test";
import type { WebhookEventHandlerError } from "@octokit/webhooks/types";
import { partialMock } from "partial-mock";
import { formatWebhookError } from "../../src/webhook-error.ts";

void test("webhook-error: Formats event name, delivery id, and all underlying stack traces", (t: TestContext) => {
  const error: WebhookEventHandlerError = partialMock({
    event: { name: "issues", id: "abc-123" },
    stack: "AggregateError: wrapper stack should not be logged",
    errors: [
      {
        message: "boom",
        stack: "Error: boom\n    at somewhere",
      },
      {
        message: "second",
        stack: "Error: second\n    at elsewhere",
      },
    ],
  });

  t.assert.strictEqual(
    formatWebhookError(error),
    "Error handling issues event (id: abc-123):\nError: boom\n    at somewhere\nError: second\n    at elsewhere",
  );
});

void test("webhook-error: Formats an underlying error without a stack", (t: TestContext) => {
  const cause = { message: "no stack", toString: () => "Error: no stack" };
  const error: WebhookEventHandlerError = partialMock({
    event: { name: "issues", id: "abc-123" },
    errors: [cause],
  });

  t.assert.strictEqual(
    formatWebhookError(error),
    "Error handling issues event (id: abc-123):\nError: no stack",
  );
});
