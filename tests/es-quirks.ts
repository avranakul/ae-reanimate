// ExtendScript parses "a ? b : c ? d : e" and "a || b && c" differently from JavaScript, so the runtime must bracket them.
import { parse } from "acorn";
export function quirks(src: string): string[] {
  const out: string[] = []; const ast: any = parse(src, { ecmaVersion: 3, locations: true, preserveParens: true });
  const walk = (n: any) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "ConditionalExpression") for (const k of ["test", "consequent", "alternate"]) if (n[k].type === "ConditionalExpression") out.push(`line ${n[k].loc.start.line}: nested ?: without brackets`);
    if (n.type === "LogicalExpression") for (const k of ["left", "right"]) if (n[k].type === "LogicalExpression" && n[k].operator !== n.operator) out.push(`line ${n[k].loc.start.line}: mixed && and || without brackets`);
    for (const k of Object.keys(n)) if (k !== "loc") walk(n[k]); };
  walk(ast); return out;
}
if (import.meta.main) console.log(quirks(require("node:fs").readFileSync(process.argv[2], "utf8")).join("\n"));
