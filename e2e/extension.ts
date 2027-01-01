import { appendFileSync } from "node:fs";
import { join } from "node:path";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type TextContent,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import {
  type ExtensionAPI,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import type { GuardrailsActionBlockedPayload } from "../src/shared/events";

const EVENTS = [
  "risk:detected",
  "prompt:opened",
  "prompt:closed",
  "action:blocked",
];

function runPromptInBash({ messages }: TranscriptContext) {
  const last = messages.at(-1);
  if (last?.role !== "user") {
    const turn = messages.filter(({ role }) => role === "user").length;
    return fauxAssistantMessage(`turn ${turn} done`);
  }
  const [prompt] = last.content as TextContent[];
  return fauxAssistantMessage(fauxToolCall("bash", { command: prompt.text }));
}

export default function e2e(pi: ExtensionAPI): void {
  const faux = fauxProvider({ models: [{ id: "faux" }] });
  faux.setResponses(Array(10).fill(runPromptInBash));
  pi.registerProvider(faux.provider);

  const log = join(getAgentDir(), "events");
  for (const name of EVENTS) {
    pi.events.on(`guardrails:${name}`, (event) => {
      const { block } = event as Partial<GuardrailsActionBlockedPayload>;
      appendFileSync(log, block ? `${name} ${block.source}\n` : `${name}\n`);
    });
  }
}
