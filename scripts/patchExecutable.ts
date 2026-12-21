import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { executables } from "../src/desktop/archive.ts";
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
            "Usage: node scripts/patchExecutable.ts --input FILE|DIR --output FILE|DIR [--force|-f] [--no-experiments] [--no-krisp]"
        );
        console.log("Patches an extracted Phoenix executable (Windows, macOS or Linux, x64 or ARM64).");
        console.log("Also accepts discord_media_core.dll / libdiscord_media_core.dylib to fix noise suppression.");
        console.log("Pass an install folder to patch every Phoenix executable and media core in it.");
        console.log(
            "A different output folder gets only the patched files, at the same relative paths. Use the same path to patch in place."
        );
        return;
    }
    if (!values.input || !values.output) {
        throw new Error("Specify --input and --output. Use --help for details.");
    }

    const source = resolve(values.input);
    const destination = resolve(values.output);
    const force = values.force || source === destination;
    const options = { experiments: !values["no-experiments"], krisp: !values["no-krisp"] };

    if (!(await stat(source)).isDirectory()) {
        checkOutput(destination, force);
        await patchFile(source, destination, force, { ...options, warnKrisp: true });
        return;
    }

    const files = await findTargets(source, options.krisp);
    if (!files.executables.length) {
        throw new Error(`No Phoenix executable found in ${source}.`);
    }
    const warnKrisp = !files.mediaCores.length;
    for (const file of [...files.executables, ...files.mediaCores]) {
        // Only the patched files go to a separate output folder, at their relative paths.
        const target = join(destination, relative(source, file));
        try {
            checkOutput(target, force);
            await mkdir(dirname(target), { recursive: true });
            await patchFile(file, target, force, { ...options, warnKrisp });
        } catch (error) {
            console.error(`${target}: ${error instanceof Error ? error.message : error}`);
            process.exitCode = 1;
        }
    }
}

const executableNames = [...new Set(Object.values(executables).flatMap(platforms => Object.values(platforms).flat()))];

async function findTargets(directory: string, krisp: boolean) {
    const found = { executables: [] as string[], mediaCores: [] as string[] };
    for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) {
            continue;
        }
        const path = join(entry.parentPath, entry.name);
        const slashed = path.replaceAll("\\", "/");
        if (executableNames.some(name => slashed.endsWith(`/${name}`))) {
            found.executables.push(path);
        } else if (krisp && isMediaCore(path)) {
            found.mediaCores.push(path);
        }
    }
    return found;
}

async function patchFile(
    source: string,
    destination: string,
    force: boolean,
    options: { experiments: boolean; krisp: boolean; warnKrisp: boolean }
) {
    const mode = (await stat(source)).mode & 0o777;
    const bytes = await readFile(source);

    if (isMediaCore(source)) {
        patchKrispMediaCore(bytes);
    } else {
        patchHost(bytes);
        if (options.krisp && !patchKrispHost(bytes) && options.warnKrisp) {
            console.warn(
                "No Krisp check in this executable. To fix noise suppression, also patch discord_media_core.dll (Windows) or libdiscord_media_core.dylib (macOS), or pass the install folder."
            );
        }
        if (options.experiments) {
            try {
                patchExperimentSettings(bytes);
            } catch (error) {
                console.warn(`Could not enable Experiments. ${error instanceof Error ? error.message : error}`);
            }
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
