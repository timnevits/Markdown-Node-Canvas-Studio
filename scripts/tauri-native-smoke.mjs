import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function run(cmd, args, extraEnv = {}) {
  const result = spawnSync(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...extraEnv }
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("cargo", ["test", "--manifest-path", "src-tauri/Cargo.toml", "--test", "native_smoke"]);
run("cargo", ["build", "--manifest-path", "src-tauri/Cargo.toml"]);

const appBinary = process.platform === "darwin"
  ? path.join(root, "src-tauri", "target", "debug", "mnc_studio")
  : process.platform === "win32"
    ? path.join(root, "src-tauri", "target", "debug", "mnc_studio.exe")
    : path.join(root, "src-tauri", "target", "debug", "mnc_studio");

const launch = spawnSync(appBinary, [], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    MNC_HEADLESS_SMOKE: "1",
    MNC_HEADLESS_SMOKE_EXIT_MS: "1200"
  }
});

if (launch.status !== 0) {
  process.exit(launch.status ?? 1);
}
