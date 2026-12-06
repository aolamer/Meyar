// Starts the Claude Desktop extension the way Claude Desktop does and talks to it over standard
// input and output with the official MCP client: unpacks meyar.mcpb, runs the command its manifest
// names, lists the tools and calls one that reads no store.
//
//   node scripts/smoke-mcpb.mjs [meyar.mcpb]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const bundle = path.resolve(process.argv[2] ?? "meyar.mcpb");
const buffer = fs.readFileSync(bundle);
const target = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcpb-smoke-"));
const project = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcpb-project-"));

function unzip() {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  for (let index = 0; index < count; index += 1) {
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const packed = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data =
      method === 8
        ? zlib.inflateRawSync(buffer.subarray(start, start + packed))
        : buffer.subarray(start, start + packed);
    if (zlib.crc32(data) !== crc) throw new Error(`${name}: checksum differs`);
    const file = path.join(target, ...name.split("/"));
    if (!path.resolve(file).startsWith(path.resolve(target) + path.sep))
      throw new Error(`${name}: outside the folder`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
}

try {
  unzip();
  const manifest = JSON.parse(fs.readFileSync(path.join(target, "manifest.json"), "utf8"));
  const { command, args } = manifest.server.mcp_config;
  const substituted = args.map((arg) =>
    arg.replace(`\${__dirname}`, target).replace(`\${user_config.project_dir}`, project),
  );
  const client = new Client({ name: "smoke", version: "1" });
  const transport = new StdioClientTransport({ command, args: substituted, stderr: "pipe" });
  await client.connect(transport);
  const { tools } = await client.listTools();
  const declared = manifest.tools.map((tool) => tool.name).sort();
  const served = tools.map((tool) => tool.name).sort();
  if (JSON.stringify(declared) !== JSON.stringify(served))
    throw new Error(`manifest tools ${declared} differ from served ${served}`);
  const pack = await client.callTool({ name: "meyar_pack_info", arguments: {} });
  if (pack.isError || !String(pack.content[0]?.text).includes("checkout.vat"))
    throw new Error("meyar_pack_info did not list the pack");
  console.log(
    `ok: ${manifest.name} ${manifest.version} serves ${served.length} tools over stdio; pack info read from the bundled pack`,
  );
  await client.close();
} finally {
  fs.rmSync(target, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
}
