import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { SurfacePortal } from "./surface-portal"
import { getStoredLang } from "@/admin/lib/i18n"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = (props: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Portal>) => <SurfacePortal portal={DialogPrimitive.Portal} {...props} />

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

/** Whether the first control a dialog would focus is a "?" (HelpTooltip), whose text opens on focus. */
function startsWithHelp(content: HTMLElement): boolean {
  const first = content.querySelector('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
  return !!first?.hasAttribute("data-help-tooltip")
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
  // Radix returns focus to the <DialogTrigger> on close. Most dialogs here are
  // opened from state (open={...}) with no trigger, so focus fell to <body>
  // and the next Tab started at WordPress's skip link. Return it to whatever
  // had focus when the dialog opened, the button that opened it.
  const returnFocus = React.useRef<HTMLElement | null>(null)
  return (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      onOpenAutoFocus={(event) => {
        const active = document.activeElement
        returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
        onOpenAutoFocus?.(event)
        // The explanation would open over the title, unasked: the dialog itself takes the focus.
        const content = event.currentTarget
        if (!event.defaultPrevented && content instanceof HTMLElement && startsWithHelp(content)) {
          event.preventDefault()
          content.focus()
        }
      }}
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus?.(event)
        const el = returnFocus.current
        returnFocus.current = null
        if (event.defaultPrevented || !el?.isConnected) return
        event.preventDefault()
        el.focus()
      }}
      className={cn(
        "ar-ui-dialog fixed left-[50%] top-[50%] z-50 flex flex-col [&>*]:shrink-0 w-[calc(100%-2rem)] max-w-lg max-h-[85dvh] overflow-y-auto translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl border-0 bg-card text-foreground p-6 shadow-xl duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
        className
      )}
      {...props}
    >
      {children}
      {/* 32px to hit, and sticky: it stays in the corner while a long dialog scrolls under it (sticky needs the
          content to be a flex column: in a grid it would stop at its own row). Drawn first and last in the DOM, so
          it is not what the dialog focuses; its margins cancel its height and the gap, so it takes no room. A sticky offset counts from
          inside the padding (24px), so -top-4 is 8px from the corner. */}
      <DialogPrimitive.Close className="sticky -top-4 z-10 order-first -mb-8 -mr-4 -mt-4 flex h-8 w-8 items-center justify-center self-end rounded-lg bg-inherit text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none">
        <X className="h-4 w-4" />
        {/* Only the admin uses these primitives: its language, not English. */}
        <span className="sr-only">{getStoredLang() === "en" ? "Close" : "Chiudi"}</span>
      </DialogPrimitive.Close>
      <span aria-hidden="true" className="ar-dialog-fade" />
    </DialogPrimitive.Content>
  </DialogPortal>
  );
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      // The padding keeps the words clear of the close button (both sides while centred, on a phone).
      "px-6 text-lg font-semibold leading-6 tracking-tight text-foreground [overflow-wrap:anywhere] sm:pl-0",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
