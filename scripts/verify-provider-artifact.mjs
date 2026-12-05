import {
  createHash,
  createPublicKey,
  verify as verifySignature,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { assertProviderManifest } from "./provider-identities.mjs";

const [archiveArg, sourceArg, publicKeyArg, expectedKeyId, provider] =
  process.argv.slice(2);
if (!archiveArg || !sourceArg || !publicKeyArg || !expectedKeyId || !provider) {
  throw new Error(
    "usage: node verify-provider-artifact.mjs <archive> <source-dir> <public-key.pem> <key-id> <provider>"
  );
}

const archive = resolve(archiveArg);
const source = resolve(sourceArg);
const publicKeyPem = readFileSync(resolve(publicKeyArg), "utf8");
const directory = mkdtempSync(join(tmpdir(), "gnf-signature-check-"));

const extractArchive = () => {
  if (process.platform === "win32") {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:GNF_ARCHIVE, $env:GNF_DEST)",
      ],
      {
        stdio: "inherit",
        env: { ...process.env, GNF_ARCHIVE: archive, GNF_DEST: directory },
      }
    );
    return;
  }
  execFileSync("unzip", ["-q", archive, "-d", directory], {
    stdio: "inherit",
  });
};

try {
  extractArchive();
  const files = readdirSync(directory).sort();
  const expectedFiles = ["index.js", "manifest.json", "signature.json"];
  if (files.length !== expectedFiles.length) {
    throw new Error(`unexpected archive entries: ${files.join(", ")}`);
  }
  for (const file of expectedFiles) {
    if (!files.includes(file)) throw new Error(`missing ${file}`);
  }

  const manifest = JSON.parse(
    readFileSync(join(directory, "manifest.json"), "utf8")
  );
  const signature = JSON.parse(
    readFileSync(join(directory, "signature.json"), "utf8")
  );
  const approved = assertProviderManifest(provider, manifest);
  if (
    signature.algorithm !== "ed25519" ||
    signature.keyId !== expectedKeyId ||
    typeof signature.signature !== "string"
  ) {
    throw new Error("unexpected signature identity");
  }

  const hash = createHash("sha256");
  let payloadBytes = 0;
  for (const file of files) {
    if (file === "signature.json") continue;
    const contents = readFileSync(join(directory, file));
    hash.update(`${file}\0${contents.length}\0`);
    hash.update(contents);
    payloadBytes += contents.length;
  }
  const digest = hash.digest();

  const valid = verifySignature(
    null,
    digest,
    createPublicKey(publicKeyPem),
    Buffer.from(signature.signature, "base64")
  );
  if (!valid) throw new Error("signature did not verify");

  const normalize = (contents) =>
    contents.toString("utf8").replace(/\r\n/g, "\n");
  const manifestMatches =
    normalize(readFileSync(join(directory, "manifest.json"))) ===
    normalize(readFileSync(join(source, "manifest.json")));
  const sourceMatches =
    normalize(readFileSync(join(directory, "index.js"))) ===
    normalize(readFileSync(join(source, "index.js")));
  if (!manifestMatches || !sourceMatches) {
    throw new Error("signed payload differs from the staged source");
  }

  const privateMaterial = files.some((file) =>
    readFileSync(join(directory, file), "utf8").includes("PRIVATE KEY")
  );
  if (privateMaterial) throw new Error("private material in package");

  const archiveHash = createHash("sha256")
    .update(readFileSync(archive))
    .digest("hex");
  const recordedHash = readFileSync(`${archive}.sha256`, "utf8")
    .trim()
    .split(/\s+/)[0];
  if (archiveHash !== recordedHash) throw new Error("checksum file mismatch");

  const publicKey = createPublicKey(publicKeyPem);
  const fingerprint = createHash("sha256")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex");

  console.log(`PACKAGE ${basename(archive)}`);
  console.log(`BYTES ${statSync(archive).size}`);
  console.log(`PROVIDER ${provider}`);
  console.log(`ID ${manifest.id}`);
  console.log(`VERSION ${manifest.version}`);
  console.log(`APPROVED_ID ${approved.id}`);
  console.log(`KEY_ID ${signature.keyId}`);
  console.log(`KEY_FINGERPRINT ${fingerprint}`);
  console.log(`PAYLOAD_BYTES ${payloadBytes}`);
  console.log(`SHA256 ${archiveHash}`);
  console.log(`FILES ${files.join(",")}`);
  console.log("SIGNATURE_OK yes");
  console.log("PAYLOAD_MATCH source");
  console.log("PRIVATE_MATERIAL none");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
