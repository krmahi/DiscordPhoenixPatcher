import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { patchExperimentSettings } from "../src/desktop/experiments/settings.ts";
import { patchPhoenixHost } from "../src/native/host.ts";
import { isMediaCore, patchKrispHost, patchKrispMediaCore } from "../src/native/krisp.ts";
import { checkOutput, publishFile } from "./lib/output.ts";

function patchHost(bytes: Buffer<ArrayBuffer>) {
    for (const abi of ["x86_64", "arm64-v8a"]) {
        try {
            return patchPhoenixHost(bytes, abi);
        } catch (error) {
            if (!(error instanceof Error && error.message.includes("architecture does not match"))) {
                throw error;
            }
        }
    }
    throw new Error("Expected an x64 or ARM64 Phoenix executable.");
}

async function main() {
    const { values } = parseArgs({
        options: {
            input: { type: "string" },
            output: { type: "string" },
            force: { type: "boolean", short: "f", default: false },
            "no-experiments": { type: "boolean" },
            "no-krisp": { type: "boolean" },
            help: { type: "boolean", short: "h" }
        }
    });
    if (values.help) {
        console.log(
            "Usage: node scripts/patchExecutable.ts --input FILE --output FILE [--force|-f] [--no-experiments] [--no-krisp]"
        );
        console.log("Patches an extracted Phoenix executable (Windows, macOS or Linux, x64 or ARM64).");
        console.log("Also accepts discord_media_core.dll / libdiscord_media_core.dylib to fix noise suppression.");
        console.log("Output may be the same path as input to patch in place.");
        return;
    }
    if (!values.input || !values.output) {
        throw new Error("Specify --input and --output. Use --help for details.");
    }

    const source = resolve(values.input);
    const destination = resolve(values.output);
    const force = values.force || source === destination;
    checkOutput(destination, force);
    const mode = (await stat(source)).mode & 0o777;
    const bytes = await readFile(source);

    if (isMediaCore(source)) {
        patchKrispMediaCore(bytes);
    } else {
        patchHost(bytes);
        if (!values["no-krisp"] && !patchKrispHost(bytes)) {
            console.warn(
                "No Krisp check in this executable. To fix noise suppression, also patch discord_media_core.dll (Windows) or libdiscord_media_core.dylib (macOS)."
            );
        }
    }
    if (!values["no-experiments"] && !isMediaCore(source)) {
        try {
            patchExperimentSettings(bytes);
        } catch (error) {
            console.warn(`Could not enable Experiments. ${error instanceof Error ? error.message : error}`);
        }
    }

    const stagingDirectory = await mkdtemp(join(dirname(destination), ".phoenix-executable-"));
    try {
        const staging = join(stagingDirectory, "discord-phoenix");
        await writeFile(staging, bytes, { mode });
        await publishFile(staging, destination, force);
    } finally {
        await rm(stagingDirectory, { recursive: true, force: true });
    }
    console.log(destination);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
