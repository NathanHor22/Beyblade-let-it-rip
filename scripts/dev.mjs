// Starts the room server and the site together. Ctrl+C stops both.
import { spawn } from "node:child_process";

const run = (name, args) => {
  const p = spawn("pnpm", ["--filter", name, ...args], { stdio: "inherit", shell: true });
  p.on("exit", (code) => process.exit(code ?? 0));
  return p;
};
const jobs = [run("room", ["dev"]), run("web", ["dev"])];
process.on("SIGINT", () => jobs.forEach((j) => j.kill()));
console.log("\nBig screen: open http://localhost:5173\nPhones on the same Wi-Fi can join, but motion only works on the deployed https site.\n");
