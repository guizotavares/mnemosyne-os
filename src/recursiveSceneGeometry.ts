import type { LayoutTree } from "./recursiveSceneLayout";
export type BlockRect = { x: number; y: number; width: number; height: number };
export type SceneGeometry = { blocks: Record<string, BlockRect>; height: number };
/** Project the tree without nesting or reparenting the actual React cards.
 * The measurement callback must return the natural height at the supplied width.
 */
export function projectGeometry(tree: LayoutTree, width: number, measure: (id: string, width: number) => number, gap = 14, minWidth = 240): SceneGeometry {
  const blocks: Record<string, BlockRect> = Object.create(null);
  const spacing = Math.max(0, gap);
  function visit(node: LayoutTree, x: number, y: number, w: number): number {
    if (!node) return 0;
    if (node.kind === "leaf") {
      const measured = measure(node.id,w);
      const height = Number.isFinite(measured) ? Math.max(0,measured) : 0;
      blocks[node.id] = { x,y,width:w,height };
      return height;
    }
    const count = node.children.length;
    if (!count) return 0;
    const columnWidth = (w - spacing * (count-1))/count;
    if (node.kind === "horizontal" && columnWidth >= minWidth) {
      return Math.max(...node.children.map((child,i)=>visit(child,x+i*(columnWidth+spacing),y,columnWidth)));
    }
    let height = 0;
    node.children.forEach((child,i)=>{
      if (i) height += spacing;
      height += visit(child,x,y+height,w);
    });
    return height;
  }
  const height = visit(tree,0,0,Math.max(0,width));
  return { blocks,height };
}
