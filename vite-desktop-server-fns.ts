import ts from "typescript";
import { serverFnId } from "./vite-server-fn-id";

/**
 * Desktop (Tauri) build is a static SPA compiled WITHOUT TanStack Start's
 * compiler, so `createServerFn().handler(fn)` would run `fn` inside the app
 * (and crash with "reading 'startOptions'"). This plugin does what Start's
 * client compiler does: replaces each handler with a remote call to the same
 * function on app.smartdev.co.ke, and removes the server-only code.
 */
export function desktopServerFns() {
  return {
    name: "sd-desktop-server-fns",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      const file = id.split("?")[0].replace(/\\/g, "/");

      // The client runtime's getStartOptions() is a server-only stub when the
      // compiler isn't run; make it return the options we set in entry-desktop.
      if (/start-client-core\/dist\/esm\/getStartOptions\.js$/.test(file)) {
        return { code: "export const getStartOptions = () => window.__TSS_START_OPTIONS__;\n", map: null };
      }

      if (!/\/src\/.*\.(ts|tsx)$/.test(file) || !code.includes("createServerFn")) return null;

      const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const edits: Array<{ start: number; end: number; text: string }> = [];

      const rootIsCreateServerFn = (e: ts.Expression): boolean => {
        let cur: ts.Expression = e;
        while (true) {
          if (ts.isCallExpression(cur)) {
            if (ts.isIdentifier(cur.expression) && cur.expression.text === "createServerFn") return true;
            cur = cur.expression;
          } else if (ts.isPropertyAccessExpression(cur)) cur = cur.expression;
          else if (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) cur = cur.expression;
          else return false;
        }
      };

      const visit = (node: ts.Node) => {
        if (
          ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
          ts.isCallExpression(node.initializer) &&
          ts.isPropertyAccessExpression(node.initializer.expression) &&
          node.initializer.expression.name.text === "handler" &&
          rootIsCreateServerFn(node.initializer.expression.expression)
        ) {
          const call = node.initializer;
          const fid = serverFnId(file, node.name.text);
          if (call.arguments.length) {
            edits.push({ start: call.arguments[0].getStart(sf), end: call.arguments[call.arguments.length - 1].getEnd(), text: `__sdClientRpc(${JSON.stringify(fid)})` });
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
      if (!edits.length) return null;

      // Drop static imports of server-only modules (*.server) — their only
      // users were the handler bodies we just removed, and they must never
      // be bundled into the desktop app (service-role key etc.).
      for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && /\.server(\.[tj]sx?)?$/.test(st.moduleSpecifier.text)) {
          edits.push({ start: st.getStart(sf), end: st.getEnd(), text: "" });
        }
      }

      edits.sort((a, b) => b.start - a.start);
      let out = code;
      for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
      out = `import { createClientRpc as __sdClientRpc } from "@tanstack/react-start/client-rpc";\n` + out;
      return { code: out, map: null };
    },
  };
}
