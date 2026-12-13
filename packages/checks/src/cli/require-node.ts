import { nodeVersionProblem } from "./node-version.js";

// The command line's first import: it stops an older Node.js before any other module of the tool runs.
const problem = nodeVersionProblem(process.versions.node);
if (problem !== null) {
  process.stderr.write(`${problem}\n`);
  process.exit(2);
}
