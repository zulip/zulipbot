import { Bot } from "../src/bot.ts";

export function makeBot(templateOverrides: Record<string, string> = {}): Bot {
  const bot = new Bot();

  // Start from a neutral test identity and warning policy. Individual tests
  // opt into the configuration they need.
  bot.cfg.auth.username = "zulipbot";
  bot.cfg.issues.commands.assign.warn.labels = [];
  bot.cfg.issues.commands.assign.warn.presence = true;

  for (const [name, content] of Object.entries(templateOverrides)) {
    const template = bot.templates.get(name);
    if (!template) {
      throw new Error(`Unknown template: ${name}`);
    }

    template.content = content;
  }

  return bot;
}
