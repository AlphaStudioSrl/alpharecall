"use client";

import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { ExternalLink } from "lucide-react";
import * as React from "react";
import { SafeMarkdown as Streamdown } from "@/components/safe-markdown";
import {
  Message as MessageBase,
  MessageContentProps as MessageBaseContentProps,
  MessageContentRenderProps as MessageBaseContentRenderProps,
  MessageRenderedComponentProps as MessageBaseRenderedComponentProps,
} from "@/components/tambo/base/message";
import { MessageLoadingIndicatorProps } from "@/components/tambo/base/message/loading-indicator/message-loading-indicator";
import { MessageRootProps } from "@/components/tambo/base/message/root/message-root";
import { useMessageRootContext } from "@/components/tambo/base/message/root/message-root-context";
import {
  createMarkdownComponents,
  markdownComponents,
} from "./markdown-components";
import { widgetCopy } from "@/lib/widget-copy";

/**
 * CSS variants for the message container
 * @typedef {Object} MessageVariants
 * @property {string} default - Default styling
 * @property {string} solid - Solid styling with shadow effects
 */
const messageVariants = cva("flex", {
  variants: {
    variant: {
      default: "",
      solid: [
        "[&>div>div:first-child]:shadow-md",
        "[&>div>div:first-child]:bg-container/50",
        "[&>div>div:first-child]:hover:bg-container",
        "[&>div>div:first-child]:transition-all",
        "[&>div>div:first-child]:duration-200",
      ].join(" "),
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

/**
 * Props for the Message component.
 */
export interface MessageProps extends MessageRootProps {
  /** Optional styling variant for the message container. */
  variant?: VariantProps<typeof messageVariants>["variant"];
}

/**
 * The root container for a message component.
 * It establishes the context for its children and applies alignment styles based on the role.
 * @component Message
 * @example
 * ```tsx
 * <Message role="user" message={messageData} variant="solid">
 *   <Message.Bubble />
 *   <Message.RenderedComponentArea />
 * </Message>
 * ```
 */
const Message = React.forwardRef<HTMLDivElement, MessageProps>(
  ({ className, variant, message, children, role, ...props }, ref) => {
    return (
      <MessageBase.Root
        ref={ref}
        className={cn(
          messageVariants({ variant }),
          "data-[message-role=assistant]:w-full",
          className,
        )}
        message={message}
        role={role}
        {...props}
      >
        {children}
      </MessageBase.Root>
    );
  },
);
Message.displayName = "Message";

/**
 * Loading indicator with bouncing dots animation.
 *
 * A reusable component that displays three animated dots for loading states.
 * Used in message content and tool status areas.
 *
 * @component
 * @param props - Standard HTML div props
 * @param props.className - Optional CSS classes to apply
 * @returns Animated loading indicator component
 */
const LoadingIndicator: React.FC<MessageLoadingIndicatorProps> = ({
  className,
  ...props
}) => {
  return (
    <MessageBase.LoadingIndicator
      className={cn(
        [
          "flex items-center gap-1",
          "*:data-dot:h-1 *:data-dot:w-1 *:data-dot:bg-current *:data-dot:rounded-full *:data-dot:animate-bounce",
          "*:data-[dot=1]:[animation-delay:-0.3s]",
          "*:data-[dot=2]:[animation-delay:-0.2s]",
          "*:data-[dot=3]:[animation-delay:-0.1s]",
        ],
        className,
      )}
      {...props}
    />
  );
};
LoadingIndicator.displayName = "LoadingIndicator";

/**
 * Internal component to render message content based on its type
 */
function MessageContentRenderer({
  contentToRender,
  markdownContent,
  markdown,
}: {
  contentToRender: unknown;
  markdownContent: string;
  markdown: boolean;
}) {
  if (!contentToRender) {
    return <span className="text-muted-foreground italic">{widgetCopy().emptyMessage}</span>;
  }
  if (React.isValidElement(contentToRender)) {
    return contentToRender;
  }
  if (markdown) {
    return (
      <Streamdown components={markdownComponents}>{markdownContent}</Streamdown>
    );
  }
  return markdownContent;
}

/**
 * Props for the MessageContent component.
 */
export type MessageContentProps = Omit<MessageBaseContentProps, "children">;

/**
 * Displays the message content with optional markdown formatting.
 * Only shows text content.
 * @component MessageContent
 */
const MessageContent = React.forwardRef<HTMLDivElement, MessageContentProps>(
  ({ className, content, markdown = true, ...props }, ref) => {
    const { message } = useMessageRootContext();
    return (
      <MessageBase.Content
        ref={ref}
        className={cn(
          "relative block rounded-3xl px-4 py-2 text-[15px] leading-relaxed font-medium max-w-full [&_p]:py-1 [&_li]:list-item",
          className,
        )}
        content={content}
        markdown={markdown && message.role !== "user"}
        render={({
          content: contentToRender,
          markdownContent,
          markdown,
          isLoading,
          isCancelled,
          isReasoning,
        }: MessageBaseContentRenderProps) => {
          if (isLoading && !isReasoning) {
            return (
              <div
                className="flex items-center justify-start h-4 py-1"
                data-slot="message-loading-indicator"
              >
                <LoadingIndicator />
              </div>
            );
          }

          return (
            <div
              className={cn(
                "wrap-break-word",
                !markdown && "whitespace-pre-wrap",
              )}
              data-slot="message-content-text"
            >
              <MessageContentRenderer
                contentToRender={contentToRender}
                markdownContent={markdownContent}
                markdown={markdown}
              />
              {isCancelled && (
                <span className="ar-cancelled">{widgetCopy().cancelled}</span>
              )}
            </div>
          );
        }}
        {...props}
      />
    );
  },
);
MessageContent.displayName = "MessageContent";

/**
 * Props for the MessageRenderedComponent component.
 */
export type MessageRenderedComponentAreaProps = Omit<
  MessageBaseRenderedComponentProps,
  "children"
>;

/**
 * Displays the `renderedComponent` associated with an assistant message.
 * Shows a button to view in canvas if a canvas space exists, otherwise renders inline.
 * Only renders if the message role is 'assistant' and `message.renderedComponent` exists.
 */
const MessageRenderedComponentArea = React.forwardRef<
  HTMLDivElement,
  MessageRenderedComponentAreaProps
>(({ className, ...props }, ref) => {
  return (
    <MessageBase.RenderedComponent
      ref={ref}
      className={cn(className)}
      {...props}
    >
      <div className="flex justify-start pl-4">
        <MessageBase.RenderedComponentCanvasButton className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors duration-200 cursor-pointer group">
          View component
          <ExternalLink className="w-3.5 h-3.5" />
        </MessageBase.RenderedComponentCanvasButton>
      </div>
      <MessageBase.RenderedComponentContent className="w-full pt-2 px-2" />
    </MessageBase.RenderedComponent>
  );
});
MessageRenderedComponentArea.displayName = "Message.RenderedComponentArea";

export {
  createMarkdownComponents,
  LoadingIndicator,
  markdownComponents,
  Message,
  MessageContent,
  MessageRenderedComponentArea,
  messageVariants,
};
