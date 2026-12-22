/** The shape of a conversation inside the widget: what the runtime keeps and the message components draw. */

export enum GenerationStage {
  IDLE = "IDLE",
  CHOOSING_COMPONENT = "CHOOSING_COMPONENT",
  FETCHING_CONTEXT = "FETCHING_CONTEXT",
  HYDRATING_COMPONENT = "HYDRATING_COMPONENT",
  STREAMING_RESPONSE = "STREAMING_RESPONSE",
  COMPLETE = "COMPLETE",
  ERROR = "ERROR",
  CANCELLED = "CANCELLED",
}

export type ContentPart = {
  type: "text" | "image_url" | "input_audio" | "resource";
  text?: string;
  image_url?: { url: string; detail?: "auto" | "high" | "low" };
  input_audio?: { data: string; format: "wav" | "mp3" };
  resource?: { uri?: string; name?: string; title?: string; mimeType?: string; text?: string; blob?: string; description?: string };
};

export type ToolCallRequest = {
  toolName: string;
  parameters: Array<{ parameterName: string; parameterValue: unknown }>;
};

export type ChatThreadMessage = {
  id: string;
  threadId: string;
  role: "user" | "assistant" | "system" | "tool";
  content: ContentPart[];
  createdAt: string;
  componentState: Record<string, unknown>;
  component?: {
    componentName: string | null;
    componentState: Record<string, unknown> | null;
    message: string;
    props: Record<string, unknown>;
    statusMessage?: string;
    completionStatusMessage?: string;
    toolCallRequest?: ToolCallRequest;
  };
  metadata?: Record<string, unknown>;
  toolCallRequest?: ToolCallRequest;
  tool_call_id?: string;
  parentMessageId?: string;
  reasoning?: string[];
  reasoningDurationMS?: number;
  error?: string;
  isCancelled?: boolean;
  renderedComponent?: React.ReactElement | null;
};

export type ChatThread = {
  id: string;
  createdAt: string;
  updatedAt: string;
  projectId: string;
  name?: string;
  metadata?: Record<string, unknown>;
  generationStage?: GenerationStage;
  statusMessage?: string;
  messages: ChatThreadMessage[];
};
