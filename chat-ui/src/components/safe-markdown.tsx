import { Streamdown, defaultRemarkPlugins, type StreamdownProps } from "streamdown";
import { ownSiteImagesOnly } from "@/lib/answer-images";

type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
};

// Preserve raw HTML as visible text before rehype's HTML parser/sanitizer can
// interpret or discard it. Code nodes already have literal-text semantics.
function literalHtml() {
  return (tree: MarkdownNode) => {
    function visit(node: MarkdownNode) {
      if (node.type === "html") node.type = "text";
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}

// An image from another host than the business's own site is a link, not a request (lib/answer-images.ts).
const remarkPlugins = [...Object.values(defaultRemarkPlugins), literalHtml, ownSiteImagesOnly()];

export function SafeMarkdown(props: StreamdownProps) {
  return <Streamdown {...props} remarkPlugins={remarkPlugins} />;
}
