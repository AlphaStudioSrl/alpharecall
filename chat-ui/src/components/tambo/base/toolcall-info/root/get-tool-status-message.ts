import type { TamboThreadMessage } from "@tambo-ai/react";
import { getChatStrings } from "@/strings";
import { getToolCallRequest } from "./get-tool-call-request";

/**
 * Gets the status message for a tool call.
 * Returns the custom status message if available, otherwise generates a default one.
 * @param message - The thread message containing the tool call
 * @param isLoading - Whether the tool call is still in progress
 * @returns The status message string, or null if not a tool call message
 */
export function getToolStatusMessage(
  message: TamboThreadMessage,
  isLoading: boolean | undefined,
): string | null {
  if (message.role !== "assistant" || !getToolCallRequest(message)) {
    return null;
  }

  // Never the tool's internal name ("Calling email_lead"): the widget's own copy, in the site's language.
  const toolCallMessage = isLoading ? getChatStrings().thinking : getChatStrings().doneThinking;
  const toolStatusMessage = isLoading
    ? message.component?.statusMessage
    : message.component?.completionStatusMessage;
  return toolStatusMessage ?? toolCallMessage;
}
