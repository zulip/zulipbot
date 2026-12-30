import type { WebhookEventHandlerError } from "@octokit/webhooks/types";

/**
 * Formats a webhook handler error for logging: the event name, delivery id,
 * and stack traces of all errors that caused the handlers to fail.
 */

export function formatWebhookError(error: WebhookEventHandlerError) {
  const stacks = error.errors.map((cause) => cause.stack ?? String(cause));
  return `Error handling ${error.event.name} event (id: ${error.event.id}):\n${stacks.join("\n")}`;
}
