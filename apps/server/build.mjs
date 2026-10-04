// Bundles the server into dist/index.js. Workspace packages (@eternal-nexus/*)
// are bundled in because they ship TypeScript source; everything else in
// node_modules stays external and is installed on the host.
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  sourcemap: true,
  plugins: [
    {
      name: "externalize-node-modules",
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith("@eternal-nexus/") ? undefined : { path: args.path, external: true },
        );
      },
    },
  ],
});
