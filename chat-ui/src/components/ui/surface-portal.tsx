import * as React from "react"
import { createPortal } from "react-dom"
import { Slot } from "@radix-ui/react-slot"

const ownerSelector = ".ar-chat-shell, .lp-root, #alpharecall-admin-app, [data-ar-portal]"

const DOMPortal = ({ children, container }: { children: React.ReactNode; container: Element | DocumentFragment }) => createPortal(children, container)

/** The layer a surface's portals draw in. */
interface Layer {
  node: HTMLElement
  /** Puts the layer on the page while something is drawn in it; returns the undo. */
  show: () => () => void
}

/**
 * A themed layer of its own on <body>. It is on the page, dressed and watching its owner's theme, only while it has
 * content: every row of a list has a closed menu, and each kept a body node, a copy of the computed style and two
 * observers that ran on every window resize.
 */
function ownLayer(owner: HTMLElement | null | undefined, container: Element | DocumentFragment | null | undefined): Layer {
  const node = document.createElement("div")
  node.dataset.arPortal = ""
  // A layer opened from a widget surface (the visitor chat, the admin's
  // preview of it) keeps the widget's look, not the admin's focus ring.
  if (owner?.matches(".ar-chat-shell, .lp-root") || owner?.dataset.arPortalOwner === "widget") node.dataset.arPortalOwner = "widget"
  const sync = () => {
    if (!owner) return
    const style = getComputedStyle(owner)
    node.dataset.theme = owner.dataset.theme || (owner.id === "alpharecall-admin-app" ? "dark" : "light")
    for (const key of ["look", "size"]) {
      if (owner.dataset[key]) node.dataset[key] = owner.dataset[key]
      else delete node.dataset[key]
    }
    // Includes tenant fills, neutral focus, font scaling and Radix tokens.
    for (const property of Array.from(style)) {
      if (property.startsWith("--")) node.style.setProperty(property, style.getPropertyValue(property))
    }
    node.style.fontFamily = style.fontFamily
    node.style.fontSize = style.fontSize
    node.style.lineHeight = style.lineHeight
    node.style.color = style.color
    node.style.colorScheme = style.colorScheme
  }
  // A dialog draws two pieces (scrim and panel): the layer leaves with the last one.
  let pieces = 0
  let observer: MutationObserver | null = null
  const show = () => {
    pieces += 1
    if (pieces === 1) {
      sync()
      // A modal that opened over this layer before it closed (a Sheet over a Dialog) may have marked it aria-hidden
      // through hideOthers: shown again it is the newest surface, and would be visible but absent for screen readers.
      node.removeAttribute("aria-hidden")
      ;(container || document.body).appendChild(node)
      observer = new MutationObserver(sync)
      // Public tenant variables live on #alpharecall-chat-root, above the shell.
      for (let element = owner; element && element !== document.body; element = element.parentElement) {
        observer.observe(element, { attributes: true, attributeFilter: ["style", "class", "data-theme", "data-look", "data-size"] })
      }
    }
    return () => {
      pieces -= 1
      if (pieces > 0) return
      observer?.disconnect()
      observer = null
      node.remove()
    }
  }
  return { node, show }
}

/**
 * One piece of a layer's content. It passes on the ref a Radix portal hands its child, which waits on that element for
 * the closing animation. The layer goes on the page in an insertion effect, before any layout effect, ref or autofocus
 * of the content: they measure and focus inside a layer already in the document.
 */
const Piece = React.forwardRef<HTMLElement, { show: Layer["show"]; children?: React.ReactNode }>(({ show, children }, ref) => {
  React.useInsertionEffect(show, [show])
  return ref ? <Slot ref={ref}>{children}</Slot> : <>{children}</>
})
Piece.displayName = "SurfacePortal.Piece"

/** A piece mounted also while closed: the layer is shown from the moment its element exists. */
function ElementPiece({ show, children }: { show: Layer["show"]; children?: React.ReactNode }) {
  const hide = React.useRef<(() => void) | null>(null)
  const ref = React.useCallback((element: HTMLElement | null) => {
    hide.current?.()
    hide.current = element ? show() : null
  }, [show])
  return <Slot ref={ref}>{children}</Slot>
}

/** Keep portals outside clipping/transform containers without losing their
 * originating surface. A document-wide query cannot distinguish a preview,
 * public widget and admin running on the same WordPress page. */
export function SurfacePortal({ portal: Portal = DOMPortal, container, rendersClosed = false, children, ...props }: {
  portal?: React.ElementType
  container?: Element | DocumentFragment | null
  /** The portal mounts its content also while closed (Radix Select): the layer then follows the content's element. */
  rendersClosed?: boolean
  children?: React.ReactNode
  forceMount?: true
}) {
  const anchor = React.useRef<HTMLSpanElement>(null)
  const [layer, setLayer] = React.useState<{ node: HTMLElement; show: Layer["show"] | null } | null>(null)

  React.useLayoutEffect(() => {
    const owner = anchor.current?.closest<HTMLElement>(ownerSelector)
    // Reuse the modal's owned layer for nested menus, so a menu is inside the
    // modal for Radix (hideOthers, focus) as it is on screen.
    setLayer(!container && owner?.hasAttribute("data-ar-portal") ? { node: owner, show: null } : ownLayer(owner, container))
  }, [container])

  let content = children
  const show = layer?.show
  if (show) {
    const Wrapper = rendersClosed ? ElementPiece : Piece
    // Radix mounts each child of a portal on its own; a single one must stay single (its Slot takes no array).
    const pieces = React.Children.map(children, (child) => (child == null ? child : <Wrapper show={show}>{child}</Wrapper>))
    content = pieces?.length === 1 ? pieces[0] : pieces
  }

  return <>
    <span ref={anchor} hidden data-ar-portal-anchor="" />
    {layer && <Portal {...props} container={layer.node}>{content}</Portal>}
  </>
}
